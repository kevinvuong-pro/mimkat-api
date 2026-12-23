import { Injectable, ForbiddenException } from '@nestjs/common';

import {
  GenealogyMemberRole,
  GenealogyVisibility,
  CrossGenealogyAccessLevel,
} from '@/generated/prisma/client';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';

export type EffectiveAccessLevel = 'NONE' | 'VIEW' | 'ADMIN' | 'EDITOR' | 'PROPOSE';

const ACCESS_RANK: Record<EffectiveAccessLevel, number> = {
  NONE: 0,
  VIEW: 1,
  ADMIN: 4,
  EDITOR: 3,
  PROPOSE: 2,
};

const MEMBER_ROLE_TO_LEVEL: Record<GenealogyMemberRole, EffectiveAccessLevel> = {
  GUEST: 'VIEW',
  EDITOR: 'EDITOR',
  MEMBER: 'PROPOSE',
  BRANCH_ADMIN: 'EDITOR',
  GENEALOGY_ADMIN: 'ADMIN',
};

const GRANT_TO_LEVEL: Record<CrossGenealogyAccessLevel, EffectiveAccessLevel> = {
  VIEW: 'VIEW',
  ADMIN: 'ADMIN',
  EDITOR: 'EDITOR',
  PROPOSE: 'PROPOSE',
};

