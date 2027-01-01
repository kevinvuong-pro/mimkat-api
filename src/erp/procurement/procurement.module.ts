import { Module } from '@nestjs/common';

import { ErpInventoryModule } from '@/erp/inventory/inventory.module';
import { ErpProcurementService } from '@/erp/procurement/procurement.service';
import { ErpProcurementController } from '@/erp/procurement/procurement.controller';

@Module({
  imports: [ErpInventoryModule],
  exports: [ErpProcurementService],
  providers: [ErpProcurementService],
  controllers: [ErpProcurementController],
})
export class ErpProcurementModule {}
