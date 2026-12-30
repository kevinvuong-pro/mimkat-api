import {
  Optional,
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { CreateRoleDto } from '@/rbac/dto/create-role.dto';
import { UpdateRoleDto } from '@/rbac/dto/update-role.dto';
import { resolveUserAvatar } from '@/common/utils/avatar.util';
import { Prisma, AuditScope } from '@/generated/prisma/client';
import { AssignUserRolesDto } from '@/rbac/dto/assign-user-roles.dto';
import { CreatePermissionDto } from '@/rbac/dto/create-permission.dto';
import { UpdatePermissionDto } from '@/rbac/dto/update-permission.dto';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

type PermissionCode = `${string}/${string}`;
type RbacDatabase = PrismaService | Prisma.TransactionClient;

const SYSTEM_ADMIN_ROLE_NAME = 'system-admin';
const ROLE_PERMISSIONS_INCLUDE = {
  permissions: { include: { permission: { select: { action: true, resource: true } } } },
} as const;

const permissionCode = (resource: string, action: string): PermissionCode =>
  `${resource}/${action}`;

const extractRolePermissionCodes = (role: {
  permissions: { permission: { action: string; resource: string } }[];
}): PermissionCode[] =>
  role.permissions.map(({ permission }) => permissionCode(permission.resource, permission.action));

const matchesPermission = (grants: Set<string>, resource: string, action: string) =>
  grants.has('*/*') ||
  grants.has(`${resource}/*`) ||
  grants.has(`*/${action}`) ||
  grants.has(permissionCode(resource, action));

@Injectable()
export class RbacService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly auditService?: AuditService,
  ) {}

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
                  select: { permission: { select: { action: true, resource: true } } },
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
    permissions: { action: string; resource: string }[],
  ): Promise<boolean> {
    const grants = new Set(await this.getPermissions(userId));
    return permissions.some(({ action, resource }) => matchesPermission(grants, resource, action));
  }

  async filterUserIdsWithPermission(
    userIds: string[],
    resource: string,
    action: string,
  ): Promise<string[]> {
    const uniqueIds = [...new Set(userIds)];
    if (!uniqueIds.length) return [];

    const users = await this.prisma.user.findMany({
      select: { id: true },
      where: {
        isActive: true,
        id: { in: uniqueIds },
        roles: {
          some: {
            role: {
              permissions: {
                some: {
                  permission: {
                    OR: [
                      { action: '*', resource: '*' },
                      { resource, action: '*' },
                      { action, resource: '*' },
                      { action, resource },
                    ],
                  },
                },
              },
            },
          },
        },
      },
    });

    return users.map(({ id }) => id);
  }

  async listRoles({ page, skip, limit }: PaginationParams, search?: string) {
    const query = search?.trim();
    const where: Prisma.RoleWhereInput = query
      ? {
          OR: [
            { name: { contains: query, mode: 'insensitive' } },
            { description: { contains: query, mode: 'insensitive' } },
          ],
        }
      : {};

    const [roles, total] = await Promise.all([
      this.prisma.role.findMany({
        skip,
        where,
        take: limit,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        include: {
          _count: { select: { users: true } },
          permissions: { include: { permission: true }, orderBy: { permissionId: 'asc' } },
        },
      }),
      this.prisma.role.count({ where }),
    ]);

    return createPaginatedData(roles, total, page, limit);
  }

  async listPermissions(
    { page, skip, limit }: PaginationParams,
    filters?: { search?: string; resource?: string },
  ) {
    const resource = filters?.resource?.trim();
    const query = filters?.search?.trim();
    const where: Prisma.PermissionWhereInput = {
      ...(resource ? { resource } : {}),
      ...(query
        ? {
            OR: [
              { resource: { contains: query, mode: 'insensitive' } },
              { action: { contains: query, mode: 'insensitive' } },
              { description: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [permissions, total] = await Promise.all([
      this.prisma.permission.findMany({
        skip,
        where,
        take: limit,
        orderBy: [{ resource: 'asc' }, { action: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.permission.count({ where }),
    ]);

    return createPaginatedData(permissions, total, page, limit);
  }

  async listPermissionResources() {
    const groups = await this.prisma.permission.groupBy({
      by: ['resource'],
      _count: { _all: true },
      orderBy: { resource: 'asc' },
    });

    return groups.map((group) => ({
      count: group._count._all,
      resource: group.resource,
    }));
  }

  async listUsers(
    search: string | undefined,
    { page, skip, limit }: PaginationParams,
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
          avatar: true,
          fullName: true,
          isActive: true,
          username: true,
          roles: { select: { role: { select: { id: true, name: true, isSystem: true } } } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    const resolvedUsers = users.map((user) => resolveUserAvatar(user, this.config));

    return createPaginatedData(resolvedUsers, total, page, limit);
  }

  async createRole(actorId: string, dto: CreateRoleDto) {
    return this.withAuthorizedTransaction(
      actorId,
      'roles',
      'create',
      async (transaction, actorGrants) => {
        if (
          await transaction.role.findUnique({ select: { id: true }, where: { name: dto.name } })
        ) {
          throw new ConflictException('Role name already exists');
        }

        await this.assertPermissionIdsCanBeGranted(actorGrants, dto.permissionIds, transaction);

        const created = await transaction.role.create({
          include: {
            _count: { select: { users: true } },
            permissions: { include: { permission: true } },
          },
          data: {
            name: dto.name,
            description: dto.description,
            permissions: {
              create: dto.permissionIds.map((permissionId) => ({
                permission: { connect: { id: permissionId } },
              })),
            },
          },
        });
        if (this.auditService) {
          await this.auditService.log(
            {
              actorId,
              entityType: 'ROLE',
              entityId: created.id,
              action: 'ROLE_CREATED',
              scope: AuditScope.SYSTEM,
              metadata: { name: created.name, permissionCount: dto.permissionIds.length },
            },
            transaction,
          );
        }
        return created;
      },
    );
  }

  async updateRole(actorId: string, roleId: string, dto: UpdateRoleDto) {
    return this.withAuthorizedTransaction(
      actorId,
      'roles',
      'update',
      async (transaction, actorGrants) => {
        const role = await transaction.role.findUnique({
          where: { id: roleId },
          include: ROLE_PERMISSIONS_INCLUDE,
        });
        if (!role) throw new NotFoundException('Role not found');
        if (role.name === SYSTEM_ADMIN_ROLE_NAME) {
          throw new ConflictException('The system-admin role cannot be changed');
        }
        this.assertGrantsCanGrantCodes(actorGrants, extractRolePermissionCodes(role));
        if (role.isSystem && !matchesPermission(actorGrants, '*', '*')) {
          throw new ForbiddenException('System roles can only be changed by a system admin');
        }
        if (role.isSystem && dto.name && dto.name !== role.name) {
          throw new ConflictException('System role names cannot be changed');
        }
        if (dto.name && dto.name !== role.name) {
          const existing = await transaction.role.findUnique({
            select: { id: true },
            where: { name: dto.name },
          });
          if (existing) throw new ConflictException('Role name already exists');
        }
        if (dto.permissionIds) {
          await this.assertPermissionIdsCanBeGranted(actorGrants, dto.permissionIds, transaction);
          await transaction.rolePermission.deleteMany({ where: { roleId } });
          if (dto.permissionIds.length) {
            await transaction.rolePermission.createMany({
              data: dto.permissionIds.map((permissionId) => ({ roleId, permissionId })),
            });
          }
        }

        const updated = await transaction.role.update({
          where: { id: roleId },
          include: {
            _count: { select: { users: true } },
            permissions: { include: { permission: true } },
          },
          data: {
            ...(dto.name !== undefined && { name: dto.name }),
            ...(dto.description !== undefined && { description: dto.description }),
          },
        });
        if (this.auditService) {
          await this.auditService.log(
            {
              actorId,
              entityId: roleId,
              entityType: 'ROLE',
              action: 'ROLE_UPDATED',
              scope: AuditScope.SYSTEM,
              metadata: {
                name: updated.name,
                previousName: role.name,
                permissionsUpdated: Boolean(dto.permissionIds),
              },
            },
            transaction,
          );
        }
        return updated;
      },
    );
  }

  async deleteRole(actorId: string, roleId: string) {
    await this.withAuthorizedTransaction(
      actorId,
      'roles',
      'delete',
      async (transaction, actorGrants) => {
        const role = await transaction.role.findUnique({
          where: { id: roleId },
          include: ROLE_PERMISSIONS_INCLUDE,
        });
        if (!role) throw new NotFoundException('Role not found');
        this.assertGrantsCanGrantCodes(actorGrants, extractRolePermissionCodes(role));
        if (role.isSystem) throw new ConflictException('System roles cannot be deleted');

        await transaction.role.delete({ where: { id: roleId } });
        if (this.auditService) {
          await this.auditService.log(
            {
              actorId,
              entityId: roleId,
              entityType: 'ROLE',
              action: 'ROLE_DELETED',
              scope: AuditScope.SYSTEM,
              metadata: { name: role.name },
            },
            transaction,
          );
        }
      },
    );
  }

  async createPermission(actorId: string, dto: CreatePermissionDto) {
    return this.withAuthorizedTransaction(actorId, 'permissions', 'manage', async (transaction) => {
      const existing = await transaction.permission.findUnique({
        select: { id: true },
        where: { resource_action: { action: dto.action, resource: dto.resource } },
      });
      if (existing) throw new ConflictException('Permission already exists');

      const created = await transaction.permission.create({ data: dto });
      if (this.auditService) {
        await this.auditService.log(
          {
            actorId,
            entityId: created.id,
            entityType: 'PERMISSION',
            scope: AuditScope.SYSTEM,
            action: 'PERMISSION_CREATED',
            metadata: { action: created.action, resource: created.resource },
          },
          transaction,
        );
      }
      return created;
    });
  }

  async updatePermission(actorId: string, permissionId: string, dto: UpdatePermissionDto) {
    return this.withAuthorizedTransaction(
      actorId,
      'permissions',
      'manage',
      async (transaction, actorGrants) => {
        const permission = await transaction.permission.findUnique({ where: { id: permissionId } });
        if (!permission) throw new NotFoundException('Permission not found');

        await this.assertPermissionNotUsedBySystemRole(
          permissionId,
          'Permissions assigned to system roles cannot be changed',
          transaction,
        );

        await this.assertPermissionUsageCanBeManaged(actorGrants, permissionId, transaction);
        const resource = dto.resource ?? permission.resource;
        const action = dto.action ?? permission.action;
        if (resource !== permission.resource || action !== permission.action) {
          this.assertGrantsCanGrantCodes(actorGrants, [permissionCode(resource, action)]);
        }
        const duplicate = await transaction.permission.findUnique({
          select: { id: true },
          where: { resource_action: { action, resource } },
        });
        if (duplicate && duplicate.id !== permissionId) {
          throw new ConflictException('Permission already exists');
        }

        const updated = await transaction.permission.update({
          where: { id: permissionId },
          data: {
            ...(dto.resource !== undefined && { resource: dto.resource }),
            ...(dto.action !== undefined && { action: dto.action }),
            ...(dto.description !== undefined && { description: dto.description }),
          },
        });
        if (this.auditService) {
          await this.auditService.log(
            {
              actorId,
              entityId: permissionId,
              entityType: 'PERMISSION',
              scope: AuditScope.SYSTEM,
              action: 'PERMISSION_UPDATED',
              metadata: { action: updated.action, resource: updated.resource },
            },
            transaction,
          );
        }
        return updated;
      },
    );
  }

  async deletePermission(actorId: string, permissionId: string) {
    await this.withAuthorizedTransaction(
      actorId,
      'permissions',
      'manage',
      async (transaction, actorGrants) => {
        const permission = await transaction.permission.findUnique({
          select: { id: true },
          where: { id: permissionId },
        });
        if (!permission) throw new NotFoundException('Permission not found');

        await this.assertPermissionNotUsedBySystemRole(
          permissionId,
          'Permissions assigned to system roles cannot be deleted',
          transaction,
        );

        await this.assertPermissionUsageCanBeManaged(actorGrants, permissionId, transaction);
        await transaction.permission.delete({ where: { id: permissionId } });
        if (this.auditService) {
          await this.auditService.log(
            {
              actorId,
              entityId: permissionId,
              entityType: 'PERMISSION',
              scope: AuditScope.SYSTEM,
              action: 'PERMISSION_DELETED',
            },
            transaction,
          );
        }
      },
    );
  }

  async assignUserRoles(actorId: string, userId: string, dto: AssignUserRolesDto) {
    return this.withAuthorizedTransaction(
      actorId,
      'users',
      'assign_roles',
      async (transaction, actorGrants) => {
        const userExists = await transaction.user.findUnique({
          where: { id: userId },
          select: { id: true, isActive: true },
        });
        if (!userExists) throw new NotFoundException('User not found');

        const roles = await transaction.role.findMany({
          include: ROLE_PERMISSIONS_INCLUDE,
          where: { id: { in: dto.roleIds } },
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
          include: { role: { include: ROLE_PERMISSIONS_INCLUDE } },
        });
        const currentPermissionCodes = currentRoles.flatMap(({ role }) =>
          extractRolePermissionCodes(role),
        );
        this.assertGrantsCanGrantCodes(actorGrants, currentPermissionCodes);

        const assignedPermissions = roles.flatMap((role) => extractRolePermissionCodes(role));
        this.assertGrantsCanGrantCodes(actorGrants, assignedPermissions);

        const systemAdminRole = await transaction.role.findUnique({
          select: { id: true },
          where: { name: SYSTEM_ADMIN_ROLE_NAME },
        });
        if (
          systemAdminRole &&
          userExists.isActive !== false &&
          !dto.roleIds.includes(systemAdminRole.id)
        ) {
          const currentlySystemAdmin = await transaction.userRole.findUnique({
            select: { userId: true },
            where: { userId_roleId: { userId, roleId: systemAdminRole.id } },
          });
          if (currentlySystemAdmin) {
            const remainingAdmins = await transaction.userRole.count({
              where: { user: { isActive: true }, roleId: systemAdminRole.id },
            });
            if (remainingAdmins <= 1) {
              throw new ConflictException('At least one system admin must remain assigned');
            }
          }
        }

        await transaction.userRole.deleteMany({ where: { userId } });
        if (dto.roleIds.length) {
          await transaction.userRole.createMany({
            data: dto.roleIds.map((roleId) => ({ roleId, userId, assignedBy: actorId })),
          });
        }
        if (this.auditService) {
          await this.auditService.log(
            {
              actorId,
              entityId: userId,
              entityType: 'USER',
              scope: AuditScope.SYSTEM,
              action: 'USER_ROLES_UPDATED',
              metadata: {
                newRoles: roles.map((role) => role.name),
                previousRoles: currentRoles.map(({ role }) => role.name),
              },
            },
            transaction,
          );
        }
        return transaction.userRole.findMany({
          where: { userId },
          include: { role: { select: { id: true, name: true, isSystem: true } } },
        });
      },
    );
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
      select: { id: true, action: true, resource: true },
    });
    if (permissions.length !== permissionIds.length) {
      throw new NotFoundException('One or more permissions not found');
    }
    if (permissions.some(({ action, resource }) => resource === '*' && action === '*')) {
      throw new ConflictException('Full system access is reserved for the system-admin role');
    }
    this.assertGrantsCanGrantCodes(
      actorGrants,
      permissions.map(({ action, resource }) => permissionCode(resource, action)),
    );
  }

  private async assertPermissionNotUsedBySystemRole(
    permissionId: string,
    message: string,
    database: RbacDatabase = this.prisma,
  ) {
    const usedBySystemRole = await database.rolePermission.findFirst({
      select: { permissionId: true },
      where: { permissionId, role: { isSystem: true } },
    });
    if (usedBySystemRole) {
      throw new ConflictException(message);
    }
  }

  private async assertPermissionUsageCanBeManaged(
    actorGrants: Set<string>,
    permissionId: string,
    database: RbacDatabase = this.prisma,
  ) {
    const assignments = await database.rolePermission.findMany({
      where: { permissionId },
      include: { role: { include: ROLE_PERMISSIONS_INCLUDE } },
    });
    const assignedCodes = assignments.flatMap(({ role }) => extractRolePermissionCodes(role));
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

  private withAuthorizedTransaction<T>(
    actorId: string,
    resource: string,
    action: string,
    operation: (transaction: Prisma.TransactionClient, actorGrants: Set<string>) => Promise<T>,
  ): Promise<T> {
    return this.withSerializableTransaction(async (transaction) => {
      const actorGrants = await this.getActorGrants(actorId, transaction);
      this.assertGrantsHavePermission(actorGrants, resource, action);
      return operation(transaction, actorGrants);
    });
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
