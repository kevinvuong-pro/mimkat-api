import { Module } from '@nestjs/common';

import { ErpReportsService } from '@/erp/reports/reports.service';
import { ErpReportsController } from '@/erp/reports/reports.controller';

@Module({
  exports: [ErpReportsService],
  providers: [ErpReportsService],
  controllers: [ErpReportsController],
})
export class ErpReportsModule {}
