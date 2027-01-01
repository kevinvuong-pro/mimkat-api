import { Get, Body, Post, Param, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  ReserveVehicleDto,
  CreateQuotationDto,
  CancelSalesOrderDto,
} from '@/erp/sales/dto/sales.dto';
import { ErpSalesService } from '@/erp/sales/sales.service';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';
import { type QuotationStatus, type SalesOrderStatus } from '@/generated/prisma/client';

@Controller('erp/sales')
export class ErpSalesController {
  constructor(private readonly salesService: ErpSalesService) {}

  @Get('quotations')
  @RequirePermission('erp_sales', 'read')
  listQuotations(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: QuotationStatus,
  ) {
    return this.salesService.listQuotations(getPaginationParams(page, limit), status);
  }

  @Post('quotations')
  @RequirePermission('erp_sales', 'manage')
  createQuotation(@CurrentUser() user: UserPayload, @Body() dto: CreateQuotationDto) {
    return this.salesService.createQuotation(user.id, dto);
  }

  @Post('quotations/:id/approve')
  @RequirePermission('erp_sales', 'approve')
  approveQuotation(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.salesService.approveQuotation(user.id, id);
  }

  @Post('quotations/:id/convert')
  @RequirePermission('erp_sales', 'manage')
  convertQuotation(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.salesService.convertQuotationToOrder(user.id, id);
  }

  @Get('orders')
  @RequirePermission('erp_sales', 'read')
  listOrders(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: SalesOrderStatus,
  ) {
    return this.salesService.listOrders(getPaginationParams(page, limit), status);
  }

  @Post('orders/:id/reserve')
  @RequirePermission('erp_sales', 'manage')
  reserveVehicle(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ReserveVehicleDto,
  ) {
    return this.salesService.reserveVehicle(user.id, id, dto);
  }

  @Post('orders/:id/contract')
  @RequirePermission('erp_sales', 'manage')
  createContract(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.salesService.createContract(user.id, id);
  }

  @Post('orders/:id/deliver')
  @RequirePermission('erp_sales', 'manage')
  deliverOrder(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.salesService.deliverOrder(user.id, id);
  }

  @Post('orders/:id/cancel')
  @RequirePermission('erp_sales', 'approve')
  cancelOrder(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: CancelSalesOrderDto,
  ) {
    return this.salesService.cancelOrder(user.id, id, dto);
  }
}
