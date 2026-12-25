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
import { PrismaService } from '@/prisma/prisma.service';
import { StorageService } from '@/storage/storage.service';
import { Prisma, MediaVisibility } from '@/generated/prisma/client';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

@Injectable()
export class ContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: StorageService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

  // --- Timeline (core personal & clan milestones) ---
  async createTimelineEvent(userId: string, dto: CreateTimelineEventDto) {
    if (dto.personId) {
      await this.scopedAuthz.assertPersonsInEditableScope(userId, dto.genealogyId, [dto.personId]);
    } else {
      await this.scopedAuthz.assertGenealogyAccess(userId, dto.genealogyId, 'EDITOR');
    }
    return this.prisma.timelineEvent.create({
      data: {
        ...dto,
        createdById: userId,
      },
    });
  }

  async listTimeline(userId: string, genealogyId: string, personId?: string) {
    const accessLevel = await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const [items, profiles] = await Promise.all([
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

    if (accessLevel === 'ADMIN') return items;

    const visiblePersonIds = new Set(
      profiles
        .filter((gp) =>
          this.scopedAuthz.isProfileVisibleForAccessLevel(gp.privacyLevel, accessLevel),
        )
        .map((gp) => gp.personId),
    );
    return items.filter((item) => !item.personId || visiblePersonIds.has(item.personId));
  }

  // --- Events & RSVP (Giỗ tổ, Ngày giỗ, Họp họ) ---
  async createEvent(userId: string, dto: CreateClanEventDto) {
    await this.scopedAuthz.assertBranchOrGenealogyEditAccess(
      userId,
      dto.genealogyId,
      dto.branchId,
      'EDITOR',
    );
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
    await this.scopedAuthz.assertGenealogyAccess(userId, event.genealogyId, 'PROPOSE');

    return this.prisma.eventParticipant.upsert({
      where: { eventId_userId: { userId, eventId } },
      update: { status: dto.status, note: dto.note ?? null },
      create: { userId, eventId, status: dto.status, note: dto.note ?? null },
    });
  }

  // --- Albums & Media / Document Archive ---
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
    const accessLevel = await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const allowedVisibilities: MediaVisibility[] =
      accessLevel === 'ADMIN'
        ? ['PUBLIC', 'GENEALOGY', 'BRANCH', 'ADMIN_ONLY', 'PRIVATE']
        : accessLevel === 'VIEW'
          ? ['PUBLIC', 'GENEALOGY']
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
                ...(accessLevel === 'ADMIN'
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
    if (dto.personId) {
      await this.scopedAuthz.assertPersonsInEditableScope(userId, dto.genealogyId, [dto.personId]);
    } else {
      await this.scopedAuthz.assertGenealogyAccess(userId, dto.genealogyId, 'EDITOR');
    }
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
    const accessLevel = await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const visibilityFilter: Prisma.MediaWhereInput =
      accessLevel === 'ADMIN'
        ? {}
        : accessLevel === 'VIEW'
          ? { visibility: { in: ['PUBLIC', 'GENEALOGY'] } }
          : {
              OR: [
                { uploadedById: userId },
                { visibility: { in: ['PUBLIC', 'GENEALOGY', 'BRANCH'] } },
              ],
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

  private assertCanViewMediaVisibility(
    visibility: MediaVisibility,
    accessLevel: string,
    isUploader: boolean,
  ): void {
    if (accessLevel === 'ADMIN' || isUploader) return;
    if (visibility === MediaVisibility.PRIVATE || visibility === MediaVisibility.ADMIN_ONLY) {
      throw new ForbiddenException('Insufficient permissions for this private archive file');
    }
    if (visibility === MediaVisibility.BRANCH && accessLevel === 'VIEW') {
      throw new ForbiddenException('Guests cannot access internal branch archive files');
    }
  }

  async createMediaSignedUrl(userId: string, mediaId: string, ttlSeconds = 300) {
    const media = await this.prisma.media.findFirst({
      where: { id: mediaId, deletedAt: null },
    });
    if (!media) throw new NotFoundException('Media item not found');
    const level = await this.scopedAuthz.assertGenealogyAccess(userId, media.genealogyId, 'VIEW');
    this.assertCanViewMediaVisibility(media.visibility, level, media.uploadedById === userId);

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
    const level = await this.scopedAuthz.assertGenealogyAccess(
      verified.userId,
      media.genealogyId,
      'VIEW',
    );
    this.assertCanViewMediaVisibility(
      media.visibility,
      level,
      media.uploadedById === verified.userId,
    );

    const object = await this.storageService.getObjectStream(media.storageKey);
    return {
      ...object,
      title: media.title ?? media.id,
      contentType: object.contentType ?? media.mimeType,
    };
  }
}
