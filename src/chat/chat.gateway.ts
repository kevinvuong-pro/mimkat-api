import {
  MessageBody,
  WsException,
  ConnectedSocket,
  WebSocketServer,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { Socket, Server, Namespace } from 'socket.io';

import { ChatService } from '@/chat/chat.service';
import { PrismaService } from '@/prisma/prisma.service';
import { PresenceService } from '@/chat/presence.service';
import { ChatEvents, ChatMessageSentEvent } from '@/chat/chat-events';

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

const userRoom = (userId: string) => `user:${userId}`;
const conversationRoom = (conversationId: string) => `conversation:${conversationId}`;

@WebSocketGateway({
  namespace: '/chat',
  transports: ['websocket', 'polling'],
  cors: {
    origin: process.env.CORS_ORIGIN
      ? process.env.CORS_ORIGIN.split(',')
          .map((origin) => origin.trim())
          .filter(Boolean)
      : '*',
    credentials: false,
  },
})
export class ChatGateway {
  private readonly logger = new Logger(ChatGateway.name);
  private readonly socketTimers = new WeakMap<Socket, SocketTimers>();

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly chat: ChatService,
    private readonly presence: PresenceService,
  ) {}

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
    void Promise.resolve(client.join(userRoom(client.data.userId))).catch((error: unknown) => {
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
    const tokenExpiry = setTimeout(
      () => client.disconnect(true),
      Math.max(0, client.data.tokenExpiresAt - Date.now()),
    );
    this.socketTimers.set(client, { sessionCheck, tokenExpiry });
  }

  handleDisconnect(client: ChatSocket) {
    this.presence.remove(client.data.userId);
    const timers = this.socketTimers.get(client);
    if (!timers) return;
    clearInterval(timers.sessionCheck);
    clearTimeout(timers.tokenExpiry);
    this.socketTimers.delete(client);
  }

  notifyUser(userId: string, event: string, payload: unknown) {
    this.server.to(userRoom(userId)).emit(event, payload);
  }

  isOnline(userId: string) {
    return this.presence.isOnline(userId);
  }

  publishMessageNew(
    message: { conversationId: string },
    memberUnreadCounts: { userId: string; unreadCount: number }[],
  ) {
    for (const { userId, unreadCount } of memberUnreadCounts) {
      this.notifyUser(userId, 'message:new', {
        conversationId: message.conversationId,
        message,
        unreadCount,
      });
    }
  }

  publishConversationNew(
    conversation: { id: string; title: string | null; type: string; updatedAt: Date | string },
    memberIds: string[],
  ) {
    for (const userId of memberIds) {
      this.notifyUser(userId, 'conversation:new', conversation);
    }
  }

  publishNotification(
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
    this.notifyUser(userId, 'notification:new', notification);
  }

  publishMessage(message: { conversationId: string }) {
    this.server.to(conversationRoom(message.conversationId)).emit('message:new', message);
  }

  removeUserFromConversation(conversationId: string, userId: string) {
    const room = conversationRoom(conversationId);
    this.server.in(userRoom(userId)).socketsLeave(room);
    this.server.to(userRoom(userId)).emit('conversation:removed', { conversationId });
  }

  publishConversationDeleted(conversationId: string, memberIds: string[]) {
    const room = conversationRoom(conversationId);
    this.server.to(room).emit('conversation:deleted', { conversationId });
    this.server.in(room).socketsLeave(room);
    for (const userId of memberIds) {
      this.server.to(userRoom(userId)).emit('conversation:deleted', { conversationId });
    }
  }

  @SubscribeMessage('conversation:join')
  async joinConversation(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: { conversationId?: string },
  ) {
    if (!payload?.conversationId) throw new WsException('Conversation ID is required');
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
    const { message, memberUnreadCounts } = await this.chat.sendMessage(
      client.data.userId,
      payload.conversationId,
      payload.content,
    );
    this.publishMessageNew(message, memberUnreadCounts);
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
    const { caller, peer } = await this.chat.getDirectCallParticipants(
      client.data.userId,
      payload.conversationId,
    );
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

  private async authenticate(client: ChatSocket): Promise<SocketIdentity> {
    const token = client.handshake.auth?.token;
    if (typeof token !== 'string' || !token) throw new WsException('Authentication required');
    const identity = await this.jwt.verifyAsync<SocketIdentity>(token, {
      secret: this.config.get<string>('JWT_SECRET') || 'default-secret',
    });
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
    return Boolean(session);
  }
}
