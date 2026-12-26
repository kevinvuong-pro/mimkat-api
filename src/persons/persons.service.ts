import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';

import {
  Prisma,
  MembershipRole,
  MediaVisibility,
  VerificationStatus,
} from '@/generated/prisma/client';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { CreatePersonDto, UpdatePersonDto } from '@/persons/dto/person.dto';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { isVisibilityAllowed, sanitizeLivingPerson } from '@/common/utils/genealogy-privacy.util';

@Injectable()
export class PersonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly membershipsService: MembershipsService,
  ) {}

  async create(userId: string, dto: CreatePersonDto) {
    const accessibleIds = await this.membershipsService.getAccessibleGenealogyIds(userId);
    if (accessibleIds.length === 0) {
      throw new ForbiddenException('Bạn chưa tham gia dòng họ nào để tạo hồ sơ thành viên');
    }

    return this.prisma.$transaction(async (tx) => {
      const person = await tx.person.create({
        data: {
          ...dto,
          verificationStatus: VerificationStatus.CONFIRMED,
        },
      });

      await this.auditService.record(
        {
          actorId: userId,
          action: 'CREATE',
          afterData: person,
          entityId: person.id,
          entityType: 'Person',
        },
        tx,
      );

      return person;
    });
  }

  async findAll(userId: string, pagination: PaginationParams, search?: string) {
    const accessibleIds = await this.membershipsService.getAccessibleGenealogyIds(userId);
    if (accessibleIds.length === 0) {
      return createPaginatedData([], 0, pagination.page, pagination.limit);
    }

    const managedChecks = await Promise.all(
      accessibleIds.map((gid) => this.membershipsService.canManageAnyInGenealogy(userId, gid)),
    );
    const canManageAny = managedChecks.some(Boolean);

    const andClauses: Prisma.PersonWhereInput[] = [
      {
        genealogyProfiles: {
          some: {
            deletedAt: null,
            genealogyId: { in: accessibleIds },
            ...(canManageAny
              ? {}
              : {
                  privacyLevel: {
                    notIn: [MediaVisibility.PRIVATE, MediaVisibility.ADMIN_ONLY],
                  },
                }),
          },
        },
      },
    ];

    if (search?.trim()) {
      andClauses.push({
        OR: [
          { fullName: { mode: 'insensitive', contains: search.trim() } },
          { commonName: { mode: 'insensitive', contains: search.trim() } },
          { courtesyName: { mode: 'insensitive', contains: search.trim() } },
        ],
      });
    }

    const where: Prisma.PersonWhereInput = {
      AND: andClauses,
      deletedAt: null,
    };

    const [rawItems, total] = await Promise.all([
      this.prisma.person.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.person.count({ where }),
    ]);

    const items = rawItems.map((p) => sanitizeLivingPerson(p, canManageAny, false));
    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async findOne(userId: string, personId: string) {
    const accessibleIds = await this.membershipsService.getAccessibleGenealogyIds(userId);
    if (accessibleIds.length === 0) {
      throw new ForbiddenException('Bạn chưa tham gia dòng họ nào để xem hồ sơ này');
    }

    const person = await this.prisma.person.findFirst({
      where: { id: personId, deletedAt: null },
      include: {
        genealogyProfiles: {
          where: { deletedAt: null, genealogyId: { in: accessibleIds } },
          include: {
            branch: { select: { id: true, code: true, name: true } },
            genealogy: { select: { id: true, name: true, slug: true, surname: true } },
          },
        },
        siblingsAsA: {
          where: { deletedAt: null, genealogyId: { in: accessibleIds } },
          include: {
            personB: {
              select: {
                id: true,
                gender: true,
                fullName: true,
                birthYear: true,
                livingStatus: true,
              },
            },
          },
        },
        siblingsAsB: {
          where: { deletedAt: null, genealogyId: { in: accessibleIds } },
          include: {
            personA: {
              select: {
                id: true,
                gender: true,
                fullName: true,
                birthYear: true,
                livingStatus: true,
              },
            },
          },
        },
        marriagesAsA: {
          where: { deletedAt: null, genealogyId: { in: accessibleIds } },
          include: {
            personB: {
              select: {
                id: true,
                gender: true,
                fullName: true,
                birthYear: true,
                deathYear: true,
                livingStatus: true,
              },
            },
          },
        },
        marriagesAsB: {
          where: { deletedAt: null, genealogyId: { in: accessibleIds } },
          include: {
            personA: {
              select: {
                id: true,
                gender: true,
                fullName: true,
                birthYear: true,
                deathYear: true,
                livingStatus: true,
              },
            },
          },
        },
        childRelationships: {
          where: { deletedAt: null, genealogyId: { in: accessibleIds } },
          include: {
            parent: {
              select: {
                id: true,
                gender: true,
                fullName: true,
                birthYear: true,
                deathYear: true,
                livingStatus: true,
              },
            },
          },
        },
        parentRelationships: {
          orderBy: [{ birthOrder: 'asc' }, { createdAt: 'asc' }],
          where: { deletedAt: null, genealogyId: { in: accessibleIds } },
          include: {
            child: {
              select: {
                id: true,
                gender: true,
                fullName: true,
                birthYear: true,
                deathYear: true,
                livingStatus: true,
              },
            },
          },
        },
      },
    });

    if (!person || person.genealogyProfiles.length === 0) {
      throw new NotFoundException('Không tìm thấy hồ sơ trong phạm vi dòng họ được phép xem');
    }

    const managedChecks = await Promise.all(
      person.genealogyProfiles.map((gp) =>
        this.membershipsService.canManageAnyInGenealogy(userId, gp.genealogyId),
      ),
    );
    const canManage = managedChecks.some(Boolean);

    if (
      !canManage &&
      !person.genealogyProfiles.some((gp) => isVisibilityAllowed(gp.privacyLevel, false))
    ) {
      throw new ForbiddenException('Bạn không có quyền xem hồ sơ này');
    }

    const safe = sanitizeLivingPerson(person, canManage, false);
    const marriages = [
      ...person.marriagesAsA.map((m) => ({
        ...m,
        spouse: sanitizeLivingPerson(m.personB, canManage, false),
      })),
      ...person.marriagesAsB.map((m) => ({
        ...m,
        spouse: sanitizeLivingPerson(m.personA, canManage, false),
      })),
    ];

    return {
      ...safe,
      marriages,
      genealogyProfiles: person.genealogyProfiles,
      children: person.parentRelationships.map((r) => ({
        ...r,
        child: sanitizeLivingPerson(r.child, canManage, false),
      })),
      parents: person.childRelationships.map((r) => ({
        ...r,
        parent: sanitizeLivingPerson(r.parent, canManage, false),
      })),
      siblings: [
        ...person.siblingsAsA.map((s) => ({
          ...s,
          sibling: sanitizeLivingPerson(s.personB, canManage, false),
        })),
        ...person.siblingsAsB.map((s) => ({
          ...s,
          sibling: sanitizeLivingPerson(s.personA, canManage, false),
        })),
      ],
    };
  }

  private async assertCanEditPerson(userId: string, personId: string) {
    const profiles = await this.prisma.genealogyPerson.findMany({
      where: { personId, deletedAt: null },
      select: { branchId: true, genealogyId: true },
    });
    if (profiles.length === 0) {
      const accessibleIds = await this.membershipsService.getAccessibleGenealogyIds(userId);
      const checks = await Promise.all(
        accessibleIds.map((gid) => this.membershipsService.canManageAnyInGenealogy(userId, gid)),
      );
      if (!checks.some(Boolean)) {
        throw new ForbiddenException('Bạn không có quyền chỉnh sửa hồ sơ này');
      }
      return profiles;
    }

    let allowed = false;
    for (const gp of profiles) {
      const membership = await this.membershipsService.getActiveMembership(userId, gp.genealogyId);
      if (!membership) continue;
      if (membership.role === MembershipRole.GENEALOGY_ADMIN) {
        allowed = true;
        break;
      }
      if (
        membership.role === MembershipRole.BRANCH_ADMIN &&
        membership.branchId &&
        gp.branchId === membership.branchId
      ) {
        allowed = true;
        break;
      }
    }
    if (!allowed) {
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa hồ sơ ngoài phạm vi quản lý');
    }
    return profiles;
  }

  async update(userId: string, personId: string, dto: UpdatePersonDto) {
    const existing = await this.prisma.person.findFirst({
      where: { id: personId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy hồ sơ');

    const profiles = await this.assertCanEditPerson(userId, personId);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.person.update({ data: dto, where: { id: personId } });
      await this.auditService.record(
        {
          actorId: userId,
          action: 'UPDATE',
          afterData: updated,
          entityId: personId,
          beforeData: existing,
          entityType: 'Person',
          genealogyId: profiles[0]?.genealogyId ?? null,
        },
        tx,
      );
      return updated;
    });
  }

  async softDelete(userId: string, personId: string, reason?: string) {
    const existing = await this.prisma.person.findFirst({
      where: { id: personId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy hồ sơ');

    const profiles = await this.assertCanEditPerson(userId, personId);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.person.update({
        where: { id: personId },
        data: { deletedAt: new Date() },
      });
      await this.auditService.record(
        {
          actorId: userId,
          afterData: updated,
          entityId: personId,
          beforeData: existing,
          entityType: 'Person',
          action: 'SOFT_DELETE',
          reason: reason ?? null,
          genealogyId: profiles[0]?.genealogyId ?? null,
        },
        tx,
      );
      return { id: personId, deleted: true };
    });
  }
}
