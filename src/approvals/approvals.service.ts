import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { Prisma, ApprovalStatus } from '@/generated/prisma/client';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { CreateApprovalRequestDto, ReviewApprovalRequestDto } from '@/approvals/dto/approval.dto';

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

  async createRequest(userId: string, dto: CreateApprovalRequestDto) {
    if (dto.genealogyId) {
      await this.scopedAuthz.assertGenealogyAccess(userId, dto.genealogyId, 'PROPOSE');
    }

    return this.prisma.$transaction(async (tx) => {
      const request = await tx.approvalRequest.create({
        data: {
          requesterId: userId,
          actionType: dto.actionType,
          entityType: dto.entityType,
          reason: dto.reason ?? null,
          branchId: dto.branchId ?? null,
          entityId: dto.entityId ?? null,
          status: ApprovalStatus.PENDING,
          genealogyId: dto.genealogyId ?? null,
          proposedData: dto.proposedData as Prisma.InputJsonValue,
          beforeSnapshot: dto.beforeSnapshot
            ? (dto.beforeSnapshot as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        },
      });

      await tx.approvalHistory.create({
        data: {
          actorId: userId,
          fromStatus: null,
          requestId: request.id,
          toStatus: ApprovalStatus.PENDING,
          note: dto.reason ?? 'Created approval request',
        },
      });

      await this.auditService.record(
        {
          actorId: userId,
          action: 'PROPOSE',
          entityId: request.id,
          reason: dto.reason ?? null,
          entityType: 'ApprovalRequest',
          genealogyId: dto.genealogyId ?? null,
          afterData: dto.proposedData as Prisma.InputJsonValue,
        },
        tx,
      );

      return request;
    });
  }

  async list(
    userId: string,
    pagination: PaginationParams,
    filters: { mineOnly?: boolean; genealogyId?: string; status?: ApprovalStatus },
  ) {
    const where: Prisma.ApprovalRequestWhereInput = {};
    if (filters.status) where.status = filters.status;

    if (filters.mineOnly) {
      where.requesterId = userId;
      if (filters.genealogyId) where.genealogyId = filters.genealogyId;
    } else if (filters.genealogyId) {
      await this.scopedAuthz.assertGenealogyAccess(userId, filters.genealogyId, 'ADMIN');
      where.genealogyId = filters.genealogyId;
    } else {
      const isSysAdmin = await this.scopedAuthz.isSystemAdmin(userId);
      if (!isSysAdmin) {
        const adminIds = await this.scopedAuthz.getAdminGenealogyIds(userId);
        where.OR = [
          { requesterId: userId },
          ...(adminIds.length ? [{ genealogyId: { in: adminIds } }] : []),
        ];
      }
    }

    const [items, total] = await Promise.all([
      this.prisma.approvalRequest.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          history: { orderBy: { createdAt: 'asc' } },
          reviewer: { select: { id: true, email: true, fullName: true, username: true } },
          requester: { select: { id: true, email: true, fullName: true, username: true } },
        },
      }),
      this.prisma.approvalRequest.count({ where }),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async review(
    userId: string,
    requestId: string,
    decision: 'APPROVED' | 'REJECTED',
    dto: ReviewApprovalRequestDto,
  ) {
    const existing = await this.prisma.approvalRequest.findUnique({ where: { id: requestId } });
    if (!existing) throw new NotFoundException('Approval request not found');
    if (existing.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException(`Request is already ${existing.status}`);
    }

    if (existing.genealogyId) {
      await this.scopedAuthz.assertGenealogyAccess(userId, existing.genealogyId, 'ADMIN');
    } else {
      const isSysAdmin = await this.scopedAuthz.isSystemAdmin(userId);
      if (!isSysAdmin) throw new ForbiddenException('System admin permission required');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.approvalRequest.update({
        where: { id: requestId },
        data: {
          status: decision,
          reviewerId: userId,
          reviewedAt: new Date(),
          reviewNote: dto.note ?? null,
        },
      });

      await tx.approvalHistory.create({
        data: {
          requestId,
          actorId: userId,
          toStatus: decision,
          note: dto.note ?? null,
          fromStatus: existing.status,
        },
      });

      // Apply approved side-effects for identity links inside the same transaction
      if (existing.entityType === 'PersonIdentityLink' && existing.entityId) {
        await tx.personIdentityLink.update({
          where: { id: existing.entityId },
          data: {
            approvedById: userId,
            approvedAt: new Date(),
            status: decision === 'APPROVED' ? 'CONFIRMED' : 'REJECTED',
          },
        });
      }

      await this.auditService.record(
        {
          approverId: userId,
          source: 'APPROVAL_WORKFLOW',
          actorId: existing.requesterId,
          entityType: existing.entityType,
          genealogyId: existing.genealogyId,
          entityId: existing.entityId ?? requestId,
          reason: dto.note ?? existing.reason ?? null,
          action: `${decision}:${existing.actionType}`,
          afterData: existing.proposedData as Prisma.InputJsonValue,
          beforeData: existing.beforeSnapshot
            ? (existing.beforeSnapshot as Prisma.InputJsonValue)
            : null,
        },
        tx,
      );

      return updated;
    });
  }

  async cancel(userId: string, requestId: string) {
    const existing = await this.prisma.approvalRequest.findUnique({ where: { id: requestId } });
    if (!existing) throw new NotFoundException('Approval request not found');
    if (existing.requesterId !== userId) {
      throw new ForbiddenException('Only the requester can cancel this approval request');
    }
    if (existing.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException(`Request is already ${existing.status}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.approvalRequest.update({
        where: { id: requestId },
        data: { status: ApprovalStatus.CANCELLED },
      });
      await tx.approvalHistory.create({
        data: {
          requestId,
          actorId: userId,
          fromStatus: existing.status,
          toStatus: ApprovalStatus.CANCELLED,
        },
      });
      await this.auditService.record(
        {
          actorId: userId,
          action: 'CANCEL',
          entityId: requestId,
          entityType: 'ApprovalRequest',
          genealogyId: existing.genealogyId,
        },
        tx,
      );
      return updated;
    });
  }
}
