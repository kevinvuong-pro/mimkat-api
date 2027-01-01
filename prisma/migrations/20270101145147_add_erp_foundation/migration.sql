-- CreateEnum
CREATE TYPE "ApprovalModule" AS ENUM ('SALES_DISCOUNT', 'PURCHASE_ORDER', 'INVENTORY_ADJUSTMENT', 'REPAIR_QUOTE');

-- CreateEnum
CREATE TYPE "VehicleTransmission" AS ENUM ('MT', 'AT', 'CVT', 'DCT', 'SINGLE_SPEED');

-- CreateEnum
CREATE TYPE "VehicleFuelType" AS ENUM ('GASOLINE', 'DIESEL', 'HYBRID', 'PHEV', 'ELECTRIC');

-- CreateEnum
CREATE TYPE "VehicleColorType" AS ENUM ('EXTERIOR', 'INTERIOR');

-- CreateEnum
CREATE TYPE "CustomerType" AS ENUM ('INDIVIDUAL', 'CORPORATE');

-- CreateEnum
CREATE TYPE "SupplierType" AS ENUM ('VEHICLE_DISTRIBUTOR', 'SPARE_PARTS', 'SERVICE_SUBCONTRACTOR', 'OTHER');

-- CreateEnum
CREATE TYPE "WarehouseType" AS ENUM ('VEHICLE', 'SPARE_PARTS', 'MIXED');

-- AlterEnum
ALTER TYPE "AuditScope" ADD VALUE 'ERP';

-- CreateTable
CREATE TABLE "erp_departments" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "managerId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_employees" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "departmentId" TEXT,
    "position" TEXT,
    "hireDate" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_document_sequences" (
    "prefix" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "currentValue" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_document_sequences_pkey" PRIMARY KEY ("prefix","year")
);

-- CreateTable
CREATE TABLE "erp_approval_rules" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "module" "ApprovalModule" NOT NULL,
    "thresholdPercent" DECIMAL(5,2),
    "thresholdAmount" DECIMAL(18,2),
    "requiredRoleName" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_approval_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_vehicle_brands" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "country" TEXT,
    "logoUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_vehicle_brands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_vehicle_models" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "segment" TEXT,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_vehicle_models_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_vehicle_generations" (
    "id" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "yearFrom" INTEGER NOT NULL,
    "yearTo" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_vehicle_generations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_vehicle_colors" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hexCode" TEXT,
    "type" "VehicleColorType" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_vehicle_colors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_vehicle_versions" (
    "id" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "generationId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "modelYear" INTEGER NOT NULL,
    "engineSpec" TEXT,
    "displacementCc" INTEGER,
    "horsepower" INTEGER,
    "transmission" "VehicleTransmission" NOT NULL,
    "fuelType" "VehicleFuelType" NOT NULL,
    "drivetrain" TEXT,
    "seats" INTEGER,
    "listPrice" DECIMAL(18,2) NOT NULL,
    "promoPrice" DECIMAL(18,2),
    "standardEquipment" JSONB,
    "imageUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_vehicle_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_vehicle_version_colors" (
    "versionId" TEXT NOT NULL,
    "colorId" TEXT NOT NULL,
    "priceDelta" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "erp_vehicle_version_colors_pkey" PRIMARY KEY ("versionId","colorId")
);

-- CreateTable
CREATE TABLE "erp_accessories" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "description" TEXT,
    "unitPrice" DECIMAL(18,2) NOT NULL,
    "costPrice" DECIMAL(18,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_accessories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_vehicle_version_accessories" (
    "versionId" TEXT NOT NULL,
    "accessoryId" TEXT NOT NULL,

    CONSTRAINT "erp_vehicle_version_accessories_pkey" PRIMARY KEY ("versionId","accessoryId")
);

