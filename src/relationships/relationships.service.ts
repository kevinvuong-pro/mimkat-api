import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';

import {
  AddEvidenceDto,
  CreateSiblingDto,
  CreateMarriageDto,
  UpdateMarriageDto,
  CreateParentChildDto,
  UpdateParentChildDto,
} from '@/relationships/dto/relationship.dto';
import { RbacService } from '@/rbac/rbac.service';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { isVisibilityAllowed } from '@/common/utils/genealogy-privacy.util';
import { Prisma, MembershipRole, VerificationStatus } from '@/generated/prisma/client';

@Injectable()
export class RelationshipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly rbacService: RbacService,
    private readonly membershipsService: MembershipsService,
  ) {}

  private async assertCanManageRelationshipScope(
    userId: string,
    genealogyId: string,
    personIds: string[],
  ): Promise<void> {
    const membership = await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    if (membership.role === MembershipRole.GENEALOGY_ADMIN) {
      return;
    }
    if (membership.role === MembershipRole.BRANCH_ADMIN && membership.branchId) {
      if (personIds.length === 0) return;
      const branchMatches = await this.prisma.genealogyPerson.count({
        where: {
          genealogyId,
          deletedAt: null,
          branchId: membership.branchId,
          personId: { in: [...new Set(personIds)] },
        },
      });
      if (branchMatches > 0) return;
      throw new ForbiddenException(
        'Quản trị viên chi họ chỉ được quản lý quan hệ của thành viên thuộc chi họ được giao',
      );
    }
    throw new ForbiddenException(
      'Chỉ quản trị viên dòng họ hoặc chi họ mới được chỉnh sửa quan hệ gia đình',
    );
  }

  /**
   * Detects whether adding edge (parentId -> childId) introduces a cycle
   * in the parent-child DAG for the genealogy.
   */
  private async wouldCreateCycle(
    tx: Prisma.TransactionClient,
    genealogyId: string,
    parentId: string,
    childId: string,
  ): Promise<boolean> {
    if (parentId === childId) return true;

    const visited = new Set<string>();
    const queue: string[] = [childId];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current === parentId) return true;
      if (visited.has(current)) continue;
      visited.add(current);

      const children = await tx.parentChildRelationship.findMany({
        select: { childId: true },
        where: { genealogyId, deletedAt: null, parentId: current },
      });
      for (const edge of children) {
        if (!visited.has(edge.childId)) queue.push(edge.childId);
      }
    }

    return false;
  }

  private async assertPersonsInGenealogy(
    tx: Prisma.TransactionClient,
    genealogyId: string,
    personIds: string[],
  ): Promise<void> {
    const unique = [...new Set(personIds)];
    const found = await tx.genealogyPerson.findMany({
      select: { personId: true },
      where: {
        genealogyId,
        deletedAt: null,
        personId: { in: unique },
      },
    });
    if (found.length !== unique.length) {
      throw new BadRequestException(
        'Both persons must belong to this genealogy before creating a relationship',
      );
    }
  }

  /**
   * Guarantees that `marriageId` belongs to `genealogyId`, is active,
   * and actually involves `parentId` as one of the spouses.
   */
  private async assertValidParentMarriage(
    tx: Prisma.TransactionClient,
    genealogyId: string,
    parentId: string,
    marriageId: string,
  ): Promise<void> {
    const marriage = await tx.marriage.findFirst({
      select: { id: true, personAId: true, personBId: true },
      where: { genealogyId, id: marriageId, deletedAt: null },
    });
    if (!marriage) {
      throw new BadRequestException('Specified marriage was not found in this genealogy');
    }
    if (marriage.personAId !== parentId && marriage.personBId !== parentId) {
      throw new BadRequestException(
        'Specified marriage does not belong to the selected parent (cannot mix children across unrelated marriages)',
      );
    }
  }

  async createParentChild(userId: string, dto: CreateParentChildDto) {
    if (dto.parentId === dto.childId) {
      throw new BadRequestException('A person cannot be their own parent');
    }
    await this.assertCanManageRelationshipScope(userId, dto.genealogyId, [
      dto.parentId,
      dto.childId,
    ]);

    return this.prisma.$transaction(async (tx) => {
      await this.assertPersonsInGenealogy(tx, dto.genealogyId, [dto.parentId, dto.childId]);
      if (dto.marriageId) {
        await this.assertValidParentMarriage(tx, dto.genealogyId, dto.parentId, dto.marriageId);
      }
      const hasCycle = await this.wouldCreateCycle(tx, dto.genealogyId, dto.parentId, dto.childId);
      if (hasCycle) {
        throw new BadRequestException(
          'This parent-child relationship would create a cycle in the family tree',
        );
      }

      const rel = await tx.parentChildRelationship.create({
        data: {
          createdById: userId,
          approvedById: userId,
          childId: dto.childId,
          approvedAt: new Date(),
          parentId: dto.parentId,
          notes: dto.notes ?? null,
          source: dto.source ?? null,
          genealogyId: dto.genealogyId,
          relationType: dto.relationType,
          birthOrder: dto.birthOrder ?? null,
          marriageId: dto.marriageId ?? null,
          status: dto.status ?? VerificationStatus.CONFIRMED,
        },
      });

      await this.auditService.record(
        {
          afterData: rel,
          actorId: userId,
          action: 'CREATE',
          entityId: rel.id,
          approverId: userId,
          genealogyId: dto.genealogyId,
          entityType: 'ParentChildRelationship',
        },
        tx,
      );

      return rel;
    });
  }

  async updateParentChild(userId: string, id: string, dto: UpdateParentChildDto) {
    const existing = await this.prisma.parentChildRelationship.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Parent-child relationship not found');
    await this.assertCanManageRelationshipScope(userId, existing.genealogyId, [
      existing.parentId,
      existing.childId,
    ]);

    return this.prisma.$transaction(async (tx) => {
      if (dto.marriageId) {
        await this.assertValidParentMarriage(
          tx,
          existing.genealogyId,
          existing.parentId,
          dto.marriageId,
        );
      }
      const updated = await tx.parentChildRelationship.update({
        data: dto,
        where: { id },
      });
      await this.auditService.record(
        {
          entityId: id,
          actorId: userId,
          action: 'UPDATE',
          afterData: updated,
          beforeData: existing,
          genealogyId: existing.genealogyId,
          entityType: 'ParentChildRelationship',
        },
        tx,
      );
      return updated;
    });
  }

  async deleteParentChild(userId: string, id: string) {
    const existing = await this.prisma.parentChildRelationship.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Parent-child relationship not found');
    await this.assertCanManageRelationshipScope(userId, existing.genealogyId, [
      existing.parentId,
      existing.childId,
    ]);

    return this.prisma.$transaction(async (tx) => {
      const deleted = await tx.parentChildRelationship.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.auditService.record(
        {
          entityId: id,
          actorId: userId,
          action: 'DELETE',
          afterData: deleted,
          beforeData: existing,
          genealogyId: existing.genealogyId,
          entityType: 'ParentChildRelationship',
        },
        tx,
      );
      return { id, deleted: true };
    });
  }

  async createMarriage(userId: string, dto: CreateMarriageDto) {
    if (dto.personAId === dto.personBId) {
      throw new BadRequestException('A person cannot marry themselves');
    }
    await this.assertCanManageRelationshipScope(userId, dto.genealogyId, [
      dto.personAId,
      dto.personBId,
    ]);

    return this.prisma.$transaction(async (tx) => {
      await this.assertPersonsInGenealogy(tx, dto.genealogyId, [dto.personAId, dto.personBId]);
      const marriage = await tx.marriage.create({
        data: {
          createdById: userId,
          approvedById: userId,
          approvedAt: new Date(),
          notes: dto.notes ?? null,
          personAId: dto.personAId,
          personBId: dto.personBId,
          endDay: dto.endDay ?? null,
          source: dto.source ?? null,
          endYear: dto.endYear ?? null,
          genealogyId: dto.genealogyId,
          endMonth: dto.endMonth ?? null,
          startDay: dto.startDay ?? null,
          status: dto.status ?? 'UNKNOWN',
          startYear: dto.startYear ?? null,
          startMonth: dto.startMonth ?? null,
          endDateText: dto.endDateText ?? null,
          endCalendar: dto.endCalendar ?? 'SOLAR',
          startDateText: dto.startDateText ?? null,
          marriageOrderA: dto.marriageOrderA ?? null,
          marriageOrderB: dto.marriageOrderB ?? null,
          startCalendar: dto.startCalendar ?? 'SOLAR',
          endDatePrecision: dto.endDatePrecision ?? 'UNKNOWN',
          startDatePrecision: dto.startDatePrecision ?? 'UNKNOWN',
          verificationStatus: dto.verificationStatus ?? VerificationStatus.CONFIRMED,
        },
      });

      await this.auditService.record(
        {
          actorId: userId,
          action: 'CREATE',
          approverId: userId,
          afterData: marriage,
          entityId: marriage.id,
          entityType: 'Marriage',
          genealogyId: dto.genealogyId,
        },
        tx,
      );

      return marriage;
    });
  }

  async updateMarriage(userId: string, id: string, dto: UpdateMarriageDto) {
    const existing = await this.prisma.marriage.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Marriage not found');
    await this.assertCanManageRelationshipScope(userId, existing.genealogyId, [
      existing.personAId,
      existing.personBId,
    ]);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.marriage.update({
        data: dto,
        where: { id },
      });
      await this.auditService.record(
        {
          entityId: id,
          actorId: userId,
          action: 'UPDATE',
          afterData: updated,
          beforeData: existing,
          entityType: 'Marriage',
          genealogyId: existing.genealogyId,
        },
        tx,
      );
      return updated;
    });
  }

  async deleteMarriage(userId: string, id: string) {
    const existing = await this.prisma.marriage.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Marriage not found');
    await this.assertCanManageRelationshipScope(userId, existing.genealogyId, [
      existing.personAId,
      existing.personBId,
    ]);

    return this.prisma.$transaction(async (tx) => {
      const deleted = await tx.marriage.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.auditService.record(
        {
          entityId: id,
          actorId: userId,
          action: 'DELETE',
          afterData: deleted,
          beforeData: existing,
          entityType: 'Marriage',
          genealogyId: existing.genealogyId,
        },
        tx,
      );
      return { id, deleted: true };
    });
  }

  async createSibling(userId: string, dto: CreateSiblingDto) {
    if (dto.personAId === dto.personBId) {
      throw new BadRequestException('A person cannot be their own sibling');
    }
    await this.assertCanManageRelationshipScope(userId, dto.genealogyId, [
      dto.personAId,
      dto.personBId,
    ]);
    const [first, second] = [dto.personAId, dto.personBId].sort();

    return this.prisma.$transaction(async (tx) => {
      await this.assertPersonsInGenealogy(tx, dto.genealogyId, [first, second]);
      const sibling = await tx.siblingRelationship.create({
        data: {
          personAId: first,
          personBId: second,
          createdById: userId,
          approvedById: userId,
          approvedAt: new Date(),
          notes: dto.notes ?? null,
          source: dto.source ?? null,
          genealogyId: dto.genealogyId,
          siblingType: dto.siblingType,
          status: dto.status ?? VerificationStatus.CONFIRMED,
        },
      });

      await this.auditService.record(
        {
          actorId: userId,
          action: 'CREATE',
          afterData: sibling,
          approverId: userId,
          entityId: sibling.id,
          genealogyId: dto.genealogyId,
          entityType: 'SiblingRelationship',
        },
        tx,
      );

      return sibling;
    });
  }

  async deleteSibling(userId: string, id: string) {
    const existing = await this.prisma.siblingRelationship.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Sibling relationship not found');
    await this.assertCanManageRelationshipScope(userId, existing.genealogyId, [
      existing.personAId,
      existing.personBId,
    ]);

    return this.prisma.$transaction(async (tx) => {
      const deleted = await tx.siblingRelationship.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.auditService.record(
        {
          entityId: id,
          actorId: userId,
          action: 'DELETE',
          afterData: deleted,
          beforeData: existing,
          entityType: 'SiblingRelationship',
          genealogyId: existing.genealogyId,
        },
        tx,
      );
      return { id, deleted: true };
    });
  }

  async listByGenealogy(userId: string, genealogyId: string) {
    const membership = await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const canManage =
      membership.role === MembershipRole.GENEALOGY_ADMIN ||
      membership.role === MembershipRole.BRANCH_ADMIN;
    const [profiles, rawParentChildren, rawMarriages, rawSiblings] = await Promise.all([
      this.prisma.genealogyPerson.findMany({
        where: { genealogyId, deletedAt: null },
        select: { personId: true, privacyLevel: true },
      }),
      this.prisma.parentChildRelationship.findMany({
        where: { genealogyId, deletedAt: null },
        orderBy: [{ birthOrder: 'asc' }, { createdAt: 'asc' }],
        include: {
          evidences: true,
          child: { select: { id: true, gender: true, fullName: true } },
          parent: { select: { id: true, gender: true, fullName: true } },
        },
      }),
      this.prisma.marriage.findMany({
        where: { genealogyId, deletedAt: null },
        orderBy: [{ marriageOrderA: 'asc' }, { startYear: 'asc' }],
        include: {
          evidences: true,
          personA: { select: { id: true, gender: true, fullName: true } },
          personB: { select: { id: true, gender: true, fullName: true } },
          children: {
            where: { deletedAt: null },
            select: {
              id: true,
              childId: true,
              birthOrder: true,
              child: { select: { id: true, fullName: true } },
            },
          },
        },
      }),
      this.prisma.siblingRelationship.findMany({
        where: { genealogyId, deletedAt: null },
        include: {
          evidences: true,
          personA: { select: { id: true, gender: true, fullName: true } },
          personB: { select: { id: true, gender: true, fullName: true } },
        },
      }),
    ]);

    const visiblePersonIds = new Set(
      profiles
        .filter((gp) => isVisibilityAllowed(gp.privacyLevel, canManage))
        .map((gp) => gp.personId),
    );

    const parentChildren = rawParentChildren.filter(
      (pc) => visiblePersonIds.has(pc.parentId) && visiblePersonIds.has(pc.childId),
    );
    const marriages = rawMarriages
      .filter((m) => visiblePersonIds.has(m.personAId) && visiblePersonIds.has(m.personBId))
      .map((m) => ({
        ...m,
        children: m.children.filter((c) => visiblePersonIds.has(c.childId)),
      }));
    const siblings = rawSiblings.filter(
      (s) => visiblePersonIds.has(s.personAId) && visiblePersonIds.has(s.personBId),
    );

    return { siblings, marriages, parentChildren };
  }

  async addEvidence(userId: string, dto: AddEvidenceDto) {
    if (!dto.parentChildId && !dto.marriageId && !dto.siblingId) {
      throw new BadRequestException(
        'Evidence must be attached to at least one parent-child, marriage, or sibling relationship',
      );
    }

    const involvedPersonIds: string[] = [];
    if (dto.parentChildId) {
      const pc = await this.prisma.parentChildRelationship.findFirst({
        select: { id: true, childId: true, parentId: true },
        where: { deletedAt: null, id: dto.parentChildId, genealogyId: dto.genealogyId },
      });
      if (!pc)
        throw new BadRequestException('Parent-child relationship not found in this genealogy');
      involvedPersonIds.push(pc.parentId, pc.childId);
    }
    if (dto.marriageId) {
      const m = await this.prisma.marriage.findFirst({
        select: { id: true, personAId: true, personBId: true },
        where: { deletedAt: null, id: dto.marriageId, genealogyId: dto.genealogyId },
      });
      if (!m) throw new BadRequestException('Marriage not found in this genealogy');
      involvedPersonIds.push(m.personAId, m.personBId);
    }
    if (dto.siblingId) {
      const s = await this.prisma.siblingRelationship.findFirst({
        select: { id: true, personAId: true, personBId: true },
        where: { deletedAt: null, id: dto.siblingId, genealogyId: dto.genealogyId },
      });
      if (!s) throw new BadRequestException('Sibling relationship not found in this genealogy');
      involvedPersonIds.push(s.personAId, s.personBId);
    }
    await this.assertCanManageRelationshipScope(userId, dto.genealogyId, involvedPersonIds);
    if (dto.mediaId) {
      const media = await this.prisma.media.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: dto.mediaId, genealogyId: dto.genealogyId },
      });
      if (!media) throw new BadRequestException('Media item not found in this genealogy');
    }

    return this.prisma.$transaction(async (tx) => {
      const evidence = await tx.relationshipEvidence.create({
        data: {
          title: dto.title,
          createdById: userId,
          genealogyId: dto.genealogyId,
          mediaId: dto.mediaId ?? null,
          siblingId: dto.siblingId ?? null,
          sourceRef: dto.sourceRef ?? null,
          marriageId: dto.marriageId ?? null,
          description: dto.description ?? null,
          parentChildId: dto.parentChildId ?? null,
        },
      });
      await this.auditService.record(
        {
          actorId: userId,
          action: 'CREATE',
          afterData: evidence,
          entityId: evidence.id,
          genealogyId: dto.genealogyId,
          entityType: 'RelationshipEvidence',
        },
        tx,
      );
      return evidence;
    });
  }
}
