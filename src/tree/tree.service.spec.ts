import { ForbiddenException } from '@nestjs/common';

import { TreeService } from '@/tree/tree.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

describe('TreeService.getRelationshipGraph (IDOR protection)', () => {
  const mockPrisma = {
    person: { findMany: jest.fn() },
    marriage: { findMany: jest.fn() },
    siblingRelationship: { findMany: jest.fn() },
    parentChildRelationship: { findMany: jest.fn() },
  };
  const mockAuthz = {
    canAccessPerson: jest.fn(),
    getReadableGenealogyIds: jest.fn(),
  };

  let service: TreeService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new TreeService(
      mockPrisma as unknown as PrismaService,
      mockAuthz as unknown as ScopedAuthorizationService,
    );
  });

  it('throws ForbiddenException when caller cannot access centerPersonId', async () => {
    mockAuthz.getReadableGenealogyIds.mockResolvedValue(['g1']);
    mockAuthz.canAccessPerson.mockResolvedValue(false);

    await expect(
      service.getRelationshipGraph('attacker', 'secret-person', { genealogyId: 'g1' }),
    ).rejects.toThrow(ForbiddenException);

    expect(mockPrisma.person.findMany).not.toHaveBeenCalled();
  });
});
