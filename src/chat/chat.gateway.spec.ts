import type { Server, Socket } from 'socket.io';
import { WsException } from '@nestjs/websockets';

import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ChatEvents, ChatCallOfferEvent } from '@/common/events/chat-events';

describe('ChatGateway', () => {
  const chat = {
    assertMember: jest.fn(),
    sendMessage: jest.fn(),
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
    config as never,
    prisma as unknown as PrismaService,
    chat as unknown as ChatService,
    presence as never,
    rbacService as unknown as RbacService,
  );
  const emit = jest.fn();
  const except = jest.fn().mockReturnValue({ emit });
  const operator = { to: jest.fn(), except };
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
      caller: { id: 'user-a', fullName: 'Caller', username: 'caller' },
      peer: { id: 'user-b', fullName: 'Peer', username: 'peer' },
    });
    const client = { id: 'socket-a', data: { userId: 'user-a' } } as unknown as Socket;

    await gateway.relayCallSignal(client, {
      conversationId: 'direct-thread',
      kind: 'offer',
      description: { type: 'offer', sdp: 'offer-sdp' },
    });

    expect(chat.getDirectCallParticipants).toHaveBeenCalledWith('user-a', 'direct-thread');
    expect(socketServer.to).toHaveBeenCalledWith('conversation:direct-thread');
    expect(operator.to).toHaveBeenCalledWith('user:user-b');
    expect(except).toHaveBeenCalledWith('user:user-a');
    expect(emit).toHaveBeenCalledWith('call:signal', {
      conversationId: 'direct-thread',
      kind: 'offer',
      description: { type: 'offer', sdp: 'offer-sdp' },
      senderId: 'user-a',
      sender: { id: 'user-a', fullName: 'Caller', username: 'caller' },
    });
  });

  it('rejects call signaling when the caller is not a direct-chat member', async () => {
    chat.getDirectCallParticipants.mockRejectedValue(new WsException('Private chat only'));
    const client = { id: 'socket-a', data: { userId: 'user-a' } } as unknown as Socket;

    await expect(
      gateway.relayCallSignal(client, {
        conversationId: 'group-thread',
        kind: 'offer',
        description: { type: 'offer', sdp: 'offer-sdp' },
      }),
    ).rejects.toBeInstanceOf(WsException);
    expect(socketServer.to).not.toHaveBeenCalled();
  });

  it('rejects socket actions when the user lacks the required chat RBAC permission', async () => {
    rbacService.hasPermission.mockResolvedValue(false);
    const client = {
      id: 'socket-a',
      data: { userId: 'user-a' },
      join: jest.fn(),
    } as unknown as Socket;

    await expect(
      gateway.joinConversation(client, { conversationId: 'conv-1' }),
    ).rejects.toBeInstanceOf(WsException);
    await expect(
      gateway.sendMessage(client, { conversationId: 'conv-1', content: 'hi' }),
    ).rejects.toBeInstanceOf(WsException);
    await expect(
      gateway.relayCallSignal(client, {
        conversationId: 'direct-thread',
        kind: 'offer',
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
      { userId: 'user-a', unreadCount: 1 },
      { userId: 'user-b', unreadCount: 1 },
    ]);

    expect(rbacService.filterUserIdsWithPermission).toHaveBeenCalledWith(
      ['user-a', 'user-b'],
      'chat',
      'read',
    );
    expect(socketServer.to).toHaveBeenCalledTimes(1);
    expect(socketServer.to).toHaveBeenCalledWith('user:user-a');
    expect(roomOperator.emit).toHaveBeenCalledWith('message:new', {
      conversationId: 'conv-1',
      message: { conversationId: 'conv-1' },
      unreadCount: 1,
    });
  });

  it('stores pending offer and ICE candidates, emits push event, and replays them on call:sync-pending', async () => {
    chat.getDirectCallParticipants.mockResolvedValue({
      caller: { id: 'user-a', fullName: 'Caller', username: 'caller' },
      peer: { id: 'user-b', fullName: 'Peer', username: 'peer' },
    });
    const offerListener = jest.fn();
    ChatEvents.on(ChatCallOfferEvent, offerListener);

    try {
      const callerClient = { id: 'socket-a', data: { userId: 'user-a' } } as unknown as Socket;
      await gateway.relayCallSignal(callerClient, {
        conversationId: 'direct-sync',
        kind: 'offer',
        description: { type: 'offer', sdp: 'offer-sdp' },
      });
      await gateway.relayCallSignal(callerClient, {
        conversationId: 'direct-sync',
        kind: 'ice-candidate',
        candidate: { candidate: 'candidate:1 1 UDP 2122252543 192.0.2.1 54321 typ host' },
      });

      expect(offerListener).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: 'direct-sync',
          callerId: 'user-a',
          callerName: 'Caller',
          peerId: 'user-b',
        }),
      );

      const peerEmit = jest.fn();
      const peerClient = {
        id: 'socket-b',
        data: { userId: 'user-b' },
        emit: peerEmit,
      } as unknown as Socket;

      const syncResult = await gateway.syncPendingCalls(peerClient);
      expect(syncResult).toEqual({ event: 'call:pending:synced', data: { count: 1 } });
      expect(peerEmit).toHaveBeenNthCalledWith(1, 'call:signal', {
        conversationId: 'direct-sync',
        kind: 'offer',
        description: { type: 'offer', sdp: 'offer-sdp' },
        senderId: 'user-a',
        sender: { id: 'user-a', fullName: 'Caller', username: 'caller' },
      });
      expect(peerEmit).toHaveBeenNthCalledWith(2, 'call:signal', {
        conversationId: 'direct-sync',
        kind: 'ice-candidate',
        candidate: { candidate: 'candidate:1 1 UDP 2122252543 192.0.2.1 54321 typ host' },
        senderId: 'user-a',
        sender: { id: 'user-a', fullName: 'Caller', username: 'caller' },
      });

      await gateway.relayCallSignal(callerClient, {
        conversationId: 'direct-sync',
        kind: 'end',
      });
      peerEmit.mockClear();

      const afterEndResult = await gateway.syncPendingCalls(peerClient);
      expect(afterEndResult).toEqual({ event: 'call:pending:synced', data: { count: 0 } });
      expect(peerEmit).not.toHaveBeenCalled();
    } finally {
      ChatEvents.off(ChatCallOfferEvent, offerListener);
      gateway.onModuleDestroy();
    }
  });
});
