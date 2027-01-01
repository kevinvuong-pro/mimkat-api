import { Get, Body, Post, Param, Patch, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  CreateTransferDto,
  ReceiveVehicleUnitDto,
  AdjustVehicleStatusDto,
} from '@/erp/inventory/dto/inventory.dto';
import { type VehicleStatus } from '@/generated/prisma/client';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { ErpInventoryService } from '@/erp/inventory/inventory.service';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('erp/inventory')
export class ErpInventoryController {
  constructor(private readonly inventoryService: ErpInventoryService) {}

  @Get('vehicles')
  @RequirePermission('erp_inventory', 'read')
  listVehicles(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: VehicleStatus,
    @Query('warehouseId') warehouseId?: string,
    @Query('versionId') versionId?: string,
  ) {
    return this.inventoryService.listVehicles(getPaginationParams(page, limit), {
      search,
      status,
      versionId: versionId || undefined,
      warehouseId: warehouseId || undefined,
    });
  }

  @Post('vehicles/receive')
  @RequirePermission('erp_inventory', 'manage')
  receiveVehicle(@CurrentUser() user: UserPayload, @Body() dto: ReceiveVehicleUnitDto) {
    return this.inventoryService.receiveVehicle(user.id, dto);
  }

  @Patch('vehicles/:id/adjust')
  @RequirePermission('erp_inventory', 'approve')
  adjustStatus(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: AdjustVehicleStatusDto,
  ) {
    return this.inventoryService.adjustStatus(user.id, id, dto);
  }

  @Get('transactions')
  @RequirePermission('erp_inventory', 'read')
  listTransactions(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('vehicleUnitId') vehicleUnitId?: string,
  ) {
    return this.inventoryService.listTransactions(
      getPaginationParams(page, limit),
      vehicleUnitId || undefined,
    );
  }

  @Get('transfers')
  @RequirePermission('erp_inventory', 'read')
  listTransfers(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.inventoryService.listTransfers(getPaginationParams(page, limit));
  }

  @Post('transfers')
  @RequirePermission('erp_inventory', 'manage')
  requestTransfer(@CurrentUser() user: UserPayload, @Body() dto: CreateTransferDto) {
    return this.inventoryService.requestTransfer(user.id, dto);
  }

  @Post('transfers/:id/approve')
  @RequirePermission('erp_inventory', 'approve')
  approveTransfer(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.inventoryService.approveTransfer(user.id, id);
  }

  @Post('transfers/:id/dispatch')
  @RequirePermission('erp_inventory', 'manage')
  dispatchTransfer(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.inventoryService.dispatchTransfer(user.id, id);
  }

  @Post('transfers/:id/receive')
  @RequirePermission('erp_inventory', 'manage')
  receiveTransfer(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.inventoryService.receiveTransfer(user.id, id);
  }
}
