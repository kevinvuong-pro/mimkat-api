import { ConfigService } from '@nestjs/config';
import { ForbiddenException, BadRequestException } from '@nestjs/common';

import { ChatService } from '@/chat/chat.service';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';

describe('ChatService', () => {
  const prisma = {
    $transaction: jest.fn(),
    userRole: {
      findFirst: jest.fn(),
    },
    user: {
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    conversationMember: {
      findMany: jest.fn(),
      createMany: jest.fn(),
      findUnique: jest.fn(),
    },
    conversation: {
      count: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
  };
  const config = { get: jest.fn() };
  const rbacService = { hasPermission: jest.fn(), isSystemAdmin: jest.fn() };
  let service: ChatService;

  beforeEach(() => {
    jest.clearAllMocks();
    rbacService.isSystemAdmin.mockResolvedValue(false);
    prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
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

  it('returns null when looking up a non-existent direct conversation without creating one', async () => {
    prisma.conversation.findUnique.mockResolvedValue(null);

    const result = await service.findDirectConversation('user-a', 'user-b');

    expect(result).toBeNull();
    expect(prisma.conversation.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { privateKey: 'user-a:user-b' } }),
    );
    expect(prisma.conversation.create).not.toHaveBeenCalled();
  });

  it('returns existing direct conversation with unreadCount when found', async () => {
    prisma.conversation.findUnique.mockResolvedValue({
      title: null,
      type: 'DIRECT',
      id: 'conv-direct-1',
      createdById: 'user-a',
      members: [
        { unreadCount: 2, userId: 'user-a', user: { avatar: null, id: 'user-a' } },
        { unreadCount: 0, userId: 'user-b', user: { avatar: null, id: 'user-b' } },
      ],
    });

    const result = await service.findDirectConversation('user-b', 'user-a');

    expect(result?.id).toBe('conv-direct-1');
    expect(result?.unreadCount).toBe(0);
    expect(prisma.conversation.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { privateKey: 'user-a:user-b' } }),
    );
    expect(prisma.conversation.create).not.toHaveBeenCalled();
  });

  it('rejects looking up a direct conversation with yourself', async () => {
    await expect(service.findDirectConversation('same-id', 'same-id')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.conversation.findUnique).not.toHaveBeenCalled();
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

  it('does not search against user email in searchUsers to prevent email enumeration', async () => {
    prisma.user.findMany.mockResolvedValue([]);
    prisma.user.count.mockResolvedValue(0);

    await service.searchUsers('user-1', 'alice@example.com', { page: 1, skip: 0, limit: 20 });

    const findManyArg = prisma.user.findMany.mock.calls[0][0] as {
      where: { OR: Array<Record<string, unknown>> };
    };
    expect(findManyArg.where.OR).toEqual([
      { fullName: { mode: 'insensitive', contains: 'alice@example.com' } },
      { username: { mode: 'insensitive', contains: 'alice@example.com' } },
    ]);
  });

  it('prevents non-creator group managers from kicking the group creator or deleting the group', async () => {
    rbacService.hasPermission.mockImplementation(
      (_userId: string, resource: string, action: string) =>
        Promise.resolve(resource === 'chat' && action === 'manage_groups'),
    );
    prisma.conversation.findFirst.mockResolvedValue({
      id: 'group-1',
      type: 'GROUP',
      createdById: 'creator-id',
      members: [
        { user: {}, userId: 'creator-id' },
        { user: {}, userId: 'co-manager' },
      ],
    });

    await expect(service.removeMember('co-manager', 'group-1', 'creator-id')).rejects.toThrow(
      'The group creator cannot be removed from the group',
    );
    await expect(service.deleteGroupConversation('co-manager', 'group-1')).rejects.toThrow(
      'Only the group creator or a system admin can delete this group',
    );
    expect(prisma.conversation.delete).not.toHaveBeenCalled();
  });

  it('fetches a deep-linked conversation with unreadCount for a member', async () => {
    prisma.conversation.findFirst.mockResolvedValue({
      title: null,
      messages: [],
      type: 'DIRECT',
      id: 'conv-deep',
      createdById: 'user-1',
      members: [{ unreadCount: 4, userId: 'user-1', user: { avatar: null, id: 'user-1' } }],
    });

    const result = await service.getConversation('user-1', 'conv-deep');

    expect(result.id).toBe('conv-deep');
    expect(result.unreadCount).toBe(4);
  });

  it('rejects adding members beyond MAX_GROUP_MEMBERS (101)', async () => {
    rbacService.hasPermission.mockResolvedValue(true);
    const existingMembers = Array.from({ length: 100 }, (_, i) => ({
      user: {},
      userId: `member-${i}`,
    }));
    prisma.conversation.findFirst.mockResolvedValue({
      type: 'GROUP',
      id: 'group-cap',
      createdById: 'member-0',
      members: existingMembers,
    });
    prisma.user.findMany.mockResolvedValue([{ id: 'new-1' }, { id: 'new-2' }]);
    prisma.conversationMember.findMany.mockResolvedValue(
      existingMembers.map(({ userId }) => ({ userId })),
    );

    await expect(service.addMembers('member-0', 'group-cap', ['new-1', 'new-2'])).rejects.toThrow(
      'Group conversations cannot exceed 101 members',
    );
    expect(prisma.conversationMember.createMany).not.toHaveBeenCalled();
  });
});
