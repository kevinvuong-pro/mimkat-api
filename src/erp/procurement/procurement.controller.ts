import { Get, Body, Post, Param, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  ReceivePoVehiclesDto,
  CreatePurchaseOrderDto,
} from '@/erp/procurement/dto/procurement.dto';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { type PurchaseOrderStatus } from '@/generated/prisma/client';
import { ErpProcurementService } from '@/erp/procurement/procurement.service';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('erp/procurement')
export class ErpProcurementController {
  constructor(private readonly procurementService: ErpProcurementService) {}

  @Get('purchase-orders')
  @RequirePermission('erp_procurement', 'read')
  listPurchaseOrders(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: PurchaseOrderStatus,
  ) {
    return this.procurementService.listPurchaseOrders(getPaginationParams(page, limit), status);
  }

  @Post('purchase-orders')
  @RequirePermission('erp_procurement', 'manage')
  createPurchaseOrder(@CurrentUser() user: UserPayload, @Body() dto: CreatePurchaseOrderDto) {
    return this.procurementService.createPurchaseOrder(user.id, dto);
  }

  @Post('purchase-orders/:id/submit')
  @RequirePermission('erp_procurement', 'manage')
  submitForApproval(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.procurementService.submitForApproval(user.id, id);
  }

  @Post('purchase-orders/:id/approve')
  @RequirePermission('erp_procurement', 'approve')
  approveOrder(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.procurementService.approveOrder(user.id, id);
  }

  @Post('purchase-orders/:id/receive')
  @RequirePermission('erp_procurement', 'manage')
  receiveVehicles(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ReceivePoVehiclesDto,
  ) {
    return this.procurementService.receiveVehicles(user.id, id, dto);
  }
}
