import { Module } from '@nestjs/common';

import { ErpSuppliersService } from '@/erp/suppliers/suppliers.service';
import { ErpSuppliersController } from '@/erp/suppliers/suppliers.controller';

@Module({
  exports: [ErpSuppliersService],
  providers: [ErpSuppliersService],
  controllers: [ErpSuppliersController],
})
export class ErpSuppliersModule {}
