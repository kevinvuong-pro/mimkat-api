import { Get, Body, Post, Query, Controller } from '@nestjs/common';

import { ErpFinanceService } from '@/erp/finance/finance.service';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { RecordFinanceTransactionDto } from '@/erp/finance/dto/finance.dto';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';
import { type PaymentMethod, type FinanceTransactionType } from '@/generated/prisma/client';

@Controller('erp/finance')
export class ErpFinanceController {
  constructor(private readonly financeService: ErpFinanceService) {}

  @Get('summary')
  @RequirePermission('erp_finance', 'read')
  getSummary() {
    return this.financeService.getSummary();
  }

  @Get('receivables')
  @RequirePermission('erp_finance', 'read')
  getReceivables() {
    return this.financeService.getReceivables();
  }

  @Get('transactions')
  @RequirePermission('erp_finance', 'read')
  listTransactions(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('type') type?: FinanceTransactionType,
    @Query('method') method?: PaymentMethod,
  ) {
    return this.financeService.listTransactions(getPaginationParams(page, limit), { type, method });
  }

  @Post('transactions')
  @RequirePermission('erp_finance', 'manage')
  recordTransaction(@CurrentUser() user: UserPayload, @Body() dto: RecordFinanceTransactionDto) {
    return this.financeService.recordTransaction(user.id, dto);
  }
}
