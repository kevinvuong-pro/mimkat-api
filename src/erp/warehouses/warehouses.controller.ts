import { Get, Body, Post, Param, Patch, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import { type WarehouseType } from '@/generated/prisma/client';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { ErpWarehousesService } from '@/erp/warehouses/warehouses.service';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';
import { CreateWarehouseDto, UpdateWarehouseDto } from '@/erp/warehouses/dto/warehouse.dto';

@Controller('erp/warehouses')
export class ErpWarehousesController {
  constructor(private readonly warehousesService: ErpWarehousesService) {}

  @Get()
  @RequirePermission('erp_warehouses', 'read')
  listWarehouses(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('type') type?: WarehouseType,
    @Query('isActive') isActive?: string,
  ) {
    const active = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    return this.warehousesService.listWarehouses(getPaginationParams(page, limit), {
      type,
      search,
      isActive: active,
    });
  }

  @Post()
  @RequirePermission('erp_warehouses', 'manage')
  createWarehouse(@CurrentUser() user: UserPayload, @Body() dto: CreateWarehouseDto) {
    return this.warehousesService.createWarehouse(user.id, dto);
  }

  @Patch(':id')
  @RequirePermission('erp_warehouses', 'manage')
  updateWarehouse(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateWarehouseDto,
  ) {
    return this.warehousesService.updateWarehouse(user.id, id, dto);
  }
}
