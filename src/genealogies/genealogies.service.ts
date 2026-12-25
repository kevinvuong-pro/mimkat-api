import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';

import {
  Prisma,
  GenealogyMemberRole,
  GenealogyVisibility,
  CrossGenealogyAccessLevel,
} from '@/generated/prisma/client';
import {
  CreateBranchDto,
  UpdateBranchDto,
  CreateGenealogyDto,
  UpdateGenealogyDto,
  GrantBranchAccessDto,
  AddGenealogyPersonDto,
  GrantGenealogyAccessDto,
  UpsertGenealogyMemberDto,
} from '@/genealogies/dto/genealogy.dto';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

@Injectable()
export class GenealogiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

  private async resolveTargetUserId(dto: { email?: string; userId?: string }): Promise<string> {
    if (dto.userId) return dto.userId;
    if (dto.email?.trim()) {
      const user = await this.prisma.user.findUnique({
        select: { id: true },
        where: { email: dto.email.trim().toLowerCase() },
      });
      if (!user) throw new NotFoundException(`User with email "${dto.email}" not found`);
      return user.id;
    }
    throw new BadRequestException('Either userId or email must be provided');
  }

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
    const [genealogy, editableBranchSet, myMember, isSystemAdmin] = await Promise.all([
      this.prisma.genealogy.findFirst({
        where: { deletedAt: null, id: genealogyId },
        include: {
          defaultRuleSet: { select: { id: true, code: true, name: true, scope: true } },
          _count: {
            select: {
              members: true,
              persons: { where: { deletedAt: null } },
              marriages: { where: { deletedAt: null } },
              parentChildren: { where: { deletedAt: null } },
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
      }),
      this.scopedAuthz.getEditableBranchIds(userId, genealogyId, 'EDITOR'),
      this.prisma.genealogyMember.findUnique({
        select: { role: true },
        where: { genealogyId_userId: { userId, genealogyId } },
      }),
      this.scopedAuthz.isSystemAdmin(userId),
    ]);
    if (!genealogy) throw new NotFoundException('Genealogy not found');
    return {
      ...genealogy,
      accessLevel,
      isSystemAdmin,
      memberRole: myMember?.role ?? null,
      editableBranchIds: [...editableBranchSet],
    };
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
    if (dto.parentBranchId) {
      const parentBranch = await this.prisma.branch.findFirst({
        select: { id: true, genealogyId: true },
        where: { deletedAt: null, id: dto.parentBranchId },
      });
      if (!parentBranch || parentBranch.genealogyId !== genealogyId) {
        throw new BadRequestException('Parent branch does not belong to this genealogy');
      }
      await this.scopedAuthz.assertBranchOrGenealogyEditAccess(
        userId,
        genealogyId,
        dto.parentBranchId,
        'EDITOR',
      );
    } else {
      await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'ADMIN');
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
    const existing = await this.prisma.branch.findFirst({
      where: { genealogyId, id: branchId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Branch not found');
    await this.scopedAuthz.assertBranchOrGenealogyEditAccess(
      userId,
      genealogyId,
      branchId,
      'EDITOR',
    );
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
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'ADMIN');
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
    const accessLevel = await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const includeAccessGrants = accessLevel === 'ADMIN';
    return this.prisma.branch.findMany({
      where: { genealogyId, deletedAt: null },
      orderBy: [{ orderIndex: 'asc' }, { name: 'asc' }],
      include: {
        _count: { select: { persons: { where: { deletedAt: null } } } },
        headPerson: { select: { id: true, fullName: true, commonName: true } },
        accessGrants: includeAccessGrants
          ? {
              include: {
                user: {
                  select: {
                    id: true,
                    email: true,
                    fullName: true,
                    username: true,
                  },
                },
              },
            }
          : false,
      },
    });
  }

  async listBranchAccess(userId: string, genealogyId: string, branchId: string) {
    await this.scopedAuthz.assertBranchOrGenealogyEditAccess(
      userId,
      genealogyId,
      branchId,
      'EDITOR',
    );
    const branch = await this.prisma.branch.findFirst({
      where: { genealogyId, id: branchId, deletedAt: null },
    });
    if (!branch) throw new NotFoundException('Branch not found');
    return this.prisma.branchAccess.findMany({
      where: { branchId },
      orderBy: { createdAt: 'asc' },
      include: {
        user: { select: { id: true, email: true, avatar: true, fullName: true, username: true } },
      },
    });
  }

  async grantBranchAccess(
    actorId: string,
    genealogyId: string,
    branchId: string,
    dto: GrantBranchAccessDto,
  ) {
    await this.scopedAuthz.assertGenealogyAccess(actorId, genealogyId, 'ADMIN');
    const branch = await this.prisma.branch.findFirst({
      where: { genealogyId, id: branchId, deletedAt: null },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    const targetUserId = await this.resolveTargetUserId(dto);
    return this.prisma.$transaction(async (tx) => {
      const grant = await tx.branchAccess.upsert({
        update: { grantedById: actorId, accessLevel: dto.accessLevel },
        where: { branchId_userId: { branchId, userId: targetUserId } },
        create: {
          branchId,
          grantedById: actorId,
          userId: targetUserId,
          accessLevel: dto.accessLevel,
        },
      });

      // Ensure user also has at least BRANCH_ADMIN membership when granted EDITOR/ADMIN on a branch
      if (
        dto.accessLevel === CrossGenealogyAccessLevel.EDITOR ||
        dto.accessLevel === CrossGenealogyAccessLevel.ADMIN
      ) {
        const existingMember = await tx.genealogyMember.findUnique({
          where: { genealogyId_userId: { genealogyId, userId: targetUserId } },
        });
        if (!existingMember) {
          await tx.genealogyMember.create({
            data: {
              genealogyId,
              invitedById: actorId,
              userId: targetUserId,
              role: GenealogyMemberRole.BRANCH_ADMIN,
            },
          });
        } else if (
          existingMember.role === GenealogyMemberRole.MEMBER ||
          existingMember.role === GenealogyMemberRole.GUEST
        ) {
          await tx.genealogyMember.update({
            where: { id: existingMember.id },
            data: { role: GenealogyMemberRole.BRANCH_ADMIN },
          });
        }
      }

      await this.auditService.record(
        {
          actorId,
          genealogyId,
          action: 'GRANT',
          afterData: grant,
          entityId: grant.id,
          entityType: 'BranchAccess',
        },
        tx,
      );
      return grant;
    });
  }

  async revokeBranchAccess(
    actorId: string,
    genealogyId: string,
    branchId: string,
    targetUserId: string,
  ) {
    await this.scopedAuthz.assertGenealogyAccess(actorId, genealogyId, 'ADMIN');
    const existing = await this.prisma.branchAccess.findUnique({
      where: { branchId_userId: { branchId, userId: targetUserId } },
    });
    if (!existing) throw new NotFoundException('Branch access grant not found');

    return this.prisma.$transaction(async (tx) => {
      await tx.branchAccess.delete({ where: { id: existing.id } });
      await this.auditService.record(
        {
          actorId,
          genealogyId,
          action: 'REVOKE',
          beforeData: existing,
          entityId: existing.id,
          entityType: 'BranchAccess',
        },
        tx,
      );
      return { revoked: true, id: existing.id };
    });
  }

  async upsertPerson(userId: string, genealogyId: string, dto: AddGenealogyPersonDto) {
    const personExists = await this.prisma.person.findFirst({
      select: { id: true },
      where: { deletedAt: null, id: dto.personId },
    });
    if (!personExists) {
      throw new NotFoundException('Person not found');
    }

    const existing = await this.prisma.genealogyPerson.findUnique({
      where: { genealogyId_personId: { genealogyId, personId: dto.personId } },
    });

    const targetBranchId = dto.branchId ?? existing?.branchId ?? null;
    await this.scopedAuthz.assertBranchOrGenealogyEditAccess(
      userId,
      genealogyId,
      targetBranchId,
      'EDITOR',
    );
    if (existing?.branchId && dto.branchId && existing.branchId !== dto.branchId) {
      await this.scopedAuthz.assertBranchOrGenealogyEditAccess(
        userId,
        genealogyId,
        existing.branchId,
        'EDITOR',
      );
    }

    if (dto.branchId) {
      const validBranch = await this.prisma.branch.findFirst({
        select: { id: true },
        where: { genealogyId, deletedAt: null, id: dto.branchId },
      });
      if (!validBranch) {
        throw new BadRequestException('Branch does not belong to this genealogy');
      }
    }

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
    await this.scopedAuthz.assertBranchOrGenealogyEditAccess(
      userId,
      genealogyId,
      existing.branchId,
      'EDITOR',
    );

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
    const accessLevel = await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const allowedPrivacy: Prisma.GenealogyPersonWhereInput =
      accessLevel === 'ADMIN'
        ? {}
        : accessLevel === 'VIEW'
          ? { privacyLevel: { in: ['PUBLIC', 'GENEALOGY'] } }
          : { privacyLevel: { in: ['PUBLIC', 'GENEALOGY', 'BRANCH'] } };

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

    const items = rawItems.map((gp) => ({
      ...gp,
      person: this.scopedAuthz.sanitizePersonForAccessLevel(gp.person, accessLevel),
    }));

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async upsertMember(actorId: string, genealogyId: string, dto: UpsertGenealogyMemberDto) {
    await this.scopedAuthz.assertGenealogyAccess(actorId, genealogyId, 'ADMIN');
    const targetUserId = await this.resolveTargetUserId(dto);

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.genealogyMember.findUnique({
        where: { genealogyId_userId: { genealogyId, userId: targetUserId } },
      });

      if (
        existing?.role === GenealogyMemberRole.GENEALOGY_ADMIN &&
        dto.role !== GenealogyMemberRole.GENEALOGY_ADMIN
      ) {
        const adminCount = await tx.genealogyMember.count({
          where: { genealogyId, role: GenealogyMemberRole.GENEALOGY_ADMIN },
        });
        if (adminCount <= 1) {
          throw new BadRequestException(
            'Không thể hạ quyền Trưởng ban gia phả cuối cùng của sổ gia phả này',
          );
        }
      }

      const member = await tx.genealogyMember.upsert({
        update: { role: dto.role },
        where: { genealogyId_userId: { genealogyId, userId: targetUserId } },
        create: {
          genealogyId,
          role: dto.role,
          invitedById: actorId,
          userId: targetUserId,
        },
      });
      await this.auditService.record(
        {
          actorId,
          genealogyId,
          action: 'UPSERT',
          afterData: member,
          entityId: member.id,
          entityType: 'GenealogyMember',
          beforeData: existing ? existing : null,
        },
        tx,
      );
      return member;
    });
  }

  async removeMember(actorId: string, genealogyId: string, targetUserId: string) {
    await this.scopedAuthz.assertGenealogyAccess(actorId, genealogyId, 'ADMIN');
    const existing = await this.prisma.genealogyMember.findUnique({
      where: { genealogyId_userId: { genealogyId, userId: targetUserId } },
    });
    if (!existing) throw new NotFoundException('Member not found');

    return this.prisma.$transaction(async (tx) => {
      if (existing.role === GenealogyMemberRole.GENEALOGY_ADMIN) {
        const adminCount = await tx.genealogyMember.count({
          where: { genealogyId, role: GenealogyMemberRole.GENEALOGY_ADMIN },
        });
        if (adminCount <= 1) {
          throw new BadRequestException(
            'Không thể xóa Trưởng ban gia phả cuối cùng của sổ gia phả này',
          );
        }
      }

      await tx.genealogyMember.delete({ where: { id: existing.id } });
      await tx.branchAccess.deleteMany({
        where: { userId: targetUserId, branch: { genealogyId } },
      });
      await this.auditService.record(
        {
          actorId,
          genealogyId,
          action: 'DELETE',
          beforeData: existing,
          entityId: existing.id,
          entityType: 'GenealogyMember',
        },
        tx,
      );
      return { removed: true, userId: targetUserId };
    });
  }

  async listMembers(userId: string, genealogyId: string) {
    const accessLevel = await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const includeEmail = accessLevel === 'ADMIN';
    return this.prisma.genealogyMember.findMany({
      where: { genealogyId },
      orderBy: { joinedAt: 'asc' },
      include: {
        user: {
          select: {
            id: true,
            avatar: true,
            fullName: true,
            username: true,
            email: includeEmail,
          },
        },
      },
    });
  }

  async listAccessGrants(userId: string, genealogyId: string) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'ADMIN');
    return this.prisma.genealogyAccess.findMany({
      where: { genealogyId },
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, email: true, avatar: true, fullName: true, username: true } },
      },
    });
  }

  async grantAccess(actorId: string, genealogyId: string, dto: GrantGenealogyAccessDto) {
    await this.scopedAuthz.assertGenealogyAccess(actorId, genealogyId, 'ADMIN');
    const targetUserId = await this.resolveTargetUserId(dto);
    return this.prisma.$transaction(async (tx) => {
      const grant = await tx.genealogyAccess.upsert({
        where: { genealogyId_userId: { genealogyId, userId: targetUserId } },
        update: {
          grantedById: actorId,
          accessLevel: dto.accessLevel,
          relationNote: dto.relationNote ?? null,
          expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        },
        create: {
          genealogyId,
          grantedById: actorId,
          userId: targetUserId,
          accessLevel: dto.accessLevel,
          relationNote: dto.relationNote ?? null,
          expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        },
      });
      await this.auditService.record(
        {
          actorId,
          genealogyId,
          action: 'GRANT',
          afterData: grant,
          entityId: grant.id,
          entityType: 'GenealogyAccess',
        },
        tx,
      );
      return grant;
    });
  }

  async revokeAccess(actorId: string, genealogyId: string, targetUserId: string) {
    await this.scopedAuthz.assertGenealogyAccess(actorId, genealogyId, 'ADMIN');
    const existing = await this.prisma.genealogyAccess.findUnique({
      where: { genealogyId_userId: { genealogyId, userId: targetUserId } },
    });
    if (!existing) throw new NotFoundException('Access grant not found');
    return this.prisma.$transaction(async (tx) => {
      await tx.genealogyAccess.delete({ where: { id: existing.id } });
      await this.auditService.record(
        {
          actorId,
          genealogyId,
          action: 'REVOKE',
          beforeData: existing,
          entityId: existing.id,
          entityType: 'GenealogyAccess',
        },
        tx,
      );
      return { revoked: true, userId: targetUserId };
    });
  }
}
