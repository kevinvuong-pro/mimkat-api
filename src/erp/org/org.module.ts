import { Module } from '@nestjs/common';

import { ErpOrgService } from '@/erp/org/org.service';
import { ErpOrgController } from '@/erp/org/org.controller';

@Module({
  exports: [ErpOrgService],
  providers: [ErpOrgService],
  controllers: [ErpOrgController],
})
export class ErpOrgModule {}
