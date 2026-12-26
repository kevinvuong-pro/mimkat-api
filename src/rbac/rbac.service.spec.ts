import { Test, TestingModule } from '@nestjs/testing';

import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';

describe('RbacService', () => {
  let rbacService: RbacService;
  const prisma = {
    $transaction: jest.fn(),
    auditLog: { create: jest.fn() },
    genealogyMembership: { count: jest.fn() },
    user: { count: jest.fn(), findMany: jest.fn(), findUnique: jest.fn() },
    rolePermission: { findMany: jest.fn(), findFirst: jest.fn(), deleteMany: jest.fn() },
    permission: { count: jest.fn(), create: jest.fn(), findMany: jest.fn(), findUnique: jest.fn() },
    role: {
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    userRole: {
      count: jest.fn(),
      findMany: jest.fn(),
      createMany: jest.fn(),
      deleteMany: jest.fn(),
      findUnique: jest.fn(),
    },
  };

  const makeSystemAdminUser = () => ({
    isActive: true,
    roles: [
      {
        role: {
          name: 'system-admin',
          permissions: [
            { permission: { action: 'read', resource: 'roles' } },
            { permission: { action: 'create', resource: 'roles' } },
            { permission: { action: 'update', resource: 'roles' } },
            { permission: { action: 'delete', resource: 'roles' } },
            { permission: { action: 'read', resource: 'permissions' } },
            { permission: { action: 'manage', resource: 'permissions' } },
            { permission: { action: 'read', resource: 'users' } },
            { permission: { resource: 'users', action: 'assign_roles' } },
            { permission: { action: 'read', resource: 'audit' } },
          ],
        },
      },
    ],
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation((operation) => operation(prisma));
    prisma.genealogyMembership.count.mockResolvedValue(0);
    const module: TestingModule = await Test.createTestingModule({
      providers: [RbacService, { useValue: prisma, provide: PrismaService }],
    }).compile();

    rbacService = module.get<RbacService>(RbacService);
  });

  it('returns paginated RBAC roles, permissions, and users with hasPersonLink flag', async () => {
    prisma.role.findMany.mockResolvedValue([{ id: 'role-id' }]);
    prisma.role.count.mockResolvedValue(26);
    prisma.permission.findMany.mockResolvedValue([{ id: 'permission-id' }]);
    prisma.permission.count.mockResolvedValue(1);
    prisma.user.findMany.mockResolvedValue([{ id: 'user-id', _count: { memberships: 1 } }]);
    prisma.user.count.mockResolvedValue(1);

    const pagination = { page: 2, skip: 25, limit: 25 };

    await expect(rbacService.listRoles(pagination)).resolves.toEqual({
      items: [{ id: 'role-id' }],
      meta: {
        page: 2,
        total: 26,
        perPage: 25,
        totalPages: 2,
        hasNextPage: false,
        hasPreviousPage: true,
      },
    });
    await expect(rbacService.listPermissions(pagination)).resolves.toMatchObject({
      items: [{ id: 'permission-id' }],
      meta: { page: 2, total: 1, perPage: 25, totalPages: 1 },
    });
    await expect(rbacService.listUsers(' user ', pagination)).resolves.toMatchObject({
      meta: { page: 2, total: 1, perPage: 25, totalPages: 1 },
      items: [{ id: 'user-id', hasGenealogyMembership: true }],
    });
  });

  it('keeps system-admin isolated from genealogy permissions while granting platform permissions', async () => {
    prisma.user.findUnique.mockResolvedValue(makeSystemAdminUser());

    await expect(rbacService.isSystemAdmin('system-admin-id')).resolves.toBe(true);
    await expect(
      rbacService.hasPermission('system-admin-id', 'users', 'assign_roles'),
    ).resolves.toBe(true);
    await expect(rbacService.hasPermission('system-admin-id', 'genealogies', 'read')).resolves.toBe(
      false,
    );
    await expect(rbacService.hasPermission('system-admin-id', 'persons', 'update')).resolves.toBe(
      false,
    );
    await expect(rbacService.hasPermission('system-admin-id', 'approvals', 'review')).resolves.toBe(
      false,
    );
  });

  it('allows system-admin to create roles containing genealogy permissions without holding them personally', async () => {
    prisma.user.findUnique.mockResolvedValue(makeSystemAdminUser());
    prisma.role.findUnique.mockResolvedValue(null);
    prisma.permission.findMany.mockResolvedValue([
      { action: 'read', id: 'perm-gen-read', resource: 'genealogies' },
    ]);
    prisma.role.create.mockResolvedValue({
      id: 'new-role-id',
      description: 'Mô tả',
      name: 'Biên tập viên gia phả',
    });

    await expect(
      rbacService.createRole('system-admin-id', {
        description: 'Mô tả',
        name: 'Biên tập viên gia phả',
        permissionIds: ['perm-gen-read'],
      }),
    ).resolves.toMatchObject({ id: 'new-role-id' });
  });

  it('checks whether a user has any matching permission and filters authorized user IDs', async () => {
    prisma.user.findUnique.mockResolvedValue({
      roles: [
        {
          role: {
            name: 'user',
            permissions: [{ permission: { action: 'read', resource: 'chat' } }],
          },
        },
      ],
    });
    prisma.user.findMany.mockResolvedValue([{ id: 'user-a' }]);

    await expect(
      rbacService.hasAnyPermission('user-a', [
        { action: 'send', resource: 'chat' },
        { action: 'read', resource: 'chat' },
      ]),
    ).resolves.toBe(true);
    await expect(
      rbacService.hasAnyPermission('user-a', [{ action: 'send', resource: 'chat' }]),
    ).resolves.toBe(false);

    await expect(
      rbacService.filterUserIdsWithPermission(['user-a', 'user-b', 'user-a'], 'chat', 'read'),
    ).resolves.toEqual(['user-a']);
  });

  it('prevents a non-system-admin caller from granting permissions they do not have', async () => {
    prisma.permission.findMany.mockResolvedValue([
      { action: 'delete', resource: 'roles', id: 'permission-id' },
    ]);
    prisma.user.findUnique.mockResolvedValue({
      roles: [
        {
          role: {
            name: 'admin',
            permissions: [{ permission: { action: 'create', resource: 'roles' } }],
          },
        },
      ],
    });
    prisma.role.findUnique.mockResolvedValue(null);

    await expect(
      rbacService.createRole('limited-admin-id', {
        name: 'role-manager',
        permissionIds: ['permission-id'],
      }),
    ).rejects.toThrow('Cannot grant permission roles/delete');
    expect(prisma.role.create).not.toHaveBeenCalled();
  });

  it('rejects wildcard (*/*) permissions when creating roles', async () => {
    prisma.user.findUnique.mockResolvedValue(makeSystemAdminUser());
    prisma.role.findUnique.mockResolvedValue(null);
    prisma.permission.findMany.mockResolvedValue([
      { action: '*', resource: '*', id: 'wildcard-id' },
    ]);

    await expect(
      rbacService.createRole('system-admin-id', {
        name: 'custom-superuser',
        permissionIds: ['wildcard-id'],
      }),
    ).rejects.toThrow('Wildcard permissions are not allowed');
    expect(prisma.role.create).not.toHaveBeenCalled();
  });

  it('prevents a non-system-admin caller from assigning the system-admin role', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce({
        roles: [
          {
            role: {
              name: 'admin',
              permissions: [
                { permission: { resource: 'users', action: 'assign_roles' } },
                { permission: { action: 'read', resource: 'roles' } },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({ isActive: true, id: 'target-user' });
    prisma.role.findMany.mockResolvedValue([
      {
        isSystem: true,
        permissions: [],
        id: 'system-role-id',
        name: 'system-admin',
      },
    ]);
    prisma.userRole.findMany.mockResolvedValue([]);

    await expect(
      rbacService.assignUserRoles('limited-admin-id', 'target-user', {
        roleIds: ['system-role-id'],
      }),
    ).rejects.toThrow(
      'Chỉ quản trị viên hệ thống mới được phép gán hoặc thu hồi vai trò system-admin',
    );
    expect(prisma.userRole.deleteMany).not.toHaveBeenCalled();
  });

  it('prevents combining system-admin with any other role on the same account', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce(makeSystemAdminUser())
      .mockResolvedValueOnce({ isActive: true, id: 'target-user' });
    prisma.role.findMany.mockResolvedValue([
      { isSystem: true, permissions: [], id: 'system-role-id', name: 'system-admin' },
      { name: 'user', isSystem: true, permissions: [], id: 'user-role-id' },
    ]);
    prisma.userRole.findMany.mockResolvedValue([]);

    await expect(
      rbacService.assignUserRoles('system-admin-id', 'target-user', {
        roleIds: ['system-role-id', 'user-role-id'],
      }),
    ).rejects.toThrow(
      'Tài khoản quản trị viên hệ thống chỉ được giữ duy nhất vai trò system-admin',
    );
    expect(prisma.userRole.deleteMany).not.toHaveBeenCalled();
  });

  it('prevents assigning system-admin to a user already linked to a Person profile', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce(makeSystemAdminUser())
      .mockResolvedValueOnce({ isActive: true, id: 'target-user' });
    prisma.role.findMany.mockResolvedValue([
      { isSystem: true, permissions: [], id: 'system-role-id', name: 'system-admin' },
    ]);
    prisma.userRole.findMany.mockResolvedValue([]);
    prisma.genealogyMembership.count.mockResolvedValue(1);

    await expect(
      rbacService.assignUserRoles('system-admin-id', 'target-user', {
        roleIds: ['system-role-id'],
      }),
    ).rejects.toThrow(
      'Không thể gán vai trò quản trị viên hệ thống cho tài khoản đang tham gia dòng họ',
    );
    expect(prisma.userRole.deleteMany).not.toHaveBeenCalled();
  });

  it('does not allow a system role to be edited by a regular admin', async () => {
    prisma.user.findUnique.mockResolvedValue({
      roles: [
        {
          role: {
            name: 'admin',
            permissions: [{ permission: { action: 'update', resource: 'roles' } }],
          },
        },
      ],
    });
    prisma.role.findUnique.mockResolvedValue({
      name: 'admin',
      isSystem: true,
      permissions: [],
      id: 'admin-role-id',
    });

    await expect(
      rbacService.updateRole('admin-id', 'admin-role-id', { description: 'Updated' }),
    ).rejects.toThrow('System roles can only be changed by a system admin');
    expect(prisma.role.update).not.toHaveBeenCalled();
  });

  it('does not allow removing the final system administrator', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce(makeSystemAdminUser())
      .mockResolvedValueOnce({ id: 'admin-id', isActive: true });
    prisma.userRole.findMany.mockResolvedValue([
      {
        role: {
          permissions: [],
          name: 'system-admin',
        },
      },
    ]);
    prisma.role.findMany.mockResolvedValue([]);
    prisma.role.findUnique.mockResolvedValue({ id: 'system-admin-role-id' });
    prisma.userRole.findUnique.mockResolvedValue({ userId: 'admin-id' });
    prisma.userRole.count.mockResolvedValue(1);

    await expect(
      rbacService.assignUserRoles('admin-id', 'admin-id', { roleIds: [] }),
    ).rejects.toThrow('At least one system admin must remain assigned');
    expect(prisma.userRole.deleteMany).not.toHaveBeenCalled();
  });
});
