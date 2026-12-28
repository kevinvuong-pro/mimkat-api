import { ConflictException, ForbiddenException } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { MembershipRole, MembershipStatus } from '@/generated/prisma/client';

describe('MembershipsService (system-admin isolation, ADMIN & MEMBER)', () => {
  const mockTx = {
    role: { findMany: jest.fn().mockResolvedValue([]) },
    userRole: { upsert: jest.fn(), deleteMany: jest.fn() },
    genealogyMembership: {
      create: jest.fn(),
      delete: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const prisma = {
    genealogy: { findMany: jest.fn(), findFirst: jest.fn() },
    $transaction: jest.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
    genealogyMembership: {
      count: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
  };
  const rbacService = { isSystemAdmin: jest.fn() };

  let service: MembershipsService;

  beforeEach(() => {
    jest.clearAllMocks();
    rbacService.isSystemAdmin.mockResolvedValue(false);
    service = new MembershipsService(
      prisma as unknown as PrismaService,
      rbacService as unknown as RbacService,
    );
  });

  it('denies system-admin from reading internal genealogy data', async () => {
    rbacService.isSystemAdmin.mockResolvedValue(true);
    await expect(service.assertCanReadGenealogy('sys-admin-1', 'g-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('denies regular user without approved membership from reading a genealogy', async () => {
    prisma.genealogyMembership.findUnique.mockResolvedValue(null);
    await expect(service.assertCanReadGenealogy('user-1', 'g-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('denies user with PENDING membership from reading a genealogy', async () => {
    prisma.genealogyMembership.findUnique.mockResolvedValue({
      id: 'm-pending',
      genealogyId: 'g-1',
      role: MembershipRole.MEMBER,
      status: MembershipStatus.PENDING,
    });
    await expect(service.assertCanReadGenealogy('user-1', 'g-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('allows user with APPROVED membership to read a genealogy', async () => {
    prisma.genealogyMembership.findUnique.mockResolvedValue({
      id: 'm-ok',
      genealogyId: 'g-1',
      role: MembershipRole.MEMBER,
      status: MembershipStatus.APPROVED,
    });
    const scope = await service.assertCanReadGenealogy('user-1', 'g-1');
    expect(scope.genealogyId).toBe('g-1');
    expect(scope.role).toBe(MembershipRole.MEMBER);
  });

  it('allows ADMIN to manage their genealogy and denies MEMBER', async () => {
    prisma.genealogyMembership.findUnique.mockResolvedValueOnce({
      id: 'm-admin',
      genealogyId: 'g-1',
      role: MembershipRole.ADMIN,
      status: MembershipStatus.APPROVED,
    });
    await expect(service.assertCanManageGenealogy('admin-1', 'g-1')).resolves.toMatchObject({
      role: MembershipRole.ADMIN,
    });

    prisma.genealogyMembership.findUnique.mockResolvedValueOnce({
      id: 'm-member',
      genealogyId: 'g-1',
      role: MembershipRole.MEMBER,
      status: MembershipStatus.APPROVED,
    });
    await expect(service.assertCanManageGenealogy('user-1', 'g-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('creates a PENDING join request with default MEMBER role', async () => {
    prisma.genealogy.findFirst.mockResolvedValue({ id: 'g-1', name: 'Họ Nguyễn' });
    prisma.genealogyMembership.findUnique.mockResolvedValue(null);
    prisma.genealogyMembership.create.mockResolvedValue({
      id: 'm-new',
      genealogyId: 'g-1',
      role: MembershipRole.MEMBER,
      status: MembershipStatus.PENDING,
    });

    const res = await service.requestJoin('user-1', {
      genealogyId: 'g-1',
      requestNote: 'Xin gia nhập',
    });
    expect(res.role).toBe(MembershipRole.MEMBER);
    expect(res.status).toBe(MembershipStatus.PENDING);
  });

  it('blocks duplicate join request when already PENDING', async () => {
    prisma.genealogy.findFirst.mockResolvedValue({ id: 'g-1', name: 'Họ Nguyễn' });
    prisma.genealogyMembership.findUnique.mockResolvedValue({
      id: 'm-1',
      status: MembershipStatus.PENDING,
    });
    await expect(service.requestJoin('user-1', { genealogyId: 'g-1' })).rejects.toThrow(
      ConflictException,
    );
  });

  it('prevents MEMBER from approving a membership request', async () => {
    prisma.genealogyMembership.findUnique
      .mockResolvedValueOnce({
        id: 'm-target',
        genealogyId: 'g-1',
        status: MembershipStatus.PENDING,
      })
      .mockResolvedValueOnce({
        id: 'm-actor',
        genealogyId: 'g-1',
        role: MembershipRole.MEMBER,
        status: MembershipStatus.APPROVED,
      });

    await expect(
      service.reviewMembership('user-1', 'm-target', 'APPROVED', {
        role: MembershipRole.ADMIN,
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
