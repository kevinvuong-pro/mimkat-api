import { NotFoundException, ForbiddenException } from '@nestjs/common';

import { PrismaService } from '@/prisma/prisma.service';
import { PersonsService } from '@/persons/persons.service';
import { MembershipsService } from '@/memberships/memberships.service';

describe('PersonsService (Membership-scoped access, no User-Person link)', () => {
  const prisma = {
    $transaction: jest.fn(),
    genealogyPerson: { findMany: jest.fn() },
    person: { count: jest.fn(), create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
  };
  const membershipsService = {
    getActiveMembership: jest.fn(),
    canManageAnyInGenealogy: jest.fn(),
    getAccessibleGenealogyIds: jest.fn(),
    getManagedGenealogyScopes: jest.fn(),
  };

  let service: PersonsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new PersonsService(
      prisma as unknown as PrismaService,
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

  it('forbids creating a person when user is not a genealogy or branch admin', async () => {
    membershipsService.getManagedGenealogyScopes.mockResolvedValue([]);
    await expect(
      service.create('user-member-only', { fullName: 'Nguyễn Văn Test' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('forbids editing an orphan person not linked to any genealogy', async () => {
    prisma.person.findFirst.mockResolvedValue({ id: 'orphan-1', fullName: 'Orphan' });
    prisma.genealogyPerson.findMany.mockResolvedValue([]);
    await expect(
      service.update('branch-admin-1', 'orphan-1', { fullName: 'Updated' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('creates both Person and GenealogyPerson in one transaction so new records appear in list', async () => {
    const tx = {
      person: { create: jest.fn().mockResolvedValue({ id: 'p-new', fullName: 'Nguyễn Văn Mới' }) },
      genealogyPerson: { create: jest.fn().mockResolvedValue({ id: 'gp-new' }) },
    };
    prisma.$transaction.mockImplementation((cb: (t: typeof tx) => unknown) => cb(tx));
    membershipsService.getManagedGenealogyScopes.mockResolvedValue([
      { id: 'm-1', genealogyId: 'g-1', role: 'GENEALOGY_ADMIN', branchId: null },
    ]);

    const res = await service.create('admin-1', { fullName: 'Nguyễn Văn Mới' });
    expect(res.id).toBe('p-new');
    expect(tx.person.create).toHaveBeenCalledTimes(1);
    expect(tx.genealogyPerson.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        personId: 'p-new',
        genealogyId: 'g-1',
        branchId: null,
      }),
    });
  });
});
