import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { ConfigService } from '@nestjs/config';

import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { buildAvatarUrl } from '@/common/utils/avatar.util';
import { ConversationType } from '@/generated/prisma/client';
import { CreateGroupConversationDto } from '@/chat/dto/create-group-conversation.dto';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

const MAX_GROUP_MEMBERS = 101;

const USER_SELECT = {
  id: true,
  avatar: true,
  fullName: true,
  username: true,
} as const;

const CONVERSATION_INCLUDE = {
  _count: { select: { members: true } },
  members: { include: { user: { select: USER_SELECT } } },
} as const;

@Injectable()
export class ChatService {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
  ) {}

  private resolveUserAvatar<T extends { avatar?: null | string }>(user: T): T {
    if (!user?.avatar) return user;
    const resolved = buildAvatarUrl(
      user.avatar,
      this.config.get<string>('AWS_ENDPOINT') ?? process.env.AWS_ENDPOINT,
      this.config.get<string>('AWS_BUCKET_NAME') ?? process.env.AWS_BUCKET_NAME,
    );
    return resolved === user.avatar ? user : { ...user, avatar: resolved };
  }

  private resolveMessageAvatar<T extends { sender?: { avatar?: null | string } }>(message: T): T {
    if (!message?.sender) return message;
    const sender = this.resolveUserAvatar(message.sender);
    return sender === message.sender ? message : { ...message, sender };
  }

  private resolveConversationAvatars<
    T extends {
      members?: Array<{ user: { avatar?: null | string } }>;
      messages?: Array<{ sender: { avatar?: null | string } }>;
    },
  >(conversation: T): T {
    if (!conversation) return conversation;
    return {
      ...conversation,
      ...(Array.isArray(conversation.members)
        ? {
            members: conversation.members.map((member) => ({
              ...member,
              user: this.resolveUserAvatar(member.user),
            })),
          }
        : {}),
      ...(Array.isArray(conversation.messages)
        ? { messages: conversation.messages.map((message) => this.resolveMessageAvatar(message)) }
        : {}),
    };
  }

  private attachUnreadCount<
    T extends {
      unreadCount?: number;
      members?: Array<{ userId: string; unreadCount?: number }>;
    },
  >(conversation: T, userId: string): T & { unreadCount: number } {
    const membership = Array.isArray(conversation?.members)
      ? conversation.members.find(({ userId: memberId }) => memberId === userId)
      : undefined;
    return {
      ...conversation,
      unreadCount: membership?.unreadCount ?? conversation?.unreadCount ?? 0,
    };
  }

  async listConversations(
    userId: string,
    { page, skip, limit }: PaginationParams,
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
          members: { include: { user: { select: USER_SELECT } } },
          messages: {
            take: 1,
            include: { sender: { select: USER_SELECT } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          },
        },
      }),
      this.prisma.conversation.count({ where }),
    ]);

    const conversationsWithUnread = conversations.map((conversation) =>
      this.attachUnreadCount(this.resolveConversationAvatars(conversation), userId),
    );
    return createPaginatedData(conversationsWithUnread, total, page, limit);
  }

  async getConversation(userId: string, conversationId: string) {
    const conversation = await this.prisma.conversation.findFirst({
      where: {
        id: conversationId,
        members: { some: { userId } },
      },
      include: {
        _count: { select: { members: true } },
        members: { include: { user: { select: USER_SELECT } } },
        messages: {
          take: 1,
          include: { sender: { select: USER_SELECT } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        },
      },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');

    return this.attachUnreadCount(this.resolveConversationAvatars(conversation), userId);
  }

  async searchUsers(
    userId: string,
    search: string | undefined,
    { page, skip, limit }: PaginationParams,
  ) {
    const query = search?.trim();
    const where = {
      isActive: true,
      id: { not: userId },
      ...(query
        ? {
            OR: [
              { fullName: { contains: query, mode: 'insensitive' as const } },
              { username: { contains: query, mode: 'insensitive' as const } },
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

    return createPaginatedData(
      users.map((user) => this.resolveUserAvatar(user)),
      total,
      page,
      limit,
    );
  }

  getIceServers(userId?: string) {
    const urls = this.config
      .get<string>('TURN_SERVER_URLS')
      ?.split(',')
      .map((url) => url.trim())
      .filter(Boolean);
    const iceServers: { username?: string; credential?: string; urls: string | string[] }[] = [
      { urls: 'stun:stun.l.google.com:19302' },
    ];

    if (urls?.length) {
      const sharedSecret = this.config.get<string>('TURN_SHARED_SECRET')?.trim();
      if (sharedSecret) {
        const expiresAt = Math.floor(Date.now() / 1000) + 3600;
        const turnUsername = `${expiresAt}:${userId ?? 'client'}`;
        const turnCredential = crypto
          .createHmac('sha1', sharedSecret)
          .update(turnUsername)
          .digest('base64');
        iceServers.push({
          urls,
          username: turnUsername,
          credential: turnCredential,
        });
      } else {
        const username = this.config.get<string>('TURN_USERNAME');
        const credential = this.config.get<string>('TURN_CREDENTIAL');
        iceServers.push({
          urls,
          ...(username && credential ? { username, credential } : {}),
        });
      }
    }

    return { iceServers };
  }

  async createDirectConversation(userId: string, targetUserId: string) {
    if (userId === targetUserId)
      throw new BadRequestException('You cannot start a chat with yourself');

    const target = await this.prisma.user.findFirst({
      select: { id: true },
      where: { isActive: true, id: targetUserId },
    });
    if (!target) throw new NotFoundException('User not found');

    const privateKey = [userId, targetUserId].sort().join(':');

    // Nếu cuộc hội thoại giữa 2 người đã tồn tại thì không tạo mới và không publish realtime
    const existing = await this.prisma.conversation.findUnique({
      where: { privateKey },
      include: CONVERSATION_INCLUDE,
    });
    if (existing) {
      return {
        created: false,
        conversation: this.attachUnreadCount(this.resolveConversationAvatars(existing), userId),
      };
    }

    try {
      const conversation = await this.prisma.conversation.create({
        include: CONVERSATION_INCLUDE,
        data: {
          privateKey,
          createdById: userId,
          type: ConversationType.DIRECT,
          members: { create: [{ userId }, { userId: targetUserId }] },
        },
      });

      return {
        created: true,
        conversation: this.attachUnreadCount(this.resolveConversationAvatars(conversation), userId),
      };
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') {
        const concurrent = await this.prisma.conversation.findUnique({
          where: { privateKey },
          include: CONVERSATION_INCLUDE,
        });
        if (concurrent) {
          return {
            created: false,
            conversation: this.attachUnreadCount(
              this.resolveConversationAvatars(concurrent),
              userId,
            ),
          };
        }
      }
      throw error;
    }
  }

  async createGroupConversation(userId: string, dto: CreateGroupConversationDto) {
    await this.assertGroupManager(userId);
    const memberIds = [...new Set([userId, ...(dto.memberIds ?? [])])];
    await this.assertActiveUsersExist(memberIds);

    const conversation = await this.prisma.conversation.create({
      include: CONVERSATION_INCLUDE,
      data: {
        createdById: userId,
        title: dto.title.trim(),
        type: ConversationType.GROUP,
        members: { create: memberIds.map((id) => ({ userId: id })) },
      },
    });
    return this.attachUnreadCount(this.resolveConversationAvatars(conversation), userId);
  }

  async updateGroupConversation(userId: string, conversationId: string, title: string) {
    await this.requireManagedGroup(userId, conversationId);
    const updated = await this.prisma.conversation.update({
      data: { title: title.trim() },
      include: CONVERSATION_INCLUDE,
      where: { id: conversationId },
    });
    return this.attachUnreadCount(this.resolveConversationAvatars(updated), userId);
  }

  async addMembers(userId: string, conversationId: string, memberIds: string[]) {
    await this.requireManagedGroup(userId, conversationId);
    const uniqueIds = [...new Set(memberIds)];
    await this.assertActiveUsersExist(uniqueIds);

    const { addedMemberIds, existingMemberIds } = await this.prisma.$transaction(async (tx) => {
      const currentMembers = await tx.conversationMember.findMany({
        select: { userId: true },
        where: { conversationId },
      });
      const existingSet = new Set(currentMembers.map(({ userId: id }) => id));
      const toAdd = uniqueIds.filter((id) => !existingSet.has(id));

      if (toAdd.length > 0 && currentMembers.length + toAdd.length > MAX_GROUP_MEMBERS) {
        throw new BadRequestException(
          `Group conversations cannot exceed ${MAX_GROUP_MEMBERS} members`,
        );
      }

      if (toAdd.length) {
        await tx.conversationMember.createMany({
          skipDuplicates: true,
          data: toAdd.map((memberId) => ({ conversationId, userId: memberId })),
        });
      }

      return {
        addedMemberIds: toAdd,
        existingMemberIds: [...existingSet],
      };
    });

    const conversation = this.attachUnreadCount(
      this.resolveConversationAvatars(await this.getGroup(conversationId)),
      userId,
    );
    return { conversation, addedMemberIds, existingMemberIds };
  }

  async removeMember(userId: string, conversationId: string, memberId: string) {
    const group = await this.requireManagedGroup(userId, conversationId);
    if (memberId === userId) {
      throw new BadRequestException('You cannot remove yourself from the group');
    }
    if (group.createdById && memberId === group.createdById) {
      throw new ForbiddenException('The group creator cannot be removed from the group');
    }

    const remainingMemberIds = await this.prisma.$transaction(async (tx) => {
      const members = await tx.conversationMember.findMany({
        select: { userId: true },
        where: { conversationId },
      });
      if (!members.some((member) => member.userId === memberId)) {
        throw new NotFoundException('Member not found in this group');
      }
      if (members.length <= 1) {
        throw new BadRequestException('Cannot remove the last member of a group');
      }
      await tx.conversationMember.deleteMany({
        where: { conversationId, userId: memberId },
      });
      return members.map(({ userId: id }) => id).filter((id) => id !== memberId);
    });

    return { memberId, removed: true, conversationId, remainingMemberIds };
  }

  async deleteGroupConversation(userId: string, conversationId: string) {
    const conversation = await this.requireManagedGroup(userId, conversationId);
    if (conversation.createdById && conversation.createdById !== userId) {
      const isSystemAdmin = await this.rbacService.hasPermission(userId, '*', '*');
      if (!isSystemAdmin) {
        throw new ForbiddenException(
          'Only the group creator or a system admin can delete this group',
        );
      }
    }
    await this.prisma.conversation.delete({ where: { id: conversationId } });
    return {
      deleted: true,
      conversationId,
      memberIds: conversation.members.map(({ userId: memberId }) => memberId),
    };
  }

  private async requireManagedGroup(userId: string, conversationId: string) {
    await this.assertGroupManager(userId);
    const group = await this.getGroup(conversationId);
    this.assertMemberInGroup(userId, group.members);
    return group;
  }

  private async assertActiveUsersExist(userIds: string[]) {
    const users = await this.prisma.user.findMany({
      select: { id: true },
      where: { isActive: true, id: { in: userIds } },
    });
    if (users.length !== userIds.length) {
      throw new NotFoundException('One or more users were not found');
    }
  }

  async listMessages(
    userId: string,
    conversationId: string,
    { page, skip, limit }: PaginationParams,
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
    return createPaginatedData(
      messages.map((message) => this.resolveMessageAvatar(message)),
      total,
      page,
      limit,
    );
  }

  async sendMessage(userId: string, conversationId: string, content: string) {
    const text = content.trim();
    if (!text) throw new BadRequestException('Message cannot be empty');

    return this.prisma.$transaction(async (tx) => {
      const membership = await tx.conversationMember.findUnique({
        select: { conversationId: true },
        where: { conversationId_userId: { userId, conversationId } },
      });
      if (!membership) throw new ForbiddenException('You are not a member of this conversation');

      const message = await tx.chatMessage.create({
        include: { sender: { select: USER_SELECT } },
        data: { content: text, conversationId, senderId: userId },
      });

      await Promise.all([
        tx.conversation.update({
          where: { id: conversationId },
          data: { updatedAt: message.createdAt },
        }),
        tx.conversationMember.updateMany({
          data: { unreadCount: { increment: 1 } },
          where: { conversationId, userId: { not: userId } },
        }),
        tx.conversationMember.updateMany({
          data: { unreadCount: 0 },
          where: { userId, conversationId },
        }),
      ]);

      const memberUnreadCounts = await tx.conversationMember.findMany({
        where: { conversationId },
        select: { userId: true, unreadCount: true },
      });

      return { memberUnreadCounts, message: this.resolveMessageAvatar(message) };
    });
  }

  async markConversationRead(userId: string, conversationId: string) {
    await this.assertMember(userId, conversationId);
    const result = await this.prisma.conversationMember.updateMany({
      data: { unreadCount: 0 },
      where: { userId, conversationId, unreadCount: { gt: 0 } },
    });

    return { conversationId, unreadCount: 0, reset: result.count > 0 };
  }

  async getUnreadSummary(userId: string) {
    const conversationUnreadCounts = await this.prisma.conversationMember.findMany({
      orderBy: { unreadCount: 'desc' },
      where: { userId, unreadCount: { gt: 0 } },
      select: { unreadCount: true, conversationId: true },
    });

    return {
      conversationUnreadCounts,
      unreadConversationCount: conversationUnreadCounts.length,
    };
  }

  async assertMember(userId: string, conversationId: string) {
    const membership = await this.prisma.conversationMember.findUnique({
      select: { conversationId: true },
      where: { conversationId_userId: { userId, conversationId } },
    });
    if (!membership) throw new ForbiddenException('You are not a member of this conversation');
  }

  async getDirectCallParticipants(userId: string, conversationId: string) {
    const conversation = await this.prisma.conversation.findFirst({
      select: {
        members: {
          select: { userId: true, user: { select: USER_SELECT } },
        },
      },
      where: {
        id: conversationId,
        members: { some: { userId } },
        type: ConversationType.DIRECT,
        AND: { members: { some: { userId: { not: userId }, user: { isActive: true } } } },
      },
    });
    const peer = conversation?.members.find((member) => member.userId !== userId)?.user;
    const caller = conversation?.members.find((member) => member.userId === userId)?.user;
    if (!caller || !peer)
      throw new ForbiddenException('Video calls are only available in private chats');

    return {
      peer: this.resolveUserAvatar(peer),
      caller: this.resolveUserAvatar(caller),
    };
  }

  private assertMemberInGroup(userId: string, members: { userId: string }[]) {
    if (!members.some((member) => member.userId === userId)) {
      throw new ForbiddenException('You are not a member of this conversation');
    }
  }

  private async getGroup(conversationId: string) {
    const conversation = await this.prisma.conversation.findFirst({
      include: CONVERSATION_INCLUDE,
      where: { id: conversationId, type: ConversationType.GROUP },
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
