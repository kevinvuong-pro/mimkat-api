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
import type { Socket, Server, Namespace } from 'socket.io';
import { Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';

import {
  SessionEvents,
  SessionRevokedEvent,
  type SessionRevokedPayload,
} from '@/common/events/session-events';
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
  kind: 'offer' | 'answer' | 'ice-candidate' | 'end';
  description?: { type: 'offer' | 'answer'; sdp: string };
  candidate?: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null };
}

interface PendingCall {
  peerId: string;
  callerId: string;
  expiresAt: number;
  conversationId: string;
  timeout: NodeJS.Timeout;
  description: { type: 'offer'; sdp: string };
  caller: { id: string; fullName: string | null; username: string | null };
  candidates: Array<{ candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null }>;
}

const PENDING_CALL_TTL_MS = 60_000;
const MAX_PENDING_CANDIDATES = 50;

const userRoom = (userId: string) => `user:${userId}`;
const sessionRoom = (sessionId: string) => `session:${sessionId}`;
const conversationRoom = (conversationId: string) => `conversation:${conversationId}`;

const SOCKET_REQUIRED_PERMISSIONS = [
  { resource: 'chat', action: 'read' },
  { resource: 'chat', action: 'send' },
  { resource: 'chat', action: 'call' },
  { resource: 'notifications', action: 'read' },
];

