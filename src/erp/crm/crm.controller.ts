import { Get, Body, Post, Param, Patch, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  CreateLeadDto,
  CreateTestDriveDto,
  UpdateTestDriveDto,
  CreateInteractionDto,
  TransitionLeadStatusDto,
} from '@/erp/crm/dto/crm.dto';
import { ErpCrmService } from '@/erp/crm/crm.service';
import { type LeadStatus } from '@/generated/prisma/client';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('erp/crm')
export class ErpCrmController {
  constructor(private readonly crmService: ErpCrmService) {}

  @Get('leads')
  @RequirePermission('erp_crm', 'read')
  listLeads(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: LeadStatus,
    @Query('assignedToId') assignedToId?: string,
  ) {
    return this.crmService.listLeads(getPaginationParams(page, limit), {
      search,
      status,
      assignedToId: assignedToId || undefined,
    });
  }

  @Post('leads')
  @RequirePermission('erp_crm', 'manage')
  createLead(@CurrentUser() user: UserPayload, @Body() dto: CreateLeadDto) {
    return this.crmService.createLead(user.id, dto);
  }

  @Patch('leads/:id/status')
  @RequirePermission('erp_crm', 'manage')
  transitionLeadStatus(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: TransitionLeadStatusDto,
  ) {
    return this.crmService.transitionLeadStatus(user.id, id, dto);
  }

  @Post('leads/:id/convert')
  @RequirePermission('erp_crm', 'manage')
  convertLead(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.crmService.convertLeadToCustomer(user.id, id);
  }

  @Post('interactions')
  @RequirePermission('erp_crm', 'manage')
  addInteraction(@CurrentUser() user: UserPayload, @Body() dto: CreateInteractionDto) {
    return this.crmService.addInteraction(user.id, dto);
  }

  @Get('test-drives')
  @RequirePermission('erp_crm', 'read')
  listTestDrives(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.crmService.listTestDrives(getPaginationParams(page, limit));
  }

  @Post('test-drives')
  @RequirePermission('erp_crm', 'manage')
  createTestDrive(@CurrentUser() user: UserPayload, @Body() dto: CreateTestDriveDto) {
    return this.crmService.createTestDrive(user.id, dto);
  }

  @Patch('test-drives/:id')
  @RequirePermission('erp_crm', 'manage')
  updateTestDrive(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateTestDriveDto,
  ) {
    return this.crmService.updateTestDrive(id, dto);
  }
}
