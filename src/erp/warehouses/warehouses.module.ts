import { Module } from '@nestjs/common';

import { ErpWarehousesService } from '@/erp/warehouses/warehouses.service';
import { ErpWarehousesController } from '@/erp/warehouses/warehouses.controller';

@Module({
  exports: [ErpWarehousesService],
  providers: [ErpWarehousesService],
  controllers: [ErpWarehousesController],
})
export class ErpWarehousesModule {}
