import { Module } from '@nestjs/common';

import { ErpCustomersService } from '@/erp/customers/customers.service';
import { ErpCustomersController } from '@/erp/customers/customers.controller';

@Module({
  exports: [ErpCustomersService],
  providers: [ErpCustomersService],
  controllers: [ErpCustomersController],
})
export class ErpCustomersModule {}
