import { Get, Body, Post, Param, Patch, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  CreateEmployeeDto,
  UpdateEmployeeDto,
  CreateDepartmentDto,
  UpdateDepartmentDto,
  CreateApprovalRuleDto,
  UpdateApprovalRuleDto,
} from '@/erp/org/dto/org.dto';
import { ErpOrgService } from '@/erp/org/org.service';
import { ApprovalModule } from '@/generated/prisma/client';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('erp/org')
export class ErpOrgController {
  constructor(private readonly orgService: ErpOrgService) {}

  @Get('departments')
  @RequirePermission('erp_org', 'read')
  listDepartments(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('isActive') isActive?: string,
  ) {
    const active = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    return this.orgService.listDepartments(getPaginationParams(page, limit), search, active);
  }

  @Post('departments')
  @RequirePermission('erp_org', 'manage')
  createDepartment(@CurrentUser() user: UserPayload, @Body() dto: CreateDepartmentDto) {
    return this.orgService.createDepartment(user.id, dto);
  }

  @Patch('departments/:id')
  @RequirePermission('erp_org', 'manage')
  updateDepartment(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateDepartmentDto,
  ) {
    return this.orgService.updateDepartment(user.id, id, dto);
  }

  @Get('employees')
  @RequirePermission('erp_org', 'read')
  listEmployees(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('departmentId') departmentId?: string,
    @Query('isActive') isActive?: string,
  ) {
    const active = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    return this.orgService.listEmployees(getPaginationParams(page, limit), {
      search,
      isActive: active,
      departmentId: departmentId || undefined,
    });
  }

  @Post('employees')
  @RequirePermission('erp_org', 'manage')
  createEmployee(@CurrentUser() user: UserPayload, @Body() dto: CreateEmployeeDto) {
    return this.orgService.createEmployee(user.id, dto);
  }

  @Patch('employees/:id')
  @RequirePermission('erp_org', 'manage')
  updateEmployee(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateEmployeeDto,
  ) {
    return this.orgService.updateEmployee(user.id, id, dto);
  }

  @Get('approval-rules')
  @RequirePermission('erp_org', 'read')
  listApprovalRules(@Query('module') module?: ApprovalModule) {
    return this.orgService.listApprovalRules(module);
  }

  @Post('approval-rules')
  @RequirePermission('erp_org', 'manage')
  createApprovalRule(@CurrentUser() user: UserPayload, @Body() dto: CreateApprovalRuleDto) {
    return this.orgService.createApprovalRule(user.id, dto);
  }

  @Patch('approval-rules/:id')
  @RequirePermission('erp_org', 'manage')
  updateApprovalRule(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateApprovalRuleDto,
  ) {
    return this.orgService.updateApprovalRule(user.id, id, dto);
  }
}
