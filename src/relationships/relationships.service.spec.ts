import { BadRequestException } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ParentChildType } from '@/generated/prisma/client';
import { RelationshipsService } from '@/relationships/relationships.service';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

describe('RelationshipsService (cross-genealogy injection & cycle checks)', () => {
  const mockTx = {
    genealogyPerson: { findMany: jest.fn() },
    parentChildRelationship: { create: jest.fn(), findMany: jest.fn() },
  };
  const mockPrisma = {
    $transaction: jest.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
  };
  const mockAudit = { record: jest.fn() };
  const mockAuthz = { assertGenealogyAccess: jest.fn() };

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
    mockAuthz.assertGenealogyAccess.mockResolvedValue('EDITOR');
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
    mockAuthz.assertGenealogyAccess.mockResolvedValue('EDITOR');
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
});
