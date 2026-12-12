import { ConfigService } from '@nestjs/config';
import { ForbiddenException, BadRequestException } from '@nestjs/common';

import { ChatService } from '@/chat/chat.service';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';

describe('ChatService', () => {
  const prisma = {
    userRole: {
      findFirst: jest.fn(),
    },
    conversationMember: {
      findUnique: jest.fn(),
    },
    user: {
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    conversation: {
      count: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
  };
  const config = { get: jest.fn() };
  const rbacService = { hasPermission: jest.fn() };
  let service: ChatService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ChatService(
      config as unknown as ConfigService,
      prisma as unknown as PrismaService,
      rbacService as unknown as RbacService,
    );
  });

  it('rejects group creation for users without chat/manage_groups permission', async () => {
    rbacService.hasPermission.mockResolvedValue(false);

    await expect(
      service.createGroupConversation('member-id', { memberIds: [], title: 'Team' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(rbacService.hasPermission).toHaveBeenCalledWith('member-id', 'chat', 'manage_groups');
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(prisma.conversation.create).not.toHaveBeenCalled();
  });

  it('creates a group with the manager included as a member', async () => {
    rbacService.hasPermission.mockResolvedValue(true);
    prisma.user.findMany.mockResolvedValue([{ id: 'admin-id' }, { id: 'member-id' }]);
    prisma.conversation.create.mockResolvedValue({ id: 'group-id' });

    await service.createGroupConversation('admin-id', {
      title: '  Team  ',
      memberIds: ['member-id'],
    });

    expect(prisma.conversation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: 'Team',
          createdById: 'admin-id',
          members: { create: [{ userId: 'admin-id' }, { userId: 'member-id' }] },
        }),
      }),
    );
  });

  it('does not allow a user to open a direct chat with themselves', async () => {
    await expect(service.createDirectConversation('same-id', 'same-id')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('denies access to messages when the user is not a conversation member', async () => {
    prisma.conversationMember.findUnique.mockResolvedValue(null);

    await expect(
      service.listMessages('outsider-id', 'conversation-id', {
        page: 1,
        skip: 0,
        limit: 20,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.conversation.findMany).not.toHaveBeenCalled();
  });

  it('returns caller and peer details for a direct-call signal', async () => {
    prisma.conversation.findFirst.mockResolvedValue({
      members: [
        { userId: 'caller-id', user: { id: 'caller-id', fullName: 'Caller', username: 'caller' } },
        { userId: 'peer-id', user: { id: 'peer-id', fullName: 'Peer', username: 'peer' } },
      ],
    });

    await expect(service.getDirectCallParticipants('caller-id', 'direct-id')).resolves.toEqual({
      peer: { id: 'peer-id', fullName: 'Peer', username: 'peer' },
      caller: { id: 'caller-id', fullName: 'Caller', username: 'caller' },
    });
  });

  it('rejects call signaling when the user does not belong to a direct conversation', async () => {
    prisma.conversation.findFirst.mockResolvedValue(null);

    await expect(
      service.getDirectCallParticipants('outsider-id', 'direct-id'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not search against user email in searchUsers to prevent email enumeration', async () => {
    prisma.user.findMany.mockResolvedValue([]);
    prisma.user.count.mockResolvedValue(0);

    await service.searchUsers('user-1', 'alice@example.com', { page: 1, skip: 0, limit: 20 });

    const findManyArg = prisma.user.findMany.mock.calls[0][0] as {
      where: { OR: Array<Record<string, unknown>> };
    };
    expect(findManyArg.where.OR).toEqual([
      { fullName: { contains: 'alice@example.com', mode: 'insensitive' } },
      { username: { contains: 'alice@example.com', mode: 'insensitive' } },
    ]);
  });
});
