import { BadRequestException } from '@nestjs/common';

import { RepairOrderStatus } from '@/generated/prisma/client';
import { ErpServiceOpsService } from '@/erp/service/service.service';

describe('ErpServiceOpsService repair order transitions', () => {
  it('blocks invalid status jump (RECEIVED -> DELIVERED)', async () => {
    const tx: any = {
      repairOrder: {
        findUnique: jest.fn().mockResolvedValue({ id: 'ro1', status: RepairOrderStatus.RECEIVED }),
      },
    };
    const prisma: any = { $transaction: jest.fn((cb: any) => cb(tx)) };
    const service = new ErpServiceOpsService(
      prisma,
      { log: jest.fn() } as any,
      { nextCode: jest.fn() } as any,
      {} as any,
    );

    await expect(
      service.transitionStatus('u1', 'ro1', { status: RepairOrderStatus.DELIVERED }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
