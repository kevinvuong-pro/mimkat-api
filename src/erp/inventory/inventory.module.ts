import { Module } from '@nestjs/common';

import { ErpInventoryService } from '@/erp/inventory/inventory.service';
import { ErpInventoryController } from '@/erp/inventory/inventory.controller';

@Module({
  exports: [ErpInventoryService],
  providers: [ErpInventoryService],
  controllers: [ErpInventoryController],
})
export class ErpInventoryModule {}
