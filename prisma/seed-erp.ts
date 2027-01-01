import 'dotenv/config';
import * as crypto from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';

import {
  CustomerType,
  PrismaClient,
  SupplierType,
  WarehouseType,
  ApprovalModule,
  VehicleFuelType,
  VehicleColorType,
  VehicleTransmission,
} from '../src/generated/prisma/client.js';
import {
  ERP_ROLES,
  ERP_PERMISSIONS,
  ERP_ROLE_PERMISSION_MATRIX,
} from '../src/erp/common/erp-permissions.constants.js';

function erpSeedUuid(namespace: string, key: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(`mimkat-erp-seed:${namespace}:${key}`)
    .digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `4${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

export async function seedErpFoundation(prisma: PrismaClient) {
  // 1. Seed ERP Roles (preserving all existing roles)
  const roleIdByName = new Map<string, string>();
  for (const role of ERP_ROLES) {
    const saved = await prisma.role.upsert({
      where: { name: role.name },
      update: { description: role.description },
      create: {
        isSystem: false,
        name: role.name,
        description: role.description,
        id: erpSeedUuid('role', role.name),
      },
    });
    roleIdByName.set(role.name, saved.id);
  }

  // Also grab system-admin if present
  const existingRoles = await prisma.role.findMany({ select: { id: true, name: true } });
  for (const r of existingRoles) roleIdByName.set(r.name, r.id);

  // 2. Seed ERP Permissions
  const permIdByCode = new Map<string, string>();
  for (const perm of ERP_PERMISSIONS) {
    const saved = await prisma.permission.upsert({
      update: { description: perm.description },
      where: { resource_action: { action: perm.action, resource: perm.resource } },
      create: {
        action: perm.action,
        resource: perm.resource,
        description: perm.description,
        id: erpSeedUuid('perm', `${perm.resource}/${perm.action}`),
      },
    });
    permIdByCode.set(`${perm.resource}/${perm.action}`, saved.id);
  }

  const allPerms = await prisma.permission.findMany({
    select: { id: true, action: true, resource: true },
  });
  for (const p of allPerms) permIdByCode.set(`${p.resource}/${p.action}`, p.id);

  // 3. Map ERP Role Permissions
  for (const [roleName, permCodes] of Object.entries(ERP_ROLE_PERMISSION_MATRIX)) {
    const roleId = roleIdByName.get(roleName);
    if (!roleId) continue;
    for (const code of permCodes) {
      const permissionId = permIdByCode.get(code);
      if (!permissionId) continue;
      await prisma.rolePermission.upsert({
        update: {},
        create: { roleId, permissionId },
        where: { roleId_permissionId: { roleId, permissionId } },
      });
    }
  }

  // 4. Departments (Single showroom, multiple departments)
  const deptSpecs = [
    { code: 'BGD', name: 'Ban Giám Đốc', description: 'Điều hành toàn bộ hoạt động đại lý' },
    {
      code: 'KD',
      name: 'Phòng Kinh Doanh',
      description: 'Tư vấn bán hàng, CRM, báo giá và hợp đồng xe',
    },
    {
      code: 'KHO',
      name: 'Phòng Kho Vận',
      description: 'Quản lý kho xe mới, kho phụ tùng và giao nhận',
    },
    { code: 'DV', name: 'Xưởng Dịch Vụ', description: 'Bảo dưỡng, sửa chữa và hậu mãi khách hàng' },
    {
      code: 'KT',
      name: 'Phòng Kế Toán',
      description: 'Công nợ, thu chi, đối soát và báo cáo tài chính',
    },
    { code: 'MH', name: 'Phòng Mua Hàng', description: 'Đặt mua xe và phụ tùng từ nhà cung cấp' },
  ];

  const deptIdByCode = new Map<string, string>();
  for (const d of deptSpecs) {
    const saved = await prisma.department.upsert({
      where: { code: d.code },
      update: { name: d.name, description: d.description },
      create: {
        code: d.code,
        name: d.name,
        description: d.description,
        id: erpSeedUuid('dept', d.code),
      },
    });
    deptIdByCode.set(d.code, saved.id);
  }

  // 5. Link existing seeded staff users to EmployeeProfiles & ERP roles
  const staffAssignments = [
    {
      dept: 'BGD',
      code: 'NV-2027-0001',
      pos: 'Giám đốc đại lý',
      role: 'general-manager',
      email: 'minh.nguyen@mimkat.dev',
    },
    {
      dept: 'KD',
      code: 'NV-2027-0002',
      role: 'sales-manager',
      email: 'huyle@mimkat.dev',
      pos: 'Trưởng phòng kinh doanh',
    },
    {
      dept: 'KD',
      code: 'NV-2027-0002',
      role: 'sales-manager',
      email: 'huy.le@mimkat.dev',
      pos: 'Trưởng phòng kinh doanh',
    },
    {
      dept: 'KD',
      code: 'NV-2027-0003',
      pos: 'Tư vấn bán hàng',
      role: 'sales-consultant',
      email: 'anh.pham@mimkat.dev',
    },
    {
      dept: 'KD',
      code: 'NV-2027-0004',
      pos: 'Tư vấn bán hàng',
      role: 'sales-consultant',
      email: 'duy.do@mimkat.dev',
    },
    {
      dept: 'KHO',
      pos: 'Trưởng kho',
      code: 'NV-2027-0005',
      role: 'warehouse-manager',
      email: 'tuan.hoang@mimkat.dev',
    },
    {
      dept: 'KHO',
      code: 'NV-2027-0006',
      pos: 'Nhân viên kho',
      role: 'warehouse-staff',
      email: 'khoa.ngo@mimkat.dev',
    },
    {
      dept: 'DV',
      code: 'NV-2027-0007',
      role: 'service-manager',
      email: 'thao.vu@mimkat.dev',
      pos: 'Trưởng xưởng dịch vụ',
    },
    {
      dept: 'DV',
      code: 'NV-2027-0008',
      pos: 'Cố vấn dịch vụ',
      role: 'service-advisor',
      email: 'ngoc.ho@mimkat.dev',
    },
    {
      dept: 'DV',
      role: 'technician',
      code: 'NV-2027-0009',
      pos: 'Kỹ thuật viên',
      email: 'phuc.ly@mimkat.dev',
    },
    {
      dept: 'KT',
      role: 'accountant',
      code: 'NV-2027-0010',
      pos: 'Kế toán trưởng',
      email: 'nam.dang@mimkat.dev',
    },
    {
      dept: 'MH',
      code: 'NV-2027-0011',
      pos: 'Nhân viên mua hàng',
      role: 'procurement-staff',
      email: 'vy.bui@mimkat.dev',
    },
  ];

  const userByEmail = new Map<string, string>();
  const users = await prisma.user.findMany({
    select: { id: true, email: true },
    where: { email: { in: staffAssignments.map((s) => s.email) } },
  });
  for (const u of users) userByEmail.set(u.email, u.id);

  for (const s of staffAssignments) {
    const userId = userByEmail.get(s.email);
    if (!userId) continue;

    await prisma.employeeProfile.upsert({
      where: { userId },
      update: {
        position: s.pos,
        departmentId: deptIdByCode.get(s.dept) ?? null,
      },
      create: {
        userId,
        position: s.pos,
        employeeCode: s.code,
        id: erpSeedUuid('emp', s.code),
        hireDate: new Date('2025-03-01'),
        departmentId: deptIdByCode.get(s.dept) ?? null,
      },
    });

    const roleId = roleIdByName.get(s.role);
    if (roleId) {
      await prisma.userRole.upsert({
        update: {},
        create: { roleId, userId },
        where: { userId_roleId: { roleId, userId } },
      });
    }
  }

  // Set department managers
  const gmId = userByEmail.get('minh.nguyen@mimkat.dev');
  const salesMgrId = userByEmail.get('huy.le@mimkat.dev');
  const whMgrId = userByEmail.get('tuan.hoang@mimkat.dev');
  const svcMgrId = userByEmail.get('thao.vu@mimkat.dev');
  const accId = userByEmail.get('nam.dang@mimkat.dev');
  const procId = userByEmail.get('vy.bui@mimkat.dev');
  const consultantId = userByEmail.get('anh.pham@mimkat.dev') ?? salesMgrId ?? gmId;

  if (gmId) await prisma.department.update({ where: { code: 'BGD' }, data: { managerId: gmId } });
  if (salesMgrId)
    await prisma.department.update({ where: { code: 'KD' }, data: { managerId: salesMgrId } });
  if (whMgrId)
    await prisma.department.update({ where: { code: 'KHO' }, data: { managerId: whMgrId } });
  if (svcMgrId)
    await prisma.department.update({ where: { code: 'DV' }, data: { managerId: svcMgrId } });
  if (accId) await prisma.department.update({ where: { code: 'KT' }, data: { managerId: accId } });
  if (procId)
    await prisma.department.update({ where: { code: 'MH' }, data: { managerId: procId } });

  // 6. Approval Rules
  const approvalRules = [
    {
      thresholdPercent: 3,
      thresholdAmount: null,
      code: 'SALES_DISCOUNT_L1',
      requiredRoleName: 'sales-manager',
      module: ApprovalModule.SALES_DISCOUNT,
      name: 'Duyệt chiết khấu bán xe cấp 1 (trên 3%)',
      description: 'Báo giá có mức chiết khấu > 3% phải được Trưởng phòng kinh doanh duyệt',
    },
    {
      thresholdPercent: 7,
      thresholdAmount: null,
      code: 'SALES_DISCOUNT_L2',
      requiredRoleName: 'general-manager',
      module: ApprovalModule.SALES_DISCOUNT,
      name: 'Duyệt chiết khấu bán xe cấp 2 (trên 7%)',
      description: 'Báo giá có mức chiết khấu > 7% phải được Giám đốc đại lý duyệt',
    },
    {
      code: 'PO_HIGH_VALUE',
      thresholdPercent: null,
      thresholdAmount: 2_000_000_000,
      requiredRoleName: 'general-manager',
      module: ApprovalModule.PURCHASE_ORDER,
      name: 'Duyệt đơn mua hàng giá trị lớn (trên 2 tỷ VND)',
      description: 'Đơn đặt mua xe/phụ tùng trên 2 tỷ đồng cần Giám đốc phê duyệt',
    },
    {
      thresholdAmount: 0,
      thresholdPercent: null,
      code: 'INVENTORY_ADJUST',
      name: 'Duyệt điều chỉnh tồn kho',
      requiredRoleName: 'warehouse-manager',
      module: ApprovalModule.INVENTORY_ADJUSTMENT,
      description: 'Mọi điều chỉnh kiểm kê kho phải do Trưởng kho phê duyệt',
    },
  ];

  for (const r of approvalRules) {
    await prisma.approvalRule.upsert({
      where: { code: r.code },
      create: { id: erpSeedUuid('approval', r.code), ...r },
      update: {
        name: r.name,
        thresholdAmount: r.thresholdAmount,
        thresholdPercent: r.thresholdPercent,
      },
    });
  }

  // 7. Vehicle Colors
  const colors = [
    {
      code: 'EXT-WHITE',
      hexCode: '#F5F5F0',
      name: 'Trắng Ngọc Trai',
      type: VehicleColorType.EXTERIOR,
    },
    { code: 'EXT-BLACK', name: 'Đen Tuyền', hexCode: '#141414', type: VehicleColorType.EXTERIOR },
    {
      code: 'EXT-SILVER',
      hexCode: '#C0C5CE',
      name: 'Bạc Ánh Kim',
      type: VehicleColorType.EXTERIOR,
    },
    { code: 'EXT-RED', name: 'Đỏ Pha Lê', hexCode: '#A31621', type: VehicleColorType.EXTERIOR },
    {
      code: 'EXT-BLUE',
      hexCode: '#1D3557',
      name: 'Xanh Dương Đậm',
      type: VehicleColorType.EXTERIOR,
    },
    { code: 'EXT-GREY', name: 'Xám Titan', hexCode: '#5C677D', type: VehicleColorType.EXTERIOR },
    { name: 'Da Đen', code: 'INT-BLACK', hexCode: '#1E1E1E', type: VehicleColorType.INTERIOR },
    { name: 'Da Kem', code: 'INT-BEIGE', hexCode: '#D9CBB5', type: VehicleColorType.INTERIOR },
    {
      code: 'INT-BROWN',
      hexCode: '#6E473B',
      name: 'Da Nâu Cognac',
      type: VehicleColorType.INTERIOR,
    },
  ];
  const colorIdByCode = new Map<string, string>();
  for (const c of colors) {
    const saved = await prisma.vehicleColor.upsert({
      where: { code: c.code },
      update: { name: c.name, hexCode: c.hexCode },
      create: { id: erpSeedUuid('color', c.code), ...c },
    });
    colorIdByCode.set(c.code, saved.id);
  }

  // 8. Real Vehicle Brands in Vietnam
  const brands = [
    { code: 'TOYOTA', name: 'Toyota', country: 'Nhật Bản' },
    { code: 'HYUNDAI', name: 'Hyundai', country: 'Hàn Quốc' },
    { code: 'VINFAST', name: 'VinFast', country: 'Việt Nam' },
    { code: 'MAZDA', name: 'Mazda', country: 'Nhật Bản' },
    { code: 'KIA', name: 'Kia', country: 'Hàn Quốc' },
    { code: 'HONDA', name: 'Honda', country: 'Nhật Bản' },
    { code: 'FORD', name: 'Ford', country: 'Hoa Kỳ' },
  ];
  const brandIdByCode = new Map<string, string>();
  for (const b of brands) {
    const saved = await prisma.vehicleBrand.upsert({
      where: { code: b.code },
      update: { name: b.name, country: b.country },
      create: { id: erpSeedUuid('brand', b.code), ...b },
    });
    brandIdByCode.set(b.code, saved.id);
  }

  // 9. Vehicle Models, Generations & Versions
  const catalogSpecs = [
    {
      name: 'Vios',
      brand: 'TOYOTA',
      code: 'TOY-VIOS',
      segment: 'Sedan hạng B',
      gen: { yearFrom: 2023, name: 'Thế hệ 4 Facelift' },
      versions: [
        {
          hp: 106,
          cc: 1496,
          seats: 5,
          drv: 'FWD',
          year: 2026,
          name: '1.5E MT',
          list: 458_000_000,
          promo: 445_000_000,
          code: 'TOY-VIOS-15E-MT',
          engine: '1.5L Dual VVT-i',
          trans: VehicleTransmission.MT,
          fuel: VehicleFuelType.GASOLINE,
        },
        {
          hp: 106,
          cc: 1496,
          seats: 5,
          drv: 'FWD',
          year: 2026,
          name: '1.5G CVT',
          list: 545_000_000,
          promo: 529_000_000,
          code: 'TOY-VIOS-15G-CVT',
          engine: '1.5L Dual VVT-i',
          fuel: VehicleFuelType.GASOLINE,
          trans: VehicleTransmission.CVT,
        },
      ],
    },
    {
      brand: 'TOYOTA',
      code: 'TOY-CCROSS',
      name: 'Corolla Cross',
      segment: 'SUV hạng B+',
      gen: { yearFrom: 2024, name: 'Thế hệ 1 Facelift' },
      versions: [
        {
          hp: 138,
          cc: 1798,
          seats: 5,
          drv: 'FWD',
          year: 2026,
          promo: null,
          name: '1.8V',
          list: 820_000_000,
          engine: '1.8L 2ZR-FE',
          code: 'TOY-CCROSS-18V',
          fuel: VehicleFuelType.GASOLINE,
          trans: VehicleTransmission.CVT,
        },
        {
          hp: 122,
          cc: 1798,
          seats: 5,
          drv: 'FWD',
          year: 2026,
          name: '1.8HEV',
          list: 905_000_000,
          promo: 889_000_000,
          engine: '1.8L Hybrid',
          code: 'TOY-CCROSS-18HEV',
          fuel: VehicleFuelType.HYBRID,
          trans: VehicleTransmission.CVT,
        },
      ],
    },
    {
      name: 'Accent',
      brand: 'HYUNDAI',
      code: 'HYU-ACCENT',
      segment: 'Sedan hạng B',
      gen: { yearFrom: 2024, name: 'Thế hệ 6' },
      versions: [
        {
          hp: 113,
          cc: 1497,
          seats: 5,
          drv: 'FWD',
          year: 2026,
          list: 529_000_000,
          promo: 515_000_000,
          code: 'HYU-ACCENT-15AT',
          name: '1.5 AT Đặc biệt',
          engine: 'Smartstream G1.5',
          fuel: VehicleFuelType.GASOLINE,
          trans: VehicleTransmission.CVT,
        },
      ],
    },
    {
      brand: 'HYUNDAI',
      name: 'Santa Fe',
      code: 'HYU-SANTAFE',
      segment: 'SUV hạng D',
      gen: { yearFrom: 2024, name: 'Thế hệ 5' },
      versions: [
        {
          hp: 277,
          cc: 2497,
          seats: 7,
          drv: 'AWD',
          year: 2026,
          list: 1_365_000_000,
          promo: 1_335_000_000,
          code: 'HYU-SANTAFE-PRES',
          name: '2.5 Turbo Calligraphy',
          fuel: VehicleFuelType.GASOLINE,
          trans: VehicleTransmission.DCT,
          engine: 'Smartstream G2.5 T-GDi',
        },
      ],
    },
    {
      name: 'VF 5',
      code: 'VF-VF5',
      brand: 'VINFAST',
      segment: 'SUV điện hạng A',
      gen: { yearFrom: 2023, name: 'Thế hệ 1' },
      versions: [
        {
          cc: 0,
          hp: 134,
          seats: 5,
          drv: 'FWD',
          year: 2026,
          list: 548_000_000,
          promo: 529_000_000,
          code: 'VF-VF5-PLUS',
          name: 'Plus (kèm pin)',
          engine: 'Động cơ điện 100kW',
          fuel: VehicleFuelType.ELECTRIC,
          trans: VehicleTransmission.SINGLE_SPEED,
        },
      ],
    },
    {
      name: 'VF 8',
      code: 'VF-VF8',
      brand: 'VINFAST',
      segment: 'SUV điện hạng D',
      gen: { yearFrom: 2024, name: 'Thế hệ 1 Lux' },
      versions: [
        {
          cc: 0,
          hp: 402,
          seats: 5,
          drv: 'AWD',
          year: 2026,
          list: 1_359_000_000,
          promo: 1_299_000_000,
          code: 'VF-VF8-LUXPLUS',
          engine: 'Dual Motor 300kW',
          name: 'Lux Plus (kèm pin)',
          fuel: VehicleFuelType.ELECTRIC,
          trans: VehicleTransmission.SINGLE_SPEED,
        },
      ],
    },
    {
      name: 'CX-5',
      brand: 'MAZDA',
      code: 'MAZ-CX5',
      segment: 'SUV hạng C',
      gen: { yearFrom: 2023, name: 'Thế hệ 2 Facelift' },
      versions: [
        {
          hp: 154,
          cc: 1998,
          seats: 5,
          drv: 'FWD',
          year: 2026,
          list: 749_000_000,
          name: '2.0 Deluxe',
          promo: 729_000_000,
          code: 'MAZ-CX5-20DEL',
          engine: 'SkyActiv-G 2.0',
          trans: VehicleTransmission.AT,
          fuel: VehicleFuelType.GASOLINE,
        },
        {
          hp: 154,
          cc: 1998,
          seats: 5,
          drv: 'FWD',
          year: 2026,
          promo: null,
          list: 829_000_000,
          name: '2.0 Premium',
          code: 'MAZ-CX5-20PRE',
          engine: 'SkyActiv-G 2.0',
          trans: VehicleTransmission.AT,
          fuel: VehicleFuelType.GASOLINE,
        },
      ],
    },
    {
      name: 'CR-V',
      brand: 'HONDA',
      code: 'HON-CRV',
      segment: 'SUV hạng C',
      gen: { yearFrom: 2023, name: 'Thế hệ 6' },
      versions: [
        {
          hp: 204,
          cc: 1993,
          seats: 5,
          drv: 'FWD',
          year: 2026,
          name: 'e:HEV RS',
          code: 'HON-CRV-ERS',
          list: 1_259_000_000,
          promo: 1_229_000_000,
          engine: '2.0L Hybrid e:HEV',
          fuel: VehicleFuelType.HYBRID,
          trans: VehicleTransmission.CVT,
        },
      ],
    },
    {
      brand: 'FORD',
      name: 'Everest',
      code: 'FOR-EVEREST',
      segment: 'SUV hạng D',
      gen: { yearFrom: 2022, name: 'Thế hệ mới' },
      versions: [
        {
          hp: 207,
          cc: 1996,
          seats: 7,
          drv: '4WD',
          year: 2026,
          promo: null,
          list: 1_468_000_000,
          code: 'FOR-EVR-TITAN',
          name: 'Titanium+ 4x4',
          fuel: VehicleFuelType.DIESEL,
          trans: VehicleTransmission.AT,
          engine: '2.0L Bi-Turbo Diesel',
        },
      ],
    },
    {
      brand: 'KIA',
      name: 'Carnival',
      code: 'KIA-CARNIVAL',
      segment: 'MPV cỡ lớn',
      gen: { yearFrom: 2024, name: 'Thế hệ 4 Facelift' },
      versions: [
        {
          hp: 199,
          cc: 2151,
          seats: 7,
          drv: 'FWD',
          year: 2026,
          list: 1_589_000_000,
          promo: 1_549_000_000,
          code: 'KIA-CRN-22SIG',
          name: '2.2D Signature 7S',
          engine: 'Smartstream D2.2',
          fuel: VehicleFuelType.DIESEL,
          trans: VehicleTransmission.AT,
        },
      ],
    },
  ];

  const defaultExtColorIds = ['EXT-WHITE', 'EXT-BLACK', 'EXT-SILVER', 'EXT-RED']
    .map((c) => colorIdByCode.get(c))
    .filter((v): v is string => Boolean(v));

  for (const m of catalogSpecs) {
    const brandId = brandIdByCode.get(m.brand);
    if (!brandId) continue;

    const model = await prisma.vehicleModel.upsert({
      where: { code: m.code },
      update: { name: m.name, segment: m.segment },
      create: {
        brandId,
        code: m.code,
        name: m.name,
        segment: m.segment,
        id: erpSeedUuid('model', m.code),
      },
    });

    const gen = await prisma.vehicleGeneration.upsert({
      update: {},
      where: { modelId_name: { name: m.gen.name, modelId: model.id } },
      create: {
        name: m.gen.name,
        modelId: model.id,
        yearFrom: m.gen.yearFrom,
        id: erpSeedUuid('gen', `${m.code}:${m.gen.name}`),
      },
    });

    for (const v of m.versions) {
      const version = await prisma.vehicleVersion.upsert({
        where: { code: v.code },
        update: { listPrice: v.list, promoPrice: v.promo },
        create: {
          code: v.code,
          name: v.name,
          seats: v.seats,
          fuelType: v.fuel,
          horsepower: v.hp,
          drivetrain: v.drv,
          listPrice: v.list,
          modelId: model.id,
          modelYear: v.year,
          promoPrice: v.promo,
          displacementCc: v.cc,
          engineSpec: v.engine,
          generationId: gen.id,
          transmission: v.trans,
          id: erpSeedUuid('ver', v.code),
          standardEquipment: [
            'Cân bằng điện tử ESC',
            'Camera lùi',
            'Màn hình giải trí Apple CarPlay/Android Auto',
            'Cảm biến áp suất lốp',
          ],
        },
      });

      for (const colorId of defaultExtColorIds) {
        await prisma.vehicleVersionColor.upsert({
          update: {},
          create: { colorId, priceDelta: 0, versionId: version.id },
          where: { versionId_colorId: { colorId, versionId: version.id } },
        });
      }
    }
  }

  // 10. Accessories
  const accessories = [
    {
      code: 'PK-FILM-3M',
      costPrice: 7_500_000,
      unitPrice: 12_500_000,
      category: 'Ngoại thất',
      name: 'Phim cách nhiệt 3M Crystalline',
    },
    {
      code: 'PK-CAM-360',
      category: 'An toàn',
      costPrice: 9_200_000,
      unitPrice: 15_000_000,
      name: 'Camera 360 độ toàn cảnh',
    },
    {
      code: 'PK-FLOOR-5D',
      category: 'Nội thất',
      costPrice: 1_800_000,
      unitPrice: 3_200_000,
      name: 'Thảm lót sàn 5D cao cấp',
    },
    {
      code: 'PK-DASHCAM',
      category: 'An toàn',
      costPrice: 3_400_000,
      unitPrice: 5_500_000,
      name: 'Camera hành trình trước sau 4K',
    },
    {
      category: 'Bảo vệ',
      code: 'PK-CERAMIC',
      costPrice: 4_200_000,
      unitPrice: 8_900_000,
      name: 'Phủ Ceramic bảo vệ sơn 9H',
    },
    {
      category: 'Bảo vệ',
      costPrice: 2_300_000,
      unitPrice: 4_500_000,
      code: 'PK-COAT-UNDER',
      name: 'Phủ gầm chống rỉ',
    },
  ];
  for (const a of accessories) {
    await prisma.accessory.upsert({
      where: { code: a.code },
      create: { id: erpSeedUuid('acc', a.code), ...a },
      update: { costPrice: a.costPrice, unitPrice: a.unitPrice },
    });
  }

  // 11. Customer Segments & Customers
  const segments = [
    {
      code: 'RETAIL',
      discountPercent: 0,
      name: 'Khách hàng cá nhân',
      description: 'Mua xe sử dụng gia đình',
    },
    {
      code: 'VIP',
      discountPercent: 2,
      name: 'Khách hàng VIP',
      description: 'Khách hàng thân thiết / mua lại lần 2+',
    },
    { code: 'CORP', discountPercent: 3, name: 'Doanh nghiệp', description: 'Công ty mua 1-4 xe' },
    {
      code: 'FLEET',
      discountPercent: 5,
      name: 'Khách hàng đội xe (Fleet)',
      description: 'Mua số lượng lớn từ 5 xe trở lên',
    },
  ];
  const segIdByCode = new Map<string, string>();
  for (const s of segments) {
    const saved = await prisma.customerSegment.upsert({
      where: { code: s.code },
      create: { id: erpSeedUuid('seg', s.code), ...s },
      update: { name: s.name, discountPercent: s.discountPercent },
    });
    segIdByCode.set(s.code, saved.id);
  }

  const customers = [
    {
      seg: 'RETAIL',
      phone: '0903111222',
      code: 'KH-2027-0001',
      fullName: 'Nguyễn Văn An',
      province: 'TP. Hồ Chí Minh',
      type: CustomerType.INDIVIDUAL,
      email: 'vanan.nguyen@gmail.com',
    },
    {
      seg: 'VIP',
      province: 'Hà Nội',
      phone: '0918222333',
      code: 'KH-2027-0002',
      type: CustomerType.INDIVIDUAL,
      fullName: 'Trần Thị Bích Ngọc',
      email: 'bichngoc.tran@gmail.com',
    },
    {
      seg: 'FLEET',
      phone: '0909333444',
      code: 'KH-2027-0003',
      taxCode: '0314567890',
      fullName: 'Lê Minh Khôi',
      province: 'TP. Hồ Chí Minh',
      type: CustomerType.CORPORATE,
      email: 'khoi@saoviettransport.vn',
      companyName: 'Công ty TNHH Vận Tải Sao Việt',
    },
    {
      seg: 'RETAIL',
      phone: '0987444555',
      province: 'Đà Nẵng',
      code: 'KH-2027-0004',
      fullName: 'Phạm Hoàng Nam',
      type: CustomerType.INDIVIDUAL,
      email: 'hoangnam.pham@gmail.com',
    },
    {
      seg: 'CORP',
      phone: '0938555666',
      code: 'KH-2027-0005',
      province: 'Khánh Hòa',
      taxCode: '0409876543',
      fullName: 'Võ Thanh Hà',
      type: CustomerType.CORPORATE,
      email: 'ha.vo@bienxanhtravel.vn',
      companyName: 'Công ty CP Du Lịch Biển Xanh',
    },
  ];
  for (const c of customers) {
    await prisma.customer.upsert({
      update: {},
      where: { customerCode: c.code },
      create: {
        type: c.type,
        email: c.email,
        phone: c.phone,
        customerCode: c.code,
        fullName: c.fullName,
        province: c.province,
        taxCode: c.taxCode ?? null,
        id: erpSeedUuid('cust', c.code),
        assignedToId: consultantId ?? null,
        companyName: c.companyName ?? null,
        segmentId: segIdByCode.get(c.seg) ?? null,
      },
    });
  }

  // 12. Suppliers
  const suppliers = [
    {
      phone: '02113868100',
      code: 'NCC-2027-0001',
      province: 'Vĩnh Phúc',
      taxCode: '2500150335',
      name: 'Toyota Việt Nam (TMV)',
      contactPerson: 'Nguyễn Hữu Thắng',
      type: SupplierType.VEHICLE_DISTRIBUTOR,
      address: 'Phường Phúc Thắng, TP. Phúc Yên, Vĩnh Phúc',
    },
    {
      province: 'Hà Nội',
      phone: '02437959595',
      code: 'NCC-2027-0002',
      taxCode: '0103940595',
      contactPerson: 'Đỗ Quang Vinh',
      type: SupplierType.VEHICLE_DISTRIBUTOR,
      name: 'Hyundai Thành Công Việt Nam (HTV)',
      address: 'Tòa nhà Thành Công Tower, Dịch Vọng Hậu, Cầu Giấy, Hà Nội',
    },
    {
      province: 'Hà Nội',
      phone: '1900232389',
      code: 'NCC-2027-0003',
      taxCode: '0108926276',
      contactPerson: 'Trần Hải Yến',
      name: 'VinFast Trading & Production',
      type: SupplierType.VEHICLE_DISTRIBUTOR,
      address: 'Khu đô thị Vinhomes Riverside, Long Biên, Hà Nội',
    },
    {
      phone: '02838123456',
      code: 'NCC-2027-0004',
      taxCode: '0305112233',
      province: 'TP. Hồ Chí Minh',
      contactPerson: 'Lý Quốc Bảo',
      type: SupplierType.SPARE_PARTS,
      address: 'KCN Tân Bình, TP. Hồ Chí Minh',
      name: 'Công ty Phụ Tùng Ô Tô Denso Việt Nam',
    },
    {
      phone: '02838998877',
      code: 'NCC-2027-0005',
      taxCode: '0301223344',
      province: 'TP. Hồ Chí Minh',
      type: SupplierType.SPARE_PARTS,
      contactPerson: 'Phạm Thùy Dương',
      address: 'Quận 1, TP. Hồ Chí Minh',
      name: 'Công ty Dầu Nhớt & Vật Tư Castrol BP',
    },
  ];
  for (const s of suppliers) {
    await prisma.supplier.upsert({
      update: {},
      where: { supplierCode: s.code },
      create: {
        name: s.name,
        type: s.type,
        phone: s.phone,
        address: s.address,
        taxCode: s.taxCode,
        supplierCode: s.code,
        contactPerson: s.contactPerson,
        id: erpSeedUuid('sup', s.code),
      },
    });
  }

  // 13. Warehouses (Single showroom with 3 logical warehouses)
  const warehouses = [
    {
      capacity: 25,
      code: 'KHO-SHOWROOM',
      type: WarehouseType.VEHICLE,
      name: 'Kho Trưng Bày Showroom',
      address: 'Showroom Chính - Khu Trưng Bày Tầng 1',
    },
    {
      capacity: 120,
      code: 'KHO-XE-PHU',
      name: 'Kho Xe Bãi Lưu Trữ',
      type: WarehouseType.VEHICLE,
      address: 'Bãi xe lưu trữ - Khu Công Nghiệp gần Showroom',
    },
    {
      capacity: 5000,
      code: 'KHO-PHU-TUNG',
      name: 'Kho Phụ Tùng Dịch Vụ',
      type: WarehouseType.SPARE_PARTS,
      address: 'Xưởng Dịch Vụ - Tầng Trệt',
    },
  ];
  for (const w of warehouses) {
    await prisma.warehouse.upsert({
      where: { code: w.code },
      update: { managerId: whMgrId ?? null },
      create: {
        code: w.code,
        name: w.name,
        type: w.type,
        address: w.address,
        capacity: w.capacity,
        managerId: whMgrId ?? null,
        id: erpSeedUuid('wh', w.code),
      },
    });
  }

  // 14. Sync DocumentSequence so new API records never collide with seeded codes
  const seedSequences = [
    { value: 11, year: 2027, prefix: 'NV' },
    { value: 5, year: 2027, prefix: 'KH' },
    { value: 5, year: 2027, prefix: 'NCC' },
  ];
  for (const seq of seedSequences) {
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

  console.warn('ERP Foundation seed completed successfully!');
}

async function runDirectly() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  try {
    await seedErpFoundation(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

runDirectly().catch((error) => {
  console.error('ERP Foundation seed failed:', error);
  process.exit(1);
});
