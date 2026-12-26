import { ForbiddenException, BadRequestException } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ParentChildType } from '@/generated/prisma/client';
import { MembershipsService } from '@/memberships/memberships.service';
import { RelationshipsService } from '@/relationships/relationships.service';

describe('RelationshipsService (Marriage-Child Integrity, Cycle Checks & Global RBAC Privacy)', () => {
  const mockTx = {
    marriage: { create: jest.fn(), findFirst: jest.fn() },
    genealogyPerson: { count: jest.fn(), findMany: jest.fn() },
    parentChildRelationship: { create: jest.fn(), findMany: jest.fn() },
  };
  const mockPrisma = {
    marriage: { findMany: jest.fn() },
    siblingRelationship: { findMany: jest.fn() },
    parentChildRelationship: { findMany: jest.fn() },
    genealogyPerson: { count: jest.fn(), findMany: jest.fn() },
    $transaction: jest.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
  };
  const mockAudit = { record: jest.fn() };
  const mockRbac = {
    hasAnyPermission: jest.fn(),
  };
  const mockMemberships = {
    assertCanReadGenealogy: jest.fn(),
    canManageAnyInGenealogy: jest.fn(),
  };

  let service: RelationshipsService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockMemberships.assertCanReadGenealogy.mockResolvedValue({
      id: 'm1',
      branchId: null,
      genealogyId: 'g1',
      role: 'GENEALOGY_ADMIN',
    });
    mockMemberships.canManageAnyInGenealogy.mockResolvedValue(true);
    service = new RelationshipsService(
      mockPrisma as unknown as PrismaService,
      mockAudit as unknown as AuditService,
      mockRbac as unknown as RbacService,
      mockMemberships as unknown as MembershipsService,
    );
  });

  it('blocks creating parent-child edge if either person is not in the genealogy', async () => {
    mockTx.genealogyPerson.findMany.mockResolvedValue([{ personId: 'p1' }]);

    await expect(
      service.createParentChild('editor', {
        parentId: 'p1',
        genealogyId: 'g1',
        childId: 'foreign-person',
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockTx.parentChildRelationship.create).not.toHaveBeenCalled();
  });

  it('blocks creating a parent-child cycle', async () => {
    mockTx.genealogyPerson.findMany.mockResolvedValue([
      { personId: 'child' },
      { personId: 'parent' },
    ]);
    mockTx.parentChildRelationship.findMany
      .mockResolvedValueOnce([{ childId: 'parent' }])
      .mockResolvedValue([]);

    await expect(
      service.createParentChild('editor', {
        childId: 'child',
        genealogyId: 'g1',
        parentId: 'parent',
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks linking a child to a marriageId that does not belong to the specified parent', async () => {
    mockTx.genealogyPerson.findMany.mockResolvedValue([
      { personId: 'father-x' },
      { personId: 'child-y1' },
    ]);
    mockTx.marriage.findFirst.mockResolvedValue({
      id: 'm-other',
      personBId: 'aunt-a',
      personAId: 'uncle-u',
    });

    await expect(
      service.createParentChild('editor', {
        genealogyId: 'g1',
        childId: 'child-y1',
        parentId: 'father-x',
        marriageId: 'm-other',
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('allows multiple marriages for the same person and binds each child to its exact marriage + records AuditLog', async () => {
    mockTx.genealogyPerson.findMany.mockResolvedValue([
      { personId: 'father-x' },
      { personId: 'child-y1' },
    ]);
    mockTx.marriage.findFirst.mockResolvedValue({
      id: 'm-xy',
      personBId: 'wife-y',
      personAId: 'father-x',
    });
    mockTx.parentChildRelationship.findMany.mockResolvedValue([]);
    mockTx.parentChildRelationship.create.mockResolvedValue({
      id: 'pc-1',
      marriageId: 'm-xy',
      childId: 'child-y1',
      parentId: 'father-x',
    });

    const created = await service.createParentChild('admin-1', {
      birthOrder: 1,
      genealogyId: 'g1',
      marriageId: 'm-xy',
      childId: 'child-y1',
      parentId: 'father-x',
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    });

    expect(created.marriageId).toBe('m-xy');
    expect(mockAudit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CREATE',
        actorId: 'admin-1',
        entityType: 'ParentChildRelationship',
      }),
      mockTx,
    );
  });

  it('hides relationships involving PRIVATE / ADMIN_ONLY profiles for read-only RBAC users', async () => {
    mockMemberships.assertCanReadGenealogy.mockResolvedValue({
      branchId: null,
      id: 'm-reader',
      role: 'MEMBER',
      genealogyId: 'g1',
    });
    mockPrisma.genealogyPerson.findMany.mockResolvedValue([
      { personId: 'p-public', privacyLevel: 'GENEALOGY' },
      { personId: 'p-private', privacyLevel: 'PRIVATE' },
    ]);
    mockPrisma.parentChildRelationship.findMany.mockResolvedValue([
      {
        id: 'pc-secret',
        childId: 'p-private',
        parentId: 'p-public',
        child: { gender: 'MALE', id: 'p-private', fullName: 'Hidden' },
        parent: { gender: 'MALE', id: 'p-public', fullName: 'Visible' },
      },
    ]);
    mockPrisma.marriage.findMany.mockResolvedValue([]);
    mockPrisma.siblingRelationship.findMany.mockResolvedValue([]);

    const res = await service.listByGenealogy('reader-user', 'g1');
    expect(res.parentChildren).toHaveLength(0);
  });

  it('blocks non-member from reading or mutating relationships of another genealogy (IDOR)', async () => {
    mockMemberships.assertCanReadGenealogy.mockRejectedValue(
      new ForbiddenException('Not a member of this genealogy'),
    );
    await expect(service.listByGenealogy('stranger', 'g-other')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      service.createMarriage('stranger', {
        personAId: 'p1',
        personBId: 'p2',
        genealogyId: 'g-other',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks BRANCH_ADMIN from modifying a marriage where neither spouse belongs to their branch', async () => {
    mockMemberships.assertCanReadGenealogy.mockResolvedValue({
      id: 'm-ba',
      genealogyId: 'g1',
      branchId: 'branch-1',
      role: 'BRANCH_ADMIN',
    });
    mockPrisma.genealogyPerson.count.mockResolvedValue(0);

    await expect(
      service.createMarriage('branch-1-admin', {
        genealogyId: 'g1',
        personAId: 'p-branch-2-a',
        personBId: 'p-branch-2-b',
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
