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
import { PrismaService } from '@/prisma/prisma.service';
import { RbacService, SYSTEM_ADMIN_ROLE_NAME } from '@/rbac/rbac.service';
import { Prisma, MembershipRole, MembershipStatus } from '@/generated/prisma/client';

export interface ActiveMembershipScope {
  id: string;
  genealogyId: string;
  role: MembershipRole;
}

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
  ) {}

  private async isSystemAdminUser(userId: string): Promise<boolean> {
    return this.rbacService.isSystemAdmin(userId);
  }

  async getManagedGenealogyScopes(userId: string): Promise<ActiveMembershipScope[]> {
    const isSysAdmin = await this.isSystemAdminUser(userId);
    if (isSysAdmin) return [];
    return this.prisma.genealogyMembership.findMany({
      select: { id: true, role: true, genealogyId: true },
      where: {
        userId,
        role: MembershipRole.ADMIN,
        status: MembershipStatus.APPROVED,
      },
    });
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
    const hasAdmin = approved.some((m) => m.role === MembershipRole.ADMIN);

    const managedRoles = await tx.role.findMany({
      where: { name: 'admin' },
      select: { id: true, name: true },
    });
    for (const r of managedRoles) {
      if (hasAdmin) {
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
      select: { id: true, role: true, status: true, genealogyId: true },
    });
    if (!membership || membership.status !== MembershipStatus.APPROVED) return null;
    return {
      id: membership.id,
      role: membership.role,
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
    if (membership.role !== MembershipRole.ADMIN) {
      throw new ForbiddenException(
        'Chỉ quản trị viên gia phả (Admin) mới có quyền thực hiện thao tác này',
      );
    }
    return membership;
  }

  async canManageAnyInGenealogy(userId: string, genealogyId: string): Promise<boolean> {
    const membership = await this.getActiveMembership(userId, genealogyId);
    if (!membership) return false;
    return membership.role === MembershipRole.ADMIN;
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
          surname: true,
          description: true,
          originPlace: true,
          _count: {
            select: {
              persons: { where: { deletedAt: null } },
            },
          },
        },
      }),
      this.prisma.genealogyMembership.findMany({
        where: { userId },
        select: {
          id: true,
          role: true,
          status: true,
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
    if (!genealogy) throw new NotFoundException('Không tìm thấy gia phả');

    const existing = await this.prisma.genealogyMembership.findUnique({
      where: { userId_genealogyId: { userId, genealogyId: dto.genealogyId } },
    });

    if (existing) {
      if (existing.status === MembershipStatus.APPROVED) {
        throw new ConflictException('Bạn đã là thành viên của gia phả này');
      }
      if (existing.status === MembershipStatus.PENDING) {
        throw new ConflictException('Bạn đang có một yêu cầu chờ duyệt cho gia phả này');
      }

      return this.prisma.genealogyMembership.update({
        where: { id: existing.id },
        include: {
          genealogy: { select: { id: true, name: true } },
        },
        data: {
          reviewedAt: null,
          reviewNote: null,
          reviewedById: null,
          role: MembershipRole.MEMBER,
          status: MembershipStatus.PENDING,
          requestNote: dto.requestNote?.trim() || null,
        },
      });
    }

    return this.prisma.genealogyMembership.create({
      include: {
        genealogy: { select: { id: true, name: true } },
      },
      data: {
        userId,
        role: MembershipRole.MEMBER,
        genealogyId: dto.genealogyId,
        status: MembershipStatus.PENDING,
        requestNote: dto.requestNote?.trim() || null,
      },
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
    filters?: { status?: MembershipStatus },
  ) {
    await this.assertCanManageGenealogy(actorId, genealogyId);

    const where: Prisma.GenealogyMembershipWhereInput = {
      genealogyId,
      ...(filters?.status ? { status: filters.status } : {}),
    };

    return this.prisma.genealogyMembership.findMany({
      where,
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: {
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

    await this.assertCanManageGenealogy(actorId, target.genealogyId);

    const nextRole =
      decision === 'APPROVED' ? (dto.role ?? MembershipRole.MEMBER) : MembershipRole.MEMBER;

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.genealogyMembership.update({
        where: { id: membershipId },
        include: {
          reviewedBy: { select: { id: true, email: true, fullName: true } },
          user: { select: { id: true, email: true, avatar: true, fullName: true, username: true } },
        },
        data: {
          role: nextRole,
          reviewedById: actorId,
          reviewedAt: new Date(),
          reviewNote: dto.reviewNote?.trim() || null,
          status: decision === 'APPROVED' ? MembershipStatus.APPROVED : MembershipStatus.REJECTED,
        },
      });

      await this.syncUserRolesFromMemberships(tx, target.userId, actorId);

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

    if (target.role === MembershipRole.ADMIN && dto.role && dto.role !== MembershipRole.ADMIN) {
      const adminCount = await this.prisma.genealogyMembership.count({
        where: {
          role: MembershipRole.ADMIN,
          genealogyId: target.genealogyId,
          status: MembershipStatus.APPROVED,
        },
      });
      if (adminCount <= 1) {
        throw new BadRequestException('Không thể hạ quyền quản trị viên duy nhất của gia phả');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.genealogyMembership.update({
        where: { id: membershipId },
        data: {
          ...(dto.role !== undefined ? { role: dto.role } : {}),
        },
        include: {
          user: { select: { id: true, email: true, avatar: true, fullName: true, username: true } },
        },
      });

      await this.syncUserRolesFromMemberships(tx, target.userId, actorId);

      return updated;
    });
  }

  async removeMembership(actorId: string, membershipId: string) {
    const target = await this.prisma.genealogyMembership.findUnique({
      where: { id: membershipId },
    });
    if (!target) throw new NotFoundException('Không tìm thấy thành viên');

    await this.assertCanManageGenealogy(actorId, target.genealogyId);

    if (target.status === MembershipStatus.APPROVED && target.role === MembershipRole.ADMIN) {
      const adminCount = await this.prisma.genealogyMembership.count({
        where: {
          role: MembershipRole.ADMIN,
          genealogyId: target.genealogyId,
          status: MembershipStatus.APPROVED,
        },
      });
      if (adminCount <= 1) {
        throw new BadRequestException('Không thể xóa quản trị viên duy nhất của gia phả');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.genealogyMembership.delete({ where: { id: membershipId } });
      await this.syncUserRolesFromMemberships(tx, target.userId, actorId);
    });

    return { deleted: true, id: membershipId };
  }
}
