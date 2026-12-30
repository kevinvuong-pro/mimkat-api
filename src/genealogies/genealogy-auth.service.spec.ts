import { NotFoundException, ForbiddenException } from '@nestjs/common';

import { GenealogyAuthService } from '@/genealogies/genealogy-auth.service';
import { GenealogyRole, MembershipStatus } from '@/generated/prisma/client';

describe('GenealogyAuthService', () => {
  const createPrismaMock = () => ({
    genealogy: { findFirst: jest.fn() },
    genealogyMembership: { findUnique: jest.fn() },
  });

  it('throws NotFoundException when genealogy does not exist', async () => {
    const prisma = createPrismaMock();
    prisma.genealogy.findFirst.mockResolvedValue(null);
    const service = new GenealogyAuthService(prisma as never);

    await expect(service.requireMember('gen-1', 'user-1')).rejects.toThrow(NotFoundException);
  });

  it('denies access when user has no approved membership (including system-admin)', async () => {
    const prisma = createPrismaMock();
    prisma.genealogy.findFirst.mockResolvedValue({
      version: 1,
      id: 'gen-1',
      ownerId: 'owner',
      name: 'Ho Nguyen',
    });
    prisma.genealogyMembership.findUnique.mockResolvedValue(null);
    const service = new GenealogyAuthService(prisma as never);

    await expect(service.requireMember('gen-1', 'sys-admin-id')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('denies MEMBER from admin actions', async () => {
    const prisma = createPrismaMock();
    prisma.genealogy.findFirst.mockResolvedValue({
      version: 1,
      id: 'gen-1',
      ownerId: 'owner',
      name: 'Ho Nguyen',
    });
    prisma.genealogyMembership.findUnique.mockResolvedValue({
      id: 'm1',
      userId: 'u1',
      genealogyId: 'gen-1',
      role: GenealogyRole.MEMBER,
      status: MembershipStatus.APPROVED,
    });
    const service = new GenealogyAuthService(prisma as never);

    await expect(service.requireAdmin('gen-1', 'u1')).rejects.toThrow(ForbiddenException);
  });

  it('allows OWNER for admin and owner checks', async () => {
    const prisma = createPrismaMock();
    prisma.genealogy.findFirst.mockResolvedValue({
      version: 1,
      id: 'gen-1',
      ownerId: 'owner',
      name: 'Ho Nguyen',
    });
    prisma.genealogyMembership.findUnique.mockResolvedValue({
      id: 'm1',
      userId: 'owner',
      genealogyId: 'gen-1',
      role: GenealogyRole.OWNER,
      status: MembershipStatus.APPROVED,
    });
    const service = new GenealogyAuthService(prisma as never);

    await expect(service.requireAdmin('gen-1', 'owner')).resolves.toMatchObject({
      role: GenealogyRole.OWNER,
    });
    await expect(service.requireOwner('gen-1', 'owner')).resolves.toMatchObject({
      role: GenealogyRole.OWNER,
    });
  });
});
