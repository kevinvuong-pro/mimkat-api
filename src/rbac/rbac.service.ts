import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';

import { Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { CreateRoleDto } from '@/rbac/dto/create-role.dto';
import { UpdateRoleDto } from '@/rbac/dto/update-role.dto';
import { AssignUserRolesDto } from '@/rbac/dto/assign-user-roles.dto';
import { CreatePermissionDto } from '@/rbac/dto/create-permission.dto';
import { UpdatePermissionDto } from '@/rbac/dto/update-permission.dto';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

type PermissionCode = `${string}/${string}`;
type RbacDatabase = Prisma.TransactionClient | PrismaService;

const SYSTEM_ADMIN_ROLE_NAME = 'system-admin';

const permissionCode = (resource: string, action: string): PermissionCode =>
  `${resource}/${action}`;

const matchesPermission = (grants: Set<string>, resource: string, action: string) =>
  grants.has('*/*') ||
  grants.has(`${resource}/*`) ||
  grants.has(`*/${action}`) ||
  grants.has(permissionCode(resource, action));

@Injectable()
export class RbacService {
  constructor(private readonly prisma: PrismaService) {}

  async getPermissions(userId: string, database: RbacDatabase = this.prisma): Promise<string[]> {
    const user = await database.user.findUnique({
      where: { id: userId },
      select: {
        isActive: true,
        roles: {
          select: {
            role: {
              select: {
                permissions: {
                  select: { permission: { select: { resource: true, action: true } } },
                },
              },
            },
          },
        },
      },
    });
    if (!user || user.isActive === false) return [];

    return [
      ...new Set(
        user.roles.flatMap(({ role }) =>
          role.permissions.map(({ permission }) =>
            permissionCode(permission.resource, permission.action),
          ),
        ),
      ),
    ];
  }

  async hasPermission(userId: string, resource: string, action: string): Promise<boolean> {
    return matchesPermission(new Set(await this.getPermissions(userId)), resource, action);
  }

  async hasAnyPermission(
    userId: string,
    permissions: { resource: string; action: string }[],
  ): Promise<boolean> {
    const grants = new Set(await this.getPermissions(userId));
    return permissions.some(({ resource, action }) => matchesPermission(grants, resource, action));
  }

  async filterUserIdsWithPermission(
    userIds: string[],
    resource: string,
    action: string,
  ): Promise<string[]> {
    const uniqueIds = [...new Set(userIds)];
    if (!uniqueIds.length) return [];

    const users = await this.prisma.user.findMany({
      where: {
        id: { in: uniqueIds },
        isActive: true,
        roles: {
          some: {
            role: {
              permissions: {
                some: {
                  permission: {
                    OR: [
                      { resource: '*', action: '*' },
                      { resource, action: '*' },
                      { resource: '*', action },
                      { resource, action },
                    ],
                  },
                },
              },
            },
          },
        },
      },
      select: { id: true },
    });

    return users.map(({ id }) => id);
  }

  async listRoles({ page, limit, skip }: PaginationParams) {
    const [roles, total] = await Promise.all([
      this.prisma.role.findMany({
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip,
        take: limit,
        include: {
          _count: { select: { users: true } },
          permissions: { include: { permission: true }, orderBy: { permissionId: 'asc' } },
        },
      }),
      this.prisma.role.count(),
    ]);

    return createPaginatedData(roles, total, page, limit);
  }

  async listPermissions({ page, limit, skip }: PaginationParams) {
    const [permissions, total] = await Promise.all([
      this.prisma.permission.findMany({
        orderBy: [{ resource: 'asc' }, { action: 'asc' }, { id: 'asc' }],
        skip,
        take: limit,
      }),
      this.prisma.permission.count(),
    ]);

    return createPaginatedData(permissions, total, page, limit);
  }

  async listUsers(
    search: string | undefined,
    { page, limit, skip }: PaginationParams,
    isActive?: boolean,
  ) {
    const query = search?.trim();
    const where = {
      ...(isActive !== undefined ? { isActive } : {}),
      ...(query
        ? {
            OR: [
              { email: { contains: query, mode: 'insensitive' as const } },
              { username: { contains: query, mode: 'insensitive' as const } },
              { fullName: { contains: query, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        skip,
        where,
        take: limit,
        orderBy: [{ email: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          email: true,
          fullName: true,
          username: true,
          roles: { select: { role: { select: { id: true, name: true, isSystem: true } } } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return createPaginatedData(users, total, page, limit);
  }

  async createRole(actorId: string, dto: CreateRoleDto) {
    return this.withSerializableTransaction(async (transaction) => {
      const actorGrants = await this.getActorGrants(actorId, transaction);
      this.assertGrantsHavePermission(actorGrants, 'roles', 'create');
      if (await transaction.role.findUnique({ where: { name: dto.name }, select: { id: true } })) {
        throw new ConflictException('Role name already exists');
      }

      await this.assertPermissionIdsCanBeGranted(actorGrants, dto.permissionIds, transaction);

      return transaction.role.create({
        data: {
          name: dto.name,
          description: dto.description,
          permissions: {
            create: dto.permissionIds.map((permissionId) => ({
              permission: { connect: { id: permissionId } },
            })),
          },
        },
        include: { permissions: { include: { permission: true } } },
      });
    });
  }

  async updateRole(actorId: string, roleId: string, dto: UpdateRoleDto) {
    return this.withSerializableTransaction(async (transaction) => {
      const actorGrants = await this.getActorGrants(actorId, transaction);
      this.assertGrantsHavePermission(actorGrants, 'roles', 'update');
      const role = await transaction.role.findUnique({
        where: { id: roleId },
        include: {
          permissions: { include: { permission: { select: { resource: true, action: true } } } },
        },
      });
      if (!role) throw new NotFoundException('Role not found');
      if (role.name === SYSTEM_ADMIN_ROLE_NAME) {
        throw new ConflictException('The system-admin role cannot be changed');
      }
      this.assertGrantsCanGrantCodes(
        actorGrants,
        role.permissions.map(({ permission }) =>
          permissionCode(permission.resource, permission.action),
        ),
      );
      if (role.isSystem && !matchesPermission(actorGrants, '*', '*')) {
        throw new ForbiddenException('System roles can only be changed by a system admin');
      }
      if (role.isSystem && dto.name && dto.name !== role.name) {
        throw new ConflictException('System role names cannot be changed');
      }
      if (dto.name && dto.name !== role.name) {
        const existing = await transaction.role.findUnique({
          where: { name: dto.name },
          select: { id: true },
        });
        if (existing) throw new ConflictException('Role name already exists');
      }
      if (dto.permissionIds) {
        await this.assertPermissionIdsCanBeGranted(actorGrants, dto.permissionIds, transaction);
      }

      if (dto.permissionIds) {
        await transaction.rolePermission.deleteMany({ where: { roleId } });
        if (dto.permissionIds.length) {
          await transaction.rolePermission.createMany({
            data: dto.permissionIds.map((permissionId) => ({ roleId, permissionId })),
          });
        }
      }

      return transaction.role.update({
        where: { id: roleId },
        data: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.description !== undefined && { description: dto.description }),
        },
        include: { permissions: { include: { permission: true } } },
      });
    });
  }

  async deleteRole(actorId: string, roleId: string) {
    await this.withSerializableTransaction(async (transaction) => {
      const actorGrants = await this.getActorGrants(actorId, transaction);
      this.assertGrantsHavePermission(actorGrants, 'roles', 'delete');
      const role = await transaction.role.findUnique({
        where: { id: roleId },
        include: {
          permissions: { include: { permission: { select: { resource: true, action: true } } } },
        },
      });
      if (!role) throw new NotFoundException('Role not found');
      this.assertGrantsCanGrantCodes(
        actorGrants,
        role.permissions.map(({ permission }) =>
          permissionCode(permission.resource, permission.action),
        ),
      );
      if (role.isSystem) throw new ConflictException('System roles cannot be deleted');

      await transaction.role.delete({ where: { id: roleId } });
    });
  }

  async createPermission(actorId: string, dto: CreatePermissionDto) {
    return this.withSerializableTransaction(async (transaction) => {
      const actorGrants = await this.getActorGrants(actorId, transaction);
      this.assertGrantsHavePermission(actorGrants, 'permissions', 'manage');
      const existing = await transaction.permission.findUnique({
        where: { resource_action: { resource: dto.resource, action: dto.action } },
        select: { id: true },
      });
      if (existing) throw new ConflictException('Permission already exists');

      return transaction.permission.create({ data: dto });
    });
  }

  async updatePermission(actorId: string, permissionId: string, dto: UpdatePermissionDto) {
    return this.withSerializableTransaction(async (transaction) => {
      const actorGrants = await this.getActorGrants(actorId, transaction);
      this.assertGrantsHavePermission(actorGrants, 'permissions', 'manage');
      const permission = await transaction.permission.findUnique({ where: { id: permissionId } });
      if (!permission) throw new NotFoundException('Permission not found');

      const usedBySystemRole = await transaction.rolePermission.findFirst({
        where: { permissionId, role: { isSystem: true } },
        select: { permissionId: true },
      });
      if (usedBySystemRole) {
        throw new ConflictException('Permissions assigned to system roles cannot be changed');
      }

      await this.assertPermissionUsageCanBeManaged(actorGrants, permissionId, transaction);
      const resource = dto.resource ?? permission.resource;
      const action = dto.action ?? permission.action;
      if (resource !== permission.resource || action !== permission.action) {
        this.assertGrantsCanGrantCodes(actorGrants, [permissionCode(resource, action)]);
      }
      const duplicate = await transaction.permission.findUnique({
        where: { resource_action: { resource, action } },
        select: { id: true },
      });
      if (duplicate && duplicate.id !== permissionId) {
        throw new ConflictException('Permission already exists');
      }

      return transaction.permission.update({
        where: { id: permissionId },
        data: {
          ...(dto.resource !== undefined && { resource: dto.resource }),
          ...(dto.action !== undefined && { action: dto.action }),
          ...(dto.description !== undefined && { description: dto.description }),
        },
      });
    });
  }

  async deletePermission(actorId: string, permissionId: string) {
    await this.withSerializableTransaction(async (transaction) => {
      const actorGrants = await this.getActorGrants(actorId, transaction);
      this.assertGrantsHavePermission(actorGrants, 'permissions', 'manage');
      const permission = await transaction.permission.findUnique({
        where: { id: permissionId },
        select: { id: true },
      });
      if (!permission) throw new NotFoundException('Permission not found');

      const usedBySystemRole = await transaction.rolePermission.findFirst({
        where: { permissionId, role: { isSystem: true } },
        select: { permissionId: true },
      });
      if (usedBySystemRole) {
        throw new ConflictException('Permissions assigned to system roles cannot be deleted');
      }

      await this.assertPermissionUsageCanBeManaged(actorGrants, permissionId, transaction);
      await transaction.permission.delete({ where: { id: permissionId } });
    });
  }

  async assignUserRoles(actorId: string, userId: string, dto: AssignUserRolesDto) {
    return this.withSerializableTransaction(async (transaction) => {
      const actorGrants = await this.getActorGrants(actorId, transaction);
      this.assertGrantsHavePermission(actorGrants, 'users', 'assign_roles');
      const userExists = await transaction.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });
      if (!userExists) throw new NotFoundException('User not found');

      const roles = await transaction.role.findMany({
        where: { id: { in: dto.roleIds } },
        include: {
          permissions: { include: { permission: { select: { resource: true, action: true } } } },
        },
      });
      if (roles.length !== dto.roleIds.length) {
        throw new NotFoundException('One or more roles not found');
      }
      if (
        roles.some(
          (role) =>
            role.permissions.some(
              ({ permission }) => permission.resource === '*' && permission.action === '*',
            ) &&
            (!role.isSystem || role.name !== SYSTEM_ADMIN_ROLE_NAME),
        )
      ) {
        throw new ConflictException('Full system access is reserved for the system-admin role');
      }

      const currentRoles = await transaction.userRole.findMany({
        where: { userId },
        include: {
          role: {
            include: {
              permissions: {
                include: { permission: { select: { resource: true, action: true } } },
              },
            },
          },
        },
      });
      const currentPermissionCodes = currentRoles.flatMap(({ role }) =>
        role.permissions.map(({ permission }) =>
          permissionCode(permission.resource, permission.action),
        ),
      );
      this.assertGrantsCanGrantCodes(actorGrants, currentPermissionCodes);

      const assignedPermissions = roles.flatMap((role) =>
        role.permissions.map(({ permission }) =>
          permissionCode(permission.resource, permission.action),
        ),
      );
      this.assertGrantsCanGrantCodes(actorGrants, assignedPermissions);

      const systemAdminRole = await transaction.role.findUnique({
        select: { id: true },
        where: { name: SYSTEM_ADMIN_ROLE_NAME },
      });
      if (systemAdminRole && !dto.roleIds.includes(systemAdminRole.id)) {
        const currentlySystemAdmin = await transaction.userRole.findUnique({
          select: { userId: true },
          where: { userId_roleId: { userId, roleId: systemAdminRole.id } },
        });
        if (currentlySystemAdmin) {
          const remainingAdmins = await transaction.userRole.count({
            where: { roleId: systemAdminRole.id, user: { isActive: true } },
          });
          if (remainingAdmins <= 1) {
            throw new ConflictException('At least one system admin must remain assigned');
          }
        }
      }

      await transaction.userRole.deleteMany({ where: { userId } });
      if (dto.roleIds.length) {
        await transaction.userRole.createMany({
          data: dto.roleIds.map((roleId) => ({ userId, roleId, assignedBy: actorId })),
        });
      }
      return transaction.userRole.findMany({
        where: { userId },
        include: { role: { select: { id: true, name: true, isSystem: true } } },
      });
    });
  }

  private async getActorGrants(
    actorId: string,
    database: RbacDatabase = this.prisma,
  ): Promise<Set<string>> {
    return new Set(await this.getPermissions(actorId, database));
  }

  private async assertPermissionIdsCanBeGranted(
    actorGrants: Set<string>,
    permissionIds: string[],
    database: RbacDatabase = this.prisma,
  ) {
    const permissions = await database.permission.findMany({
      where: { id: { in: permissionIds } },
      select: { id: true, resource: true, action: true },
    });
    if (permissions.length !== permissionIds.length) {
      throw new NotFoundException('One or more permissions not found');
    }
    if (permissions.some(({ resource, action }) => resource === '*' && action === '*')) {
      throw new ConflictException('Full system access is reserved for the system-admin role');
    }
    this.assertGrantsCanGrantCodes(
      actorGrants,
      permissions.map(({ resource, action }) => permissionCode(resource, action)),
    );
  }

  private async assertPermissionUsageCanBeManaged(
    actorGrants: Set<string>,
    permissionId: string,
    database: RbacDatabase = this.prisma,
  ) {
    const assignments = await database.rolePermission.findMany({
      where: { permissionId },
      include: {
        role: {
          include: {
            permissions: {
              include: { permission: { select: { resource: true, action: true } } },
            },
          },
        },
      },
    });
    const assignedCodes = assignments.flatMap(({ role }) =>
      role.permissions.map(({ permission }) =>
        permissionCode(permission.resource, permission.action),
      ),
    );
    this.assertGrantsCanGrantCodes(actorGrants, assignedCodes);
  }

  private assertGrantsCanGrantCodes(grants: Set<string>, codes: string[]) {
    const unauthorized = codes.find((code) => {
      const [resource, action] = code.split('/');
      return !matchesPermission(grants, resource, action);
    });
    if (unauthorized) {
      throw new ForbiddenException(`Cannot grant permission ${unauthorized}`);
    }
  }

  private assertGrantsHavePermission(grants: Set<string>, resource: string, action: string) {
    if (!matchesPermission(grants, resource, action)) {
      throw new ForbiddenException('Insufficient permissions');
    }
  }

  private async withSerializableTransaction<T>(
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2034') {
          throw new ConflictException('Concurrent RBAC change detected; retry the request');
        }
        if (error.code === 'P2002') {
          throw new ConflictException(
            'A role or permission with the same identifier already exists',
          );
        }
      }

      throw error;
    }
  }
}