@Injectable()
export class ScopedAuthorizationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
  ) {}

  async isSystemAdmin(userId: string): Promise<boolean> {
    return this.rbacService.hasPermission(userId, '*', '*');
  }

  async getGenealogyAccessLevel(
    userId: string,
    genealogyId: string,
  ): Promise<EffectiveAccessLevel> {
    if (await this.isSystemAdmin(userId)) {
      return 'ADMIN';
    }

    const now = new Date();
    const [genealogy, member, grant] = await Promise.all([
      this.prisma.genealogy.findFirst({
        where: { deletedAt: null, id: genealogyId },
        select: { id: true, visibility: true, createdById: true },
      }),
      this.prisma.genealogyMember.findUnique({
        select: { role: true },
        where: { genealogyId_userId: { userId, genealogyId } },
      }),
      this.prisma.genealogyAccess.findUnique({
        select: { expiresAt: true, accessLevel: true },
        where: { genealogyId_userId: { userId, genealogyId } },
      }),
    ]);

    if (!genealogy) return 'NONE';
    if (genealogy.createdById === userId) return 'ADMIN';

    let level: EffectiveAccessLevel =
      genealogy.visibility === GenealogyVisibility.PUBLIC ? 'VIEW' : 'NONE';

    if (member) {
      const memberLevel = MEMBER_ROLE_TO_LEVEL[member.role];
      if (ACCESS_RANK[memberLevel] > ACCESS_RANK[level]) level = memberLevel;
    }

    if (grant && (!grant.expiresAt || grant.expiresAt > now)) {
      const grantLevel = GRANT_TO_LEVEL[grant.accessLevel];
      if (ACCESS_RANK[grantLevel] > ACCESS_RANK[level]) level = grantLevel;
    }

    return level;
  }

  async assertGenealogyAccess(
    userId: string,
    genealogyId: string,
    required: Exclude<EffectiveAccessLevel, 'NONE'>,
  ): Promise<EffectiveAccessLevel> {
    const level = await this.getGenealogyAccessLevel(userId, genealogyId);
    if (ACCESS_RANK[level] < ACCESS_RANK[required]) {
      throw new ForbiddenException('Insufficient permissions for this genealogy');
    }
    return level;
  }

  async getBranchAccessLevel(userId: string, branchId: string): Promise<EffectiveAccessLevel> {
    const branch = await this.prisma.branch.findFirst({
      select: { id: true, genealogyId: true },
      where: { id: branchId, deletedAt: null },
    });
    if (!branch) return 'NONE';

    const genealogyLevel = await this.getGenealogyAccessLevel(userId, branch.genealogyId);
    if (genealogyLevel === 'ADMIN') return 'ADMIN';

    const branchGrant = await this.prisma.branchAccess.findUnique({
      select: { accessLevel: true },
      where: { branchId_userId: { userId, branchId } },
    });

    if (!branchGrant) return genealogyLevel;
    const grantLevel = GRANT_TO_LEVEL[branchGrant.accessLevel];
    return ACCESS_RANK[grantLevel] > ACCESS_RANK[genealogyLevel] ? grantLevel : genealogyLevel;
  }

  /**
   * Returns all genealogy IDs the user is allowed to READ (used to strictly
   * filter Kinship Engine graph traversals and prevent cross-genealogy leaks).
   */
  async getReadableGenealogyIds(userId: string): Promise<string[]> {
    if (await this.isSystemAdmin(userId)) {
      const all = await this.prisma.genealogy.findMany({
        select: { id: true },
        where: { deletedAt: null },
      });
      return all.map((g) => g.id);
    }

    const now = new Date();
    const [created, memberOf, granted, publicList] = await Promise.all([
      this.prisma.genealogy.findMany({
        select: { id: true },
        where: { deletedAt: null, createdById: userId },
      }),
      this.prisma.genealogyMember.findMany({
        select: { genealogyId: true },
        where: { userId, genealogy: { deletedAt: null } },
      }),
      this.prisma.genealogyAccess.findMany({
        select: { genealogyId: true },
        where: {
          userId,
          genealogy: { deletedAt: null },
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      }),
      this.prisma.genealogy.findMany({
        select: { id: true },
        where: { deletedAt: null, visibility: GenealogyVisibility.PUBLIC },
      }),
    ]);

    return [
      ...new Set([
        ...created.map((g) => g.id),
        ...memberOf.map((m) => m.genealogyId),
        ...granted.map((g) => g.genealogyId),
        ...publicList.map((g) => g.id),
      ]),
    ];
  }

  async getAdminGenealogyIds(userId: string): Promise<string[]> {
    if (await this.isSystemAdmin(userId)) {
      const all = await this.prisma.genealogy.findMany({
        select: { id: true },
        where: { deletedAt: null },
      });
      return all.map((g) => g.id);
    }

    const now = new Date();
    const [created, memberOf, granted] = await Promise.all([
      this.prisma.genealogy.findMany({
        select: { id: true },
        where: { deletedAt: null, createdById: userId },
      }),
      this.prisma.genealogyMember.findMany({
        select: { genealogyId: true },
        where: {
          userId,
          genealogy: { deletedAt: null },
          role: { in: [GenealogyMemberRole.GENEALOGY_ADMIN, GenealogyMemberRole.BRANCH_ADMIN] },
        },
      }),
      this.prisma.genealogyAccess.findMany({
        select: { genealogyId: true },
        where: {
          userId,
          genealogy: { deletedAt: null },
          accessLevel: CrossGenealogyAccessLevel.ADMIN,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      }),
    ]);

    return [
      ...new Set([
        ...created.map((g) => g.id),
        ...memberOf.map((m) => m.genealogyId),
        ...granted.map((g) => g.genealogyId),
      ]),
    ];
  }

  async canAccessPerson(userId: string, personId: string): Promise<boolean> {
    if (await this.isSystemAdmin(userId)) return true;

    const [userLink, directGrant, readableGenealogies] = await Promise.all([
      this.prisma.userPerson.findUnique({
        select: { id: true },
        where: { userId_personId: { userId, personId } },
      }),
      this.prisma.personAccess.findUnique({
        select: { id: true },
        where: { personId_userId: { userId, personId } },
      }),
      this.getReadableGenealogyIds(userId),
    ]);

    if (userLink || directGrant) return true;
    if (!readableGenealogies.length) return false;

    const membership = await this.prisma.genealogyPerson.findFirst({
      select: { id: true },
      where: {
        personId,
        deletedAt: null,
        genealogyId: { in: readableGenealogies },
      },
    });

    return Boolean(membership);
  }
}
