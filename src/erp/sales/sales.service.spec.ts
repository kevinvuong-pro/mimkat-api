import { ConflictException, BadRequestException } from '@nestjs/common';

import { ErpSalesService } from '@/erp/sales/sales.service';
import { VehicleStatus, QuotationStatus, SalesOrderStatus } from '@/generated/prisma/client';

describe('ErpSalesService business rules', () => {
  const makeMocks = () => {
    const tx: any = {
      customer: { findUnique: jest.fn() },
      vehicleVersion: { findUnique: jest.fn() },
      accessory: { findMany: jest.fn().mockResolvedValue([]) },
      vehicleInventoryTransaction: {
        create: jest.fn(),
      },
      vehicleUnit: {
        update: jest.fn(),
        findUnique: jest.fn(),
      },
      approvalRule: {
        findMany: jest.fn().mockResolvedValue([{ thresholdPercent: 3 }]),
      },
      salesOrder: {
        create: jest.fn(),
        update: jest.fn(),
        findUnique: jest.fn(),
      },
      salesQuotation: {
        create: jest.fn(),
        update: jest.fn(),
        findUnique: jest.fn(),
      },
    };
    const prisma: any = {
      $transaction: jest.fn((cb: any) => cb(tx)),
    };
    const audit: any = { log: jest.fn() };
    const sequences: any = { nextCode: jest.fn().mockResolvedValue('BG-2027-0001') };
    const service = new ErpSalesService(prisma, audit, sequences);
    return { tx, audit, prisma, service, sequences };
  };

  it('marks quotation as PENDING_APPROVAL when discount exceeds configured threshold', async () => {
    const { tx, service } = makeMocks();
    tx.customer.findUnique.mockResolvedValue({ id: 'c1' });
    tx.vehicleVersion.findUnique.mockResolvedValue({
      id: 'v1',
      promoPrice: null,
      listPrice: 1_000_000_000,
    });
    tx.salesQuotation.create.mockImplementation(({ data }: any) => ({
      id: 'q1',
      ...data,
    }));

    const result = await service.createQuotation('u1', {
      versionId: 'v1',
      customerId: 'c1',
      discountPercent: 5,
    });

    expect(result.requiresApproval).toBe(true);
    expect(result.status).toBe(QuotationStatus.PENDING_APPROVAL);
    expect(result.discountAmount).toBe(50_000_000);
    expect(result.vatAmount).toBe(95_000_000);
    expect(result.totalAmount).toBe(1_045_000_000);
  });

  it('rejects reserving a vehicle that is not IN_STOCK (prevents overselling)', async () => {
    const { tx, service } = makeMocks();
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'o1',
      orderCode: 'DH-2027-0001',
      status: SalesOrderStatus.APPROVED,
    });
    tx.vehicleUnit.findUnique.mockResolvedValue({
      id: 'vu1',
      vin: 'RL4TESTVIN00001',
      status: VehicleStatus.RESERVED,
    });

    await expect(
      service.reserveVehicle('u1', 'o1', { vehicleUnitId: 'vu1' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('restores reserved vehicle back to IN_STOCK when order is cancelled', async () => {
    const { tx, service } = makeMocks();
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'o1',
      vehicleUnitId: 'vu1',
      orderCode: 'DH-2027-0001',
      status: SalesOrderStatus.RESERVED,
    });
    tx.vehicleUnit.findUnique.mockResolvedValue({
      id: 'vu1',
      warehouseId: 'w1',
      vin: 'RL4TESTVIN00001',
      status: VehicleStatus.RESERVED,
    });
    tx.salesOrder.update.mockResolvedValue({
      id: 'o1',
      paidAmount: 0,
      totalAmount: 100,
      discountAmount: 0,
      discountPercent: 0,
      remainingAmount: 100,
      status: SalesOrderStatus.CANCELLED,
    });

    await service.cancelOrder('u1', 'o1', { reason: 'Khách đổi ý' });

    expect(tx.vehicleUnit.update).toHaveBeenCalledWith({
      where: { id: 'vu1' },
      data: { reservedByOrder: null, status: VehicleStatus.IN_STOCK },
    });
    expect(tx.vehicleInventoryTransaction.create).toHaveBeenCalled();
  });

  it('blocks cancelling an already delivered order', async () => {
    const { tx, service } = makeMocks();
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'o1',
      status: SalesOrderStatus.DELIVERED,
    });

    await expect(service.cancelOrder('u1', 'o1', { reason: 'Nhầm lẫn' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
