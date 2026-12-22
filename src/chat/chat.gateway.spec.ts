import type { Server, Socket } from 'socket.io';
import { WsException } from '@nestjs/websockets';

import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { SessionEvents, SessionRevokedEvent } from '@/common/events/session-events';

describe('ChatGateway', () => {
  const chat = {
    sendMessage: jest.fn(),
    assertMember: jest.fn(),
  };
  const prisma = {};
  const jwt = {};
  const config = {};
  const presence = { add: jest.fn(), remove: jest.fn(), isOnline: jest.fn() };
  const rbacService = {
    hasPermission: jest.fn(),
    hasAnyPermission: jest.fn(),
    filterUserIdsWithPermission: jest.fn(),
  };
  const gateway = new ChatGateway(
    jwt as never,
    chat as unknown as ChatService,
    config as never,
    prisma as unknown as PrismaService,
    rbacService as unknown as RbacService,
    presence as never,
  );
  const emit = jest.fn();
  const except = jest.fn().mockReturnValue({ emit });
  const operator = { except, to: jest.fn() };
  operator.to.mockReturnValue(operator);
  const socketServer = { to: jest.fn().mockReturnValue(operator) };
  gateway.server = socketServer as unknown as Server;

  beforeEach(() => {
    gateway.onModuleDestroy();
    jest.clearAllMocks();
    rbacService.hasPermission.mockResolvedValue(true);
    rbacService.hasAnyPermission.mockResolvedValue(true);
    rbacService.filterUserIdsWithPermission.mockImplementation((userIds: string[]) =>
      Promise.resolve(userIds),
    );
    socketServer.to.mockReturnValue(operator);
    operator.to.mockReturnValue(operator);
    except.mockReturnValue({ emit });
  });

  it('rejects socket actions when the user lacks the required chat RBAC permission', async () => {
    rbacService.hasPermission.mockResolvedValue(false);
    const client = {
      id: 'socket-a',
      join: jest.fn(),
      data: { userId: 'user-a' },
    } as unknown as Socket;

    await expect(
      gateway.joinConversation(client, { conversationId: 'conv-1' }),
    ).rejects.toBeInstanceOf(WsException);
    await expect(
      gateway.sendMessage(client, { content: 'hi', conversationId: 'conv-1' }),
    ).rejects.toBeInstanceOf(WsException);
    expect(chat.assertMember).not.toHaveBeenCalled();
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it('only delivers message:new events to members with chat/read permission', async () => {
    rbacService.filterUserIdsWithPermission.mockResolvedValue(['user-a']);
    const roomOperator = { emit: jest.fn() };
    socketServer.to.mockReturnValue(roomOperator);

    await gateway.publishMessageNew({ conversationId: 'conv-1' }, [
      { unreadCount: 1, userId: 'user-a' },
      { unreadCount: 1, userId: 'user-b' },
    ]);

    expect(rbacService.filterUserIdsWithPermission).toHaveBeenCalledWith(
      ['user-a', 'user-b'],
      'chat',
      'read',
    );
    expect(socketServer.to).toHaveBeenCalledTimes(1);
    expect(socketServer.to).toHaveBeenCalledWith('user:user-a');
    expect(roomOperator.emit).toHaveBeenCalledWith('message:new', {
      unreadCount: 1,
      conversationId: 'conv-1',
      message: { conversationId: 'conv-1' },
    });
  });

  it('rejects non-string array/object conversationId payloads', async () => {
    const client = { id: 'socket-a', data: { userId: 'user-a' } } as unknown as Socket;

    await expect(
      gateway.joinConversation(client, { conversationId: ['array-id'] as unknown }),
    ).rejects.toBeInstanceOf(WsException);
  });

  it('evicts only the revoked user sessions from sessionActiveCache on userId revocation', () => {
    const disconnectSockets = jest.fn();
    (socketServer as unknown as { in: jest.Mock }).in = jest
      .fn()
      .mockReturnValue({ disconnectSockets });
    const cache = (
      gateway as unknown as {
        sessionActiveCache: Map<string, { userId: string; active: boolean; expiresAt: number }>;
      }
    ).sessionActiveCache;

    gateway.onModuleInit();
    try {
      cache.set('sess-1', { active: true, userId: 'user-1', expiresAt: Date.now() + 10_000 });
      cache.set('sess-2', { active: true, userId: 'user-2', expiresAt: Date.now() + 10_000 });

      SessionEvents.emit(SessionRevokedEvent, { userId: 'user-1' });

      expect(cache.has('sess-1')).toBe(false);
      expect(cache.has('sess-2')).toBe(true);
    } finally {
      gateway.onModuleDestroy();
    }
  });
});
