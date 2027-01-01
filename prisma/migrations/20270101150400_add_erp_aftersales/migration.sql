-- CreateEnum
CREATE TYPE "PartTransactionType" AS ENUM ('RECEIPT', 'ISSUE', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT', 'REPAIR_CONSUMPTION');

-- CreateEnum
CREATE TYPE "ServiceAppointmentStatus" AS ENUM ('SCHEDULED', 'CHECKED_IN', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "RepairOrderStatus" AS ENUM ('RECEIVED', 'INSPECTING', 'WAITING_APPROVAL', 'IN_PROGRESS', 'COMPLETED', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RepairOrderItemType" AS ENUM ('LABOR', 'PART');

-- CreateTable
CREATE TABLE "erp_part_categories" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_part_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_spare_parts" (
    "id" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "categoryId" TEXT,
    "supplierId" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'Cái',
    "costPrice" DECIMAL(18,2) NOT NULL,
    "unitPrice" DECIMAL(18,2) NOT NULL,
    "minStockLevel" INTEGER NOT NULL DEFAULT 5,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_spare_parts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_spare_part_stocks" (
    "id" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_spare_part_stocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_part_inventory_transactions" (
    "id" TEXT NOT NULL,
    "transactionCode" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "type" "PartTransactionType" NOT NULL,
    "quantityDelta" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "note" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "erp_part_inventory_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_service_appointments" (
    "id" TEXT NOT NULL,
    "appointmentCode" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "plateNumber" TEXT NOT NULL,
    "vehicleInfo" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "serviceType" TEXT NOT NULL,
    "status" "ServiceAppointmentStatus" NOT NULL DEFAULT 'SCHEDULED',
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_service_appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_repair_orders" (
    "id" TEXT NOT NULL,
    "orderCode" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "plateNumber" TEXT NOT NULL,
    "vehicleInfo" TEXT NOT NULL,
    "mileageKm" INTEGER,
    "complaint" TEXT,
    "inspectionNotes" TEXT,
    "status" "RepairOrderStatus" NOT NULL DEFAULT 'RECEIVED',
    "advisorId" TEXT,
    "technicianId" TEXT,
    "laborTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "partsTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remainingAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "completedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_repair_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_repair_order_items" (
    "id" TEXT NOT NULL,
    "repairOrderId" TEXT NOT NULL,
    "type" "RepairOrderItemType" NOT NULL,
    "description" TEXT NOT NULL,
    "partId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(18,2) NOT NULL,
    "lineTotal" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "erp_repair_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "erp_part_categories_code_key" ON "erp_part_categories"("code");

-- CreateIndex
CREATE UNIQUE INDEX "erp_spare_parts_sku_key" ON "erp_spare_parts"("sku");

-- CreateIndex
CREATE INDEX "erp_spare_parts_categoryId_isActive_idx" ON "erp_spare_parts"("categoryId", "isActive");

-- CreateIndex
CREATE INDEX "erp_spare_parts_supplierId_idx" ON "erp_spare_parts"("supplierId");

-- CreateIndex
CREATE INDEX "erp_spare_part_stocks_warehouseId_idx" ON "erp_spare_part_stocks"("warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_spare_part_stocks_partId_warehouseId_key" ON "erp_spare_part_stocks"("partId", "warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_part_inventory_transactions_transactionCode_key" ON "erp_part_inventory_transactions"("transactionCode");

-- CreateIndex
CREATE INDEX "erp_part_inventory_transactions_partId_createdAt_idx" ON "erp_part_inventory_transactions"("partId", "createdAt");

-- CreateIndex
CREATE INDEX "erp_part_inventory_transactions_warehouseId_createdAt_idx" ON "erp_part_inventory_transactions"("warehouseId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "erp_service_appointments_appointmentCode_key" ON "erp_service_appointments"("appointmentCode");

-- CreateIndex
CREATE INDEX "erp_service_appointments_scheduledAt_status_idx" ON "erp_service_appointments"("scheduledAt", "status");

-- CreateIndex
CREATE INDEX "erp_service_appointments_customerId_idx" ON "erp_service_appointments"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_repair_orders_orderCode_key" ON "erp_repair_orders"("orderCode");

-- CreateIndex
CREATE INDEX "erp_repair_orders_status_createdAt_idx" ON "erp_repair_orders"("status", "createdAt");

-- CreateIndex
CREATE INDEX "erp_repair_orders_customerId_idx" ON "erp_repair_orders"("customerId");

-- CreateIndex
CREATE INDEX "erp_repair_orders_plateNumber_idx" ON "erp_repair_orders"("plateNumber");

-- CreateIndex
CREATE INDEX "erp_repair_order_items_repairOrderId_idx" ON "erp_repair_order_items"("repairOrderId");

-- CreateIndex
CREATE INDEX "erp_repair_order_items_partId_idx" ON "erp_repair_order_items"("partId");

-- AddForeignKey
ALTER TABLE "erp_spare_parts" ADD CONSTRAINT "erp_spare_parts_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "erp_part_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_spare_parts" ADD CONSTRAINT "erp_spare_parts_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "erp_suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_spare_part_stocks" ADD CONSTRAINT "erp_spare_part_stocks_partId_fkey" FOREIGN KEY ("partId") REFERENCES "erp_spare_parts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_spare_part_stocks" ADD CONSTRAINT "erp_spare_part_stocks_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "erp_warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_part_inventory_transactions" ADD CONSTRAINT "erp_part_inventory_transactions_partId_fkey" FOREIGN KEY ("partId") REFERENCES "erp_spare_parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_part_inventory_transactions" ADD CONSTRAINT "erp_part_inventory_transactions_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "erp_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_service_appointments" ADD CONSTRAINT "erp_service_appointments_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "erp_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_repair_orders" ADD CONSTRAINT "erp_repair_orders_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "erp_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_repair_order_items" ADD CONSTRAINT "erp_repair_order_items_repairOrderId_fkey" FOREIGN KEY ("repairOrderId") REFERENCES "erp_repair_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_repair_order_items" ADD CONSTRAINT "erp_repair_order_items_partId_fkey" FOREIGN KEY ("partId") REFERENCES "erp_spare_parts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
