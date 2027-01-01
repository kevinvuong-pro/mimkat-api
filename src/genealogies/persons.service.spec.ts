import { ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';

import { PersonsService } from '@/genealogies/persons.service';
import { Gender, MarriageStatus, ParentChildType } from '@/generated/prisma/client';

describe('PersonsService', () => {
  it('blocks self-parenting', async () => {
    const prisma = {};
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const service = new PersonsService(prisma as never, { log: jest.fn() } as never, auth as never);

    await expect(
      service.addParentChild('g1', 'admin-1', { childId: 'p1', parentId: 'p1' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('detects indirect ancestor cycle (A -> B -> C, adding C -> A)', async () => {
    const findMany = jest
      .fn()
      .mockResolvedValueOnce([{ childId: 'B' }])
      .mockResolvedValueOnce([{ childId: 'C' }]);

    const prisma = { parentChildRelationship: { findMany } };
    const service = new PersonsService(prisma as never, {} as never, {} as never);

    const isCycle = await service.wouldCreateCycle('g1', 'C', 'A');
    expect(isCycle).toBe(true);
  });

  it('allows female person to have children and enforces max 2 biological parents', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'g1' }]),
      marriageRelationship: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      genealogyPerson: {
        findFirst: jest.fn().mockResolvedValue({ id: 'ok', gender: Gender.FEMALE }),
      },
      parentChildRelationship: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'rel-1',
          parentId: 'mom-1',
          childId: 'child-1',
          type: ParentChildType.BIOLOGICAL,
        }),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const audit = { log: jest.fn() };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const service = new PersonsService(prisma as never, audit as never, auth as never);

    const rel = await service.addParentChild('g1', 'admin-1', {
      parentId: 'mom-1',
      childId: 'child-1',
    });
    expect(rel.parentId).toBe('mom-1');

    // Now simulate 2 existing biological parents
    tx.parentChildRelationship.findMany.mockResolvedValueOnce([
      { id: 'r1', parentId: 'dad-1', type: ParentChildType.BIOLOGICAL },
      { id: 'r2', parentId: 'mom-1', type: ParentChildType.BIOLOGICAL },
    ]);
    await expect(
      service.addParentChild('g1', 'admin-1', {
        childId: 'child-1',
        parentId: 'extra-bio',
        type: ParentChildType.BIOLOGICAL,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks duplicate CURRENT marriage even when an older DIVORCED marriage exists', async () => {
    const tx = {
      parentChildRelationship: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      marriageRelationship: {
        findFirst: jest.fn().mockResolvedValue({ id: 'm-active', status: MarriageStatus.CURRENT }),
      },
      genealogyPerson: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({ id: 'p1', fullName: 'Husband', gender: Gender.MALE })
          .mockResolvedValueOnce({ id: 'p2', fullName: 'Wife', gender: Gender.FEMALE }),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const service = new PersonsService(prisma as never, { log: jest.fn() } as never, auth as never);

    await expect(
      service.addMarriage('g1', 'admin-1', {
        personId: 'p1',
        spousePersonId: 'p2',
        status: MarriageStatus.CURRENT,
      }),
    ).rejects.toThrow(ConflictException);
    expect(tx.marriageRelationship.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: MarriageStatus.CURRENT }),
      }),
    );
  });

  it('deletePerson soft-deletes relationships, cancels pending proposals, and unlinks account without deleting User', async () => {
    const deleteUserSpy = jest.fn();
    const tx = {
      user: { delete: deleteUserSpy, deleteMany: deleteUserSpy },
      document: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      milestone: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      changeProposal: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      personAccountAssociation: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      genealogyPerson: {
        update: jest.fn().mockResolvedValue({}),
        findFirst: jest.fn().mockResolvedValue({ id: 'p1', fullName: 'Test Person' }),
      },
      marriageRelationship: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([{ id: 'm-existing' }]),
      },
      parentChildRelationship: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
        findMany: jest.fn().mockResolvedValue([{ id: 'pc-existing-1' }, { id: 'pc-existing-2' }]),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const audit = { log: jest.fn() };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const service = new PersonsService(prisma as never, audit as never, auth as never);

    const res = await service.deletePerson('g1', 'p1', 'admin-1');
    expect(res).toEqual({
      deleted: true,
      removedMarriageLinks: 1,
      removedParentChildLinks: 2,
    });
    expect(tx.personAccountAssociation.deleteMany).toHaveBeenCalled();
    expect(tx.changeProposal.updateMany).toHaveBeenCalled();
    expect(deleteUserSpy).not.toHaveBeenCalled();
  });

  it('getLineageHighlight throws NotFoundException when person does not exist', async () => {
    const prisma = {
      genealogyPerson: { findFirst: jest.fn().mockResolvedValue(null) },
      parentChildRelationship: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const auth = {
      isAdminRole: jest.fn().mockReturnValue(false),
      requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }),
    };
    const service = new PersonsService(prisma as never, {} as never, auth as never);

    await expect(service.getLineageHighlight('g1', 'missing-id', 'u1')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('getLineageHighlight returns all ancestors and descendants in O(V+E)', async () => {
    const prisma = {
      genealogyPerson: { findFirst: jest.fn().mockResolvedValue({ id: 'p2' }) },
      parentChildRelationship: {
        findMany: jest.fn().mockResolvedValue([
          { childId: 'p2', parentId: 'p1' },
          { childId: 'p3', parentId: 'p2' },
          { childId: 'p4', parentId: 'p3' },
          { parentId: 'other', childId: 'unrelated' },
        ]),
      },
    };
    const auth = {
      isAdminRole: jest.fn().mockReturnValue(false),
      requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }),
    };
    const service = new PersonsService(prisma as never, {} as never, auth as never);

    const res = await service.getLineageHighlight('g1', 'p2', 'u1');
    expect(res).toEqual({
      personId: 'p2',
      ancestorIds: ['p1'],
      descendantIds: ['p3', 'p4'],
    });
  });

  it('acquires genealogy row lock (FOR UPDATE) inside addMarriage transaction', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'g1' }]),
      parentChildRelationship: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      marriageRelationship: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'm1', personId: 'p1', spousePersonId: 'p2' }),
      },
      genealogyPerson: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({ id: 'p1', fullName: 'A', gender: Gender.MALE })
          .mockResolvedValueOnce({ id: 'p2', fullName: 'B', gender: Gender.FEMALE }),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const service = new PersonsService(prisma as never, { log: jest.fn() } as never, auth as never);

    await service.addMarriage('g1', 'admin-1', {
      personId: 'p1',
      spousePersonId: 'p2',
      status: MarriageStatus.CURRENT,
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('computes age from lunar years when solar years are missing', async () => {
    const prisma = {
      genealogyPerson: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'p1',
            avatar: null,
            birthDay: null,
            deathDay: null,
            birthYear: null,
            deathYear: null,
            birthMonth: null,
            deathMonth: null,
            isDeceased: true,
            fullName: 'Cụ Tổ',
            birthIsLunar: true,
            deathIsLunar: true,
            birthLunarDay: null,
            deathLunarDay: null,
            birthLunarYear: 1920,
            deathLunarYear: 1995,
            birthLunarMonth: null,
            deathLunarMonth: null,
            birthDatePrecision: 'YEAR',
            deathDatePrecision: 'YEAR',
          },
        ]),
      },
    };
    const auth = {
      isAdminRole: jest.fn().mockReturnValue(false),
      requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }),
    };
    const service = new PersonsService(prisma as never, {} as never, auth as never);

    const res = await service.listPersons('g1', 'u1', { page: 1, skip: 0, limit: 20 });
    expect(res.items[0].age).toBe(75);
  });

  it('syncs cached spouseName and spouseGender on MarriageRelationship when updating a person', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      marriageRelationship: { updateMany },
      genealogyPerson: {
        update: jest.fn().mockResolvedValue({
          id: 'p1',
          version: 2,
          birthDay: null,
          deathDay: null,
          birthYear: null,
          deathYear: null,
          birthMonth: null,
          deathMonth: null,
          isDeceased: false,
          birthIsLunar: false,
          deathIsLunar: false,
          fullName: 'New Name',
          gender: Gender.OTHER,
          birthDatePrecision: 'UNKNOWN',
          deathDatePrecision: 'UNKNOWN',
        }),
        findFirst: jest.fn().mockResolvedValue({
          id: 'p1',
          version: 1,
          birthDay: null,
          deathDay: null,
          birthYear: null,
          deathYear: null,
          birthMonth: null,
          deathMonth: null,
          deathPlace: null,
          isDeceased: false,
          birthIsLunar: false,
          birthLunarDay: null,
          deathIsLunar: false,
          deathLunarDay: null,
          gender: Gender.MALE,
          birthLunarYear: null,
          deathLunarYear: null,
          fullName: 'Old Name',
          birthLunarMonth: null,
          deathLunarMonth: null,
        }),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const audit = { log: jest.fn() };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const service = new PersonsService(prisma as never, audit as never, auth as never);

    await service.updatePerson('g1', 'p1', 'admin-1', {
      fullName: 'New Name',
      gender: Gender.OTHER,
    });
    expect(updateMany).toHaveBeenCalledWith({
      data: { spouseName: 'New Name', spouseGender: Gender.OTHER },
      where: { deletedAt: null, genealogyId: 'g1', spousePersonId: 'p1' },
    });
  });

  it('assertValidParentChildLink rejects duplicate active parent-child links', async () => {
    const prisma = {
      parentChildRelationship: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'r1', parentId: 'dad-1', type: ParentChildType.BIOLOGICAL }]),
      },
    };
    const service = new PersonsService(prisma as never, {} as never, {} as never);

    await expect(
      service.assertValidParentChildLink('g1', 'dad-1', 'child-1', ParentChildType.ADOPTED),
    ).rejects.toThrow(ConflictException);
  });

  it('assertValidParentChildLink allows ADOPTED parent even when child already has 2 BIOLOGICAL parents', async () => {
    const prisma = {
      marriageRelationship: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      parentChildRelationship: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            { id: 'r1', parentId: 'bio-dad', type: ParentChildType.BIOLOGICAL },
            { id: 'r2', parentId: 'bio-mom', type: ParentChildType.BIOLOGICAL },
          ])
          .mockResolvedValueOnce([]),
      },
    };
    const service = new PersonsService(prisma as never, {} as never, {} as never);

    await expect(
      service.assertValidParentChildLink(
        'g1',
        'adoptive-parent',
        'child-1',
        ParentChildType.ADOPTED,
      ),
    ).resolves.toBeUndefined();
  });

  it('assertNoActiveDuplicateMarriage excludes the marriage being updated', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const prisma = { marriageRelationship: { findFirst } };
    const service = new PersonsService(prisma as never, {} as never, {} as never);

    await service.assertNoActiveDuplicateMarriage('g1', 'p1', 'p2', 'm-current');
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { not: 'm-current' },
          status: MarriageStatus.CURRENT,
        }),
      }),
    );
  });

  it('getPersonDetail includes sortOrder for both primary and inverse marriages', async () => {
    const prisma = {
      auditLog: { findMany: jest.fn().mockResolvedValue([]) },
      document: { findMany: jest.fn().mockResolvedValue([]) },
      milestone: { findMany: jest.fn().mockResolvedValue([]) },
      changeProposal: { findMany: jest.fn().mockResolvedValue([]) },
      parentChildRelationship: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      genealogyPerson: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'p1',
          avatar: null,
          birthDay: null,
          deathDay: null,
          birthYear: 1980,
          deathYear: null,
          birthMonth: null,
          deathMonth: null,
          association: null,
          isDeceased: false,
          birthIsLunar: false,
          deathIsLunar: false,
          fullName: 'Person 1',
          birthDatePrecision: 'YEAR',
          deathDatePrecision: 'UNKNOWN',
        }),
      },
      marriageRelationship: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            {
              version: 1,
              notes: null,
              endDay: null,
              sortOrder: 2,
              endYear: null,
              endMonth: null,
              startDay: null,
              id: 'm-primary',
              startYear: 2010,
              startMonth: null,
              endIsLunar: false,
              spouseName: 'Ext',
              status: 'CURRENT',
              spousePerson: null,
              startIsLunar: false,
              spousePersonId: null,
              spouseGender: 'FEMALE',
              startDatePrecision: 'YEAR',
              endDatePrecision: 'UNKNOWN',
            },
          ])
          .mockResolvedValueOnce([
            {
              version: 1,
              notes: null,
              endDay: null,
              sortOrder: 1,
              endYear: null,
              endMonth: null,
              personId: 'p2',
              startDay: null,
              id: 'm-inverse',
              startYear: 2005,
              startMonth: null,
              endIsLunar: false,
              status: 'DIVORCED',
              startIsLunar: false,
              startDatePrecision: 'YEAR',
              endDatePrecision: 'UNKNOWN',
              person: { avatar: null, gender: 'MALE', fullName: 'Person 2' },
            },
          ]),
      },
    };
    const auth = {
      isAdminRole: jest.fn().mockReturnValue(false),
      requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }),
    };
    const service = new PersonsService(prisma as never, {} as never, auth as never);

    const detail = await service.getPersonDetail('g1', 'p1', 'u1');
    expect(
      detail.spouses.map((s) => ({ id: s.id, direction: s.direction, sortOrder: s.sortOrder })),
    ).toEqual([
      { sortOrder: 1, id: 'm-inverse', direction: 'inverse' },
      { sortOrder: 2, id: 'm-primary', direction: 'primary' },
    ]);
  });

  it('getGraph throws NotFoundException when focusPersonId does not exist', async () => {
    const prisma = {
      marriageRelationship: { findMany: jest.fn().mockResolvedValue([]) },
      parentChildRelationship: { findMany: jest.fn().mockResolvedValue([]) },
      genealogyPerson: {
        count: jest.fn().mockResolvedValue(2),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const auth = { requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }) };
    const service = new PersonsService(prisma as never, {} as never, auth as never);

    await expect(service.getGraph('g1', 'u1', { focusPersonId: 'missing-person' })).rejects.toThrow(
      'Focus person not found in this genealogy',
    );
  });

  it('infers birthDatePrecision from active calendar without mixing solar and lunar parts', async () => {
    const createMock = jest.fn().mockImplementation(({ data }) =>
      Promise.resolve({
        id: 'p-mixed',
        ...data,
      }),
    );
    const tx = {
      genealogyPerson: { create: createMock },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const prisma = {
      $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    };
    const service = new PersonsService(prisma as never, audit as never, auth as never);

    await service.createPerson('g1', 'u1', {
      birthYear: 1990,
      birthLunarDay: 12,
      birthLunarMonth: 5,
      birthIsLunar: false,
      fullName: 'Nguyen Mixed',
    });

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          birthIsLunar: false,
          birthDatePrecision: 'YEAR',
        }),
      }),
    );
  });

  it('deletePerson cancels pending proposals targeting the person and removed relationships', async () => {
    const updateManyProposals = jest.fn().mockResolvedValue({ count: 2 });
    const tx = {
      changeProposal: { updateMany: updateManyProposals },
      document: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      milestone: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      personAccountAssociation: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      marriageRelationship: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([{ id: 'm-1' }]),
      },
      parentChildRelationship: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([{ id: 'pc-1' }]),
      },
      genealogyPerson: {
        update: jest.fn().mockResolvedValue({ id: 'p1' }),
        findFirst: jest.fn().mockResolvedValue({ id: 'p1', fullName: 'Person 1' }),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const prisma = {
      $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    };
    const service = new PersonsService(prisma as never, audit as never, auth as never);

    await service.deletePerson('g1', 'p1', 'admin-1');

    expect(updateManyProposals).toHaveBeenCalledWith({
      data: { status: 'CANCELLED', version: { increment: 1 } },
      where: {
        genealogyId: 'g1',
        status: 'PENDING',
        targetEntityId: { in: ['p1', 'pc-1', 'm-1'] },
      },
    });
  });

  it('assertValidParentChildLink rejects linking a spouse as parent or child', async () => {
    const prisma = {
      parentChildRelationship: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      marriageRelationship: {
        findFirst: jest.fn().mockResolvedValue({ id: 'm-1' }),
      },
    };
    const service = new PersonsService(prisma as never, {} as never, {} as never);

    await expect(
      service.assertValidParentChildLink('g1', 'spouse-a', 'spouse-b', ParentChildType.BIOLOGICAL),
    ).rejects.toThrow('A spouse cannot be linked as a parent or child');
  });

  it('blocks marriage between a parent/ancestor and their child/descendant', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'g1' }]),
      marriageRelationship: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      parentChildRelationship: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ childId: 'parent-1' }])
          .mockResolvedValue([]),
      },
      genealogyPerson: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({ id: 'parent-1', fullName: 'Parent', gender: Gender.MALE })
          .mockResolvedValueOnce({ id: 'child-1', fullName: 'Child', gender: Gender.FEMALE }),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const service = new PersonsService(prisma as never, { log: jest.fn() } as never, auth as never);

    await expect(
      service.addMarriage('g1', 'admin-1', {
        personId: 'parent-1',
        spousePersonId: 'child-1',
        status: MarriageStatus.CURRENT,
      }),
    ).rejects.toThrow(
      'Cannot create a marriage between a parent/ancestor and their child/descendant',
    );
  });
});
