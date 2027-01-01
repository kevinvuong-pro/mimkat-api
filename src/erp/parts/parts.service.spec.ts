import { ConflictException } from '@nestjs/common';

import { ErpPartsService } from '@/erp/parts/parts.service';
import { PartTransactionType } from '@/generated/prisma/client';

describe('ErpPartsService stock rules', () => {
  it('prevents negative stock when deducting more than available', async () => {
    const tx: any = {
      partInventoryTransaction: { create: jest.fn() },
      sparePartStock: { findUnique: jest.fn().mockResolvedValue({ quantity: 2 }) },
      sparePart: { findUnique: jest.fn().mockResolvedValue({ id: 'p1', sku: 'PT-OIL' }) },
    };
    const prisma: any = { $transaction: jest.fn((cb: any) => cb(tx)) };
    const service = new ErpPartsService(
      prisma,
      { log: jest.fn() } as any,
      { nextCode: jest.fn() } as any,
    );

    await expect(
      service.deductStock('u1', {
        quantity: 5,
        partId: 'p1',
        warehouseId: 'w1',
        type: PartTransactionType.REPAIR_CONSUMPTION,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
