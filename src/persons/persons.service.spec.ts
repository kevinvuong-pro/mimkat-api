import { BadRequestException } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { TreeService } from '@/tree/tree.service';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { PersonsService } from '@/persons/persons.service';
import { UserPersonLinkType } from '@/generated/prisma/client';

describe('PersonsService.linkUser', () => {
  const prisma = {
    user: { findUnique: jest.fn() },
    person: { findFirst: jest.fn() },
    userPerson: { upsert: jest.fn() },
  };
  const auditService = { record: jest.fn() };
  const rbacService = {};
  const treeService = {};
  let service: PersonsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new PersonsService(
      prisma as unknown as PrismaService,
      auditService as unknown as AuditService,
      rbacService as unknown as RbacService,
      treeService as unknown as TreeService,
    );
  });

  it('rejects linking a Person profile to a system-admin account', async () => {
    prisma.person.findFirst.mockResolvedValue({ id: 'person-1' });
    prisma.user.findUnique.mockResolvedValue({
      id: 'sys-admin-user',
      roles: [{ role: { name: 'system-admin' } }],
    });

    await expect(
      service.linkUser('clan-admin-id', 'person-1', {
        isPrimary: true,
        userId: 'sys-admin-user',
        linkType: UserPersonLinkType.SELF,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.userPerson.upsert).not.toHaveBeenCalled();
  });

  it('allows linking a Person profile to a standard clan member account', async () => {
    prisma.person.findFirst.mockResolvedValue({ id: 'person-1' });
    prisma.user.findUnique.mockResolvedValue({
      id: 'member-user',
      roles: [{ role: { name: 'user' } }],
    });
    prisma.userPerson.upsert.mockResolvedValue({
      id: 'link-1',
      personId: 'person-1',
      userId: 'member-user',
      linkType: UserPersonLinkType.SELF,
    });

    const result = await service.linkUser('clan-admin-id', 'person-1', {
      isPrimary: true,
      userId: 'member-user',
      linkType: UserPersonLinkType.SELF,
    });

    expect(result).toMatchObject({ id: 'link-1', userId: 'member-user' });
    expect(auditService.record).toHaveBeenCalled();
  });
});
