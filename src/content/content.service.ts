import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';

import {
  RsvpEventDto,
  CreateAlbumDto,
  CreateClanEventDto,
  CreateMediaItemDto,
  CreateTimelineEventDto,
} from '@/content/dto/content.dto';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { StorageService } from '@/storage/storage.service';
import { Prisma, MediaVisibility } from '@/generated/prisma/client';
import { MembershipsService } from '@/memberships/memberships.service';
import { isVisibilityAllowed } from '@/common/utils/genealogy-privacy.util';

@Injectable()
export class ContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: StorageService,
    private readonly rbacService: RbacService,
    private readonly membershipsService: MembershipsService,
  ) {}

  private async assertCanManageContentInGenealogy(userId: string, genealogyId: string) {
    await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const canManage = await this.membershipsService.canManageAnyInGenealogy(userId, genealogyId);
    if (!canManage) {
      throw new ForbiddenException(
        'Chỉ quản trị viên dòng họ hoặc chi họ mới được quản lý tư liệu và sự kiện',
      );
    }
  }

  // --- Timeline (core personal & clan milestones) ---
  async createTimelineEvent(userId: string, dto: CreateTimelineEventDto) {
    await this.assertCanManageContentInGenealogy(userId, dto.genealogyId);
    return this.prisma.timelineEvent.create({
      data: {
        ...dto,
        createdById: userId,
      },
    });
  }

  async listTimeline(userId: string, genealogyId: string, personId?: string) {
    await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const [canManage, items, profiles] = await Promise.all([
      this.membershipsService.canManageAnyInGenealogy(userId, genealogyId),
      this.prisma.timelineEvent.findMany({
        orderBy: [{ eventYear: 'asc' }, { eventMonth: 'asc' }, { eventDay: 'asc' }],
        where: {
          genealogyId,
          deletedAt: null,
          ...(personId ? { personId } : {}),
        },
      }),
      this.prisma.genealogyPerson.findMany({
        where: { genealogyId, deletedAt: null },
        select: { personId: true, privacyLevel: true },
      }),
    ]);

    if (canManage) return items;

    const visiblePersonIds = new Set(
      profiles.filter((gp) => isVisibilityAllowed(gp.privacyLevel, false)).map((gp) => gp.personId),
    );
    return items.filter((item) => !item.personId || visiblePersonIds.has(item.personId));
  }

  // --- Events & RSVP (Giỗ tổ, Ngày giỗ, Họp họ) ---
  async createEvent(userId: string, dto: CreateClanEventDto) {
    if (dto.branchId) {
      await this.membershipsService.assertCanManageBranch(userId, dto.genealogyId, dto.branchId);
    } else {
      await this.assertCanManageContentInGenealogy(userId, dto.genealogyId);
    }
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
    await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    return this.prisma.event.findMany({
      where: { genealogyId, deletedAt: null },
      include: { _count: { select: { participants: true } } },
      orderBy: [{ startsAt: 'asc' }, { eventMonth: 'asc' }, { eventDay: 'asc' }],
    });
  }

  async rsvpEvent(userId: string, eventId: string, dto: RsvpEventDto) {
    const event = await this.prisma.event.findFirst({ where: { id: eventId, deletedAt: null } });
    if (!event) throw new NotFoundException('Event not found');
    await this.membershipsService.assertCanReadGenealogy(userId, event.genealogyId);

    return this.prisma.eventParticipant.upsert({
      where: { eventId_userId: { userId, eventId } },
      update: { status: dto.status, note: dto.note ?? null },
      create: { userId, eventId, status: dto.status, note: dto.note ?? null },
    });
  }

  // --- Albums & Media / Document Archive ---
  async createAlbum(userId: string, dto: CreateAlbumDto) {
    await this.assertCanManageContentInGenealogy(userId, dto.genealogyId);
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
    await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const canManage = await this.membershipsService.canManageAnyInGenealogy(userId, genealogyId);
    const allowedVisibilities: MediaVisibility[] = canManage
      ? ['PUBLIC', 'GENEALOGY', 'BRANCH', 'ADMIN_ONLY', 'PRIVATE']
      : ['PUBLIC', 'GENEALOGY', 'BRANCH'];

    return this.prisma.album.findMany({
      orderBy: { createdAt: 'desc' },
      where: {
        genealogyId,
        deletedAt: null,
        visibility: { in: allowedVisibilities },
      },
      include: {
        _count: {
          select: {
            media: {
              where: {
                deletedAt: null,
                ...(canManage
                  ? {}
                  : {
                      OR: [{ uploadedById: userId }, { visibility: { in: allowedVisibilities } }],
                    }),
              },
            },
          },
        },
      },
    });
  }

  async createMediaItem(userId: string, dto: CreateMediaItemDto) {
    await this.assertCanManageContentInGenealogy(userId, dto.genealogyId);
    if (dto.albumId) {
      const album = await this.prisma.album.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: dto.albumId, genealogyId: dto.genealogyId },
      });
      if (!album) {
        throw new BadRequestException('Album not found in this genealogy');
      }
    }
    return this.prisma.media.create({
      data: {
        title: dto.title,
        uploadedById: userId,
        mimeType: dto.mimeType,
        sizeBytes: dto.sizeBytes,
        storageKey: dto.storageKey,
        albumId: dto.albumId ?? null,
        genealogyId: dto.genealogyId,
        personId: dto.personId ?? null,
        isDocument: dto.isDocument ?? false,
        description: dto.description ?? null,
        visibility: dto.visibility ?? MediaVisibility.GENEALOGY,
      },
    });
  }

  async listMedia(userId: string, genealogyId: string, personId?: string) {
    await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const canManage = await this.membershipsService.canManageAnyInGenealogy(userId, genealogyId);
    const visibilityFilter: Prisma.MediaWhereInput = canManage
      ? {}
      : {
          OR: [{ uploadedById: userId }, { visibility: { in: ['PUBLIC', 'GENEALOGY', 'BRANCH'] } }],
        };

    return this.prisma.media.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        album: { select: { id: true, title: true } },
        person: { select: { id: true, fullName: true } },
      },
      where: {
        genealogyId,
        deletedAt: null,
        ...visibilityFilter,
        ...(personId ? { personId } : {}),
      },
    });
  }

  async createMediaSignedUrl(userId: string, mediaId: string, ttlSeconds = 300) {
    const media = await this.prisma.media.findFirst({
      where: { id: mediaId, deletedAt: null },
    });
    if (!media) throw new NotFoundException('Media item not found');
    await this.membershipsService.assertCanReadGenealogy(userId, media.genealogyId);
    const canManage = await this.membershipsService.canManageAnyInGenealogy(
      userId,
      media.genealogyId,
    );
    if (!isVisibilityAllowed(media.visibility, canManage, media.uploadedById === userId)) {
      throw new ForbiddenException('Insufficient permissions for this private archive file');
    }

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
    const [media, canRead] = await Promise.all([
      this.prisma.media.findFirst({
        where: { deletedAt: null, id: verified.mediaId },
      }),
      this.rbacService.hasPermission(verified.userId, 'content', 'read'),
    ]);
    if (!canRead) {
      throw new ForbiddenException('Insufficient permissions');
    }
    if (!media) throw new NotFoundException('Media item not found');
    await this.membershipsService.assertCanReadGenealogy(verified.userId, media.genealogyId);
    const canManage = await this.membershipsService.canManageAnyInGenealogy(
      verified.userId,
      media.genealogyId,
    );
    if (!isVisibilityAllowed(media.visibility, canManage, media.uploadedById === verified.userId)) {
      throw new ForbiddenException('Insufficient permissions for this private archive file');
    }

    const object = await this.storageService.getObjectStream(media.storageKey);
    return {
      ...object,
      title: media.title ?? media.id,
      contentType: object.contentType ?? media.mimeType,
    };
  }
}
