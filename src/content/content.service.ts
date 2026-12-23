import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';

import {
  RsvpEventDto,
  CreateAlbumDto,
  CreateCommentDto,
  CreateNewsPostDto,
  CreateClanEventDto,
  CreateTimelineEventDto,
} from '@/content/dto/content.dto';
import { PrismaService } from '@/prisma/prisma.service';
import { StorageService } from '@/storage/storage.service';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

@Injectable()
export class ContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: StorageService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

  // --- Timeline ---
  async createTimelineEvent(userId: string, dto: CreateTimelineEventDto) {
    await this.scopedAuthz.assertGenealogyAccess(userId, dto.genealogyId, 'EDITOR');
    return this.prisma.timelineEvent.create({
      data: {
        ...dto,
        createdById: userId,
      },
    });
  }

  async listTimeline(userId: string, genealogyId: string, personId?: string) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    return this.prisma.timelineEvent.findMany({
      orderBy: [{ eventYear: 'asc' }, { eventMonth: 'asc' }, { eventDay: 'asc' }],
      where: {
        genealogyId,
        deletedAt: null,
        ...(personId ? { personId } : {}),
      },
    });
  }

  // --- Events & RSVP ---
  async createEvent(userId: string, dto: CreateClanEventDto) {
    await this.scopedAuthz.assertGenealogyAccess(userId, dto.genealogyId, 'EDITOR');
    return this.prisma.event.create({
      data: {
        title: dto.title,
        createdById: userId,
        genealogyId: dto.genealogyId,
        branchId: dto.branchId ?? null,
        eventDay: dto.eventDay ?? null,
        location: dto.location ?? null,
        personId: dto.personId ?? null,
        eventYear: dto.eventYear ?? null,
        type: dto.type ?? 'FAMILY_EVENT',
        calendar: dto.calendar ?? 'SOLAR',
        eventMonth: dto.eventMonth ?? null,
        description: dto.description ?? null,
        isLeapMonth: dto.isLeapMonth ?? false,
        isRecurring: dto.isRecurring ?? false,
        reminderDaysBefore: dto.reminderDaysBefore ?? 3,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
      },
    });
  }

  async listEvents(userId: string, genealogyId: string) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    return this.prisma.event.findMany({
      where: { genealogyId, deletedAt: null },
      include: { _count: { select: { participants: true } } },
      orderBy: [{ startsAt: 'asc' }, { eventMonth: 'asc' }, { eventDay: 'asc' }],
    });
  }

  async rsvpEvent(userId: string, eventId: string, dto: RsvpEventDto) {
    const event = await this.prisma.event.findFirst({ where: { id: eventId, deletedAt: null } });
    if (!event) throw new NotFoundException('Event not found');
    await this.scopedAuthz.assertGenealogyAccess(userId, event.genealogyId, 'VIEW');

    return this.prisma.eventParticipant.upsert({
      where: { eventId_userId: { userId, eventId } },
      update: { status: dto.status, note: dto.note ?? null },
      create: { userId, eventId, status: dto.status, note: dto.note ?? null },
    });
  }

  // --- News & Comments ---
  async createNewsPost(userId: string, dto: CreateNewsPostDto) {
    await this.scopedAuthz.assertGenealogyAccess(userId, dto.genealogyId, 'PROPOSE');
    return this.prisma.newsPost.create({
      data: {
        authorId: userId,
        title: dto.title,
        content: dto.content,
        genealogyId: dto.genealogyId,
        isPinned: dto.isPinned ?? false,
        visibility: dto.visibility ?? 'GENEALOGY',
      },
    });
  }

  async listNewsPosts(userId: string, genealogyId: string, pagination: PaginationParams) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const where = { genealogyId, deletedAt: null };
    const [items, total] = await Promise.all([
      this.prisma.newsPost.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
        include: {
          author: { select: { id: true, avatar: true, fullName: true } },
          _count: { select: { comments: { where: { deletedAt: null } } } },
        },
      }),
      this.prisma.newsPost.count({ where }),
    ]);
    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async addComment(userId: string, postId: string, dto: CreateCommentDto) {
    const post = await this.prisma.newsPost.findFirst({ where: { id: postId, deletedAt: null } });
    if (!post) throw new NotFoundException('News post not found');
    await this.scopedAuthz.assertGenealogyAccess(userId, post.genealogyId, 'VIEW');

    if (dto.parentId) {
      const parentComment = await this.prisma.comment.findFirst({
        select: { id: true },
        where: { postId, deletedAt: null, id: dto.parentId },
      });
      if (!parentComment) throw new NotFoundException('Parent comment not found in this post');
    }

    return this.prisma.comment.create({
      include: {
        author: { select: { id: true, avatar: true, fullName: true } },
      },
      data: {
        postId,
        authorId: userId,
        content: dto.content,
        parentId: dto.parentId ?? null,
      },
    });
  }

  // --- Albums & Media Archive ---
  async createAlbum(userId: string, dto: CreateAlbumDto) {
    await this.scopedAuthz.assertGenealogyAccess(userId, dto.genealogyId, 'EDITOR');
    return this.prisma.album.create({
      data: {
        title: dto.title,
        createdById: userId,
        genealogyId: dto.genealogyId,
        description: dto.description ?? null,
        visibility: dto.visibility ?? 'GENEALOGY',
      },
    });
  }

  async listAlbums(userId: string, genealogyId: string) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    return this.prisma.album.findMany({
      orderBy: { createdAt: 'desc' },
      where: { genealogyId, deletedAt: null },
      include: { _count: { select: { media: { where: { deletedAt: null } } } } },
    });
  }

  async createMediaSignedUrl(userId: string, mediaId: string, ttlSeconds = 300) {
    const media = await this.prisma.media.findFirst({
      where: { id: mediaId, deletedAt: null },
    });
    if (!media) throw new NotFoundException('Media item not found');
    await this.scopedAuthz.assertGenealogyAccess(userId, media.genealogyId, 'VIEW');

    const { token, expiresAt } = this.storageService.createSignedMediaToken(
      media.id,
      userId,
      ttlSeconds,
    );
    return {
      expiresAt,
      mediaId: media.id,
      mimeType: media.mimeType,
      url: `/content/media/access/${token}`,
    };
  }

  async streamSignedMedia(token: string) {
    const verified = this.storageService.verifySignedMediaToken(token);
    if (!verified) {
      throw new UnauthorizedException('Invalid or expired media access token');
    }
    const media = await this.prisma.media.findFirst({
      where: { deletedAt: null, id: verified.mediaId },
    });
    if (!media) throw new NotFoundException('Media item not found');
    await this.scopedAuthz.assertGenealogyAccess(verified.userId, media.genealogyId, 'VIEW');

    const object = await this.storageService.getObjectStream(media.storageKey);
    return {
      ...object,
      title: media.title ?? media.id,
      contentType: object.contentType ?? media.mimeType,
    };
  }
}
