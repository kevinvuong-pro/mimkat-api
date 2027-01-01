import { Module } from '@nestjs/common';

import { ErpFinanceService } from '@/erp/finance/finance.service';
import { ErpFinanceController } from '@/erp/finance/finance.controller';

@Module({
  exports: [ErpFinanceService],
  providers: [ErpFinanceService],
  controllers: [ErpFinanceController],
})
export class ErpFinanceModule {}
