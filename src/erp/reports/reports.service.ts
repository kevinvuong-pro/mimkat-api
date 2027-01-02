import ExcelJS from 'exceljs';
import { Injectable, BadRequestException } from '@nestjs/common';

import {
  VehicleStatus,
  SalesOrderStatus,
  RepairOrderStatus,
  FinanceTransactionType,
} from '@/generated/prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { decimalToNumber } from '@/erp/common/erp-transaction.util';

const VEHICLE_STATUS_VI: Record<string, string> = {
  SOLD: 'Đã bán',
  RESERVED: 'Đã giữ chỗ',
  DELIVERED: 'Đã bàn giao',
  IN_STOCK: 'Sẵn sàng bán',
  PRE_DELIVERY: 'Chờ bàn giao',
  IN_TRANSIT: 'Đang điều chuyển',
};

const SALES_STATUS_VI: Record<string, string> = {
  DRAFT: 'Nháp',
  CANCELLED: 'Đã hủy',
  APPROVED: 'Đã duyệt',
  RESERVED: 'Đã giữ xe',
  DELIVERED: 'Đã bàn giao',
  PAID: 'Đã thanh toán đủ',
  CONTRACTED: 'Đã ký hợp đồng',
  PENDING_APPROVAL: 'Chờ duyệt',
  PARTIALLY_PAID: 'Thanh toán 1 phần',
};

@Injectable()
export class ErpReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboard() {
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const [
      totalVehicles,
      availableVehicles,
      reservedVehicles,
      preDeliveryVehicles,
      totalCustomers,
      newLeads,
      totalSalesOrders,
      totalRepairOrders,
      monthlyReceiptsAgg,
      salesReceivablesAgg,
      repairReceivablesAgg,
      partsRows,
    ] = await Promise.all([
      this.prisma.vehicleUnit.count(),
      this.prisma.vehicleUnit.count({ where: { status: VehicleStatus.IN_STOCK } }),
      this.prisma.vehicleUnit.count({ where: { status: VehicleStatus.RESERVED } }),
      this.prisma.vehicleUnit.count({ where: { status: VehicleStatus.PRE_DELIVERY } }),
      this.prisma.customer.count({ where: { isActive: true } }),
      this.prisma.lead.count({ where: { status: 'NEW' } }),
      this.prisma.salesOrder.count({ where: { status: { not: SalesOrderStatus.CANCELLED } } }),
      this.prisma.repairOrder.count({ where: { status: { not: RepairOrderStatus.CANCELLED } } }),
      this.prisma.financialTransaction.aggregate({
        _sum: { amount: true },
        where: {
          type: FinanceTransactionType.RECEIPT,
          transactionDate: { gte: startOfMonth },
        },
      }),
      this.prisma.salesOrder.aggregate({
        _sum: { remainingAmount: true },
        where: { status: { not: SalesOrderStatus.CANCELLED } },
      }),
      this.prisma.repairOrder.aggregate({
        _sum: { remainingAmount: true },
        where: { status: { not: RepairOrderStatus.CANCELLED } },
      }),
      this.prisma.sparePart.findMany({
        select: { minStockLevel: true, stocks: { select: { quantity: true } } },
      }),
    ]);

    const lowStockParts = partsRows.filter(
      (p) => p.stocks.reduce((sum, s) => sum + s.quantity, 0) <= p.minStockLevel,
    ).length;

