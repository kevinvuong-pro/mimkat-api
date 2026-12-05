import { Test, TestingModule } from '@nestjs/testing';

import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';

describe('RbacService', () => {
  let rbacService: RbacService;
  const prisma = {
    user: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    userRole: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    role: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    permission: { findMany: jest.fn(), findUnique: jest.fn(), count: jest.fn(), create: jest.fn() },
    rolePermission: { findMany: jest.fn(), findFirst: jest.fn(), deleteMany: jest.fn() },
    $transaction: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation((operation) => operation(prisma));
    const module: TestingModule = await Test.createTestingModule({
      providers: [RbacService, { provide: PrismaService, useValue: prisma }],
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

    const pagination = { page: 2, limit: 25, skip: 25 };

    await expect(rbacService.listRoles(pagination)).resolves.toEqual({
      items: [{ id: 'role-id' }],
      meta: {
        page: 2,
        total: 26,
        perPage: 25,
        totalPages: 2,
        hasPreviousPage: true,
        hasNextPage: false,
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
            permissions: [{ permission: { resource: 'roles', action: 'read' } }],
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
      roles: [{ role: { permissions: [{ permission: { resource: '*', action: '*' } }] } }],
    });

    await expect(
      rbacService.hasPermission('system-admin-id', 'users', 'assign_roles'),
    ).resolves.toBe(true);
  });

  it('checks whether a user has any matching permission and filters authorized user IDs', async () => {
    prisma.user.findUnique.mockResolvedValue({
      roles: [{ role: { permissions: [{ permission: { resource: 'chat', action: 'read' } }] } }],
    });
    prisma.user.findMany.mockResolvedValue([{ id: 'user-a' }]);

    await expect(
      rbacService.hasAnyPermission('user-a', [
        { resource: 'chat', action: 'send' },
        { resource: 'chat', action: 'read' },
      ]),
    ).resolves.toBe(true);
    await expect(
      rbacService.hasAnyPermission('user-a', [{ resource: 'chat', action: 'send' }]),
    ).resolves.toBe(false);

    await expect(
      rbacService.filterUserIdsWithPermission(['user-a', 'user-b', 'user-a'], 'chat', 'read'),
    ).resolves.toEqual(['user-a']);
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ['user-a', 'user-b'] },
          isActive: true,
        }),
        select: { id: true },
      }),
    );
  });

  it('prevents a caller from granting permissions they do not have', async () => {
    prisma.permission.findMany.mockResolvedValue([
      { id: 'permission-id', resource: 'roles', action: 'delete' },
    ]);
    prisma.user.findUnique
      .mockResolvedValueOnce({
        roles: [
          {
            role: {
              permissions: [{ permission: { resource: 'roles', action: 'create' } }],
            },
          },
        ],
      })
      .mockResolvedValue({
        roles: [
          {
            role: {
              permissions: [{ permission: { resource: 'roles', action: 'read' } }],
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
            permissions: [{ permission: { resource: '*', action: '*' } }],
          },
        },
      ],
    });
    prisma.permission.findMany.mockResolvedValue([
      { id: 'full-access-id', resource: '*', action: '*' },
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
                { permission: { resource: 'roles', action: 'read' } },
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
              permissions: [{ permission: { resource: 'roles', action: 'read' } }],
            },
          },
        ],
      });
    prisma.role.findMany.mockResolvedValue([
      {
        id: 'system-role-id',
        name: 'system-admin',
        isSystem: true,
        permissions: [{ permission: { resource: '*', action: '*' } }],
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
              permissions: [{ permission: { resource: '*', action: '*' } }],
            },
          },
        ],
      })
      .mockResolvedValueOnce({ id: 'target-user' });
    prisma.role.findMany.mockResolvedValue([
      {
        id: 'custom-role-id',
        name: 'custom-superuser',
        isSystem: false,
        permissions: [{ permission: { resource: '*', action: '*' } }],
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
        name: 'role-manager',
        permissionIds: [],
      }),
    ).rejects.toThrow('Insufficient permissions');
    expect(prisma.role.create).not.toHaveBeenCalled();
  });

  it('does not allow a system role to be edited by a regular admin', async () => {
    prisma.user.findUnique.mockResolvedValue({
      roles: [
        {
          role: {
            permissions: [{ permission: { resource: 'roles', action: 'update' } }],
          },
        },
      ],
    });
    prisma.role.findUnique.mockResolvedValue({
      id: 'admin-role-id',
      name: 'admin',
      isSystem: true,
      permissions: [],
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
            permissions: [{ permission: { resource: '*', action: '*' } }],
          },
        },
      ],
    });
    prisma.userRole.findMany.mockResolvedValue([
      {
        role: {
          permissions: [{ permission: { resource: '*', action: '*' } }],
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
