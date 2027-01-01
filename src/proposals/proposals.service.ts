import {
  Optional,
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuditScope,
  type Prisma,
  ProposalType,
  MarriageStatus,
  ProposalStatus,
  ParentChildType,
} from '@/generated/prisma/client';
import {
  assertValidPartialDate,
  assertChronologicalPartialDates,
} from '@/common/utils/partial-date.util';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { resolveUserAvatar } from '@/common/utils/avatar.util';
import { PersonsService } from '@/genealogies/persons.service';
import { GenealogyAuthService } from '@/genealogies/genealogy-auth.service';
import { validateProposalPayload } from '@/proposals/proposal-payload.validator';
import type { CreateProposalDto, ReviewProposalDto } from '@/proposals/dto/proposal.dto';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

@Injectable()
export class ProposalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly personsService: PersonsService,
    private readonly genealogyAuth: GenealogyAuthService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private serializeProposal<
    T extends {
      reviewer?: null | {
        id: string;
        avatar?: null | string;
        fullName: null | string;
        username: null | string;
      };
      submittedBy?: null | {
        id: string;
        avatar?: null | string;
        fullName: null | string;
        username: null | string;
      };
      histories?: {
        id: string;
        action: string;
        createdAt: Date;
        note: null | string;
        actor: null | {
          id: string;
          avatar?: null | string;
          fullName: null | string;
          username: null | string;
        };
      }[];
    },
  >(proposal: T): T {
    return {
      ...proposal,
      ...(proposal.reviewer !== undefined
        ? { reviewer: resolveUserAvatar(proposal.reviewer, this.config) }
        : {}),
      ...(proposal.submittedBy !== undefined
        ? { submittedBy: resolveUserAvatar(proposal.submittedBy, this.config) }
        : {}),
      ...(proposal.histories !== undefined
        ? {
            histories: proposal.histories.map((h) => ({
              ...h,
              actor: resolveUserAvatar(h.actor, this.config),
            })),
          }
        : {}),
    };
  }

  async submit(genealogyId: string, userId: string, dto: CreateProposalDto) {
    await this.genealogyAuth.requireMember(genealogyId, userId);

    const { sanitized, validated } = await validateProposalPayload(
      dto.type,
      dto.payload,
      dto.targetEntityId,
    );

    let beforeSnapshot: undefined | Prisma.InputJsonValue;
    let baseVersion: null | number = dto.baseVersion ?? null;
    let targetEntityType = dto.targetEntityType ?? null;
    let effectiveTargetId = dto.targetEntityId ?? null;

    switch (validated.type) {
      case ProposalType.CREATE_PERSON: {
        targetEntityType = 'PERSON';
        if (validated.dto.parentIds?.length) {
          const uniqueParentIds = [...new Set(validated.dto.parentIds)];
          const parents = await this.prisma.genealogyPerson.findMany({
            select: { id: true, fullName: true },
            where: { genealogyId, deletedAt: null, id: { in: uniqueParentIds } },
          });
          if (parents.length !== uniqueParentIds.length) {
            throw new NotFoundException('One or more proposed parent persons were not found');
          }
          beforeSnapshot = {
            parentNames: parents.map((p) => p.fullName),
          };
        }
        break;
      }

      case ProposalType.UPDATE_PERSON: {
        targetEntityType = 'PERSON';
        if (!effectiveTargetId) {
          throw new BadRequestException('targetEntityId is required for UPDATE_PERSON');
        }
        const person = await this.prisma.genealogyPerson.findFirst({
          where: { genealogyId, deletedAt: null, id: effectiveTargetId },
        });
        if (!person) throw new NotFoundException('Target person not found');
        beforeSnapshot = {
          notes: person.notes,
          avatar: person.avatar,
          gender: person.gender,
          birthDay: person.birthDay,
          deathDay: person.deathDay,
          fullName: person.fullName,
          biography: person.biography,
          birthYear: person.birthYear,
          deathYear: person.deathYear,
          birthMonth: person.birthMonth,
          birthPlace: person.birthPlace,
          deathMonth: person.deathMonth,
          deathPlace: person.deathPlace,
          isDeceased: person.isDeceased,
          birthIsLunar: person.birthIsLunar,
          deathIsLunar: person.deathIsLunar,
          birthLunarDay: person.birthLunarDay,
          deathLunarDay: person.deathLunarDay,
          birthLunarYear: person.birthLunarYear,
          deathLunarYear: person.deathLunarYear,
          birthLunarMonth: person.birthLunarMonth,
          deathLunarMonth: person.deathLunarMonth,
        };
        baseVersion = baseVersion ?? person.version;
        break;
      }

      case ProposalType.ADD_SPOUSE: {
        targetEntityType = 'PERSON';
        effectiveTargetId = validated.dto.personId;
        const person = await this.prisma.genealogyPerson.findFirst({
          select: { id: true, fullName: true },
          where: { genealogyId, deletedAt: null, id: validated.dto.personId },
        });
        if (!person) throw new NotFoundException('Target person not found');

        let linkedSpouseName: null | string = null;
        if (validated.dto.spousePersonId) {
          const spouse = await this.prisma.genealogyPerson.findFirst({
            select: { id: true, gender: true, fullName: true },
            where: { genealogyId, deletedAt: null, id: validated.dto.spousePersonId },
          });
          if (!spouse) throw new NotFoundException('Target spouse person not found');
          linkedSpouseName = spouse.fullName;
          sanitized.spouseName = sanitized.spouseName || spouse.fullName;
          sanitized.spouseGender = sanitized.spouseGender || spouse.gender;

          await this.personsService.assertNotParentChildOrAncestor(
            genealogyId,
            validated.dto.personId,
            validated.dto.spousePersonId,
          );

          if ((validated.dto.status ?? MarriageStatus.CURRENT) === MarriageStatus.CURRENT) {
            await this.personsService.assertNoActiveDuplicateMarriage(
              genealogyId,
              validated.dto.personId,
              validated.dto.spousePersonId,
            );
          }
        }
        beforeSnapshot = {
          personName: person.fullName,
          spouseName: linkedSpouseName ?? validated.dto.spouseName ?? null,
        };
        break;
      }

      case ProposalType.UPDATE_SPOUSE:
      case ProposalType.REMOVE_SPOUSE: {
        targetEntityType = 'MARRIAGE';
        effectiveTargetId =
          effectiveTargetId ?? (sanitized.marriageId as string | undefined) ?? null;
        if (!effectiveTargetId) {
          throw new BadRequestException('targetEntityId is required for spouse update/remove');
        }
        const marriage = await this.prisma.marriageRelationship.findFirst({
          where: { genealogyId, deletedAt: null, id: effectiveTargetId },
          include: {
            person: { select: { fullName: true } },
            spousePerson: { select: { fullName: true } },
          },
        });
        if (!marriage) throw new NotFoundException('Target marriage not found');

        if (validated.type === ProposalType.UPDATE_SPOUSE) {
          const updateDto = validated.dto;
          const effectiveSpousePersonId =
            updateDto.spousePersonId !== undefined
              ? updateDto.spousePersonId
              : marriage.spousePersonId;
          const effectiveSpouseName =
            updateDto.spouseName !== undefined
              ? updateDto.spouseName?.trim() || null
              : marriage.spouseName;
          const effectiveStatus =
            updateDto.status !== undefined ? updateDto.status : marriage.status;

          if (effectiveSpousePersonId && effectiveSpousePersonId === marriage.personId) {
            throw new BadRequestException('A person cannot be married to themselves');
          }

          if (!effectiveSpousePersonId && !effectiveSpouseName) {
            throw new BadRequestException('Either spousePersonId or spouseName is required');
          }

          if (effectiveSpousePersonId) {
            if (effectiveSpousePersonId !== marriage.spousePersonId) {
              const spouse = await this.prisma.genealogyPerson.findFirst({
                select: { id: true },
                where: { genealogyId, deletedAt: null, id: effectiveSpousePersonId },
              });
              if (!spouse) {
                throw new NotFoundException('Spouse person not found in this genealogy');
              }
              await this.personsService.assertNotParentChildOrAncestor(
                genealogyId,
                marriage.personId,
                effectiveSpousePersonId,
              );
            }
            if (effectiveStatus === MarriageStatus.CURRENT) {
              await this.personsService.assertNoActiveDuplicateMarriage(
                genealogyId,
                marriage.personId,
                effectiveSpousePersonId,
                marriage.id,
              );
            }
          }

          const mergedStart = {
            day: updateDto.startDay !== undefined ? updateDto.startDay : marriage.startDay,
            year: updateDto.startYear !== undefined ? updateDto.startYear : marriage.startYear,
            month: updateDto.startMonth !== undefined ? updateDto.startMonth : marriage.startMonth,
            isLunar:
              updateDto.startIsLunar !== undefined ? updateDto.startIsLunar : marriage.startIsLunar,
          };
          const mergedEnd = {
            day: updateDto.endDay !== undefined ? updateDto.endDay : marriage.endDay,
            year: updateDto.endYear !== undefined ? updateDto.endYear : marriage.endYear,
            month: updateDto.endMonth !== undefined ? updateDto.endMonth : marriage.endMonth,
            isLunar:
              updateDto.endIsLunar !== undefined ? updateDto.endIsLunar : marriage.endIsLunar,
          };
          assertValidPartialDate(mergedStart, 'Marriage start date');
          assertValidPartialDate(mergedEnd, 'Marriage end date');
          assertChronologicalPartialDates(
            mergedStart,
            mergedEnd,
            'Marriage start date',
            'Marriage end date',
          );
        }

        beforeSnapshot = {
          notes: marriage.notes,
          endDay: marriage.endDay,
          status: marriage.status,
          endYear: marriage.endYear,
          endMonth: marriage.endMonth,
          startDay: marriage.startDay,
          startYear: marriage.startYear,
          endIsLunar: marriage.endIsLunar,
          startMonth: marriage.startMonth,
          spouseGender: marriage.spouseGender,
          startIsLunar: marriage.startIsLunar,
          personName: marriage.person.fullName,
          spousePersonId: marriage.spousePersonId,
          spouseName: marriage.spousePerson?.fullName ?? marriage.spouseName,
        };
        baseVersion = baseVersion ?? marriage.version;
        break;
      }

      case ProposalType.ADD_PARENT_RELATIONSHIP:
      case ProposalType.ADD_CHILD_RELATIONSHIP: {
        targetEntityType = 'PERSON';
        const parentId = validated.dto.parentId!;
        const childId = validated.dto.childId!;
        effectiveTargetId =
          effectiveTargetId ??
          (validated.type === ProposalType.ADD_PARENT_RELATIONSHIP ? childId : parentId);

        const [parent, child] = await Promise.all([
          this.prisma.genealogyPerson.findFirst({
            select: { id: true, fullName: true },
            where: { genealogyId, id: parentId, deletedAt: null },
          }),
          this.prisma.genealogyPerson.findFirst({
            select: { id: true, fullName: true },
            where: { genealogyId, id: childId, deletedAt: null },
          }),
        ]);
        if (!parent || !child) {
          throw new NotFoundException('Parent or child person not found in this genealogy');
        }
        const proposedType = validated.dto.type ?? ParentChildType.BIOLOGICAL;
        await this.personsService.assertValidParentChildLink(
          genealogyId,
          parentId,
          childId,
          proposedType,
        );
        beforeSnapshot = {
          childId: child.id,
          type: proposedType,
          parentId: parent.id,
          childName: child.fullName,
          parentName: parent.fullName,
        };
        break;
      }

      case ProposalType.REMOVE_PARENT_RELATIONSHIP:
      case ProposalType.REMOVE_CHILD_RELATIONSHIP: {
        targetEntityType = 'PARENT_CHILD';
        effectiveTargetId =
          effectiveTargetId ?? (sanitized.relationshipId as string | undefined) ?? null;
        if (!effectiveTargetId) {
          throw new BadRequestException('targetEntityId (relationshipId) is required');
        }
        const rel = await this.prisma.parentChildRelationship.findFirst({
          where: { genealogyId, deletedAt: null, id: effectiveTargetId },
          include: {
            child: { select: { fullName: true } },
            parent: { select: { fullName: true } },
          },
        });
        if (!rel) throw new NotFoundException('Target relationship not found');
        beforeSnapshot = {
          type: rel.type,
          childId: rel.childId,
          parentId: rel.parentId,
          childName: rel.child.fullName,
          parentName: rel.parent.fullName,
        };
        break;
      }
    }

    // IMPORTANT: CREATE_PERSON NEVER writes to genealogy_persons here!
    return this.prisma.$transaction(async (tx) => {
      const proposal = await tx.changeProposal.create({
        include: {
          submittedBy: { select: { id: true, avatar: true, fullName: true, username: true } },
        },
        data: {
          baseVersion,
          genealogyId,
          beforeSnapshot,
          type: dto.type,
          targetEntityType,
          submittedById: userId,
          title: dto.title ?? null,
          reason: dto.reason ?? null,
          status: ProposalStatus.PENDING,
          targetEntityId: effectiveTargetId,
          payload: sanitized as Prisma.InputJsonValue,
        },
      });

      await tx.approvalHistory.create({
        data: {
          actorId: userId,
          action: 'SUBMITTED',
          proposalId: proposal.id,
          note: dto.reason ?? null,
          snapshot: sanitized as Prisma.InputJsonValue,
        },
      });

      await this.auditService.log(
        {
          genealogyId,
          actorId: userId,
          entityId: proposal.id,
          entityType: 'PROPOSAL',
          scope: AuditScope.GENEALOGY,
          action: 'PROPOSAL_SUBMITTED',
          metadata: { type: dto.type },
        },
        tx,
      );

      return this.serializeProposal(proposal);
    });
  }

  async list(
    genealogyId: string,
    userId: string,
    pagination: PaginationParams,
    filters?: { mineOnly?: boolean; type?: ProposalType; status?: ProposalStatus },
  ) {
    const membership = await this.genealogyAuth.requireMember(genealogyId, userId);
    const isAdmin = this.genealogyAuth.isAdminRole(membership.role);

    const where: Prisma.ChangeProposalWhereInput = {
      genealogyId,
      // Non-admins can only view their own proposals
      ...(!isAdmin || filters?.mineOnly ? { submittedById: userId } : {}),
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.type ? { type: filters.type } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.changeProposal.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          reviewer: { select: { id: true, avatar: true, fullName: true, username: true } },
          submittedBy: { select: { id: true, avatar: true, fullName: true, username: true } },
        },
      }),
      this.prisma.changeProposal.count({ where }),
    ]);

    return createPaginatedData(
      rows.map((r) => this.serializeProposal(r)),
      total,
      pagination.page,
      pagination.limit,
    );
  }

  async getById(genealogyId: string, proposalId: string, userId: string) {
    const membership = await this.genealogyAuth.requireMember(genealogyId, userId);
    const isAdmin = this.genealogyAuth.isAdminRole(membership.role);

    const proposal = await this.prisma.changeProposal.findFirst({
      where: { genealogyId, id: proposalId },
      include: {
        reviewer: { select: { id: true, avatar: true, fullName: true, username: true } },
        submittedBy: { select: { id: true, avatar: true, fullName: true, username: true } },
        histories: {
          orderBy: { createdAt: 'asc' },
          include: {
            actor: { select: { id: true, avatar: true, fullName: true, username: true } },
          },
        },
      },
    });

    if (!proposal) throw new NotFoundException('Proposal not found');
    if (!isAdmin && proposal.submittedById !== userId) {
      throw new ForbiddenException('You can only view your own proposals');
    }

    return this.serializeProposal(proposal);
  }

  async cancel(genealogyId: string, proposalId: string, userId: string) {
    await this.genealogyAuth.requireMember(genealogyId, userId);

    return this.prisma.$transaction(async (tx) => {
      const proposal = await tx.changeProposal.findFirst({
        where: { genealogyId, id: proposalId },
      });
      if (!proposal) throw new NotFoundException('Proposal not found');
      if (proposal.submittedById !== userId) {
        throw new ForbiddenException('Only the submitter can cancel their proposal');
      }

      const updated = await tx.changeProposal.updateMany({
        data: { version: { increment: 1 }, status: ProposalStatus.CANCELLED },
        where: { genealogyId, id: proposalId, status: ProposalStatus.PENDING },
      });
      if (updated.count === 0) {
        throw new ConflictException(`Proposal is already ${proposal.status}`);
      }

      await tx.approvalHistory.create({
        data: {
          proposalId,
          actorId: userId,
          action: 'CANCELLED',
        },
      });

      await this.auditService.log(
        {
          genealogyId,
          actorId: userId,
          entityId: proposalId,
          entityType: 'PROPOSAL',
          scope: AuditScope.GENEALOGY,
          action: 'PROPOSAL_CANCELLED',
        },
        tx,
      );

      return { cancelled: true };
    });
  }

  async review(
    genealogyId: string,
    proposalId: string,
    reviewerId: string,
    dto: ReviewProposalDto,
  ) {
    await this.genealogyAuth.requireAdmin(genealogyId, reviewerId);

    return this.prisma.$transaction(async (tx) => {
      const proposal = await tx.changeProposal.findFirst({
        where: { genealogyId, id: proposalId },
      });
      if (!proposal) throw new NotFoundException('Proposal not found');

      // STRICT RULE: Nobody can self-approve their own proposal (even if admin/owner)
      if (dto.decision === 'APPROVED' && proposal.submittedById === reviewerId) {
        throw new ForbiddenException('You cannot approve your own proposal');
      }

      if (proposal.status !== ProposalStatus.PENDING) {
        throw new ConflictException(`Proposal is already ${proposal.status}`);
      }

      // Atomic CAS to prevent concurrent double-processing by multiple admins
      const claimed = await tx.changeProposal.updateMany({
        where: {
          genealogyId,
          id: proposalId,
          status: ProposalStatus.PENDING,
          ...(dto.expectedVersion !== undefined ? { version: dto.expectedVersion } : {}),
        },
        data: {
          reviewerId,
          reviewedAt: new Date(),
          version: { increment: 1 },
          rejectionReason: dto.decision === 'REJECTED' ? (dto.rejectionReason ?? null) : null,
          status: dto.decision === 'APPROVED' ? ProposalStatus.APPROVED : ProposalStatus.REJECTED,
        },
      });

      if (claimed.count === 0) {
        throw new ConflictException(
          'This proposal was already processed by another admin. Please refresh.',
        );
      }

      let appliedEntityId: null | string = null;
      if (dto.decision === 'APPROVED') {
        appliedEntityId = await this.applyApprovedProposal(tx, genealogyId, reviewerId, proposal);
        if (appliedEntityId) {
          await tx.changeProposal.update({
            data: { appliedEntityId },
            where: { id: proposalId },
          });
        }
      }

      await tx.approvalHistory.create({
        data: {
          proposalId,
          actorId: reviewerId,
          action: dto.decision,
          note: dto.rejectionReason ?? null,
          snapshot: appliedEntityId ? { appliedEntityId } : undefined,
        },
      });

      await this.auditService.log(
        {
          genealogyId,
          actorId: reviewerId,
          entityId: proposalId,
          entityType: 'PROPOSAL',
          scope: AuditScope.GENEALOGY,
          action: dto.decision === 'APPROVED' ? 'PROPOSAL_APPROVED' : 'PROPOSAL_REJECTED',
          metadata: {
            appliedEntityId,
            type: proposal.type,
            submittedById: proposal.submittedById,
            rejectionReason: dto.rejectionReason ?? null,
          },
        },
        tx,
      );

      const finalProposal = await tx.changeProposal.findUnique({
        where: { id: proposalId },
        include: {
          reviewer: { select: { id: true, avatar: true, fullName: true, username: true } },
          submittedBy: { select: { id: true, avatar: true, fullName: true, username: true } },
        },
      });

      return finalProposal ? this.serializeProposal(finalProposal) : null;
    });
  }

  private async applyApprovedProposal(
    tx: Prisma.TransactionClient,
    genealogyId: string,
    reviewerId: string,
    proposal: {
      id: string;
      type: ProposalType;
      submittedById: string;
      payload: Prisma.JsonValue;
      baseVersion: null | number;
      targetEntityId: null | string;
    },
  ): Promise<null | string> {
    if (
      !proposal.payload ||
      typeof proposal.payload !== 'object' ||
      Array.isArray(proposal.payload)
    ) {
      throw new BadRequestException('Stored proposal payload is invalid');
    }

    const { validated } = await validateProposalPayload(
      proposal.type,
      proposal.payload,
      proposal.targetEntityId,
    );

    const mutationCtx = {
      genealogyId,
      proposalId: proposal.id,
      approvedById: reviewerId,
      actorId: proposal.submittedById,
    };

    switch (validated.type) {
      case ProposalType.CREATE_PERSON: {
        const { parentIds, ...personDto } = validated.dto;
        const created = await this.personsService.createPersonInTransaction(
          tx,
          mutationCtx,
          personDto,
        );

        if (parentIds?.length) {
          for (const parentId of [...new Set(parentIds)]) {
            await this.personsService.addParentChildInTransaction(tx, mutationCtx, {
              parentId,
              childId: created.id,
              type: ParentChildType.BIOLOGICAL,
            });
          }
        }
        return created.id;
      }

      case ProposalType.UPDATE_PERSON: {
        if (!proposal.targetEntityId) {
          throw new BadRequestException('Proposal is missing targetEntityId');
        }
        const updated = await this.personsService.updatePersonInTransaction(
          tx,
          mutationCtx,
          proposal.targetEntityId,
          {
            ...validated.dto,
            expectedVersion: proposal.baseVersion ?? undefined,
          },
        );
        return updated.id;
      }

      case ProposalType.ADD_SPOUSE: {
        const created = await this.personsService.addMarriageInTransaction(
          tx,
          mutationCtx,
          validated.dto,
        );
        return created.id;
      }

      case ProposalType.UPDATE_SPOUSE: {
        if (!proposal.targetEntityId) {
          throw new BadRequestException('Proposal is missing targetEntityId');
        }
        const updated = await this.personsService.updateMarriageInTransaction(
          tx,
          mutationCtx,
          proposal.targetEntityId,
          {
            ...validated.dto,
            expectedVersion: proposal.baseVersion ?? undefined,
          },
        );
        return updated.id;
      }

      case ProposalType.REMOVE_SPOUSE: {
        const marriageId = proposal.targetEntityId ?? validated.dto.marriageId;
        if (!marriageId) {
          throw new BadRequestException('Proposal is missing targetEntityId');
        }
        await this.personsService.removeMarriageInTransaction(tx, mutationCtx, marriageId);
        return marriageId;
      }

      case ProposalType.ADD_PARENT_RELATIONSHIP: {
        const childId = proposal.targetEntityId ?? validated.dto.childId;
        if (!childId) {
          throw new BadRequestException('Proposal is missing childId');
        }
        const created = await this.personsService.addParentChildInTransaction(tx, mutationCtx, {
          childId,
          type: validated.dto.type,
          notes: validated.dto.notes,
          parentId: validated.dto.parentId,
        });
        return created.id;
      }

      case ProposalType.ADD_CHILD_RELATIONSHIP: {
        const parentId = proposal.targetEntityId ?? validated.dto.parentId;
        if (!parentId) {
          throw new BadRequestException('Proposal is missing parentId');
        }
        const created = await this.personsService.addParentChildInTransaction(tx, mutationCtx, {
          parentId,
          type: validated.dto.type,
          notes: validated.dto.notes,
          childId: validated.dto.childId,
        });
        return created.id;
      }

      case ProposalType.REMOVE_PARENT_RELATIONSHIP:
      case ProposalType.REMOVE_CHILD_RELATIONSHIP: {
        const relationshipId = proposal.targetEntityId ?? validated.dto.relationshipId;
        if (!relationshipId) {
          throw new BadRequestException('Proposal is missing targetEntityId');
        }
        await this.personsService.removeParentChildInTransaction(tx, mutationCtx, relationshipId);
        return relationshipId;
      }
    }
  }
}
