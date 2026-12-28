import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import { extname } from 'path';
import { randomUUID } from 'crypto';

import {
  RsvpEventDto,
  CreateAlbumDto,
  UpdateAlbumDto,
  CreateClanEventDto,
  CreateMediaItemDto,
  UpdateClanEventDto,
  UpdateMediaItemDto,
  UploadMediaItemDto,
  CreateTimelineEventDto,
  UpdateTimelineEventDto,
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
      throw new ForbiddenException('Chỉ quản trị viên dòng họ mới được quản lý tư liệu và sự kiện');
    }
  }

  private async assertPersonInGenealogy(genealogyId: string, personId?: null | string) {
    if (!personId) return;
    const person = await this.prisma.person.findFirst({
      select: { id: true },
      where: { genealogyId, id: personId, deletedAt: null },
    });
    if (!person) {
      throw new BadRequestException('Thành viên liên quan không tồn tại trong sổ gia phả này');
    }
  }

  // --- Timeline (core personal & clan milestones) ---
  async createTimelineEvent(userId: string, dto: CreateTimelineEventDto) {
    await this.assertCanManageContentInGenealogy(userId, dto.genealogyId);
    await this.assertPersonInGenealogy(dto.genealogyId, dto.personId);
    return this.prisma.timelineEvent.create({
      data: {
        ...dto,
        createdById: userId,
        title: dto.title.trim(),
      },
    });
  }

  async listTimeline(userId: string, genealogyId: string, personId?: string) {
    await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const [canManage, items, persons] = await Promise.all([
      this.membershipsService.canManageAnyInGenealogy(userId, genealogyId),
      this.prisma.timelineEvent.findMany({
        orderBy: [{ eventYear: 'asc' }, { eventMonth: 'asc' }, { eventDay: 'asc' }],
        where: {
          genealogyId,
          deletedAt: null,
          ...(personId ? { personId } : {}),
        },
      }),
      this.prisma.person.findMany({
        where: { genealogyId, deletedAt: null },
        select: { id: true, privacyLevel: true },
      }),
    ]);

    if (canManage) return items;

    const visiblePersonIds = new Set(
      persons.filter((p) => isVisibilityAllowed(p.privacyLevel, false)).map((p) => p.id),
    );
    return items.filter((item) => !item.personId || visiblePersonIds.has(item.personId));
  }

  async updateTimelineEvent(userId: string, id: string, dto: UpdateTimelineEventDto) {
    const existing = await this.prisma.timelineEvent.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy mốc lịch sử');
    await this.assertCanManageContentInGenealogy(userId, existing.genealogyId);
    await this.assertPersonInGenealogy(existing.genealogyId, dto.personId);
    return this.prisma.timelineEvent.update({
      where: { id },
      data: {
        ...(dto.personId !== undefined ? { personId: dto.personId } : {}),
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.calendar !== undefined ? { calendar: dto.calendar } : {}),
        ...(dto.datePrecision !== undefined ? { datePrecision: dto.datePrecision } : {}),
        ...(dto.eventYear !== undefined ? { eventYear: dto.eventYear } : {}),
        ...(dto.eventMonth !== undefined ? { eventMonth: dto.eventMonth } : {}),
        ...(dto.eventDay !== undefined ? { eventDay: dto.eventDay } : {}),
        ...(dto.isLeapMonth !== undefined ? { isLeapMonth: dto.isLeapMonth } : {}),
        ...(dto.dateText !== undefined ? { dateText: dto.dateText } : {}),
      },
    });
  }

  async deleteTimelineEvent(userId: string, id: string) {
    const existing = await this.prisma.timelineEvent.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy mốc lịch sử');
    await this.assertCanManageContentInGenealogy(userId, existing.genealogyId);
    await this.prisma.timelineEvent.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    return { id, deleted: true };
  }

  // --- Events & RSVP (Giỗ tổ, Ngày giỗ, Họp họ) ---
  async createEvent(userId: string, dto: CreateClanEventDto) {
    await this.assertCanManageContentInGenealogy(userId, dto.genealogyId);
    await this.assertPersonInGenealogy(dto.genealogyId, dto.personId);
    return this.prisma.event.create({
      data: {
        title: dto.title,
        createdById: userId,
        genealogyId: dto.genealogyId,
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

  async updateEvent(userId: string, id: string, dto: UpdateClanEventDto) {
    const existing = await this.prisma.event.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Không tìm thấy sự kiện');
    await this.assertCanManageContentInGenealogy(userId, existing.genealogyId);
    await this.assertPersonInGenealogy(existing.genealogyId, dto.personId);
    return this.prisma.event.update({
      where: { id },
      data: {
        ...(dto.personId !== undefined ? { personId: dto.personId } : {}),
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.location !== undefined ? { location: dto.location } : {}),
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.calendar !== undefined ? { calendar: dto.calendar } : {}),
        ...(dto.eventYear !== undefined ? { eventYear: dto.eventYear } : {}),
        ...(dto.eventMonth !== undefined ? { eventMonth: dto.eventMonth } : {}),
        ...(dto.eventDay !== undefined ? { eventDay: dto.eventDay } : {}),
        ...(dto.isLeapMonth !== undefined ? { isLeapMonth: dto.isLeapMonth } : {}),
        ...(dto.isRecurring !== undefined ? { isRecurring: dto.isRecurring } : {}),
        ...(dto.reminderDaysBefore !== undefined
          ? { reminderDaysBefore: dto.reminderDaysBefore }
          : {}),
        ...(dto.startsAt !== undefined
          ? { startsAt: dto.startsAt ? new Date(dto.startsAt) : null }
          : {}),
        ...(dto.endsAt !== undefined ? { endsAt: dto.endsAt ? new Date(dto.endsAt) : null } : {}),
      },
    });
  }

  async deleteEvent(userId: string, id: string) {
    const existing = await this.prisma.event.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Không tìm thấy sự kiện');
    await this.assertCanManageContentInGenealogy(userId, existing.genealogyId);
    await this.prisma.event.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    return { id, deleted: true };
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
      ? ['PUBLIC', 'GENEALOGY', 'ADMIN_ONLY', 'PRIVATE']
      : ['PUBLIC', 'GENEALOGY'];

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

  async updateAlbum(userId: string, id: string, dto: UpdateAlbumDto) {
    const existing = await this.prisma.album.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Không tìm thấy bộ sưu tập');
    await this.assertCanManageContentInGenealogy(userId, existing.genealogyId);
    return this.prisma.album.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
      },
    });
  }

  async deleteAlbum(userId: string, id: string) {
    const existing = await this.prisma.album.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Không tìm thấy bộ sưu tập');
    await this.assertCanManageContentInGenealogy(userId, existing.genealogyId);
    await this.prisma.$transaction(async (tx) => {
      await tx.media.updateMany({
        data: { albumId: null },
        where: { albumId: id, deletedAt: null },
      });
      await tx.album.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
    });
    return { id, deleted: true };
  }

  async createMediaItem(userId: string, dto: CreateMediaItemDto) {
    await this.assertCanManageContentInGenealogy(userId, dto.genealogyId);
    await this.assertPersonInGenealogy(dto.genealogyId, dto.personId);
    if (dto.albumId) {
      const album = await this.prisma.album.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: dto.albumId, genealogyId: dto.genealogyId },
      });
      if (!album) {
        throw new BadRequestException('Bộ sưu tập không tồn tại trong sổ gia phả này');
      }
    }
    return this.prisma.media.create({
      data: {
        uploadedById: userId,
        mimeType: dto.mimeType,
        title: dto.title.trim(),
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

  async uploadMediaItem(userId: string, dto: UploadMediaItemDto, file: Express.Multer.File) {
    await this.assertCanManageContentInGenealogy(userId, dto.genealogyId);
    await this.assertPersonInGenealogy(dto.genealogyId, dto.personId);
    if (dto.albumId) {
      const album = await this.prisma.album.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: dto.albumId, genealogyId: dto.genealogyId },
      });
      if (!album) {
        throw new BadRequestException('Bộ sưu tập không tồn tại trong sổ gia phả này');
      }
    }

    const rawExt = extname(file.originalname || '').toLowerCase();
    const safeExt = /^[.a-z0-9]{1,10}$/.test(rawExt) ? rawExt : '';
    const storageKey = `genealogies/${dto.genealogyId}/archive/${randomUUID()}${safeExt}`;
    const uploadedKey = await this.storageService.upload(file.buffer, storageKey, file.mimetype);
    const isDocument =
      dto.isDocument !== undefined
        ? dto.isDocument === 'true'
        : !file.mimetype.startsWith('image/');

    return this.prisma.media.create({
      data: {
        isDocument,
        sizeBytes: file.size,
        uploadedById: userId,
        mimeType: file.mimetype,
        storageKey: uploadedKey,
        title: dto.title.trim(),
        albumId: dto.albumId ?? null,
        genealogyId: dto.genealogyId,
        personId: dto.personId ?? null,
        description: dto.description?.trim() || null,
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
          OR: [{ uploadedById: userId }, { visibility: { in: ['PUBLIC', 'GENEALOGY'] } }],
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

  async updateMediaItem(userId: string, id: string, dto: UpdateMediaItemDto) {
    const existing = await this.prisma.media.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Không tìm thấy tư liệu');
    await this.assertCanManageContentInGenealogy(userId, existing.genealogyId);
    await this.assertPersonInGenealogy(existing.genealogyId, dto.personId);
    if (dto.albumId) {
      const album = await this.prisma.album.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: dto.albumId, genealogyId: existing.genealogyId },
      });
      if (!album) {
        throw new BadRequestException('Bộ sưu tập không tồn tại trong sổ gia phả này');
      }
    }
    return this.prisma.media.update({
      where: { id },
      data: {
        ...(dto.albumId !== undefined ? { albumId: dto.albumId } : {}),
        ...(dto.personId !== undefined ? { personId: dto.personId } : {}),
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
        ...(dto.isDocument !== undefined ? { isDocument: dto.isDocument } : {}),
      },
    });
  }

  async deleteMediaItem(userId: string, id: string) {
    const existing = await this.prisma.media.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Không tìm thấy tư liệu');
    await this.assertCanManageContentInGenealogy(userId, existing.genealogyId);
    await this.prisma.media.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    return { id, deleted: true };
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
