import { ConflictException, ForbiddenException, BadRequestException } from '@nestjs/common';

import { ProposalsService } from '@/proposals/proposals.service';
import { ProposalType, ProposalStatus } from '@/generated/prisma/client';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';

describe('ProposalsService', () => {
  it('CREATE_PERSON proposal does NOT create a GenealogyPerson before approval', async () => {
    const createPersonSpy = jest.fn();
    const tx = {
      approvalHistory: { create: jest.fn() },
      changeProposal: {
        create: jest.fn().mockResolvedValue({
          id: 'p1',
          status: ProposalStatus.PENDING,
          type: ProposalType.CREATE_PERSON,
        }),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const audit = { log: jest.fn() };
    const persons = { createPersonInTransaction: createPersonSpy };
    const auth = { requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }) };

    const service = new ProposalsService(
      prisma as never,
      audit as never,
      persons as never,
      auth as never,
    );
    const result = await service.submit('g1', 'u1', {
      type: ProposalType.CREATE_PERSON,
      payload: { fullName: 'Nguyễn Đức An' },
    });

    expect(result.status).toBe(ProposalStatus.PENDING);
    expect(createPersonSpy).not.toHaveBeenCalled();
  });

  it('rejects malformed or out-of-range proposal payloads at submission time', async () => {
    const auth = { requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }) };
    const service = new ProposalsService({} as never, {} as never, {} as never, auth as never);

    await expect(
      service.submit('g1', 'u1', {
        type: ProposalType.CREATE_PERSON,
        payload: { birthMonth: 99, fullName: 'Nguyễn Đức An' },
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.submit('g1', 'u1', {
        targetEntityId: UUID_1,
        payload: { parentId: 'not-a-uuid' },
        type: ProposalType.ADD_PARENT_RELATIONSHIP,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('enriches beforeSnapshot with parent and child names for ADD_PARENT_RELATIONSHIP', async () => {
    const tx = {
      approvalHistory: { create: jest.fn() },
      changeProposal: {
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'p2', ...data })),
      },
    };
    const prisma = {
      $transaction: jest.fn((fn) => fn(tx)),
      parentChildRelationship: { findMany: jest.fn().mockResolvedValue([]) },
      genealogyPerson: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({ id: UUID_2, fullName: 'Ông Nguyễn Văn Cha' })
          .mockResolvedValueOnce({ id: UUID_1, fullName: 'Anh Nguyễn Văn Con' }),
      },
    };
    const auth = { requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }) };
    const service = new ProposalsService(
      prisma as never,
      { log: jest.fn() } as never,
      { assertValidParentChildLink: jest.fn().mockResolvedValue(undefined) } as never,
      auth as never,
    );

    const created = await service.submit('g1', 'u1', {
      targetEntityId: UUID_1,
      payload: { parentId: UUID_2 },
      type: ProposalType.ADD_PARENT_RELATIONSHIP,
    });

    expect(created.beforeSnapshot).toEqual(
      expect.objectContaining({
        childName: 'Anh Nguyễn Văn Con',
        parentName: 'Ông Nguyễn Văn Cha',
      }),
    );
  });

  it('prevents self-approval even when submitter is admin', async () => {
    const tx = {
      changeProposal: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'p1',
          genealogyId: 'g1',
          submittedById: 'admin-1',
          status: ProposalStatus.PENDING,
        }),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };

    const service = new ProposalsService(prisma as never, {} as never, {} as never, auth as never);
    await expect(service.review('g1', 'p1', 'admin-1', { decision: 'APPROVED' })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('rejects concurrent approval when CAS updateMany affects 0 rows', async () => {
    const tx = {
      changeProposal: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findFirst: jest.fn().mockResolvedValue({
          id: 'p1',
          genealogyId: 'g1',
          submittedById: 'member-1',
          status: ProposalStatus.PENDING,
        }),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };

    const service = new ProposalsService(prisma as never, {} as never, {} as never, auth as never);
    await expect(service.review('g1', 'p1', 'admin-2', { decision: 'APPROVED' })).rejects.toThrow(
      ConflictException,
    );
  });

  it('preserves submitter attribution when applying an approved CREATE_PERSON proposal', async () => {
    const createPersonInTransaction = jest.fn().mockResolvedValue({ id: UUID_1 });
    const tx = {
      approvalHistory: { create: jest.fn() },
      changeProposal: {
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          id: 'prop-1',
          status: ProposalStatus.APPROVED,
        }),
        findFirst: jest.fn().mockResolvedValue({
          id: 'prop-1',
          baseVersion: null,
          genealogyId: 'g1',
          targetEntityId: null,
          submittedById: 'member-42',
          status: ProposalStatus.PENDING,
          type: ProposalType.CREATE_PERSON,
          payload: { fullName: 'Nguyễn Minh Khôi' },
        }),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const service = new ProposalsService(
      prisma as never,
      { log: jest.fn() } as never,
      { createPersonInTransaction } as never,
      auth as never,
    );

    await service.review('g1', 'prop-1', 'admin-99', { decision: 'APPROVED' });

    expect(createPersonInTransaction).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        genealogyId: 'g1',
        actorId: 'member-42',
        proposalId: 'prop-1',
        approvedById: 'admin-99',
      }),
      expect.objectContaining({ fullName: 'Nguyễn Minh Khôi' }),
    );
  });

  it('rejects CREATE_PERSON proposal with invalid lunar dates at submission time', async () => {
    const auth = { requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }) };
    const service = new ProposalsService({} as never, {} as never, {} as never, auth as never);

    // Lunar death year before lunar birth year
    await expect(
      service.submit('g1', 'u1', {
        type: ProposalType.CREATE_PERSON,
        payload: {
          birthLunarYear: 1990,
          deathLunarYear: 1980,
          fullName: 'Nguyễn Văn A',
        },
      }),
    ).rejects.toThrow(BadRequestException);

    // Lunar day provided without lunar month
    await expect(
      service.submit('g1', 'u1', {
        type: ProposalType.CREATE_PERSON,
        payload: {
          birthLunarDay: 15,
          fullName: 'Nguyễn Văn B',
        },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects ADD_PARENT_RELATIONSHIP proposal when relationship creates a cycle or duplicates', async () => {
    const auth = { requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }) };
    const prisma = {
      genealogyPerson: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({ id: UUID_2, fullName: 'Parent' })
          .mockResolvedValueOnce({ id: UUID_1, fullName: 'Child' }),
      },
    };
    const service = new ProposalsService(
      prisma as never,
      { log: jest.fn() } as never,
      {
        assertValidParentChildLink: jest
          .fn()
          .mockRejectedValue(
            new ConflictException(
              'A parent-child relationship between these persons already exists',
            ),
          ),
      } as never,
      auth as never,
    );

    await expect(
      service.submit('g1', 'u1', {
        targetEntityId: UUID_1,
        payload: { parentId: UUID_2 },
        type: ProposalType.ADD_PARENT_RELATIONSHIP,
      }),
    ).rejects.toThrow(ConflictException);

    // Cycle check
    prisma.genealogyPerson.findFirst
      .mockResolvedValueOnce({ id: UUID_2, fullName: 'Descendant' })
      .mockResolvedValueOnce({ id: UUID_1, fullName: 'Ancestor' });
    const cycleService = new ProposalsService(
      prisma as never,
      { log: jest.fn() } as never,
      {
        assertValidParentChildLink: jest
          .fn()
          .mockRejectedValue(
            new BadRequestException('Adding this relationship would create an ancestor cycle'),
          ),
      } as never,
      auth as never,
    );

    await expect(
      cycleService.submit('g1', 'u1', {
        targetEntityId: UUID_1,
        payload: { parentId: UUID_2 },
        type: ProposalType.ADD_PARENT_RELATIONSHIP,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects ADD_SPOUSE proposal when an active CURRENT marriage already exists', async () => {
    const auth = { requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }) };
    const prisma = {
      genealogyPerson: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({ id: UUID_1, fullName: 'Person A' })
          .mockResolvedValueOnce({ id: UUID_2, gender: 'FEMALE', fullName: 'Person B' }),
      },
    };
    const service = new ProposalsService(
      prisma as never,
      { log: jest.fn() } as never,
      {
        assertNotParentChildOrAncestor: jest.fn().mockResolvedValue(undefined),
        assertNoActiveDuplicateMarriage: jest
          .fn()
          .mockRejectedValue(
            new ConflictException('An active marriage between these persons already exists'),
          ),
      } as never,
      auth as never,
    );

    await expect(
      service.submit('g1', 'u1', {
        targetEntityId: UUID_1,
        type: ProposalType.ADD_SPOUSE,
        payload: { status: 'CURRENT', spousePersonId: UUID_2 },
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects UPDATE_SPOUSE proposal when endYear precedes existing startYear or causes self-marriage', async () => {
    const auth = { requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }) };
    const prisma = {
      marriageRelationship: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'm-1',
          version: 1,
          endDay: null,
          endYear: null,
          endMonth: null,
          startDay: null,
          startYear: 2010,
          personId: UUID_1,
          startMonth: null,
          endIsLunar: false,
          status: 'CURRENT',
          startIsLunar: false,
          spousePersonId: UUID_2,
          person: { fullName: 'Person A' },
          spousePerson: { fullName: 'Person B' },
        }),
      },
    };
    const service = new ProposalsService(
      prisma as never,
      { log: jest.fn() } as never,
      { assertNoActiveDuplicateMarriage: jest.fn() } as never,
      auth as never,
    );

    await expect(
      service.submit('g1', 'u1', {
        targetEntityId: 'm-1',
        payload: { endYear: 2005 },
        type: ProposalType.UPDATE_SPOUSE,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.submit('g1', 'u1', {
        targetEntityId: 'm-1',
        type: ProposalType.UPDATE_SPOUSE,
        payload: { spousePersonId: UUID_1 },
      }),
    ).rejects.toThrow(BadRequestException);

    // Clearing spousePersonId when existing marriage has no spouseName must fail
    prisma.marriageRelationship.findFirst.mockResolvedValueOnce({
      id: 'm-1',
      version: 1,
      endDay: null,
      endYear: null,
      endMonth: null,
      startDay: null,
      startYear: 2010,
      personId: UUID_1,
      spouseName: null,
      startMonth: null,
      endIsLunar: false,
      status: 'CURRENT',
      startIsLunar: false,
      spousePersonId: UUID_2,
      person: { fullName: 'Person A' },
      spousePerson: { fullName: 'Person B' },
    });
    await expect(
      service.submit('g1', 'u1', {
        targetEntityId: 'm-1',
        type: ProposalType.UPDATE_SPOUSE,
        payload: { spousePersonId: null },
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
