import { Injectable } from '@nestjs/common';

import { Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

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
  constructor(private readonly prisma: PrismaService) {}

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
      isSystemAdmin?: boolean;
      authorizedGenealogyIds?: string[];
    },
  ) {
    const where: Prisma.AuditLogWhereInput = {};
    if (filters.entityType) where.entityType = filters.entityType;
    if (filters.entityId) where.entityId = filters.entityId;
    if (filters.actorId) where.actorId = filters.actorId;
    if (filters.genealogyId) {
      where.genealogyId = filters.genealogyId;
    } else if (!filters.isSystemAdmin) {
      where.genealogyId = { in: filters.authorizedGenealogyIds ?? [] };
    }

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
