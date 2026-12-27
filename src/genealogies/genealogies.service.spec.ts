import { ConflictException, BadRequestException } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MemberPositionType } from '@/genealogies/dto/genealogy.dto';
import { GenealogiesService } from '@/genealogies/genealogies.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { Gender, MembershipRole, ParentChildType } from '@/generated/prisma/client';

describe('GenealogiesService.addPerson (Onboarding into Genealogy & Tree)', () => {
  const prisma = {
    $transaction: jest.fn(),
    person: { create: jest.fn() },
    branch: { findFirst: jest.fn() },
    genealogy: { findFirst: jest.fn() },
    parentChildRelationship: { create: jest.fn() },
    genealogyPerson: { create: jest.fn(), findFirst: jest.fn() },
    marriage: { count: jest.fn(), create: jest.fn(), findFirst: jest.fn() },
  };
  const rbacService = { isSystemAdmin: jest.fn() };
  const membershipsService = {
    assertCanManageBranch: jest.fn(),
    assertCanReadGenealogy: jest.fn(),
    assertCanManageGenealogy: jest.fn(),
  };

  let service: GenealogiesService;

  beforeEach(() => {
    jest.clearAllMocks();
    membershipsService.assertCanReadGenealogy.mockResolvedValue({
      id: 'm1',
      branchId: null,
      genealogyId: 'g1',
      role: MembershipRole.GENEALOGY_ADMIN,
    });
    prisma.genealogy.findFirst.mockResolvedValue({ id: 'g1' });
    prisma.genealogyPerson.findFirst.mockResolvedValue(null);
    service = new GenealogiesService(
      prisma as unknown as PrismaService,
      rbacService as unknown as RbacService,
      membershipsService as unknown as MembershipsService,
    );
  });

  it('rejects CHILD when parentId is missing', async () => {
    await expect(
      service.addPerson('admin-1', 'g1', {
        fullName: 'Nguyễn Văn Con',
        positionType: MemberPositionType.CHILD,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects SPOUSE when spouseId is missing', async () => {
    await expect(
      service.addPerson('admin-1', 'g1', {
        fullName: 'Trần Thị Vợ',
        positionType: MemberPositionType.SPOUSE,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks duplicate member with same name and birthYear unless allowDuplicate is true', async () => {
    prisma.genealogyPerson.findFirst.mockResolvedValueOnce({
      id: 'gp-dup',
      person: { id: 'p-dup', birthYear: 1990, fullName: 'Nguyễn Văn An' },
    });

    await expect(
      service.addPerson('admin-1', 'g1', {
        birthYear: 1990,
        fullName: 'Nguyễn Văn An',
        positionType: MemberPositionType.ROOT,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('creates ROOT as primary ancestor at generation 1', async () => {
    const tx = {
      parentChildRelationship: { create: jest.fn() },
      marriage: { count: jest.fn(), create: jest.fn(), findFirst: jest.fn() },
      person: { create: jest.fn().mockResolvedValue({ id: 'p-root', fullName: 'Cụ Thủy Tổ' }) },
      genealogyPerson: {
        create: jest.fn().mockResolvedValue({ id: 'gp-root', personId: 'p-root' }),
      },
    };
    prisma.$transaction.mockImplementation((cb: (t: typeof tx) => unknown) => cb(tx));

    await service.addPerson('admin-1', 'g1', {
      gender: Gender.MALE,
      fullName: 'Cụ Thủy Tổ',
      positionType: MemberPositionType.ROOT,
    });

    expect(tx.genealogyPerson.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          generationIndex: 1,
          isPatrilineal: true,
          isPrimaryAncestor: true,
        }),
      }),
    );
    expect(tx.parentChildRelationship.create).not.toHaveBeenCalled();
    expect(tx.marriage.create).not.toHaveBeenCalled();
  });

  it('creates CHILD, infers generationIndex & branchId, and links BOTH parents when marriageId is provided', async () => {
    const tx = {
      parentChildRelationship: { create: jest.fn().mockResolvedValue({ id: 'pc-1' }) },
      person: { create: jest.fn().mockResolvedValue({ id: 'p-child', fullName: 'Nguyễn Con' }) },
      marriage: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'm-1',
          personAId: 'p-father',
          personBId: 'p-mother',
        }),
      },
      genealogyPerson: {
        create: jest.fn().mockResolvedValue({ id: 'gp-child', personId: 'p-child' }),
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            branchId: 'b-1',
            id: 'gp-father',
            generationIndex: 2,
            isPatrilineal: true,
            personId: 'p-father',
            person: { id: 'p-father', fullName: 'Ông Cha', gender: Gender.MALE },
          })
          .mockResolvedValueOnce({
            id: 'gp-mother',
            personId: 'p-mother',
            person: { id: 'p-mother', gender: Gender.FEMALE },
          }),
      },
    };
    prisma.$transaction.mockImplementation((cb: (t: typeof tx) => unknown) => cb(tx));

    await service.addPerson('admin-1', 'g1', {
      marriageId: 'm-1',
      gender: Gender.MALE,
      parentId: 'p-father',
      birthOrderInFamily: 1,
      fullName: 'Nguyễn Con',
      positionType: MemberPositionType.CHILD,
    });

    expect(tx.genealogyPerson.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          branchId: 'b-1',
          generationIndex: 3,
          isPatrilineal: true,
          birthOrderInFamily: 1,
          isPrimaryAncestor: false,
        }),
      }),
    );
    expect(tx.parentChildRelationship.create).toHaveBeenCalledTimes(2);
    expect(tx.parentChildRelationship.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          marriageId: 'm-1',
          childId: 'p-child',
          parentId: 'p-father',
          relationType: ParentChildType.BIOLOGICAL_FATHER,
        }),
      }),
    );
    expect(tx.parentChildRelationship.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          marriageId: 'm-1',
          childId: 'p-child',
          parentId: 'p-mother',
          relationType: ParentChildType.BIOLOGICAL_MOTHER,
        }),
      }),
    );
  });

  it('creates SPOUSE as non-patrilineal at spouse generation and creates a Marriage record', async () => {
    const tx = {
      parentChildRelationship: { create: jest.fn() },
      person: { create: jest.fn().mockResolvedValue({ id: 'p-wife', fullName: 'Lê Vợ' }) },
      marriage: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: 'm-new' }),
      },
      genealogyPerson: {
        create: jest.fn().mockResolvedValue({ id: 'gp-wife', personId: 'p-wife' }),
        findFirst: jest.fn().mockResolvedValueOnce({
          branchId: 'b-1',
          id: 'gp-husband',
          generationIndex: 3,
          isPatrilineal: true,
          personId: 'p-husband',
          person: { id: 'p-husband', gender: Gender.MALE, fullName: 'Nguyễn Chồng' },
        }),
      },
    };
    prisma.$transaction.mockImplementation((cb: (t: typeof tx) => unknown) => cb(tx));

    await service.addPerson('admin-1', 'g1', {
      fullName: 'Lê Vợ',
      gender: Gender.FEMALE,
      spouseId: 'p-husband',
      marriageStartYear: 2020,
      positionType: MemberPositionType.SPOUSE,
    });

    expect(tx.genealogyPerson.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          branchId: 'b-1',
          generationIndex: 3,
          isPatrilineal: false,
          isPrimaryAncestor: false,
        }),
      }),
    );
    expect(tx.marriage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          startYear: 2020,
          genealogyId: 'g1',
          marriageOrderA: 1,
          marriageOrderB: 1,
          personBId: 'p-wife',
          personAId: 'p-husband',
        }),
      }),
    );
  });
});
