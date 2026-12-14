import {
  MessageBody,
  WsException,
  ConnectedSocket,
  WebSocketServer,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { Server, Socket, Namespace } from 'socket.io';
import { Logger, OnModuleInit, HttpException, OnModuleDestroy } from '@nestjs/common';

import {
  SessionEvents,
  SessionRevokedEvent,
  type SessionRevokedPayload,
} from '@/common/events/session-events';
import { parseCorsOrigin } from '@/common/utils';
import { ChatService } from '@/chat/chat.service';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { PresenceService } from '@/chat/presence.service';
import { ChatEvents, ChatCallOfferEvent, ChatMessageSentEvent } from '@/common/events/chat-events';

interface SocketIdentity {
  exp: number;
  sub: string;
  sessionId: string;
}

interface ChatSocket extends Socket {
  data: { userId: string; sessionId: string; tokenExpiresAt: number };
}

interface SocketTimers {
  tokenExpiry: NodeJS.Timeout;
  sessionCheck: NodeJS.Timeout;
}

interface CallSignal {
  conversationId: string;
  kind: 'end' | 'offer' | 'answer' | 'ice-candidate';
  description?: { sdp: string; type: 'offer' | 'answer' };
  candidate?: { candidate: string; sdpMid?: null | string; sdpMLineIndex?: null | number };
}

interface PendingCall {
  peerId: string;
  callerId: string;
  expiresAt: number;
  callerSocketId: string;
  conversationId: string;
  timeout: NodeJS.Timeout;
  description: { sdp: string; type: 'offer' };
  caller: { id: string; fullName: null | string; username: null | string };
  candidates: Array<{ candidate: string; sdpMid?: null | string; sdpMLineIndex?: null | number }>;
}

const PENDING_CALL_TTL_MS = 60_000;
const MAX_PENDING_CANDIDATES = 50;
const SESSION_CACHE_TTL_MS = 10_000;
const WS_RATE_LIMIT_WINDOW_MS = 10_000;
const WS_RATE_LIMIT_MAX_PACKETS = 60;

const userRoom = (userId: string) => `user:${userId}`;
const sessionRoom = (sessionId: string) => `session:${sessionId}`;
const conversationRoom = (conversationId: string) => `conversation:${conversationId}`;

const SOCKET_REQUIRED_PERMISSIONS = [
  { action: 'read', resource: 'chat' },
  { action: 'send', resource: 'chat' },
  { action: 'call', resource: 'chat' },
  { action: 'read', resource: 'notifications' },
];

@WebSocketGateway({
  namespace: '/chat',
  maxHttpBufferSize: 131_072,
  transports: ['websocket', 'polling'],
  cors: {
    credentials: false,
    origin: parseCorsOrigin(),
  },
})
export class ChatGateway implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatGateway.name);
  private readonly socketTimers = new Map<string, SocketTimers>();
  private readonly pendingCalls = new Map<string, PendingCall>();
  private readonly pendingCallsByPeer = new Map<string, Set<string>>();
  private readonly sessionActiveCache = new Map<
    string,
    { userId: string; active: boolean; expiresAt: number }
  >();
  private readonly socketRateWindows = new Map<string, { count: number; resetAt: number }>();
  private readonly handleSessionRevoked = ({ userId, sessionIds }: SessionRevokedPayload) => {
    if (sessionIds?.length) {
      for (const sessionId of sessionIds) {
        this.sessionActiveCache.delete(sessionId);
        this.server?.in(sessionRoom(sessionId)).disconnectSockets(true);
      }
      return;
    }
    if (userId) {
      for (const [sessionId, cached] of this.sessionActiveCache.entries()) {
        if (cached.userId === userId) {
          this.sessionActiveCache.delete(sessionId);
        }
      }
      this.server?.in(userRoom(userId)).disconnectSockets(true);
    }
  };

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly chat: ChatService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly presence: PresenceService,
  ) {}

  onModuleInit() {
    SessionEvents.on(SessionRevokedEvent, this.handleSessionRevoked);
  }

  onModuleDestroy() {
    SessionEvents.off(SessionRevokedEvent, this.handleSessionRevoked);
    for (const timers of this.socketTimers.values()) {
      clearInterval(timers.sessionCheck);
      clearTimeout(timers.tokenExpiry);
    }
    this.socketTimers.clear();
    for (const pending of this.pendingCalls.values()) {
      clearTimeout(pending.timeout);
    }
    this.pendingCalls.clear();
    this.pendingCallsByPeer.clear();
    this.sessionActiveCache.clear();
    this.socketRateWindows.clear();
  }

  afterInit(server: Server | Namespace) {
    const namespace = 'of' in server ? server.of('/chat') : server;
    namespace.use((socket, next) => {
      void this.authenticate(socket as ChatSocket)
        .then((identity) => {
          const client = socket as ChatSocket;
          client.data = {
            userId: identity.sub,
            sessionId: identity.sessionId,
            tokenExpiresAt: identity.exp * 1000,
          };
          client.use((_, packetNext) => {
            if (!this.consumeRateLimit(client.id)) {
              packetNext(new Error('Too many requests'));
              return;
            }
            void this.isSessionActive(client, client.data, true)
              .then((active) =>
                packetNext(active ? undefined : new Error('Session is no longer active')),
              )
              .catch((error: unknown) => {
                this.logger.error('Failed to validate chat socket session', error);
                packetNext(new Error('Unable to validate session'));
              });
          });
          next();
        })
        .catch(() => next(new Error('Unauthorized')));
    });
  }

  handleConnection(client: ChatSocket) {
    void Promise.resolve(
      client.join([userRoom(client.data.userId), sessionRoom(client.data.sessionId)]),
    ).catch((error: unknown) => {
      this.logger.error('Failed to join authenticated chat room', error);
      client.disconnect(true);
    });
    this.presence.add(client.data.userId);
    const sessionCheck = setInterval(() => {
      void this.isSessionActive(client)
        .then((active) => {
          if (!active) client.disconnect(true);
        })
        .catch((error: unknown) => {
          this.logger.error('Failed to validate chat socket session', error);
          client.disconnect(true);
        });
    }, 30_000);
    sessionCheck.unref();
    const tokenExpiry = setTimeout(
      () => client.disconnect(true),
      Math.max(0, client.data.tokenExpiresAt - Date.now()),
    );
    tokenExpiry.unref();
    this.socketTimers.set(client.id, { tokenExpiry, sessionCheck });
  }

  handleDisconnect(client: ChatSocket) {
    this.clearPendingCallsBySocket(client.id);
    this.socketRateWindows.delete(client.id);
    if (client.data?.userId) {
      this.presence.remove(client.data.userId);
      if (!this.presence.isOnline(client.data.userId)) {
        this.clearPendingCallsByCaller(client.data.userId);
      }
    }
    const timers = this.socketTimers.get(client.id);
    if (!timers) return;
    clearInterval(timers.sessionCheck);
    clearTimeout(timers.tokenExpiry);
    this.socketTimers.delete(client.id);
  }

  notifyUser(userId: string, event: string, payload: unknown) {
    this.server.to(userRoom(userId)).emit(event, payload);
  }

  async publishMessageNew(
    message: { conversationId: string },
    memberUnreadCounts: { userId: string; unreadCount: number }[],
  ) {
    const allowedUserIds = new Set(
      await this.rbacService.filterUserIdsWithPermission(
        memberUnreadCounts.map(({ userId }) => userId),
        'chat',
        'read',
      ),
    );
    for (const { userId, unreadCount } of memberUnreadCounts) {
      if (!allowedUserIds.has(userId)) continue;
      this.notifyUser(userId, 'message:new', {
        message,
        unreadCount,
        conversationId: message.conversationId,
      });
    }
  }

  private async notifyAuthorizedUsers(memberIds: string[], event: string, payload: unknown) {
    const allowedUserIds = await this.rbacService.filterUserIdsWithPermission(
      memberIds,
      'chat',
      'read',
    );
    for (const userId of allowedUserIds) {
      this.notifyUser(userId, event, payload);
    }
  }

  async publishConversationNew(
    conversation: { id: string; type: string; title: null | string; updatedAt: Date | string },
    memberIds: string[],
  ) {
    await this.notifyAuthorizedUsers(memberIds, 'conversation:new', conversation);
  }

  async publishConversationUpdated(conversationId: string, memberIds: string[]) {
    await this.notifyAuthorizedUsers(memberIds, 'conversation:updated', { conversationId });
  }

  async removeUserFromConversation(conversationId: string, userId: string) {
    const room = conversationRoom(conversationId);
    this.server.in(userRoom(userId)).socketsLeave(room);
    if (await this.rbacService.hasPermission(userId, 'chat', 'read')) {
      this.notifyUser(userId, 'conversation:removed', { conversationId });
    }
  }

  async publishConversationDeleted(conversationId: string, memberIds: string[]) {
    const room = conversationRoom(conversationId);
    this.server.in(room).socketsLeave(room);
    await this.notifyAuthorizedUsers(memberIds, 'conversation:deleted', { conversationId });
  }

  async dispatchMessageSent(
    senderId: string,
    conversationId: string,
    message: { id: string; createdAt: Date; conversationId: string },
    memberUnreadCounts: { userId: string; unreadCount: number }[],
  ) {
    await this.publishMessageNew(message, memberUnreadCounts);
    ChatEvents.emit(ChatMessageSentEvent, {
      senderId,
      conversationId,
      messageId: message.id,
      createdAt: message.createdAt,
      memberIds: memberUnreadCounts.map(({ userId }) => userId),
    });
  }

  private parseConversationId(value: unknown): string {
    if (typeof value !== 'string') {
      throw new WsException('Conversation ID is required');
    }
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 64) {
      throw new WsException('Conversation ID is required');
    }
    return trimmed;
  }

  @SubscribeMessage('conversation:join')
  async joinConversation(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: { conversationId?: unknown },
  ) {
    const conversationId = this.parseConversationId(payload?.conversationId);
    await this.assertPermission(client.data.userId, 'chat', 'read');
    try {
      await this.chat.assertMember(client.data.userId, conversationId);
    } catch (error) {
      throw this.toWsError(error);
    }
    await client.join(conversationRoom(conversationId));
    return { data: { conversationId }, event: 'conversation:joined' };
  }

  @SubscribeMessage('conversation:leave')
  async leaveConversation(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: { conversationId?: unknown },
  ) {
    const conversationId = this.parseConversationId(payload?.conversationId);
    await this.assertPermission(client.data.userId, 'chat', 'read');
    await client.leave(conversationRoom(conversationId));
    return { data: { conversationId }, event: 'conversation:left' };
  }

  @SubscribeMessage('message:send')
  async sendMessage(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: { content?: unknown; conversationId?: unknown },
  ) {
    if (typeof payload?.conversationId !== 'string' || typeof payload.content !== 'string') {
      throw new WsException('A conversation ID and message content are required');
    }
    const conversationId = this.parseConversationId(payload.conversationId);
    if (payload.content.length > 4000) throw new WsException('Message is too long');
    await this.assertPermission(client.data.userId, 'chat', 'send');
    let sent: Awaited<ReturnType<ChatService['sendMessage']>>;
    try {
      sent = await this.chat.sendMessage(client.data.userId, conversationId, payload.content);
    } catch (error) {
      throw this.toWsError(error);
    }
    await this.dispatchMessageSent(
      client.data.userId,
      conversationId,
      sent.message,
      sent.memberUnreadCounts,
    );
    return { data: sent.message, event: 'message:sent' };
  }

  @SubscribeMessage('call:signal')
  async relayCallSignal(@ConnectedSocket() client: ChatSocket, @MessageBody() payload: CallSignal) {
    if (
      !payload ||
      typeof payload.conversationId !== 'string' ||
      !payload.conversationId.trim() ||
      payload.conversationId.length > 64 ||
      !['offer', 'answer', 'ice-candidate', 'end'].includes(payload.kind)
    ) {
      throw new WsException('Invalid call signal');
    }
    const conversationId = payload.conversationId.trim();
    await this.assertPermission(client.data.userId, 'chat', 'call');
    let participants: Awaited<ReturnType<ChatService['getDirectCallParticipants']>>;
    try {
      participants = await this.chat.getDirectCallParticipants(client.data.userId, conversationId);
    } catch (error) {
      throw this.toWsError(error);
    }
    const { peer, caller } = participants;
    await this.assertPermission(peer.id, 'chat', 'call');
    if (payload.kind === 'offer' || payload.kind === 'answer') {
      if (
        !payload.description ||
        typeof payload.description !== 'object' ||
        typeof payload.description.sdp !== 'string' ||
        !payload.description.sdp ||
        payload.description.sdp.length > 100_000 ||
        payload.description.type !== payload.kind
      ) {
        throw new WsException('Invalid session description');
      }
    }
    if (payload.kind === 'ice-candidate') {
      const cand = payload.candidate;
      const validSdpMid =
        cand?.sdpMid === undefined ||
        cand.sdpMid === null ||
        (typeof cand.sdpMid === 'string' && cand.sdpMid.length <= 64);
      const validSdpMLineIndex =
        cand?.sdpMLineIndex === undefined ||
        cand.sdpMLineIndex === null ||
        (typeof cand.sdpMLineIndex === 'number' &&
          Number.isInteger(cand.sdpMLineIndex) &&
          cand.sdpMLineIndex >= 0 &&
          cand.sdpMLineIndex <= 64);
      if (
        !cand ||
        typeof cand !== 'object' ||
        typeof cand.candidate !== 'string' ||
        cand.candidate.length > 4096 ||
        !validSdpMid ||
        !validSdpMLineIndex
      ) {
        throw new WsException('Invalid ICE candidate');
      }
    }

    const sanitizedDescription =
      (payload.kind === 'offer' || payload.kind === 'answer') && payload.description
        ? { sdp: payload.description.sdp, type: payload.description.type }
        : undefined;
    const sanitizedCandidate =
      payload.kind === 'ice-candidate' && payload.candidate
        ? {
            candidate: payload.candidate.candidate,
            ...(payload.candidate.sdpMid !== undefined ? { sdpMid: payload.candidate.sdpMid } : {}),
            ...(payload.candidate.sdpMLineIndex !== undefined
              ? { sdpMLineIndex: payload.candidate.sdpMLineIndex }
              : {}),
          }
        : undefined;

    if (payload.kind === 'offer' && sanitizedDescription?.type === 'offer') {
      this.storePendingCall({
        caller,
        conversationId,
        peerId: peer.id,
        callerSocketId: client.id,
        callerId: client.data.userId,
        description: { type: 'offer', sdp: sanitizedDescription.sdp },
      });
      ChatEvents.emit(ChatCallOfferEvent, {
        conversationId,
        peerId: peer.id,
        createdAt: new Date(),
        callerId: client.data.userId,
        callerName: caller.fullName || caller.username || 'User',
      });
    } else if (payload.kind === 'ice-candidate' && sanitizedCandidate) {
      this.bufferPendingCandidate(conversationId, client.data.userId, sanitizedCandidate);
    } else if (payload.kind === 'answer' || payload.kind === 'end') {
      this.clearPendingCall(conversationId);
    }
    this.server
      .to(conversationRoom(conversationId))
      .to(userRoom(peer.id))
      .except(userRoom(client.data.userId))
      .emit('call:signal', {
        conversationId,
        kind: payload.kind,
        ...(sanitizedDescription ? { description: sanitizedDescription } : {}),
        ...(sanitizedCandidate ? { candidate: sanitizedCandidate } : {}),
        sender: caller,
        senderId: client.data.userId,
      });
    return { data: { conversationId }, event: 'call:signal:sent' };
  }

  @SubscribeMessage('call:sync-pending')
  async syncPendingCalls(@ConnectedSocket() client: ChatSocket) {
    await this.assertPermission(client.data.userId, 'chat', 'call');
    const peerConversationIds = this.pendingCallsByPeer.get(client.data.userId);
    if (!peerConversationIds?.size) {
      return { data: { count: 0 }, event: 'call:pending:synced' };
    }
    const now = Date.now();
    let synced = 0;
    for (const conversationId of [...peerConversationIds]) {
      const pending = this.pendingCalls.get(conversationId);
      if (!pending || pending.expiresAt <= now) {
        this.clearPendingCall(conversationId);
        continue;
      }
      client.emit('call:signal', {
        kind: 'offer',
        sender: pending.caller,
        senderId: pending.callerId,
        description: pending.description,
        conversationId: pending.conversationId,
      });
      for (const candidate of pending.candidates) {
        client.emit('call:signal', {
          candidate,
          kind: 'ice-candidate',
          sender: pending.caller,
          senderId: pending.callerId,
          conversationId: pending.conversationId,
        });
      }
      synced += 1;
    }
    return { data: { count: synced }, event: 'call:pending:synced' };
  }

  private storePendingCall(input: {
    peerId: string;
    callerId: string;
    callerSocketId: string;
    conversationId: string;
    description: { sdp: string; type: 'offer' };
    caller: { id: string; fullName: null | string; username: null | string };
  }) {
    this.clearPendingCall(input.conversationId);
    const timeout = setTimeout(
      () => this.clearPendingCall(input.conversationId),
      PENDING_CALL_TTL_MS,
    );
    timeout.unref();
    this.pendingCalls.set(input.conversationId, {
      ...input,
      timeout,
      candidates: [],
      expiresAt: Date.now() + PENDING_CALL_TTL_MS,
    });
    const peerSet = this.pendingCallsByPeer.get(input.peerId) ?? new Set<string>();
    peerSet.add(input.conversationId);
    this.pendingCallsByPeer.set(input.peerId, peerSet);
  }

  private bufferPendingCandidate(
    conversationId: string,
    senderId: string,
    candidate: NonNullable<CallSignal['candidate']>,
  ) {
    const pending = this.pendingCalls.get(conversationId);
    if (!pending) return;
    if (pending.expiresAt <= Date.now()) {
      this.clearPendingCall(conversationId);
      return;
    }
    if (pending.callerId !== senderId || pending.candidates.length >= MAX_PENDING_CANDIDATES) {
      return;
    }
    pending.candidates.push(candidate);
  }

  private clearPendingCall(conversationId: string) {
    const pending = this.pendingCalls.get(conversationId);
    if (!pending) return;
    clearTimeout(pending.timeout);
    this.pendingCalls.delete(conversationId);
    const peerSet = this.pendingCallsByPeer.get(pending.peerId);
    if (peerSet) {
      peerSet.delete(conversationId);
      if (peerSet.size === 0) this.pendingCallsByPeer.delete(pending.peerId);
    }
  }

  private clearPendingCallsBySocket(socketId: string) {
    for (const [conversationId, pending] of this.pendingCalls.entries()) {
      if (pending.callerSocketId === socketId) {
        this.clearPendingCall(conversationId);
      }
    }
  }

  private clearPendingCallsByCaller(callerId: string) {
    for (const [conversationId, pending] of this.pendingCalls.entries()) {
      if (pending.callerId === callerId) {
        this.clearPendingCall(conversationId);
      }
    }
  }

  private toWsError(error: unknown): WsException {
    if (error instanceof WsException) return error;
    if (error instanceof HttpException) return new WsException(error.message);
    return new WsException('Operation failed');
  }

  private consumeRateLimit(socketId: string): boolean {
    const now = Date.now();
    const current = this.socketRateWindows.get(socketId);
    if (!current || current.resetAt <= now) {
      this.socketRateWindows.set(socketId, { count: 1, resetAt: now + WS_RATE_LIMIT_WINDOW_MS });
      return true;
    }
    if (current.count >= WS_RATE_LIMIT_MAX_PACKETS) {
      return false;
    }
    current.count += 1;
    return true;
  }

  private async authenticate(client: ChatSocket): Promise<SocketIdentity> {
    const token = client.handshake.auth?.token;
    if (typeof token !== 'string' || !token) throw new WsException('Authentication required');

    const secret = this.config.get<string>('JWT_SECRET')?.trim();
    if (!secret) throw new WsException('Authentication configuration error');

    const identity = await this.jwt.verifyAsync<SocketIdentity>(token, { secret });
    if (
      !identity.sub ||
      !identity.sessionId ||
      !identity.exp ||
      identity.exp * 1000 <= Date.now() ||
      !(await this.isSessionActive(client, identity))
    ) {
      throw new WsException('Invalid session');
    }

    return identity;
  }

  private async assertPermission(userId: string, resource: string, action: string) {
    const allowed = await this.rbacService.hasPermission(userId, resource, action);

    if (!allowed) throw new WsException('Insufficient permissions');
  }

  private async isSessionActive(
    client: ChatSocket,
    identity: SocketIdentity | ChatSocket['data'] = client.data,
    useCache = false,
  ): Promise<boolean> {
    const userId = 'sub' in identity ? identity.sub : identity.userId;
    const sessionId = identity.sessionId;
    const tokenExpiresAt = 'exp' in identity ? identity.exp * 1000 : identity.tokenExpiresAt;
    if (!sessionId) return false;
    const nowMs = Date.now();
    if (tokenExpiresAt <= nowMs) {
      this.sessionActiveCache.delete(sessionId);
      return false;
    }

    if (useCache) {
      const cached = this.sessionActiveCache.get(sessionId);
      if (cached && cached.expiresAt > nowMs) {
        return cached.active;
      }
    }

    const now = new Date(nowMs);
    const session = await this.prisma.session.findFirst({
      select: { id: true },
      where: {
        userId,
        id: sessionId,
        expiresAt: { gt: now },
        user: { isActive: true },
        absoluteExpiresAt: { gt: now },
      },
    });

    const active =
      Boolean(session) &&
      (await this.rbacService.hasAnyPermission(userId, SOCKET_REQUIRED_PERMISSIONS));
    this.sessionActiveCache.set(sessionId, {
      active,
      userId,
      expiresAt: Math.min(tokenExpiresAt, nowMs + SESSION_CACHE_TTL_MS),
    });

    return active;
  }
}
