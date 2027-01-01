import { Module } from '@nestjs/common';

import { ErpCrmModule } from '@/erp/crm/crm.module';
import { ErpOrgModule } from '@/erp/org/org.module';
import { ErpPartsModule } from '@/erp/parts/parts.module';
import { ErpSalesModule } from '@/erp/sales/sales.module';
import { ErpCatalogModule } from '@/erp/catalog/catalog.module';
import { ErpFinanceModule } from '@/erp/finance/finance.module';
import { ErpReportsModule } from '@/erp/reports/reports.module';
import { ErpCommonModule } from '@/erp/common/erp-common.module';
import { ErpServiceOpsModule } from '@/erp/service/service.module';
import { ErpCustomersModule } from '@/erp/customers/customers.module';
import { ErpInventoryModule } from '@/erp/inventory/inventory.module';
import { ErpSuppliersModule } from '@/erp/suppliers/suppliers.module';
import { ErpWarehousesModule } from '@/erp/warehouses/warehouses.module';
import { ErpProcurementModule } from '@/erp/procurement/procurement.module';

@Module({
  imports: [
    ErpCommonModule,
    ErpOrgModule,
    ErpCatalogModule,
    ErpCustomersModule,
    ErpSuppliersModule,
    ErpWarehousesModule,
    ErpCrmModule,
    ErpInventoryModule,
    ErpProcurementModule,
    ErpSalesModule,
    ErpPartsModule,
    ErpServiceOpsModule,
    ErpFinanceModule,
    ErpReportsModule,
  ],
})
export class ErpModule {}
