import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';

import {
  AuditScope,
  type Prisma,
  PaymentMethod,
  SalesOrderStatus,
  RepairOrderStatus,
  FinanceTransactionType,
} from '@/generated/prisma/client';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { DocumentSequenceService } from '@/erp/common/document-sequence.service';
import { type RecordFinanceTransactionDto } from '@/erp/finance/dto/finance.dto';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { decimalToNumber, withSerializableTransaction } from '@/erp/common/erp-transaction.util';

function serializeTx<T extends { amount: Prisma.Decimal }>(t: T) {
  return { ...t, amount: decimalToNumber(t.amount) };
}

@Injectable()
export class ErpFinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequences: DocumentSequenceService,
  ) {}

  async listTransactions(
    pagination: PaginationParams,
    filters?: { method?: PaymentMethod; type?: FinanceTransactionType },
  ) {
    const where: Prisma.FinancialTransactionWhereInput = {
      ...(filters?.type ? { type: filters.type } : {}),
      ...(filters?.method ? { method: filters.method } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.financialTransaction.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.financialTransaction.count({ where }),
    ]);
    return createPaginatedData(rows.map(serializeTx), total, pagination.page, pagination.limit);
  }

  async recordTransaction(actorId: string, dto: RecordFinanceTransactionDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      let customerId = dto.customerId ?? null;
      let supplierId = dto.supplierId ?? null;

      // Reconcile Sales Order receipt
      if (dto.salesOrderId && dto.type === FinanceTransactionType.RECEIPT) {
        const order = await tx.salesOrder.findUnique({ where: { id: dto.salesOrderId } });
        if (!order) throw new NotFoundException('Không tìm thấy đơn hàng bán xe');
        if (order.status === SalesOrderStatus.CANCELLED) {
          throw new BadRequestException('Không thể thu tiền cho đơn hàng đã hủy');
        }
        const remaining = decimalToNumber(order.remainingAmount);
        if (dto.amount > remaining) {
          throw new BadRequestException(
            `Số tiền thu (${dto.amount}) vượt quá công nợ còn lại (${remaining})`,
          );
        }
        const newPaid = decimalToNumber(order.paidAmount) + dto.amount;
        const newRemaining = Math.max(0, decimalToNumber(order.totalAmount) - newPaid);
        const nextStatus =
          newRemaining === 0
            ? SalesOrderStatus.PAID
            : order.status === SalesOrderStatus.DELIVERED
              ? SalesOrderStatus.DELIVERED
              : SalesOrderStatus.PARTIALLY_PAID;

        await tx.salesOrder.update({
          where: { id: order.id },
          data: {
            status: nextStatus,
            paidAmount: newPaid,
            remainingAmount: newRemaining,
          },
        });
        customerId = order.customerId;
      }

      // Reconcile Repair Order receipt
      if (dto.repairOrderId && dto.type === FinanceTransactionType.RECEIPT) {
        const ro = await tx.repairOrder.findUnique({ where: { id: dto.repairOrderId } });
        if (!ro) throw new NotFoundException('Không tìm thấy lệnh sửa chữa');
        if (ro.status === RepairOrderStatus.CANCELLED) {
          throw new BadRequestException('Không thể thu tiền cho lệnh sửa chữa đã hủy');
        }
        const remaining = decimalToNumber(ro.remainingAmount);
        if (dto.amount > remaining) {
          throw new BadRequestException(
            `Số tiền thu (${dto.amount}) vượt quá công nợ sửa chữa còn lại (${remaining})`,
          );
        }
        const newPaid = decimalToNumber(ro.paidAmount) + dto.amount;
        const newRemaining = Math.max(0, decimalToNumber(ro.totalAmount) - newPaid);
        await tx.repairOrder.update({
          where: { id: ro.id },
          data: { paidAmount: newPaid, remainingAmount: newRemaining },
        });
        customerId = ro.customerId;
      }

      // Link Purchase Order supplier
      if (dto.purchaseOrderId) {
        const po = await tx.purchaseOrder.findUnique({ where: { id: dto.purchaseOrderId } });
        if (!po) throw new NotFoundException('Không tìm thấy đơn mua hàng');
        supplierId = po.supplierId;
      }

      const prefix = dto.type === FinanceTransactionType.RECEIPT ? 'PT' : 'PC';
      const transactionCode = await this.sequences.nextCode(prefix, tx);

      const record = await tx.financialTransaction.create({
        data: {
          customerId,
          supplierId,
          type: dto.type,
          transactionCode,
          amount: dto.amount,
          recordedById: actorId,
          category: dto.category,
          note: dto.note ?? null,
          salesOrderId: dto.salesOrderId ?? null,
          referenceCode: dto.referenceCode ?? null,
          repairOrderId: dto.repairOrderId ?? null,
          purchaseOrderId: dto.purchaseOrderId ?? null,
          method: dto.method ?? PaymentMethod.BANK_TRANSFER,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: record.id,
          scope: AuditScope.ERP,
          entityType: 'FinancialTransaction',
          metadata: { transactionCode, amount: dto.amount, category: dto.category },
          action:
            dto.type === FinanceTransactionType.RECEIPT ? 'RECEIPT_RECORDED' : 'PAYMENT_RECORDED',
        },
        tx,
      );

      return serializeTx(record);
    });
  }

  async getReceivables() {
    const [salesOrders, repairOrders] = await Promise.all([
      this.prisma.salesOrder.findMany({
        orderBy: [{ createdAt: 'desc' }],
        where: {
          remainingAmount: { gt: 0 },
          status: { not: SalesOrderStatus.CANCELLED },
        },
        include: {
          customer: { select: { id: true, phone: true, fullName: true, customerCode: true } },
        },
      }),
      this.prisma.repairOrder.findMany({
        orderBy: [{ createdAt: 'desc' }],
        where: {
          remainingAmount: { gt: 0 },
          status: { not: RepairOrderStatus.CANCELLED },
        },
        include: {
          customer: { select: { id: true, phone: true, fullName: true, customerCode: true } },
        },
      }),
    ]);

    const items = [
      ...salesOrders.map((o) => ({
        documentId: o.id,
        createdAt: o.createdAt,
        documentCode: o.orderCode,
        customerPhone: o.customer.phone,
        customerName: o.customer.fullName,
        sourceType: 'SALES_ORDER' as const,
        paidAmount: decimalToNumber(o.paidAmount),
        totalAmount: decimalToNumber(o.totalAmount),
        remainingAmount: decimalToNumber(o.remainingAmount),
      })),
      ...repairOrders.map((r) => ({
        documentId: r.id,
        createdAt: r.createdAt,
        documentCode: r.orderCode,
        customerPhone: r.customer.phone,
        customerName: r.customer.fullName,
        sourceType: 'REPAIR_ORDER' as const,
        paidAmount: decimalToNumber(r.paidAmount),
        totalAmount: decimalToNumber(r.totalAmount),
        remainingAmount: decimalToNumber(r.remainingAmount),
      })),
    ];

    const totalOutstanding = items.reduce((sum, i) => sum + i.remainingAmount, 0);
    return { items, totalOutstanding };
  }

  async getSummary() {
    const [receiptsAgg, paymentsAgg, receivables] = await Promise.all([
      this.prisma.financialTransaction.aggregate({
        _sum: { amount: true },
        where: { type: FinanceTransactionType.RECEIPT },
      }),
      this.prisma.financialTransaction.aggregate({
        _sum: { amount: true },
        where: { type: FinanceTransactionType.PAYMENT },
      }),
      this.getReceivables(),
    ]);

    const totalReceipts = decimalToNumber(receiptsAgg._sum.amount);
    const totalPayments = decimalToNumber(paymentsAgg._sum.amount);
    return {
      totalPayments,
      totalReceipts,
      netCashFlow: totalReceipts - totalPayments,
      totalReceivables: receivables.totalOutstanding,
    };
  }
}
