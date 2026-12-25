import { ForbiddenException, BadRequestException } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ParentChildType } from '@/generated/prisma/client';
import { RelationshipsService } from '@/relationships/relationships.service';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

describe('RelationshipsService (Marriage-Child Integrity, Cycle Checks & Branch Scope)', () => {
  const mockTx = {
    genealogyPerson: { findMany: jest.fn() },
    marriage: { create: jest.fn(), findFirst: jest.fn() },
    parentChildRelationship: { create: jest.fn(), findMany: jest.fn() },
  };
  const mockPrisma = {
    $transaction: jest.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
  };
  const mockAudit = { record: jest.fn() };
  const mockAuthz = {
    assertGenealogyAccess: jest.fn(),
    assertPersonsInEditableScope: jest.fn(),
  };

  let service: RelationshipsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new RelationshipsService(
      mockPrisma as unknown as PrismaService,
      mockAudit as unknown as AuditService,
      mockAuthz as unknown as ScopedAuthorizationService,
    );
  });

  it('blocks creating parent-child edge if either person is not in the genealogy', async () => {
    mockAuthz.assertPersonsInEditableScope.mockResolvedValue(undefined);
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
    mockAuthz.assertPersonsInEditableScope.mockResolvedValue(undefined);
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
    mockAuthz.assertPersonsInEditableScope.mockResolvedValue(undefined);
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
    mockAuthz.assertPersonsInEditableScope.mockResolvedValue(undefined);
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

  it('blocks Branch Admin when target persons belong to an unauthorized branch', async () => {
    mockAuthz.assertPersonsInEditableScope.mockRejectedValue(
      new ForbiddenException('Branch Admin cannot modify persons outside assigned branch'),
    );

    await expect(
      service.createMarriage('branch-admin', {
        genealogyId: 'g1',
        personAId: 'p-other-1',
        personBId: 'p-other-2',
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
