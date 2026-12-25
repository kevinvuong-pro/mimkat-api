import { ForbiddenException, BadRequestException } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ApprovalsService } from '@/approvals/approvals.service';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';
import { ApprovalStatus, ParentChildType, ApprovalActionType } from '@/generated/prisma/client';

describe('ApprovalsService (Transaction Side-Effects, Scope & Audit Log)', () => {
  const mockTx = {
    person: { update: jest.fn() },
    notification: { create: jest.fn() },
    approvalHistory: { create: jest.fn() },
    personIdentityLink: { update: jest.fn() },
    branch: { update: jest.fn(), findFirst: jest.fn() },
    approvalRequest: { create: jest.fn(), update: jest.fn() },
    genealogyMember: { upsert: jest.fn(), findMany: jest.fn() },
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
    approvalRequest: { findUnique: jest.fn() },
    $transaction: jest.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
  };
  const mockAudit = { record: jest.fn() };
  const mockAuthz = {
    isSystemAdmin: jest.fn(),
    assertGenealogyAccess: jest.fn(),
    assertBranchOrGenealogyEditAccess: jest.fn(),
  };

  let service: ApprovalsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ApprovalsService(
      mockPrisma as unknown as PrismaService,
      mockAudit as unknown as AuditService,
      mockAuthz as unknown as ScopedAuthorizationService,
    );
  });

  it('Member proposal approved by Genealogy Admin actually creates ParentChildRelationship, notifies requester, and writes AuditLog', async () => {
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
    mockAuthz.assertGenealogyAccess.mockResolvedValue('ADMIN');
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
    mockAuthz.assertGenealogyAccess.mockResolvedValue('ADMIN');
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

  it('Blocks Branch Admin from approving a request outside their assigned branch', async () => {
    mockPrisma.approvalRequest.findUnique.mockResolvedValue({
      entityId: 'p1',
      id: 'req-branch',
      genealogyId: 'g1',
      entityType: 'Person',
      requesterId: 'member-1',
      branchId: 'branch-other',
      status: ApprovalStatus.PENDING,
      actionType: ApprovalActionType.UPDATE,
      proposedData: { hometown: 'Nam Định' },
    });
    mockAuthz.assertBranchOrGenealogyEditAccess.mockRejectedValue(
      new ForbiddenException('Insufficient permissions for this branch'),
    );

    await expect(service.review('branch-admin-1', 'req-branch', 'APPROVED', {})).rejects.toThrow(
      ForbiddenException,
    );
    expect(mockTx.approvalRequest.update).not.toHaveBeenCalled();
  });

  it('Rejects createRequest when branchId does not belong to genealogyId', async () => {
    mockAuthz.assertGenealogyAccess.mockResolvedValue('PROPOSE');
    mockPrisma.branch.findFirst.mockResolvedValue(null);

    await expect(
      service.createRequest('member-1', {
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
    mockAuthz.assertGenealogyAccess.mockResolvedValue('ADMIN');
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
    mockAuthz.assertGenealogyAccess.mockResolvedValue('ADMIN');
    mockTx.branch.findFirst.mockResolvedValue(null);

    await expect(service.review('g1-admin', 'req-idor-branch', 'APPROVED', {})).rejects.toThrow(
      ForbiddenException,
    );
    expect(mockTx.branch.update).not.toHaveBeenCalled();
  });
});
