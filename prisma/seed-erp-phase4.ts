import 'dotenv/config';
import * as crypto from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';

import {
  PrismaClient,
  RepairOrderStatus,
  PartTransactionType,
  RepairOrderItemType,
  ServiceAppointmentStatus,
} from '../src/generated/prisma/client.js';

function uuid(ns: string, key: string): string {
  const hash = crypto.createHash('sha256').update(`mimkat-erp-p4:${ns}:${key}`).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `4${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

  try {
    const [whParts, customers, suppliers] = await Promise.all([
      prisma.warehouse.findUnique({ where: { code: 'KHO-PHU-TUNG' } }),
      prisma.customer.findMany({ orderBy: { customerCode: 'asc' } }),
      prisma.supplier.findMany({ where: { type: 'SPARE_PARTS' } }),
    ]);

    if (!whParts || !customers.length) {
      throw new Error('Please run seed-erp.ts first');
    }

    const catOil = await prisma.partCategory.upsert({
      update: {},
      where: { code: 'DAU-LOC' },
      create: { code: 'DAU-LOC', name: 'Dầu nhớt & Lọc', id: uuid('cat', 'DAU-LOC') },
    });
    const catBrake = await prisma.partCategory.upsert({
      update: {},
      where: { code: 'PHANH' },
      create: { code: 'PHANH', name: 'Hệ thống phanh', id: uuid('cat', 'PHANH') },
    });

    const partsData = [
      {
        min: 10,
        qty: 35,
        unit: 'Can',
        cost: 620_000,
        cat: catOil.id,
        price: 890_000,
        sku: 'PT-OIL-5W30',
        name: 'Dầu động cơ Castrol Magnatec 5W-30 (4L)',
      },
      {
        min: 15,
        qty: 42,
        unit: 'Cái',
        cost: 110_000,
        cat: catOil.id,
        price: 185_000,
        sku: 'PT-FIL-OIL',
        name: 'Lọc dầu động cơ Toyota chính hãng',
      },
      {
        qty: 8,
        min: 10,
        unit: 'Cái',
        cost: 180_000,
        cat: catOil.id,
        price: 290_000,
        sku: 'PT-FIL-AIR',
        name: 'Lọc gió động cơ Denso',
      },
      {
        min: 5,
        qty: 14,
        unit: 'Bộ',
        cost: 950_000,
        cat: catBrake.id,
        price: 1_450_000,
        sku: 'PT-BRK-FRT',
        name: 'Bộ má phanh trước chính hãng',
      },
      {
        min: 8,
        qty: 3,
        unit: 'Cặp',
        cost: 220_000,
        cat: catOil.id,
        price: 380_000,
        sku: 'PT-WIPER-24',
        name: 'Lưỡi gạt mưa silicone 24 inch',
      },
    ];

    const createdParts = new Map<string, string>();
    for (const p of partsData) {
      const part = await prisma.sparePart.upsert({
        update: {},
        where: { sku: p.sku },
        create: {
          sku: p.sku,
          name: p.name,
          unit: p.unit,
          categoryId: p.cat,
          costPrice: p.cost,
          unitPrice: p.price,
          minStockLevel: p.min,
          id: uuid('part', p.sku),
          supplierId: suppliers[0]?.id ?? null,
        },
      });
      createdParts.set(p.sku, part.id);

      await prisma.sparePartStock.upsert({
        update: {},
        where: { partId_warehouseId: { partId: part.id, warehouseId: whParts.id } },
        create: {
          partId: part.id,
          quantity: p.qty,
          warehouseId: whParts.id,
          id: uuid('stock', p.sku),
        },
      });

      await prisma.partInventoryTransaction.upsert({
        update: {},
        where: { transactionCode: `PTX-INIT-${p.sku}` },
        create: {
          partId: part.id,
          balanceAfter: p.qty,
          quantityDelta: p.qty,
          id: uuid('ptx', p.sku),
          warehouseId: whParts.id,
          type: PartTransactionType.RECEIPT,
          note: 'Tồn kho đầu kỳ phụ tùng mẫu',
          transactionCode: `PTX-INIT-${p.sku}`,
        },
      });
    }

    await prisma.serviceAppointment.upsert({
      update: {},
      where: { appointmentCode: 'LHD-2027-0001' },
      create: {
        plateNumber: '51K-123.45',
        customerId: customers[0].id,
        appointmentCode: 'LHD-2027-0001',
        id: uuid('appt', 'LHD-2027-0001'),
        vehicleInfo: 'Toyota Corolla Cross 1.8V',
        serviceType: 'Bảo dưỡng định kỳ 20.000 km',
        status: ServiceAppointmentStatus.SCHEDULED,
        scheduledAt: new Date(Date.now() + 2 * 86400_000),
      },
    });

    await prisma.repairOrder.upsert({
      update: {},
      where: { orderCode: 'RO-2027-0001' },
      create: {
        paidAmount: 0,
        mileageKm: 15200,
        laborTotal: 450_000,
        partsTotal: 1_075_000,
        totalAmount: 1_525_000,
        orderCode: 'RO-2027-0001',
        plateNumber: '30H-888.99',
        remainingAmount: 1_525_000,
        id: uuid('ro', 'RO-2027-0001'),
        status: RepairOrderStatus.IN_PROGRESS,
        vehicleInfo: 'Mazda CX-5 2.0 Premium',
        customerId: customers[1]?.id ?? customers[0].id,
        complaint: 'Bảo dưỡng định kỳ 15.000 km và thay dầu máy',
        items: {
          create: [
            {
              quantity: 1,
              lineTotal: 450_000,
              unitPrice: 450_000,
              id: uuid('roi', '1'),
              type: RepairOrderItemType.LABOR,
              description: 'Công bảo dưỡng định kỳ cấp 15.000 km',
            },
            {
              quantity: 1,
              lineTotal: 890_000,
              unitPrice: 890_000,
              id: uuid('roi', '2'),
              type: RepairOrderItemType.PART,
              partId: createdParts.get('PT-OIL-5W30') ?? null,
              description: 'Dầu động cơ Castrol Magnatec 5W-30 (4L)',
            },
            {
              quantity: 1,
              lineTotal: 185_000,
              unitPrice: 185_000,
              id: uuid('roi', '3'),
              type: RepairOrderItemType.PART,
              partId: createdParts.get('PT-FIL-OIL') ?? null,
              description: 'Lọc dầu động cơ Toyota chính hãng',
            },
          ],
        },
      },
    });

    const p4Sequences = [
      { value: 1, year: 2027, prefix: 'LHD' },
      { value: 1, year: 2027, prefix: 'RO' },
    ];
    for (const seq of p4Sequences) {
      const existing = await prisma.documentSequence.findUnique({
        where: { prefix_year: { year: seq.year, prefix: seq.prefix } },
      });
      if (!existing) {
        await prisma.documentSequence.create({
          data: { year: seq.year, prefix: seq.prefix, currentValue: seq.value },
        });
      } else if (existing.currentValue < seq.value) {
        await prisma.documentSequence.update({
          data: { currentValue: seq.value },
          where: { prefix_year: { year: seq.year, prefix: seq.prefix } },
        });
      }
    }

    console.warn('ERP Phase 4 seed completed successfully!');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('ERP Phase 4 seed failed:', err);
  process.exit(1);
});
