import { Injectable, BadRequestException } from '@nestjs/common';

import {
  AddEvidenceDto,
  CreateSiblingDto,
  CreateMarriageDto,
  CreateParentChildDto,
} from '@/relationships/dto/relationship.dto';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { Prisma, VerificationStatus } from '@/generated/prisma/client';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

@Injectable()
export class RelationshipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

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

  async createParentChild(userId: string, dto: CreateParentChildDto) {
    await this.scopedAuthz.assertGenealogyAccess(userId, dto.genealogyId, 'EDITOR');
    if (dto.parentId === dto.childId) {
      throw new BadRequestException('A person cannot be their own parent');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.assertPersonsInGenealogy(tx, dto.genealogyId, [dto.parentId, dto.childId]);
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
          actorId: userId,
          action: 'CREATE',
          entityId: rel.id,
          approverId: userId,
          genealogyId: dto.genealogyId,
          entityType: 'ParentChildRelationship',
          afterData: rel as unknown as Prisma.InputJsonValue,
        },
        tx,
      );

      return rel;
    });
  }

  async createMarriage(userId: string, dto: CreateMarriageDto) {
    await this.scopedAuthz.assertGenealogyAccess(userId, dto.genealogyId, 'EDITOR');
    if (dto.personAId === dto.personBId) {
      throw new BadRequestException('A person cannot marry themselves');
    }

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
          entityId: marriage.id,
          entityType: 'Marriage',
          genealogyId: dto.genealogyId,
          afterData: marriage as unknown as Prisma.InputJsonValue,
        },
        tx,
      );

      return marriage;
    });
  }

  async createSibling(userId: string, dto: CreateSiblingDto) {
    await this.scopedAuthz.assertGenealogyAccess(userId, dto.genealogyId, 'EDITOR');
    if (dto.personAId === dto.personBId) {
      throw new BadRequestException('A person cannot be their own sibling');
    }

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
          approverId: userId,
          entityId: sibling.id,
          genealogyId: dto.genealogyId,
          entityType: 'SiblingRelationship',
          afterData: sibling as unknown as Prisma.InputJsonValue,
        },
        tx,
      );

      return sibling;
    });
  }

  async listByGenealogy(userId: string, genealogyId: string) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const [parentChildren, marriages, siblings] = await Promise.all([
      this.prisma.parentChildRelationship.findMany({
        where: { genealogyId, deletedAt: null },
        include: {
          evidences: true,
          child: { select: { id: true, gender: true, fullName: true } },
          parent: { select: { id: true, gender: true, fullName: true } },
        },
      }),
      this.prisma.marriage.findMany({
        where: { genealogyId, deletedAt: null },
        include: {
          evidences: true,
          personA: { select: { id: true, gender: true, fullName: true } },
          personB: { select: { id: true, gender: true, fullName: true } },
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

    return { siblings, marriages, parentChildren };
  }

  async addEvidence(userId: string, dto: AddEvidenceDto) {
    await this.scopedAuthz.assertGenealogyAccess(userId, dto.genealogyId, 'EDITOR');
    return this.prisma.relationshipEvidence.create({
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
  }
}
