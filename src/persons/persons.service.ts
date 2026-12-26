import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';

import {
  Prisma,
  MembershipRole,
  MediaVisibility,
  VerificationStatus,
} from '@/generated/prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { CreatePersonDto, UpdatePersonDto } from '@/persons/dto/person.dto';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { isVisibilityAllowed, sanitizeLivingPerson } from '@/common/utils/genealogy-privacy.util';

@Injectable()
export class PersonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly membershipsService: MembershipsService,
  ) {}

  async create(userId: string, dto: CreatePersonDto) {
    const managedScopes = await this.membershipsService.getManagedGenealogyScopes(userId);
    if (managedScopes.length === 0) {
      throw new ForbiddenException(
        'Chỉ quản trị viên dòng họ hoặc chi họ mới được tạo hồ sơ thành viên',
      );
    }

    const { genealogyId: rawGenealogyId, branchId: rawBranchId, ...personData } = dto;
    let targetScope = managedScopes.find((s) => s.genealogyId === rawGenealogyId);
    if (rawGenealogyId) {
      if (!targetScope) {
        throw new ForbiddenException('Bạn không có quyền thêm hồ sơ vào dòng họ này');
      }
    } else if (managedScopes.length === 1) {
      targetScope = managedScopes[0];
    } else {
      throw new BadRequestException('Vui lòng chọn dòng họ để gắn hồ sơ cá nhân');
    }

    let resolvedBranchId: null | string = rawBranchId ?? null;
    if (targetScope.role === MembershipRole.BRANCH_ADMIN) {
      if (!targetScope.branchId) {
        throw new ForbiddenException('Tài khoản quản trị chi họ chưa được gán chi họ cụ thể');
      }
      if (resolvedBranchId && resolvedBranchId !== targetScope.branchId) {
        throw new ForbiddenException(
          'Quản trị viên chi họ chỉ được thêm hồ sơ vào chi họ được giao',
        );
      }
      resolvedBranchId = targetScope.branchId;
    }

    if (resolvedBranchId) {
      const validBranch = await this.prisma.branch.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: resolvedBranchId, genealogyId: targetScope.genealogyId },
      });
      if (!validBranch) {
        throw new BadRequestException('Chi họ không thuộc dòng họ đã chọn');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const person = await tx.person.create({
        data: {
          ...personData,
          verificationStatus: VerificationStatus.CONFIRMED,
        },
      });

      await tx.genealogyPerson.create({
        data: {
          personId: person.id,
          branchId: resolvedBranchId,
          genealogyId: targetScope.genealogyId,
          verificationStatus: VerificationStatus.CONFIRMED,
        },
      });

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
      throw new ForbiddenException(
        'Hồ sơ chưa thuộc dòng họ nào nên không thể chỉnh sửa ngoài phạm vi quản lý',
      );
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

    await this.assertCanEditPerson(userId, personId);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.person.update({ data: dto, where: { id: personId } });
      return updated;
    });
  }

  async softDelete(userId: string, personId: string, _reason?: string) {
    const existing = await this.prisma.person.findFirst({
      where: { id: personId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy hồ sơ');

    await this.assertCanEditPerson(userId, personId);

    return this.prisma.$transaction(async (tx) => {
      await tx.person.update({
        where: { id: personId },
        data: { deletedAt: new Date() },
      });
      return { id: personId, deleted: true };
    });
  }
}
