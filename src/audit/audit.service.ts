import { Optional, Injectable } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

const SYSTEM_AUDIT_ENTITY_TYPES = ['Role', 'Permission', 'UserRole'] as const;

export interface CreateAuditLogInput {
  action: string;
  entityId: string;
  entityType: string;
  reason?: null | string;
  source?: null | string;
  actorId?: null | string;
  ipAddress?: null | string;
  approverId?: null | string;
  genealogyId?: null | string;
  afterData?: null | Prisma.InputJsonValue;
  beforeData?: null | Prisma.InputJsonValue;
}

type AuditDb = PrismaService | Prisma.TransactionClient;

@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly rbacService?: RbacService,
  ) {}

  async record(input: CreateAuditLogInput, db: AuditDb = this.prisma) {
    return db.auditLog.create({
      data: {
        action: input.action,
        entityId: input.entityId,
        entityType: input.entityType,
        reason: input.reason ?? null,
        source: input.source ?? 'API',
        actorId: input.actorId ?? null,
        ipAddress: input.ipAddress ?? null,
        approverId: input.approverId ?? null,
        genealogyId: input.genealogyId ?? null,
        afterData: input.afterData === null ? Prisma.JsonNull : input.afterData,
        beforeData: input.beforeData === null ? Prisma.JsonNull : input.beforeData,
      },
    });
  }

  async list(
    pagination: PaginationParams,
    filters: {
      actorId?: string;
      entityId?: string;
      entityType?: string;
      genealogyId?: string;
    },
    userId?: string,
  ) {
    const isSysAdmin =
      userId && this.rbacService ? await this.rbacService.isSystemAdmin(userId) : false;

    const where: Prisma.AuditLogWhereInput = {};
    if (isSysAdmin) {
      // system-admin only reads platform RBAC logs, never internal genealogy logs
      if (filters.genealogyId) {
        return createPaginatedData([], 0, pagination.page, pagination.limit);
      }
      if (
        filters.entityType &&
        !(SYSTEM_AUDIT_ENTITY_TYPES as readonly string[]).includes(filters.entityType)
      ) {
        return createPaginatedData([], 0, pagination.page, pagination.limit);
      }
      where.genealogyId = null;
      where.entityType = filters.entityType
        ? filters.entityType
        : { in: [...SYSTEM_AUDIT_ENTITY_TYPES] };
    } else if (userId) {
      const managedMemberships =
        (await this.prisma.genealogyMembership?.findMany({
          select: { genealogyId: true },
          where: {
            userId,
            status: 'APPROVED',
            role: { in: ['GENEALOGY_ADMIN', 'BRANCH_ADMIN'] },
          },
        })) ?? [];
      const managedGenealogyIds = managedMemberships.map((m) => m.genealogyId);
      if (managedGenealogyIds.length === 0) {
        return createPaginatedData([], 0, pagination.page, pagination.limit);
      }
      if (filters.genealogyId) {
        if (!managedGenealogyIds.includes(filters.genealogyId)) {
          return createPaginatedData([], 0, pagination.page, pagination.limit);
        }
        where.genealogyId = filters.genealogyId;
      } else {
        where.genealogyId = { in: managedGenealogyIds };
      }
      if (filters.entityType) where.entityType = filters.entityType;
    } else {
      if (filters.entityType) where.entityType = filters.entityType;
      if (filters.genealogyId) where.genealogyId = filters.genealogyId;
    }

    if (filters.entityId) where.entityId = filters.entityId;
    if (filters.actorId) where.actorId = filters.actorId;

    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          actor: { select: { id: true, email: true, fullName: true, username: true } },
          approver: { select: { id: true, email: true, fullName: true, username: true } },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }
}
