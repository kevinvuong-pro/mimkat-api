import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ChatService } from '@/chat/chat.service';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';

describe('ChatService', () => {
  const prisma = {
    user: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
    },
    userRole: {
      findFirst: jest.fn(),
    },
    conversation: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    conversationMember: {
      findUnique: jest.fn(),
    },
  };
  const config = { get: jest.fn() };
  const rbacService = { hasPermission: jest.fn() };
  let service: ChatService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ChatService(
      prisma as unknown as PrismaService,
      config as unknown as ConfigService,
      rbacService as unknown as RbacService,
    );
  });

  it('rejects group creation for users without chat/manage_groups permission', async () => {
    rbacService.hasPermission.mockResolvedValue(false);

    await expect(
      service.createGroupConversation('member-id', { title: 'Team', memberIds: [] }),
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
        limit: 20,
        skip: 0,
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
      caller: { id: 'caller-id', fullName: 'Caller', username: 'caller' },
      peer: { id: 'peer-id', fullName: 'Peer', username: 'peer' },
    });
  });

  it('rejects call signaling when the user does not belong to a direct conversation', async () => {
    prisma.conversation.findFirst.mockResolvedValue(null);

    await expect(
      service.getDirectCallParticipants('outsider-id', 'direct-id'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