@WebSocketGateway({
  namespace: '/chat',
  transports: ['websocket', 'polling'],
  cors: {
    origin: process.env.CORS_ORIGIN
      ? process.env.CORS_ORIGIN.split(',')
          .map((origin) => origin.trim())
          .filter(Boolean)
      : process.env.NODE_ENV === 'production'
        ? false
        : '*',
    credentials: false,
  },
})
export class ChatGateway implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatGateway.name);
  private readonly socketTimers = new Map<string, SocketTimers>();
  private readonly pendingCalls = new Map<string, PendingCall>();
  private readonly handleSessionRevoked = ({ userId, sessionIds }: SessionRevokedPayload) => {
    if (!this.server) return;
    if (sessionIds?.length) {
      for (const sessionId of sessionIds) {
        this.server.in(sessionRoom(sessionId)).disconnectSockets(true);
      }
      return;
    }
    if (userId) {
      this.server.in(userRoom(userId)).disconnectSockets(true);
    }
  };

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly chat: ChatService,
    private readonly presence: PresenceService,
    private readonly rbacService: RbacService,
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
            void this.isSessionActive(client)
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
    this.socketTimers.set(client.id, { sessionCheck, tokenExpiry });
  }

  handleDisconnect(client: ChatSocket) {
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
        conversationId: message.conversationId,
        message,
        unreadCount,
      });
    }
  }

  async publishConversationNew(
    conversation: { id: string; title: string | null; type: string; updatedAt: Date | string },
    memberIds: string[],
  ) {
    const allowedUserIds = await this.rbacService.filterUserIdsWithPermission(
      memberIds,
      'chat',
      'read',
    );
    for (const userId of allowedUserIds) {
      this.notifyUser(userId, 'conversation:new', conversation);
    }
  }

  async publishNotification(
    userId: string,
    notification: {
      id: string;
      type: string;
      title: string;
      body: string | null;
      url: string | null;
      createdAt: Date | string;
    },
  ) {
    if (!(await this.rbacService.hasPermission(userId, 'notifications', 'read'))) return;
    this.notifyUser(userId, 'notification:new', notification);
  }

  async publishConversationUpdated(conversationId: string, memberIds: string[]) {
    const allowedUserIds = await this.rbacService.filterUserIdsWithPermission(
      memberIds,
      'chat',
      'read',
    );
    for (const userId of allowedUserIds) {
      this.notifyUser(userId, 'conversation:updated', { conversationId });
    }
  }

  async removeUserFromConversation(conversationId: string, userId: string) {
    const room = conversationRoom(conversationId);
    this.server.in(userRoom(userId)).socketsLeave(room);
    if (await this.rbacService.hasPermission(userId, 'chat', 'read')) {
      this.server.to(userRoom(userId)).emit('conversation:removed', { conversationId });
    }
  }

  async publishConversationDeleted(conversationId: string, memberIds: string[]) {
    const room = conversationRoom(conversationId);
    this.server.in(room).socketsLeave(room);
    const allowedUserIds = await this.rbacService.filterUserIdsWithPermission(
      memberIds,
      'chat',
      'read',
    );
    for (const userId of allowedUserIds) {
      this.server.to(userRoom(userId)).emit('conversation:deleted', { conversationId });
    }
  }

  @SubscribeMessage('conversation:join')
  async joinConversation(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: { conversationId?: string },
  ) {
    if (!payload?.conversationId) throw new WsException('Conversation ID is required');
    await this.assertPermission(client.data.userId, 'chat', 'read');
    await this.chat.assertMember(client.data.userId, payload.conversationId);
    await client.join(conversationRoom(payload.conversationId));
    return { event: 'conversation:joined', data: { conversationId: payload.conversationId } };
  }

  @SubscribeMessage('conversation:leave')
  async leaveConversation(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: { conversationId?: string },
  ) {
    if (!payload?.conversationId) throw new WsException('Conversation ID is required');
    await this.assertPermission(client.data.userId, 'chat', 'read');
    await client.leave(conversationRoom(payload.conversationId));
    return { event: 'conversation:left', data: { conversationId: payload.conversationId } };
  }

  @SubscribeMessage('message:send')
  async sendMessage(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: { conversationId?: string; content?: string },
  ) {
    if (!payload?.conversationId || typeof payload.content !== 'string') {
      throw new WsException('A conversation ID and message content are required');
    }
    if (payload.content.length > 4000) throw new WsException('Message is too long');
    await this.assertPermission(client.data.userId, 'chat', 'send');
    const { message, memberUnreadCounts } = await this.chat.sendMessage(
      client.data.userId,
      payload.conversationId,
      payload.content,
    );
    await this.publishMessageNew(message, memberUnreadCounts);
    ChatEvents.emit(ChatMessageSentEvent, {
      conversationId: payload.conversationId,
      senderId: client.data.userId,
      memberIds: memberUnreadCounts.map(({ userId }) => userId),
      messageId: message.id,
      createdAt: message.createdAt,
    });
    return { event: 'message:sent', data: message };
  }

  @SubscribeMessage('call:signal')
  async relayCallSignal(@ConnectedSocket() client: ChatSocket, @MessageBody() payload: CallSignal) {
    if (
      !payload?.conversationId ||
      !['offer', 'answer', 'ice-candidate', 'end'].includes(payload.kind)
    ) {
      throw new WsException('Invalid call signal');
    }
    await this.assertPermission(client.data.userId, 'chat', 'call');
    const { caller, peer } = await this.chat.getDirectCallParticipants(
      client.data.userId,
      payload.conversationId,
    );
    await this.assertPermission(peer.id, 'chat', 'call');
    if (payload.kind === 'offer' || payload.kind === 'answer') {
      if (
        !payload.description?.sdp ||
        payload.description.sdp.length > 100_000 ||
        payload.description.type !== payload.kind
      ) {
        throw new WsException('Invalid session description');
      }
    }
    if (
      payload.kind === 'ice-candidate' &&
      (!payload.candidate?.candidate || payload.candidate.candidate.length > 4096)
    ) {
      throw new WsException('Invalid ICE candidate');
    }
    if (payload.kind === 'offer' && payload.description?.type === 'offer') {
      this.storePendingCall({
        conversationId: payload.conversationId,
        callerId: client.data.userId,
        peerId: peer.id,
        caller,
        description: { type: 'offer', sdp: payload.description.sdp },
      });
      ChatEvents.emit(ChatCallOfferEvent, {
        conversationId: payload.conversationId,
        callerId: client.data.userId,
        callerName: caller.fullName || caller.username || 'User',
        peerId: peer.id,
        createdAt: new Date(),
      });
    } else if (payload.kind === 'ice-candidate' && payload.candidate) {
      this.bufferPendingCandidate(payload.conversationId, client.data.userId, payload.candidate);
    } else if (payload.kind === 'answer' || payload.kind === 'end') {
      this.clearPendingCall(payload.conversationId);
    }
    this.server
      .to(conversationRoom(payload.conversationId))
      .to(userRoom(peer.id))
      .except(userRoom(client.data.userId))
      .emit('call:signal', {
        ...payload,
        senderId: client.data.userId,
        sender: caller,
      });
    return { event: 'call:signal:sent', data: { conversationId: payload.conversationId } };
  }

  @SubscribeMessage('call:sync-pending')
  async syncPendingCalls(@ConnectedSocket() client: ChatSocket) {
    await this.assertPermission(client.data.userId, 'chat', 'call');
    const now = Date.now();
    let synced = 0;
    for (const [conversationId, pending] of this.pendingCalls.entries()) {
      if (pending.expiresAt <= now) {
        this.clearPendingCall(conversationId);
        continue;
      }
      if (pending.peerId !== client.data.userId) continue;
      client.emit('call:signal', {
        conversationId: pending.conversationId,
        kind: 'offer',
        description: pending.description,
        senderId: pending.callerId,
        sender: pending.caller,
      });
      for (const candidate of pending.candidates) {
        client.emit('call:signal', {
          conversationId: pending.conversationId,
          kind: 'ice-candidate',
          candidate,
          senderId: pending.callerId,
          sender: pending.caller,
        });
      }
      synced += 1;
    }
    return { event: 'call:pending:synced', data: { count: synced } };
  }

  private storePendingCall(input: {
    conversationId: string;
    callerId: string;
    peerId: string;
    caller: { id: string; fullName: string | null; username: string | null };
    description: { type: 'offer'; sdp: string };
  }) {
    this.clearPendingCall(input.conversationId);
    const timeout = setTimeout(
      () => this.clearPendingCall(input.conversationId),
      PENDING_CALL_TTL_MS,
    );
    timeout.unref();
    this.pendingCalls.set(input.conversationId, {
      ...input,
      candidates: [],
      expiresAt: Date.now() + PENDING_CALL_TTL_MS,
      timeout,
    });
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
  }

  private clearPendingCallsByCaller(callerId: string) {
    for (const [conversationId, pending] of this.pendingCalls.entries()) {
      if (pending.callerId === callerId) {
        this.clearPendingCall(conversationId);
      }
    }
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
  ): Promise<boolean> {
    const userId = 'sub' in identity ? identity.sub : identity.userId;
    const sessionId = identity.sessionId;
    const tokenExpiresAt = 'exp' in identity ? identity.exp * 1000 : identity.tokenExpiresAt;
    if (!sessionId) return false;
    const now = new Date();
    if (tokenExpiresAt <= now.getTime()) return false;
    const session = await this.prisma.session.findFirst({
      where: {
        id: sessionId,
        userId,
        expiresAt: { gt: now },
        absoluteExpiresAt: { gt: now },
        user: { isActive: true },
      },
      select: { id: true },
    });
    if (!session) return false;
    return this.rbacService.hasAnyPermission(userId, SOCKET_REQUIRED_PERMISSIONS);
  }
}
