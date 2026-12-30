import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';

import { PrismaService } from '@/prisma/prisma.service';
import { type Prisma, GenealogyRole, MembershipStatus } from '@/generated/prisma/client';

type DbClient = PrismaService | Prisma.TransactionClient;

export interface VerifiedMembership {
  id: string;
  userId: string;
  genealogyId: string;
  role: GenealogyRole;
  status: MembershipStatus;
}

@Injectable()
export class GenealogyAuthService {
  constructor(private readonly prisma: PrismaService) {}

  async assertGenealogyExists(genealogyId: string, db: DbClient = this.prisma) {
    const genealogy = await db.genealogy.findFirst({
      where: { deletedAt: null, id: genealogyId },
      select: { id: true, name: true, ownerId: true, version: true },
    });
    if (!genealogy) {
      throw new NotFoundException('Genealogy not found');
    }
    return genealogy;
  }

  /**
   * Verifies that the user holds an APPROVED membership in the specified genealogy.
   * System roles (including system-admin) DO NOT bypass this check.
   */
  async requireMember(
    genealogyId: string,
    userId: string,
    db: DbClient = this.prisma,
  ): Promise<VerifiedMembership> {
    const [genealogy, membership] = await Promise.all([
      db.genealogy.findFirst({
        where: { deletedAt: null, id: genealogyId },
        select: { id: true, name: true, ownerId: true, version: true },
      }),
      db.genealogyMembership.findUnique({
        where: { genealogyId_userId: { userId, genealogyId } },
        select: { id: true, role: true, status: true, userId: true, genealogyId: true },
      }),
    ]);

    if (!genealogy) {
      throw new NotFoundException('Genealogy not found');
    }

    if (!membership || membership.status !== MembershipStatus.APPROVED) {
      throw new ForbiddenException('You are not an approved member of this genealogy');
    }

    return membership;
  }

  /**
   * Verifies that the user is an APPROVED OWNER or ADMIN of the specified genealogy.
   */
  async requireAdmin(
    genealogyId: string,
    userId: string,
    db: DbClient = this.prisma,
  ): Promise<VerifiedMembership> {
    const membership = await this.requireMember(genealogyId, userId, db);
    if (membership.role !== GenealogyRole.OWNER && membership.role !== GenealogyRole.ADMIN) {
      throw new ForbiddenException('Genealogy admin or owner permission is required');
    }
    return membership;
  }

  /**
   * Verifies that the user is the APPROVED OWNER of the specified genealogy.
   */
  async requireOwner(
    genealogyId: string,
    userId: string,
    db: DbClient = this.prisma,
  ): Promise<VerifiedMembership> {
    const membership = await this.requireMember(genealogyId, userId, db);
    if (membership.role !== GenealogyRole.OWNER) {
      throw new ForbiddenException('Genealogy owner permission is required');
    }
    return membership;
  }

  isAdminRole(role: GenealogyRole): boolean {
    return role === GenealogyRole.OWNER || role === GenealogyRole.ADMIN;
  }
}
