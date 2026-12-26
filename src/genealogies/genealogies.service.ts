import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';

import {
  Prisma,
  MembershipRole,
  MembershipStatus,
  GenealogyVisibility,
} from '@/generated/prisma/client';
import {
  CreateBranchDto,
  UpdateBranchDto,
  CreateGenealogyDto,
  UpdateGenealogyDto,
  AddGenealogyPersonDto,
} from '@/genealogies/dto/genealogy.dto';
import { RbacService } from '@/rbac/rbac.service';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { isVisibilityAllowed, sanitizeLivingPerson } from '@/common/utils/genealogy-privacy.util';

@Injectable()
export class GenealogiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly rbacService: RbacService,
    private readonly membershipsService: MembershipsService,
  ) {}

  async create(userId: string, dto: CreateGenealogyDto) {
    const isSysAdmin = await this.rbacService.isSystemAdmin(userId);
    if (isSysAdmin) {
      throw new ForbiddenException(
        'Quản trị viên hệ thống không được tạo hoặc quản lý dữ liệu chi tiết gia phả',
      );
    }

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

      // Creator automatically becomes approved GENEALOGY_ADMIN of the new genealogy
      await tx.genealogyMembership.create({
        data: {
          userId,
          reviewedById: userId,
          reviewedAt: new Date(),
          genealogyId: genealogy.id,
          status: MembershipStatus.APPROVED,
          role: MembershipRole.GENEALOGY_ADMIN,
        },
      });
      await this.membershipsService.syncUserRolesFromMemberships(tx, userId, userId);

      await this.auditService.record(
        {
          actorId: userId,
          action: 'CREATE',
          afterData: genealogy,
          entityId: genealogy.id,
          entityType: 'Genealogy',
          genealogyId: genealogy.id,
        },
        tx,
      );

      return genealogy;
    });
  }

  async findAll(userId: string, pagination: PaginationParams, search?: string) {
    const accessibleIds = await this.membershipsService.getAccessibleGenealogyIds(userId);
    if (accessibleIds.length === 0) {
      return createPaginatedData([], 0, pagination.page, pagination.limit);
    }

    const where: Prisma.GenealogyWhereInput = {
      deletedAt: null,
      id: { in: accessibleIds },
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
          memberships: {
            where: { userId },
            select: { id: true, role: true, status: true, branchId: true },
          },
          _count: {
            select: {
              persons: { where: { deletedAt: null } },
              branches: { where: { deletedAt: null } },
              memberships: { where: { status: MembershipStatus.PENDING } },
            },
          },
        },
      }),
      this.prisma.genealogy.count({ where }),
    ]);

    return createPaginatedData(
      items.map(({ memberships, ...g }) => ({
        ...g,
        myMembership: memberships[0] ?? null,
      })),
      total,
      pagination.page,
      pagination.limit,
    );
  }

  async findOne(userId: string, genealogyId: string) {
    const myMembership = await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);

    const genealogy = await this.prisma.genealogy.findFirst({
      where: { deletedAt: null, id: genealogyId },
      include: {
        defaultRuleSet: { select: { id: true, code: true, name: true, scope: true } },
        _count: {
          select: {
            persons: { where: { deletedAt: null } },
            marriages: { where: { deletedAt: null } },
            parentChildren: { where: { deletedAt: null } },
            memberships: { where: { status: MembershipStatus.PENDING } },
          },
        },
        branches: {
          where: { deletedAt: null },
          orderBy: { orderIndex: 'asc' },
          include: {
            _count: { select: { persons: { where: { deletedAt: null } } } },
            headPerson: { select: { id: true, fullName: true, commonName: true } },
          },
        },
      },
    });
    if (!genealogy) throw new NotFoundException('Genealogy not found');
    return { ...genealogy, myMembership };
  }

  async update(userId: string, genealogyId: string, dto: UpdateGenealogyDto) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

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
          afterData: updated,
          beforeData: existing,
          entityId: genealogyId,
          entityType: 'Genealogy',
        },
        tx,
      );
      return updated;
    });
  }

  async createBranch(userId: string, genealogyId: string, dto: CreateBranchDto) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const genealogy = await this.prisma.genealogy.findFirst({
      select: { id: true },
      where: { deletedAt: null, id: genealogyId },
    });
    if (!genealogy) throw new NotFoundException('Genealogy not found');

    if (dto.parentBranchId) {
      const parentBranch = await this.prisma.branch.findFirst({
        select: { id: true, genealogyId: true },
        where: { deletedAt: null, id: dto.parentBranchId },
      });
      if (!parentBranch || parentBranch.genealogyId !== genealogyId) {
        throw new BadRequestException('Parent branch does not belong to this genealogy');
      }
    }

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
          afterData: branch,
          entityId: branch.id,
          entityType: 'Branch',
        },
        tx,
      );
      return branch;
    });
  }

  async updateBranch(userId: string, genealogyId: string, branchId: string, dto: UpdateBranchDto) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.branch.findFirst({
      where: { genealogyId, id: branchId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Branch not found');

    if (dto.parentBranchId) {
      if (dto.parentBranchId === branchId) {
        throw new BadRequestException('A branch cannot be its own parent');
      }
      const allBranches = await this.prisma.branch.findMany({
        where: { genealogyId, deletedAt: null },
        select: { id: true, parentBranchId: true },
      });
      const parentMap = new Map(allBranches.map((b) => [b.id, b.parentBranchId]));
      if (!parentMap.has(dto.parentBranchId)) {
        throw new BadRequestException('Parent branch does not belong to this genealogy');
      }
      let cursor: null | string | undefined = dto.parentBranchId;
      const seen = new Set<string>();
      while (cursor && !seen.has(cursor)) {
        if (cursor === branchId) {
          throw new BadRequestException('Parent branch cannot be a descendant of this branch');
        }
        seen.add(cursor);
        cursor = parentMap.get(cursor);
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.branch.update({
        data: dto,
        where: { id: branchId },
      });
      await this.auditService.record(
        {
          genealogyId,
          actorId: userId,
          action: 'UPDATE',
          afterData: updated,
          entityId: branchId,
          beforeData: existing,
          entityType: 'Branch',
        },
        tx,
      );
      return updated;
    });
  }

  async deleteBranch(userId: string, genealogyId: string, branchId: string) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.branch.findFirst({
      where: { genealogyId, id: branchId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Branch not found');

    return this.prisma.$transaction(async (tx) => {
      const deleted = await tx.branch.update({
        where: { id: branchId },
        data: { deletedAt: new Date() },
      });
      await this.auditService.record(
        {
          genealogyId,
          actorId: userId,
          action: 'DELETE',
          afterData: deleted,
          entityId: branchId,
          beforeData: existing,
          entityType: 'Branch',
        },
        tx,
      );
      return { id: branchId, deleted: true };
    });
  }

  async listBranches(userId: string, genealogyId: string) {
    await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);

    const genealogy = await this.prisma.genealogy.findFirst({
      select: { id: true },
      where: { deletedAt: null, id: genealogyId },
    });
    if (!genealogy) throw new NotFoundException('Genealogy not found');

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
    await this.membershipsService.assertCanManageBranch(userId, genealogyId, dto.branchId ?? null);

    const [genealogy, personExists] = await Promise.all([
      this.prisma.genealogy.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: genealogyId },
      }),
      this.prisma.person.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: dto.personId },
      }),
    ]);
    if (!genealogy) throw new NotFoundException('Genealogy not found');
    if (!personExists) throw new NotFoundException('Person not found');

    if (dto.branchId) {
      const validBranch = await this.prisma.branch.findFirst({
        select: { id: true },
        where: { genealogyId, deletedAt: null, id: dto.branchId },
      });
      if (!validBranch) {
        throw new BadRequestException('Branch does not belong to this genealogy');
      }
    }

    const existing = await this.prisma.genealogyPerson.findUnique({
      where: { genealogyId_personId: { genealogyId, personId: dto.personId } },
    });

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
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
          ...(dto.localName !== undefined ? { localName: dto.localName } : {}),
          ...(dto.branchRole !== undefined ? { branchRole: dto.branchRole } : {}),
          ...(dto.privacyLevel !== undefined ? { privacyLevel: dto.privacyLevel } : {}),
          ...(dto.isPatrilineal !== undefined ? { isPatrilineal: dto.isPatrilineal } : {}),
          ...(dto.generationIndex !== undefined ? { generationIndex: dto.generationIndex } : {}),
          ...(dto.isPrimaryAncestor !== undefined
            ? { isPrimaryAncestor: dto.isPrimaryAncestor }
            : {}),
          ...(dto.birthOrderInFamily !== undefined
            ? { birthOrderInFamily: dto.birthOrderInFamily }
            : {}),
          ...(dto.verificationStatus !== undefined
            ? { verificationStatus: dto.verificationStatus }
            : {}),
        },
      });
      await this.auditService.record(
        {
          genealogyId,
          actorId: userId,
          action: 'UPSERT',
          afterData: record,
          entityId: record.id,
          entityType: 'GenealogyPerson',
          beforeData: existing ? existing : null,
        },
        tx,
      );
      return record;
    });
  }

  async removePerson(userId: string, genealogyId: string, personId: string) {
    const existing = await this.prisma.genealogyPerson.findFirst({
      where: { personId, genealogyId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Person is not in this genealogy');

    await this.membershipsService.assertCanManageBranch(userId, genealogyId, existing.branchId);

    return this.prisma.$transaction(async (tx) => {
      const removed = await tx.genealogyPerson.update({
        where: { id: existing.id },
        data: { deletedAt: new Date() },
      });
      await this.auditService.record(
        {
          genealogyId,
          actorId: userId,
          action: 'DELETE',
          afterData: removed,
          beforeData: existing,
          entityId: existing.id,
          entityType: 'GenealogyPerson',
        },
        tx,
      );
      return { personId, removed: true };
    });
  }

  async listPersons(
    userId: string,
    genealogyId: string,
    pagination: PaginationParams,
    filters?: { search?: string; branchId?: string; generationIndex?: number },
  ) {
    const membership = await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const canManage =
      membership.role === MembershipRole.GENEALOGY_ADMIN ||
      membership.role === MembershipRole.BRANCH_ADMIN;
    const canViewSensitive = canManage;

    const genealogy = await this.prisma.genealogy.findFirst({
      select: { id: true },
      where: { deletedAt: null, id: genealogyId },
    });
    if (!genealogy) throw new NotFoundException('Genealogy not found');

    const allowedPrivacy: Prisma.GenealogyPersonWhereInput = canManage
      ? {}
      : { privacyLevel: { notIn: ['PRIVATE', 'ADMIN_ONLY'] } };

    const where: Prisma.GenealogyPersonWhereInput = {
      genealogyId,
      deletedAt: null,
      ...allowedPrivacy,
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

    const [rawItems, total] = await Promise.all([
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

    const items = rawItems
      .filter((gp) => isVisibilityAllowed(gp.privacyLevel, canManage))
      .map((gp) => ({
        ...gp,
        person: sanitizeLivingPerson(gp.person, canViewSensitive, false),
      }));

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }
}
