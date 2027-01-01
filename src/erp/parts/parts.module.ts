import { Module } from '@nestjs/common';

import { ErpPartsService } from '@/erp/parts/parts.service';
import { ErpPartsController } from '@/erp/parts/parts.controller';

@Module({
  exports: [ErpPartsService],
  providers: [ErpPartsService],
  controllers: [ErpPartsController],
})
export class ErpPartsModule {}
