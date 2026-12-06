import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ConversationType } from '@/generated/prisma/client';
import { CreateGroupConversationDto } from '@/chat/dto/create-group-conversation.dto';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

const USER_SELECT = {
  id: true,
  avatar: true,
  fullName: true,
  username: true,
} as const;

@Injectable()
export class ChatService {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
  ) {}

  async listConversations(
    userId: string,
    { page, limit, skip }: PaginationParams,
    filters?: { search?: string; type?: ConversationType },
  ) {
    const query = filters?.search?.trim();
    const where = {
      members: { some: { userId } },
      ...(filters?.type ? { type: filters.type } : {}),
      ...(query
        ? filters?.type === ConversationType.GROUP
          ? { title: { contains: query, mode: 'insensitive' as const } }
          : {
              OR: [
                { title: { contains: query, mode: 'insensitive' as const } },
                {
                  members: {
                    some: {
                      userId: { not: userId },
                      user: {
                        OR: [
                          { fullName: { contains: query, mode: 'insensitive' as const } },
                          { username: { contains: query, mode: 'insensitive' as const } },
                          { email: { contains: query, mode: 'insensitive' as const } },
                        ],
                      },
                    },
                  },
                },
              ],
            }
        : {}),
    };
    const [conversations, total] = await Promise.all([
      this.prisma.conversation.findMany({
        skip,
        where,
        take: limit,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        include: {
          _count: { select: { members: true } },
          messages: {
            take: 1,
            include: { sender: { select: USER_SELECT } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          },
          members: { include: { user: { select: USER_SELECT } } },
        },
      }),
      this.prisma.conversation.count({ where }),
    ]);

    const conversationsWithUnread = conversations.map((conversation) => {
      const membership = conversation.members.find(({ userId: memberId }) => memberId === userId);
      return { ...conversation, unreadCount: membership?.unreadCount ?? 0 };
    });
    return createPaginatedData(conversationsWithUnread, total, page, limit);
  }

  async searchUsers(
    userId: string,
    search: string | undefined,
    { page, limit, skip }: PaginationParams,
  ) {
    const query = search?.trim();
    const where = {
      id: { not: userId },
      isActive: true,
      ...(query
        ? {
            OR: [
              { fullName: { contains: query, mode: 'insensitive' as const } },
              { username: { contains: query, mode: 'insensitive' as const } },
              { email: { contains: query, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        skip,
        where,
        take: limit,
        select: USER_SELECT,
        orderBy: [{ fullName: 'asc' }, { username: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.user.count({ where }),
    ]);

    return createPaginatedData(users, total, page, limit);
  }

  getIceServers() {
    const urls = this.config
      .get<string>('TURN_SERVER_URLS')
      ?.split(',')
      .map((url) => url.trim())
      .filter(Boolean);
    const iceServers: { urls: string | string[]; username?: string; credential?: string }[] = [
      { urls: 'stun:stun.l.google.com:19302' },
    ];

    if (urls?.length) {
      const username = this.config.get<string>('TURN_USERNAME');
      const credential = this.config.get<string>('TURN_CREDENTIAL');
      iceServers.push({
        urls,
        ...(username && credential ? { username, credential } : {}),
      });
    }

    return { iceServers };
  }

  async createDirectConversation(userId: string, targetUserId: string) {
    if (userId === targetUserId)
      throw new BadRequestException('You cannot start a chat with yourself');

    const target = await this.prisma.user.findFirst({
      where: { id: targetUserId, isActive: true },
      select: { id: true },
    });
    if (!target) throw new NotFoundException('User not found');

    const privateKey = [userId, targetUserId].sort().join(':');

    // Nếu cuộc hội thoại giữa 2 người đã tồn tại thì không tạo mới và không publish realtime
    const existing = await this.prisma.conversation.findUnique({
      where: { privateKey },
      include: {
        _count: { select: { members: true } },
        members: { include: { user: { select: USER_SELECT } } },
      },
    });
    if (existing) {
      return { conversation: existing, created: false };
    }

    try {
      const conversation = await this.prisma.conversation.create({
        include: {
          _count: { select: { members: true } },
          members: { include: { user: { select: USER_SELECT } } },
        },
        data: {
          privateKey,
          createdById: userId,
          type: ConversationType.DIRECT,
          members: { create: [{ userId }, { userId: targetUserId }] },
        },
      });

      return { conversation, created: true };
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') {
        const concurrent = await this.prisma.conversation.findUnique({
          where: { privateKey },
          include: {
            _count: { select: { members: true } },
            members: { include: { user: { select: USER_SELECT } } },
          },
        });
        if (concurrent) return { conversation: concurrent, created: false };
      }
      throw error;
    }
  }

  async createGroupConversation(userId: string, dto: CreateGroupConversationDto) {
    await this.assertGroupManager(userId);
    const memberIds = [...new Set([userId, ...(dto.memberIds ?? [])])];
    const users = await this.prisma.user.findMany({
      select: { id: true },
      where: { id: { in: memberIds }, isActive: true },
    });
    if (users.length !== memberIds.length)
      throw new NotFoundException('One or more users were not found');

    return this.prisma.conversation.create({
      data: {
        createdById: userId,
        title: dto.title.trim(),
        type: ConversationType.GROUP,
        members: { create: memberIds.map((id) => ({ userId: id })) },
      },
      include: {
        _count: { select: { members: true } },
        members: { include: { user: { select: USER_SELECT } } },
      },
    });
  }

  async updateGroupConversation(userId: string, conversationId: string, title: string) {
    await this.assertGroupManager(userId);
    const group = await this.getGroup(conversationId);
    this.assertMemberInGroup(userId, group.members);
    return this.prisma.conversation.update({
      data: { title: title.trim() },
      where: { id: conversationId },
      include: { members: { include: { user: { select: USER_SELECT } } } },
    });
  }

  async addMembers(userId: string, conversationId: string, memberIds: string[]) {
    await this.assertGroupManager(userId);
    const group = await this.getGroup(conversationId);
    this.assertMemberInGroup(userId, group.members);
    const uniqueIds = [...new Set(memberIds)];
    const users = await this.prisma.user.findMany({
      select: { id: true },
      where: { id: { in: uniqueIds }, isActive: true },
    });
    if (users.length !== uniqueIds.length)
      throw new NotFoundException('One or more users were not found');

    const existingMemberIds = new Set(group.members.map(({ userId: id }) => id));
    const addedMemberIds = uniqueIds.filter((id) => !existingMemberIds.has(id));

    if (addedMemberIds.length) {
      await this.prisma.conversationMember.createMany({
        skipDuplicates: true,
        data: addedMemberIds.map((memberId) => ({ conversationId, userId: memberId })),
      });
    }
    const conversation = await this.getGroup(conversationId);
    return { conversation, addedMemberIds, existingMemberIds: [...existingMemberIds] };
  }

  async removeMember(userId: string, conversationId: string, memberId: string) {
    await this.assertGroupManager(userId);
    const group = await this.getGroup(conversationId);
    this.assertMemberInGroup(userId, group.members);
    if (memberId === userId) {
      throw new BadRequestException('You cannot remove yourself from the group');
    }
    if (group.members.length <= 1) {
      throw new BadRequestException('Cannot remove the last member of a group');
    }
    await this.prisma.conversationMember.deleteMany({
      where: { conversationId, userId: memberId },
    });
    const remainingMemberIds = group.members
      .map(({ userId: id }) => id)
      .filter((id) => id !== memberId);
    return { memberId, removed: true, conversationId, remainingMemberIds };
  }

  async deleteGroupConversation(userId: string, conversationId: string) {
    await this.assertGroupManager(userId);
    const conversation = await this.getGroup(conversationId);
    this.assertMemberInGroup(userId, conversation.members);
    await this.prisma.conversation.delete({ where: { id: conversationId } });
    return {
      deleted: true,
      conversationId,
      memberIds: conversation.members.map(({ userId: memberId }) => memberId),
    };
  }

  async listMessages(
    userId: string,
    conversationId: string,
    { page, limit, skip }: PaginationParams,
  ) {
    await this.assertMember(userId, conversationId);
    const where = { conversationId };
    const [messages, total] = await Promise.all([
      this.prisma.chatMessage.findMany({
        skip,
        where,
        take: limit,
        include: { sender: { select: USER_SELECT } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.chatMessage.count({ where }),
    ]);
    return createPaginatedData(messages, total, page, limit);
  }

  async sendMessage(userId: string, conversationId: string, content: string) {
    await this.assertMember(userId, conversationId);
    const text = content.trim();
    if (!text) throw new BadRequestException('Message cannot be empty');

    return this.prisma.$transaction(async (tx) => {
      const message = await tx.chatMessage.create({
        include: { sender: { select: USER_SELECT } },
        data: { conversationId, senderId: userId, content: text },
      });

      await Promise.all([
        tx.conversation.update({
          where: { id: conversationId },
          data: { updatedAt: message.createdAt },
        }),
        tx.conversationMember.updateMany({
          where: { conversationId, userId: { not: userId } },
          data: { unreadCount: { increment: 1 } },
        }),
        tx.conversationMember.updateMany({
          where: { conversationId, userId },
          data: { unreadCount: 0 },
        }),
      ]);

      const memberUnreadCounts = await tx.conversationMember.findMany({
        where: { conversationId },
        select: { userId: true, unreadCount: true },
      });

      return { message, memberUnreadCounts };
    });
  }

  async markConversationRead(userId: string, conversationId: string) {
    await this.assertMember(userId, conversationId);
    const result = await this.prisma.conversationMember.updateMany({
      data: { unreadCount: 0 },
      where: { conversationId, userId, unreadCount: { gt: 0 } },
    });
    return { conversationId, unreadCount: 0, reset: result.count > 0 };
  }

  async getUnreadSummary(userId: string) {
    const memberships = await this.prisma.conversationMember.findMany({
      orderBy: { unreadCount: 'desc' },
      where: { userId, unreadCount: { gt: 0 } },
      select: { conversationId: true, unreadCount: true },
    });
    const conversationUnreadCounts = memberships.map(({ conversationId, unreadCount }) => ({
      unreadCount,
      conversationId,
    }));
    return {
      conversationUnreadCounts,
      unreadConversationCount: conversationUnreadCounts.length,
    };
  }

  async assertMember(userId: string, conversationId: string) {
    const membership = await this.prisma.conversationMember.findUnique({
      select: { conversationId: true },
      where: { conversationId_userId: { conversationId, userId } },
    });
    if (!membership) throw new ForbiddenException('You are not a member of this conversation');
  }

  async getDirectCallParticipants(userId: string, conversationId: string) {
    const conversation = await this.prisma.conversation.findFirst({
      where: {
        id: conversationId,
        type: ConversationType.DIRECT,
        members: { some: { userId } },
        AND: { members: { some: { userId: { not: userId }, user: { isActive: true } } } },
      },
      select: {
        members: {
          select: { userId: true, user: { select: USER_SELECT } },
        },
      },
    });
    const caller = conversation?.members.find((member) => member.userId === userId)?.user;
    const peer = conversation?.members.find((member) => member.userId !== userId)?.user;
    if (!caller || !peer)
      throw new ForbiddenException('Video calls are only available in private chats');
    return { caller, peer };
  }

  private assertMemberInGroup(userId: string, members: { userId: string }[]) {
    if (!members.some((member) => member.userId === userId)) {
      throw new ForbiddenException('You are not a member of this conversation');
    }
  }

  private async getGroup(conversationId: string) {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: conversationId, type: ConversationType.GROUP },
      include: { members: { include: { user: { select: USER_SELECT } } } },
    });
    if (!conversation) throw new NotFoundException('Group conversation not found');
    return conversation;
  }

  private async assertGroupManager(userId: string) {
    const allowed = await this.rbacService.hasPermission(userId, 'chat', 'manage_groups');
    if (!allowed) {
      throw new ForbiddenException('Insufficient permissions to manage group conversations');
    }
  }
}
