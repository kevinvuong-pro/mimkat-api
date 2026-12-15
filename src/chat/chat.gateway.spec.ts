import type { Server, Socket } from 'socket.io';
import { WsException } from '@nestjs/websockets';

import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ChatEvents, ChatCallOfferEvent } from '@/common/events/chat-events';
import { SessionEvents, SessionRevokedEvent } from '@/common/events/session-events';

describe('ChatGateway', () => {
  const chat = {
    sendMessage: jest.fn(),
    assertMember: jest.fn(),
    getDirectCallParticipants: jest.fn(),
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

  it('relays direct-call offers to the peer user room and includes caller details', async () => {
    chat.getDirectCallParticipants.mockResolvedValue({
      peer: { id: 'user-b', fullName: 'Peer', username: 'peer' },
      caller: { id: 'user-a', fullName: 'Caller', username: 'caller' },
    });
    const client = { id: 'socket-a', data: { userId: 'user-a' } } as unknown as Socket;

    await gateway.relayCallSignal(client, {
      kind: 'offer',
      conversationId: 'direct-thread',
      description: { type: 'offer', sdp: 'offer-sdp' },
    });

    expect(chat.getDirectCallParticipants).toHaveBeenCalledWith('user-a', 'direct-thread');
    expect(socketServer.to).toHaveBeenCalledWith('conversation:direct-thread');
    expect(operator.to).toHaveBeenCalledWith('user:user-b');
    expect(except).toHaveBeenCalledWith('user:user-a');
    expect(emit).toHaveBeenCalledWith('call:signal', {
      kind: 'offer',
      senderId: 'user-a',
      conversationId: 'direct-thread',
      description: { type: 'offer', sdp: 'offer-sdp' },
      sender: { id: 'user-a', fullName: 'Caller', username: 'caller' },
    });
  });

  it('rejects call signaling when the caller is not a direct-chat member', async () => {
    chat.getDirectCallParticipants.mockRejectedValue(new WsException('Private chat only'));
    const client = { id: 'socket-a', data: { userId: 'user-a' } } as unknown as Socket;

    await expect(
      gateway.relayCallSignal(client, {
        kind: 'offer',
        conversationId: 'group-thread',
        description: { type: 'offer', sdp: 'offer-sdp' },
      }),
    ).rejects.toBeInstanceOf(WsException);
    expect(socketServer.to).not.toHaveBeenCalled();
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
    await expect(
      gateway.relayCallSignal(client, {
        kind: 'offer',
        conversationId: 'direct-thread',
        description: { type: 'offer', sdp: 'offer-sdp' },
      }),
    ).rejects.toBeInstanceOf(WsException);
    expect(chat.assertMember).not.toHaveBeenCalled();
    expect(chat.sendMessage).not.toHaveBeenCalled();
    expect(chat.getDirectCallParticipants).not.toHaveBeenCalled();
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

  it('stores pending offer and ICE candidates, emits push event, and replays them on call:sync-pending', async () => {
    chat.getDirectCallParticipants.mockResolvedValue({
      peer: { id: 'user-b', fullName: 'Peer', username: 'peer' },
      caller: { id: 'user-a', fullName: 'Caller', username: 'caller' },
    });
    const offerListener = jest.fn();
    ChatEvents.on(ChatCallOfferEvent, offerListener);

    try {
      const callerClient = { id: 'socket-a', data: { userId: 'user-a' } } as unknown as Socket;
      await gateway.relayCallSignal(callerClient, {
        kind: 'offer',
        conversationId: 'direct-sync',
        description: { type: 'offer', sdp: 'offer-sdp' },
      });
      await gateway.relayCallSignal(callerClient, {
        kind: 'ice-candidate',
        conversationId: 'direct-sync',
        candidate: { candidate: 'candidate:1 1 UDP 2122252543 192.0.2.1 54321 typ host' },
      });
      await gateway.relayCallSignal(callerClient, {
        kind: 'ice-candidate',
        conversationId: 'direct-sync',
        candidate: { sdpMid: '0', candidate: '', sdpMLineIndex: 0 },
      });

      expect(offerListener).toHaveBeenCalledWith(
        expect.objectContaining({
          peerId: 'user-b',
          callerId: 'user-a',
          callerName: 'Caller',
          conversationId: 'direct-sync',
        }),
      );

      const peerEmit = jest.fn();
      const peerClient = {
        emit: peerEmit,
        id: 'socket-b',
        data: { userId: 'user-b' },
      } as unknown as Socket;

      const syncResult = await gateway.syncPendingCalls(peerClient);
      expect(syncResult).toEqual({ data: { count: 1 }, event: 'call:pending:synced' });
      expect(peerEmit).toHaveBeenNthCalledWith(1, 'call:signal', {
        kind: 'offer',
        senderId: 'user-a',
        conversationId: 'direct-sync',
        description: { type: 'offer', sdp: 'offer-sdp' },
        sender: { id: 'user-a', fullName: 'Caller', username: 'caller' },
      });
      expect(peerEmit).toHaveBeenNthCalledWith(2, 'call:signal', {
        senderId: 'user-a',
        kind: 'ice-candidate',
        conversationId: 'direct-sync',
        sender: { id: 'user-a', fullName: 'Caller', username: 'caller' },
        candidate: { candidate: 'candidate:1 1 UDP 2122252543 192.0.2.1 54321 typ host' },
      });

      await gateway.relayCallSignal(callerClient, {
        kind: 'end',
        conversationId: 'direct-sync',
      });
      peerEmit.mockClear();

      const afterEndResult = await gateway.syncPendingCalls(peerClient);
      expect(afterEndResult).toEqual({ data: { count: 0 }, event: 'call:pending:synced' });
      expect(peerEmit).not.toHaveBeenCalled();
    } finally {
      ChatEvents.off(ChatCallOfferEvent, offerListener);
      gateway.onModuleDestroy();
    }
  });

  it('rejects non-string array/object SDP, ICE candidate, and conversationId payloads', async () => {
    chat.getDirectCallParticipants.mockResolvedValue({
      peer: { id: 'user-b', fullName: 'Peer', username: 'peer' },
      caller: { id: 'user-a', fullName: 'Caller', username: 'caller' },
    });
    const client = { id: 'socket-a', data: { userId: 'user-a' } } as unknown as Socket;

    await expect(
      gateway.joinConversation(client, { conversationId: ['array-id'] as unknown }),
    ).rejects.toBeInstanceOf(WsException);

    await expect(
      gateway.relayCallSignal(client, {
        kind: 'offer',
        conversationId: 'direct-thread',
        description: { type: 'offer', sdp: ['A'.repeat(500)] as unknown as string },
      }),
    ).rejects.toThrow('Invalid session description');

    await expect(
      gateway.relayCallSignal(client, {
        kind: 'ice-candidate',
        conversationId: 'direct-thread',
        candidate: {
          sdpMLineIndex: 999,
          candidate: 'candidate:1 1 UDP 1 127.0.0.1 9999 typ host',
        },
      }),
    ).rejects.toThrow('Invalid ICE candidate');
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

  it('notifies the peer with a call end signal when the caller disconnects during a pending call', async () => {
    chat.getDirectCallParticipants.mockResolvedValue({
      peer: { id: 'user-b', fullName: 'Peer', username: 'peer' },
      caller: { id: 'user-a', fullName: 'Caller', username: 'caller' },
    });
    const callerSocket = { id: 'socket-a', data: { userId: 'user-a' } } as unknown as Socket;
    const peerEmit = jest.fn();
    socketServer.to.mockImplementation((room: string) => {
      if (room === 'user:user-b') {
        return { ...operator, emit: peerEmit };
      }
      return operator;
    });

    await gateway.relayCallSignal(callerSocket, {
      kind: 'offer',
      conversationId: 'direct-thread',
      description: { type: 'offer', sdp: 'offer-sdp' },
    });

    presence.isOnline.mockReturnValue(false);
    gateway.handleDisconnect(callerSocket);

    expect(socketServer.to).toHaveBeenCalledWith('user:user-b');
    expect(peerEmit).toHaveBeenCalledWith('call:signal', {
      kind: 'end',
      senderId: 'user-a',
      conversationId: 'direct-thread',
      sender: { id: 'user-a', fullName: 'Caller', username: 'caller' },
    });
  });
});
