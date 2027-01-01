import { Get, Body, Post, Param, Patch, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  CreateRepairOrderDto,
  AddRepairOrderItemDto,
  CreateServiceAppointmentDto,
  TransitionRepairOrderStatusDto,
} from '@/erp/service/dto/service.dto';
import { type RepairOrderStatus } from '@/generated/prisma/client';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { ErpServiceOpsService } from '@/erp/service/service.service';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('erp/service')
export class ErpServiceOpsController {
  constructor(private readonly serviceOps: ErpServiceOpsService) {}

  @Get('appointments')
  @RequirePermission('erp_service', 'read')
  listAppointments(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.serviceOps.listAppointments(getPaginationParams(page, limit));
  }

  @Post('appointments')
  @RequirePermission('erp_service', 'manage')
  createAppointment(@CurrentUser() user: UserPayload, @Body() dto: CreateServiceAppointmentDto) {
    return this.serviceOps.createAppointment(user.id, dto);
  }

  @Get('repair-orders')
  @RequirePermission('erp_service', 'read')
  listRepairOrders(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: RepairOrderStatus,
  ) {
    return this.serviceOps.listRepairOrders(getPaginationParams(page, limit), status);
  }

  @Post('repair-orders')
  @RequirePermission('erp_service', 'manage')
  createRepairOrder(@CurrentUser() user: UserPayload, @Body() dto: CreateRepairOrderDto) {
    return this.serviceOps.createRepairOrder(user.id, dto);
  }

  @Post('repair-orders/:id/items')
  @RequirePermission('erp_service', 'manage')
  addItem(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: AddRepairOrderItemDto,
  ) {
    return this.serviceOps.addItem(user.id, id, dto);
  }

  @Patch('repair-orders/:id/status')
  @RequirePermission('erp_service', 'manage')
  transitionStatus(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: TransitionRepairOrderStatusDto,
  ) {
    return this.serviceOps.transitionStatus(user.id, id, dto);
  }
}
