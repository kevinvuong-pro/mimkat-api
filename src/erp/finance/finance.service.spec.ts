import { BadRequestException } from '@nestjs/common';

import {
  FinanceCategory,
  SalesOrderStatus,
  FinanceTransactionType,
} from '@/generated/prisma/client';
import { ErpFinanceService } from '@/erp/finance/finance.service';

describe('ErpFinanceService reconciliation rules', () => {
  it('blocks overpayment exceeding remaining sales order balance', async () => {
    const tx: any = {
      salesOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'so1',
          paidAmount: 900_000_000,
          totalAmount: 1_000_000_000,
          remainingAmount: 100_000_000,
          status: SalesOrderStatus.RESERVED,
        }),
      },
    };
    const prisma: any = { $transaction: jest.fn((cb: any) => cb(tx)) };
    const service = new ErpFinanceService(
      prisma,
      { log: jest.fn() } as any,
      { nextCode: jest.fn() } as any,
    );

    await expect(
      service.recordTransaction('u1', {
        amount: 150_000_000,
        salesOrderId: 'so1',
        type: FinanceTransactionType.RECEIPT,
        category: FinanceCategory.VEHICLE_SALE,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('marks sales order as PAID when remaining balance reaches 0', async () => {
    const tx: any = {
      financialTransaction: {
        create: jest.fn().mockResolvedValue({ id: 'ft1', amount: 100_000_000 }),
      },
      salesOrder: {
        update: jest.fn(),
        findUnique: jest.fn().mockResolvedValue({
          id: 'so1',
          customerId: 'c1',
          paidAmount: 900_000_000,
          totalAmount: 1_000_000_000,
          remainingAmount: 100_000_000,
          status: SalesOrderStatus.CONTRACTED,
        }),
      },
    };
    const prisma: any = { $transaction: jest.fn((cb: any) => cb(tx)) };
    const service = new ErpFinanceService(
      prisma,
      { log: jest.fn() } as any,
      { nextCode: jest.fn().mockResolvedValue('PT-2027-0002') } as any,
    );

    await service.recordTransaction('u1', {
      amount: 100_000_000,
      salesOrderId: 'so1',
      type: FinanceTransactionType.RECEIPT,
      category: FinanceCategory.VEHICLE_SALE,
    });

    expect(tx.salesOrder.update).toHaveBeenCalledWith({
      where: { id: 'so1' },
      data: {
        remainingAmount: 0,
        paidAmount: 1_000_000_000,
        status: SalesOrderStatus.PAID,
      },
    });
  });
});
