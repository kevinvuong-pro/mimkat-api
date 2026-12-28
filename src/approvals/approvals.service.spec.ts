import { ForbiddenException, BadRequestException } from '@nestjs/common';

import {
  ApprovalStatus,
  MembershipRole,
  ParentChildType,
  ApprovalActionType,
} from '@/generated/prisma/client';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ApprovalsService } from '@/approvals/approvals.service';
import { MembershipsService } from '@/memberships/memberships.service';

describe('ApprovalsService (Unified Person Model, ADMIN+MEMBER Scoping & Rejections)', () => {
  const mockTx = {
    notification: { create: jest.fn() },
    approvalHistory: { create: jest.fn() },
    approvalRequest: { create: jest.fn(), update: jest.fn() },
    genealogyMembership: { findMany: jest.fn().mockResolvedValue([]) },
    marriage: { create: jest.fn(), update: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    person: {
      create: jest.fn(),
      update: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn().mockResolvedValue(2),
    },
    parentChildRelationship: {
      create: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn(),
    },
  };

  const mockPrisma = {
    $transaction: jest.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
    approvalRequest: {
      count: jest.fn(),
      delete: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
  };
  const mockRbac = { hasPermission: jest.fn() };
  const mockMemberships = {
    assertCanReadGenealogy: jest.fn(),
    assertCanManageGenealogy: jest.fn(),
    getManagedGenealogyScopes: jest.fn(),
  };

  let service: ApprovalsService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockTx.person.count.mockResolvedValue(2);
    mockMemberships.getManagedGenealogyScopes.mockResolvedValue([
      { id: 'm1', genealogyId: 'g1', role: MembershipRole.ADMIN },
    ]);
    mockMemberships.assertCanManageGenealogy.mockResolvedValue({
      id: 'm1',
      genealogyId: 'g1',
      role: MembershipRole.ADMIN,
    });
    mockMemberships.assertCanReadGenealogy.mockResolvedValue({
      id: 'm2',
      genealogyId: 'g1',
      role: MembershipRole.MEMBER,
    });
    service = new ApprovalsService(
      mockPrisma as unknown as PrismaService,
      mockRbac as unknown as RbacService,
      mockMemberships as unknown as MembershipsService,
    );
  });

  it('Approved proposal creates ParentChildRelationship and notifies requester', async () => {
    mockPrisma.approvalRequest.findUnique.mockResolvedValue({
      id: 'req-1',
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
    expect(mockTx.parentChildRelationship.create).toHaveBeenCalled();
    expect(mockTx.notification.create).toHaveBeenCalled();
  });

  it('Allows ADMIN of g1 to also see their own proposals submitted in g2', async () => {
    mockPrisma.approvalRequest.findMany.mockResolvedValue([
      {
        id: 'req-g2-own',
        genealogyId: 'g2',
        requesterId: 'admin-g1',
        status: ApprovalStatus.PENDING,
      },
    ]);
    mockPrisma.approvalRequest.count.mockResolvedValue(1);

    const res = await service.list('admin-g1', { page: 1, skip: 0, limit: 15 }, {});

    expect(mockPrisma.approvalRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [{ genealogyId: { in: ['g1'] } }, { requesterId: 'admin-g1' }],
        },
      }),
    );
    expect(res.items[0].canReview).toBe(false);
  });

  it('Scopes list() strictly to own proposals for regular MEMBER', async () => {
    mockMemberships.getManagedGenealogyScopes.mockResolvedValue([]);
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

  it('Allows clearing nullable fields to null on approved Person UPDATE', async () => {
    mockPrisma.approvalRequest.findUnique.mockResolvedValue({
      id: 'req-clear',
      genealogyId: 'g1',
      entityId: 'person-1',
      entityType: 'Person',
      requesterId: 'member-1',
      status: ApprovalStatus.PENDING,
      actionType: ApprovalActionType.UPDATE,
      proposedData: { notes: '', deathYear: null },
    });
    mockTx.person.findFirst.mockResolvedValue({ id: 'person-1' });
    mockTx.approvalRequest.update.mockResolvedValue({ id: 'req-clear', status: 'APPROVED' });

    await service.review('g1-admin', 'req-clear', 'APPROVED', {});

    expect(mockTx.person.update).toHaveBeenCalledWith({
      where: { id: 'person-1' },
      data: { notes: null, deathYear: null },
    });
  });

  it('Soft-deletes attached relationships when approving Person DELETE', async () => {
    mockPrisma.approvalRequest.findUnique.mockResolvedValue({
      id: 'req-del',
      proposedData: {},
      genealogyId: 'g1',
      entityId: 'person-1',
      entityType: 'Person',
      requesterId: 'member-1',
      status: ApprovalStatus.PENDING,
      actionType: ApprovalActionType.DELETE,
    });
    mockTx.person.findFirst.mockResolvedValue({ id: 'person-1' });
    mockTx.approvalRequest.update.mockResolvedValue({ id: 'req-del', status: 'APPROVED' });

    await service.review('g1-admin', 'req-del', 'APPROVED', {});

    expect(mockTx.person.update).toHaveBeenCalled();
    expect(mockTx.parentChildRelationship.updateMany).toHaveBeenCalled();
    expect(mockTx.marriage.updateMany).toHaveBeenCalled();
  });

  it('Allows requester to update and delete their own PENDING proposal', async () => {
    mockPrisma.approvalRequest.findUnique.mockResolvedValue({
      id: 'req-own',
      requesterId: 'member-1',
      status: ApprovalStatus.PENDING,
      proposedData: { fullName: 'Old' },
    });
    mockTx.approvalRequest.update.mockResolvedValue({
      id: 'req-own',
      reason: 'Updated reason',
      proposedData: { fullName: 'New' },
    });
    await expect(
      service.update('member-1', 'req-own', {
        reason: 'Updated reason',
        proposedData: { fullName: 'New' },
      }),
    ).resolves.toMatchObject({ id: 'req-own' });

    mockPrisma.approvalRequest.delete.mockResolvedValue({ id: 'req-own' });
    await expect(service.remove('member-1', 'req-own')).resolves.toEqual({
      deleted: true,
      id: 'req-own',
    });
  });

  it('Prevents another user from updating or deleting someone else proposal', async () => {
    mockPrisma.approvalRequest.findUnique.mockResolvedValue({
      id: 'req-other',
      requesterId: 'member-1',
      status: ApprovalStatus.PENDING,
    });
    await expect(service.update('member-2', 'req-other', { reason: 'Hijack' })).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.remove('member-2', 'req-other')).rejects.toThrow(ForbiddenException);
  });

  it('Blocks cross-genealogy IDOR when approving Person UPDATE outside req.genealogyId', async () => {
    mockPrisma.approvalRequest.findUnique.mockResolvedValue({
      id: 'req-idor',
      genealogyId: 'g1',
      entityType: 'Person',
      requesterId: 'member-1',
      entityId: 'person-in-g2',
      status: ApprovalStatus.PENDING,
      actionType: ApprovalActionType.UPDATE,
      proposedData: { fullName: 'Hacked Name' },
    });
    mockTx.person.findFirst.mockResolvedValue(null);

    await expect(service.review('g1-admin', 'req-idor', 'APPROVED', {})).rejects.toThrow(
      ForbiddenException,
    );
    expect(mockTx.person.update).not.toHaveBeenCalled();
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
