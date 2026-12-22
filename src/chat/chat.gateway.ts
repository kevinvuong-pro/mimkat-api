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
import { ChatEvents, ChatMessageSentEvent } from '@/common/events/chat-events';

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

const SESSION_CACHE_TTL_MS = 10_000;
const MAX_SESSION_CACHE_ENTRIES = 5_000;
const WS_RATE_LIMIT_WINDOW_MS = 10_000;
const WS_RATE_LIMIT_MAX_PACKETS = 60;

const userRoom = (userId: string) => `user:${userId}`;
const sessionRoom = (sessionId: string) => `session:${sessionId}`;
const conversationRoom = (conversationId: string) => `conversation:${conversationId}`;

const SOCKET_REQUIRED_PERMISSIONS = [
  { action: 'read', resource: 'chat' },
  { action: 'send', resource: 'chat' },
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
  private readonly sessionActiveCache = new Map<
    string,
    { userId: string; active: boolean; expiresAt: number }
  >();
  private readonly sessionCheckInFlight = new Map<string, Promise<boolean>>();
  private readonly socketRateWindows = new Map<string, { count: number; resetAt: number }>();
  private readonly handleSessionRevoked = ({ userId, sessionIds }: SessionRevokedPayload) => {
    if (sessionIds?.length) {
      for (const sessionId of sessionIds) {
        this.sessionActiveCache.delete(sessionId);
        this.sessionCheckInFlight.delete(sessionId);
        this.server?.in(sessionRoom(sessionId)).disconnectSockets(true);
      }
      return;
    }
    if (userId) {
      for (const [sessionId, cached] of this.sessionActiveCache.entries()) {
        if (cached.userId === userId) {
          this.sessionActiveCache.delete(sessionId);
          this.sessionCheckInFlight.delete(sessionId);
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
    this.sessionActiveCache.clear();
    this.sessionCheckInFlight.clear();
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
              .then((active) => {
                if (!active) {
                  packetNext(new Error('Session is no longer active'));
                  client.disconnect(true);
                  return;
                }
                packetNext();
              })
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
    this.socketRateWindows.delete(client.id);
    if (client.data?.userId) {
      this.presence.remove(client.data.userId);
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
    conversation: {
      id: string;
      type: string;
      title: null | string;
      unreadCount?: number;
      updatedAt: Date | string;
    },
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
        this.sessionActiveCache.delete(sessionId);
        this.sessionActiveCache.set(sessionId, cached);
        return cached.active;
      }

      const inFlight = this.sessionCheckInFlight.get(sessionId);
      if (inFlight) {
        return inFlight;
      }
    }

    const checkPromise = (async () => {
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

      if (this.sessionActiveCache.size >= MAX_SESSION_CACHE_ENTRIES) {
        for (const [key, entry] of this.sessionActiveCache.entries()) {
          if (entry.expiresAt <= nowMs) {
            this.sessionActiveCache.delete(key);
          }
        }
        if (this.sessionActiveCache.size >= MAX_SESSION_CACHE_ENTRIES) {
          const oldestKey = this.sessionActiveCache.keys().next().value;
          if (oldestKey) this.sessionActiveCache.delete(oldestKey);
        }
      }

      this.sessionActiveCache.delete(sessionId);
      this.sessionActiveCache.set(sessionId, {
        active,
        userId,
        expiresAt: Math.min(tokenExpiresAt, nowMs + SESSION_CACHE_TTL_MS),
      });

      return active;
    })();

    this.sessionCheckInFlight.set(sessionId, checkPromise);
    try {
      return await checkPromise;
    } finally {
      if (this.sessionCheckInFlight.get(sessionId) === checkPromise) {
        this.sessionCheckInFlight.delete(sessionId);
      }
    }
  }
}
