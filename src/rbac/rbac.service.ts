import {
  Optional,
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { CreateRoleDto } from '@/rbac/dto/create-role.dto';
import { UpdateRoleDto } from '@/rbac/dto/update-role.dto';
import { buildAvatarUrl } from '@/common/utils/avatar.util';
import { AssignUserRolesDto } from '@/rbac/dto/assign-user-roles.dto';
import { CreatePermissionDto } from '@/rbac/dto/create-permission.dto';
import { UpdatePermissionDto } from '@/rbac/dto/update-permission.dto';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

type PermissionCode = `${string}/${string}`;
type RbacDatabase = PrismaService | Prisma.TransactionClient;

interface ActorAccessContext {
  grants: Set<string>;
  isSystemAdmin: boolean;
}

export const SYSTEM_ADMIN_ROLE_NAME = 'system-admin';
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
  grants.has(`${resource}/*`) ||
  grants.has(`*/${action}`) ||
  grants.has(permissionCode(resource, action));

@Injectable()
export class RbacService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private async getActorContext(
    userId: string,
    database: RbacDatabase = this.prisma,
  ): Promise<ActorAccessContext> {
    const user = await database.user.findUnique({
      where: { id: userId },
      select: {
        isActive: true,
        memberships: {
          select: { role: true },
          where: { status: 'APPROVED' },
        },
        roles: {
          select: {
            role: {
              select: {
                name: true,
                permissions: {
                  select: { permission: { select: { action: true, resource: true } } },
                },
              },
            },
          },
        },
      },
    });
    if (!user || user.isActive === false) {
      return { grants: new Set(), isSystemAdmin: false };
    }

    const isSystemAdmin = user.roles.some(({ role }) => role.name === SYSTEM_ADMIN_ROLE_NAME);
    const grants = new Set(
      user.roles.flatMap(({ role }) =>
        role.permissions.map(({ permission }) =>
          permissionCode(permission.resource, permission.action),
        ),
      ),
    );

    if (!isSystemAdmin) {
      const activeMemberships =
        (user as { memberships?: Array<{ role: string }> }).memberships ?? [];
      const derivedRoleNames = new Set<string>();
      const existingRoleNames = new Set(user.roles.map(({ role }) => role.name));
      for (const m of activeMemberships) {
        if (m.role === 'GENEALOGY_ADMIN' && !existingRoleNames.has('genealogy-admin')) {
          derivedRoleNames.add('genealogy-admin');
        } else if (m.role === 'BRANCH_ADMIN' && !existingRoleNames.has('branch-admin')) {
          derivedRoleNames.add('branch-admin');
        }
      }
      if (derivedRoleNames.size > 0 && typeof database.role?.findMany === 'function') {
        const derivedRoles = await database.role.findMany({
          where: { name: { in: [...derivedRoleNames] } },
          select: {
            permissions: {
              select: { permission: { select: { action: true, resource: true } } },
            },
          },
        });
        for (const r of derivedRoles ?? []) {
          for (const { permission } of r.permissions ?? []) {
            grants.add(permissionCode(permission.resource, permission.action));
          }
        }
      }
    }

    return { grants, isSystemAdmin };
  }

  async isSystemAdmin(userId: string, database: RbacDatabase = this.prisma): Promise<boolean> {
    const { isSystemAdmin } = await this.getActorContext(userId, database);
    return isSystemAdmin;
  }

  async getPermissions(userId: string, database: RbacDatabase = this.prisma): Promise<string[]> {
    const { grants } = await this.getActorContext(userId, database);
    return [...grants];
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
          _count: { select: { memberships: true } },
          roles: { select: { role: { select: { id: true, name: true, isSystem: true } } } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    const s3Endpoint = this.config?.get<string>('S3_ENDPOINT') ?? process.env.S3_ENDPOINT;
    const s3BucketName = this.config?.get<string>('S3_BUCKET_NAME') ?? process.env.S3_BUCKET_NAME;
    const storageProvider =
      this.config?.get<string>('STORAGE_PROVIDER') ?? process.env.STORAGE_PROVIDER;
    const cloudinaryCloudName =
      this.config?.get<string>('CLOUDINARY_CLOUD_NAME') ?? process.env.CLOUDINARY_CLOUD_NAME;
    const resolvedUsers = users.map(({ _count, ...user }) => ({
      ...user,
      hasGenealogyMembership: (_count?.memberships ?? 0) > 0,
      avatar: buildAvatarUrl(user.avatar, s3Endpoint, s3BucketName, {
        storageProvider,
        cloudinaryCloudName,
      }),
    }));

    return createPaginatedData(resolvedUsers, total, page, limit);
  }

  async createRole(actorId: string, dto: CreateRoleDto) {
    return this.withAuthorizedTransaction(
      actorId,
      'roles',
      'create',
      async (transaction, actor) => {
        if (
          await transaction.role.findUnique({ select: { id: true }, where: { name: dto.name } })
        ) {
          throw new ConflictException('Role name already exists');
        }

        await this.assertPermissionIdsCanBeGranted(actor, dto.permissionIds, transaction);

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

        await this.recordSystemAudit(transaction, {
          actorId,
          action: 'CREATE',
          entityType: 'Role',
          entityId: created.id,
          afterData: { name: created.name, description: created.description },
        });

        return created;
      },
    );
  }

  async updateRole(actorId: string, roleId: string, dto: UpdateRoleDto) {
    return this.withAuthorizedTransaction(
      actorId,
      'roles',
      'update',
      async (transaction, actor) => {
        const role = await transaction.role.findUnique({
          where: { id: roleId },
          include: ROLE_PERMISSIONS_INCLUDE,
        });
        if (!role) throw new NotFoundException('Role not found');
        if (role.name === SYSTEM_ADMIN_ROLE_NAME) {
          throw new ConflictException('The system-admin role cannot be changed');
        }
        if (role.isSystem && !actor.isSystemAdmin) {
          throw new ForbiddenException('System roles can only be changed by a system admin');
        }
        this.assertActorCanGrantCodes(actor, extractRolePermissionCodes(role));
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
          await this.assertPermissionIdsCanBeGranted(actor, dto.permissionIds, transaction);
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

        await this.recordSystemAudit(transaction, {
          actorId,
          action: 'UPDATE',
          entityId: roleId,
          entityType: 'Role',
          beforeData: { name: role.name, description: role.description },
          afterData: { name: updated.name, description: updated.description },
        });

        return updated;
      },
    );
  }

  async deleteRole(actorId: string, roleId: string) {
    await this.withAuthorizedTransaction(actorId, 'roles', 'delete', async (transaction, actor) => {
      const role = await transaction.role.findUnique({
        where: { id: roleId },
        include: ROLE_PERMISSIONS_INCLUDE,
      });
      if (!role) throw new NotFoundException('Role not found');
      if (role.isSystem) throw new ConflictException('System roles cannot be deleted');
      this.assertActorCanGrantCodes(actor, extractRolePermissionCodes(role));

      await transaction.role.delete({ where: { id: roleId } });

      await this.recordSystemAudit(transaction, {
        actorId,
        action: 'DELETE',
        entityId: roleId,
        entityType: 'Role',
        beforeData: { name: role.name, description: role.description },
      });
    });
  }

  async createPermission(actorId: string, dto: CreatePermissionDto) {
    return this.withAuthorizedTransaction(actorId, 'permissions', 'manage', async (transaction) => {
      if (dto.resource === '*' || dto.action === '*') {
        throw new BadRequestException('Wildcard permissions are not allowed');
      }
      const existing = await transaction.permission.findUnique({
        select: { id: true },
        where: { resource_action: { action: dto.action, resource: dto.resource } },
      });
      if (existing) throw new ConflictException('Permission already exists');

      const created = await transaction.permission.create({ data: dto });

      await this.recordSystemAudit(transaction, {
        actorId,
        action: 'CREATE',
        entityId: created.id,
        entityType: 'Permission',
        afterData: {
          action: created.action,
          resource: created.resource,
          description: created.description,
        },
      });

      return created;
    });
  }

  async updatePermission(actorId: string, permissionId: string, dto: UpdatePermissionDto) {
    return this.withAuthorizedTransaction(
      actorId,
      'permissions',
      'manage',
      async (transaction, actor) => {
        const permission = await transaction.permission.findUnique({ where: { id: permissionId } });
        if (!permission) throw new NotFoundException('Permission not found');

        await this.assertPermissionNotUsedBySystemRole(
          permissionId,
          'Permissions assigned to system roles cannot be changed',
          transaction,
        );

        await this.assertPermissionUsageCanBeManaged(actor, permissionId, transaction);
        const resource = dto.resource ?? permission.resource;
        const action = dto.action ?? permission.action;
        if (resource === '*' || action === '*') {
          throw new BadRequestException('Wildcard permissions are not allowed');
        }
        if (resource !== permission.resource || action !== permission.action) {
          this.assertActorCanGrantCodes(actor, [permissionCode(resource, action)]);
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

        await this.recordSystemAudit(transaction, {
          actorId,
          action: 'UPDATE',
          entityId: permissionId,
          entityType: 'Permission',
          afterData: {
            action: updated.action,
            resource: updated.resource,
            description: updated.description,
          },
          beforeData: {
            action: permission.action,
            resource: permission.resource,
            description: permission.description,
          },
        });

        return updated;
      },
    );
  }

  async deletePermission(actorId: string, permissionId: string) {
    await this.withAuthorizedTransaction(
      actorId,
      'permissions',
      'manage',
      async (transaction, actor) => {
        const permission = await transaction.permission.findUnique({
          where: { id: permissionId },
          select: { id: true, action: true, resource: true, description: true },
        });
        if (!permission) throw new NotFoundException('Permission not found');

        await this.assertPermissionNotUsedBySystemRole(
          permissionId,
          'Permissions assigned to system roles cannot be deleted',
          transaction,
        );

        await this.assertPermissionUsageCanBeManaged(actor, permissionId, transaction);
        await transaction.permission.delete({ where: { id: permissionId } });

        await this.recordSystemAudit(transaction, {
          actorId,
          action: 'DELETE',
          entityId: permissionId,
          entityType: 'Permission',
          beforeData: {
            action: permission.action,
            resource: permission.resource,
            description: permission.description,
          },
        });
      },
    );
  }

  async assignUserRoles(actorId: string, userId: string, dto: AssignUserRolesDto) {
    return this.withAuthorizedTransaction(
      actorId,
      'users',
      'assign_roles',
      async (transaction, actor) => {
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

        const currentRoles = await transaction.userRole.findMany({
          where: { userId },
          include: { role: { include: ROLE_PERMISSIONS_INCLUDE } },
        });

        const assigningSystemAdmin = roles.some((role) => role.name === SYSTEM_ADMIN_ROLE_NAME);
        const currentlyHasSystemAdmin = currentRoles.some(
          ({ role }) => role.name === SYSTEM_ADMIN_ROLE_NAME,
        );

        if ((assigningSystemAdmin || currentlyHasSystemAdmin) && !actor.isSystemAdmin) {
          throw new ForbiddenException(
            'Chỉ quản trị viên hệ thống mới được phép gán hoặc thu hồi vai trò system-admin',
          );
        }

        if (assigningSystemAdmin) {
          if (roles.length > 1) {
            throw new BadRequestException(
              'Tài khoản quản trị viên hệ thống chỉ được giữ duy nhất vai trò system-admin, không gộp chung với vai trò khác',
            );
          }

          const membershipCount =
            (await transaction.genealogyMembership?.count({ where: { userId } })) ?? 0;
          if (membershipCount > 0) {
            throw new ConflictException(
              'Không thể gán vai trò quản trị viên hệ thống cho tài khoản đang tham gia dòng họ',
            );
          }
        }

        const currentPermissionCodes = currentRoles.flatMap(({ role }) =>
          extractRolePermissionCodes(role),
        );
        this.assertActorCanGrantCodes(actor, currentPermissionCodes);

        const assignedPermissions = roles.flatMap((role) => extractRolePermissionCodes(role));
        this.assertActorCanGrantCodes(actor, assignedPermissions);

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

        await this.recordSystemAudit(transaction, {
          actorId,
          entityId: userId,
          action: 'ASSIGN_ROLES',
          entityType: 'UserRole',
          afterData: { roles: roles.map((r) => r.name) },
          beforeData: { roles: currentRoles.map(({ role }) => role.name) },
        });

        return transaction.userRole.findMany({
          where: { userId },
          include: { role: { select: { id: true, name: true, isSystem: true } } },
        });
      },
    );
  }

  private async recordSystemAudit(
    transaction: Prisma.TransactionClient,
    params: {
      action: string;
      actorId: string;
      entityId: string;
      entityType: string;
      afterData?: Prisma.InputJsonValue;
      beforeData?: Prisma.InputJsonValue;
    },
  ) {
    if (!transaction.auditLog?.create) return;
    await transaction.auditLog.create({
      data: {
        source: 'API',
        genealogyId: null,
        action: params.action,
        actorId: params.actorId,
        entityId: params.entityId,
        entityType: params.entityType,
        afterData: params.afterData ?? Prisma.JsonNull,
        beforeData: params.beforeData ?? Prisma.JsonNull,
      },
    });
  }

  private async assertPermissionIdsCanBeGranted(
    actor: ActorAccessContext,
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
    if (permissions.some(({ action, resource }) => resource === '*' || action === '*')) {
      throw new BadRequestException('Wildcard permissions are not allowed');
    }
    this.assertActorCanGrantCodes(
      actor,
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
    actor: ActorAccessContext,
    permissionId: string,
    database: RbacDatabase = this.prisma,
  ) {
    const assignments = await database.rolePermission.findMany({
      where: { permissionId },
      include: { role: { include: ROLE_PERMISSIONS_INCLUDE } },
    });
    const assignedCodes = assignments.flatMap(({ role }) => extractRolePermissionCodes(role));
    this.assertActorCanGrantCodes(actor, assignedCodes);
  }

  private assertActorCanGrantCodes(actor: ActorAccessContext, codes: string[]) {
    if (actor.isSystemAdmin) return;
    const unauthorized = codes.find((code) => {
      const [resource, action] = code.split('/');
      return !matchesPermission(actor.grants, resource, action);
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
    operation: (transaction: Prisma.TransactionClient, actor: ActorAccessContext) => Promise<T>,
  ): Promise<T> {
    return this.withSerializableTransaction(async (transaction) => {
      const actor = await this.getActorContext(actorId, transaction);
      this.assertGrantsHavePermission(actor.grants, resource, action);
      return operation(transaction, actor);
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
