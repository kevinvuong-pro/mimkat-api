import 'dotenv/config';
import * as crypto from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';

import {
  LeadSource,
  LeadStatus,
  PrismaClient,
  VehicleStatus,
  QuotationStatus,
  SalesOrderStatus,
  PurchaseOrderStatus,
  VehicleTransactionType,
} from '../src/generated/prisma/client.js';

function uuid(ns: string, key: string): string {
  const hash = crypto.createHash('sha256').update(`mimkat-erp-p3:${ns}:${key}`).digest('hex');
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
    const [whShowroom, whYard, versions, colors, customers, suppliers, consultant] =
      await Promise.all([
        prisma.warehouse.findUnique({ where: { code: 'KHO-SHOWROOM' } }),
        prisma.warehouse.findUnique({ where: { code: 'KHO-XE-PHU' } }),
        prisma.vehicleVersion.findMany({ orderBy: { code: 'asc' } }),
        prisma.vehicleColor.findMany({ where: { type: 'EXTERIOR' } }),
        prisma.customer.findMany({ orderBy: { customerCode: 'asc' } }),
        prisma.supplier.findMany({
          orderBy: { supplierCode: 'asc' },
          where: { type: 'VEHICLE_DISTRIBUTOR' },
        }),
        prisma.user.findUnique({ where: { email: 'anh.pham@mimkat.dev' } }),
      ]);

    if (!whShowroom || !whYard || !versions.length || !customers.length || !suppliers.length) {
      throw new Error('Please run seed-erp.ts first before running seed-erp-phase3.ts');
    }

    const colorWhite = colors.find((c) => c.code === 'EXT-WHITE')?.id ?? null;
    const colorBlack = colors.find((c) => c.code === 'EXT-BLACK')?.id ?? null;
    const colorRed = colors.find((c) => c.code === 'EXT-RED')?.id ?? null;

    const verByCode = new Map(versions.map((v) => [v.code, v]));
    const viosG = verByCode.get('TOY-VIOS-15G-CVT') ?? versions[0];
    const crossHev = verByCode.get('TOY-CCROSS-18HEV') ?? versions[0];
    const santafe = verByCode.get('HYU-SANTAFE-PRES') ?? versions[0];
    const vf8 = verByCode.get('VF-VF8-LUXPLUS') ?? versions[0];
    const cx5 = verByCode.get('MAZ-CX5-20PRE') ?? versions[0];
    const everest = verByCode.get('FOR-EVR-TITAN') ?? versions[0];

    // 1. Physical Vehicle Units (unique realistic VINs)
    const unitSpecs = [
      {
        version: viosG,
        color: colorWhite,
        cost: 492_000_000,
        wh: whShowroom.id,
        eng: '2NR-FE-1001',
        vin: 'RL4B21F30R1000001',
        status: VehicleStatus.IN_STOCK,
      },
      {
        wh: whYard.id,
        version: viosG,
        color: colorBlack,
        cost: 492_000_000,
        eng: '2NR-FE-1002',
        vin: 'RL4B21F30R1000002',
        status: VehicleStatus.IN_STOCK,
      },
      {
        color: colorWhite,
        cost: 815_000_000,
        version: crossHev,
        wh: whShowroom.id,
        eng: '2ZR-FXE-2001',
        vin: 'RL4CC8H10R2000001',
        status: VehicleStatus.RESERVED,
      },
      {
        wh: whYard.id,
        color: colorRed,
        cost: 815_000_000,
        version: crossHev,
        eng: '2ZR-FXE-2002',
        vin: 'RL4CC8H10R2000002',
        status: VehicleStatus.IN_STOCK,
      },
      {
        eng: 'G4KP-3001',
        version: santafe,
        color: colorBlack,
        wh: whShowroom.id,
        cost: 1_210_000_000,
        vin: 'RL4SF25T0R3000001',
        status: VehicleStatus.IN_STOCK,
      },
      {
        version: vf8,
        color: colorWhite,
        wh: whShowroom.id,
        cost: 1_190_000_000,
        eng: 'EV-300KW-4001',
        vin: 'RLLVF8LP0R4000001',
        status: VehicleStatus.PRE_DELIVERY,
      },
      {
        version: cx5,
        wh: whYard.id,
        eng: 'PE-5001',
        color: colorRed,
        cost: 745_000_000,
        vin: 'RL4CX5200R5000001',
        status: VehicleStatus.IN_STOCK,
      },
      {
        eng: 'YN2Q-6001',
        version: everest,
        color: colorBlack,
        wh: whShowroom.id,
        cost: 1_325_000_000,
        vin: 'RL4EVR440R6000001',
        status: VehicleStatus.IN_STOCK,
      },
    ];

    const createdUnits: { id: string; vin: string }[] = [];
    for (const u of unitSpecs) {
      const saved = await prisma.vehicleUnit.upsert({
        update: {},
        where: { vin: u.vin },
        create: {
          vin: u.vin,
          status: u.status,
          warehouseId: u.wh,
          engineNumber: u.eng,
          manufactureYear: 2026,
          purchasePrice: u.cost,
          id: uuid('unit', u.vin),
          versionId: u.version.id,
          exteriorColorId: u.color,
        },
      });
      createdUnits.push({ id: saved.id, vin: saved.vin });

      await prisma.vehicleInventoryTransaction.upsert({
        update: {},
        where: { transactionCode: `GDK-INIT-${u.vin}` },
        create: {
          fromStatus: null,
          warehouseId: u.wh,
          id: uuid('tx', u.vin),
          vehicleUnitId: saved.id,
          referenceType: 'SEED_RECEIPT',
          actorId: consultant?.id ?? null,
          toStatus: VehicleStatus.IN_STOCK,
          note: 'Nhập kho dữ liệu mẫu ban đầu',
          transactionCode: `GDK-INIT-${u.vin}`,
          type: VehicleTransactionType.RECEIPT,
        },
      });
    }

    // 2. Leads
    const leads = [
      {
        budget: 950_000_000,
        phone: '0905123001',
        code: 'LD-2027-0001',
        name: 'Nguyễn Quốc Khánh',
        source: LeadSource.SHOWROOM,
        status: LeadStatus.OPPORTUNITY,
        interest: 'Toyota Corolla Cross 1.8HEV',
      },
      {
        budget: 850_000_000,
        phone: '0916123002',
        code: 'LD-2027-0002',
        name: 'Trần Mỹ Linh',
        source: LeadSource.FACEBOOK,
        status: LeadStatus.CONTACTED,
        interest: 'Mazda CX-5 2.0 Premium',
      },
      {
        phone: '0988123003',
        code: 'LD-2027-0003',
        budget: 1_350_000_000,
        name: 'Lê Hoàng Bách',
        status: LeadStatus.NEW,
        source: LeadSource.ZALO,
        interest: 'VinFast VF 8 Lux Plus',
      },
      {
        phone: '0933123004',
        code: 'LD-2027-0004',
        budget: 1_450_000_000,
        name: 'Phạm Thúy Hằng',
        source: LeadSource.WEBSITE,
        status: LeadStatus.QUALIFIED,
        interest: 'Hyundai Santa Fe Calligraphy',
      },
    ];
    for (const l of leads) {
      await prisma.lead.upsert({
        update: {},
        where: { leadCode: l.code },
        create: {
          phone: l.phone,
          fullName: l.name,
          leadCode: l.code,
          source: l.source,
          status: l.status,
          budgetAmount: l.budget,
          id: uuid('lead', l.code),
          interestedModelText: l.interest,
          assignedToId: consultant?.id ?? null,
        },
      });
    }

    // 3. Purchase Order (Approved & Ready for receiving demo)
    await prisma.purchaseOrder.upsert({
      update: {},
      where: { orderCode: 'PO-2027-0001' },
      create: {
        totalAmount: 984_000_000,
        orderCode: 'PO-2027-0001',
        supplierId: suppliers[0].id,
        id: uuid('po', 'PO-2027-0001'),
        requestedById: consultant?.id ?? null,
        status: PurchaseOrderStatus.PURCHASE_ORDER,
        notes: 'Đơn nhập bổ sung 2 xe Toyota Vios 1.5G CVT',
        items: {
          create: [
            {
              quantity: 2,
              receivedQuantity: 0,
              versionId: viosG.id,
              unitCost: 492_000_000,
              lineTotal: 984_000_000,
              id: uuid('poi', 'PO-2027-0001-1'),
            },
          ],
        },
      },
    });

    // 4. Quotation + Sales Order
    const q1 = await prisma.salesQuotation.upsert({
      update: {},
      where: { quotationCode: 'BG-2027-0001' },
      create: {
        discountPercent: 2,
        otherFees: 22_000_000,
        vatAmount: 88_592_000,
        versionId: crossHev.id,
        requiresApproval: false,
        vehiclePrice: 889_000_000,
        discountAmount: 18_080_000,
        totalAmount: 1_086_912_000,
        customerId: customers[0].id,
        registrationFee: 90_400_000,
        accessoriesTotal: 15_000_000,
        id: uuid('q', 'BG-2027-0001'),
        quotationCode: 'BG-2027-0001',
        status: QuotationStatus.CONVERTED,
        createdById: consultant?.id ?? null,
      },
    });

    const reservedUnit = createdUnits.find((u) => u.vin === 'RL4CC8H10R2000001');
    if (reservedUnit) {
      await prisma.vehicleUnit.update({
        where: { id: reservedUnit.id },
        data: { reservedByOrder: 'DH-2027-0001' },
      });
    }
    await prisma.salesOrder.upsert({
      update: {},
      where: { orderCode: 'DH-2027-0001' },
      create: {
        discountPercent: 2,
        quotationId: q1.id,
        paidAmount: 100_000_000,
        orderCode: 'DH-2027-0001',
        discountAmount: 18_080_000,
        totalAmount: 1_086_912_000,
        customerId: customers[0].id,
        remainingAmount: 986_912_000,
        id: uuid('so', 'DH-2027-0001'),
        status: SalesOrderStatus.RESERVED,
        consultantId: consultant?.id ?? null,
        vehicleUnitId: reservedUnit?.id ?? null,
        notes: 'Khách đã đặt cọc 100 triệu đồng',
      },
    });

    // Pending approval quotation (discount 5% > 3% rule)
    await prisma.salesQuotation.upsert({
      update: {},
      where: { quotationCode: 'BG-2027-0002' },
      create: {
        discountPercent: 5,
        accessoriesTotal: 0,
        otherFees: 20_000_000,
        versionId: santafe.id,
        requiresApproval: true,
        vatAmount: 126_825_000,
        discountAmount: 66_750_000,
        totalAmount: 1_548_575_000,
        customerId: customers[1].id,
        vehiclePrice: 1_335_000_000,
        registrationFee: 133_500_000,
        id: uuid('q', 'BG-2027-0002'),
        quotationCode: 'BG-2027-0002',
        createdById: consultant?.id ?? null,
        status: QuotationStatus.PENDING_APPROVAL,
        notes: 'Khách hàng VIP đề nghị chiết khấu 5% - chờ Trưởng phòng KD duyệt',
      },
    });

    const p3Sequences = [
      { value: 4, year: 2027, prefix: 'LD' },
      { value: 1, year: 2027, prefix: 'PO' },
      { value: 2, year: 2027, prefix: 'BG' },
      { value: 1, year: 2027, prefix: 'DH' },
    ];
    for (const seq of p3Sequences) {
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

    console.warn('ERP Phase 3 seed completed successfully!');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('ERP Phase 3 seed failed:', err);
  process.exit(1);
});
