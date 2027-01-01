import { Module } from '@nestjs/common';

import { ErpCatalogService } from '@/erp/catalog/catalog.service';
import { ErpCatalogController } from '@/erp/catalog/catalog.controller';

@Module({
  exports: [ErpCatalogService],
  providers: [ErpCatalogService],
  controllers: [ErpCatalogController],
})
export class ErpCatalogModule {}
