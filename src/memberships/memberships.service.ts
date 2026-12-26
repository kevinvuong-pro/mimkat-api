import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';

import {
  ReviewMembershipDto,
  UpdateMembershipDto,
  RequestMembershipDto,
} from '@/memberships/dto/membership.dto';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { RbacService, SYSTEM_ADMIN_ROLE_NAME } from '@/rbac/rbac.service';
import { Prisma, MembershipRole, MembershipStatus } from '@/generated/prisma/client';

export interface ActiveMembershipScope {
  id: string;
  genealogyId: string;
  role: MembershipRole;
  branchId: null | string;
}

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly rbacService: RbacService,
  ) {}

  private async isSystemAdminUser(userId: string): Promise<boolean> {
    return this.rbacService.isSystemAdmin(userId);
  }

  async getManagedGenealogyScopes(userId: string): Promise<ActiveMembershipScope[]> {
    const isSysAdmin = await this.isSystemAdminUser(userId);
    if (isSysAdmin) return [];
    const rows = await this.prisma.genealogyMembership.findMany({
      select: { id: true, role: true, branchId: true, genealogyId: true },
      where: {
        userId,
        status: MembershipStatus.APPROVED,
        role: { in: [MembershipRole.GENEALOGY_ADMIN, MembershipRole.BRANCH_ADMIN] },
      },
    });
    return rows;
  }

  async syncUserRolesFromMemberships(
    tx: Prisma.TransactionClient,
    targetUserId: string,
    actorId?: string,
  ): Promise<void> {
    if (
      typeof tx.genealogyMembership?.findMany !== 'function' ||
      typeof tx.role?.findMany !== 'function' ||
      typeof tx.userRole?.upsert !== 'function'
    ) {
      return;
    }

    const approved = await tx.genealogyMembership.findMany({
      select: { role: true },
      where: { userId: targetUserId, status: MembershipStatus.APPROVED },
    });
    const hasGenAdmin = approved.some((m) => m.role === MembershipRole.GENEALOGY_ADMIN);
    const hasBranchAdmin = approved.some((m) => m.role === MembershipRole.BRANCH_ADMIN);

    const managedRoles = await tx.role.findMany({
      select: { id: true, name: true },
      where: { name: { in: ['genealogy-admin', 'branch-admin'] } },
    });
    for (const r of managedRoles) {
      const shouldHave =
        (r.name === 'genealogy-admin' && hasGenAdmin) ||
        (r.name === 'branch-admin' && hasBranchAdmin);
      if (shouldHave) {
        await tx.userRole.upsert({
          update: {},
          where: { userId_roleId: { roleId: r.id, userId: targetUserId } },
          create: {
            roleId: r.id,
            userId: targetUserId,
            assignedBy: actorId ?? null,
          },
        });
      } else {
        await tx.userRole.deleteMany({
          where: { roleId: r.id, userId: targetUserId },
        });
      }
    }
  }

  async getActiveMembership(
    userId: string,
    genealogyId: string,
  ): Promise<null | ActiveMembershipScope> {
    const membership = await this.prisma.genealogyMembership.findUnique({
      where: { userId_genealogyId: { userId, genealogyId } },
      select: { id: true, role: true, status: true, branchId: true, genealogyId: true },
    });
    if (!membership || membership.status !== MembershipStatus.APPROVED) return null;
    return {
      id: membership.id,
      role: membership.role,
      branchId: membership.branchId,
      genealogyId: membership.genealogyId,
    };
  }

  async getAccessibleGenealogyIds(userId: string): Promise<string[]> {
    const isSysAdmin = await this.isSystemAdminUser(userId);
    if (isSysAdmin) return [];

    const rows = await this.prisma.genealogyMembership.findMany({
      select: { genealogyId: true },
      where: { userId, status: MembershipStatus.APPROVED },
    });
    return rows.map((r) => r.genealogyId);
  }

  async assertCanReadGenealogy(
    userId: string,
    genealogyId: string,
  ): Promise<ActiveMembershipScope> {
    const isSysAdmin = await this.isSystemAdminUser(userId);
    if (isSysAdmin) {
      throw new ForbiddenException(
        'Quản trị viên hệ thống không được truy cập dữ liệu chi tiết bên trong gia phả',
      );
    }
    const membership = await this.getActiveMembership(userId, genealogyId);
    if (!membership) {
      throw new ForbiddenException(
        'Bạn chưa là thành viên được duyệt của dòng họ này nên không có quyền xem dữ liệu',
      );
    }
    return membership;
  }

  async assertCanManageGenealogy(
    userId: string,
    genealogyId: string,
  ): Promise<ActiveMembershipScope> {
    const membership = await this.assertCanReadGenealogy(userId, genealogyId);
    if (membership.role !== MembershipRole.GENEALOGY_ADMIN) {
      throw new ForbiddenException(
        'Chỉ quản trị viên dòng họ (Genealogy Admin) mới có quyền thực hiện thao tác này',
      );
    }
    return membership;
  }

  async assertCanManageBranch(
    userId: string,
    genealogyId: string,
    branchId: null | string,
  ): Promise<ActiveMembershipScope> {
    const membership = await this.assertCanReadGenealogy(userId, genealogyId);
    if (membership.role === MembershipRole.GENEALOGY_ADMIN) {
      return membership;
    }
    if (
      membership.role === MembershipRole.BRANCH_ADMIN &&
      membership.branchId &&
      branchId &&
      membership.branchId === branchId
    ) {
      return membership;
    }
    throw new ForbiddenException(
      'Bạn không có quyền quản lý dữ liệu ngoài phạm vi chi họ được giao',
    );
  }

  async canManageAnyInGenealogy(userId: string, genealogyId: string): Promise<boolean> {
    const membership = await this.getActiveMembership(userId, genealogyId);
    if (!membership) return false;
    return (
      membership.role === MembershipRole.GENEALOGY_ADMIN ||
      membership.role === MembershipRole.BRANCH_ADMIN
    );
  }

  async discoverGenealogies(userId: string, search?: string) {
    const query = search?.trim();
    const where: Prisma.GenealogyWhereInput = {
      deletedAt: null,
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: 'insensitive' } },
              { surname: { contains: query, mode: 'insensitive' } },
              { originPlace: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [genealogies, myMemberships] = await Promise.all([
      this.prisma.genealogy.findMany({
        where,
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          slug: true,
          surname: true,
          visibility: true,
          description: true,
          originPlace: true,
          _count: {
            select: {
              branches: { where: { deletedAt: null } },
            },
          },
          branches: {
            where: { deletedAt: null },
            orderBy: { orderIndex: 'asc' },
            select: { id: true, code: true, name: true },
          },
        },
      }),
      this.prisma.genealogyMembership.findMany({
        where: { userId },
        select: {
          id: true,
          role: true,
          status: true,
          branchId: true,
          reviewNote: true,
          genealogyId: true,
        },
      }),
    ]);

    const membershipMap = new Map(myMemberships.map((m) => [m.genealogyId, m]));

    return genealogies.map((g) => ({
      ...g,
      myMembership: membershipMap.get(g.id) ?? null,
    }));
  }

  async listMyMemberships(userId: string) {
    return this.prisma.genealogyMembership.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        reviewedBy: { select: { id: true, email: true, fullName: true } },
        genealogy: {
          select: {
            id: true,
            name: true,
            slug: true,
            surname: true,
            visibility: true,
            originPlace: true,
          },
        },
      },
    });
  }

  async requestJoin(userId: string, dto: RequestMembershipDto) {
    const isSysAdmin = await this.isSystemAdminUser(userId);
    if (isSysAdmin) {
      throw new ForbiddenException(
        `Tài khoản ${SYSTEM_ADMIN_ROLE_NAME} không được gửi yêu cầu tham gia dòng họ`,
      );
    }

    const genealogy = await this.prisma.genealogy.findFirst({
      select: { id: true, name: true },
      where: { deletedAt: null, id: dto.genealogyId },
    });
    if (!genealogy) throw new NotFoundException('Không tìm thấy dòng họ');

    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: dto.branchId, genealogyId: dto.genealogyId },
      });
      if (!branch) {
        throw new BadRequestException('Chi họ không thuộc dòng họ đã chọn');
      }
    }

    const existing = await this.prisma.genealogyMembership.findUnique({
      where: { userId_genealogyId: { userId, genealogyId: dto.genealogyId } },
    });

    if (existing) {
      if (existing.status === MembershipStatus.APPROVED) {
        throw new ConflictException('Bạn đã là thành viên của dòng họ này');
      }
      if (existing.status === MembershipStatus.PENDING) {
        throw new ConflictException('Bạn đang có một yêu cầu chờ duyệt cho dòng họ này');
      }

      // Allow re-applying after rejection
      return this.prisma.$transaction(async (tx) => {
        const updated = await tx.genealogyMembership.update({
          where: { id: existing.id },
          include: {
            branch: { select: { id: true, name: true } },
            genealogy: { select: { id: true, name: true } },
          },
          data: {
            reviewedAt: null,
            reviewNote: null,
            reviewedById: null,
            role: MembershipRole.MEMBER,
            branchId: dto.branchId ?? null,
            status: MembershipStatus.PENDING,
            requestNote: dto.requestNote?.trim() || null,
          },
        });
        await this.auditService.record(
          {
            actorId: userId,
            afterData: updated,
            beforeData: existing,
            entityId: updated.id,
            action: 'RE_REQUEST_JOIN',
            genealogyId: dto.genealogyId,
            reason: dto.requestNote ?? null,
            entityType: 'GenealogyMembership',
          },
          tx,
        );
        return updated;
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.genealogyMembership.create({
        include: {
          branch: { select: { id: true, name: true } },
          genealogy: { select: { id: true, name: true } },
        },
        data: {
          userId,
          role: MembershipRole.MEMBER,
          genealogyId: dto.genealogyId,
          branchId: dto.branchId ?? null,
          status: MembershipStatus.PENDING,
          requestNote: dto.requestNote?.trim() || null,
        },
      });
      await this.auditService.record(
        {
          actorId: userId,
          afterData: created,
          entityId: created.id,
          action: 'REQUEST_JOIN',
          genealogyId: dto.genealogyId,
          reason: dto.requestNote ?? null,
          entityType: 'GenealogyMembership',
        },
        tx,
      );
      return created;
    });
  }

  async cancelMyRequest(userId: string, membershipId: string) {
    const existing = await this.prisma.genealogyMembership.findUnique({
      where: { id: membershipId },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy yêu cầu tham gia');
    if (existing.userId !== userId) {
      throw new ForbiddenException('Bạn chỉ có thể hủy yêu cầu của chính mình');
    }
    if (existing.status !== MembershipStatus.PENDING) {
      throw new BadRequestException('Chỉ có thể hủy yêu cầu đang ở trạng thái chờ duyệt');
    }

    await this.prisma.genealogyMembership.delete({ where: { id: membershipId } });
    return { deleted: true, id: membershipId };
  }

  async listByGenealogy(
    actorId: string,
    genealogyId: string,
    filters?: { branchId?: string; status?: MembershipStatus },
  ) {
    const actorMembership = await this.assertCanReadGenealogy(actorId, genealogyId);
    if (actorMembership.role === MembershipRole.MEMBER) {
      throw new ForbiddenException(
        'Chỉ quản trị viên dòng họ hoặc chi họ mới xem được danh sách này',
      );
    }

    const where: Prisma.GenealogyMembershipWhereInput = {
      genealogyId,
      ...(filters?.status ? { status: filters.status } : {}),
    };

    if (actorMembership.role === MembershipRole.BRANCH_ADMIN) {
      if (!actorMembership.branchId) {
        throw new ForbiddenException('Tài khoản quản trị chi họ chưa được gán chi họ cụ thể');
      }
      where.branchId = actorMembership.branchId;
    } else if (filters?.branchId) {
      where.branchId = filters.branchId;
    }

    return this.prisma.genealogyMembership.findMany({
      where,
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: {
        branch: { select: { id: true, code: true, name: true } },
        reviewedBy: { select: { id: true, email: true, fullName: true } },
        user: { select: { id: true, email: true, avatar: true, fullName: true, username: true } },
      },
    });
  }

  async reviewMembership(
    actorId: string,
    membershipId: string,
    decision: 'APPROVED' | 'REJECTED',
    dto: ReviewMembershipDto,
  ) {
    const target = await this.prisma.genealogyMembership.findUnique({
      where: { id: membershipId },
      include: { genealogy: { select: { id: true, name: true } } },
    });
    if (!target) throw new NotFoundException('Không tìm thấy yêu cầu tham gia');
    if (target.status !== MembershipStatus.PENDING) {
      throw new BadRequestException('Yêu cầu này đã được xử lý trước đó');
    }

    const actorMembership = await this.assertCanManageBranch(
      actorId,
      target.genealogyId,
      target.branchId,
    );

    const nextRole =
      decision === 'APPROVED' ? (dto.role ?? MembershipRole.MEMBER) : MembershipRole.MEMBER;
    const nextBranchId = dto.branchId !== undefined ? dto.branchId : target.branchId;

    if (
      actorMembership.role === MembershipRole.BRANCH_ADMIN &&
      nextRole !== MembershipRole.MEMBER
    ) {
      throw new ForbiddenException(
        'Quản trị viên chi họ chỉ có thể duyệt vai trò Thành viên (MEMBER)',
      );
    }

    if (nextBranchId) {
      const branch = await this.prisma.branch.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: nextBranchId, genealogyId: target.genealogyId },
      });
      if (!branch) throw new BadRequestException('Chi họ không thuộc dòng họ này');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.genealogyMembership.update({
        where: { id: membershipId },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          reviewedBy: { select: { id: true, email: true, fullName: true } },
          user: { select: { id: true, email: true, avatar: true, fullName: true, username: true } },
        },
        data: {
          role: nextRole,
          reviewedById: actorId,
          branchId: nextBranchId,
          reviewedAt: new Date(),
          reviewNote: dto.reviewNote?.trim() || null,
          status: decision === 'APPROVED' ? MembershipStatus.APPROVED : MembershipStatus.REJECTED,
        },
      });

      await this.syncUserRolesFromMemberships(tx, target.userId, actorId);

      await this.auditService.record(
        {
          actorId,
          afterData: updated,
          beforeData: target,
          approverId: actorId,
          entityId: membershipId,
          reason: dto.reviewNote ?? null,
          genealogyId: target.genealogyId,
          entityType: 'GenealogyMembership',
          action: decision === 'APPROVED' ? 'APPROVE_MEMBERSHIP' : 'REJECT_MEMBERSHIP',
        },
        tx,
      );

      return updated;
    });
  }

  async updateMembership(actorId: string, membershipId: string, dto: UpdateMembershipDto) {
    const target = await this.prisma.genealogyMembership.findUnique({
      where: { id: membershipId },
    });
    if (!target) throw new NotFoundException('Không tìm thấy thành viên');
    if (target.status !== MembershipStatus.APPROVED) {
      throw new BadRequestException('Chỉ có thể cập nhật vai trò cho thành viên đã được duyệt');
    }

    await this.assertCanManageGenealogy(actorId, target.genealogyId);

    if (dto.role === MembershipRole.BRANCH_ADMIN) {
      const effectiveBranchId = dto.branchId !== undefined ? dto.branchId : target.branchId;
      if (!effectiveBranchId) {
        throw new BadRequestException(
          'Quản trị viên chi họ bắt buộc phải được gán vào một chi họ cụ thể',
        );
      }
    }

    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: dto.branchId, genealogyId: target.genealogyId },
      });
      if (!branch) throw new BadRequestException('Chi họ không thuộc dòng họ này');
    }

    if (
      target.role === MembershipRole.GENEALOGY_ADMIN &&
      dto.role &&
      dto.role !== MembershipRole.GENEALOGY_ADMIN
    ) {
      const adminCount = await this.prisma.genealogyMembership.count({
        where: {
          genealogyId: target.genealogyId,
          status: MembershipStatus.APPROVED,
          role: MembershipRole.GENEALOGY_ADMIN,
        },
      });
      if (adminCount <= 1) {
        throw new BadRequestException('Không thể hạ quyền quản trị viên duy nhất của dòng họ');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.genealogyMembership.update({
        where: { id: membershipId },
        data: {
          ...(dto.role !== undefined ? { role: dto.role } : {}),
          ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          user: { select: { id: true, email: true, avatar: true, fullName: true, username: true } },
        },
      });

      await this.syncUserRolesFromMemberships(tx, target.userId, actorId);

      await this.auditService.record(
        {
          actorId,
          afterData: updated,
          beforeData: target,
          entityId: membershipId,
          action: 'UPDATE_MEMBERSHIP',
          genealogyId: target.genealogyId,
          entityType: 'GenealogyMembership',
        },
        tx,
      );

      return updated;
    });
  }

  async removeMembership(actorId: string, membershipId: string) {
    const target = await this.prisma.genealogyMembership.findUnique({
      where: { id: membershipId },
    });
    if (!target) throw new NotFoundException('Không tìm thấy thành viên');

    await this.assertCanManageGenealogy(actorId, target.genealogyId);

    if (
      target.status === MembershipStatus.APPROVED &&
      target.role === MembershipRole.GENEALOGY_ADMIN
    ) {
      const adminCount = await this.prisma.genealogyMembership.count({
        where: {
          genealogyId: target.genealogyId,
          status: MembershipStatus.APPROVED,
          role: MembershipRole.GENEALOGY_ADMIN,
        },
      });
      if (adminCount <= 1) {
        throw new BadRequestException('Không thể xóa quản trị viên duy nhất của dòng họ');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.genealogyMembership.delete({ where: { id: membershipId } });
      await this.syncUserRolesFromMemberships(tx, target.userId, actorId);
      await this.auditService.record(
        {
          actorId,
          beforeData: target,
          entityId: membershipId,
          action: 'REMOVE_MEMBERSHIP',
          genealogyId: target.genealogyId,
          entityType: 'GenealogyMembership',
        },
        tx,
      );
    });

    return { deleted: true, id: membershipId };
  }
}
