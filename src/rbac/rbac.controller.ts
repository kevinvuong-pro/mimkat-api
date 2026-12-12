import {
  Get,
  Put,
  Body,
  Post,
  Param,
  Patch,
  Query,
  Delete,
  UseGuards,
  Controller,
  ParseUUIDPipe,
} from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { RbacGuard } from '@/common/guards/rbac.guard';
import { CreateRoleDto } from '@/rbac/dto/create-role.dto';
import { UpdateRoleDto } from '@/rbac/dto/update-role.dto';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { AssignUserRolesDto } from '@/rbac/dto/assign-user-roles.dto';
import { CreatePermissionDto } from '@/rbac/dto/create-permission.dto';
import { UpdatePermissionDto } from '@/rbac/dto/update-permission.dto';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('admin/rbac')
@UseGuards(RbacGuard)
export class RbacController {
  constructor(private readonly rbacService: RbacService) {}

  @Get('roles')
  @RequirePermission('roles', 'read')
  listRoles(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    const pagination = getPaginationParams(page, limit);
    return this.rbacService.listRoles(pagination, search);
  }

  @Post('roles')
  @RequirePermission('roles', 'create')
  createRole(@CurrentUser() user: UserPayload, @Body() dto: CreateRoleDto) {
    return this.rbacService.createRole(user.id, dto);
  }

  @Patch('roles/:roleId')
  @RequirePermission('roles', 'update')
  updateRole(
    @CurrentUser() user: UserPayload,
    @Param('roleId', new ParseUUIDPipe({ version: '4' })) roleId: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.rbacService.updateRole(user.id, roleId, dto);
  }

  @Delete('roles/:roleId')
  @RequirePermission('roles', 'delete')
  deleteRole(
    @CurrentUser() user: UserPayload,
    @Param('roleId', new ParseUUIDPipe({ version: '4' })) roleId: string,
  ) {
    return this.rbacService.deleteRole(user.id, roleId);
  }

  @Get('permissions')
  @RequirePermission('permissions', 'read')
  listPermissions(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('resource') resource?: string,
    @Query('search') search?: string,
  ) {
    const pagination = getPaginationParams(page, limit);
    return this.rbacService.listPermissions(pagination, { search, resource });
  }

  @Get('permissions/resources')
  @RequirePermission('permissions', 'read')
  listPermissionResources() {
    return this.rbacService.listPermissionResources();
  }

  @Post('permissions')
  @RequirePermission('permissions', 'manage')
  createPermission(@CurrentUser() user: UserPayload, @Body() dto: CreatePermissionDto) {
    return this.rbacService.createPermission(user.id, dto);
  }

  @Patch('permissions/:permissionId')
  @RequirePermission('permissions', 'manage')
  updatePermission(
    @CurrentUser() user: UserPayload,
    @Param('permissionId', new ParseUUIDPipe({ version: '4' })) permissionId: string,
    @Body() dto: UpdatePermissionDto,
  ) {
    return this.rbacService.updatePermission(user.id, permissionId, dto);
  }

  @Delete('permissions/:permissionId')
  @RequirePermission('permissions', 'manage')
  deletePermission(
    @CurrentUser() user: UserPayload,
    @Param('permissionId', new ParseUUIDPipe({ version: '4' })) permissionId: string,
  ) {
    return this.rbacService.deletePermission(user.id, permissionId);
  }

  @Get('users')
  @RequirePermission('users', 'read')
  listUsers(
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('isActive') isActive?: string,
  ) {
    const pagination = getPaginationParams(page, limit);
    const activeFilter = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    return this.rbacService.listUsers(search, pagination, activeFilter);
  }

  @Put('users/:userId/roles')
  @RequirePermission('users', 'assign_roles')
  assignUserRoles(
    @CurrentUser() user: UserPayload,
    @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string,
    @Body() dto: AssignUserRolesDto,
  ) {
    return this.rbacService.assignUserRoles(user.id, userId, dto);
  }
}
