import { Module } from '@nestjs/common';

import { ErpCrmService } from '@/erp/crm/crm.service';
import { ErpCrmController } from '@/erp/crm/crm.controller';

@Module({
  exports: [ErpCrmService],
  providers: [ErpCrmService],
  controllers: [ErpCrmController],
})
export class ErpCrmModule {}
