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
import {
  CreateApprovalRequestDto,
  ReviewApprovalRequestDto,
  UpdateApprovalRequestDto,
} from '@/approvals/dto/approval.dto';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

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
            birthPlace: typeof data.birthPlace === 'string' ? data.birthPlace : null,
            commonName: typeof data.commonName === 'string' ? data.commonName : null,
            occupation: typeof data.occupation === 'string' ? data.occupation : null,
            burialPlace: typeof data.burialPlace === 'string' ? data.burialPlace : null,
            courtesyName: typeof data.courtesyName === 'string' ? data.courtesyName : null,
            fullName:
              typeof data.fullName === 'string' && data.fullName.trim()
                ? data.fullName.trim()
                : 'Chưa rõ tên',
            gender:
              typeof data.gender === 'string' &&
              ['MALE', 'FEMALE', 'OTHER', 'UNKNOWN'].includes(data.gender)
                ? (data.gender as 'MALE' | 'OTHER' | 'FEMALE' | 'UNKNOWN')
                : 'UNKNOWN',
            livingStatus:
              typeof data.livingStatus === 'string' &&
              ['ALIVE', 'DECEASED', 'UNKNOWN'].includes(data.livingStatus)
                ? (data.livingStatus as 'ALIVE' | 'UNKNOWN' | 'DECEASED')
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
              genealogyId: req.genealogyId,
              verificationStatus: VerificationStatus.CONFIRMED,
              generationIndex:
                typeof data.generationIndex === 'number' ? data.generationIndex : null,
              birthOrderInFamily:
                typeof data.birthOrderInFamily === 'number' ? data.birthOrderInFamily : null,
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
        if (typeof data.fullName === 'string' && data.fullName.trim()) {
          updateFields.fullName = data.fullName.trim();
        }
        if (typeof data.commonName === 'string') updateFields.commonName = data.commonName;
        if (typeof data.courtesyName === 'string') updateFields.courtesyName = data.courtesyName;
        if (typeof data.biography === 'string') updateFields.biography = data.biography;
        if (typeof data.hometown === 'string') updateFields.hometown = data.hometown;
        if (typeof data.birthPlace === 'string') updateFields.birthPlace = data.birthPlace;
        if (typeof data.burialPlace === 'string') updateFields.burialPlace = data.burialPlace;
        if (typeof data.occupation === 'string') updateFields.occupation = data.occupation;
        if (typeof data.notes === 'string') updateFields.notes = data.notes;
        if (typeof data.historicalNotes === 'string') {
          updateFields.historicalNotes = data.historicalNotes;
        }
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
        if (Object.keys(updateFields).length > 0) {
          await tx.person.update({ data: updateFields, where: { id: req.entityId } });
        }
        if (
          req.genealogyId &&
          (typeof data.generationIndex === 'number' ||
            typeof data.birthOrderInFamily === 'number' ||
            typeof data.localName === 'string')
        ) {
          await tx.genealogyPerson.updateMany({
            where: { deletedAt: null, personId: req.entityId, genealogyId: req.genealogyId },
            data: {
              ...(typeof data.localName === 'string' ? { localName: data.localName } : {}),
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
        const updateData: Prisma.ParentChildRelationshipUpdateInput = {
          approvedAt: new Date(),
          approvedBy: { connect: { id: reviewerId } },
          ...(typeof data.birthOrder === 'number' ? { birthOrder: data.birthOrder } : {}),
          ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
          ...(typeof data.source === 'string' ? { source: data.source } : {}),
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
          const parentProfile = await tx.genealogyPerson.findFirst({
            where: { deletedAt: null, personId: parentId, genealogyId: req.genealogyId },
          });
          const createdChild = await tx.person.create({
            data: {
              fullName: data.newPersonName.trim(),
              verificationStatus: VerificationStatus.CONFIRMED,
              birthYear: typeof data.newPersonBirthYear === 'number' ? data.newPersonBirthYear : null,
              gender:
                typeof data.newPersonGender === 'string' &&
                ['MALE', 'FEMALE', 'OTHER', 'UNKNOWN'].includes(data.newPersonGender)
                  ? (data.newPersonGender as 'MALE' | 'OTHER' | 'FEMALE' | 'UNKNOWN')
                  : 'UNKNOWN',
            },
          });
          await tx.genealogyPerson.create({
            data: {
              isPrimaryAncestor: false,
              personId: createdChild.id,
              genealogyId: req.genealogyId,
              verificationStatus: VerificationStatus.CONFIRMED,
              isPatrilineal: parentProfile?.isPatrilineal ?? true,
              birthOrderInFamily: typeof data.birthOrder === 'number' ? data.birthOrder : null,
              generationIndex:
                parentProfile?.generationIndex != null ? parentProfile.generationIndex + 1 : null,
            },
          });
          childId = createdChild.id;
        } else if (!parentId && childId && typeof data.newPersonName === 'string') {
          const childProfile = await tx.genealogyPerson.findFirst({
            where: { deletedAt: null, personId: childId, genealogyId: req.genealogyId },
          });
          const createdParent = await tx.person.create({
            data: {
              fullName: data.newPersonName.trim(),
              verificationStatus: VerificationStatus.CONFIRMED,
              birthYear: typeof data.newPersonBirthYear === 'number' ? data.newPersonBirthYear : null,
              gender:
                typeof data.newPersonGender === 'string' &&
                ['MALE', 'FEMALE', 'OTHER', 'UNKNOWN'].includes(data.newPersonGender)
                  ? (data.newPersonGender as 'MALE' | 'OTHER' | 'FEMALE' | 'UNKNOWN')
                  : 'UNKNOWN',
            },
          });
          await tx.genealogyPerson.create({
            data: {
              isPatrilineal: true,
              isPrimaryAncestor: false,
              personId: createdParent.id,
              genealogyId: req.genealogyId,
              verificationStatus: VerificationStatus.CONFIRMED,
              generationIndex:
                childProfile?.generationIndex != null
                  ? Math.max(1, childProfile.generationIndex - 1)
                  : null,
            },
          });
          parentId = createdParent.id;
        } else {
          if (parentId === childId) {
            throw new BadRequestException('A person cannot be their own parent');
          }
          const gpCount = await tx.genealogyPerson.count({
            where: {
              deletedAt: null,
              genealogyId: req.genealogyId,
              personId: { in: [parentId, childId] },
            },
          });
          if (gpCount < 2) {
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
            ...(typeof data.startYear === 'number' ? { startYear: data.startYear } : {}),
            ...(typeof data.endYear === 'number' ? { endYear: data.endYear } : {}),
            ...(typeof data.marriageOrderA === 'number'
              ? { marriageOrderA: data.marriageOrderA }
              : {}),
            ...(typeof data.marriageOrderB === 'number'
              ? { marriageOrderB: data.marriageOrderB }
              : {}),
            ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
            ...(typeof data.source === 'string' ? { source: data.source } : {}),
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
          const anchorA = await tx.genealogyPerson.findFirst({
            where: { deletedAt: null, personId: data.personAId, genealogyId: req.genealogyId },
          });
          const createdSpouse = await tx.person.create({
            data: {
              fullName: data.spouseName.trim(),
              verificationStatus: VerificationStatus.CONFIRMED,
              birthYear: typeof data.spouseBirthYear === 'number' ? data.spouseBirthYear : null,
              gender:
                typeof data.spouseGender === 'string' &&
                ['MALE', 'FEMALE', 'OTHER', 'UNKNOWN'].includes(data.spouseGender)
                  ? (data.spouseGender as 'MALE' | 'OTHER' | 'FEMALE' | 'UNKNOWN')
                  : 'UNKNOWN',
            },
          });
          await tx.genealogyPerson.create({
            data: {
              isPatrilineal: false,
              isPrimaryAncestor: false,
              personId: createdSpouse.id,
              genealogyId: req.genealogyId,
              verificationStatus: VerificationStatus.CONFIRMED,
              generationIndex: anchorA?.generationIndex ?? null,
            },
          });
          personBId = createdSpouse.id;
        } else {
          if (data.personAId === personBId) {
            throw new BadRequestException('A person cannot marry themselves');
          }
          const gpCount = await tx.genealogyPerson.count({
            where: {
              deletedAt: null,
              genealogyId: req.genealogyId,
              personId: { in: [data.personAId, personBId] },
            },
          });
          if (gpCount < 2) {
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
            notes: typeof data.notes === 'string' ? data.notes : null,
            source: typeof data.source === 'string' ? data.source : null,
            endYear: typeof data.endYear === 'number' ? data.endYear : null,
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

      // Notify only ADMIN members of THIS genealogy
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

    if (
      filters.genealogyId &&
      !isRegularUser &&
      this.membershipsService &&
      !managedGenealogyIds.includes(filters.genealogyId)
    ) {
      throw new ForbiddenException('Bạn không có quyền xem đề xuất của gia phả này');
    }

    const andClauses: Prisma.ApprovalRequestWhereInput[] = [];
    if (filters.status) andClauses.push({ status: filters.status });
    if (filters.genealogyId) andClauses.push({ genealogyId: filters.genealogyId });

    if (filters.mineOnly || isRegularUser) {
      andClauses.push({ requesterId: userId });
    } else if (managedGenealogyIds.length > 0 && !filters.genealogyId) {
      andClauses.push({ genealogyId: { in: managedGenealogyIds } });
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
