import { ConflictException, BadRequestException } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MemberPositionType } from '@/genealogies/dto/genealogy.dto';
import { GenealogiesService } from '@/genealogies/genealogies.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { Gender, MembershipRole, ParentChildType } from '@/generated/prisma/client';

describe('GenealogiesService (Onboarding, Soft Delete, Marriages & Parent-Child)', () => {
  const prisma = {
    $transaction: jest.fn(),
    person: { create: jest.fn() },
    genealogy: { update: jest.fn(), findFirst: jest.fn() },
    genealogyPerson: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
    marriage: { count: jest.fn(), create: jest.fn(), update: jest.fn(), findFirst: jest.fn() },
    parentChildRelationship: {
      create: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
  };
  const rbacService = { isSystemAdmin: jest.fn() };
  const membershipsService = {
    assertCanReadGenealogy: jest.fn(),
    assertCanManageGenealogy: jest.fn(),
  };

  let service: GenealogiesService;

  beforeEach(() => {
    jest.clearAllMocks();
    membershipsService.assertCanManageGenealogy.mockResolvedValue({
      id: 'm1',
      genealogyId: 'g1',
      role: MembershipRole.ADMIN,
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
  });

  it('creates CHILD, infers generationIndex, and links BOTH parents when marriageId is provided', async () => {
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
  });

  it('soft-deletes a genealogy via remove()', async () => {
    prisma.genealogy.update.mockResolvedValue({ id: 'g1', deletedAt: new Date() });
    const res = await service.remove('admin-1', 'g1');
    expect(res).toEqual({ id: 'g1', deleted: true });
    expect(prisma.genealogy.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'g1' },
        data: { deletedAt: expect.any(Date) },
      }),
    );
  });
});
