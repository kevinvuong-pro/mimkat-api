import {
  Optional,
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';

import {
  Prisma,
  SiblingType,
  ApprovalStatus,
  MarriageStatus,
  MembershipRole,
  ParentChildType,
  ApprovalActionType,
  VerificationStatus,
} from '@/generated/prisma/client';
import { RbacService } from '@/rbac/rbac.service';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { CreateApprovalRequestDto, ReviewApprovalRequestDto } from '@/approvals/dto/approval.dto';

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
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
      branchId: null | string;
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

    if (req.entityType === 'Person') {
      if (req.actionType === ApprovalActionType.CREATE) {
        const created = await tx.person.create({
          data: {
            verificationStatus: VerificationStatus.CONFIRMED,
            notes: typeof data.notes === 'string' ? data.notes : null,
            hometown: typeof data.hometown === 'string' ? data.hometown : null,
            biography: typeof data.biography === 'string' ? data.biography : null,
            birthYear: typeof data.birthYear === 'number' ? data.birthYear : null,
            deathYear: typeof data.deathYear === 'number' ? data.deathYear : null,
            commonName: typeof data.commonName === 'string' ? data.commonName : null,
            occupation: typeof data.occupation === 'string' ? data.occupation : null,
            fullName:
              typeof data.fullName === 'string' && data.fullName.trim()
                ? data.fullName.trim()
                : 'Chưa rõ tên',
            gender:
              typeof data.gender === 'string'
                ? (data.gender as 'MALE' | 'OTHER' | 'FEMALE' | 'UNKNOWN')
                : 'UNKNOWN',
          },
        });
        if (req.genealogyId) {
          await tx.genealogyPerson.upsert({
            update: { deletedAt: null },
            where: {
              genealogyId_personId: { personId: created.id, genealogyId: req.genealogyId },
            },
            create: {
              personId: created.id,
              branchId: req.branchId,
              genealogyId: req.genealogyId,
              verificationStatus: VerificationStatus.CONFIRMED,
            },
          });
        }
        return created.id;
      }

      if (req.actionType === ApprovalActionType.UPDATE && req.entityId) {
        if (req.genealogyId) {
          const gp = await tx.genealogyPerson.findFirst({
            select: { id: true },
            where: { deletedAt: null, personId: req.entityId, genealogyId: req.genealogyId },
          });
          if (!gp) {
            throw new ForbiddenException('Target person does not belong to this genealogy');
          }
        }
        const updateFields: Prisma.PersonUpdateInput = {};
        if (typeof data.fullName === 'string') updateFields.fullName = data.fullName;
        if (typeof data.commonName === 'string') updateFields.commonName = data.commonName;
        if (typeof data.courtesyName === 'string') updateFields.courtesyName = data.courtesyName;
        if (typeof data.biography === 'string') updateFields.biography = data.biography;
        if (typeof data.hometown === 'string') updateFields.hometown = data.hometown;
        if (typeof data.birthPlace === 'string') updateFields.birthPlace = data.birthPlace;
        if (typeof data.burialPlace === 'string') updateFields.burialPlace = data.burialPlace;
        if (typeof data.occupation === 'string') updateFields.occupation = data.occupation;
        if (typeof data.notes === 'string') updateFields.notes = data.notes;
        if (typeof data.birthYear === 'number') updateFields.birthYear = data.birthYear;
        if (typeof data.birthMonth === 'number') updateFields.birthMonth = data.birthMonth;
        if (typeof data.birthDay === 'number') updateFields.birthDay = data.birthDay;
        if (typeof data.deathYear === 'number') updateFields.deathYear = data.deathYear;
        if (typeof data.deathMonth === 'number') updateFields.deathMonth = data.deathMonth;
        if (typeof data.deathDay === 'number') updateFields.deathDay = data.deathDay;
        if (
          typeof data.gender === 'string' &&
          ['MALE', 'FEMALE', 'OTHER', 'UNKNOWN'].includes(data.gender)
        ) {
          updateFields.gender = data.gender as 'MALE' | 'OTHER' | 'FEMALE' | 'UNKNOWN';
        }
        if (
          typeof data.livingStatus === 'string' &&
          ['ALIVE', 'DECEASED', 'UNKNOWN'].includes(data.livingStatus)
        ) {
          updateFields.livingStatus = data.livingStatus as 'ALIVE' | 'UNKNOWN' | 'DECEASED';
        }
        await tx.person.update({ data: updateFields, where: { id: req.entityId } });
        if (
          req.genealogyId &&
          (typeof data.branchId === 'string' ||
            typeof data.generationIndex === 'number' ||
            typeof data.birthOrderInFamily === 'number')
        ) {
          await tx.genealogyPerson.updateMany({
            where: { deletedAt: null, personId: req.entityId, genealogyId: req.genealogyId },
            data: {
              ...(typeof data.branchId === 'string' && data.branchId
                ? { branchId: data.branchId }
                : {}),
              ...(typeof data.generationIndex === 'number'
                ? { generationIndex: data.generationIndex }
                : {}),
              ...(typeof data.birthOrderInFamily === 'number'
                ? { birthOrderInFamily: data.birthOrderInFamily }
                : {}),
            },
          });
        }
        return req.entityId;
      }

      if (req.actionType === ApprovalActionType.DELETE && req.entityId) {
        if (req.genealogyId) {
          const gp = await tx.genealogyPerson.findFirst({
            select: { id: true },
            where: { deletedAt: null, personId: req.entityId, genealogyId: req.genealogyId },
          });
          if (!gp) {
            throw new ForbiddenException('Target person does not belong to this genealogy');
          }
        }
        const now = new Date();
        await tx.person.update({ data: { deletedAt: now }, where: { id: req.entityId } });
        await tx.genealogyPerson.updateMany({
          data: { deletedAt: now },
          where: { deletedAt: null, personId: req.entityId },
        });
        return req.entityId;
      }
    }

    if (req.entityType === 'GenealogyPerson' && req.genealogyId) {
      const personId = typeof data.personId === 'string' ? data.personId : req.entityId;
      if (!personId) return null;

      if (req.actionType === ApprovalActionType.DELETE) {
        await tx.genealogyPerson.updateMany({
          data: { deletedAt: new Date() },
          where: { personId, deletedAt: null, genealogyId: req.genealogyId },
        });
        return personId;
      }

      const gp = await tx.genealogyPerson.upsert({
        where: { genealogyId_personId: { personId, genealogyId: req.genealogyId } },
        update: {
          deletedAt: null,
          ...(typeof data.branchId === 'string' ? { branchId: data.branchId } : {}),
          ...(typeof data.generationIndex === 'number'
            ? { generationIndex: data.generationIndex }
            : {}),
          ...(typeof data.birthOrderInFamily === 'number'
            ? { birthOrderInFamily: data.birthOrderInFamily }
            : {}),
        },
        create: {
          personId,
          genealogyId: req.genealogyId,
          verificationStatus: VerificationStatus.CONFIRMED,
          branchId: typeof data.branchId === 'string' ? data.branchId : (req.branchId ?? null),
          generationIndex: typeof data.generationIndex === 'number' ? data.generationIndex : null,
          birthOrderInFamily:
            typeof data.birthOrderInFamily === 'number' ? data.birthOrderInFamily : null,
        },
      });
      return gp.id;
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
          select: { id: true, parentId: true },
          where: { deletedAt: null, id: req.entityId, genealogyId: req.genealogyId },
        });
        if (!target) {
          throw new ForbiddenException(
            'Parent-child relationship does not belong to this genealogy',
          );
        }
        if (typeof data.marriageId === 'string') {
          const m = await tx.marriage.findFirst({
            where: { deletedAt: null, id: data.marriageId, genealogyId: req.genealogyId },
          });
          if (!m || (m.personAId !== target.parentId && m.personBId !== target.parentId)) {
            throw new BadRequestException('Marriage does not belong to the specified parent');
          }
        }
        await tx.parentChildRelationship.update({
          where: { id: req.entityId },
          data: {
            approvedAt: new Date(),
            approvedById: reviewerId,
            ...(typeof data.birthOrder === 'number' ? { birthOrder: data.birthOrder } : {}),
            ...(typeof data.marriageId === 'string' ? { marriageId: data.marriageId } : {}),
          },
        });
        return req.entityId;
      }

      if (
        req.actionType === ApprovalActionType.CREATE &&
        typeof data.parentId === 'string' &&
        typeof data.childId === 'string'
      ) {
        if (data.parentId === data.childId) {
          throw new BadRequestException('A person cannot be their own parent');
        }
        const gpCount = await tx.genealogyPerson.count({
          where: {
            deletedAt: null,
            genealogyId: req.genealogyId,
            personId: { in: [data.parentId, data.childId] },
          },
        });
        if (gpCount < 2) {
          throw new BadRequestException('Both parent and child must belong to this genealogy');
        }
        const hasCycle = await this.wouldCreateParentChildCycle(
          tx,
          req.genealogyId,
          data.parentId,
          data.childId,
        );
        if (hasCycle) {
          throw new BadRequestException('Approved relationship would create a cycle');
        }
        const marriageId = typeof data.marriageId === 'string' ? data.marriageId : null;
        if (marriageId) {
          const m = await tx.marriage.findFirst({
            where: { id: marriageId, deletedAt: null, genealogyId: req.genealogyId },
          });
          if (!m || (m.personAId !== data.parentId && m.personBId !== data.parentId)) {
            throw new BadRequestException('Marriage does not belong to the specified parent');
          }
        }
        const relationType =
          typeof data.relationType === 'string'
            ? (data.relationType as ParentChildType)
            : ParentChildType.UNKNOWN_PARENT;

        const created = await tx.parentChildRelationship.create({
          data: {
            marriageId,
            relationType,
            childId: data.childId,
            approvedAt: new Date(),
            parentId: data.parentId,
            approvedById: reviewerId,
            createdById: req.requesterId,
            genealogyId: req.genealogyId,
            status: VerificationStatus.CONFIRMED,
            notes: typeof data.notes === 'string' ? data.notes : null,
            source: typeof data.source === 'string' ? data.source : null,
            birthOrder: typeof data.birthOrder === 'number' ? data.birthOrder : null,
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
        await tx.marriage.update({
          where: { id: req.entityId },
          data: { deletedAt: new Date() },
        });
        return req.entityId;
      }
      if (
        req.actionType === ApprovalActionType.CREATE &&
        typeof data.personAId === 'string' &&
        typeof data.personBId === 'string'
      ) {
        if (data.personAId === data.personBId) {
          throw new BadRequestException('A person cannot marry themselves');
        }
        const gpCount = await tx.genealogyPerson.count({
          where: {
            deletedAt: null,
            genealogyId: req.genealogyId,
            personId: { in: [data.personAId, data.personBId] },
          },
        });
        if (gpCount < 2) {
          throw new BadRequestException('Both spouses must belong to this genealogy');
        }
        const created = await tx.marriage.create({
          data: {
            approvedAt: new Date(),
            approvedById: reviewerId,
            personAId: data.personAId,
            personBId: data.personBId,
            createdById: req.requesterId,
            genealogyId: req.genealogyId,
            verificationStatus: VerificationStatus.CONFIRMED,
            notes: typeof data.notes === 'string' ? data.notes : null,
            startYear: typeof data.startYear === 'number' ? data.startYear : null,
            marriageOrderA: typeof data.marriageOrderA === 'number' ? data.marriageOrderA : null,
            marriageOrderB: typeof data.marriageOrderB === 'number' ? data.marriageOrderB : null,
            status:
              typeof data.status === 'string'
                ? (data.status as MarriageStatus)
                : MarriageStatus.UNKNOWN,
          },
        });
        return created.id;
      }
    }

    if (req.entityType === 'SiblingRelationship' && req.genealogyId) {
      if (req.actionType === ApprovalActionType.DELETE && req.entityId) {
        const target = await tx.siblingRelationship.findFirst({
          select: { id: true },
          where: { deletedAt: null, id: req.entityId, genealogyId: req.genealogyId },
        });
        if (!target) {
          throw new ForbiddenException('Sibling relationship does not belong to this genealogy');
        }
        await tx.siblingRelationship.update({
          where: { id: req.entityId },
          data: { deletedAt: new Date() },
        });
        return req.entityId;
      }
      if (
        req.actionType === ApprovalActionType.CREATE &&
        typeof data.personAId === 'string' &&
        typeof data.personBId === 'string'
      ) {
        const [first, second] = [data.personAId, data.personBId].sort();
        const created = await tx.siblingRelationship.create({
          data: {
            personAId: first,
            personBId: second,
            approvedAt: new Date(),
            approvedById: reviewerId,
            createdById: req.requesterId,
            genealogyId: req.genealogyId,
            status: VerificationStatus.CONFIRMED,
            siblingType:
              typeof data.siblingType === 'string'
                ? (data.siblingType as SiblingType)
                : SiblingType.UNKNOWN,
          },
        });
        return created.id;
      }
    }

    if (req.entityType === 'Branch' && req.genealogyId) {
      if (req.actionType === ApprovalActionType.DELETE && req.entityId) {
        const target = await tx.branch.findFirst({
          select: { id: true },
          where: { deletedAt: null, id: req.entityId, genealogyId: req.genealogyId },
        });
        if (!target) {
          throw new ForbiddenException('Branch does not belong to this genealogy');
        }
        await tx.branch.update({
          where: { id: req.entityId },
          data: { deletedAt: new Date() },
        });
        return req.entityId;
      }
      if (req.actionType === ApprovalActionType.CREATE && typeof data.name === 'string') {
        const created = await tx.branch.create({
          data: {
            name: data.name,
            genealogyId: req.genealogyId,
            code: typeof data.code === 'string' ? data.code : null,
            description: typeof data.description === 'string' ? data.description : null,
            parentBranchId: typeof data.parentBranchId === 'string' ? data.parentBranchId : null,
          },
        });
        return created.id;
      }
      if (req.actionType === ApprovalActionType.UPDATE && req.entityId) {
        const target = await tx.branch.findFirst({
          select: { id: true },
          where: { deletedAt: null, id: req.entityId, genealogyId: req.genealogyId },
        });
        if (!target) {
          throw new ForbiddenException('Branch does not belong to this genealogy');
        }
        await tx.branch.update({
          where: { id: req.entityId },
          data: {
            ...(typeof data.name === 'string' && data.name.trim()
              ? { name: data.name.trim() }
              : {}),
            ...(typeof data.code === 'string' ? { code: data.code || null } : {}),
            ...(typeof data.description === 'string' ? { description: data.description } : {}),
          },
        });
        return req.entityId;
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

    let resolvedBranchId = dto.branchId ?? null;
    if (resolvedBranchId) {
      const branch = await this.prisma.branch.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: resolvedBranchId, genealogyId: dto.genealogyId },
      });
      if (!branch) {
        throw new BadRequestException('Specified branch does not belong to this genealogy');
      }
    } else if (
      dto.entityType === 'Person' &&
      dto.entityId &&
      typeof this.prisma.genealogyPerson?.findFirst === 'function'
    ) {
      const gp = await this.prisma.genealogyPerson.findFirst({
        select: { branchId: true },
        where: { deletedAt: null, personId: dto.entityId, genealogyId: dto.genealogyId },
      });
      resolvedBranchId = gp?.branchId ?? null;
    }

    return this.prisma.$transaction(async (tx) => {
      const request = await tx.approvalRequest.create({
        data: {
          requesterId: userId,
          actionType: dto.actionType,
          branchId: resolvedBranchId,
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

      // Notify only GENEALOGY_ADMIN and matching BRANCH_ADMIN of THIS genealogy
      const clanAdminMemberships =
        (await tx.genealogyMembership?.findMany({
          select: { userId: true },
          where: {
            status: 'APPROVED',
            userId: { not: userId },
            genealogyId: dto.genealogyId,
            OR: [
              { role: MembershipRole.GENEALOGY_ADMIN },
              ...(resolvedBranchId
                ? [{ branchId: resolvedBranchId, role: MembershipRole.BRANCH_ADMIN }]
                : []),
            ],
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

      await this.auditService.record(
        {
          actorId: userId,
          action: 'PROPOSE',
          entityId: request.id,
          reason: dto.reason ?? null,
          entityType: 'ApprovalRequest',
          genealogyId: dto.genealogyId ?? null,
          afterData: dto.proposedData as Prisma.InputJsonValue,
        },
        tx,
      );

      return request;
    });
  }

  private canActorReviewRequest(
    managedScopes: Array<{ genealogyId: string; role: MembershipRole; branchId: null | string }>,
    req: { entityType: string; branchId: null | string; genealogyId: null | string },
  ): boolean {
    if (!req.genealogyId) return false;
    for (const s of managedScopes) {
      if (s.genealogyId !== req.genealogyId) continue;
      if (s.role === MembershipRole.GENEALOGY_ADMIN) return true;
      if (
        s.role === MembershipRole.BRANCH_ADMIN &&
        s.branchId &&
        req.entityType !== 'Branch' &&
        req.branchId === s.branchId
      ) {
        return true;
      }
    }
    return false;
  }

  async list(
    userId: string,
    pagination: PaginationParams,
    filters: { mineOnly?: boolean; genealogyId?: string; status?: ApprovalStatus },
  ) {
    const managedScopes = this.membershipsService
      ? await this.membershipsService.getManagedGenealogyScopes(userId)
      : [];

    const andClauses: Prisma.ApprovalRequestWhereInput[] = [];
    if (filters.status) andClauses.push({ status: filters.status });
    if (filters.genealogyId) andClauses.push({ genealogyId: filters.genealogyId });

    if (filters.mineOnly || managedScopes.length === 0) {
      andClauses.push({ requesterId: userId });
    } else {
      const scopeOrClauses: Prisma.ApprovalRequestWhereInput[] = [{ requesterId: userId }];
      for (const s of managedScopes) {
        if (s.role === MembershipRole.GENEALOGY_ADMIN) {
          scopeOrClauses.push({ genealogyId: s.genealogyId });
        } else if (s.role === MembershipRole.BRANCH_ADMIN && s.branchId) {
          scopeOrClauses.push({
            branchId: s.branchId,
            genealogyId: s.genealogyId,
            entityType: { not: 'Branch' },
          });
        }
      }
      andClauses.push({ OR: scopeOrClauses });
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
          branch: { select: { id: true, code: true, name: true } },
          genealogy: { select: { id: true, name: true, slug: true } },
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
        throw new ForbiddenException('Yêu cầu không gắn với dòng họ hợp lệ');
      }
      if (existing.entityType === 'Branch' || !existing.branchId) {
        await this.membershipsService.assertCanManageGenealogy(userId, existing.genealogyId);
      } else {
        await this.membershipsService.assertCanManageBranch(
          userId,
          existing.genealogyId,
          existing.branchId,
        );
      }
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

      await this.auditService.record(
        {
          approverId: userId,
          source: 'APPROVAL_WORKFLOW',
          actorId: existing.requesterId,
          entityType: existing.entityType,
          afterData: existing.proposedData,
          genealogyId: existing.genealogyId,
          entityId: appliedEntityId ?? requestId,
          reason: dto.note ?? existing.reason ?? null,
          action: `${decision}:${existing.actionType}`,
          beforeData: existing.beforeSnapshot ? existing.beforeSnapshot : null,
        },
        tx,
      );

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
      await this.auditService.record(
        {
          actorId: userId,
          action: 'CANCEL',
          entityId: requestId,
          entityType: 'ApprovalRequest',
          genealogyId: existing.genealogyId,
        },
        tx,
      );
      return updated;
    });
  }
}