-- CreateTable
CREATE TABLE "erp_customer_segments" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "discountPercent" DECIMAL(5,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_customer_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_customers" (
    "id" TEXT NOT NULL,
    "customerCode" TEXT NOT NULL,
    "type" "CustomerType" NOT NULL DEFAULT 'INDIVIDUAL',
    "fullName" TEXT NOT NULL,
    "companyName" TEXT,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "nationalId" TEXT,
    "taxCode" TEXT,
    "address" TEXT,
    "province" TEXT,
    "dateOfBirth" TIMESTAMP(3),
    "gender" TEXT,
    "segmentId" TEXT,
    "assignedToId" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_suppliers" (
    "id" TEXT NOT NULL,
    "supplierCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "SupplierType" NOT NULL DEFAULT 'VEHICLE_DISTRIBUTOR',
    "contactPerson" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "taxCode" TEXT,
    "address" TEXT,
    "bankName" TEXT,
    "bankAccount" TEXT,
    "paymentTermsDays" INTEGER NOT NULL DEFAULT 30,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_warehouses" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "WarehouseType" NOT NULL DEFAULT 'VEHICLE',
    "address" TEXT,
    "managerId" TEXT,
    "capacity" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "erp_departments_code_key" ON "erp_departments"("code");

-- CreateIndex
CREATE INDEX "erp_departments_managerId_idx" ON "erp_departments"("managerId");

-- CreateIndex
CREATE INDEX "erp_departments_isActive_idx" ON "erp_departments"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "erp_employees_userId_key" ON "erp_employees"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_employees_employeeCode_key" ON "erp_employees"("employeeCode");

-- CreateIndex
CREATE INDEX "erp_employees_departmentId_idx" ON "erp_employees"("departmentId");

-- CreateIndex
CREATE INDEX "erp_employees_isActive_idx" ON "erp_employees"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "erp_approval_rules_code_key" ON "erp_approval_rules"("code");

-- CreateIndex
CREATE INDEX "erp_approval_rules_module_isActive_idx" ON "erp_approval_rules"("module", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "erp_vehicle_brands_code_key" ON "erp_vehicle_brands"("code");

-- CreateIndex
CREATE UNIQUE INDEX "erp_vehicle_brands_name_key" ON "erp_vehicle_brands"("name");

-- CreateIndex
CREATE INDEX "erp_vehicle_brands_isActive_idx" ON "erp_vehicle_brands"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "erp_vehicle_models_code_key" ON "erp_vehicle_models"("code");

-- CreateIndex
CREATE INDEX "erp_vehicle_models_brandId_isActive_idx" ON "erp_vehicle_models"("brandId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "erp_vehicle_models_brandId_name_key" ON "erp_vehicle_models"("brandId", "name");

-- CreateIndex
CREATE INDEX "erp_vehicle_generations_modelId_idx" ON "erp_vehicle_generations"("modelId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_vehicle_generations_modelId_name_key" ON "erp_vehicle_generations"("modelId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "erp_vehicle_colors_code_key" ON "erp_vehicle_colors"("code");

-- CreateIndex
CREATE INDEX "erp_vehicle_colors_type_isActive_idx" ON "erp_vehicle_colors"("type", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "erp_vehicle_versions_code_key" ON "erp_vehicle_versions"("code");

-- CreateIndex
CREATE INDEX "erp_vehicle_versions_modelId_modelYear_idx" ON "erp_vehicle_versions"("modelId", "modelYear");

-- CreateIndex
CREATE INDEX "erp_vehicle_versions_generationId_idx" ON "erp_vehicle_versions"("generationId");

-- CreateIndex
CREATE INDEX "erp_vehicle_versions_fuelType_isActive_idx" ON "erp_vehicle_versions"("fuelType", "isActive");

-- CreateIndex
CREATE INDEX "erp_vehicle_version_colors_colorId_idx" ON "erp_vehicle_version_colors"("colorId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_accessories_code_key" ON "erp_accessories"("code");

-- CreateIndex
CREATE INDEX "erp_accessories_category_isActive_idx" ON "erp_accessories"("category", "isActive");

-- CreateIndex
CREATE INDEX "erp_vehicle_version_accessories_accessoryId_idx" ON "erp_vehicle_version_accessories"("accessoryId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_customer_segments_code_key" ON "erp_customer_segments"("code");

-- CreateIndex
CREATE INDEX "erp_customer_segments_isActive_idx" ON "erp_customer_segments"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "erp_customers_customerCode_key" ON "erp_customers"("customerCode");

-- CreateIndex
CREATE UNIQUE INDEX "erp_customers_nationalId_key" ON "erp_customers"("nationalId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_customers_taxCode_key" ON "erp_customers"("taxCode");

-- CreateIndex
CREATE INDEX "erp_customers_phone_idx" ON "erp_customers"("phone");

-- CreateIndex
CREATE INDEX "erp_customers_email_idx" ON "erp_customers"("email");

-- CreateIndex
CREATE INDEX "erp_customers_segmentId_idx" ON "erp_customers"("segmentId");

-- CreateIndex
CREATE INDEX "erp_customers_assignedToId_idx" ON "erp_customers"("assignedToId");

-- CreateIndex
CREATE INDEX "erp_customers_type_isActive_idx" ON "erp_customers"("type", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "erp_suppliers_supplierCode_key" ON "erp_suppliers"("supplierCode");

-- CreateIndex
CREATE UNIQUE INDEX "erp_suppliers_taxCode_key" ON "erp_suppliers"("taxCode");

-- CreateIndex
CREATE INDEX "erp_suppliers_type_isActive_idx" ON "erp_suppliers"("type", "isActive");

-- CreateIndex
CREATE INDEX "erp_suppliers_name_idx" ON "erp_suppliers"("name");

-- CreateIndex
CREATE UNIQUE INDEX "erp_warehouses_code_key" ON "erp_warehouses"("code");

-- CreateIndex
CREATE INDEX "erp_warehouses_type_isActive_idx" ON "erp_warehouses"("type", "isActive");

-- CreateIndex
CREATE INDEX "erp_warehouses_managerId_idx" ON "erp_warehouses"("managerId");

-- AddForeignKey
ALTER TABLE "erp_departments" ADD CONSTRAINT "erp_departments_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_employees" ADD CONSTRAINT "erp_employees_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_employees" ADD CONSTRAINT "erp_employees_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "erp_departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_models" ADD CONSTRAINT "erp_vehicle_models_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "erp_vehicle_brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_generations" ADD CONSTRAINT "erp_vehicle_generations_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "erp_vehicle_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_versions" ADD CONSTRAINT "erp_vehicle_versions_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "erp_vehicle_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_versions" ADD CONSTRAINT "erp_vehicle_versions_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "erp_vehicle_generations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_version_colors" ADD CONSTRAINT "erp_vehicle_version_colors_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "erp_vehicle_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_version_colors" ADD CONSTRAINT "erp_vehicle_version_colors_colorId_fkey" FOREIGN KEY ("colorId") REFERENCES "erp_vehicle_colors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_version_accessories" ADD CONSTRAINT "erp_vehicle_version_accessories_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "erp_vehicle_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_vehicle_version_accessories" ADD CONSTRAINT "erp_vehicle_version_accessories_accessoryId_fkey" FOREIGN KEY ("accessoryId") REFERENCES "erp_accessories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_customers" ADD CONSTRAINT "erp_customers_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "erp_customer_segments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_customers" ADD CONSTRAINT "erp_customers_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_warehouses" ADD CONSTRAINT "erp_warehouses_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
