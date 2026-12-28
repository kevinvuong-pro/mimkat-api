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
} from '@/generated/prisma/client';
import {
  CreateMarriageDto,
  UpdateMarriageDto,
  CreateGenealogyDto,
  MemberPositionType,
  UpdateGenealogyDto,
  CreateParentChildDto,
  UpdateParentChildDto,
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

  private async wouldCreateParentChildCycle(
    genealogyId: string,
    parentId: string,
    childId: string,
  ): Promise<boolean> {
    if (parentId === childId) return true;
    const visited = new Set<string>();
    const queue = [childId];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr === parentId) return true;
      if (visited.has(curr)) continue;
      visited.add(curr);
      const children = await this.prisma.parentChildRelationship.findMany({
        select: { childId: true },
        where: { genealogyId, parentId: curr, deletedAt: null },
      });
      for (const c of children) {
        if (!visited.has(c.childId)) queue.push(c.childId);
      }
    }
    return false;
  }

  async create(userId: string, dto: CreateGenealogyDto) {
    const isSysAdmin = await this.rbacService.isSystemAdmin(userId);
    if (isSysAdmin) {
      throw new ForbiddenException(
        'Quản trị viên hệ thống không được tạo hoặc quản lý dữ liệu chi tiết gia phả',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const genealogy = await tx.genealogy.create({
        data: {
          createdById: userId,
          name: dto.name.trim(),
          surname: dto.surname?.trim() || null,
          description: dto.description?.trim() || null,
          originPlace: dto.originPlace?.trim() || null,
        },
      });

      await tx.genealogyMembership.create({
        data: {
          userId,
          reviewedById: userId,
          reviewedAt: new Date(),
          genealogyId: genealogy.id,
          role: MembershipRole.ADMIN,
          status: MembershipStatus.APPROVED,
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
          memberships: {
            where: { userId },
            select: { id: true, role: true, status: true },
          },
          _count: {
            select: {
              persons: { where: { deletedAt: null } },
              marriages: { where: { deletedAt: null } },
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
        _count: {
          select: {
            persons: { where: { deletedAt: null } },
            marriages: { where: { deletedAt: null } },
            parentChildren: { where: { deletedAt: null } },
            memberships: { where: { status: MembershipStatus.PENDING } },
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

    return this.prisma.genealogy.update({
      where: { id: genealogyId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.surname !== undefined ? { surname: dto.surname.trim() || null } : {}),
        ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
        ...(dto.originPlace !== undefined ? { originPlace: dto.originPlace.trim() || null } : {}),
      },
    });
  }

  async remove(userId: string, genealogyId: string) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.genealogy.findFirst({
      where: { deletedAt: null, id: genealogyId },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy sổ gia phả');

    await this.prisma.genealogy.update({
      where: { id: genealogyId },
      data: { deletedAt: new Date() },
    });
    return { deleted: true, id: genealogyId };
  }

  async addPerson(userId: string, genealogyId: string, dto: AddGenealogyPersonDto) {
    const trimmedName = dto.fullName?.trim();
    if (!trimmedName) {
      throw new BadRequestException('Vui lòng nhập họ và tên tộc nhân');
    }

    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const genealogy = await this.prisma.genealogy.findFirst({
      select: { id: true },
      where: { deletedAt: null, id: genealogyId },
    });
    if (!genealogy) throw new NotFoundException('Không tìm thấy sổ gia phả');

    if (dto.positionType === MemberPositionType.CHILD && !dto.parentId) {
      throw new BadRequestException(
        'Vui lòng chọn Cha hoặc Mẹ để xác định vị trí của người con trên cây gia phả',
      );
    }
    if (dto.positionType === MemberPositionType.SPOUSE && !dto.spouseId) {
      throw new BadRequestException(
        'Vui lòng chọn người phối ngẫu (Vợ/Chồng) đang có trong sổ gia phả',
      );
    }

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

        if (resolvedGeneration === null && anchorSpouseProfile.generationIndex !== null) {
          resolvedGeneration = anchorSpouseProfile.generationIndex;
        }
        resolvedIsPatrilineal = false;
        resolvedIsPrimaryAncestor = false;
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
        include: { person: true },
        data: {
          genealogyId,
          personId: person.id,
          notes: dto.notes?.trim() || null,
          generationIndex: resolvedGeneration,
          isPatrilineal: resolvedIsPatrilineal,
          localName: dto.localName?.trim() || null,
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
    const canManage = membership.role === MembershipRole.ADMIN;

    const gp = await this.prisma.genealogyPerson.findFirst({
      include: { person: true },
      where: { personId, genealogyId, deletedAt: null },
    });
    if (!gp || !gp.person || gp.person.deletedAt) {
      throw new NotFoundException('Không tìm thấy tộc nhân trong sổ gia phả này');
    }

    if (!isVisibilityAllowed(gp.privacyLevel, canManage)) {
      throw new ForbiddenException('Bạn không có quyền xem hồ sơ tộc nhân này');
    }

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
      canEdit: canManage,
      person: sanitizeLivingPerson(gp.person, canManage, false),
      siblings: siblingEdges.map((s) => ({
        id: s.id,
        siblingType: s.siblingType,
        sibling: s.personAId === personId ? s.personB : s.personA,
      })),
      children: childEdges.map((r) => ({
        id: r.id,
        notes: r.notes,
        source: r.source,
        birthOrder: r.birthOrder,
        marriageId: r.marriageId,
        relationType: r.relationType,
        child: sanitizeLivingPerson(r.child, canManage, false),
      })),
      parents: parentEdges.map((r) => ({
        id: r.id,
        notes: r.notes,
        source: r.source,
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
          notes: m.notes,
          source: m.source,
          status: m.status,
          endYear: m.endYear,
          startYear: m.startYear,
          marriageOrderA: m.marriageOrderA,
          marriageOrderB: m.marriageOrderB,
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
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.genealogyPerson.findFirst({
      include: { person: true },
      where: { personId, genealogyId, deletedAt: null },
    });
    if (!existing || existing.person.deletedAt) {
      throw new NotFoundException('Không tìm thấy tộc nhân trong sổ gia phả này');
    }

    const {
      localName,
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
        include: { person: true },
        where: { id: existing.id },
        data: {
          ...(localName !== undefined ? { localName: localName?.trim() || null } : {}),
          ...(generationIndex !== undefined ? { generationIndex } : {}),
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
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.genealogyPerson.findFirst({
      where: { personId, genealogyId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Tộc nhân không tồn tại trong sổ gia phả này');

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.genealogyPerson.update({
        data: { deletedAt: now },
        where: { id: existing.id },
      });
      await tx.parentChildRelationship.updateMany({
        data: { deletedAt: now },
        where: {
          genealogyId,
          deletedAt: null,
          OR: [{ parentId: personId }, { childId: personId }],
        },
      });
      await tx.marriage.updateMany({
        data: { deletedAt: now },
        where: {
          genealogyId,
          deletedAt: null,
          OR: [{ personAId: personId }, { personBId: personId }],
        },
      });
      await tx.siblingRelationship.updateMany({
        data: { deletedAt: now },
        where: {
          genealogyId,
          deletedAt: null,
          OR: [{ personAId: personId }, { personBId: personId }],
        },
      });
    });

    return { personId, removed: true };
  }

  async listPersons(
    userId: string,
    genealogyId: string,
    pagination: PaginationParams,
    filters?: { search?: string; generationIndex?: number },
  ) {
    const membership = await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const canManage = membership.role === MembershipRole.ADMIN;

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
        include: { person: true },
        orderBy: [{ generationIndex: 'asc' }, { birthOrderInFamily: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.genealogyPerson.count({ where }),
    ]);

    const items = rawItems
      .filter((gp) => isVisibilityAllowed(gp.privacyLevel, canManage))
      .map((gp) => ({
        ...gp,
        person: sanitizeLivingPerson(gp.person, canManage, false),
      }));

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  // ============================================================
  // MARRIAGES (ADMIN DIRECT CRUD)
  // ============================================================

  async createMarriage(userId: string, genealogyId: string, dto: CreateMarriageDto) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const anchorA = await this.prisma.genealogyPerson.findFirst({
      where: { genealogyId, deletedAt: null, personId: dto.personAId },
      include: { person: { select: { id: true, gender: true } } },
    });
    if (!anchorA) {
      throw new BadRequestException('Thành viên gốc không thuộc sổ gia phả này');
    }

    if (!dto.personBId && !dto.spouseName?.trim()) {
      throw new BadRequestException('Vui lòng nhập họ tên người phối ngẫu');
    }

    return this.prisma.$transaction(async (tx) => {
      let personBId = dto.personBId;
      if (!personBId) {
        const createdSpouse = await tx.person.create({
          data: {
            fullName: dto.spouseName!.trim(),
            birthYear: dto.spouseBirthYear ?? null,
            gender:
              dto.spouseGender ??
              (anchorA.person.gender === Gender.MALE
                ? Gender.FEMALE
                : anchorA.person.gender === Gender.FEMALE
                  ? Gender.MALE
                  : Gender.UNKNOWN),
            birthDatePrecision: dto.spouseBirthYear ? 'YEAR' : 'UNKNOWN',
            verificationStatus: VerificationStatus.CONFIRMED,
          },
        });
        await tx.genealogyPerson.create({
          data: {
            genealogyId,
            isPatrilineal: false,
            isPrimaryAncestor: false,
            personId: createdSpouse.id,
            generationIndex: anchorA.generationIndex,
            verificationStatus: VerificationStatus.CONFIRMED,
          },
        });
        personBId = createdSpouse.id;
      } else {
        if (dto.personAId === personBId) {
          throw new BadRequestException('Không thể tạo quan hệ hôn nhân với chính mình');
        }
        const gpCount = await tx.genealogyPerson.count({
          where: {
            genealogyId,
            deletedAt: null,
            personId: { in: [dto.personAId, personBId] },
          },
        });
        if (gpCount < 2) {
          throw new BadRequestException('Cả hai vợ/chồng phải thuộc sổ gia phả này');
        }
        const duplicate = await tx.marriage.findFirst({
          where: {
            genealogyId,
            deletedAt: null,
            OR: [
              { personAId: dto.personAId, personBId },
              { personAId: personBId, personBId: dto.personAId },
            ],
          },
        });
        if (duplicate) {
          throw new ConflictException('Quan hệ hôn nhân giữa hai người này đã tồn tại');
        }
      }

      return tx.marriage.create({
        include: {
          personA: { select: { id: true, gender: true, fullName: true } },
          personB: { select: { id: true, gender: true, fullName: true } },
        },
        data: {
          personBId,
          genealogyId,
          createdById: userId,
          approvedById: userId,
          approvedAt: new Date(),
          personAId: dto.personAId,
          endYear: dto.endYear ?? null,
          notes: dto.notes?.trim() || null,
          startYear: dto.startYear ?? null,
          source: dto.source?.trim() || null,
          marriageOrderA: dto.marriageOrderA ?? null,
          marriageOrderB: dto.marriageOrderB ?? null,
          endDateText: dto.endDateText?.trim() || null,
          status: dto.status ?? MarriageStatus.CURRENT,
          startDateText: dto.startDateText?.trim() || null,
          verificationStatus: VerificationStatus.CONFIRMED,
          endDatePrecision: dto.endYear ? 'YEAR' : 'UNKNOWN',
          startDatePrecision: dto.startYear ? 'YEAR' : 'UNKNOWN',
        },
      });
    });
  }

  async updateMarriage(
    userId: string,
    genealogyId: string,
    marriageId: string,
    dto: UpdateMarriageDto,
  ) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.marriage.findFirst({
      where: { genealogyId, id: marriageId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy quan hệ hôn nhân');

    return this.prisma.marriage.update({
      where: { id: marriageId },
      include: {
        personA: { select: { id: true, gender: true, fullName: true } },
        personB: { select: { id: true, gender: true, fullName: true } },
      },
      data: {
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.marriageOrderA !== undefined ? { marriageOrderA: dto.marriageOrderA } : {}),
        ...(dto.marriageOrderB !== undefined ? { marriageOrderB: dto.marriageOrderB } : {}),
        ...(dto.startYear !== undefined
          ? { startYear: dto.startYear, startDatePrecision: dto.startYear ? 'YEAR' : 'UNKNOWN' }
          : {}),
        ...(dto.startDateText !== undefined ? { startDateText: dto.startDateText } : {}),
        ...(dto.endYear !== undefined
          ? { endYear: dto.endYear, endDatePrecision: dto.endYear ? 'YEAR' : 'UNKNOWN' }
          : {}),
        ...(dto.endDateText !== undefined ? { endDateText: dto.endDateText } : {}),
        ...(dto.source !== undefined ? { source: dto.source } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
      },
    });
  }

  async deleteMarriage(userId: string, genealogyId: string, marriageId: string) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.marriage.findFirst({
      where: { genealogyId, id: marriageId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy quan hệ hôn nhân');

    await this.prisma.$transaction(async (tx) => {
      await tx.parentChildRelationship.updateMany({
        data: { marriageId: null },
        where: { marriageId, genealogyId, deletedAt: null },
      });
      await tx.marriage.update({
        where: { id: marriageId },
        data: { deletedAt: new Date() },
      });
    });

    return { deleted: true, id: marriageId };
  }

  // ============================================================
  // PARENT-CHILD RELATIONSHIPS (ADMIN DIRECT CRUD)
  // ============================================================

  async createParentChild(userId: string, genealogyId: string, dto: CreateParentChildDto) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const hasNewPerson = Boolean(dto.newPersonName?.trim());
    if (!dto.parentId && !hasNewPerson) {
      throw new BadRequestException('Vui lòng nhập thông tin cha/mẹ');
    }
    if (!dto.childId && !hasNewPerson) {
      throw new BadRequestException('Vui lòng nhập thông tin con');
    }
    if (dto.parentId && dto.childId && dto.parentId === dto.childId) {
      throw new BadRequestException('Một người không thể là cha/mẹ của chính mình');
    }

    return this.prisma.$transaction(async (tx) => {
      let parentId = dto.parentId;
      let childId = dto.childId;
      let parentGender: Gender = Gender.UNKNOWN;

      if (!childId && parentId) {
        const parentProfile = await tx.genealogyPerson.findFirst({
          where: { genealogyId, deletedAt: null, personId: parentId },
          include: { person: { select: { id: true, gender: true } } },
        });
        if (!parentProfile) {
          throw new BadRequestException('Cha/mẹ không thuộc sổ gia phả này');
        }
        parentGender = parentProfile.person.gender;
        const createdChild = await tx.person.create({
          data: {
            fullName: dto.newPersonName!.trim(),
            birthYear: dto.newPersonBirthYear ?? null,
            gender: dto.newPersonGender ?? Gender.UNKNOWN,
            birthDatePrecision: dto.newPersonBirthYear ? 'YEAR' : 'UNKNOWN',
            verificationStatus: VerificationStatus.CONFIRMED,
          },
        });
        await tx.genealogyPerson.create({
          data: {
            genealogyId,
            isPrimaryAncestor: false,
            personId: createdChild.id,
            isPatrilineal: parentProfile.isPatrilineal,
            birthOrderInFamily: dto.birthOrder ?? null,
            verificationStatus: VerificationStatus.CONFIRMED,
            generationIndex:
              parentProfile.generationIndex != null ? parentProfile.generationIndex + 1 : null,
          },
        });
        childId = createdChild.id;
      } else if (!parentId && childId) {
        const childProfile = await tx.genealogyPerson.findFirst({
          where: { genealogyId, deletedAt: null, personId: childId },
          include: { person: { select: { id: true, gender: true } } },
        });
        if (!childProfile) {
          throw new BadRequestException('Người con không thuộc sổ gia phả này');
        }
        parentGender = dto.newPersonGender ?? Gender.UNKNOWN;
        const createdParent = await tx.person.create({
          data: {
            gender: parentGender,
            fullName: dto.newPersonName!.trim(),
            birthYear: dto.newPersonBirthYear ?? null,
            birthDatePrecision: dto.newPersonBirthYear ? 'YEAR' : 'UNKNOWN',
            verificationStatus: VerificationStatus.CONFIRMED,
          },
        });
        await tx.genealogyPerson.create({
          data: {
            genealogyId,
            isPatrilineal: true,
            isPrimaryAncestor: false,
            personId: createdParent.id,
            verificationStatus: VerificationStatus.CONFIRMED,
            generationIndex:
              childProfile.generationIndex != null
                ? Math.max(1, childProfile.generationIndex - 1)
                : null,
          },
        });
        parentId = createdParent.id;
      } else if (parentId && childId) {
        const gpRows = await tx.genealogyPerson.findMany({
          include: { person: { select: { id: true, gender: true } } },
          where: { genealogyId, deletedAt: null, personId: { in: [parentId, childId] } },
        });
        if (gpRows.length < 2) {
          throw new BadRequestException('Cha/mẹ và con đều phải thuộc sổ gia phả này');
        }
        const hasCycle = await this.wouldCreateParentChildCycle(genealogyId, parentId, childId);
        if (hasCycle) {
          throw new BadRequestException(
            'Quan hệ huyết thống này sẽ tạo vòng lặp không hợp lệ trên cây gia phả',
          );
        }
        parentGender = gpRows.find((r) => r.personId === parentId)!.person.gender;
      } else {
        throw new BadRequestException('Thiếu thông tin người liên kết');
      }

      if (dto.marriageId) {
        const m = await tx.marriage.findFirst({
          where: { genealogyId, deletedAt: null, id: dto.marriageId },
        });
        if (!m || (m.personAId !== parentId && m.personBId !== parentId)) {
          throw new BadRequestException('Cuộc hôn nhân đã chọn không thuộc về cha/mẹ này');
        }
      }

      const relationType = dto.relationType ?? inferParentChildType(parentGender);
      const existing = await tx.parentChildRelationship.findFirst({
        where: {
          genealogyId,
          relationType,
          deletedAt: null,
          childId: childId!,
          parentId: parentId!,
        },
      });
      if (existing) {
        throw new ConflictException('Quan hệ cha/mẹ – con này đã tồn tại');
      }

      return tx.parentChildRelationship.create({
        include: {
          child: { select: { id: true, gender: true, fullName: true } },
          parent: { select: { id: true, gender: true, fullName: true } },
        },
        data: {
          genealogyId,
          relationType,
          createdById: userId,
          approvedById: userId,
          childId: childId!,
          approvedAt: new Date(),
          parentId: parentId!,
          notes: dto.notes?.trim() || null,
          birthOrder: dto.birthOrder ?? null,
          marriageId: dto.marriageId ?? null,
          source: dto.source?.trim() || null,
          status: VerificationStatus.CONFIRMED,
        },
      });
    });
  }

  async updateParentChild(
    userId: string,
    genealogyId: string,
    relationshipId: string,
    dto: UpdateParentChildDto,
  ) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.parentChildRelationship.findFirst({
      where: { genealogyId, deletedAt: null, id: relationshipId },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy quan hệ huyết thống');

    if (typeof dto.marriageId === 'string' && dto.marriageId) {
      const m = await this.prisma.marriage.findFirst({
        where: { genealogyId, deletedAt: null, id: dto.marriageId },
      });
      if (!m || (m.personAId !== existing.parentId && m.personBId !== existing.parentId)) {
        throw new BadRequestException('Cuộc hôn nhân đã chọn không thuộc về cha/mẹ này');
      }
    }

    return this.prisma.parentChildRelationship.update({
      where: { id: relationshipId },
      include: {
        child: { select: { id: true, gender: true, fullName: true } },
        parent: { select: { id: true, gender: true, fullName: true } },
      },
      data: {
        ...(dto.marriageId !== undefined ? { marriageId: dto.marriageId } : {}),
        ...(dto.relationType !== undefined ? { relationType: dto.relationType } : {}),
        ...(dto.birthOrder !== undefined ? { birthOrder: dto.birthOrder } : {}),
        ...(dto.source !== undefined ? { source: dto.source } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
      },
    });
  }

  async deleteParentChild(userId: string, genealogyId: string, relationshipId: string) {
    await this.membershipsService.assertCanManageGenealogy(userId, genealogyId);

    const existing = await this.prisma.parentChildRelationship.findFirst({
      where: { genealogyId, deletedAt: null, id: relationshipId },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy quan hệ huyết thống');

    await this.prisma.parentChildRelationship.update({
      where: { id: relationshipId },
      data: { deletedAt: new Date() },
    });

    return { deleted: true, id: relationshipId };
  }
}
