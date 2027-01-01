import { Module } from '@nestjs/common';

import { ErpPartsModule } from '@/erp/parts/parts.module';
import { ErpServiceOpsService } from '@/erp/service/service.service';
import { ErpServiceOpsController } from '@/erp/service/service.controller';

@Module({
  imports: [ErpPartsModule],
  exports: [ErpServiceOpsService],
  providers: [ErpServiceOpsService],
  controllers: [ErpServiceOpsController],
})
export class ErpServiceOpsModule {}
