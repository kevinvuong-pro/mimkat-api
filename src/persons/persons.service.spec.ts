import { NotFoundException, ForbiddenException } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { PersonsService } from '@/persons/persons.service';
import { MembershipsService } from '@/memberships/memberships.service';

describe('PersonsService (Membership-scoped access, no User-Person link)', () => {
  const prisma = {
    $transaction: jest.fn(),
    genealogyPerson: { findMany: jest.fn() },
    person: { count: jest.fn(), create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
  };
  const auditService = { record: jest.fn() };
  const membershipsService = {
    getActiveMembership: jest.fn(),
    canManageAnyInGenealogy: jest.fn(),
    getAccessibleGenealogyIds: jest.fn(),
  };

  let service: PersonsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new PersonsService(
      prisma as unknown as PrismaService,
      auditService as unknown as AuditService,
      membershipsService as unknown as MembershipsService,
    );
  });

  it('returns empty list when user has no approved genealogy memberships', async () => {
    membershipsService.getAccessibleGenealogyIds.mockResolvedValue([]);
    const result = await service.findAll('user-no-clan', { page: 1, skip: 0, limit: 20 });
    expect(result.items).toEqual([]);
    expect(result.meta.total).toBe(0);
    expect(prisma.person.findMany).not.toHaveBeenCalled();
  });

  it('denies findOne when user does not belong to any genealogy', async () => {
    membershipsService.getAccessibleGenealogyIds.mockResolvedValue([]);
    await expect(service.findOne('user-no-clan', 'person-1')).rejects.toThrow(ForbiddenException);
  });

  it('throws NotFoundException when person is outside user authorized genealogies', async () => {
    membershipsService.getAccessibleGenealogyIds.mockResolvedValue(['g1']);
    prisma.person.findFirst.mockResolvedValue({
      siblingsAsA: [],
      siblingsAsB: [],
      marriagesAsA: [],
      marriagesAsB: [],
      genealogyProfiles: [],
      childRelationships: [],
      id: 'person-other-clan',
      parentRelationships: [],
    });
    await expect(service.findOne('member-g1', 'person-other-clan')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('forbids creating a person when user has no approved genealogy memberships', async () => {
    membershipsService.getAccessibleGenealogyIds.mockResolvedValue([]);
    await expect(service.create('user-no-clan', { fullName: 'Nguyễn Văn Test' })).rejects.toThrow(
      ForbiddenException,
    );
  });
});
