import {
  Logger,
  Optional,
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';

import {
  Prisma,
  AuditScope,
  GenealogyRole,
  ProposalStatus,
  MembershipStatus,
  DocumentAccessLevel,
} from '@/generated/prisma/client';
import type {
  CreateGenealogyDto,
  UpdateGenealogyDto,
  ReviewMembershipDto,
  CreateJoinRequestDto,
  TransferOwnershipDto,
  UpdateMembershipRoleDto,
} from '@/genealogies/dto/genealogy.dto';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { StorageService } from '@/storage/storage.service';
import { replaceEntityAvatar } from '@/genealogies/avatar-upload.util';
import { GenealogyAuthService } from '@/genealogies/genealogy-auth.service';
import { ImageProcessingService } from '@/image-processing/image-processing.service';
import { resolveUserAvatar, resolveAvatarFromConfig } from '@/common/utils/avatar.util';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

@Injectable()
export class GenealogiesService {
  private readonly logger = new Logger(GenealogiesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly genealogyAuth: GenealogyAuthService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly storage?: StorageService,
    @Optional() private readonly imageProcessing?: ImageProcessingService,
  ) {}

  private serializeSummary(
    genealogy: {
      id: string;
      name: string;
      createdAt: Date;
      updatedAt: Date;
      version: number;
      avatar: null | string;
      isDiscoverable: boolean;
      coverImage: null | string;
      description: null | string;
      _count: { persons: number; memberships: number };
      owner: {
        id: string;
        avatar: null | string;
        fullName: null | string;
        username: null | string;
      };
    },
    myRole: GenealogyRole,
  ) {
    return {
      myRole,
      id: genealogy.id,
      name: genealogy.name,
      version: genealogy.version,
      createdAt: genealogy.createdAt,
      updatedAt: genealogy.updatedAt,
      coverImage: genealogy.coverImage,
      description: genealogy.description,
      personsCount: genealogy._count.persons,
      isDiscoverable: genealogy.isDiscoverable,
      membersCount: genealogy._count.memberships,
      owner: resolveUserAvatar(genealogy.owner, this.config),
      avatar: resolveAvatarFromConfig(genealogy.avatar, this.config),
    };
  }

  async listMine(
    userId: string,
    pagination: PaginationParams,
    filters?: { search?: string; role?: GenealogyRole },
  ) {
    const query = filters?.search?.trim();
    const where: Prisma.GenealogyMembershipWhereInput = {
      userId,
      status: MembershipStatus.APPROVED,
      ...(filters?.role ? { role: filters.role } : {}),
      genealogy: {
        deletedAt: null,
        ...(query
          ? {
              OR: [
                { name: { contains: query, mode: 'insensitive' } },
                { description: { contains: query, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
    };

    const [memberships, total] = await Promise.all([
      this.prisma.genealogyMembership.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ genealogy: { updatedAt: 'desc' } }, { genealogyId: 'asc' }],
        include: {
          genealogy: {
            include: {
              owner: { select: { id: true, avatar: true, fullName: true, username: true } },
              _count: {
                select: {
                  persons: { where: { deletedAt: null } },
                  memberships: { where: { status: MembershipStatus.APPROVED } },
                },
              },
            },
          },
        },
      }),
      this.prisma.genealogyMembership.count({ where }),
    ]);

    const items = memberships.map((m) => this.serializeSummary(m.genealogy, m.role));

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  /**
   * Minimal discovery catalog ONLY.
   * Non-members NEVER receive persons, tree data, member lists, milestones, or documents.
   */
  async discover(userId: string, pagination: PaginationParams, search?: string) {
    const query = search?.trim();
    const where: Prisma.GenealogyWhereInput = {
      deletedAt: null,
      isDiscoverable: true,
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: 'insensitive' } },
              { description: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [genealogies, total] = await Promise.all([
      this.prisma.genealogy.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          avatar: true,
          createdAt: true,
          description: true,
          owner: { select: { id: true, avatar: true, fullName: true, username: true } },
          memberships: {
            where: { userId },
            select: { id: true, role: true, status: true },
          },
        },
      }),
      this.prisma.genealogy.count({ where }),
    ]);

    const items = genealogies.map((g) => ({
      id: g.id,
      name: g.name,
      createdAt: g.createdAt,
      description: g.description,
      myMembership: g.memberships[0] ?? null,
      owner: resolveUserAvatar(g.owner, this.config),
      avatar: resolveAvatarFromConfig(g.avatar, this.config),
    }));

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async create(userId: string, dto: CreateGenealogyDto) {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.genealogy.create({
        data: {
          name: dto.name,
          ownerId: userId,
          avatar: dto.avatar ?? null,
          coverImage: dto.coverImage ?? null,
          description: dto.description ?? null,
          isDiscoverable: dto.isDiscoverable ?? true,
        },
      });

      await tx.genealogyMembership.create({
        data: {
          userId,
          reviewedById: userId,
          reviewedAt: new Date(),
          genealogyId: created.id,
          role: GenealogyRole.OWNER,
          status: MembershipStatus.APPROVED,
        },
      });

      await this.auditService.log(
        {
          actorId: userId,
          entityId: created.id,
          entityType: 'GENEALOGY',
          genealogyId: created.id,
          action: 'GENEALOGY_CREATED',
          scope: AuditScope.GENEALOGY,
          metadata: { name: created.name },
        },
        tx,
      );

      const full = await tx.genealogy.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          owner: { select: { id: true, avatar: true, fullName: true, username: true } },
          _count: {
            select: {
              persons: { where: { deletedAt: null } },
              memberships: { where: { status: MembershipStatus.APPROVED } },
            },
          },
        },
      });

      return this.serializeSummary(full, GenealogyRole.OWNER);
    });
  }

  async getById(genealogyId: string, userId: string) {
    const membership = await this.genealogyAuth.requireMember(genealogyId, userId);
    const isAdmin = this.genealogyAuth.isAdminRole(membership.role);

    const genealogy = await this.prisma.genealogy.findFirst({
      where: { deletedAt: null, id: genealogyId },
      include: {
        owner: { select: { id: true, avatar: true, fullName: true, username: true } },
        _count: {
          select: {
            persons: { where: { deletedAt: null } },
            milestones: { where: { deletedAt: null } },
            memberships: { where: { status: MembershipStatus.APPROVED } },
            documents: {
              where: {
                deletedAt: null,
                ...(isAdmin ? {} : { accessLevel: DocumentAccessLevel.ALL_MEMBERS }),
              },
            },
          },
        },
      },
    });

    if (!genealogy) throw new NotFoundException('Genealogy not found');

    const [pendingMembersCount, pendingProposalsCount] = isAdmin
      ? await Promise.all([
          this.prisma.genealogyMembership.count({
            where: { genealogyId, status: MembershipStatus.PENDING },
          }),
          this.prisma.changeProposal.count({
            where: { genealogyId, status: ProposalStatus.PENDING },
          }),
        ])
      : [0, 0];

    return {
      id: genealogy.id,
      name: genealogy.name,
      myRole: membership.role,
      version: genealogy.version,
      createdAt: genealogy.createdAt,
      updatedAt: genealogy.updatedAt,
      coverImage: genealogy.coverImage,
      description: genealogy.description,
      isDiscoverable: genealogy.isDiscoverable,
      owner: resolveUserAvatar(genealogy.owner, this.config),
      avatar: resolveAvatarFromConfig(genealogy.avatar, this.config),
      counts: {
        persons: genealogy._count.persons,
        pendingMembers: pendingMembersCount,
        documents: genealogy._count.documents,
        members: genealogy._count.memberships,
        milestones: genealogy._count.milestones,
        pendingProposals: pendingProposalsCount,
      },
    };
  }

  async update(genealogyId: string, userId: string, dto: UpdateGenealogyDto) {
    const membership = await this.genealogyAuth.requireAdmin(genealogyId, userId);

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.genealogy.findFirst({
        where: { deletedAt: null, id: genealogyId },
      });
      if (!current) throw new NotFoundException('Genealogy not found');
      if (dto.expectedVersion !== undefined && current.version !== dto.expectedVersion) {
        throw new ConflictException('Genealogy was modified by another user. Please refresh.');
      }

      const updated = await tx.genealogy.update({
        where: { id: genealogyId },
        include: {
          owner: { select: { id: true, avatar: true, fullName: true, username: true } },
          _count: {
            select: {
              persons: { where: { deletedAt: null } },
              memberships: { where: { status: MembershipStatus.APPROVED } },
            },
          },
        },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.avatar !== undefined ? { avatar: dto.avatar } : {}),
          ...(dto.coverImage !== undefined ? { coverImage: dto.coverImage } : {}),
          ...(dto.isDiscoverable !== undefined ? { isDiscoverable: dto.isDiscoverable } : {}),
          version: { increment: 1 },
        },
      });

      await this.auditService.log(
        {
          genealogyId,
          actorId: userId,
          entityId: genealogyId,
          entityType: 'GENEALOGY',
          action: 'GENEALOGY_UPDATED',
          scope: AuditScope.GENEALOGY,
          metadata: {
            fields: Object.keys(dto).filter((k) => k !== 'expectedVersion'),
          },
        },
        tx,
      );

      return this.serializeSummary(updated, membership.role);
    });
  }

  async remove(genealogyId: string, userId: string) {
    await this.genealogyAuth.requireOwner(genealogyId, userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.genealogy.update({
        where: { id: genealogyId },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });

      await this.auditService.log(
        {
          genealogyId,
          actorId: userId,
          entityId: genealogyId,
          entityType: 'GENEALOGY',
          action: 'GENEALOGY_DELETED',
          scope: AuditScope.GENEALOGY,
        },
        tx,
      );
    });

    return { deleted: true };
  }

  async transferOwnership(genealogyId: string, userId: string, dto: TransferOwnershipDto) {
    if (!dto.confirmed) {
      throw new BadRequestException('Ownership transfer must be explicitly confirmed');
    }
    if (dto.newOwnerUserId === userId) {
      throw new BadRequestException('You are already the owner of this genealogy');
    }

    await this.genealogyAuth.requireOwner(genealogyId, userId);

    return this.prisma.$transaction(async (tx) => {
      const targetMembership = await tx.genealogyMembership.findUnique({
        where: { genealogyId_userId: { genealogyId, userId: dto.newOwnerUserId } },
      });
      if (!targetMembership || targetMembership.status !== MembershipStatus.APPROVED) {
        throw new BadRequestException('Target user must be an approved member of this genealogy');
      }

      const currentOwnerMembership = await tx.genealogyMembership.findUnique({
        where: { genealogyId_userId: { userId, genealogyId } },
      });
      if (!currentOwnerMembership || currentOwnerMembership.role !== GenealogyRole.OWNER) {
        throw new ForbiddenException('Only the current owner can transfer ownership');
      }

      await tx.genealogyMembership.update({
        where: { id: currentOwnerMembership.id },
        data: { role: GenealogyRole.ADMIN, version: { increment: 1 } },
      });

      await tx.genealogyMembership.update({
        where: { id: targetMembership.id },
        data: { role: GenealogyRole.OWNER, version: { increment: 1 } },
      });

      const updatedGenealogy = await tx.genealogy.update({
        where: { id: genealogyId },
        data: { version: { increment: 1 }, ownerId: dto.newOwnerUserId },
      });

      await this.auditService.log(
        {
          genealogyId,
          actorId: userId,
          entityId: genealogyId,
          entityType: 'GENEALOGY',
          scope: AuditScope.GENEALOGY,
          action: 'OWNERSHIP_TRANSFERRED',
          metadata: { previousOwnerId: userId, newOwnerId: dto.newOwnerUserId },
        },
        tx,
      );

      return updatedGenealogy;
    });
  }

  // ============================================================
  // MEMBERSHIPS & JOIN REQUESTS
  // ============================================================

  async requestJoin(genealogyId: string, userId: string, dto: CreateJoinRequestDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const genealogy = await tx.genealogy.findFirst({
          select: { id: true, name: true },
          where: { deletedAt: null, id: genealogyId, isDiscoverable: true },
        });
        if (!genealogy) {
          throw new NotFoundException('Genealogy not found or not open for join requests');
        }

        const existing = await tx.genealogyMembership.findUnique({
          where: { genealogyId_userId: { userId, genealogyId } },
        });

        let membership;
        if (existing) {
          if (existing.status === MembershipStatus.APPROVED) {
            throw new ConflictException('You are already an approved member of this genealogy');
          }
          if (existing.status === MembershipStatus.PENDING) {
            throw new ConflictException(
              'You already have a pending join request for this genealogy',
            );
          }

          membership = await tx.genealogyMembership.update({
            where: { id: existing.id },
            data: {
              reviewedAt: null,
              reviewedById: null,
              rejectionReason: null,
              version: { increment: 1 },
              role: GenealogyRole.MEMBER,
              message: dto.message ?? null,
              status: MembershipStatus.PENDING,
            },
          });
        } else {
          membership = await tx.genealogyMembership.create({
            data: {
              userId,
              genealogyId,
              role: GenealogyRole.MEMBER,
              message: dto.message ?? null,
              status: MembershipStatus.PENDING,
            },
          });
        }

        await this.auditService.log(
          {
            genealogyId,
            actorId: userId,
            entityId: membership.id,
            scope: AuditScope.GENEALOGY,
            action: 'JOIN_REQUEST_SUBMITTED',
            entityType: 'GENEALOGY_MEMBERSHIP',
          },
          tx,
        );

        return membership;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('You already have a pending join request for this genealogy');
      }
      throw error;
    }
  }

  async listMyJoinRequests(
    userId: string,
    pagination: PaginationParams,
    status?: MembershipStatus,
  ) {
    const where: Prisma.GenealogyMembershipWhereInput = {
      userId,
      ...(status ? { status } : {}),
      genealogy: { deletedAt: null },
    };

    const [rows, total] = await Promise.all([
      this.prisma.genealogyMembership.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        include: {
          genealogy: {
            select: {
              id: true,
              name: true,
              avatar: true,
              description: true,
              owner: { select: { id: true, avatar: true, fullName: true, username: true } },
            },
          },
        },
      }),
      this.prisma.genealogyMembership.count({ where }),
    ]);

    const items = rows.map((row) => ({
      ...row,
      genealogy: row.genealogy
        ? {
            ...row.genealogy,
            owner: resolveUserAvatar(row.genealogy.owner, this.config),
            avatar: resolveAvatarFromConfig(row.genealogy.avatar, this.config),
          }
        : undefined,
    }));

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async cancelMyJoinRequest(genealogyId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.genealogyMembership.findFirst({
        select: { id: true },
        where: {
          userId,
          genealogyId,
          status: MembershipStatus.PENDING,
        },
      });
      if (!existing) {
        throw new NotFoundException('No pending join request found');
      }

      const updated = await tx.genealogyMembership.updateMany({
        where: { id: existing.id, status: MembershipStatus.PENDING },
        data: {
          version: { increment: 1 },
          status: MembershipStatus.CANCELLED,
        },
      });

      if (updated.count === 0) {
        throw new NotFoundException('No pending join request found');
      }

      await this.auditService.log(
        {
          genealogyId,
          actorId: userId,
          entityId: existing.id,
          scope: AuditScope.GENEALOGY,
          action: 'JOIN_REQUEST_CANCELLED',
          entityType: 'GENEALOGY_MEMBERSHIP',
        },
        tx,
      );

      return { cancelled: true };
    });
  }

  async listMembers(
    genealogyId: string,
    userId: string,
    pagination: PaginationParams,
    filters?: { search?: string; role?: GenealogyRole; status?: MembershipStatus },
  ) {
    const viewer = await this.genealogyAuth.requireMember(genealogyId, userId);
    const isAdmin = this.genealogyAuth.isAdminRole(viewer.role);

    // Non-admins can only view APPROVED members (cannot inspect pending/rejected requests)
    const effectiveStatus = isAdmin ? filters?.status : MembershipStatus.APPROVED;
    const query = filters?.search?.trim();

    const where: Prisma.GenealogyMembershipWhereInput = {
      genealogyId,
      ...(effectiveStatus ? { status: effectiveStatus } : {}),
      ...(filters?.role ? { role: filters.role } : {}),
      ...(query
        ? {
            user: {
              OR: [
                { fullName: { contains: query, mode: 'insensitive' } },
                { username: { contains: query, mode: 'insensitive' } },
                // Prevent email enumeration oracle by non-admin members
                ...(isAdmin ? [{ email: { contains: query, mode: 'insensitive' as const } }] : []),
              ],
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.genealogyMembership.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ status: 'asc' }, { role: 'asc' }, { createdAt: 'desc' }],
        include: {
          reviewedBy: { select: { id: true, avatar: true, fullName: true, username: true } },
          user: {
            select: {
              id: true,
              avatar: true,
              fullName: true,
              username: true,
              ...(isAdmin ? { email: true } : {}),
            },
          },
        },
      }),
      this.prisma.genealogyMembership.count({ where }),
    ]);

    const items = rows.map((row) => ({
      ...row,
      user: resolveUserAvatar(row.user, this.config),
      reviewedBy: resolveUserAvatar(row.reviewedBy, this.config),
    }));

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async reviewJoinRequest(
    genealogyId: string,
    membershipId: string,
    reviewerId: string,
    dto: ReviewMembershipDto,
  ) {
    await this.genealogyAuth.requireAdmin(genealogyId, reviewerId);

    return this.prisma.$transaction(async (tx) => {
      const target = await tx.genealogyMembership.findFirst({
        where: { genealogyId, id: membershipId },
      });
      if (!target) throw new NotFoundException('Membership request not found');

      if (target.status !== MembershipStatus.PENDING) {
        throw new ConflictException(`Membership request is already ${target.status}`);
      }

      // Atomic CAS to prevent two admins from concurrently handling the same request
      const updated = await tx.genealogyMembership.updateMany({
        where: {
          genealogyId,
          id: membershipId,
          status: MembershipStatus.PENDING,
          ...(dto.expectedVersion !== undefined ? { version: dto.expectedVersion } : {}),
        },
        data: {
          reviewedAt: new Date(),
          reviewedById: reviewerId,
          version: { increment: 1 },
          rejectionReason: dto.decision === 'REJECTED' ? (dto.rejectionReason ?? null) : null,
          status:
            dto.decision === 'APPROVED' ? MembershipStatus.APPROVED : MembershipStatus.REJECTED,
        },
      });

      if (updated.count === 0) {
        throw new ConflictException(
          'This join request was already processed by another admin. Please refresh.',
        );
      }

      await this.auditService.log(
        {
          genealogyId,
          actorId: reviewerId,
          entityId: membershipId,
          scope: AuditScope.GENEALOGY,
          entityType: 'GENEALOGY_MEMBERSHIP',
          action: dto.decision === 'APPROVED' ? 'JOIN_REQUEST_APPROVED' : 'JOIN_REQUEST_REJECTED',
          metadata: {
            targetUserId: target.userId,
            rejectionReason: dto.rejectionReason ?? null,
          },
        },
        tx,
      );

      return tx.genealogyMembership.findUnique({ where: { id: membershipId } });
    });
  }

  async updateMemberRole(
    genealogyId: string,
    membershipId: string,
    actorId: string,
    dto: UpdateMembershipRoleDto,
  ) {
    const actor = await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    if (dto.role === GenealogyRole.OWNER) {
      throw new BadRequestException('Use the transfer ownership endpoint to assign a new owner');
    }

    return this.prisma.$transaction(async (tx) => {
      const target = await tx.genealogyMembership.findFirst({
        where: { genealogyId, id: membershipId },
      });
      if (!target || target.status !== MembershipStatus.APPROVED) {
        throw new NotFoundException('Approved member not found');
      }

      if (target.role === GenealogyRole.OWNER) {
        throw new ConflictException(
          'Cannot change the owner role directly. Transfer ownership first.',
        );
      }

      // Only OWNER can promote/demote ADMINs
      if (
        (target.role === GenealogyRole.ADMIN || dto.role === GenealogyRole.ADMIN) &&
        actor.role !== GenealogyRole.OWNER
      ) {
        throw new ForbiddenException('Only the genealogy owner can manage admin roles');
      }

      // Protect last admin/owner
      if (target.role === GenealogyRole.ADMIN && dto.role === GenealogyRole.MEMBER) {
        const remainingManagers = await tx.genealogyMembership.count({
          where: {
            genealogyId,
            status: MembershipStatus.APPROVED,
            role: { in: [GenealogyRole.OWNER, GenealogyRole.ADMIN] },
          },
        });
        if (remainingManagers <= 1) {
          throw new ConflictException('At least one manager must remain in the genealogy');
        }
      }

      const updated = await tx.genealogyMembership.update({
        where: { id: membershipId },
        data: { role: dto.role, version: { increment: 1 } },
      });

      await this.auditService.log(
        {
          actorId,
          genealogyId,
          entityId: membershipId,
          scope: AuditScope.GENEALOGY,
          action: 'MEMBER_ROLE_UPDATED',
          entityType: 'GENEALOGY_MEMBERSHIP',
          metadata: {
            newRole: dto.role,
            previousRole: target.role,
            targetUserId: target.userId,
          },
        },
        tx,
      );

      return updated;
    });
  }

  private async cleanupDepartingMemberState(
    tx: Prisma.TransactionClient,
    genealogyId: string,
    departingUserId: string,
  ) {
    const [unlinked, cancelledProposals] = await Promise.all([
      tx.personAccountAssociation.deleteMany({
        where: { genealogyId, userId: departingUserId },
      }),
      tx.changeProposal.updateMany({
        data: { version: { increment: 1 }, status: ProposalStatus.CANCELLED },
        where: {
          genealogyId,
          status: ProposalStatus.PENDING,
          submittedById: departingUserId,
        },
      }),
    ]);

    return {
      unlinkedAccounts: unlinked.count,
      cancelledProposals: cancelledProposals.count,
    };
  }

  async revokeMember(genealogyId: string, membershipId: string, actorId: string) {
    const actor = await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    return this.prisma.$transaction(async (tx) => {
      const target = await tx.genealogyMembership.findFirst({
        where: { genealogyId, id: membershipId },
      });
      if (!target || target.status !== MembershipStatus.APPROVED) {
        throw new NotFoundException('Approved member not found');
      }

      if (target.role === GenealogyRole.OWNER) {
        throw new ConflictException('Cannot revoke the genealogy owner. Transfer ownership first.');
      }

      if (target.role === GenealogyRole.ADMIN && actor.role !== GenealogyRole.OWNER) {
        throw new ForbiddenException('Only the genealogy owner can revoke an admin');
      }

      const cleanup = await this.cleanupDepartingMemberState(tx, genealogyId, target.userId);

      const updated = await tx.genealogyMembership.update({
        where: { id: membershipId },
        data: {
          reviewedById: actorId,
          reviewedAt: new Date(),
          version: { increment: 1 },
          role: GenealogyRole.MEMBER,
          status: MembershipStatus.REVOKED,
        },
      });

      await this.auditService.log(
        {
          actorId,
          genealogyId,
          entityId: membershipId,
          action: 'MEMBER_REVOKED',
          scope: AuditScope.GENEALOGY,
          entityType: 'GENEALOGY_MEMBERSHIP',
          metadata: {
            ...cleanup,
            previousRole: target.role,
            targetUserId: target.userId,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async leaveGenealogy(genealogyId: string, userId: string) {
    const membership = await this.genealogyAuth.requireMember(genealogyId, userId);

    if (membership.role === GenealogyRole.OWNER) {
      throw new ConflictException(
        'The genealogy owner cannot leave directly. Transfer ownership or delete the genealogy first.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const cleanup = await this.cleanupDepartingMemberState(tx, genealogyId, userId);

      await tx.genealogyMembership.update({
        where: { id: membership.id },
        data: {
          version: { increment: 1 },
          role: GenealogyRole.MEMBER,
          status: MembershipStatus.CANCELLED,
        },
      });

      await this.auditService.log(
        {
          genealogyId,
          actorId: userId,
          action: 'MEMBER_LEFT',
          entityId: membership.id,
          scope: AuditScope.GENEALOGY,
          entityType: 'GENEALOGY_MEMBERSHIP',
          metadata: { ...cleanup, previousRole: membership.role },
        },
        tx,
      );

      return { left: true };
    });
  }

  async uploadAvatar(genealogyId: string, actorUserId: string, file: Express.Multer.File) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorUserId);

    const existing = await this.prisma.genealogy.findFirst({
      select: { id: true, avatar: true },
      where: { deletedAt: null, id: genealogyId },
    });
    if (!existing) {
      throw new NotFoundException('Genealogy not found');
    }

    return replaceEntityAvatar(
      {
        config: this.config,
        logger: this.logger,
        storage: this.storage,
        imageProcessing: this.imageProcessing,
      },
      {
        file,
        errorLabel: 'genealogy avatar',
        previousAvatar: existing.avatar,
        storageKey: `genealogies/avatars/${genealogyId}-${randomUUID()}.webp`,
        persist: (avatarKey) =>
          this.prisma.$transaction(async (tx) => {
            const updated = await tx.genealogy.updateMany({
              where: { deletedAt: null, id: genealogyId },
              data: { avatar: avatarKey, version: { increment: 1 } },
            });
            if (updated.count === 0) {
              throw new NotFoundException('Genealogy not found');
            }

            await this.auditService.log(
              {
                genealogyId,
                actorId: actorUserId,
                entityId: genealogyId,
                entityType: 'GENEALOGY',
                action: 'GENEALOGY_UPDATED',
                scope: AuditScope.GENEALOGY,
                metadata: { avatarUpdated: true },
              },
              tx,
            );
          }),
      },
    );
  }

  async listAuditLogs(
    genealogyId: string,
    userId: string,
    pagination: PaginationParams,
    filters?: { action?: string; entityId?: string; entityType?: string },
  ) {
    await this.genealogyAuth.requireAdmin(genealogyId, userId);
    return this.auditService.listGenealogyLogs(genealogyId, pagination, filters);
  }
}
