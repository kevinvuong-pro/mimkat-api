import {
  Logger,
  Optional,
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';

import {
  Prisma,
  AuditScope,
  MarriageStatus,
  ProposalStatus,
  ParentChildType,
  MembershipStatus,
  DocumentAccessLevel,
} from '@/generated/prisma/client';
import type {
  CreatePersonDto,
  UpdatePersonDto,
  CreateMarriageDto,
  UpdateMarriageDto,
  CreateParentChildDto,
} from '@/genealogies/dto/person.dto';
import {
  computePersonAge,
  inferDatePrecision,
  assertValidPartialDate,
  assertChronologicalPartialDates,
} from '@/common/utils/partial-date.util';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { StorageService } from '@/storage/storage.service';
import { GenealogyAuthService } from '@/genealogies/genealogy-auth.service';
import { ImageProcessingService } from '@/image-processing/image-processing.service';
import { resolveUserAvatar, resolveAvatarFromConfig } from '@/common/utils/avatar.util';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { replaceEntityAvatar, uploadPublicWebpAvatar } from '@/genealogies/avatar-upload.util';

type DbClient = PrismaService | Prisma.TransactionClient;

export interface PersonMutationContext {
  actorId: string;
  genealogyId: string;
  proposalId?: string;
  approvedById?: string;
}

const MAX_BIOLOGICAL_PARENTS = 2;

@Injectable()
export class PersonsService {
  private readonly logger = new Logger(PersonsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly genealogyAuth: GenealogyAuthService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly storage?: StorageService,
    @Optional() private readonly imageProcessing?: ImageProcessingService,
  ) {}

  private resolveAndValidatePersonDates(
    input: {
      isDeceased: boolean;
      birthIsLunar?: boolean;
      deathIsLunar?: boolean;
      birthDay: null | number;
      deathDay: null | number;
      birthYear: null | number;
      deathYear: null | number;
      birthMonth: null | number;
      deathMonth: null | number;
      birthLunarDay: null | number;
      deathLunarDay: null | number;
      birthLunarYear: null | number;
      currentBirthIsLunar?: boolean;
      currentDeathIsLunar?: boolean;
      deathLunarYear: null | number;
      birthLunarMonth: null | number;
      deathLunarMonth: null | number;
      birthDatePrecision?: CreatePersonDto['birthDatePrecision'];
      deathDatePrecision?: CreatePersonDto['deathDatePrecision'];
    },
    hasIncomingDeathDate: boolean,
  ) {
    if (!input.isDeceased && hasIncomingDeathDate) {
      throw new BadRequestException('Cannot set death date for a living person');
    }

    const { isDeceased } = input;
    const birthYear = input.birthYear;
    const birthMonth = input.birthMonth;
    const birthDay = input.birthDay;
    const birthLunarYear = input.birthLunarYear;
    const birthLunarMonth = input.birthLunarMonth;
    const birthLunarDay = input.birthLunarDay;

    const hasSolarBirth = Boolean(birthYear || birthMonth || birthDay);
    const hasLunarBirth = Boolean(birthLunarYear || birthLunarMonth || birthLunarDay);
    const birthIsLunar =
      input.birthIsLunar !== undefined
        ? input.birthIsLunar
        : hasLunarBirth && !hasSolarBirth
          ? true
          : hasSolarBirth
            ? false
            : (input.currentBirthIsLunar ?? false);

    const deathYear = isDeceased ? input.deathYear : null;
    const deathMonth = isDeceased ? input.deathMonth : null;
    const deathDay = isDeceased ? input.deathDay : null;
    const deathLunarYear = isDeceased ? input.deathLunarYear : null;
    const deathLunarMonth = isDeceased ? input.deathLunarMonth : null;
    const deathLunarDay = isDeceased ? input.deathLunarDay : null;

    const hasSolarDeath = Boolean(deathYear || deathMonth || deathDay);
    const hasLunarDeath = Boolean(deathLunarYear || deathLunarMonth || deathLunarDay);
    const deathIsLunar = isDeceased
      ? input.deathIsLunar !== undefined
        ? input.deathIsLunar
        : hasLunarDeath && !hasSolarDeath
          ? true
          : hasSolarDeath
            ? false
            : (input.currentDeathIsLunar ?? false)
      : false;

    const birthPartial = { day: birthDay, isLunar: false, year: birthYear, month: birthMonth };
    const birthLunarPartial = {
      isLunar: true,
      day: birthLunarDay,
      year: birthLunarYear,
      month: birthLunarMonth,
    };
    const deathPartial = { day: deathDay, isLunar: false, year: deathYear, month: deathMonth };
    const deathLunarPartial = {
      isLunar: true,
      day: deathLunarDay,
      year: deathLunarYear,
      month: deathLunarMonth,
    };

    assertValidPartialDate(birthPartial, 'Birth date');
    if (hasLunarBirth) assertValidPartialDate(birthLunarPartial, 'Lunar birth date');
    assertValidPartialDate(deathPartial, 'Death date');
    if (isDeceased && hasLunarDeath) {
      assertValidPartialDate(deathLunarPartial, 'Lunar death date');
    }
    if (isDeceased) {
      assertChronologicalPartialDates(birthPartial, deathPartial, 'Birth date', 'Death date');
      if (hasLunarBirth && hasLunarDeath) {
        assertChronologicalPartialDates(
          birthLunarPartial,
          deathLunarPartial,
          'Lunar birth date',
          'Lunar death date',
        );
      }
    }

    const hasSolarBirthPrecision = Boolean(birthYear || birthMonth || birthDay);
    const hasLunarBirthPrecision = Boolean(birthLunarYear || birthLunarMonth || birthLunarDay);
    const birthDatePrecision =
      input.birthDatePrecision ??
      (birthIsLunar && hasLunarBirthPrecision
        ? inferDatePrecision(birthLunarYear, birthLunarMonth, birthLunarDay)
        : hasSolarBirthPrecision
          ? inferDatePrecision(birthYear, birthMonth, birthDay)
          : inferDatePrecision(birthLunarYear, birthLunarMonth, birthLunarDay));

    const hasSolarDeathPrecision = Boolean(deathYear || deathMonth || deathDay);
    const hasLunarDeathPrecision = Boolean(deathLunarYear || deathLunarMonth || deathLunarDay);
    const deathDatePrecision = isDeceased
      ? (input.deathDatePrecision ??
        (deathIsLunar && hasLunarDeathPrecision
          ? inferDatePrecision(deathLunarYear, deathLunarMonth, deathLunarDay)
          : hasSolarDeathPrecision
            ? inferDatePrecision(deathYear, deathMonth, deathDay)
            : inferDatePrecision(deathLunarYear, deathLunarMonth, deathLunarDay)))
      : inferDatePrecision(null, null, null);

    return {
      birthDay,
      deathDay,
      birthYear,
      deathYear,
      birthMonth,
      deathMonth,
      birthIsLunar,
      deathIsLunar,
      birthLunarDay,
      deathLunarDay,
      birthLunarYear,
      deathLunarYear,
      birthLunarMonth,
      deathLunarMonth,
      birthDatePrecision,
      deathDatePrecision,
    };
  }

  private buildProposalMeta(ctx: PersonMutationContext): Record<string, string> {
    return {
      ...(ctx.proposalId ? { proposalId: ctx.proposalId } : {}),
      ...(ctx.approvedById ? { approvedById: ctx.approvedById } : {}),
    };
  }

  private serializePerson<
    T extends {
      isDeceased: boolean;
      birthIsLunar: boolean;
      deathIsLunar: boolean;
      avatar?: null | string;
      birthDay: null | number;
      deathDay: null | number;
      birthYear: null | number;
      deathYear: null | number;
      birthMonth: null | number;
      deathMonth: null | number;
      birthLunarDay?: null | number;
      deathLunarDay?: null | number;
      birthLunarYear?: null | number;
      deathLunarYear?: null | number;
      birthLunarMonth?: null | number;
      deathLunarMonth?: null | number;
      birthDatePrecision: string | Prisma.EnumDatePrecisionFilter;
      deathDatePrecision: string | Prisma.EnumDatePrecisionFilter;
    },
  >(person: T) {
    const birthDateForAge =
      person.birthYear != null
        ? {
            isLunar: false,
            day: person.birthDay,
            year: person.birthYear,
            month: person.birthMonth,
          }
        : {
            isLunar: true,
            day: person.birthLunarDay ?? null,
            year: person.birthLunarYear ?? null,
            month: person.birthLunarMonth ?? null,
          };
    const deathDateForAge =
      person.deathYear != null
        ? {
            isLunar: false,
            day: person.deathDay,
            year: person.deathYear,
            month: person.deathMonth,
          }
        : {
            isLunar: true,
            day: person.deathLunarDay ?? null,
            year: person.deathLunarYear ?? null,
            month: person.deathLunarMonth ?? null,
          };

    return {
      ...person,
      avatar: resolveAvatarFromConfig(person.avatar, this.config),
      age: computePersonAge(birthDateForAge, person.isDeceased, deathDateForAge),
    };
  }

  async listPersons(
    genealogyId: string,
    userId: string,
    pagination: PaginationParams,
    filters?: { search?: string; isDeceased?: boolean },
  ) {
    await this.genealogyAuth.requireMember(genealogyId, userId);

    const query = filters?.search?.trim();
    const where: Prisma.GenealogyPersonWhereInput = {
      genealogyId,
      deletedAt: null,
      ...(filters?.isDeceased !== undefined ? { isDeceased: filters.isDeceased } : {}),
      ...(query
        ? {
            OR: [
              { fullName: { contains: query, mode: 'insensitive' } },
              { birthPlace: { contains: query, mode: 'insensitive' } },
              { notes: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.genealogyPerson.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ birthYear: 'asc' }, { fullName: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.genealogyPerson.count({ where }),
    ]);

    return createPaginatedData(
      rows.map((p) => this.serializePerson(p)),
      total,
      pagination.page,
      pagination.limit,
    );
  }

  async getPersonDetail(genealogyId: string, personId: string, userId: string) {
    const membership = await this.genealogyAuth.requireMember(genealogyId, userId);
    const isAdmin = this.genealogyAuth.isAdminRole(membership.role);

    const person = await this.prisma.genealogyPerson.findFirst({
      where: { genealogyId, id: personId, deletedAt: null },
      include: {
        association: {
          include: { user: { select: { id: true, avatar: true, fullName: true, username: true } } },
        },
      },
    });
    if (!person) throw new NotFoundException('Person not found');

    const [
      parentLinks,
      childLinks,
      directMarriages,
      inverseMarriages,
      milestones,
      documents,
      pendingProposals,
      history,
    ] = await Promise.all([
      this.prisma.parentChildRelationship.findMany({
        include: { parent: true },
        orderBy: { createdAt: 'asc' },
        where: { genealogyId, deletedAt: null, childId: personId, parent: { deletedAt: null } },
      }),
      this.prisma.parentChildRelationship.findMany({
        include: { child: true },
        orderBy: { createdAt: 'asc' },
        where: { genealogyId, deletedAt: null, parentId: personId, child: { deletedAt: null } },
      }),
      this.prisma.marriageRelationship.findMany({
        include: { spousePerson: true },
        where: { personId, genealogyId, deletedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { startYear: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.marriageRelationship.findMany({
        include: { person: true },
        orderBy: [{ sortOrder: 'asc' }, { startYear: 'asc' }, { createdAt: 'asc' }],
        where: {
          genealogyId,
          deletedAt: null,
          spousePersonId: personId,
          person: { deletedAt: null },
        },
      }),
      this.prisma.milestone.findMany({
        orderBy: [{ eventYear: 'desc' }, { createdAt: 'desc' }],
        where: {
          genealogyId,
          deletedAt: null,
          OR: [{ personId }, { allPersons: true }, { relatedPersons: { some: { personId } } }],
        },
      }),
      this.prisma.document.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          fileSize: true,
          mimeType: true,
          createdAt: true,
          allPersons: true,
          accessLevel: true,
          originalFileName: true,
        },
        where: {
          genealogyId,
          deletedAt: null,
          OR: [{ personId }, { allPersons: true }, { relatedPersons: { some: { personId } } }],
          ...(isAdmin ? {} : { accessLevel: DocumentAccessLevel.ALL_MEMBERS }),
        },
      }),
      this.prisma.changeProposal.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          submittedBy: { select: { id: true, avatar: true, fullName: true, username: true } },
        },
        where: {
          genealogyId,
          targetEntityId: personId,
          status: ProposalStatus.PENDING,
          ...(isAdmin ? {} : { submittedById: userId }),
        },
      }),
      this.prisma.auditLog.findMany({
        take: 20,
        orderBy: { createdAt: 'desc' },
        include: { actor: { select: { id: true, avatar: true, fullName: true, username: true } } },
        where: {
          genealogyId,
          entityId: personId,
          entityType: 'PERSON',
          scope: AuditScope.GENEALOGY,
        },
      }),
    ]);

    const marriages = [
      ...directMarriages
        .filter((m) => !m.spousePersonId || (m.spousePerson && !m.spousePerson.deletedAt))
        .map((m) => ({
          id: m.id,
          notes: m.notes,
          endDay: m.endDay,
          status: m.status,
          endYear: m.endYear,
          version: m.version,
          endMonth: m.endMonth,
          startDay: m.startDay,
          sortOrder: m.sortOrder,
          startYear: m.startYear,
          endIsLunar: m.endIsLunar,
          startMonth: m.startMonth,
          startIsLunar: m.startIsLunar,
          direction: 'primary' as const,
          endDatePrecision: m.endDatePrecision,
          startDatePrecision: m.startDatePrecision,
          spousePersonId: m.spousePerson && !m.spousePerson.deletedAt ? m.spousePersonId : null,
          spouseName:
            m.spousePerson && !m.spousePerson.deletedAt ? m.spousePerson.fullName : m.spouseName,
          spouseGender:
            m.spousePerson && !m.spousePerson.deletedAt ? m.spousePerson.gender : m.spouseGender,
          spouseAvatar:
            m.spousePerson && !m.spousePerson.deletedAt
              ? resolveAvatarFromConfig(m.spousePerson.avatar, this.config)
              : null,
        })),
      ...inverseMarriages.map((m) => ({
        id: m.id,
        notes: m.notes,
        endDay: m.endDay,
        status: m.status,
        endYear: m.endYear,
        version: m.version,
        endMonth: m.endMonth,
        startDay: m.startDay,
        sortOrder: m.sortOrder,
        startYear: m.startYear,
        endIsLunar: m.endIsLunar,
        startMonth: m.startMonth,
        spousePersonId: m.personId,
        startIsLunar: m.startIsLunar,
        direction: 'inverse' as const,
        spouseGender: m.person.gender,
        spouseName: m.person.fullName,
        endDatePrecision: m.endDatePrecision,
        startDatePrecision: m.startDatePrecision,
        spouseAvatar: resolveAvatarFromConfig(m.person.avatar, this.config),
      })),
    ].sort((a, b) => {
      const orderDiff = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
      if (orderDiff !== 0) return orderDiff;
      const aYear = a.startYear ?? Number.MAX_SAFE_INTEGER;
      const bYear = b.startYear ?? Number.MAX_SAFE_INTEGER;
      return aYear - bYear;
    });

    const serializedPerson = this.serializePerson(person);

    return {
      ...serializedPerson,
      documents,
      milestones,
      spouses: marriages,
      history: history.map((h) => ({
        ...h,
        actor: resolveUserAvatar(h.actor, this.config),
      })),
      pendingProposals: pendingProposals.map((pr) => ({
        ...pr,
        submittedBy: resolveUserAvatar(pr.submittedBy, this.config),
      })),
      children: childLinks.map((l) => ({
        type: l.type,
        notes: l.notes,
        relationshipId: l.id,
        person: this.serializePerson(l.child),
      })),
      parents: parentLinks.map((l) => ({
        type: l.type,
        notes: l.notes,
        relationshipId: l.id,
        person: this.serializePerson(l.parent),
      })),
      association: person.association
        ? {
            ...person.association,
            user: resolveUserAvatar(person.association.user, this.config),
          }
        : null,
    };
  }

  async createPerson(genealogyId: string, actorId: string, dto: CreatePersonDto) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);
    return this.prisma.$transaction((tx) =>
      this.createPersonInTransaction(tx, { actorId, genealogyId }, dto),
    );
  }

  async createPersonInTransaction(
    tx: Prisma.TransactionClient,
    ctx: PersonMutationContext,
    dto: CreatePersonDto,
  ) {
    const hasDeathDate = Boolean(
      dto.deathYear ||
      dto.deathMonth ||
      dto.deathDay ||
      dto.deathLunarYear ||
      dto.deathLunarMonth ||
      dto.deathLunarDay,
    );
    const isDeceased = dto.isDeceased ?? hasDeathDate;
    const dates = this.resolveAndValidatePersonDates(
      {
        isDeceased,
        birthDay: dto.birthDay ?? null,
        birthIsLunar: dto.birthIsLunar,
        deathDay: dto.deathDay ?? null,
        deathIsLunar: dto.deathIsLunar,
        birthYear: dto.birthYear ?? null,
        deathYear: dto.deathYear ?? null,
        birthMonth: dto.birthMonth ?? null,
        deathMonth: dto.deathMonth ?? null,
        birthLunarDay: dto.birthLunarDay ?? null,
        deathLunarDay: dto.deathLunarDay ?? null,
        birthDatePrecision: dto.birthDatePrecision,
        birthLunarYear: dto.birthLunarYear ?? null,
        deathDatePrecision: dto.deathDatePrecision,
        deathLunarYear: dto.deathLunarYear ?? null,
        birthLunarMonth: dto.birthLunarMonth ?? null,
        deathLunarMonth: dto.deathLunarMonth ?? null,
      },
      hasDeathDate,
    );

    const person = await tx.genealogyPerson.create({
      data: {
        ...dates,
        isDeceased,
        gender: dto.gender,
        fullName: dto.fullName,
        createdById: ctx.actorId,
        notes: dto.notes ?? null,
        updatedById: ctx.actorId,
        avatar: dto.avatar ?? null,
        genealogyId: ctx.genealogyId,
        biography: dto.biography ?? null,
        birthPlace: dto.birthPlace ?? null,
        deathPlace: isDeceased ? (dto.deathPlace ?? null) : null,
      },
    });

    await this.auditService.log(
      {
        entityId: person.id,
        actorId: ctx.actorId,
        entityType: 'PERSON',
        action: 'PERSON_CREATED',
        scope: AuditScope.GENEALOGY,
        genealogyId: ctx.genealogyId,
        metadata: {
          fullName: person.fullName,
          ...this.buildProposalMeta(ctx),
        },
      },
      tx,
    );

    return this.serializePerson(person);
  }

  async updatePerson(genealogyId: string, personId: string, actorId: string, dto: UpdatePersonDto) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);
    return this.prisma.$transaction((tx) =>
      this.updatePersonInTransaction(tx, { actorId, genealogyId }, personId, dto),
    );
  }

  async updatePersonInTransaction(
    tx: Prisma.TransactionClient,
    ctx: PersonMutationContext,
    personId: string,
    dto: UpdatePersonDto,
  ) {
    if (!personId) {
      throw new BadRequestException('personId is required');
    }

    const current = await tx.genealogyPerson.findFirst({
      where: { id: personId, deletedAt: null, genealogyId: ctx.genealogyId },
    });
    if (!current) throw new NotFoundException('Person not found');

    if (dto.expectedVersion !== undefined && current.version !== dto.expectedVersion) {
      throw new ConflictException('Person was modified by another user. Please refresh.');
    }

    const incomingDeathDate = Boolean(
      dto.deathYear ||
      dto.deathMonth ||
      dto.deathDay ||
      dto.deathLunarYear ||
      dto.deathLunarMonth ||
      dto.deathLunarDay,
    );
    const isDeceased =
      dto.isDeceased !== undefined ? dto.isDeceased : incomingDeathDate ? true : current.isDeceased;

    const dates = this.resolveAndValidatePersonDates(
      {
        isDeceased,
        birthIsLunar: dto.birthIsLunar,
        deathIsLunar: dto.deathIsLunar,
        currentBirthIsLunar: current.birthIsLunar,
        currentDeathIsLunar: current.deathIsLunar,
        birthDatePrecision: dto.birthDatePrecision,
        deathDatePrecision: dto.deathDatePrecision,
        birthDay: dto.birthDay !== undefined ? dto.birthDay : current.birthDay,
        deathDay: dto.deathDay !== undefined ? dto.deathDay : current.deathDay,
        birthYear: dto.birthYear !== undefined ? dto.birthYear : current.birthYear,
        deathYear: dto.deathYear !== undefined ? dto.deathYear : current.deathYear,
        birthMonth: dto.birthMonth !== undefined ? dto.birthMonth : current.birthMonth,
        deathMonth: dto.deathMonth !== undefined ? dto.deathMonth : current.deathMonth,
        birthLunarDay: dto.birthLunarDay !== undefined ? dto.birthLunarDay : current.birthLunarDay,
        deathLunarDay: dto.deathLunarDay !== undefined ? dto.deathLunarDay : current.deathLunarDay,
        birthLunarYear:
          dto.birthLunarYear !== undefined ? dto.birthLunarYear : current.birthLunarYear,
        deathLunarYear:
          dto.deathLunarYear !== undefined ? dto.deathLunarYear : current.deathLunarYear,
        birthLunarMonth:
          dto.birthLunarMonth !== undefined ? dto.birthLunarMonth : current.birthLunarMonth,
        deathLunarMonth:
          dto.deathLunarMonth !== undefined ? dto.deathLunarMonth : current.deathLunarMonth,
      },
      incomingDeathDate,
    );
    const deathPlace = isDeceased
      ? dto.deathPlace !== undefined
        ? dto.deathPlace
        : current.deathPlace
      : null;

    const updated = await tx.genealogyPerson.update({
      where: { id: personId },
      data: {
        ...(dto.fullName !== undefined ? { fullName: dto.fullName } : {}),
        ...(dto.gender !== undefined ? { gender: dto.gender } : {}),
        ...(dto.avatar !== undefined ? { avatar: dto.avatar } : {}),
        ...(dto.biography !== undefined ? { biography: dto.biography } : {}),
        ...(dto.birthPlace !== undefined ? { birthPlace: dto.birthPlace } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        ...dates,
        deathPlace,
        isDeceased,
        updatedById: ctx.actorId,
        version: { increment: 1 },
      },
    });

    if (
      (dto.fullName !== undefined && dto.fullName !== current.fullName) ||
      (dto.gender !== undefined && dto.gender !== current.gender)
    ) {
      await tx.marriageRelationship.updateMany({
        where: {
          deletedAt: null,
          spousePersonId: personId,
          genealogyId: ctx.genealogyId,
        },
        data: {
          ...(dto.fullName !== undefined ? { spouseName: dto.fullName } : {}),
          ...(dto.gender !== undefined ? { spouseGender: dto.gender } : {}),
        },
      });
    }

    await this.auditService.log(
      {
        entityId: personId,
        actorId: ctx.actorId,
        entityType: 'PERSON',
        action: 'PERSON_UPDATED',
        scope: AuditScope.GENEALOGY,
        genealogyId: ctx.genealogyId,
        metadata: {
          fields: Object.keys(dto).filter((k) => k !== 'expectedVersion'),
          ...this.buildProposalMeta(ctx),
        },
      },
      tx,
    );

    return this.serializePerson(updated);
  }

  /**
   * Soft-deletes a Person and cleanly resolves all dependent relationships & pending proposals inside a transaction.
   * NEVER deletes the linked User account!
   */
  async deletePerson(genealogyId: string, personId: string, actorId: string) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    return this.prisma.$transaction(async (tx) => {
      const person = await tx.genealogyPerson.findFirst({
        where: { genealogyId, id: personId, deletedAt: null },
      });
      if (!person) throw new NotFoundException('Person not found');

      const now = new Date();

      const [affectedParentChild, affectedMarriages] = await Promise.all([
        tx.parentChildRelationship.findMany({
          select: { id: true },
          where: {
            genealogyId,
            deletedAt: null,
            OR: [{ parentId: personId }, { childId: personId }],
          },
        }),
        tx.marriageRelationship.findMany({
          select: { id: true },
          where: {
            genealogyId,
            deletedAt: null,
            OR: [{ personId }, { spousePersonId: personId }],
          },
        }),
      ]);

      const [parentChildResult, marriageResult] = await Promise.all([
        tx.parentChildRelationship.updateMany({
          data: { deletedAt: now },
          where: {
            genealogyId,
            deletedAt: null,
            OR: [{ parentId: personId }, { childId: personId }],
          },
        }),
        tx.marriageRelationship.updateMany({
          data: { deletedAt: now },
          where: {
            genealogyId,
            deletedAt: null,
            OR: [{ personId }, { spousePersonId: personId }],
          },
        }),
      ]);

      // Remove PersonAccountAssociation WITHOUT deleting the User account
      await tx.personAccountAssociation.deleteMany({
        where: { personId, genealogyId },
      });

      // Cancel pending proposals targeting this deleted person or its removed relationships
      if ('changeProposal' in tx && tx.changeProposal) {
        const affectedTargetIds = [
          personId,
          ...affectedParentChild.map((r) => r.id),
          ...affectedMarriages.map((m) => m.id),
        ];
        await tx.changeProposal.updateMany({
          data: { version: { increment: 1 }, status: ProposalStatus.CANCELLED },
          where: {
            genealogyId,
            status: ProposalStatus.PENDING,
            targetEntityId: { in: affectedTargetIds },
          },
        });
      }

      // Detach related milestones & documents so they remain accessible
      await Promise.all([
        tx.milestone.updateMany({
          data: { personId: null },
          where: { personId, genealogyId },
        }),
        tx.document.updateMany({
          data: { personId: null },
          where: { personId, genealogyId },
        }),
      ]);

      await tx.genealogyPerson.update({
        where: { id: personId },
        data: { deletedAt: now, updatedById: actorId, version: { increment: 1 } },
      });

      await this.auditService.log(
        {
          actorId,
          genealogyId,
          entityId: personId,
          entityType: 'PERSON',
          action: 'PERSON_DELETED',
          scope: AuditScope.GENEALOGY,
          metadata: {
            fullName: person.fullName,
            removedMarriageLinks: marriageResult.count,
            removedParentChildLinks: parentChildResult.count,
          },
        },
        tx,
      );

      return {
        deleted: true,
        removedMarriageLinks: marriageResult.count,
        removedParentChildLinks: parentChildResult.count,
      };
    });
  }

  async linkAccount(genealogyId: string, personId: string, targetUserId: string, actorId: string) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    return this.prisma.$transaction(async (tx) => {
      const [person, membership] = await Promise.all([
        tx.genealogyPerson.findFirst({ where: { genealogyId, id: personId, deletedAt: null } }),
        tx.genealogyMembership.findUnique({
          where: { genealogyId_userId: { genealogyId, userId: targetUserId } },
        }),
      ]);

      if (!person) throw new NotFoundException('Person not found');
      if (!membership || membership.status !== MembershipStatus.APPROVED) {
        throw new BadRequestException('Target user must be an approved member of this genealogy');
      }

      const existing = await tx.personAccountAssociation.findFirst({
        where: {
          genealogyId,
          OR: [{ personId }, { userId: targetUserId }],
        },
      });
      if (existing) {
        throw new ConflictException(
          'This person or user account is already linked in this genealogy',
        );
      }

      const association = await tx.personAccountAssociation.create({
        data: {
          personId,
          genealogyId,
          linkedById: actorId,
          userId: targetUserId,
        },
      });

      await this.auditService.log(
        {
          actorId,
          genealogyId,
          entityId: personId,
          entityType: 'PERSON',
          scope: AuditScope.GENEALOGY,
          action: 'PERSON_ACCOUNT_LINKED',
          metadata: { linkedUserId: targetUserId },
        },
        tx,
      );

      return association;
    });
  }

  async unlinkAccount(genealogyId: string, personId: string, actorId: string) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.personAccountAssociation.deleteMany({
        where: { personId, genealogyId },
      });
      if (deleted.count === 0) throw new NotFoundException('Account link not found');

      await this.auditService.log(
        {
          actorId,
          genealogyId,
          entityId: personId,
          entityType: 'PERSON',
          scope: AuditScope.GENEALOGY,
          action: 'PERSON_ACCOUNT_UNLINKED',
        },
        tx,
      );
    });

    return { unlinked: true };
  }

  // ============================================================
  // PARENT-CHILD RELATIONSHIPS (WITH CYCLE & CONCURRENCY PROTECTION)
  // ============================================================

  async wouldCreateCycle(
    genealogyId: string,
    parentId: string,
    childId: string,
    db: DbClient = this.prisma,
  ): Promise<boolean> {
    if (parentId === childId) return true;

    const visited = new Set<string>([childId]);
    let frontier = [childId];

    while (frontier.length > 0) {
      const edges = await db.parentChildRelationship.findMany({
        select: { childId: true },
        where: {
          genealogyId,
          deletedAt: null,
          parentId: { in: frontier },
        },
      });

      const nextFrontier: string[] = [];
      for (const edge of edges) {
        if (edge.childId === parentId) {
          return true;
        }
        if (!visited.has(edge.childId)) {
          visited.add(edge.childId);
          nextFrontier.push(edge.childId);
        }
      }
      frontier = nextFrontier;
    }

    return false;
  }

  async assertValidParentChildLink(
    genealogyId: string,
    parentId: string,
    childId: string,
    type: ParentChildType = ParentChildType.BIOLOGICAL,
    db: DbClient = this.prisma,
  ): Promise<void> {
    if (parentId === childId) {
      throw new BadRequestException('A person cannot be their own parent');
    }

    const activeChildParentLinks = await db.parentChildRelationship.findMany({
      select: { id: true, type: true, parentId: true },
      where: {
        childId,
        genealogyId,
        deletedAt: null,
      },
    });

    if (activeChildParentLinks.some((link) => link.parentId === parentId)) {
      throw new ConflictException(
        'A parent-child relationship between these persons already exists',
      );
    }

    if (type === ParentChildType.BIOLOGICAL) {
      const bioCount = activeChildParentLinks.filter(
        (link) => link.type === ParentChildType.BIOLOGICAL,
      ).length;
      if (bioCount >= MAX_BIOLOGICAL_PARENTS) {
        throw new BadRequestException('A person cannot have more than 2 biological parents');
      }
    }

    const createsCycle = await this.wouldCreateCycle(genealogyId, parentId, childId, db);
    if (createsCycle) {
      throw new BadRequestException('Adding this relationship would create an ancestor cycle');
    }

    const activeMarriage = await db.marriageRelationship.findFirst({
      select: { id: true },
      where: {
        genealogyId,
        deletedAt: null,
        OR: [
          { personId: parentId, spousePersonId: childId },
          { personId: childId, spousePersonId: parentId },
        ],
      },
    });
    if (activeMarriage) {
      throw new BadRequestException('A spouse cannot be linked as a parent or child');
    }
  }

  async assertNotParentChildOrAncestor(
    genealogyId: string,
    personId: string,
    spousePersonId: string,
    db: DbClient = this.prisma,
  ): Promise<void> {
    const [spouseIsAncestor, personIsAncestor] = await Promise.all([
      this.wouldCreateCycle(genealogyId, personId, spousePersonId, db),
      this.wouldCreateCycle(genealogyId, spousePersonId, personId, db),
    ]);
    if (spouseIsAncestor || personIsAncestor) {
      throw new BadRequestException(
        'Cannot create a marriage between a parent/ancestor and their child/descendant',
      );
    }
  }

  async assertNoActiveDuplicateMarriage(
    genealogyId: string,
    personId: string,
    spousePersonId: string,
    excludeMarriageId?: string,
    db: DbClient = this.prisma,
  ): Promise<void> {
    const duplicateCurrent = await db.marriageRelationship.findFirst({
      select: { id: true },
      where: {
        genealogyId,
        deletedAt: null,
        status: MarriageStatus.CURRENT,
        ...(excludeMarriageId ? { id: { not: excludeMarriageId } } : {}),
        OR: [
          { personId, spousePersonId },
          { personId: spousePersonId, spousePersonId: personId },
        ],
      },
    });
    if (duplicateCurrent) {
      throw new ConflictException('An active marriage between these persons already exists');
    }
  }

  async addParentChild(genealogyId: string, actorId: string, dto: CreateParentChildDto) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);
    if (dto.parentId === dto.childId) {
      throw new BadRequestException('A person cannot be their own parent');
    }

    return this.prisma.$transaction((tx) =>
      this.addParentChildInTransaction(tx, { actorId, genealogyId }, dto),
    );
  }

  async addParentChildInTransaction(
    tx: Prisma.TransactionClient,
    ctx: PersonMutationContext,
    dto: CreateParentChildDto,
  ) {
    if (!dto.parentId || !dto.childId) {
      throw new BadRequestException('Both parentId and childId are required');
    }
    if (dto.parentId === dto.childId) {
      throw new BadRequestException('A person cannot be their own parent');
    }

    const type = dto.type ?? ParentChildType.BIOLOGICAL;

    // Serialize parent-child graph mutations per genealogy to prevent concurrent ReadCommitted ancestor cycles
    if ('$queryRaw' in tx && typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT "id" FROM "genealogies" WHERE "id" = ${ctx.genealogyId} FOR UPDATE`;
    }

    const [parent, child] = await Promise.all([
      tx.genealogyPerson.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: dto.parentId, genealogyId: ctx.genealogyId },
      }),
      tx.genealogyPerson.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: dto.childId, genealogyId: ctx.genealogyId },
      }),
    ]);
    if (!parent || !child) {
      throw new NotFoundException('Parent or child person not found in this genealogy');
    }

    await this.assertValidParentChildLink(ctx.genealogyId, dto.parentId, dto.childId, type, tx);

    const existingSameType = await tx.parentChildRelationship.findUnique({
      where: {
        genealogyId_parentId_childId_type: {
          type,
          childId: dto.childId,
          parentId: dto.parentId,
          genealogyId: ctx.genealogyId,
        },
      },
    });
    if (existingSameType && !existingSameType.deletedAt) {
      throw new ConflictException('This parent-child relationship already exists');
    }

    const relationship = existingSameType
      ? await tx.parentChildRelationship.update({
          where: { id: existingSameType.id },
          data: {
            deletedAt: null,
            createdById: ctx.actorId,
            notes: dto.notes ?? null,
          },
        })
      : await tx.parentChildRelationship.create({
          data: {
            type,
            childId: dto.childId,
            parentId: dto.parentId,
            createdById: ctx.actorId,
            notes: dto.notes ?? null,
            genealogyId: ctx.genealogyId,
          },
        });

    await this.auditService.log(
      {
        actorId: ctx.actorId,
        entityId: relationship.id,
        entityType: 'PARENT_CHILD',
        scope: AuditScope.GENEALOGY,
        action: 'PARENT_CHILD_ADDED',
        genealogyId: ctx.genealogyId,
        metadata: {
          type,
          childId: dto.childId,
          parentId: dto.parentId,
          ...this.buildProposalMeta(ctx),
        },
      },
      tx,
    );

    return relationship;
  }

  async removeParentChild(genealogyId: string, relationshipId: string, actorId: string) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);
    return this.prisma.$transaction((tx) =>
      this.removeParentChildInTransaction(tx, { actorId, genealogyId }, relationshipId),
    );
  }

  async removeParentChildInTransaction(
    tx: Prisma.TransactionClient,
    ctx: PersonMutationContext,
    relationshipId: string,
  ) {
    if (!relationshipId) {
      throw new BadRequestException('relationshipId is required');
    }

    const rel = await tx.parentChildRelationship.findFirst({
      where: { deletedAt: null, id: relationshipId, genealogyId: ctx.genealogyId },
    });
    if (!rel) throw new NotFoundException('Parent-child relationship not found');

    await tx.parentChildRelationship.update({
      where: { id: relationshipId },
      data: { deletedAt: new Date() },
    });

    await this.auditService.log(
      {
        actorId: ctx.actorId,
        entityId: relationshipId,
        entityType: 'PARENT_CHILD',
        scope: AuditScope.GENEALOGY,
        genealogyId: ctx.genealogyId,
        action: 'PARENT_CHILD_REMOVED',
        metadata: {
          type: rel.type,
          childId: rel.childId,
          parentId: rel.parentId,
          ...this.buildProposalMeta(ctx),
        },
      },
      tx,
    );

    return { removed: true };
  }

  // ============================================================
  // MARRIAGE RELATIONSHIPS
  // ============================================================

  async addMarriage(genealogyId: string, actorId: string, dto: CreateMarriageDto) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);
    return this.prisma.$transaction((tx) =>
      this.addMarriageInTransaction(tx, { actorId, genealogyId }, dto),
    );
  }

  async addMarriageInTransaction(
    tx: Prisma.TransactionClient,
    ctx: PersonMutationContext,
    dto: CreateMarriageDto,
  ) {
    if (!dto.personId) {
      throw new BadRequestException('personId is required');
    }
    if (dto.spousePersonId && dto.spousePersonId === dto.personId) {
      throw new BadRequestException('A person cannot be married to themselves');
    }
    if (!dto.spousePersonId && !dto.spouseName?.trim()) {
      throw new BadRequestException('Either spousePersonId or spouseName is required');
    }

    const startPartial = {
      day: dto.startDay ?? null,
      year: dto.startYear ?? null,
      month: dto.startMonth ?? null,
      isLunar: dto.startIsLunar ?? false,
    };
    const endPartial = {
      day: dto.endDay ?? null,
      year: dto.endYear ?? null,
      month: dto.endMonth ?? null,
      isLunar: dto.endIsLunar ?? false,
    };
    assertValidPartialDate(startPartial, 'Marriage start date');
    assertValidPartialDate(endPartial, 'Marriage end date');
    assertChronologicalPartialDates(
      startPartial,
      endPartial,
      'Marriage start date',
      'Marriage end date',
    );

    // Serialize marriage mutations per genealogy to prevent concurrent duplicate active marriages
    if ('$queryRaw' in tx && typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT "id" FROM "genealogies" WHERE "id" = ${ctx.genealogyId} FOR UPDATE`;
    }

    const person = await tx.genealogyPerson.findFirst({
      where: { deletedAt: null, id: dto.personId, genealogyId: ctx.genealogyId },
    });
    if (!person) throw new NotFoundException('Person not found in this genealogy');

    let spouseName = dto.spouseName?.trim() || null;
    let spouseGender = dto.spouseGender;
    const effectiveStatus = dto.status ?? MarriageStatus.CURRENT;

    if (dto.spousePersonId) {
      const spouse = await tx.genealogyPerson.findFirst({
        where: { deletedAt: null, id: dto.spousePersonId, genealogyId: ctx.genealogyId },
      });
      if (!spouse) {
        throw new NotFoundException('Spouse person not found in this genealogy');
      }
      spouseName = spouseName ?? spouse.fullName;
      spouseGender = spouseGender ?? spouse.gender;

      await this.assertNotParentChildOrAncestor(
        ctx.genealogyId,
        dto.personId,
        dto.spousePersonId,
        tx,
      );

      if (effectiveStatus === MarriageStatus.CURRENT) {
        await this.assertNoActiveDuplicateMarriage(
          ctx.genealogyId,
          dto.personId,
          dto.spousePersonId,
          undefined,
          tx,
        );
      }
    }

    try {
      const marriage = await tx.marriageRelationship.create({
        data: {
          spouseName,
          spouseGender,
          endDay: endPartial.day,
          personId: dto.personId,
          status: effectiveStatus,
          createdById: ctx.actorId,
          endYear: endPartial.year,
          notes: dto.notes ?? null,
          endMonth: endPartial.month,
          startDay: startPartial.day,
          genealogyId: ctx.genealogyId,
          startYear: startPartial.year,
          sortOrder: dto.sortOrder ?? 0,
          endIsLunar: endPartial.isLunar,
          startMonth: startPartial.month,
          startIsLunar: startPartial.isLunar,
          spousePersonId: dto.spousePersonId ?? null,
          endDatePrecision:
            dto.endDatePrecision ??
            inferDatePrecision(endPartial.year, endPartial.month, endPartial.day),
          startDatePrecision:
            dto.startDatePrecision ??
            inferDatePrecision(startPartial.year, startPartial.month, startPartial.day),
        },
      });

      await this.auditService.log(
        {
          actorId: ctx.actorId,
          entityId: marriage.id,
          entityType: 'MARRIAGE',
          action: 'MARRIAGE_ADDED',
          scope: AuditScope.GENEALOGY,
          genealogyId: ctx.genealogyId,
          metadata: {
            spouseName,
            personId: dto.personId,
            spousePersonId: dto.spousePersonId ?? null,
            ...this.buildProposalMeta(ctx),
          },
        },
        tx,
      );

      return marriage;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An active marriage between these persons already exists');
      }
      throw error;
    }
  }

  async updateMarriage(
    genealogyId: string,
    marriageId: string,
    actorId: string,
    dto: UpdateMarriageDto,
  ) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);
    return this.prisma.$transaction((tx) =>
      this.updateMarriageInTransaction(tx, { actorId, genealogyId }, marriageId, dto),
    );
  }

  async updateMarriageInTransaction(
    tx: Prisma.TransactionClient,
    ctx: PersonMutationContext,
    marriageId: string,
    dto: UpdateMarriageDto,
  ) {
    if (!marriageId) {
      throw new BadRequestException('marriageId is required');
    }

    // Serialize marriage updates per genealogy to prevent concurrent duplicate active marriages
    if ('$queryRaw' in tx && typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT "id" FROM "genealogies" WHERE "id" = ${ctx.genealogyId} FOR UPDATE`;
    }

    const current = await tx.marriageRelationship.findFirst({
      where: { id: marriageId, deletedAt: null, genealogyId: ctx.genealogyId },
    });
    if (!current) throw new NotFoundException('Marriage relationship not found');

    if (dto.expectedVersion !== undefined && current.version !== dto.expectedVersion) {
      throw new ConflictException('Marriage was modified by another user. Please refresh.');
    }

    const effectiveSpousePersonId =
      dto.spousePersonId !== undefined ? dto.spousePersonId : current.spousePersonId;
    if (effectiveSpousePersonId && effectiveSpousePersonId === current.personId) {
      throw new BadRequestException('A person cannot be married to themselves');
    }

    let effectiveSpouseName =
      dto.spouseName !== undefined ? dto.spouseName?.trim() || null : current.spouseName;
    let effectiveSpouseGender =
      dto.spouseGender !== undefined ? dto.spouseGender : current.spouseGender;
    const effectiveStatus = dto.status !== undefined ? dto.status : current.status;

    if (effectiveSpousePersonId) {
      const spouse = await tx.genealogyPerson.findFirst({
        where: { deletedAt: null, id: effectiveSpousePersonId, genealogyId: ctx.genealogyId },
      });
      if (!spouse) throw new NotFoundException('Spouse person not found in this genealogy');

      // Refresh cached spouse metadata when switching linked spousePersonId
      if (effectiveSpousePersonId !== current.spousePersonId) {
        effectiveSpouseName = dto.spouseName?.trim() || spouse.fullName;
        effectiveSpouseGender = dto.spouseGender ?? spouse.gender;

        await this.assertNotParentChildOrAncestor(
          ctx.genealogyId,
          current.personId,
          effectiveSpousePersonId,
          tx,
        );
      }

      if (effectiveStatus === MarriageStatus.CURRENT) {
        await this.assertNoActiveDuplicateMarriage(
          ctx.genealogyId,
          current.personId,
          effectiveSpousePersonId,
          marriageId,
          tx,
        );
      }
    } else if (!effectiveSpouseName?.trim()) {
      throw new BadRequestException('Either spousePersonId or spouseName is required');
    }

    const startYear = dto.startYear !== undefined ? dto.startYear : current.startYear;
    const startMonth = dto.startMonth !== undefined ? dto.startMonth : current.startMonth;
    const startDay = dto.startDay !== undefined ? dto.startDay : current.startDay;
    const startIsLunar = dto.startIsLunar !== undefined ? dto.startIsLunar : current.startIsLunar;

    const endYear = dto.endYear !== undefined ? dto.endYear : current.endYear;
    const endMonth = dto.endMonth !== undefined ? dto.endMonth : current.endMonth;
    const endDay = dto.endDay !== undefined ? dto.endDay : current.endDay;
    const endIsLunar = dto.endIsLunar !== undefined ? dto.endIsLunar : current.endIsLunar;

    const startPartial = {
      day: startDay,
      year: startYear,
      month: startMonth,
      isLunar: startIsLunar,
    };
    const endPartial = { day: endDay, year: endYear, month: endMonth, isLunar: endIsLunar };
    assertValidPartialDate(startPartial, 'Marriage start date');
    assertValidPartialDate(endPartial, 'Marriage end date');
    assertChronologicalPartialDates(
      startPartial,
      endPartial,
      'Marriage start date',
      'Marriage end date',
    );

    try {
      const updated = await tx.marriageRelationship.update({
        where: { id: marriageId },
        data: {
          endDay,
          endYear,
          endMonth,
          startDay,
          startYear,
          endIsLunar,
          startMonth,
          startIsLunar,
          status: effectiveStatus,
          version: { increment: 1 },
          spouseName: effectiveSpouseName,
          spouseGender: effectiveSpouseGender,
          spousePersonId: effectiveSpousePersonId,
          endDatePrecision: dto.endDatePrecision ?? inferDatePrecision(endYear, endMonth, endDay),
          startDatePrecision:
            dto.startDatePrecision ?? inferDatePrecision(startYear, startMonth, startDay),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId: ctx.actorId,
          entityId: marriageId,
          entityType: 'MARRIAGE',
          action: 'MARRIAGE_UPDATED',
          scope: AuditScope.GENEALOGY,
          genealogyId: ctx.genealogyId,
          metadata: this.buildProposalMeta(ctx),
        },
        tx,
      );

      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An active marriage between these persons already exists');
      }
      throw error;
    }
  }

  async removeMarriage(genealogyId: string, marriageId: string, actorId: string) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);
    return this.prisma.$transaction((tx) =>
      this.removeMarriageInTransaction(tx, { actorId, genealogyId }, marriageId),
    );
  }

  async removeMarriageInTransaction(
    tx: Prisma.TransactionClient,
    ctx: PersonMutationContext,
    marriageId: string,
  ) {
    if (!marriageId) {
      throw new BadRequestException('marriageId is required');
    }

    // Serialize marriage removals per genealogy to avoid concurrent mutation conflicts
    if ('$queryRaw' in tx && typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT "id" FROM "genealogies" WHERE "id" = ${ctx.genealogyId} FOR UPDATE`;
    }

    const current = await tx.marriageRelationship.findFirst({
      where: { id: marriageId, deletedAt: null, genealogyId: ctx.genealogyId },
    });
    if (!current) throw new NotFoundException('Marriage relationship not found');

    await tx.marriageRelationship.update({
      where: { id: marriageId },
      data: { deletedAt: new Date(), version: { increment: 1 } },
    });

    await this.auditService.log(
      {
        actorId: ctx.actorId,
        entityId: marriageId,
        entityType: 'MARRIAGE',
        action: 'MARRIAGE_REMOVED',
        scope: AuditScope.GENEALOGY,
        genealogyId: ctx.genealogyId,
        metadata: this.buildProposalMeta(ctx),
      },
      tx,
    );

    return { removed: true };
  }

  // ============================================================
  // GRAPH QUERY FOR REACT FLOW — O(N + E + M) PRE-INDEXED
  // ============================================================

  async getGraph(
    genealogyId: string,
    userId: string,
    options?: { depth?: number; limit?: number; focusPersonId?: string },
  ) {
    await this.genealogyAuth.requireMember(genealogyId, userId);

    const safeLimit = Number.isFinite(options?.limit) ? Number(options?.limit) : 500;
    const safeDepth = Number.isFinite(options?.depth) ? Number(options?.depth) : 5;
    const maxNodes = Math.min(Math.max(Math.trunc(safeLimit), 1), 1000);
    const maxDepth = Math.min(Math.max(Math.trunc(safeDepth), 1), 12);

    const [totalPersons, allLinks, allMarriages] = await Promise.all([
      this.prisma.genealogyPerson.count({ where: { genealogyId, deletedAt: null } }),
      this.prisma.parentChildRelationship.findMany({
        select: { id: true, type: true, childId: true, parentId: true },
        where: {
          genealogyId,
          deletedAt: null,
          child: { deletedAt: null },
          parent: { deletedAt: null },
        },
      }),
      this.prisma.marriageRelationship.findMany({
        where: {
          genealogyId,
          deletedAt: null,
          person: { deletedAt: null },
          OR: [{ spousePersonId: null }, { spousePerson: { deletedAt: null } }],
        },
        select: {
          id: true,
          status: true,
          endYear: true,
          personId: true,
          startYear: true,
          spouseName: true,
          spouseGender: true,
          spousePersonId: true,
        },
      }),
    ]);

    // Pre-index adjacency maps & degree counters in O(E + M)
    const neighborsByPerson = new Map<string, string[]>();
    const childCountByPerson = new Map<string, number>();
    const parentCountByPerson = new Map<string, number>();
    const spouseCountByPerson = new Map<string, number>();

    const addNeighbor = (a: string, b: string) => {
      const list = neighborsByPerson.get(a);
      if (list) list.push(b);
      else neighborsByPerson.set(a, [b]);
    };

    for (const link of allLinks) {
      addNeighbor(link.parentId, link.childId);
      addNeighbor(link.childId, link.parentId);
      childCountByPerson.set(link.parentId, (childCountByPerson.get(link.parentId) ?? 0) + 1);
      parentCountByPerson.set(link.childId, (parentCountByPerson.get(link.childId) ?? 0) + 1);
    }

    for (const m of allMarriages) {
      spouseCountByPerson.set(m.personId, (spouseCountByPerson.get(m.personId) ?? 0) + 1);
      if (m.spousePersonId) {
        spouseCountByPerson.set(
          m.spousePersonId,
          (spouseCountByPerson.get(m.spousePersonId) ?? 0) + 1,
        );
        addNeighbor(m.personId, m.spousePersonId);
        addNeighbor(m.spousePersonId, m.personId);
      }
    }

    const selectedIds = new Set<string>();
    if (options?.focusPersonId) {
      const focusPerson = await this.prisma.genealogyPerson.findFirst({
        select: { id: true },
        where: { genealogyId, deletedAt: null, id: options.focusPersonId },
      });
      if (!focusPerson) {
        throw new NotFoundException('Focus person not found in this genealogy');
      }

      selectedIds.add(options.focusPersonId);
      let frontier = [options.focusPersonId];
      for (let d = 0; d < maxDepth && selectedIds.size < maxNodes && frontier.length > 0; d++) {
        const next: string[] = [];
        for (const id of frontier) {
          for (const neighborId of neighborsByPerson.get(id) ?? []) {
            if (!selectedIds.has(neighborId)) {
              selectedIds.add(neighborId);
              next.push(neighborId);
              if (selectedIds.size >= maxNodes) break;
            }
          }
          if (selectedIds.size >= maxNodes) break;
        }
        frontier = next;
      }
    }

    const persons = await this.prisma.genealogyPerson.findMany({
      take: maxNodes,
      orderBy: [{ birthYear: 'asc' }, { fullName: 'asc' }],
      where: {
        genealogyId,
        deletedAt: null,
        ...(options?.focusPersonId ? { id: { in: [...selectedIds] } } : {}),
      },
    });

    const nodeIdSet = new Set(persons.map((p) => p.id));

    const externalSpousesByPerson = new Map<
      string,
      { id: string; status: string; spouseGender: string; spouseName: null | string }[]
    >();
    const marriageEdges: {
      id: string;
      source: string;
      status: string;
      target: string;
      kind: 'MARRIAGE';
      endYear: null | number;
      startYear: null | number;
    }[] = [];

    for (const m of allMarriages) {
      if (m.spousePersonId && nodeIdSet.has(m.personId) && nodeIdSet.has(m.spousePersonId)) {
        marriageEdges.push({
          kind: 'MARRIAGE',
          status: m.status,
          endYear: m.endYear,
          source: m.personId,
          id: `marriage-${m.id}`,
          startYear: m.startYear,
          target: m.spousePersonId,
        });
      } else if (!m.spousePersonId && nodeIdSet.has(m.personId)) {
        const list = externalSpousesByPerson.get(m.personId) ?? [];
        list.push({
          id: m.id,
          status: m.status,
          spouseName: m.spouseName,
          spouseGender: m.spouseGender,
        });
        externalSpousesByPerson.set(m.personId, list);
      }
    }

    const parentChildEdges = allLinks
      .filter((l) => nodeIdSet.has(l.parentId) && nodeIdSet.has(l.childId))
      .map((l) => ({
        type: l.type,
        id: `pc-${l.id}`,
        target: l.childId,
        source: l.parentId,
        relationshipId: l.id,
        kind: 'PARENT_CHILD' as const,
      }));

    const nodes = persons.map((p) => {
      const serialized = this.serializePerson(p);
      const parentCount = parentCountByPerson.get(p.id) ?? 0;
      return {
        ...serialized,
        parentCount,
        isRoot: parentCount === 0,
        childCount: childCountByPerson.get(p.id) ?? 0,
        spouseCount: spouseCountByPerson.get(p.id) ?? 0,
        externalSpouses: externalSpousesByPerson.get(p.id) ?? [],
      };
    });

    return {
      nodes,
      totalPersons,
      hasMore: totalPersons > nodes.length,
      edges: [...parentChildEdges, ...marriageEdges],
      roots: nodes.filter((n) => n.isRoot).map((n) => n.id),
    };
  }

  async getLineageHighlight(genealogyId: string, personId: string, userId: string) {
    await this.genealogyAuth.requireMember(genealogyId, userId);

    const [person, allLinks] = await Promise.all([
      this.prisma.genealogyPerson.findFirst({
        select: { id: true },
        where: { genealogyId, id: personId, deletedAt: null },
      }),
      this.prisma.parentChildRelationship.findMany({
        select: { childId: true, parentId: true },
        where: {
          genealogyId,
          deletedAt: null,
          child: { deletedAt: null },
          parent: { deletedAt: null },
        },
      }),
    ]);

    if (!person) {
      throw new NotFoundException('Person not found');
    }

    const parentsByChild = new Map<string, string[]>();
    const childrenByParent = new Map<string, string[]>();
    for (const link of allLinks) {
      const parents = parentsByChild.get(link.childId);
      if (parents) parents.push(link.parentId);
      else parentsByChild.set(link.childId, [link.parentId]);

      const children = childrenByParent.get(link.parentId);
      if (children) children.push(link.childId);
      else childrenByParent.set(link.parentId, [link.childId]);
    }

    const ancestorIds = new Set<string>();
    const descendantIds = new Set<string>();

    // Walk up for ancestors in O(V + E)
    let frontier = [personId];
    while (frontier.length > 0) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const parentId of parentsByChild.get(id) ?? []) {
          if (!ancestorIds.has(parentId)) {
            ancestorIds.add(parentId);
            next.push(parentId);
          }
        }
      }
      frontier = next;
    }

    // Walk down for descendants in O(V + E)
    frontier = [personId];
    while (frontier.length > 0) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const childId of childrenByParent.get(id) ?? []) {
          if (!descendantIds.has(childId)) {
            descendantIds.add(childId);
            next.push(childId);
          }
        }
      }
      frontier = next;
    }

    return {
      personId,
      ancestorIds: [...ancestorIds],
      descendantIds: [...descendantIds],
    };
  }

  async uploadPersonAvatar(
    genealogyId: string,
    personId: string,
    actorUserId: string,
    file: Express.Multer.File,
  ) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorUserId);

    const existing = await this.prisma.genealogyPerson.findFirst({
      select: { id: true, avatar: true },
      where: { genealogyId, id: personId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Person not found');
    }

    return replaceEntityAvatar(
      {
        config: this.config,
        logger: this.logger,
        storage: this.storage,
        imageProcessing: this.imageProcessing,
      },
      {
        file,
        errorLabel: 'person avatar',
        previousAvatar: existing.avatar,
        storageKey: `genealogies/persons/${personId}-${randomUUID()}.webp`,
        persist: (avatarKey) =>
          this.prisma.$transaction(async (tx) => {
            const updated = await tx.genealogyPerson.updateMany({
              where: { genealogyId, id: personId, deletedAt: null },
              data: { avatar: avatarKey, updatedById: actorUserId, version: { increment: 1 } },
            });
            if (updated.count === 0) {
              throw new NotFoundException('Person not found');
            }

            await this.auditService.log(
              {
                genealogyId,
                entityId: personId,
                actorId: actorUserId,
                entityType: 'PERSON',
                action: 'PERSON_UPDATED',
                scope: AuditScope.GENEALOGY,
                metadata: { avatarUpdated: true },
              },
              tx,
            );
          }),
      },
    );
  }

  async uploadProposalAvatar(genealogyId: string, actorUserId: string, file: Express.Multer.File) {
    await this.genealogyAuth.requireMember(genealogyId, actorUserId);

    const avatarKey = await uploadPublicWebpAvatar(
      {
        config: this.config,
        logger: this.logger,
        storage: this.storage,
        imageProcessing: this.imageProcessing,
      },
      file,
      `genealogies/proposals/${actorUserId}-${randomUUID()}.webp`,
      'proposal person avatar',
    );

    return {
      avatar: resolveAvatarFromConfig(avatarKey, this.config),
    };
  }
}
