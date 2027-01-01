-- CreateEnum
CREATE TYPE "FinanceTransactionType" AS ENUM ('RECEIPT', 'PAYMENT');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK_TRANSFER', 'CARD');

-- CreateEnum
CREATE TYPE "FinanceCategory" AS ENUM ('VEHICLE_SALE', 'SERVICE_REPAIR', 'PROCUREMENT', 'OPERATING_EXPENSE', 'OTHER');

-- CreateTable
CREATE TABLE "erp_financial_transactions" (
    "id" TEXT NOT NULL,
    "transactionCode" TEXT NOT NULL,
    "type" "FinanceTransactionType" NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER',
    "category" "FinanceCategory" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "transactionDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "salesOrderId" TEXT,
    "repairOrderId" TEXT,
    "purchaseOrderId" TEXT,
    "customerId" TEXT,
    "supplierId" TEXT,
    "referenceCode" TEXT,
    "note" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "erp_financial_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "erp_financial_transactions_transactionCode_key" ON "erp_financial_transactions"("transactionCode");

-- CreateIndex
CREATE INDEX "erp_financial_transactions_type_transactionDate_idx" ON "erp_financial_transactions"("type", "transactionDate");

-- CreateIndex
CREATE INDEX "erp_financial_transactions_category_transactionDate_idx" ON "erp_financial_transactions"("category", "transactionDate");

-- CreateIndex
CREATE INDEX "erp_financial_transactions_salesOrderId_idx" ON "erp_financial_transactions"("salesOrderId");

-- CreateIndex
CREATE INDEX "erp_financial_transactions_repairOrderId_idx" ON "erp_financial_transactions"("repairOrderId");

-- CreateIndex
CREATE INDEX "erp_financial_transactions_purchaseOrderId_idx" ON "erp_financial_transactions"("purchaseOrderId");
