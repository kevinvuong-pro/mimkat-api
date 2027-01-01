import { ConflictException, BadRequestException } from '@nestjs/common';

import { VehicleStatus } from '@/generated/prisma/client';
import { ErpInventoryService } from '@/erp/inventory/inventory.service';

describe('ErpInventoryService business rules', () => {
  const makeMocks = () => {
    const tx: any = {
      warehouse: { findUnique: jest.fn() },
      vehicleVersion: { findUnique: jest.fn() },
      vehicleInventoryTransaction: { create: jest.fn() },
      vehicleUnit: { create: jest.fn(), update: jest.fn(), findUnique: jest.fn() },
      vehicleTransfer: { create: jest.fn(), update: jest.fn(), findUnique: jest.fn() },
    };
    const prisma: any = { $transaction: jest.fn((cb: any) => cb(tx)) };
    const audit: any = { log: jest.fn() };
    const sequences: any = { nextCode: jest.fn().mockResolvedValue('GDK-2027-0001') };
    return { tx, service: new ErpInventoryService(prisma, audit, sequences) };
  };

  it('prevents duplicate VIN on vehicle receipt', async () => {
    const { tx, service } = makeMocks();
    tx.vehicleUnit.findUnique.mockResolvedValue({ id: 'existing', vin: 'DUPVIN123' });

    await expect(
      service.receiveVehicle('u1', {
        versionId: 'v1',
        vin: 'dupvin123',
        warehouseId: 'w1',
        manufactureYear: 2026,
        purchasePrice: 500_000_000,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('prevents requesting transfer to the same warehouse', async () => {
    const { tx, service } = makeMocks();
    tx.vehicleUnit.findUnique.mockResolvedValue({
      id: 'vu1',
      warehouseId: 'w1',
      status: VehicleStatus.IN_STOCK,
    });

    await expect(
      service.requestTransfer('u1', { toWarehouseId: 'w1', vehicleUnitId: 'vu1' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks status adjustment on DELIVERED vehicle', async () => {
    const { tx, service } = makeMocks();
    tx.vehicleUnit.findUnique.mockResolvedValue({
      id: 'vu1',
      status: VehicleStatus.DELIVERED,
    });

    await expect(
      service.adjustStatus('u1', 'vu1', { note: 'Test', status: VehicleStatus.IN_STOCK }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
