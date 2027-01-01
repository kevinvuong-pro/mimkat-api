import { Module } from '@nestjs/common';

import { ErpSalesService } from '@/erp/sales/sales.service';
import { ErpSalesController } from '@/erp/sales/sales.controller';

@Module({
  exports: [ErpSalesService],
  providers: [ErpSalesService],
  controllers: [ErpSalesController],
})
export class ErpSalesModule {}
