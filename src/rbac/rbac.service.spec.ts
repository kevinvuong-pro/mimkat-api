import { Test, TestingModule } from '@nestjs/testing';

import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';

describe('RbacService', () => {
  let rbacService: RbacService;
  const prisma = {
    $transaction: jest.fn(),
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

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation((operation) => operation(prisma));
    const module: TestingModule = await Test.createTestingModule({
      providers: [RbacService, { useValue: prisma, provide: PrismaService }],
    }).compile();

    rbacService = module.get<RbacService>(RbacService);
  });

  it('returns paginated RBAC roles, permissions, and users', async () => {
    prisma.role.findMany.mockResolvedValue([{ id: 'role-id' }]);
    prisma.role.count.mockResolvedValue(26);
    prisma.permission.findMany.mockResolvedValue([{ id: 'permission-id' }]);
    prisma.permission.count.mockResolvedValue(1);
    prisma.user.findMany.mockResolvedValue([{ id: 'user-id' }]);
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
      items: [{ id: 'user-id' }],
      meta: { page: 2, total: 1, perPage: 25, totalPages: 1 },
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 25, take: 25 }),
    );
    expect(prisma.user.count).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.any(Object) }),
    );
  });

  it('resolves permissions across the assigned roles', async () => {
    prisma.user.findUnique.mockResolvedValue({
      roles: [
        {
          role: {
            permissions: [{ permission: { action: 'read', resource: 'roles' } }],
          },
        },
      ],
    });

    await expect(rbacService.getPermissions('user-id')).resolves.toEqual(['roles/read']);
    await expect(rbacService.hasPermission('user-id', 'roles', 'read')).resolves.toBe(true);
    await expect(rbacService.hasPermission('user-id', 'roles', 'delete')).resolves.toBe(false);
  });

  it('honors the system wildcard', async () => {
    prisma.user.findUnique.mockResolvedValue({
      roles: [{ role: { permissions: [{ permission: { action: '*', resource: '*' } }] } }],
    });

    await expect(
      rbacService.hasPermission('system-admin-id', 'users', 'assign_roles'),
    ).resolves.toBe(true);
  });

  it('checks whether a user has any matching permission and filters authorized user IDs', async () => {
    prisma.user.findUnique.mockResolvedValue({
      roles: [{ role: { permissions: [{ permission: { action: 'read', resource: 'chat' } }] } }],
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
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: { id: true },
        where: expect.objectContaining({
          isActive: true,
          id: { in: ['user-a', 'user-b'] },
        }),
      }),
    );
  });

  it('prevents a caller from granting permissions they do not have', async () => {
    prisma.permission.findMany.mockResolvedValue([
      { action: 'delete', resource: 'roles', id: 'permission-id' },
    ]);
    prisma.user.findUnique
      .mockResolvedValueOnce({
        roles: [
          {
            role: {
              permissions: [{ permission: { action: 'create', resource: 'roles' } }],
            },
          },
        ],
      })
      .mockResolvedValue({
        roles: [
          {
            role: {
              permissions: [{ permission: { action: 'read', resource: 'roles' } }],
            },
          },
        ],
      });

    await expect(
      rbacService.createRole('limited-admin-id', {
        name: 'role-manager',
        permissionIds: ['permission-id'],
      }),
    ).rejects.toThrow('Cannot grant permission roles/delete');
    expect(prisma.role.create).not.toHaveBeenCalled();
  });

  it('reserves full system access for the system-admin role', async () => {
    prisma.user.findUnique.mockResolvedValue({
      roles: [
        {
          role: {
            permissions: [{ permission: { action: '*', resource: '*' } }],
          },
        },
      ],
    });
    prisma.permission.findMany.mockResolvedValue([
      { action: '*', resource: '*', id: 'full-access-id' },
    ]);

    await expect(
      rbacService.createRole('system-admin-id', {
        name: 'custom-superuser',
        permissionIds: ['full-access-id'],
      }),
    ).rejects.toThrow('Full system access is reserved for the system-admin role');
    expect(prisma.role.create).not.toHaveBeenCalled();
  });

  it('prevents a caller from assigning the system wildcard to another user', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce({
        roles: [
          {
            role: {
              permissions: [
                { permission: { resource: 'users', action: 'assign_roles' } },
                { permission: { action: 'read', resource: 'roles' } },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({ id: 'target-user' })
      .mockResolvedValue({
        roles: [
          {
            role: {
              permissions: [{ permission: { action: 'read', resource: 'roles' } }],
            },
          },
        ],
      });
    prisma.role.findMany.mockResolvedValue([
      {
        isSystem: true,
        id: 'system-role-id',
        name: 'system-admin',
        permissions: [{ permission: { action: '*', resource: '*' } }],
      },
    ]);
    prisma.userRole.findMany.mockResolvedValue([]);

    await expect(
      rbacService.assignUserRoles('limited-admin-id', 'target-user', {
        roleIds: ['system-role-id'],
      }),
    ).rejects.toThrow('Cannot grant permission */*');
    expect(prisma.userRole.deleteMany).not.toHaveBeenCalled();
  });

  it('does not assign a wildcard permission through a custom role, even for a system admin', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce({
        roles: [
          {
            role: {
              permissions: [{ permission: { action: '*', resource: '*' } }],
            },
          },
        ],
      })
      .mockResolvedValueOnce({ id: 'target-user' });
    prisma.role.findMany.mockResolvedValue([
      {
        isSystem: false,
        id: 'custom-role-id',
        name: 'custom-superuser',
        permissions: [{ permission: { action: '*', resource: '*' } }],
      },
    ]);

    await expect(
      rbacService.assignUserRoles('system-admin-id', 'target-user', {
        roleIds: ['custom-role-id'],
      }),
    ).rejects.toThrow('Full system access is reserved for the system-admin role');
    expect(prisma.userRole.deleteMany).not.toHaveBeenCalled();
  });

  it('rechecks the endpoint permission inside the write transaction', async () => {
    prisma.user.findUnique.mockResolvedValue({
      roles: [{ role: { permissions: [] } }],
    });

    await expect(
      rbacService.createRole('revoked-admin-id', {
        permissionIds: [],
        name: 'role-manager',
      }),
    ).rejects.toThrow('Insufficient permissions');
    expect(prisma.role.create).not.toHaveBeenCalled();
  });

  it('does not allow a system role to be edited by a regular admin', async () => {
    prisma.user.findUnique.mockResolvedValue({
      roles: [
        {
          role: {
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
    prisma.user.findUnique.mockResolvedValue({
      id: 'admin-id',
      roles: [
        {
          role: {
            permissions: [{ permission: { action: '*', resource: '*' } }],
          },
        },
      ],
    });
    prisma.userRole.findMany.mockResolvedValue([
      {
        role: {
          permissions: [{ permission: { action: '*', resource: '*' } }],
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
