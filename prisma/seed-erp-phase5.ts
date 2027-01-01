import 'dotenv/config';
import * as crypto from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';

import {
  PrismaClient,
  PaymentMethod,
  FinanceCategory,
  FinanceTransactionType,
} from '../src/generated/prisma/client.js';

function uuid(key: string): string {
  const hash = crypto.createHash('sha256').update(`mimkat-erp-p5:${key}`).digest('hex');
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
    const order = await prisma.salesOrder.findUnique({ where: { orderCode: 'DH-2027-0001' } });
    if (order) {
      await prisma.financialTransaction.upsert({
        update: {},
        where: { transactionCode: 'PT-2027-0001' },
        create: {
          amount: 100_000_000,
          salesOrderId: order.id,
          id: uuid('PT-2027-0001'),
          customerId: order.customerId,
          transactionCode: 'PT-2027-0001',
          referenceCode: 'VCB-REF-20270101',
          method: PaymentMethod.BANK_TRANSFER,
          type: FinanceTransactionType.RECEIPT,
          category: FinanceCategory.VEHICLE_SALE,
          note: 'Thu tiền đặt cọc đơn hàng DH-2027-0001',
        },
      });
    }

    await prisma.financialTransaction.upsert({
      update: {},
      where: { transactionCode: 'PC-2027-0001' },
      create: {
        amount: 35_000_000,
        id: uuid('PC-2027-0001'),
        transactionCode: 'PC-2027-0001',
        referenceCode: 'EXP-RENT-012027',
        method: PaymentMethod.BANK_TRANSFER,
        type: FinanceTransactionType.PAYMENT,
        category: FinanceCategory.OPERATING_EXPENSE,
        note: 'Chi phí vận hành showroom tháng 01/2027',
      },
    });

    const p5Sequences = [
      { value: 1, year: 2027, prefix: 'PT' },
      { value: 1, year: 2027, prefix: 'PC' },
    ];
    for (const seq of p5Sequences) {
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

    console.warn('ERP Phase 5 seed completed successfully!');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('ERP Phase 5 seed failed:', err);
  process.exit(1);
});
