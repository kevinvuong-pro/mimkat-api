import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';

import {
  CreateBranchDto,
  CreateGenealogyDto,
  UpdateGenealogyDto,
  AddGenealogyPersonDto,
  GrantGenealogyAccessDto,
  UpsertGenealogyMemberDto,
} from '@/genealogies/dto/genealogy.dto';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { Prisma, GenealogyMemberRole, GenealogyVisibility } from '@/generated/prisma/client';

@Injectable()
export class GenealogiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

  async create(userId: string, dto: CreateGenealogyDto) {
    const existing = await this.prisma.genealogy.findUnique({ where: { slug: dto.slug } });
    if (existing) throw new ConflictException(`Genealogy slug "${dto.slug}" already exists`);

    return this.prisma.$transaction(async (tx) => {
      const genealogy = await tx.genealogy.create({
        data: {
          name: dto.name,
          slug: dto.slug,
          createdById: userId,
          surname: dto.surname ?? null,
          description: dto.description ?? null,
          originPlace: dto.originPlace ?? null,
          defaultRuleSetId: dto.defaultRuleSetId ?? null,
          visibility: dto.visibility ?? GenealogyVisibility.PRIVATE,
        },
      });

      await tx.genealogyMember.create({
        data: {
          userId,
          invitedById: userId,
          genealogyId: genealogy.id,
          role: GenealogyMemberRole.GENEALOGY_ADMIN,
        },
      });

      await this.auditService.record(
        {
          actorId: userId,
          action: 'CREATE',
          entityId: genealogy.id,
          entityType: 'Genealogy',
          genealogyId: genealogy.id,
          afterData: genealogy as unknown as Prisma.InputJsonValue,
        },
        tx,
      );

      return genealogy;
    });
  }

  async findAll(userId: string, pagination: PaginationParams, search?: string) {
    const readableIds = await this.scopedAuthz.getReadableGenealogyIds(userId);
    if (!readableIds.length) {
      return createPaginatedData([], 0, pagination.page, pagination.limit);
    }

    const where: Prisma.GenealogyWhereInput = {
      deletedAt: null,
      id: { in: readableIds },
      ...(search?.trim()
        ? {
            OR: [
              { name: { mode: 'insensitive', contains: search.trim() } },
              { surname: { mode: 'insensitive', contains: search.trim() } },
              { originPlace: { mode: 'insensitive', contains: search.trim() } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.genealogy.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          defaultRuleSet: { select: { id: true, code: true, name: true, scope: true } },
          _count: {
            select: {
              members: true,
              persons: { where: { deletedAt: null } },
              branches: { where: { deletedAt: null } },
            },
          },
        },
      }),
      this.prisma.genealogy.count({ where }),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async findOne(userId: string, genealogyId: string) {
    const accessLevel = await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const genealogy = await this.prisma.genealogy.findFirst({
      where: { deletedAt: null, id: genealogyId },
      include: {
        branches: { where: { deletedAt: null }, orderBy: { orderIndex: 'asc' } },
        defaultRuleSet: { select: { id: true, code: true, name: true, scope: true } },
        _count: {
          select: {
            members: true,
            persons: { where: { deletedAt: null } },
            marriages: { where: { deletedAt: null } },
            parentChildren: { where: { deletedAt: null } },
          },
        },
      },
    });
    if (!genealogy) throw new NotFoundException('Genealogy not found');
    return { ...genealogy, accessLevel };
  }

  async update(userId: string, genealogyId: string, dto: UpdateGenealogyDto) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'ADMIN');
    const existing = await this.prisma.genealogy.findFirst({
      where: { deletedAt: null, id: genealogyId },
    });
    if (!existing) throw new NotFoundException('Genealogy not found');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.genealogy.update({ data: dto, where: { id: genealogyId } });
      await this.auditService.record(
        {
          genealogyId,
          actorId: userId,
          action: 'UPDATE',
          entityId: genealogyId,
          entityType: 'Genealogy',
          afterData: updated as unknown as Prisma.InputJsonValue,
          beforeData: existing as unknown as Prisma.InputJsonValue,
        },
        tx,
      );
      return updated;
    });
  }

  async createBranch(userId: string, genealogyId: string, dto: CreateBranchDto) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'EDITOR');
    return this.prisma.$transaction(async (tx) => {
      const branch = await tx.branch.create({
        data: {
          genealogyId,
          name: dto.name,
          code: dto.code ?? null,
          orderIndex: dto.orderIndex ?? 0,
          description: dto.description ?? null,
          headPersonId: dto.headPersonId ?? null,
          historyNotes: dto.historyNotes ?? null,
          parentBranchId: dto.parentBranchId ?? null,
        },
      });
      await this.auditService.record(
        {
          genealogyId,
          actorId: userId,
          action: 'CREATE',
          entityId: branch.id,
          entityType: 'Branch',
          afterData: branch as unknown as Prisma.InputJsonValue,
        },
        tx,
      );
      return branch;
    });
  }

  async listBranches(userId: string, genealogyId: string) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    return this.prisma.branch.findMany({
      where: { genealogyId, deletedAt: null },
      orderBy: [{ orderIndex: 'asc' }, { name: 'asc' }],
      include: {
        _count: { select: { persons: { where: { deletedAt: null } } } },
        headPerson: { select: { id: true, fullName: true, commonName: true } },
      },
    });
  }

  async upsertPerson(userId: string, genealogyId: string, dto: AddGenealogyPersonDto) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'EDITOR');
    return this.prisma.$transaction(async (tx) => {
      const record = await tx.genealogyPerson.upsert({
        where: { genealogyId_personId: { genealogyId, personId: dto.personId } },
        create: {
          genealogyId,
          personId: dto.personId,
          notes: dto.notes ?? null,
          branchId: dto.branchId ?? null,
          localName: dto.localName ?? null,
          branchRole: dto.branchRole ?? null,
          isPatrilineal: dto.isPatrilineal ?? true,
          privacyLevel: dto.privacyLevel ?? undefined,
          generationIndex: dto.generationIndex ?? null,
          isPrimaryAncestor: dto.isPrimaryAncestor ?? false,
          birthOrderInFamily: dto.birthOrderInFamily ?? null,
          verificationStatus: dto.verificationStatus ?? undefined,
        },
        update: {
          deletedAt: null,
          notes: dto.notes ?? undefined,
          branchId: dto.branchId ?? undefined,
          localName: dto.localName ?? undefined,
          branchRole: dto.branchRole ?? undefined,
          privacyLevel: dto.privacyLevel ?? undefined,
          isPatrilineal: dto.isPatrilineal ?? undefined,
          generationIndex: dto.generationIndex ?? undefined,
          isPrimaryAncestor: dto.isPrimaryAncestor ?? undefined,
          birthOrderInFamily: dto.birthOrderInFamily ?? undefined,
          verificationStatus: dto.verificationStatus ?? undefined,
        },
      });
      await this.auditService.record(
        {
          genealogyId,
          actorId: userId,
          action: 'UPSERT',
          entityId: record.id,
          entityType: 'GenealogyPerson',
          afterData: record as unknown as Prisma.InputJsonValue,
        },
        tx,
      );
      return record;
    });
  }

  async listPersons(
    userId: string,
    genealogyId: string,
    pagination: PaginationParams,
    filters?: { search?: string; branchId?: string; generationIndex?: number },
  ) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const where: Prisma.GenealogyPersonWhereInput = {
      genealogyId,
      deletedAt: null,
      ...(filters?.branchId ? { branchId: filters.branchId } : {}),
      ...(filters?.generationIndex !== undefined
        ? { generationIndex: filters.generationIndex }
        : {}),
      ...(filters?.search?.trim()
        ? {
            OR: [
              { localName: { mode: 'insensitive', contains: filters.search.trim() } },
              { person: { fullName: { mode: 'insensitive', contains: filters.search.trim() } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.genealogyPerson.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ generationIndex: 'asc' }, { birthOrderInFamily: 'asc' }],
        include: {
          person: true,
          branch: { select: { id: true, code: true, name: true } },
        },
      }),
      this.prisma.genealogyPerson.count({ where }),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async upsertMember(actorId: string, genealogyId: string, dto: UpsertGenealogyMemberDto) {
    await this.scopedAuthz.assertGenealogyAccess(actorId, genealogyId, 'ADMIN');
    const member = await this.prisma.genealogyMember.upsert({
      update: { role: dto.role },
      where: { genealogyId_userId: { genealogyId, userId: dto.userId } },
      create: {
        genealogyId,
        role: dto.role,
        userId: dto.userId,
        invitedById: actorId,
      },
    });
    await this.auditService.record({
      actorId,
      genealogyId,
      action: 'UPSERT',
      entityId: member.id,
      entityType: 'GenealogyMember',
      afterData: member as unknown as Prisma.InputJsonValue,
    });
    return member;
  }

  async listMembers(userId: string, genealogyId: string) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    return this.prisma.genealogyMember.findMany({
      where: { genealogyId },
      orderBy: { joinedAt: 'asc' },
      include: {
        user: { select: { id: true, email: true, avatar: true, fullName: true, username: true } },
      },
    });
  }

  async grantAccess(actorId: string, genealogyId: string, dto: GrantGenealogyAccessDto) {
    await this.scopedAuthz.assertGenealogyAccess(actorId, genealogyId, 'ADMIN');
    const grant = await this.prisma.genealogyAccess.upsert({
      where: { genealogyId_userId: { genealogyId, userId: dto.userId } },
      update: {
        grantedById: actorId,
        accessLevel: dto.accessLevel,
        relationNote: dto.relationNote ?? null,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      },
      create: {
        genealogyId,
        userId: dto.userId,
        grantedById: actorId,
        accessLevel: dto.accessLevel,
        relationNote: dto.relationNote ?? null,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      },
    });
    await this.auditService.record({
      actorId,
      genealogyId,
      action: 'GRANT',
      entityId: grant.id,
      entityType: 'GenealogyAccess',
      afterData: grant as unknown as Prisma.InputJsonValue,
    });
    return grant;
  }
}
