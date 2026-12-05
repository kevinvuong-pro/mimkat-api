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
import { CreateGroupConversationDto } from '@/chat/dto/chat.dto';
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
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly rbacService: RbacService,
  ) {}

  async listConversations(userId: string, { page, limit, skip }: PaginationParams) {
    const where = { members: { some: { userId } } };
    const [conversations, total] = await Promise.all([
      this.prisma.conversation.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
        include: {
          members: { include: { user: { select: USER_SELECT } } },
          messages: {
            take: 1,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            include: { sender: { select: USER_SELECT } },
          },
          _count: { select: { members: true } },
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
        where,
        select: USER_SELECT,
        orderBy: [{ fullName: 'asc' }, { username: 'asc' }, { id: 'asc' }],
        skip,
        take: limit,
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
        members: { include: { user: { select: USER_SELECT } } },
        _count: { select: { members: true } },
      },
    });
    if (existing) {
      return { conversation: existing, created: false };
    }

    const conversation = await this.prisma.conversation.create({
      data: {
        type: ConversationType.DIRECT,
        privateKey,
        createdById: userId,
        members: { create: [{ userId }, { userId: targetUserId }] },
      },
      include: {
        members: { include: { user: { select: USER_SELECT } } },
        _count: { select: { members: true } },
      },
    });

    return { conversation, created: true };
  }

  async createGroupConversation(userId: string, dto: CreateGroupConversationDto) {
    await this.assertGroupManager(userId);
    const memberIds = [...new Set([userId, ...(dto.memberIds ?? [])])];
    const users = await this.prisma.user.findMany({
      where: { id: { in: memberIds }, isActive: true },
      select: { id: true },
    });
    if (users.length !== memberIds.length)
      throw new NotFoundException('One or more users were not found');

    return this.prisma.conversation.create({
      data: {
        title: dto.title.trim(),
        type: ConversationType.GROUP,
        createdById: userId,
        members: { create: memberIds.map((id) => ({ userId: id })) },
      },
      include: {
        members: { include: { user: { select: USER_SELECT } } },
        _count: { select: { members: true } },
      },
    });
  }

  async updateGroupConversation(userId: string, conversationId: string, title: string) {
    await this.assertGroupManager(userId);
    await this.getGroup(conversationId);
    return this.prisma.conversation.update({
      where: { id: conversationId },
      data: { title: title.trim() },
      include: { members: { include: { user: { select: USER_SELECT } } } },
    });
  }

  async addMembers(userId: string, conversationId: string, memberIds: string[]) {
    await this.assertGroupManager(userId);
    await this.getGroup(conversationId);
    const uniqueIds = [...new Set(memberIds)];
    const users = await this.prisma.user.findMany({
      where: { id: { in: uniqueIds }, isActive: true },
      select: { id: true },
    });
    if (users.length !== uniqueIds.length)
      throw new NotFoundException('One or more users were not found');

    if (uniqueIds.length) {
      await this.prisma.conversationMember.createMany({
        data: uniqueIds.map((memberId) => ({ conversationId, userId: memberId })),
        skipDuplicates: true,
      });
    }
    return this.getGroup(conversationId);
  }

  async removeMember(userId: string, conversationId: string, memberId: string) {
    await this.assertGroupManager(userId);
    await this.getGroup(conversationId);
    await this.prisma.conversationMember.deleteMany({
      where: { conversationId, userId: memberId },
    });
    return { conversationId, memberId, removed: true };
  }

  async deleteGroupConversation(userId: string, conversationId: string) {
    await this.assertGroupManager(userId);
    const conversation = await this.getGroup(conversationId);
    await this.prisma.conversation.delete({ where: { id: conversationId } });
    return {
      conversationId,
      deleted: true,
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
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
        include: { sender: { select: USER_SELECT } },
      }),
      this.prisma.chatMessage.count({ where }),
    ]);
    return createPaginatedData(messages, total, page, limit);
  }

  async sendMessage(userId: string, conversationId: string, content: string) {
    await this.assertMember(userId, conversationId);
    const text = content.trim();
    if (!text) throw new BadRequestException('Message cannot be empty');
    const message = await this.prisma.chatMessage.create({
      data: { conversationId, senderId: userId, content: text },
      include: { sender: { select: USER_SELECT } },
    });
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: message.createdAt },
    });

    const members = await this.prisma.conversationMember.findMany({
      where: { conversationId },
      select: { userId: true, unreadCount: true },
    });

    if (members.length) {
      await this.prisma.$transaction(
        members
          .filter(({ userId: memberId }) => memberId !== userId)
          .map(({ userId }) =>
            this.prisma.conversationMember.update({
              where: { conversationId_userId: { conversationId, userId } },
              data: { unreadCount: { increment: 1 } },
            }),
          ),
      );
    }

    const memberUnreadCounts = members.map(({ userId: memberId, unreadCount }) => ({
      userId: memberId,
      unreadCount: memberId === userId ? unreadCount : unreadCount + 1,
    }));

    return { message, memberUnreadCounts };
  }

  async markConversationRead(userId: string, conversationId: string) {
    await this.assertMember(userId, conversationId);
    const result = await this.prisma.conversationMember.updateMany({
      where: { conversationId, userId, unreadCount: { gt: 0 } },
      data: { unreadCount: 0 },
    });
    return { conversationId, unreadCount: 0, reset: result.count > 0 };
  }

  async getUnreadSummary(userId: string) {
    const memberships = await this.prisma.conversationMember.findMany({
      where: { userId, unreadCount: { gt: 0 } },
      select: { conversationId: true, unreadCount: true },
      orderBy: { unreadCount: 'desc' },
    });
    const conversationUnreadCounts = memberships.map(({ conversationId, unreadCount }) => ({
      conversationId,
      unreadCount,
    }));
    return {
      unreadConversationCount: conversationUnreadCounts.length,
      conversationUnreadCounts,
    };
  }

  async assertMember(userId: string, conversationId: string) {
    const membership = await this.prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { conversationId: true },
    });
    if (!membership) throw new ForbiddenException('You are not a member of this conversation');
  }

  async getDirectCallParticipants(userId: string, conversationId: string) {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: conversationId, type: ConversationType.DIRECT, members: { some: { userId } } },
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
