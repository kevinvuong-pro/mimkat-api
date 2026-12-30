import { ConflictException } from '@nestjs/common';

import { GenealogiesService } from '@/genealogies/genealogies.service';
import { GenealogyRole, MembershipStatus } from '@/generated/prisma/client';

describe('GenealogiesService', () => {
  it('excludes user.email from listMembers search filter for non-admin members (prevents email enumeration)', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(0);
    const prisma = {
      genealogyMembership: { count, findMany },
    };
    const auth = {
      isAdminRole: jest.fn().mockReturnValue(false),
      requireMember: jest.fn().mockResolvedValue({ role: GenealogyRole.MEMBER }),
    };

    const service = new GenealogiesService(
      prisma as never,
      { log: jest.fn() } as never,
      auth as never,
    );

    await service.listMembers(
      'gen-1',
      'member-1',
      { page: 1, skip: 0, limit: 20 },
      {
        search: 'secret@',
      },
    );

    const whereArg = findMany.mock.calls[0][0].where;
    expect(whereArg.user.OR).toEqual([
      { fullName: { contains: 'secret@', mode: 'insensitive' } },
      { username: { contains: 'secret@', mode: 'insensitive' } },
    ]);
  });

  it('cleans up PersonAccountAssociation and cancels pending proposals when revoking a member', async () => {
    const tx = {
      changeProposal: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
      personAccountAssociation: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      genealogyMembership: {
        update: jest.fn().mockResolvedValue({ id: 'm-2', status: MembershipStatus.REVOKED }),
        findFirst: jest.fn().mockResolvedValue({
          id: 'm-2',
          userId: 'u-2',
          genealogyId: 'gen-1',
          role: GenealogyRole.MEMBER,
          status: MembershipStatus.APPROVED,
        }),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const auth = {
      requireAdmin: jest.fn().mockResolvedValue({ role: GenealogyRole.OWNER }),
    };

    const service = new GenealogiesService(
      prisma as never,
      { log: jest.fn() } as never,
      auth as never,
    );

    await service.revokeMember('gen-1', 'm-2', 'owner-1');

    expect(tx.personAccountAssociation.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u-2', genealogyId: 'gen-1' },
    });
    expect(tx.changeProposal.updateMany).toHaveBeenCalled();
  });

  it('prevents owner from leaving genealogy without transferring ownership', async () => {
    const auth = {
      requireMember: jest.fn().mockResolvedValue({
        id: 'm-owner',
        userId: 'owner-1',
        genealogyId: 'gen-1',
        role: GenealogyRole.OWNER,
      }),
    };
    const service = new GenealogiesService({} as never, {} as never, auth as never);

    await expect(service.leaveGenealogy('gen-1', 'owner-1')).rejects.toThrow(ConflictException);
  });
});
