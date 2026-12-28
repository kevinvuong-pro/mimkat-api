import {
  Optional,
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';

import {
  Prisma,
  ApprovalStatus,
  MarriageStatus,
  MembershipRole,
  ParentChildType,
  ApprovalActionType,
  VerificationStatus,
} from '@/generated/prisma/client';
import {
  CreateApprovalRequestDto,
  ReviewApprovalRequestDto,
  UpdateApprovalRequestDto,
} from '@/approvals/dto/approval.dto';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

const VALID_GENDERS = ['MALE', 'FEMALE', 'OTHER', 'UNKNOWN'] as const;
const VALID_LIVING_STATUSES = ['ALIVE', 'DECEASED', 'UNKNOWN'] as const;

function parseNullableString(
  data: Record<string, unknown>,
  key: string,
): null | string | undefined {
  if (!(key in data)) return undefined;
  const val = data[key];
  if (val === null || val === '') return null;
  return typeof val === 'string' ? val.trim() || null : undefined;
}

function parseNullableNumber(
  data: Record<string, unknown>,
  key: string,
): null | number | undefined {
  if (!(key in data)) return undefined;
  const val = data[key];
  if (val === null || val === '') return null;
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    @Optional() private readonly membershipsService?: MembershipsService,
  ) {}

  private async wouldCreateParentChildCycle(
    tx: Prisma.TransactionClient,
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
      const children = await tx.parentChildRelationship.findMany({
        select: { childId: true },
        where: { genealogyId, parentId: curr, deletedAt: null },
      });
      for (const c of children) {
        if (!visited.has(c.childId)) queue.push(c.childId);
      }
    }
    return false;
  }

  private async applyApprovedMutation(
    tx: Prisma.TransactionClient,
    reviewerId: string,
    req: {
      id: string;
      entityType: string;
      requesterId: string;
      entityId: null | string;
      genealogyId: null | string;
      actionType: ApprovalActionType;
      proposedData: Prisma.JsonValue;
    },
  ): Promise<null | string> {
    const data = (
      req.proposedData && typeof req.proposedData === 'object' && !Array.isArray(req.proposedData)
        ? req.proposedData
        : {}
    ) as Record<string, unknown>;

    if (req.entityType === 'Person' && req.genealogyId) {
      if (req.actionType === ApprovalActionType.CREATE) {
        const created = await tx.person.create({
          data: {
            genealogyId: req.genealogyId,
            verificationStatus: VerificationStatus.CONFIRMED,
            notes: parseNullableString(data, 'notes') ?? null,
            hometown: parseNullableString(data, 'hometown') ?? null,
            biography: parseNullableString(data, 'biography') ?? null,
            birthYear: parseNullableNumber(data, 'birthYear') ?? null,
            deathYear: parseNullableNumber(data, 'deathYear') ?? null,
            birthPlace: parseNullableString(data, 'birthPlace') ?? null,
            commonName: parseNullableString(data, 'commonName') ?? null,
            occupation: parseNullableString(data, 'occupation') ?? null,
            burialPlace: parseNullableString(data, 'burialPlace') ?? null,
            courtesyName: parseNullableString(data, 'courtesyName') ?? null,
            generationIndex: parseNullableNumber(data, 'generationIndex') ?? null,
            birthOrderInFamily: parseNullableNumber(data, 'birthOrderInFamily') ?? null,
            fullName:
              typeof data.fullName === 'string' && data.fullName.trim()
                ? data.fullName.trim()
                : 'Chưa rõ tên',
            gender:
              typeof data.gender === 'string' &&
              (VALID_GENDERS as readonly string[]).includes(data.gender)
                ? (data.gender as (typeof VALID_GENDERS)[number])
                : 'UNKNOWN',
            livingStatus:
              typeof data.livingStatus === 'string' &&
              (VALID_LIVING_STATUSES as readonly string[]).includes(data.livingStatus)
                ? (data.livingStatus as (typeof VALID_LIVING_STATUSES)[number])
                : 'UNKNOWN',
          },
        });
        return created.id;
      }

      if (req.actionType === ApprovalActionType.UPDATE && req.entityId) {
        const target = await tx.person.findFirst({
          select: { id: true },
          where: { deletedAt: null, id: req.entityId, genealogyId: req.genealogyId },
        });
        if (!target) {
          throw new ForbiddenException('Hồ sơ tộc nhân không thuộc sổ gia phả này');
        }

        const updateFields: Prisma.PersonUpdateInput = {};
        if (typeof data.fullName === 'string' && data.fullName.trim()) {
          updateFields.fullName = data.fullName.trim();
        }
        const stringFields = [
          'commonName',
          'courtesyName',
          'biography',
          'hometown',
          'birthPlace',
          'burialPlace',
          'occupation',
          'notes',
          'historicalNotes',
        ] as const;
        for (const key of stringFields) {
          const parsed = parseNullableString(data, key);
          if (parsed !== undefined) {
            updateFields[key] = parsed;
          }
        }
        const numberFields = [
          'birthYear',
          'birthMonth',
          'birthDay',
          'deathYear',
          'deathMonth',
          'deathDay',
          'generationIndex',
          'birthOrderInFamily',
        ] as const;
        for (const key of numberFields) {
          const parsed = parseNullableNumber(data, key);
          if (parsed !== undefined) {
            updateFields[key] = parsed;
          }
        }
        if (
          typeof data.gender === 'string' &&
          (VALID_GENDERS as readonly string[]).includes(data.gender)
        ) {
          updateFields.gender = data.gender as (typeof VALID_GENDERS)[number];
        }
        if (
          typeof data.livingStatus === 'string' &&
          (VALID_LIVING_STATUSES as readonly string[]).includes(data.livingStatus)
        ) {
          updateFields.livingStatus = data.livingStatus as (typeof VALID_LIVING_STATUSES)[number];
        }

        if (Object.keys(updateFields).length > 0) {
          await tx.person.update({ data: updateFields, where: { id: req.entityId } });
        }

        if ('birthOrderInFamily' in data) {
          const parsedOrder = parseNullableNumber(data, 'birthOrderInFamily');
          if (parsedOrder !== undefined) {
            await tx.parentChildRelationship.updateMany({
              data: { birthOrder: parsedOrder },
              where: { deletedAt: null, childId: req.entityId, genealogyId: req.genealogyId },
            });
          }
        }
        return req.entityId;
      }

      if (req.actionType === ApprovalActionType.DELETE && req.entityId) {
        const target = await tx.person.findFirst({
          select: { id: true },
          where: { deletedAt: null, id: req.entityId, genealogyId: req.genealogyId },
        });
        if (!target) {
          throw new ForbiddenException('Hồ sơ tộc nhân không thuộc sổ gia phả này');
        }
        const now = new Date();
        await tx.person.update({
          data: { deletedAt: now },
          where: { id: req.entityId },
        });
        await tx.parentChildRelationship.updateMany({
          data: { deletedAt: now },
          where: {
            deletedAt: null,
            genealogyId: req.genealogyId,
            OR: [{ parentId: req.entityId }, { childId: req.entityId }],
          },
        });
        await tx.marriage.updateMany({
          data: { deletedAt: now },
          where: {
            deletedAt: null,
            genealogyId: req.genealogyId,
            OR: [{ personAId: req.entityId }, { personBId: req.entityId }],
          },
        });
        return req.entityId;
      }
    }

    if (req.entityType === 'ParentChildRelationship' && req.genealogyId) {
      if (req.actionType === ApprovalActionType.DELETE && req.entityId) {
        const target = await tx.parentChildRelationship.findFirst({
          select: { id: true },
          where: { deletedAt: null, id: req.entityId, genealogyId: req.genealogyId },
        });
        if (!target) {
          throw new ForbiddenException(
            'Parent-child relationship does not belong to this genealogy',
          );
        }
        await tx.parentChildRelationship.update({
          where: { id: req.entityId },
          data: { deletedAt: new Date() },
        });
        return req.entityId;
      }

      if (req.actionType === ApprovalActionType.UPDATE && req.entityId) {
        const target = await tx.parentChildRelationship.findFirst({
          select: { id: true, childId: true, parentId: true },
          where: { deletedAt: null, id: req.entityId, genealogyId: req.genealogyId },
        });
        if (!target) {
          throw new ForbiddenException(
            'Parent-child relationship does not belong to this genealogy',
          );
        }
        if (typeof data.marriageId === 'string' && data.marriageId) {
          const m = await tx.marriage.findFirst({
            where: { deletedAt: null, id: data.marriageId, genealogyId: req.genealogyId },
          });
          if (!m || (m.personAId !== target.parentId && m.personBId !== target.parentId)) {
            throw new BadRequestException('Marriage does not belong to the specified parent');
          }
        }
        const parsedOrder = parseNullableNumber(data, 'birthOrder');
        const updateData: Prisma.ParentChildRelationshipUpdateInput = {
          approvedAt: new Date(),
          approvedBy: { connect: { id: reviewerId } },
          ...(parsedOrder !== undefined ? { birthOrder: parsedOrder } : {}),
          ...(parseNullableString(data, 'notes') !== undefined
            ? { notes: parseNullableString(data, 'notes') }
            : {}),
          ...(parseNullableString(data, 'source') !== undefined
            ? { source: parseNullableString(data, 'source') }
            : {}),
          ...(typeof data.relationType === 'string'
            ? { relationType: data.relationType as ParentChildType }
            : {}),
        };
        if (data.marriageId === null || data.marriageId === '') {
          updateData.marriage = { disconnect: true };
        } else if (typeof data.marriageId === 'string') {
          updateData.marriage = { connect: { id: data.marriageId } };
        }
        await tx.parentChildRelationship.update({
          data: updateData,
          where: { id: req.entityId },
        });
        if (parsedOrder !== undefined) {
          await tx.person.update({
            where: { id: target.childId },
            data: { birthOrderInFamily: parsedOrder },
          });
        }
        return req.entityId;
      }

      if (
        req.actionType === ApprovalActionType.CREATE &&
        ((typeof data.parentId === 'string' && typeof data.childId === 'string') ||
          (typeof data.newPersonName === 'string' &&
            data.newPersonName.trim() &&
            (typeof data.parentId === 'string' || typeof data.childId === 'string')))
      ) {
        let parentId = typeof data.parentId === 'string' ? data.parentId : '';
        let childId = typeof data.childId === 'string' ? data.childId : '';

        if (!childId && parentId && typeof data.newPersonName === 'string') {
          const parent = await tx.person.findFirst({
            select: { isPatrilineal: true, generationIndex: true },
            where: { id: parentId, deletedAt: null, genealogyId: req.genealogyId },
          });
          if (!parent) {
            throw new BadRequestException('Parent does not belong to this genealogy');
          }
          const createdChild = await tx.person.create({
            data: {
              isPrimaryAncestor: false,
              genealogyId: req.genealogyId,
              fullName: data.newPersonName.trim(),
              isPatrilineal: parent.isPatrilineal,
              verificationStatus: VerificationStatus.CONFIRMED,
              birthYear: parseNullableNumber(data, 'newPersonBirthYear') ?? null,
              birthOrderInFamily: parseNullableNumber(data, 'birthOrder') ?? null,
              generationIndex: parent.generationIndex != null ? parent.generationIndex + 1 : null,
              gender:
                typeof data.newPersonGender === 'string' &&
                (VALID_GENDERS as readonly string[]).includes(data.newPersonGender)
                  ? (data.newPersonGender as (typeof VALID_GENDERS)[number])
                  : 'UNKNOWN',
            },
          });
          childId = createdChild.id;
        } else if (!parentId && childId && typeof data.newPersonName === 'string') {
          const child = await tx.person.findFirst({
            select: { generationIndex: true },
            where: { id: childId, deletedAt: null, genealogyId: req.genealogyId },
          });
          if (!child) {
            throw new BadRequestException('Child does not belong to this genealogy');
          }
          const createdParent = await tx.person.create({
            data: {
              isPatrilineal: true,
              isPrimaryAncestor: false,
              genealogyId: req.genealogyId,
              fullName: data.newPersonName.trim(),
              verificationStatus: VerificationStatus.CONFIRMED,
              birthYear: parseNullableNumber(data, 'newPersonBirthYear') ?? null,
              generationIndex:
                child.generationIndex != null ? Math.max(1, child.generationIndex - 1) : null,
              gender:
                typeof data.newPersonGender === 'string' &&
                (VALID_GENDERS as readonly string[]).includes(data.newPersonGender)
                  ? (data.newPersonGender as (typeof VALID_GENDERS)[number])
                  : 'UNKNOWN',
            },
          });
          parentId = createdParent.id;
        } else {
          if (parentId === childId) {
            throw new BadRequestException('A person cannot be their own parent');
          }
          const count = await tx.person.count({
            where: {
              deletedAt: null,
              genealogyId: req.genealogyId,
              id: { in: [parentId, childId] },
            },
          });
          if (count < 2) {
            throw new BadRequestException('Both parent and child must belong to this genealogy');
          }
          const hasCycle = await this.wouldCreateParentChildCycle(
            tx,
            req.genealogyId,
            parentId,
            childId,
          );
          if (hasCycle) {
            throw new BadRequestException('Approved relationship would create a cycle');
          }
        }

        const marriageId =
          typeof data.marriageId === 'string' && data.marriageId ? data.marriageId : null;
        if (marriageId) {
          const m = await tx.marriage.findFirst({
            where: { id: marriageId, deletedAt: null, genealogyId: req.genealogyId },
          });
          if (!m || (m.personAId !== parentId && m.personBId !== parentId)) {
            throw new BadRequestException('Marriage does not belong to the specified parent');
          }
        }
        const relationType =
          typeof data.relationType === 'string'
            ? (data.relationType as ParentChildType)
            : ParentChildType.UNKNOWN_PARENT;

        const created = await tx.parentChildRelationship.create({
          data: {
            childId,
            parentId,
            marriageId,
            relationType,
            approvedAt: new Date(),
            approvedById: reviewerId,
            createdById: req.requesterId,
            genealogyId: req.genealogyId,
            status: VerificationStatus.CONFIRMED,
            notes: parseNullableString(data, 'notes') ?? null,
            source: parseNullableString(data, 'source') ?? null,
            birthOrder: parseNullableNumber(data, 'birthOrder') ?? null,
          },
        });
        return created.id;
      }
    }

    if (req.entityType === 'Marriage' && req.genealogyId) {
      if (req.actionType === ApprovalActionType.DELETE && req.entityId) {
        const target = await tx.marriage.findFirst({
          select: { id: true },
          where: { deletedAt: null, id: req.entityId, genealogyId: req.genealogyId },
        });
        if (!target) {
          throw new ForbiddenException('Marriage does not belong to this genealogy');
        }
        await tx.parentChildRelationship.updateMany({
          data: { marriageId: null },
          where: { deletedAt: null, marriageId: req.entityId, genealogyId: req.genealogyId },
        });
        await tx.marriage.update({
          where: { id: req.entityId },
          data: { deletedAt: new Date() },
        });
        return req.entityId;
      }
      if (req.actionType === ApprovalActionType.UPDATE && req.entityId) {
        const target = await tx.marriage.findFirst({
          select: { id: true },
          where: { deletedAt: null, id: req.entityId, genealogyId: req.genealogyId },
        });
        if (!target) {
          throw new ForbiddenException('Marriage does not belong to this genealogy');
        }
        await tx.marriage.update({
          where: { id: req.entityId },
          data: {
            approvedAt: new Date(),
            approvedById: reviewerId,
            ...(typeof data.status === 'string' ? { status: data.status as MarriageStatus } : {}),
            ...(parseNullableNumber(data, 'startYear') !== undefined
              ? { startYear: parseNullableNumber(data, 'startYear') }
              : {}),
            ...(parseNullableNumber(data, 'endYear') !== undefined
              ? { endYear: parseNullableNumber(data, 'endYear') }
              : {}),
            ...(parseNullableNumber(data, 'marriageOrderA') !== undefined
              ? { marriageOrderA: parseNullableNumber(data, 'marriageOrderA') }
              : {}),
            ...(parseNullableNumber(data, 'marriageOrderB') !== undefined
              ? { marriageOrderB: parseNullableNumber(data, 'marriageOrderB') }
              : {}),
            ...(parseNullableString(data, 'notes') !== undefined
              ? { notes: parseNullableString(data, 'notes') }
              : {}),
            ...(parseNullableString(data, 'source') !== undefined
              ? { source: parseNullableString(data, 'source') }
              : {}),
          },
        });
        return req.entityId;
      }
      if (
        req.actionType === ApprovalActionType.CREATE &&
        typeof data.personAId === 'string' &&
        (typeof data.personBId === 'string' ||
          (typeof data.spouseName === 'string' && data.spouseName.trim()))
      ) {
        let personBId = typeof data.personBId === 'string' ? data.personBId : '';
        if (!personBId && typeof data.spouseName === 'string') {
          const anchorA = await tx.person.findFirst({
            select: { generationIndex: true },
            where: { deletedAt: null, id: data.personAId, genealogyId: req.genealogyId },
          });
          if (!anchorA) {
            throw new BadRequestException('Anchor spouse does not belong to this genealogy');
          }
          const createdSpouse = await tx.person.create({
            data: {
              isPatrilineal: false,
              isPrimaryAncestor: false,
              genealogyId: req.genealogyId,
              fullName: data.spouseName.trim(),
              generationIndex: anchorA.generationIndex,
              verificationStatus: VerificationStatus.CONFIRMED,
              birthYear: parseNullableNumber(data, 'spouseBirthYear') ?? null,
              gender:
                typeof data.spouseGender === 'string' &&
                (VALID_GENDERS as readonly string[]).includes(data.spouseGender)
                  ? (data.spouseGender as (typeof VALID_GENDERS)[number])
                  : 'UNKNOWN',
            },
          });
          personBId = createdSpouse.id;
        } else {
          if (data.personAId === personBId) {
            throw new BadRequestException('A person cannot marry themselves');
          }
          const count = await tx.person.count({
            where: {
              deletedAt: null,
              genealogyId: req.genealogyId,
              id: { in: [data.personAId, personBId] },
            },
          });
          if (count < 2) {
            throw new BadRequestException('Both spouses must belong to this genealogy');
          }
        }
        const created = await tx.marriage.create({
          data: {
            personBId,
            approvedAt: new Date(),
            approvedById: reviewerId,
            personAId: data.personAId,
            createdById: req.requesterId,
            genealogyId: req.genealogyId,
            verificationStatus: VerificationStatus.CONFIRMED,
            notes: parseNullableString(data, 'notes') ?? null,
            source: parseNullableString(data, 'source') ?? null,
            endYear: parseNullableNumber(data, 'endYear') ?? null,
            startYear: parseNullableNumber(data, 'startYear') ?? null,
            marriageOrderA: parseNullableNumber(data, 'marriageOrderA') ?? null,
            marriageOrderB: parseNullableNumber(data, 'marriageOrderB') ?? null,
            status:
              typeof data.status === 'string'
                ? (data.status as MarriageStatus)
                : MarriageStatus.UNKNOWN,
          },
        });
        return created.id;
      }
    }

    return req.entityId;
  }

  async createRequest(userId: string, dto: CreateApprovalRequestDto) {
    if (!dto.genealogyId) {
      throw new BadRequestException('genealogyId is required when creating an approval request');
    }
    if (this.membershipsService) {
      await this.membershipsService.assertCanReadGenealogy(userId, dto.genealogyId);
    }

    if (
      (dto.actionType === ApprovalActionType.UPDATE ||
        dto.actionType === ApprovalActionType.DELETE) &&
      !dto.entityId
    ) {
      throw new BadRequestException(
        'entityId is required when proposing an UPDATE or DELETE request',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const request = await tx.approvalRequest.create({
        data: {
          requesterId: userId,
          actionType: dto.actionType,
          entityType: dto.entityType,
          reason: dto.reason ?? null,
          entityId: dto.entityId ?? null,
          status: ApprovalStatus.PENDING,
          genealogyId: dto.genealogyId ?? null,
          proposedData: dto.proposedData as Prisma.InputJsonValue,
          beforeSnapshot: dto.beforeSnapshot
            ? (dto.beforeSnapshot as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        },
      });

      await tx.approvalHistory.create({
        data: {
          actorId: userId,
          fromStatus: null,
          requestId: request.id,
          toStatus: ApprovalStatus.PENDING,
          note: dto.reason ?? 'Created approval request',
        },
      });

      const clanAdminMemberships =
        (await tx.genealogyMembership?.findMany({
          select: { userId: true },
          where: {
            status: 'APPROVED',
            userId: { not: userId },
            role: MembershipRole.ADMIN,
            genealogyId: dto.genealogyId,
          },
        })) ?? [];

      const notifiedUserIds = new Set(clanAdminMemberships.map((m) => m.userId));
      for (const reviewerId of notifiedUserIds) {
        await tx.notification.create({
          data: {
            actorId: userId,
            url: '/approvals',
            userId: reviewerId,
            type: 'APPROVAL_REQUESTED',
            title: `Yêu cầu phê duyệt mới (${dto.entityType})`,
            body: dto.reason ?? `Đề xuất ${dto.actionType} trên ${dto.entityType}`,
          },
        });
      }

      return request;
    });
  }

  private canActorReviewRequest(
    managedScopes: Array<{ genealogyId: string; role: MembershipRole }>,
    req: { genealogyId: null | string },
  ): boolean {
    if (!req.genealogyId) return false;
    return managedScopes.some(
      (s) => s.genealogyId === req.genealogyId && s.role === MembershipRole.ADMIN,
    );
  }

  async list(
    userId: string,
    pagination: PaginationParams,
    filters: { mineOnly?: boolean; genealogyId?: string; status?: ApprovalStatus },
  ) {
    const managedScopes = this.membershipsService
      ? await this.membershipsService.getManagedGenealogyScopes(userId)
      : [];

    const managedGenealogyIds = managedScopes.map((s) => s.genealogyId);
    const isRegularUser = managedGenealogyIds.length === 0;

    const andClauses: Prisma.ApprovalRequestWhereInput[] = [];
    if (filters.status) andClauses.push({ status: filters.status });
    if (filters.genealogyId) andClauses.push({ genealogyId: filters.genealogyId });

    if (filters.mineOnly || isRegularUser) {
      andClauses.push({ requesterId: userId });
    } else if (filters.genealogyId) {
      // If user manages this genealogy, show all; otherwise only their own proposals
      if (!managedGenealogyIds.includes(filters.genealogyId)) {
        andClauses.push({ requesterId: userId });
      }
    } else {
      // Show proposals from managed genealogies PLUS the user's own proposals anywhere
      andClauses.push({
        OR: [{ genealogyId: { in: managedGenealogyIds } }, { requesterId: userId }],
      });
    }

    const where: Prisma.ApprovalRequestWhereInput =
      andClauses.length === 1 ? andClauses[0] : andClauses.length > 1 ? { AND: andClauses } : {};

    const [items, total] = await Promise.all([
      this.prisma.approvalRequest.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          history: { orderBy: { createdAt: 'asc' } },
          genealogy: { select: { id: true, name: true } },
          reviewer: { select: { id: true, email: true, fullName: true, username: true } },
          requester: { select: { id: true, email: true, fullName: true, username: true } },
        },
      }),
      this.prisma.approvalRequest.count({ where }),
    ]);

    const enrichedItems = items.map((req) => ({
      ...req,
      canReview:
        req.status === ApprovalStatus.PENDING &&
        (this.membershipsService
          ? this.canActorReviewRequest(managedScopes, req)
          : managedScopes.length > 0),
    }));

    return createPaginatedData(enrichedItems, total, pagination.page, pagination.limit);
  }

  async update(userId: string, requestId: string, dto: UpdateApprovalRequestDto) {
    const existing = await this.prisma.approvalRequest.findUnique({ where: { id: requestId } });
    if (!existing) throw new NotFoundException('Không tìm thấy đề xuất');
    if (existing.requesterId !== userId) {
      throw new ForbiddenException('Bạn chỉ có thể chỉnh sửa đề xuất của chính mình');
    }
    if (existing.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException('Chỉ có thể chỉnh sửa đề xuất đang chờ duyệt');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.approvalRequest.update({
        where: { id: requestId },
        data: {
          ...(dto.reason !== undefined ? { reason: dto.reason.trim() || null } : {}),
          ...(dto.proposedData !== undefined
            ? { proposedData: dto.proposedData as Prisma.InputJsonValue }
            : {}),
        },
      });
      await tx.approvalHistory.create({
        data: {
          requestId,
          actorId: userId,
          toStatus: existing.status,
          fromStatus: existing.status,
          note: dto.reason?.trim() || 'Người đề xuất đã cập nhật nội dung',
        },
      });
      return updated;
    });
  }

  async remove(userId: string, requestId: string) {
    const existing = await this.prisma.approvalRequest.findUnique({ where: { id: requestId } });
    if (!existing) throw new NotFoundException('Không tìm thấy đề xuất');
    if (existing.requesterId !== userId) {
      throw new ForbiddenException('Bạn chỉ có thể xóa đề xuất của chính mình');
    }
    if (existing.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException('Chỉ có thể xóa đề xuất đang chờ duyệt');
    }

    await this.prisma.approvalRequest.delete({ where: { id: requestId } });
    return { deleted: true, id: requestId };
  }

  async review(
    userId: string,
    requestId: string,
    decision: 'APPROVED' | 'REJECTED',
    dto: ReviewApprovalRequestDto,
  ) {
    const existing = await this.prisma.approvalRequest.findUnique({ where: { id: requestId } });
    if (!existing) throw new NotFoundException('Approval request not found');
    if (existing.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException(`Request is already ${existing.status}`);
    }
    if (this.membershipsService) {
      if (!existing.genealogyId) {
        throw new ForbiddenException('Yêu cầu không gắn với gia phả hợp lệ');
      }
      await this.membershipsService.assertCanManageGenealogy(userId, existing.genealogyId);
    }

    return this.prisma.$transaction(async (tx) => {
      let appliedEntityId = existing.entityId;
      if (decision === 'APPROVED') {
        appliedEntityId = await this.applyApprovedMutation(tx, userId, existing);
      }

      const updated = await tx.approvalRequest.update({
        where: { id: requestId },
        data: {
          status: decision,
          reviewerId: userId,
          reviewedAt: new Date(),
          entityId: appliedEntityId,
          reviewNote: dto.note ?? null,
        },
      });

      await tx.approvalHistory.create({
        data: {
          requestId,
          actorId: userId,
          toStatus: decision,
          note: dto.note ?? null,
          fromStatus: existing.status,
        },
      });

      if (existing.requesterId !== userId) {
        await tx.notification.create({
          data: {
            actorId: userId,
            url: '/approvals',
            type: 'APPROVAL_REVIEWED',
            userId: existing.requesterId,
            body: dto.note ?? existing.reason ?? null,
            title:
              decision === 'APPROVED'
                ? `Đề xuất ${existing.entityType} đã được phê duyệt`
                : `Đề xuất ${existing.entityType} đã bị từ chối`,
          },
        });
      }

      return updated;
    });
  }

  async cancel(userId: string, requestId: string) {
    const existing = await this.prisma.approvalRequest.findUnique({ where: { id: requestId } });
    if (!existing) throw new NotFoundException('Approval request not found');
    if (existing.requesterId !== userId) {
      throw new ForbiddenException('Only the requester can cancel this approval request');
    }
    if (existing.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException(`Request is already ${existing.status}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.approvalRequest.update({
        where: { id: requestId },
        data: { status: ApprovalStatus.CANCELLED },
      });
      await tx.approvalHistory.create({
        data: {
          requestId,
          actorId: userId,
          fromStatus: existing.status,
          toStatus: ApprovalStatus.CANCELLED,
        },
      });
      return updated;
    });
  }
}
