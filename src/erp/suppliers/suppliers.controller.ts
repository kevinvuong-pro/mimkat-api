import { Get, Body, Post, Param, Patch, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import { type SupplierType } from '@/generated/prisma/client';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { ErpSuppliersService } from '@/erp/suppliers/suppliers.service';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';
import { CreateSupplierDto, UpdateSupplierDto } from '@/erp/suppliers/dto/supplier.dto';

@Controller('erp/suppliers')
export class ErpSuppliersController {
  constructor(private readonly suppliersService: ErpSuppliersService) {}

  @Get()
  @RequirePermission('erp_suppliers', 'read')
  listSuppliers(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('type') type?: SupplierType,
    @Query('isActive') isActive?: string,
  ) {
    const active = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    return this.suppliersService.listSuppliers(getPaginationParams(page, limit), {
      type,
      search,
      isActive: active,
    });
  }

  @Post()
  @RequirePermission('erp_suppliers', 'manage')
  createSupplier(@CurrentUser() user: UserPayload, @Body() dto: CreateSupplierDto) {
    return this.suppliersService.createSupplier(user.id, dto);
  }

  @Patch(':id')
  @RequirePermission('erp_suppliers', 'manage')
  updateSupplier(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateSupplierDto,
  ) {
    return this.suppliersService.updateSupplier(user.id, id, dto);
  }
}
