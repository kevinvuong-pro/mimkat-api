import { ConfigService } from '@nestjs/config';
import { Optional, Injectable, NotFoundException } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { resolveUserAvatar } from '@/common/utils/avatar.util';
import { resolvePersonLinks } from '@/common/utils/person-links.util';
import { GenealogyAuthService } from '@/genealogies/genealogy-auth.service';
import { AuditScope, type Prisma, type MilestoneType } from '@/generated/prisma/client';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import type { CreateMilestoneDto, UpdateMilestoneDto } from '@/milestones/dto/milestone.dto';
import { inferDatePrecision, assertValidPartialDate } from '@/common/utils/partial-date.util';

@Injectable()
export class MilestonesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly genealogyAuth: GenealogyAuthService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private async assertPersonsExist(
    tx: Prisma.TransactionClient,
    genealogyId: string,
    personIds: string[],
  ) {
    if (personIds.length === 0) return;
    const found = await tx.genealogyPerson.findMany({
      select: { id: true },
      where: { genealogyId, deletedAt: null, id: { in: personIds } },
    });
    if (found.length !== personIds.length) {
      throw new NotFoundException('One or more related persons not found in this genealogy');
    }
  }

  private mapMilestoneResponse<
    T extends {
      allPersons?: boolean;
      person: null | { id: string; fullName: string; avatar: null | string };
      relatedPersons?: { person: { id: string; fullName: string; avatar: null | string } }[];
    },
  >(row: T) {
    const linked = (row.relatedPersons ?? []).map((item) => item.person);
    const persons = linked.length > 0 ? linked : row.person ? [row.person] : [];
    const { relatedPersons: _unused, ...rest } = row;
    return {
      ...rest,
      persons,
      allPersons: Boolean(row.allPersons),
    };
  }

  async list(
    genealogyId: string,
    userId: string,
    pagination: PaginationParams,
    filters?: { search?: string; personId?: string; type?: MilestoneType },
  ) {
    await this.genealogyAuth.requireMember(genealogyId, userId);

    const query = filters?.search?.trim();
    const where: Prisma.MilestoneWhereInput = {
      genealogyId,
      deletedAt: null,
      ...(filters?.type ? { type: filters.type } : {}),
      ...(filters?.personId
        ? {
            OR: [
              { personId: filters.personId },
              { allPersons: true },
              { relatedPersons: { some: { personId: filters.personId } } },
            ],
          }
        : {}),
      ...(query
        ? {
            OR: [
              { title: { contains: query, mode: 'insensitive' } },
              { description: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.milestone.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [
          { eventYear: 'desc' },
          { eventMonth: 'asc' },
          { eventDay: 'asc' },
          { createdAt: 'desc' },
        ],
        include: {
          person: { select: { id: true, avatar: true, fullName: true } },
          createdBy: { select: { id: true, avatar: true, fullName: true, username: true } },
          relatedPersons: {
            where: { person: { deletedAt: null } },
            select: { person: { select: { id: true, avatar: true, fullName: true } } },
          },
        },
      }),
      this.prisma.milestone.count({ where }),
    ]);

    const items = rows.map((row) => ({
      ...this.mapMilestoneResponse(row),
      createdBy: resolveUserAvatar(row.createdBy, this.config),
    }));

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async create(genealogyId: string, actorId: string, dto: CreateMilestoneDto) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    assertValidPartialDate(
      {
        isLunar: false,
        day: dto.eventDay ?? null,
        year: dto.eventYear ?? null,
        month: dto.eventMonth ?? null,
      },
      'Milestone solar event date',
    );
    if (dto.lunarYear !== undefined || dto.lunarMonth !== undefined || dto.lunarDay !== undefined) {
      assertValidPartialDate(
        {
          isLunar: true,
          day: dto.lunarDay ?? null,
          year: dto.lunarYear ?? null,
          month: dto.lunarMonth ?? null,
        },
        'Milestone lunar event date',
      );
    }

    const hasSolar = Boolean(dto.eventYear || dto.eventMonth || dto.eventDay);
    const hasLunar = Boolean(dto.lunarYear || dto.lunarMonth || dto.lunarDay);
    const isLunar = dto.isLunar ?? (hasLunar && !hasSolar);

    return this.prisma.$transaction(async (tx) => {
      const links = resolvePersonLinks(dto) ?? {
        personIds: [],
        allPersons: false,
        primaryPersonId: null,
      };
      await this.assertPersonsExist(tx, genealogyId, links.personIds);

      const milestone = await tx.milestone.create({
        include: {
          person: { select: { id: true, avatar: true, fullName: true } },
          relatedPersons: {
            where: { person: { deletedAt: null } },
            select: { person: { select: { id: true, avatar: true, fullName: true } } },
          },
        },
        data: {
          isLunar,
          genealogyId,
          type: dto.type,
          title: dto.title,
          createdById: actorId,
          updatedById: actorId,
          allPersons: links.allPersons,
          eventDay: dto.eventDay ?? null,
          lunarDay: dto.lunarDay ?? null,
          personId: links.primaryPersonId,
          eventYear: dto.eventYear ?? null,
          lunarYear: dto.lunarYear ?? null,
          eventMonth: dto.eventMonth ?? null,
          lunarMonth: dto.lunarMonth ?? null,
          description: dto.description ?? null,
          isRecurring: dto.isRecurring ?? false,
          datePrecision:
            dto.datePrecision ??
            inferDatePrecision(
              dto.eventYear ?? dto.lunarYear,
              dto.eventMonth ?? dto.lunarMonth,
              dto.eventDay ?? dto.lunarDay,
            ),
          ...(links.personIds.length > 0
            ? {
                relatedPersons: {
                  createMany: {
                    data: links.personIds.map((personId) => ({ personId })),
                  },
                },
              }
            : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          genealogyId,
          entityId: milestone.id,
          entityType: 'MILESTONE',
          action: 'MILESTONE_CREATED',
          scope: AuditScope.GENEALOGY,
          metadata: { type: milestone.type, title: milestone.title },
        },
        tx,
      );

      return this.mapMilestoneResponse(milestone);
    });
  }

  async update(genealogyId: string, milestoneId: string, actorId: string, dto: UpdateMilestoneDto) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.milestone.findFirst({
        where: { genealogyId, deletedAt: null, id: milestoneId },
      });
      if (!current) throw new NotFoundException('Milestone not found');

      const links = resolvePersonLinks(dto);
      if (links) {
        await this.assertPersonsExist(tx, genealogyId, links.personIds);
        await tx.milestonePerson.deleteMany({
          where: { genealogyId, milestoneId },
        });
        if (links.personIds.length > 0) {
          await tx.milestonePerson.createMany({
            data: links.personIds.map((personId) => ({
              personId,
              genealogyId,
              milestoneId,
            })),
          });
        }
      }

      const eventYear = dto.eventYear !== undefined ? dto.eventYear : current.eventYear;
      const eventMonth = dto.eventMonth !== undefined ? dto.eventMonth : current.eventMonth;
      const eventDay = dto.eventDay !== undefined ? dto.eventDay : current.eventDay;
      const lunarYear = dto.lunarYear !== undefined ? dto.lunarYear : current.lunarYear;
      const lunarMonth = dto.lunarMonth !== undefined ? dto.lunarMonth : current.lunarMonth;
      const lunarDay = dto.lunarDay !== undefined ? dto.lunarDay : current.lunarDay;
      const hasSolar = Boolean(eventYear || eventMonth || eventDay);
      const hasLunar = Boolean(lunarYear || lunarMonth || lunarDay);
      const isLunar =
        dto.isLunar !== undefined
          ? dto.isLunar
          : hasLunar && !hasSolar
            ? true
            : hasSolar && !hasLunar
              ? false
              : current.isLunar;

      assertValidPartialDate(
        { day: eventDay, isLunar: false, year: eventYear, month: eventMonth },
        'Milestone solar event date',
      );
      if (lunarYear !== null || lunarMonth !== null || lunarDay !== null) {
        assertValidPartialDate(
          { day: lunarDay, isLunar: true, year: lunarYear, month: lunarMonth },
          'Milestone lunar event date',
        );
      }

      const updated = await tx.milestone.update({
        where: { id: milestoneId },
        include: {
          person: { select: { id: true, avatar: true, fullName: true } },
          relatedPersons: {
            where: { person: { deletedAt: null } },
            select: { person: { select: { id: true, avatar: true, fullName: true } } },
          },
        },
        data: {
          ...(dto.title !== undefined ? { title: dto.title } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.type !== undefined ? { type: dto.type } : {}),
          ...(links ? { allPersons: links.allPersons, personId: links.primaryPersonId } : {}),
          isLunar,
          eventDay,
          lunarDay,
          eventYear,
          lunarYear,
          eventMonth,
          lunarMonth,
          updatedById: actorId,
          datePrecision:
            dto.datePrecision ??
            inferDatePrecision(
              eventYear ?? lunarYear,
              eventMonth ?? lunarMonth,
              eventDay ?? lunarDay,
            ),
          ...(dto.isRecurring !== undefined ? { isRecurring: dto.isRecurring } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          genealogyId,
          entityId: milestoneId,
          entityType: 'MILESTONE',
          action: 'MILESTONE_UPDATED',
          scope: AuditScope.GENEALOGY,
        },
        tx,
      );

      return this.mapMilestoneResponse(updated);
    });
  }

  async remove(genealogyId: string, milestoneId: string, actorId: string) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.milestone.findFirst({
        where: { genealogyId, deletedAt: null, id: milestoneId },
      });
      if (!current) throw new NotFoundException('Milestone not found');

      if ('document' in tx && tx.document) {
        await tx.document.updateMany({
          data: { milestoneId: null },
          where: { genealogyId, milestoneId },
        });
      }

      await tx.milestone.update({
        where: { id: milestoneId },
        data: { updatedById: actorId, deletedAt: new Date() },
      });

      await this.auditService.log(
        {
          actorId,
          genealogyId,
          entityId: milestoneId,
          entityType: 'MILESTONE',
          action: 'MILESTONE_DELETED',
          scope: AuditScope.GENEALOGY,
          metadata: { title: current.title },
        },
        tx,
      );

      return { deleted: true };
    });
  }
}