    return {
      newLeads,
      lowStockParts,
      totalVehicles,
      totalCustomers,
      reservedVehicles,
      totalSalesOrders,
      availableVehicles,
      totalRepairOrders,
      preDeliveryVehicles,
      monthlyRevenue: decimalToNumber(monthlyReceiptsAgg._sum.amount),
      outstandingReceivables:
        decimalToNumber(salesReceivablesAgg._sum.remainingAmount) +
        decimalToNumber(repairReceivablesAgg._sum.remainingAmount),
    };
  }

  async getReportRows(type: string): Promise<{
    title: string;
    rows: Record<string, number | string>[];
    columns: { key: string; width: number; header: string }[];
  }> {
    if (type === 'inventory') {
      const units = await this.prisma.vehicleUnit.findMany({
        orderBy: [{ receivedAt: 'desc' }],
        include: {
          warehouse: true,
          version: { include: { model: { include: { brand: true } } } },
        },
      });
      return {
        title: 'Báo cáo tồn kho xe',
        rows: units.map((u) => ({
          vin: u.vin,
          version: u.version.name,
          model: u.version.model.name,
          warehouse: u.warehouse.name,
          brand: u.version.model.brand.name,
          purchasePrice: decimalToNumber(u.purchasePrice),
          status: VEHICLE_STATUS_VI[u.status] ?? u.status,
        })),
        columns: [
          { width: 22, key: 'vin', header: 'Số VIN' },
          { width: 14, key: 'brand', header: 'Hãng xe' },
          { width: 18, key: 'model', header: 'Dòng xe' },
          { width: 22, key: 'version', header: 'Phiên bản' },
          { width: 26, key: 'warehouse', header: 'Kho lưu trữ' },
          { width: 18, key: 'status', header: 'Trạng thái' },
          { width: 18, key: 'purchasePrice', header: 'Giá nhập (VND)' },
        ],
      };
    }

    if (type === 'sales') {
      const orders = await this.prisma.salesOrder.findMany({
        orderBy: [{ createdAt: 'desc' }],
        include: { customer: true, vehicleUnit: true },
      });
      return {
        title: 'Báo cáo đơn hàng bán xe',
        rows: orders.map((o) => ({
          orderCode: o.orderCode,
          customer: o.customer.fullName,
          vin: o.vehicleUnit?.vin ?? '',
          paidAmount: decimalToNumber(o.paidAmount),
          totalAmount: decimalToNumber(o.totalAmount),
          status: SALES_STATUS_VI[o.status] ?? o.status,
          remainingAmount: decimalToNumber(o.remainingAmount),
        })),
        columns: [
          { width: 18, key: 'orderCode', header: 'Mã đơn hàng' },
          { width: 24, key: 'customer', header: 'Khách hàng' },
          { width: 22, key: 'vin', header: 'Số VIN' },
          { width: 18, key: 'status', header: 'Trạng thái' },
          { width: 18, key: 'totalAmount', header: 'Tổng tiền (VND)' },
          { width: 18, key: 'paidAmount', header: 'Đã thu (VND)' },
          { width: 18, key: 'remainingAmount', header: 'Còn lại (VND)' },
        ],
      };
    }

    if (type === 'parts') {
      const parts = await this.prisma.sparePart.findMany({
        include: { stocks: true },
        orderBy: [{ sku: 'asc' }],
      });
      return {
        title: 'Báo cáo tồn kho phụ tùng',
        rows: parts.map((p) => ({
          sku: p.sku,
          name: p.name,
          unit: p.unit,
          minStockLevel: p.minStockLevel,
          unitPrice: decimalToNumber(p.unitPrice),
          stock: p.stocks.reduce((sum, s) => sum + s.quantity, 0),
        })),
        columns: [
          { width: 18, key: 'sku', header: 'SKU' },
          { width: 34, key: 'name', header: 'Tên phụ tùng' },
          { width: 10, key: 'unit', header: 'Đơn vị' },
          { width: 12, key: 'stock', header: 'Tồn kho' },
          { width: 18, key: 'minStockLevel', header: 'Định mức tối thiểu' },
          { width: 18, key: 'unitPrice', header: 'Giá bán (VND)' },
        ],
      };
    }

    throw new BadRequestException(`Loại báo cáo không hợp lệ: ${type}`);
  }

  async exportCsv(type: string): Promise<{ content: Buffer; filename: string }> {
    const report = await this.getReportRows(type);
    const escape = (val: number | string) => `"${String(val).replace(/"/g, '""')}"`;
    const headerLine = report.columns.map((c) => escape(c.header)).join(',');
    const dataLines = report.rows.map((r) =>
      report.columns.map((c) => escape(r[c.key] ?? '')).join(','),
    );
    const csv = `\uFEFF${[headerLine, ...dataLines].join('\n')}`;
    return {
      content: Buffer.from(csv, 'utf8'),
      filename: `mimkat-${type}-report.csv`,
    };
  }

  async exportXlsx(type: string): Promise<{ content: Buffer; filename: string }> {
    const report = await this.getReportRows(type);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(report.title.slice(0, 30));
    sheet.columns = report.columns;
    sheet.getRow(1).font = { bold: true };
    for (const row of report.rows) {
      sheet.addRow(row);
    }
    const buffer = await workbook.xlsx.writeBuffer();
    return {
      content: Buffer.from(buffer),
      filename: `mimkat-${type}-report.xlsx`,
    };
  }
}
