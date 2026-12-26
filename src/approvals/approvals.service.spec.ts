import { ForbiddenException, BadRequestException } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ApprovalsService } from '@/approvals/approvals.service';
import { ApprovalStatus, ParentChildType, ApprovalActionType } from '@/generated/prisma/client';

describe('ApprovalsService (Transaction Side-Effects, Global RBAC & Audit Log)', () => {
  const mockTx = {
    person: { update: jest.fn() },
    notification: { create: jest.fn() },
    approvalHistory: { create: jest.fn() },
    personIdentityLink: { update: jest.fn() },
    branch: { update: jest.fn(), findFirst: jest.fn() },
    user: { findMany: jest.fn().mockResolvedValue([]) },
    approvalRequest: { create: jest.fn(), update: jest.fn() },
    marriage: { create: jest.fn(), update: jest.fn(), findFirst: jest.fn() },
    genealogyPerson: { findFirst: jest.fn(), count: jest.fn().mockResolvedValue(2) },
    siblingRelationship: { create: jest.fn(), update: jest.fn(), findFirst: jest.fn() },
    parentChildRelationship: {
      create: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
  };

  const mockPrisma = {
    branch: { findFirst: jest.fn() },
    $transaction: jest.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
    approvalRequest: { count: jest.fn(), findMany: jest.fn(), findUnique: jest.fn() },
  };
  const mockAudit = { record: jest.fn() };
  const mockRbac = {
    hasPermission: jest.fn(),
  };

  let service: ApprovalsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ApprovalsService(
      mockPrisma as unknown as PrismaService,
      mockAudit as unknown as AuditService,
      mockRbac as unknown as RbacService,
    );
  });

  it('Approved proposal creates ParentChildRelationship, notifies requester, and writes AuditLog', async () => {
    mockPrisma.approvalRequest.findUnique.mockResolvedValue({
      id: 'req-1',
      branchId: null,
      entityId: null,
      genealogyId: 'g1',
      beforeSnapshot: null,
      requesterId: 'member-1',
      reason: 'Theo sổ gia phả 1960',
      status: ApprovalStatus.PENDING,
      actionType: ApprovalActionType.CREATE,
      entityType: 'ParentChildRelationship',
      proposedData: {
        birthOrder: 1,
        childId: 'son-1',
        marriageId: 'm-1',
        parentId: 'father-1',
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
    });
    mockTx.parentChildRelationship.findMany.mockResolvedValue([]);
    mockTx.marriage.findFirst.mockResolvedValue({
      id: 'm-1',
      personAId: 'father-1',
      personBId: 'mother-1',
    });
    mockTx.parentChildRelationship.create.mockResolvedValue({ id: 'pc-new-1' });
    mockTx.approvalRequest.update.mockResolvedValue({
      id: 'req-1',
      status: 'APPROVED',
      entityId: 'pc-new-1',
    });

    const res = await service.review('g-admin', 'req-1', 'APPROVED', { note: 'Xác thực đúng' });

    expect(res.status).toBe('APPROVED');
    expect(mockTx.parentChildRelationship.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          childId: 'son-1',
          marriageId: 'm-1',
          parentId: 'father-1',
          approvedById: 'g-admin',
        }),
      }),
    );
    expect(mockTx.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'member-1',
          type: 'APPROVAL_REVIEWED',
        }),
      }),
    );
    expect(mockAudit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'member-1',
        entityId: 'pc-new-1',
        approverId: 'g-admin',
        action: 'APPROVED:CREATE',
      }),
      mockTx,
    );
  });

  it('Blocks approving a ParentChildRelationship proposal whose marriageId belongs to an unrelated spouse', async () => {
    mockPrisma.approvalRequest.findUnique.mockResolvedValue({
      id: 'req-bad',
      branchId: null,
      entityId: null,
      genealogyId: 'g1',
      requesterId: 'member-1',
      status: ApprovalStatus.PENDING,
      actionType: ApprovalActionType.CREATE,
      entityType: 'ParentChildRelationship',
      proposedData: {
        childId: 'son-1',
        parentId: 'father-1',
        marriageId: 'm-unrelated',
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
    });
    mockTx.parentChildRelationship.findMany.mockResolvedValue([]);
    mockTx.marriage.findFirst.mockResolvedValue({
      id: 'm-unrelated',
      personAId: 'stranger-a',
      personBId: 'stranger-b',
    });

    await expect(service.review('g-admin', 'req-bad', 'APPROVED', {})).rejects.toThrow(
      BadRequestException,
    );
  });

  it('Scopes list() to own proposals when user lacks approvals/review permission', async () => {
    mockRbac.hasPermission.mockResolvedValue(false);
    mockPrisma.approvalRequest.findMany.mockResolvedValue([
      { id: 'req-own', requesterId: 'member-1', status: ApprovalStatus.PENDING },
    ]);
    mockPrisma.approvalRequest.count.mockResolvedValue(1);

    const res = await service.list('member-1', { page: 1, skip: 0, limit: 15 }, {});

    expect(mockPrisma.approvalRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ requesterId: 'member-1' }),
      }),
    );
    expect(res.items[0].canReview).toBe(false);
  });

  it('Rejects createRequest when branchId does not belong to genealogyId', async () => {
    mockPrisma.branch.findFirst.mockResolvedValue(null);

    await expect(
      service.createRequest('member-1', {
        entityId: 'p1',
        genealogyId: 'g1',
        entityType: 'Person',
        branchId: 'branch-from-g2',
        proposedData: { hometown: 'Hà Nội' },
        actionType: ApprovalActionType.UPDATE,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('Blocks cross-genealogy IDOR when approving Person UPDATE targeting a person outside req.genealogyId', async () => {
    mockPrisma.approvalRequest.findUnique.mockResolvedValue({
      branchId: null,
      id: 'req-idor',
      genealogyId: 'g1',
      entityType: 'Person',
      requesterId: 'member-1',
      entityId: 'person-in-g2',
      status: ApprovalStatus.PENDING,
      actionType: ApprovalActionType.UPDATE,
      proposedData: { fullName: 'Hacked Name' },
    });
    mockTx.genealogyPerson.findFirst.mockResolvedValue(null);

    await expect(service.review('g1-admin', 'req-idor', 'APPROVED', {})).rejects.toThrow(
      ForbiddenException,
    );
    expect(mockTx.person.update).not.toHaveBeenCalled();
  });

  it('Blocks cross-genealogy IDOR when approving Branch DELETE targeting a branch outside req.genealogyId', async () => {
    mockPrisma.approvalRequest.findUnique.mockResolvedValue({
      branchId: null,
      proposedData: {},
      genealogyId: 'g1',
      entityType: 'Branch',
      id: 'req-idor-branch',
      requesterId: 'member-1',
      entityId: 'branch-in-g2',
      status: ApprovalStatus.PENDING,
      actionType: ApprovalActionType.DELETE,
    });
    mockTx.branch.findFirst.mockResolvedValue(null);

    await expect(service.review('g1-admin', 'req-idor-branch', 'APPROVED', {})).rejects.toThrow(
      ForbiddenException,
    );
    expect(mockTx.branch.update).not.toHaveBeenCalled();
  });

  it('Rejects UPDATE approval request when entityId is omitted', async () => {
    await expect(
      service.createRequest('member-1', {
        genealogyId: 'g1',
        entityType: 'Person',
        actionType: ApprovalActionType.UPDATE,
        proposedData: { fullName: 'Updated Name' },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('Rejects approval request creation when genealogyId is missing', async () => {
    await expect(
      service.createRequest('member-1', {
        entityType: 'Person',
        actionType: ApprovalActionType.CREATE,
        proposedData: { fullName: 'No Clan' },
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
