import { RbacService } from '@/rbac/rbac.service';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';

describe('AuditService (Strict Isolation Between System Admin and Genealogy Scopes)', () => {
  const prisma = {
    genealogyMembership: { findMany: jest.fn() },
    auditLog: { count: jest.fn(), create: jest.fn(), findMany: jest.fn() },
  };
  const rbacService = { isSystemAdmin: jest.fn() };

  let service: AuditService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.auditLog.findMany.mockResolvedValue([]);
    prisma.auditLog.count.mockResolvedValue(0);
    service = new AuditService(
      prisma as unknown as PrismaService,
      rbacService as unknown as RbacService,
    );
  });

  it('restricts system-admin to platform RBAC audit logs only and blocks genealogyId queries', async () => {
    rbacService.isSystemAdmin.mockResolvedValue(true);

    const blocked = await service.list(
      { page: 1, skip: 0, limit: 20 },
      { genealogyId: 'g-1' },
      'sys-admin-1',
    );
    expect(blocked.items).toEqual([]);
    expect(prisma.auditLog.findMany).not.toHaveBeenCalled();

    await service.list({ page: 1, skip: 0, limit: 20 }, {}, 'sys-admin-1');
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          genealogyId: null,
          entityType: { in: ['Role', 'Permission', 'UserRole'] },
        },
      }),
    );
  });

  it('restricts GENEALOGY_ADMIN of Clan A from reading audit logs of Clan B or system logs', async () => {
    rbacService.isSystemAdmin.mockResolvedValue(false);
    prisma.genealogyMembership.findMany.mockResolvedValue([{ genealogyId: 'clan-a' }]);

    const crossClan = await service.list(
      { page: 1, skip: 0, limit: 20 },
      { genealogyId: 'clan-b' },
      'clan-a-admin',
    );
    expect(crossClan.items).toEqual([]);
    expect(prisma.auditLog.findMany).not.toHaveBeenCalled();

    await service.list({ page: 1, skip: 0, limit: 20 }, {}, 'clan-a-admin');
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { genealogyId: { in: ['clan-a'] } },
      }),
    );
  });
});
