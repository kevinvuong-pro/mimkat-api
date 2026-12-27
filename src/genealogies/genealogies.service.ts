import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';

import {
  Gender,
  Prisma,
  MarriageStatus,
  MembershipRole,
  ParentChildType,
  MembershipStatus,
  VerificationStatus,
  GenealogyVisibility,
} from '@/generated/prisma/client';
import {
  CreateBranchDto,
  UpdateBranchDto,
  CreateGenealogyDto,
  MemberPositionType,
  UpdateGenealogyDto,
  AddGenealogyPersonDto,
  UpdateGenealogyPersonDto,
} from '@/genealogies/dto/genealogy.dto';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { isVisibilityAllowed, sanitizeLivingPerson } from '@/common/utils/genealogy-privacy.util';

function inferParentChildType(gender: Gender): ParentChildType {
  if (gender === Gender.MALE) return ParentChildType.BIOLOGICAL_FATHER;
  if (gender === Gender.FEMALE) return ParentChildType.BIOLOGICAL_MOTHER;
  return ParentChildType.UNKNOWN_PARENT;
}

@Injectable()
export class GenealogiesService {
  constructor(
    private readonly prisma: PrismaService,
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
    if (existing) throw new ConflictException(`Mã đường dẫn sổ phả "${dto.slug}" đã tồn tại`);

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
    if (!genealogy) throw new NotFoundException('Không tìm thấy sổ gia phả');
    return { ...genealogy, myMembership };
  }

