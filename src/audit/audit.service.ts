import { ConfigService } from '@nestjs/config';
import { Optional, Injectable } from '@nestjs/common';

import { PrismaService } from '@/prisma/prisma.service';
import { resolveUserAvatar } from '@/common/utils/avatar.util';
import { AuditScope, type Prisma } from '@/generated/prisma/client';
import { getRequestContext } from '@/common/context/request-context';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

export type AuditDbClient = PrismaService | Prisma.TransactionClient;

export interface CreateAuditLogInput {
  action: string;
  scope: AuditScope;
  entityType: string;
  actorId?: null | string;
  entityId?: null | string;
  ipAddress?: null | string;
  userAgent?: null | string;
  genealogyId?: null | string;
  metadata?: Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  async log(input: CreateAuditLogInput, db: AuditDbClient = this.prisma) {
    const reqCtx = getRequestContext();
    return db.auditLog.create({
      data: {
        scope: input.scope,
        action: input.action,
        entityType: input.entityType,
        actorId: input.actorId ?? null,
        entityId: input.entityId ?? null,
        metadata: input.metadata ?? undefined,
        genealogyId: input.genealogyId ?? null,
        ipAddress: input.ipAddress ?? reqCtx?.ipAddress ?? null,
        userAgent: input.userAgent ?? reqCtx?.userAgent ?? null,
      },
    });
  }

  private async queryLogs(where: Prisma.AuditLogWhereInput, pagination: PaginationParams) {
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          actor: {
            select: { id: true, email: true, avatar: true, fullName: true, username: true },
          },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    const items = rows.map((row) => ({
      ...row,
      actor: resolveUserAvatar(row.actor, this.config),
    }));

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async listSystemLogs(
    pagination: PaginationParams,
    filters?: { action?: string; actorId?: string; entityType?: string },
  ) {
    const action = filters?.action?.trim();
    const entityType = filters?.entityType?.trim();
    const actorId = filters?.actorId?.trim();

    return this.queryLogs(
      {
        scope: AuditScope.SYSTEM,
        ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}),
        ...(entityType ? { entityType: { equals: entityType, mode: 'insensitive' } } : {}),
        ...(actorId ? { actorId } : {}),
      },
      pagination,
    );
  }

  async listGenealogyLogs(
    genealogyId: string,
    pagination: PaginationParams,
    filters?: { action?: string; entityId?: string; entityType?: string },
  ) {
    const action = filters?.action?.trim();
    const entityType = filters?.entityType?.trim();
    const entityId = filters?.entityId?.trim();

    return this.queryLogs(
      {
        genealogyId,
        scope: AuditScope.GENEALOGY,
        ...(entityType ? { entityType: { equals: entityType, mode: 'insensitive' } } : {}),
        ...(entityId ? { entityId } : {}),
        ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}),
      },
      pagination,
    );
  }
}
