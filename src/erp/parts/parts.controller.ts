import { Get, Body, Post, Query, Controller } from '@nestjs/common';

import { ErpPartsService } from '@/erp/parts/parts.service';
import { PartTransactionType } from '@/generated/prisma/client';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { CreateSparePartDto, PartStockMovementDto } from '@/erp/parts/dto/parts.dto';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('erp/parts')
export class ErpPartsController {
  constructor(private readonly partsService: ErpPartsService) {}

  @Get()
  @RequirePermission('erp_parts', 'read')
  listParts(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return this.partsService.listParts(getPaginationParams(page, limit), search);
  }

  @Post()
  @RequirePermission('erp_parts', 'manage')
  createPart(@CurrentUser() user: UserPayload, @Body() dto: CreateSparePartDto) {
    return this.partsService.createPart(user.id, dto);
  }

  @Post('receive')
  @RequirePermission('erp_parts', 'manage')
  receiveStock(@CurrentUser() user: UserPayload, @Body() dto: PartStockMovementDto) {
    return this.partsService.receiveStock(user.id, dto);
  }

  @Post('issue')
  @RequirePermission('erp_parts', 'manage')
  issueStock(@CurrentUser() user: UserPayload, @Body() dto: PartStockMovementDto) {
    return this.partsService.deductStock(user.id, {
      partId: dto.partId,
      quantity: dto.quantity,
      note: dto.note ?? undefined,
      warehouseId: dto.warehouseId,
      type: PartTransactionType.ISSUE,
    });
  }

  @Get('transactions')
  @RequirePermission('erp_parts', 'read')
  listTransactions(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.partsService.listTransactions(getPaginationParams(page, limit));
  }
}
