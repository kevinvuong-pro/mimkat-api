import { WsException } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';

import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { PrismaService } from '@/prisma/prisma.service';

describe('ChatGateway', () => {
  const chat = {
    assertDirectMember: jest.fn(),
  };
  const prisma = {};
  const jwt = {};
  const config = {};
  const gateway = new ChatGateway(
    jwt as never,
    config as never,
    prisma as unknown as PrismaService,
    chat as unknown as ChatService,
  );
  const emit = jest.fn();
  const except = jest.fn().mockReturnValue({ emit });
  const socketServer = { to: jest.fn().mockReturnValue({ except }) };
  gateway.server = socketServer as unknown as Server;

  beforeEach(() => {
    jest.clearAllMocks();
    socketServer.to.mockReturnValue({ except });
    except.mockReturnValue({ emit });
  });

  it('relays a validated direct-call offer only to the other socket in the thread', async () => {
    chat.assertDirectMember.mockResolvedValue(undefined);
    const client = { id: 'socket-a', data: { userId: 'user-a' } } as unknown as Socket;

    await gateway.relayCallSignal(client, {
      conversationId: 'direct-thread',
      kind: 'offer',
      description: { type: 'offer', sdp: 'offer-sdp' },
    });

    expect(chat.assertDirectMember).toHaveBeenCalledWith('user-a', 'direct-thread');
    expect(socketServer.to).toHaveBeenCalledWith('conversation:direct-thread');
    expect(except).toHaveBeenCalledWith('socket-a');
    expect(emit).toHaveBeenCalledWith('call:signal', {
      conversationId: 'direct-thread',
      kind: 'offer',
      description: { type: 'offer', sdp: 'offer-sdp' },
      senderId: 'user-a',
    });
  });

  it('rejects call signaling when the caller is not a direct-chat member', async () => {
    chat.assertDirectMember.mockRejectedValue(new WsException('Private chat only'));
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