  async update(userId: string, genealogyId: string, dto: UpdateGenealogyDto) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.genealogy.findFirst({
      where: { deletedAt: null, id: genealogyId },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy sổ gia phả');

    return this.prisma.genealogy.update({ data: dto, where: { id: genealogyId } });
  }

  async createBranch(userId: string, genealogyId: string, dto: CreateBranchDto) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const genealogy = await this.prisma.genealogy.findFirst({
      select: { id: true },
      where: { deletedAt: null, id: genealogyId },
    });
    if (!genealogy) throw new NotFoundException('Không tìm thấy sổ gia phả');

    if (dto.parentBranchId) {
      const parentBranch = await this.prisma.branch.findFirst({
        select: { id: true, genealogyId: true },
        where: { deletedAt: null, id: dto.parentBranchId },
      });
      if (!parentBranch || parentBranch.genealogyId !== genealogyId) {
        throw new BadRequestException('Chi cha không thuộc sổ gia phả này');
      }
    }

    return this.prisma.branch.create({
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
  }

  async updateBranch(userId: string, genealogyId: string, branchId: string, dto: UpdateBranchDto) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.branch.findFirst({
      where: { genealogyId, id: branchId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy chi / nhánh');

    if (dto.parentBranchId) {
      if (dto.parentBranchId === branchId) {
        throw new BadRequestException('Một chi / nhánh không thể trực thuộc chính nó');
      }
      const allBranches = await this.prisma.branch.findMany({
        where: { genealogyId, deletedAt: null },
        select: { id: true, parentBranchId: true },
      });
      const parentMap = new Map(allBranches.map((b) => [b.id, b.parentBranchId]));
      if (!parentMap.has(dto.parentBranchId)) {
        throw new BadRequestException('Chi cha không thuộc sổ gia phả này');
      }
      let cursor: null | string | undefined = dto.parentBranchId;
      const seen = new Set<string>();
      while (cursor && !seen.has(cursor)) {
        if (cursor === branchId) {
          throw new BadRequestException('Chi cha không thể là nhánh con của chi hiện tại');
        }
        seen.add(cursor);
        cursor = parentMap.get(cursor);
      }
    }

    return this.prisma.branch.update({
      data: dto,
      where: { id: branchId },
    });
  }

  async deleteBranch(userId: string, genealogyId: string, branchId: string) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.branch.findFirst({
      where: { genealogyId, id: branchId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy chi / nhánh');

    await this.prisma.branch.update({
      where: { id: branchId },
      data: { deletedAt: new Date() },
    });
    return { id: branchId, deleted: true };
  }

  async listBranches(userId: string, genealogyId: string) {
    await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);

    const genealogy = await this.prisma.genealogy.findFirst({
      select: { id: true },
      where: { deletedAt: null, id: genealogyId },
    });
    if (!genealogy) throw new NotFoundException('Không tìm thấy sổ gia phả');

    return this.prisma.branch.findMany({
      where: { genealogyId, deletedAt: null },
      orderBy: [{ orderIndex: 'asc' }, { name: 'asc' }],
      include: {
        _count: { select: { persons: { where: { deletedAt: null } } } },
        headPerson: { select: { id: true, fullName: true, commonName: true } },
      },
    });
  }

  /**
   * Adds a brand-new member directly into a genealogy WITH a strictly required
   * tree placement (`ROOT`, `CHILD`, or `SPOUSE`), atomically creating:
   * - `Person`
   * - `GenealogyPerson` (with inferred generationIndex, branchId, patrilineal flag)
   * - `ParentChildRelationship` (for CHILD — attaches to BOTH parents when marriageId is selected)
   *   OR `Marriage` (for SPOUSE)
   */
  async addPerson(userId: string, genealogyId: string, dto: AddGenealogyPersonDto) {
    const trimmedName = dto.fullName?.trim();
    if (!trimmedName) {
      throw new BadRequestException('Vui lòng nhập họ và tên tộc nhân');
    }

    const membership = await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const isGenealogyAdmin = membership.role === MembershipRole.GENEALOGY_ADMIN;
    const isBranchAdmin = membership.role === MembershipRole.BRANCH_ADMIN;
    if (!isGenealogyAdmin && !isBranchAdmin) {
      throw new ForbiddenException(
        'Chỉ quản trị viên dòng họ hoặc chi họ mới được thêm tộc nhân vào sổ phả',
      );
    }

    const genealogy = await this.prisma.genealogy.findFirst({
      select: { id: true },
      where: { deletedAt: null, id: genealogyId },
    });
    if (!genealogy) throw new NotFoundException('Không tìm thấy sổ gia phả');

    // Validate required placement fields up front
    if (dto.positionType === MemberPositionType.ROOT) {
      if (isBranchAdmin && !isGenealogyAdmin) {
        throw new ForbiddenException(
          'Chỉ quản trị viên toàn dòng họ mới được thêm Thủy Tổ / gốc cây',
        );
      }
    } else if (dto.positionType === MemberPositionType.CHILD) {
      if (!dto.parentId) {
        throw new BadRequestException(
          'Vui lòng chọn Cha hoặc Mẹ để xác định vị trí của người con trên cây gia phả',
        );
      }
    } else if (dto.positionType === MemberPositionType.SPOUSE) {
      if (!dto.spouseId) {
        throw new BadRequestException(
          'Vui lòng chọn người phối ngẫu (Vợ/Chồng) đang có trong sổ gia phả',
        );
      }
    } else {
      throw new BadRequestException(
        'Vui lòng chọn vị trí trên cây gia phả (Thủy tổ gốc, Con cái hoặc Vợ/Chồng)',
      );
    }

    // Check branch validity if provided explicitly
    if (dto.branchId) {
      const validBranch = await this.prisma.branch.findFirst({
        select: { id: true },
        where: { genealogyId, deletedAt: null, id: dto.branchId },
      });
      if (!validBranch) {
        throw new BadRequestException('Chi / nhánh không thuộc sổ gia phả này');
      }
    }

    // Duplicate detection in this genealogy
    if (!dto.allowDuplicate) {
      const existingDuplicate = await this.prisma.genealogyPerson.findFirst({
        include: {
          person: { select: { id: true, fullName: true, birthYear: true } },
        },
        where: {
          genealogyId,
          deletedAt: null,
          person: {
            deletedAt: null,
            fullName: { equals: trimmedName, mode: 'insensitive' },
            ...(dto.birthYear !== undefined && dto.birthYear !== null
              ? { birthYear: dto.birthYear }
              : {}),
          },
        },
      });
      if (existingDuplicate) {
        const yearInfo = existingDuplicate.person.birthYear
          ? ` (sinh năm ${existingDuplicate.person.birthYear})`
          : '';
        throw new ConflictException(
          `Đã tồn tại tộc nhân tên "${existingDuplicate.person.fullName}"${yearInfo} trong sổ gia phả. Nếu đây là người khác trùng tên, vui lòng xác nhận thêm người trùng tên.`,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      let resolvedBranchId: null | string = dto.branchId ?? null;
      let resolvedGeneration: null | number = dto.generationIndex ?? null;
      let resolvedIsPatrilineal = dto.isPatrilineal ?? true;
      let resolvedIsPrimaryAncestor = false;

      let anchorParentProfile: null | Prisma.GenealogyPersonGetPayload<{
        include: { person: { select: { id: true; gender: true; fullName: true } } };
      }> = null;
      let anchorMarriage: null | Prisma.MarriageGetPayload<{
        select: { id: true; personAId: true; personBId: true };
      }> = null;
      let anchorSpouseProfile: null | Prisma.GenealogyPersonGetPayload<{
        include: { person: { select: { id: true; gender: true; fullName: true } } };
      }> = null;

      if (dto.positionType === MemberPositionType.ROOT) {
        resolvedIsPrimaryAncestor = true;
        resolvedIsPatrilineal = true;
        resolvedGeneration = dto.generationIndex ?? 1;
      }

      if (dto.positionType === MemberPositionType.CHILD) {
        anchorParentProfile = await tx.genealogyPerson.findFirst({
          where: { genealogyId, deletedAt: null, personId: dto.parentId! },
          include: { person: { select: { id: true, gender: true, fullName: true } } },
        });
        if (!anchorParentProfile) {
          throw new BadRequestException('Cha hoặc Mẹ đã chọn không tồn tại trong sổ gia phả này');
        }

        if (dto.marriageId) {
          anchorMarriage = await tx.marriage.findFirst({
            select: { id: true, personAId: true, personBId: true },
            where: { genealogyId, deletedAt: null, id: dto.marriageId },
          });
          if (!anchorMarriage) {
            throw new BadRequestException(
              'Cuộc hôn nhân đã chọn không tồn tại trong sổ gia phả này',
            );
          }
          if (
            anchorMarriage.personAId !== anchorParentProfile.personId &&
            anchorMarriage.personBId !== anchorParentProfile.personId
          ) {
            throw new BadRequestException('Cuộc hôn nhân đã chọn không thuộc về người Cha/Mẹ này');
          }
        }

        // Auto-inherit branch & compute next generation from parent
        if (!resolvedBranchId) {
          resolvedBranchId = anchorParentProfile.branchId;
        }
        if (resolvedGeneration === null && anchorParentProfile.generationIndex !== null) {
          resolvedGeneration = anchorParentProfile.generationIndex + 1;
        }
        if (dto.isPatrilineal === undefined) {
          resolvedIsPatrilineal = anchorParentProfile.isPatrilineal;
        }
        resolvedIsPrimaryAncestor = false;
      }

      if (dto.positionType === MemberPositionType.SPOUSE) {
        anchorSpouseProfile = await tx.genealogyPerson.findFirst({
          where: { genealogyId, deletedAt: null, personId: dto.spouseId! },
          include: { person: { select: { id: true, gender: true, fullName: true } } },
        });
        if (!anchorSpouseProfile) {
          throw new BadRequestException(
            'Người phối ngẫu đã chọn không tồn tại trong sổ gia phả này',
          );
        }

        if (!resolvedBranchId) {
          resolvedBranchId = anchorSpouseProfile.branchId;
        }
        if (resolvedGeneration === null && anchorSpouseProfile.generationIndex !== null) {
          resolvedGeneration = anchorSpouseProfile.generationIndex;
        }
        resolvedIsPatrilineal = false;
        resolvedIsPrimaryAncestor = false;
      }

      // Enforce BRANCH_ADMIN scope against resolved branch
      if (isBranchAdmin && !isGenealogyAdmin) {
        if (!membership.branchId) {
          throw new ForbiddenException('Tài khoản quản trị chi họ chưa được gán chi họ cụ thể');
        }
        if (resolvedBranchId && resolvedBranchId !== membership.branchId) {
          throw new ForbiddenException(
            'Quản trị viên chi họ chỉ được thêm tộc nhân vào chi họ được giao',
          );
        }
        resolvedBranchId = membership.branchId;
      }

      const person = await tx.person.create({
        data: {
          fullName: trimmedName,
          birthDay: dto.birthDay ?? null,
          deathDay: dto.deathDay ?? null,
          birthYear: dto.birthYear ?? null,
          deathYear: dto.deathYear ?? null,
          notes: dto.notes?.trim() || null,
          birthMonth: dto.birthMonth ?? null,
          deathMonth: dto.deathMonth ?? null,
          gender: dto.gender ?? Gender.UNKNOWN,
          birthYearEnd: dto.birthYearEnd ?? null,
          deathYearEnd: dto.deathYearEnd ?? null,
          hometown: dto.hometown?.trim() || null,
          avatarUrl: dto.avatarUrl?.trim() || null,
          biography: dto.biography?.trim() || null,
          birthPlace: dto.birthPlace?.trim() || null,
          commonName: dto.commonName?.trim() || null,
          occupation: dto.occupation?.trim() || null,
          birthCalendar: dto.birthCalendar ?? 'SOLAR',
          deathCalendar: dto.deathCalendar ?? 'SOLAR',
          livingStatus: dto.livingStatus ?? 'UNKNOWN',
          burialPlace: dto.burialPlace?.trim() || null,
          courtesyName: dto.courtesyName?.trim() || null,
          birthIsLeapMonth: dto.birthIsLeapMonth ?? false,
          deathIsLeapMonth: dto.deathIsLeapMonth ?? false,
          birthDateText: dto.birthDateText?.trim() || null,
          deathDateText: dto.deathDateText?.trim() || null,
          historicalNotes: dto.historicalNotes?.trim() || null,
          verificationStatus: dto.verificationStatus ?? VerificationStatus.CONFIRMED,
          birthDatePrecision: dto.birthDatePrecision ?? (dto.birthYear ? 'YEAR' : 'UNKNOWN'),
          deathDatePrecision: dto.deathDatePrecision ?? (dto.deathYear ? 'YEAR' : 'UNKNOWN'),
        },
      });

      const gp = await tx.genealogyPerson.create({
        include: {
          person: true,
          branch: { select: { id: true, code: true, name: true } },
        },
        data: {
          genealogyId,
          personId: person.id,
          branchId: resolvedBranchId,
          notes: dto.notes?.trim() || null,
          generationIndex: resolvedGeneration,
          isPatrilineal: resolvedIsPatrilineal,
          localName: dto.localName?.trim() || null,
          branchRole: dto.branchRole?.trim() || null,
          privacyLevel: dto.privacyLevel ?? undefined,
          isPrimaryAncestor: resolvedIsPrimaryAncestor,
          birthOrderInFamily: dto.birthOrderInFamily ?? null,
          verificationStatus: dto.verificationStatus ?? VerificationStatus.CONFIRMED,
        },
      });

      if (dto.positionType === MemberPositionType.CHILD && anchorParentProfile) {
        const primaryRelType =
          dto.relationType ?? inferParentChildType(anchorParentProfile.person.gender);

        await tx.parentChildRelationship.create({
          data: {
            genealogyId,
            childId: person.id,
            createdById: userId,
            approvedById: userId,
            approvedAt: new Date(),
            relationType: primaryRelType,
            status: VerificationStatus.CONFIRMED,
            marriageId: anchorMarriage?.id ?? null,
            parentId: anchorParentProfile.personId,
            birthOrder: dto.birthOrderInFamily ?? null,
          },
        });

        // If a marriage was chosen, automatically link the other spouse too so the child
        // is attached to BOTH parents on the traditional patrilineal family tree.
        if (anchorMarriage) {
          const otherParentId =
            anchorMarriage.personAId === anchorParentProfile.personId
              ? anchorMarriage.personBId
              : anchorMarriage.personAId;
          const otherParentProfile = await tx.genealogyPerson.findFirst({
            include: { person: { select: { id: true, gender: true } } },
            where: { genealogyId, deletedAt: null, personId: otherParentId },
          });
          if (otherParentProfile) {
            await tx.parentChildRelationship.create({
              data: {
                genealogyId,
                childId: person.id,
                createdById: userId,
                approvedById: userId,
                approvedAt: new Date(),
                marriageId: anchorMarriage.id,
                status: VerificationStatus.CONFIRMED,
                parentId: otherParentProfile.personId,
                birthOrder: dto.birthOrderInFamily ?? null,
                relationType: inferParentChildType(otherParentProfile.person.gender),
              },
            });
          }
        }
      }

      if (dto.positionType === MemberPositionType.SPOUSE && anchorSpouseProfile) {
        // Auto-compute next marriage order for the existing spouse if not provided
        let marriageOrderA = dto.marriageOrder ?? null;
        if (!marriageOrderA) {
          const existingMarriagesCount = await tx.marriage.count({
            where: {
              genealogyId,
              deletedAt: null,
              OR: [
                { personAId: anchorSpouseProfile.personId },
                { personBId: anchorSpouseProfile.personId },
              ],
            },
          });
          marriageOrderA = existingMarriagesCount + 1;
        }

        await tx.marriage.create({
          data: {
            genealogyId,
            marriageOrderA,
            marriageOrderB: 1,
            createdById: userId,
            approvedById: userId,
            personBId: person.id,
            approvedAt: new Date(),
            personAId: anchorSpouseProfile.personId,
            startYear: dto.marriageStartYear ?? null,
            verificationStatus: VerificationStatus.CONFIRMED,
            status: dto.marriageStatus ?? MarriageStatus.CURRENT,
            startDateText: dto.marriageStartDateText?.trim() || null,
            startDatePrecision: dto.marriageStartYear ? 'YEAR' : 'UNKNOWN',
          },
        });
      }

      return gp;
    });
  }

  async getPerson(userId: string, genealogyId: string, personId: string) {
    const membership = await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const canManage =
      membership.role === MembershipRole.GENEALOGY_ADMIN ||
      membership.role === MembershipRole.BRANCH_ADMIN;

    const gp = await this.prisma.genealogyPerson.findFirst({
      where: { personId, genealogyId, deletedAt: null },
      include: {
        person: true,
        branch: { select: { id: true, code: true, name: true } },
      },
    });
    if (!gp || !gp.person || gp.person.deletedAt) {
      throw new NotFoundException('Không tìm thấy tộc nhân trong sổ gia phả này');
    }

    if (!isVisibilityAllowed(gp.privacyLevel, canManage)) {
      throw new ForbiddenException('Bạn không có quyền xem hồ sơ tộc nhân này');
    }

    const canEdit =
      membership.role === MembershipRole.GENEALOGY_ADMIN ||
      (membership.role === MembershipRole.BRANCH_ADMIN &&
        Boolean(membership.branchId) &&
        gp.branchId === membership.branchId);

    const [parentEdges, childEdges, marriages, siblingEdges] = await Promise.all([
      this.prisma.parentChildRelationship.findMany({
        where: { genealogyId, deletedAt: null, childId: personId },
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
      }),
      this.prisma.parentChildRelationship.findMany({
        orderBy: [{ birthOrder: 'asc' }, { createdAt: 'asc' }],
        where: { genealogyId, deletedAt: null, parentId: personId },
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
      }),
      this.prisma.marriage.findMany({
        orderBy: [{ marriageOrderA: 'asc' }, { startYear: 'asc' }],
        where: {
          genealogyId,
          deletedAt: null,
          OR: [{ personAId: personId }, { personBId: personId }],
        },
        include: {
          children: {
            select: { childId: true },
            where: { deletedAt: null },
          },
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
      }),
      this.prisma.siblingRelationship.findMany({
        where: {
          genealogyId,
          deletedAt: null,
          OR: [{ personAId: personId }, { personBId: personId }],
        },
        include: {
          personA: { select: { id: true, gender: true, fullName: true, birthYear: true } },
          personB: { select: { id: true, gender: true, fullName: true, birthYear: true } },
        },
      }),
    ]);

    return {
      ...gp,
      canEdit,
      person: sanitizeLivingPerson(gp.person, canManage, false),
      siblings: siblingEdges.map((s) => ({
        id: s.id,
        siblingType: s.siblingType,
        sibling: s.personAId === personId ? s.personB : s.personA,
      })),
      children: childEdges.map((r) => ({
        id: r.id,
        birthOrder: r.birthOrder,
        marriageId: r.marriageId,
        relationType: r.relationType,
        child: sanitizeLivingPerson(r.child, canManage, false),
      })),
      parents: parentEdges.map((r) => ({
        id: r.id,
        birthOrder: r.birthOrder,
        marriageId: r.marriageId,
        relationType: r.relationType,
        parent: sanitizeLivingPerson(r.parent, canManage, false),
      })),
      marriages: marriages.map((m) => {
        const spouse = m.personAId === personId ? m.personB : m.personA;
        const marriageOrder = m.personAId === personId ? m.marriageOrderA : m.marriageOrderB;
        return {
          id: m.id,
          marriageOrder,
          status: m.status,
          endYear: m.endYear,
          startYear: m.startYear,
          spouse: sanitizeLivingPerson(spouse, canManage, false),
          childrenCount: new Set(m.children.map((c) => c.childId)).size,
        };
      }),
    };
  }

  async updatePerson(
    userId: string,
    genealogyId: string,
    personId: string,
    dto: UpdateGenealogyPersonDto,
  ) {
    const existing = await this.prisma.genealogyPerson.findFirst({
      include: { person: true },
      where: { personId, genealogyId, deletedAt: null },
    });
    if (!existing || existing.person.deletedAt) {
      throw new NotFoundException('Không tìm thấy tộc nhân trong sổ gia phả này');
    }

    await this.membershipsService.assertCanManageBranch(userId, genealogyId, existing.branchId);

    if (dto.branchId !== undefined && dto.branchId !== null) {
      await this.membershipsService.assertCanManageBranch(userId, genealogyId, dto.branchId);
      const validBranch = await this.prisma.branch.findFirst({
        select: { id: true },
        where: { genealogyId, deletedAt: null, id: dto.branchId },
      });
      if (!validBranch) {
        throw new BadRequestException('Chi / nhánh không thuộc sổ gia phả này');
      }
    }

    const {
      branchId,
      localName,
      branchRole,
      privacyLevel,
      isPatrilineal,
      genealogyNotes,
      generationIndex,
      isPrimaryAncestor,
      birthOrderInFamily,
      ...personFields
    } = dto;

    return this.prisma.$transaction(async (tx) => {
      if (Object.keys(personFields).length > 0) {
        await tx.person.update({
          where: { id: personId },
          data: {
            ...personFields,
            ...(personFields.fullName ? { fullName: personFields.fullName.trim() } : {}),
          },
        });
      }

      return tx.genealogyPerson.update({
        where: { id: existing.id },
        include: {
          person: true,
          branch: { select: { id: true, code: true, name: true } },
        },
        data: {
          ...(branchId !== undefined ? { branchId } : {}),
          ...(localName !== undefined ? { localName: localName?.trim() || null } : {}),
          ...(generationIndex !== undefined ? { generationIndex } : {}),
          ...(branchRole !== undefined ? { branchRole: branchRole?.trim() || null } : {}),
          ...(birthOrderInFamily !== undefined ? { birthOrderInFamily } : {}),
          ...(isPatrilineal !== undefined ? { isPatrilineal } : {}),
          ...(isPrimaryAncestor !== undefined ? { isPrimaryAncestor } : {}),
          ...(privacyLevel !== undefined ? { privacyLevel } : {}),
          ...(genealogyNotes !== undefined ? { notes: genealogyNotes?.trim() || null } : {}),
        },
      });
    });
  }

  async removePerson(userId: string, genealogyId: string, personId: string) {
    const existing = await this.prisma.genealogyPerson.findFirst({
      where: { personId, genealogyId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Tộc nhân không tồn tại trong sổ gia phả này');

    await this.membershipsService.assertCanManageBranch(userId, genealogyId, existing.branchId);

    await this.prisma.genealogyPerson.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });
    return { personId, removed: true };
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
    if (!genealogy) throw new NotFoundException('Không tìm thấy sổ gia phả');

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
        orderBy: [{ generationIndex: 'asc' }, { birthOrderInFamily: 'asc' }, { createdAt: 'asc' }],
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
