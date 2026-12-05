import type { Server, Socket } from 'socket.io';
import { WsException } from '@nestjs/websockets';

import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { PrismaService } from '@/prisma/prisma.service';

describe('ChatGateway', () => {
  const chat = {
    getDirectCallParticipants: jest.fn(),
  };
  const prisma = {};
  const jwt = {};
  const config = {};
  const presence = { add: jest.fn(), remove: jest.fn(), isOnline: jest.fn() };
  const gateway = new ChatGateway(
    jwt as never,
    config as never,
    prisma as unknown as PrismaService,
    chat as unknown as ChatService,
    presence as never,
  );
  const emit = jest.fn();
  const except = jest.fn().mockReturnValue({ emit });
  const operator = { to: jest.fn(), except };
  operator.to.mockReturnValue(operator);
  const socketServer = { to: jest.fn().mockReturnValue(operator) };
  gateway.server = socketServer as unknown as Server;

  beforeEach(() => {
    jest.clearAllMocks();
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
});
