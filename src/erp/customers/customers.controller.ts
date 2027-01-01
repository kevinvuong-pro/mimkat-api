import { Get, Body, Post, Param, Patch, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  CreateCustomerDto,
  UpdateCustomerDto,
  CreateCustomerSegmentDto,
} from '@/erp/customers/dto/customer.dto';
import { type CustomerType } from '@/generated/prisma/client';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { ErpCustomersService } from '@/erp/customers/customers.service';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('erp/customers')
export class ErpCustomersController {
  constructor(private readonly customersService: ErpCustomersService) {}

  @Get('segments')
  @RequirePermission('erp_customers', 'read')
  listSegments() {
    return this.customersService.listSegments();
  }

  @Post('segments')
  @RequirePermission('erp_customers', 'update')
  createSegment(@Body() dto: CreateCustomerSegmentDto) {
    return this.customersService.createSegment(dto);
  }

  @Get('duplicates')
  @RequirePermission('erp_customers', 'read')
  findDuplicates(
    @Query('phone') phone?: string,
    @Query('email') email?: string,
    @Query('nationalId') nationalId?: string,
    @Query('taxCode') taxCode?: string,
    @Query('excludeId') excludeId?: string,
  ) {
    return this.customersService.findDuplicates({ email, phone, taxCode, excludeId, nationalId });
  }

  @Get()
  @RequirePermission('erp_customers', 'read')
  listCustomers(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('type') type?: CustomerType,
    @Query('segmentId') segmentId?: string,
    @Query('assignedToId') assignedToId?: string,
    @Query('isActive') isActive?: string,
  ) {
    const active = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    return this.customersService.listCustomers(getPaginationParams(page, limit), {
      type,
      search,
      isActive: active,
      segmentId: segmentId || undefined,
      assignedToId: assignedToId || undefined,
    });
  }

  @Get(':id')
  @RequirePermission('erp_customers', 'read')
  getCustomer(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.customersService.getCustomer(id);
  }

  @Post()
  @RequirePermission('erp_customers', 'create')
  createCustomer(@CurrentUser() user: UserPayload, @Body() dto: CreateCustomerDto) {
    return this.customersService.createCustomer(user.id, dto);
  }

  @Patch(':id')
  @RequirePermission('erp_customers', 'update')
  updateCustomer(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customersService.updateCustomer(user.id, id, dto);
  }
}
