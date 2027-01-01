-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'OPPORTUNITY', 'WON', 'LOST');

-- CreateEnum
CREATE TYPE "LeadSource" AS ENUM ('SHOWROOM', 'WEBSITE', 'FACEBOOK', 'ZALO', 'PHONE', 'REFERRAL', 'EVENT', 'OTHER');

-- CreateEnum
CREATE TYPE "InteractionType" AS ENUM ('CALL', 'EMAIL', 'MEETING', 'SMS', 'ZALO', 'TEST_DRIVE', 'NOTE');

-- CreateEnum
CREATE TYPE "TestDriveStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "VehicleStatus" AS ENUM ('IN_STOCK', 'RESERVED', 'IN_TRANSIT', 'PRE_DELIVERY', 'SOLD', 'DELIVERED');

-- CreateEnum
CREATE TYPE "VehicleTransactionType" AS ENUM ('RECEIPT', 'RESERVE', 'RELEASE_RESERVATION', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT', 'SALE', 'DELIVERY', 'CANCEL_RESTORE');

-- CreateEnum
CREATE TYPE "VehicleTransferStatus" AS ENUM ('REQUESTED', 'APPROVED', 'IN_TRANSIT', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('PURCHASE_REQUEST', 'APPROVAL', 'PURCHASE_ORDER', 'RECEIVING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CONVERTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SalesOrderStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'RESERVED', 'CONTRACTED', 'PARTIALLY_PAID', 'PAID', 'DELIVERED', 'CANCELLED');

-- CreateTable
CREATE TABLE "erp_leads" (
    "id" TEXT NOT NULL,
    "leadCode" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "source" "LeadSource" NOT NULL DEFAULT 'SHOWROOM',
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "interestedModelText" TEXT,
    "budgetAmount" DECIMAL(18,2),
    "expectedCloseDate" TIMESTAMP(3),
    "lostReason" TEXT,
    "notes" TEXT,
    "nextFollowUpAt" TIMESTAMP(3),
    "assignedToId" TEXT,
    "convertedCustomerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_customer_interactions" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "leadId" TEXT,
    "type" "InteractionType" NOT NULL DEFAULT 'CALL',
    "subject" TEXT,
    "content" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "followUpAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "erp_customer_interactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_test_drives" (
    "id" TEXT NOT NULL,
    "testDriveCode" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "vehicleUnitId" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "status" "TestDriveStatus" NOT NULL DEFAULT 'SCHEDULED',
    "licenseNumber" TEXT,
    "feedback" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_test_drives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_vehicle_units" (
    "id" TEXT NOT NULL,
    "vin" TEXT NOT NULL,
    "engineNumber" TEXT,
    "versionId" TEXT NOT NULL,
    "exteriorColorId" TEXT,
    "warehouseId" TEXT NOT NULL,
    "status" "VehicleStatus" NOT NULL DEFAULT 'IN_STOCK',
    "manufactureYear" INTEGER NOT NULL,
    "purchasePrice" DECIMAL(18,2) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reservedByOrder" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_vehicle_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_vehicle_inventory_transactions" (
    "id" TEXT NOT NULL,
    "transactionCode" TEXT NOT NULL,
    "vehicleUnitId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "type" "VehicleTransactionType" NOT NULL,
    "fromStatus" "VehicleStatus",
    "toStatus" "VehicleStatus",
    "referenceType" TEXT,
    "referenceId" TEXT,
    "note" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "erp_vehicle_inventory_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_vehicle_transfers" (
    "id" TEXT NOT NULL,
    "transferCode" TEXT NOT NULL,
    "vehicleUnitId" TEXT NOT NULL,
    "fromWarehouseId" TEXT NOT NULL,
    "toWarehouseId" TEXT NOT NULL,
    "status" "VehicleTransferStatus" NOT NULL DEFAULT 'REQUESTED',
    "reason" TEXT,
    "requestedById" TEXT,
    "approvedById" TEXT,
    "dispatchedAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_vehicle_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_purchase_orders" (
    "id" TEXT NOT NULL,
    "orderCode" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'PURCHASE_REQUEST',
    "totalAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "expectedDate" TIMESTAMP(3),
    "requestedById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_purchase_order_items" (
    "id" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "receivedQuantity" INTEGER NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(18,2) NOT NULL,
    "lineTotal" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "erp_purchase_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_sales_quotations" (
    "id" TEXT NOT NULL,
    "quotationCode" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "createdById" TEXT,
    "status" "QuotationStatus" NOT NULL DEFAULT 'DRAFT',
    "vehiclePrice" DECIMAL(18,2) NOT NULL,
    "accessoriesTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "discountAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vatAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "registrationFee" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "otherFees" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(18,2) NOT NULL,
    "requiresApproval" BOOLEAN NOT NULL DEFAULT false,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_sales_quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_sales_quotation_accessories" (
    "id" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "accessoryId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(18,2) NOT NULL,
    "lineTotal" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "erp_sales_quotation_accessories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_sales_orders" (
    "id" TEXT NOT NULL,
    "orderCode" TEXT NOT NULL,
    "quotationId" TEXT,
    "customerId" TEXT NOT NULL,
    "vehicleUnitId" TEXT,
    "consultantId" TEXT,
    "status" "SalesOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "contractNumber" TEXT,
    "contractedAt" TIMESTAMP(3),
    "totalAmount" DECIMAL(18,2) NOT NULL,
    "discountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "discountAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remainingAmount" DECIMAL(18,2) NOT NULL,
    "deliveredAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_sales_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "erp_leads_leadCode_key" ON "erp_leads"("leadCode");

-- CreateIndex
CREATE INDEX "erp_leads_status_assignedToId_idx" ON "erp_leads"("status", "assignedToId");

-- CreateIndex
CREATE INDEX "erp_leads_phone_idx" ON "erp_leads"("phone");

-- CreateIndex
CREATE INDEX "erp_leads_nextFollowUpAt_idx" ON "erp_leads"("nextFollowUpAt");

-- CreateIndex
CREATE INDEX "erp_customer_interactions_customerId_occurredAt_idx" ON "erp_customer_interactions"("customerId", "occurredAt");

-- CreateIndex
CREATE INDEX "erp_customer_interactions_leadId_occurredAt_idx" ON "erp_customer_interactions"("leadId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "erp_test_drives_testDriveCode_key" ON "erp_test_drives"("testDriveCode");

-- CreateIndex
CREATE INDEX "erp_test_drives_leadId_idx" ON "erp_test_drives"("leadId");

-- CreateIndex
CREATE INDEX "erp_test_drives_scheduledAt_status_idx" ON "erp_test_drives"("scheduledAt", "status");

-- CreateIndex
CREATE UNIQUE INDEX "erp_vehicle_units_vin_key" ON "erp_vehicle_units"("vin");

-- CreateIndex
CREATE UNIQUE INDEX "erp_vehicle_units_engineNumber_key" ON "erp_vehicle_units"("engineNumber");

-- CreateIndex
CREATE INDEX "erp_vehicle_units_status_warehouseId_idx" ON "erp_vehicle_units"("status", "warehouseId");

-- CreateIndex
CREATE INDEX "erp_vehicle_units_versionId_status_idx" ON "erp_vehicle_units"("versionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "erp_vehicle_inventory_transactions_transactionCode_key" ON "erp_vehicle_inventory_transactions"("transactionCode");

-- CreateIndex
CREATE INDEX "erp_vehicle_inventory_transactions_vehicleUnitId_createdAt_idx" ON "erp_vehicle_inventory_transactions"("vehicleUnitId", "createdAt");

-- CreateIndex
CREATE INDEX "erp_vehicle_inventory_transactions_warehouseId_createdAt_idx" ON "erp_vehicle_inventory_transactions"("warehouseId", "createdAt");

-- CreateIndex
CREATE INDEX "erp_vehicle_inventory_transactions_referenceType_referenceI_idx" ON "erp_vehicle_inventory_transactions"("referenceType", "referenceId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_vehicle_transfers_transferCode_key" ON "erp_vehicle_transfers"("transferCode");

-- CreateIndex
CREATE INDEX "erp_vehicle_transfers_vehicleUnitId_idx" ON "erp_vehicle_transfers"("vehicleUnitId");

-- CreateIndex
CREATE INDEX "erp_vehicle_transfers_status_createdAt_idx" ON "erp_vehicle_transfers"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "erp_purchase_orders_orderCode_key" ON "erp_purchase_orders"("orderCode");

-- CreateIndex
CREATE INDEX "erp_purchase_orders_status_createdAt_idx" ON "erp_purchase_orders"("status", "createdAt");

-- CreateIndex
CREATE INDEX "erp_purchase_orders_supplierId_idx" ON "erp_purchase_orders"("supplierId");

-- CreateIndex
CREATE INDEX "erp_purchase_order_items_purchaseOrderId_idx" ON "erp_purchase_order_items"("purchaseOrderId");

-- CreateIndex
CREATE INDEX "erp_purchase_order_items_versionId_idx" ON "erp_purchase_order_items"("versionId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_sales_quotations_quotationCode_key" ON "erp_sales_quotations"("quotationCode");

-- CreateIndex
CREATE INDEX "erp_sales_quotations_customerId_idx" ON "erp_sales_quotations"("customerId");

-- CreateIndex
CREATE INDEX "erp_sales_quotations_status_createdAt_idx" ON "erp_sales_quotations"("status", "createdAt");

-- CreateIndex
CREATE INDEX "erp_sales_quotation_accessories_quotationId_idx" ON "erp_sales_quotation_accessories"("quotationId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_sales_orders_orderCode_key" ON "erp_sales_orders"("orderCode");

-- CreateIndex
CREATE UNIQUE INDEX "erp_sales_orders_quotationId_key" ON "erp_sales_orders"("quotationId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_sales_orders_contractNumber_key" ON "erp_sales_orders"("contractNumber");

-- CreateIndex
CREATE INDEX "erp_sales_orders_customerId_idx" ON "erp_sales_orders"("customerId");

-- CreateIndex
CREATE INDEX "erp_sales_orders_status_createdAt_idx" ON "erp_sales_orders"("status", "createdAt");

-- CreateIndex
CREATE INDEX "erp_sales_orders_vehicleUnitId_idx" ON "erp_sales_orders"("vehicleUnitId");

-- AddForeignKey
ALTER TABLE "erp_leads" ADD CONSTRAINT "erp_leads_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_leads" ADD CONSTRAINT "erp_leads_convertedCustomerId_fkey" FOREIGN KEY ("convertedCustomerId") REFERENCES "erp_customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_customer_interactions" ADD CONSTRAINT "erp_customer_interactions_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "erp_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_customer_interactions" ADD CONSTRAINT "erp_customer_interactions_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "erp_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_test_drives" ADD CONSTRAINT "erp_test_drives_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "erp_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_test_drives" ADD CONSTRAINT "erp_test_drives_vehicleUnitId_fkey" FOREIGN KEY ("vehicleUnitId") REFERENCES "erp_vehicle_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_units" ADD CONSTRAINT "erp_vehicle_units_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "erp_vehicle_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_units" ADD CONSTRAINT "erp_vehicle_units_exteriorColorId_fkey" FOREIGN KEY ("exteriorColorId") REFERENCES "erp_vehicle_colors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_units" ADD CONSTRAINT "erp_vehicle_units_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "erp_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_inventory_transactions" ADD CONSTRAINT "erp_vehicle_inventory_transactions_vehicleUnitId_fkey" FOREIGN KEY ("vehicleUnitId") REFERENCES "erp_vehicle_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_inventory_transactions" ADD CONSTRAINT "erp_vehicle_inventory_transactions_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "erp_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_transfers" ADD CONSTRAINT "erp_vehicle_transfers_vehicleUnitId_fkey" FOREIGN KEY ("vehicleUnitId") REFERENCES "erp_vehicle_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_transfers" ADD CONSTRAINT "erp_vehicle_transfers_fromWarehouseId_fkey" FOREIGN KEY ("fromWarehouseId") REFERENCES "erp_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_transfers" ADD CONSTRAINT "erp_vehicle_transfers_toWarehouseId_fkey" FOREIGN KEY ("toWarehouseId") REFERENCES "erp_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_purchase_orders" ADD CONSTRAINT "erp_purchase_orders_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "erp_suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_purchase_order_items" ADD CONSTRAINT "erp_purchase_order_items_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "erp_purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_purchase_order_items" ADD CONSTRAINT "erp_purchase_order_items_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "erp_vehicle_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_sales_quotations" ADD CONSTRAINT "erp_sales_quotations_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "erp_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_sales_quotations" ADD CONSTRAINT "erp_sales_quotations_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "erp_vehicle_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_sales_quotations" ADD CONSTRAINT "erp_sales_quotations_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_sales_quotation_accessories" ADD CONSTRAINT "erp_sales_quotation_accessories_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "erp_sales_quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_sales_quotation_accessories" ADD CONSTRAINT "erp_sales_quotation_accessories_accessoryId_fkey" FOREIGN KEY ("accessoryId") REFERENCES "erp_accessories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_sales_orders" ADD CONSTRAINT "erp_sales_orders_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "erp_sales_quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_sales_orders" ADD CONSTRAINT "erp_sales_orders_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "erp_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_sales_orders" ADD CONSTRAINT "erp_sales_orders_vehicleUnitId_fkey" FOREIGN KEY ("vehicleUnitId") REFERENCES "erp_vehicle_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_sales_orders" ADD CONSTRAINT "erp_sales_orders_consultantId_fkey" FOREIGN KEY ("consultantId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
