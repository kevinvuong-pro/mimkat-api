import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';

import {
  Gender,
  EventType,
  RsvpStatus,
  SiblingType,
  CalendarType,
  LivingStatus,
  PrismaClient,
  DatePrecision,
  ApprovalStatus,
  MarriageStatus,
  MediaVisibility,
  ParentChildType,
  ApprovalActionType,
  UserPersonLinkType,
  VerificationStatus,
  GenealogyVisibility,
  KinshipRuleSetScope,
} from '../src/generated/prisma/client.js';

const IDS = {
  me: '30000000-0000-4000-8000-000000000010', // Vợ 1 của cha (link sang Họ Trần)
  vo: '30000000-0000-4000-8000-000000000024', // Lê Thị Hương (link sang Họ Lê)
  cha: '30000000-0000-4000-8000-000000000009', // Đời 4
  // Marriages
  mCu: '40000000-0000-4000-8000-000000000001',

  toi: '30000000-0000-4000-8000-000000000020', // Nguyễn Minh Quân (nhân vật chính)
  // Persons — Họ Lê (Thông gia / Sui gia)
  boVo: '30000000-0000-4000-8000-000000000036',
  coUt: '30000000-0000-4000-8000-000000000014', // Em gái cha (nút lá trên cây truyền thống)

  cuBa: '30000000-0000-4000-8000-000000000003',
  // Genealogies
  gNoi: '20000000-0000-4000-8000-000000000001',
  mBac: '40000000-0000-4000-8000-000000000003',
  meVo: '30000000-0000-4000-8000-000000000037',
  anhVo: '30000000-0000-4000-8000-000000000038',

  baNoi: '30000000-0000-4000-8000-000000000005',
  chuRe: '30000000-0000-4000-8000-000000000015', // Chồng cô út
  chuUt: '30000000-0000-4000-8000-000000000012', // Em trai cha
  cuOng: '30000000-0000-4000-8000-000000000002', // Đời 2
  emGai: '30000000-0000-4000-8000-000000000021', // Em gái ruột
  // Persons — Họ Nguyễn (Bên nội, 6 đời)
  kyOng: '30000000-0000-4000-8000-000000000001', // Đời 1
  news1: '62000000-0000-4000-8000-000000000001',
  news2: '62000000-0000-4000-8000-000000000002',
  voHai: '30000000-0000-4000-8000-000000000011', // Vợ 2 của cha (đa hôn nhân)
  album1: '64000000-0000-4000-8000-000000000001',
  album2: '64000000-0000-4000-8000-000000000002',
  audit1: '51000000-0000-4000-8000-000000000001',
  bacGai: '30000000-0000-4000-8000-000000000008', // vợ bác trai
  conGai: '30000000-0000-4000-8000-000000000026',
  gNgoai: '20000000-0000-4000-8000-000000000002',
  mCauMo: '40000000-0000-4000-8000-000000000010',

  mChaMe: '40000000-0000-4000-8000-000000000004',
  mToiVo: '40000000-0000-4000-8000-000000000008',
  ongNoi: '30000000-0000-4000-8000-000000000004', // Đời 3
  thimUt: '30000000-0000-4000-8000-000000000013',
  anhTrai: '30000000-0000-4000-8000-000000000019', // Anh ruột
  bacTrai: '30000000-0000-4000-8000-000000000007', // Đời 4 (anh cha)
  baNgoai: '30000000-0000-4000-8000-000000000031',
  bChiThu: '21000000-0000-4000-8000-000000000002',

  chauNoi: '30000000-0000-4000-8000-000000000027', // Đời 7
  conCoUt: '30000000-0000-4000-8000-000000000016', // Con của cô út (test con gái có hậu duệ!)
  conNuoi: '30000000-0000-4000-8000-000000000023', // Con nuôi của cha

  // Đời 6 — Con cháu
  conTrai: '30000000-0000-4000-8000-000000000025',
  diNgoai: '30000000-0000-4000-8000-000000000034',

  emHoNoi: '30000000-0000-4000-8000-000000000018', // Con chú út
  mBoMeVo: '40000000-0000-4000-8000-000000000011',
  moNgoai: '30000000-0000-4000-8000-000000000033',
  // RuleSets
  rsNorth: '10000000-0000-4000-8000-000000000001',
  rsSouth: '10000000-0000-4000-8000-000000000003',
  // Đời 5 — Thế hệ nhân vật chính
  anhHoNoi: '30000000-0000-4000-8000-000000000017', // Con bác trai

  cauNgoai: '30000000-0000-4000-8000-000000000032',
  comment1: '63000000-0000-4000-8000-000000000001',
  comment2: '63000000-0000-4000-8000-000000000002',

  mChuThim: '40000000-0000-4000-8000-000000000006',
  mCoChuRe: '40000000-0000-4000-8000-000000000007',
  // Persons — Họ Trần (Bên ngoại)
  ongNgoai: '30000000-0000-4000-8000-000000000030',
  bChiThu2A: '21000000-0000-4000-8000-000000000003',
  bLeTruong: '21000000-0000-4000-8000-000000000005',
  emCungCha: '30000000-0000-4000-8000-000000000022', // Con vợ hai của cha (cùng cha khác mẹ)
  emHoNgoai: '30000000-0000-4000-8000-000000000035',
  gThongGia: '20000000-0000-4000-8000-000000000003',
  mChaVoHai: '40000000-0000-4000-8000-000000000005',
  mOngBaNoi: '40000000-0000-4000-8000-000000000002',
  ongChuNoi: '30000000-0000-4000-8000-000000000006',

  rsCentral: '10000000-0000-4000-8000-000000000002',
  timeline1: '60000000-0000-4000-8000-000000000001',
  timeline2: '60000000-0000-4000-8000-000000000002',
  timeline3: '60000000-0000-4000-8000-000000000003',
  // Edge-case test persons (thiếu thứ tự sinh & conflicted)
  anhChuaRo1: '30000000-0000-4000-8000-000000000028',
  anhChuaRo2: '30000000-0000-4000-8000-000000000029',
  // Branches
  bChiTruong: '21000000-0000-4000-8000-000000000001',
  eventGioTo: '61000000-0000-4000-8000-000000000001',
  eventHopHo: '61000000-0000-4000-8000-000000000002',
  mOngBaNgoai: '40000000-0000-4000-8000-000000000009',
  approvalDone: '50000000-0000-4000-8000-000000000002',
  bNgoaiTruong: '21000000-0000-4000-8000-000000000004',
  eventMungTho: '61000000-0000-4000-8000-000000000003',
  // Governance & Content
  approvalPending: '50000000-0000-4000-8000-000000000001',
  rsNguyenOverride: '10000000-0000-4000-8000-000000000004',
} as const;

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

  try {
    console.log('1/8 Seeding regional KinshipRuleSets & rules...');
    const ruleSets = [
      {
        id: IDS.rsNorth,
        isDefault: true,
        code: 'vi-north',
        region: 'Miền Bắc',
        name: 'Phổ thông Bắc Bộ',
        scope: KinshipRuleSetScope.NATIONAL_NORTH,
        description: 'Quy ước xưng hô miền Bắc: bố/mẹ, bác, chú/thím, cô/dượng, cậu/mợ, dì/dượng.',
      },
      {
        isDefault: false,
        id: IDS.rsCentral,
        code: 'vi-central',
        region: 'Miền Trung',
        name: 'Phổ thông Trung Bộ',
        scope: KinshipRuleSetScope.NATIONAL_CENTRAL,
        description: 'Quy ước xưng hô miền Trung: ba/mạ, o (cô ruột bên nội), chú/bác.',
      },
      {
        id: IDS.rsSouth,
        code: 'vi-south',
        isDefault: false,
        region: 'Miền Nam',
        name: 'Phổ thông Nam Bộ',
        scope: KinshipRuleSetScope.NATIONAL_SOUTH,
        description: 'Quy ước xưng hô miền Nam: ba/má, bác/chú/cô/dượng, cậu/mợ, dì.',
      },
    ];
    for (const rs of ruleSets) {
      await prisma.kinshipRuleSet.upsert({ create: rs, update: rs, where: { code: rs.code } });
    }

    const baseRules = [
      {
        callSelf: 'con',
        callTarget: 'bố',
        ruleKey: 'FATHER',
        generationDelta: 1,
        lineageSide: 'DIRECT',
        reverseCallSelf: 'bố',
        ruleSetId: IDS.rsNorth,
        reverseCallTarget: 'con',
        relationLabel: 'cha (bố)',
        targetGender: Gender.MALE,
        reverseRelationLabel: 'con',
      },
      {
        callSelf: 'con',
        callTarget: 'mẹ',
        ruleKey: 'MOTHER',
        generationDelta: 1,
        relationLabel: 'mẹ',
        lineageSide: 'DIRECT',
        reverseCallSelf: 'mẹ',
        ruleSetId: IDS.rsNorth,
        reverseCallTarget: 'con',
        reverseRelationLabel: 'con',
        targetGender: Gender.FEMALE,
      },
      {
        callSelf: 'cháu',
        callTarget: 'cô',
        generationDelta: 1,
        reverseCallSelf: 'cô',
        ruleSetId: IDS.rsNorth,
        lineageSide: 'PATERNAL',
        reverseCallTarget: 'cháu',
        targetGender: Gender.FEMALE,
        reverseRelationLabel: 'cháu',
        ruleKey: 'PATERNAL_AUNT_SISTER',
        relationLabel: 'cô ruột bên nội',
      },
      {
        callTarget: 'o',
        callSelf: 'cháu',
        generationDelta: 1,
        reverseCallSelf: 'o',
        lineageSide: 'PATERNAL',
        ruleSetId: IDS.rsCentral,
        reverseCallTarget: 'cháu',
        targetGender: Gender.FEMALE,
        reverseRelationLabel: 'cháu',
        relationLabel: 'o ruột bên nội',
        ruleKey: 'PATERNAL_AUNT_SISTER',
      },
      {
        callSelf: 'con',
        callTarget: 'ba',
        ruleKey: 'FATHER',
        generationDelta: 1,
        lineageSide: 'DIRECT',
        reverseCallSelf: 'ba',
        ruleSetId: IDS.rsSouth,
        reverseCallTarget: 'con',
        relationLabel: 'ba (cha)',
        targetGender: Gender.MALE,
        reverseRelationLabel: 'con',
      },
      {
        callSelf: 'con',
        callTarget: 'má',
        ruleKey: 'MOTHER',
        generationDelta: 1,
        lineageSide: 'DIRECT',
        reverseCallSelf: 'má',
        ruleSetId: IDS.rsSouth,
        relationLabel: 'má (mẹ)',
        reverseCallTarget: 'con',
        reverseRelationLabel: 'con',
        targetGender: Gender.FEMALE,
      },
    ];
    for (const r of baseRules) {
      await prisma.kinshipRule.upsert({
        create: r,
        update: r,
        where: { ruleSetId_ruleKey: { ruleKey: r.ruleKey, ruleSetId: r.ruleSetId } },
      });
    }

    console.log('2/8 Seeding 3 genealogies & recursive branches...');
    await prisma.genealogy.upsert({
      update: {},
      where: { slug: 'ho-nguyen-ben-noi' },
      create: {
        id: IDS.gNoi,
        surname: 'Nguyễn',
        originPlace: 'Nam Định',
        slug: 'ho-nguyen-ben-noi',
        defaultRuleSetId: IDS.rsNorth,
        name: 'Gia phả họ Nguyễn (Bên nội)',
        visibility: GenealogyVisibility.PRIVATE,
        description:
          'Dữ liệu mẫu 7 đời gồm đa chi nhánh, đa vợ, con nuôi, con gái có hậu duệ, thiếu thứ tự sinh và dữ liệu mâu thuẫn.',
      },
    });
    await prisma.genealogy.upsert({
      update: {},
      where: { slug: 'ho-tran-ben-ngoai' },
      create: {
        id: IDS.gNgoai,
        surname: 'Trần',
        originPlace: 'Huế',
        slug: 'ho-tran-ben-ngoai',
        defaultRuleSetId: IDS.rsCentral,
        name: 'Gia phả họ Trần (Bên ngoại)',
        visibility: GenealogyVisibility.PRIVATE,
        description:
          'Gia phả bên ngoại liên kết qua nhân vật Trần Thị Lan (Mẹ) — dùng quy tắc Trung Bộ.',
      },
    });
    await prisma.genealogy.upsert({
      update: {},
      where: { slug: 'ho-le-thong-gia' },
      create: {
        surname: 'Lê',
        id: IDS.gThongGia,
        originPlace: 'Cần Thơ',
        slug: 'ho-le-thong-gia',
        defaultRuleSetId: IDS.rsSouth,
        visibility: GenealogyVisibility.UNLISTED,
        name: 'Gia phả họ Lê (Thông gia / Sui gia)',
        description: 'Gia phả bên vợ liên kết qua Lê Thị Hương — dùng quy tắc Nam Bộ.',
      },
    });

    // Genealogy-specific rule override for Họ Nguyễn
    await prisma.kinshipRuleSet.upsert({
      update: {},
      where: { code: 'ho-nguyen-custom' },
      create: {
        genealogyId: IDS.gNoi,
        code: 'ho-nguyen-custom',
        id: IDS.rsNguyenOverride,
        parentRuleSetId: IDS.rsNorth,
        name: 'Quy ước riêng họ Nguyễn (Nam Định)',
        scope: KinshipRuleSetScope.GENEALOGY_OVERRIDE,
      },
    });

    const branches = [
      {
        code: 'CHI-1',
        orderIndex: 1,
        id: IDS.bChiTruong,
        name: 'Chi Trưởng',
        genealogyId: IDS.gNoi,
        description: 'Nhánh con bác trai',
      },
      {
        code: 'CHI-2',
        orderIndex: 2,
        id: IDS.bChiThu,
        name: 'Chi Thứ',
        genealogyId: IDS.gNoi,
        description: 'Nhánh cha và chú út',
      },
      {
        orderIndex: 3,
        code: 'CHI-2A',
        id: IDS.bChiThu2A,
        genealogyId: IDS.gNoi,
        parentBranchId: IDS.bChiThu,
        name: 'Phân nhánh 2A (Chú út)',
      },
      {
        code: 'TR-1',
        orderIndex: 1,
        id: IDS.bNgoaiTruong,
        genealogyId: IDS.gNgoai,
        name: 'Chi Ngoại Trưởng',
      },
      {
        code: 'LE-1',
        orderIndex: 1,
        id: IDS.bLeTruong,
        name: 'Chi Họ Lê',
        genealogyId: IDS.gThongGia,
      },
    ];
    for (const b of branches) {
      await prisma.branch.upsert({ create: b, update: {}, where: { id: b.id } });
    }

    console.log('3/8 Seeding 38 persons (Solar/Lunar, fuzzy dates, alive/deceased/unknown)...');
    const persons = [
      {
        deathDay: 15,
        deathMonth: 8,
        id: IDS.kyOng,
        birthYear: 1865,
        deathYear: 1938,
        gender: Gender.MALE,
        hometown: 'Nam Định',
        courtesyName: 'Cụ Kỵ Tổ',
        fullName: 'Nguyễn Công Khởi',
        birthDateText: 'Khoảng năm 1865',
        deathCalendar: CalendarType.LUNAR,
        livingStatus: LivingStatus.DECEASED,
        deathDatePrecision: DatePrecision.EXACT,
        deathDateText: '15/8 âm lịch (Mậu Dần)',
        birthDatePrecision: DatePrecision.APPROXIMATE,
      },
      {
        id: IDS.cuOng,
        birthYear: 1892,
        deathYear: 1966,
        gender: Gender.MALE,
        hometown: 'Nam Định',
        fullName: 'Nguyễn Văn Cụ',
        livingStatus: LivingStatus.DECEASED,
        birthDatePrecision: DatePrecision.YEAR,
        deathDatePrecision: DatePrecision.YEAR,
      },
      {
        id: IDS.cuBa,
        birthYear: 1896,
        deathYear: 1972,
        fullName: 'Đỗ Thị An',
        gender: Gender.FEMALE,
        birthDateText: 'Trước năm 1896',
        livingStatus: LivingStatus.DECEASED,
        deathDatePrecision: DatePrecision.YEAR,
        birthDatePrecision: DatePrecision.BEFORE,
      },
      {
        deathDay: 15,
        deathMonth: 8,
        id: IDS.ongNoi,
        birthYear: 1920,
        deathYear: 1995,
        gender: Gender.MALE,
        occupation: 'Nhà giáo',
        fullName: 'Nguyễn Văn Tổ',
        deathCalendar: CalendarType.LUNAR,
        livingStatus: LivingStatus.DECEASED,
        birthDatePrecision: DatePrecision.YEAR,
        deathDateText: '15/8 âm lịch (Ất Hợi)',
        deathDatePrecision: DatePrecision.EXACT,
      },
      {
        id: IDS.baNoi,
        birthYear: 1924,
        deathYear: 2002,
        gender: Gender.FEMALE,
        fullName: 'Phan Thị Cúc',
        livingStatus: LivingStatus.DECEASED,
        birthDatePrecision: DatePrecision.YEAR,
        deathDatePrecision: DatePrecision.YEAR,
      },
      {
        birthYear: 1928,
        deathYear: 2005,
        id: IDS.ongChuNoi,
        gender: Gender.MALE,
        fullName: 'Nguyễn Văn Hiếu',
        livingStatus: LivingStatus.DECEASED,
        birthDatePrecision: DatePrecision.YEAR,
        deathDatePrecision: DatePrecision.YEAR,
      },
      {
        birthDay: 12,
        birthMonth: 3,
        birthYear: 1948,
        id: IDS.bacTrai,
        gender: Gender.MALE,
        occupation: 'Kỹ sư',
        commonName: 'Bác Cả',
        fullName: 'Nguyễn Văn Trưởng',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.EXACT,
      },
      {
        id: IDS.bacGai,
        birthYear: 1951,
        gender: Gender.FEMALE,
        fullName: 'Vũ Thị Sen',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        id: IDS.cha,
        birthDay: 20,
        birthMonth: 7,
        birthYear: 1952,
        gender: Gender.MALE,
        occupation: 'Bác sĩ',
        commonName: 'Ông Minh',
        fullName: 'Nguyễn Văn Minh',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.EXACT,
      },
      {
        id: IDS.me,
        birthDay: 5,
        birthMonth: 11,
        birthYear: 1955,
        hometown: 'Huế',
        commonName: 'Bà Lan',
        gender: Gender.FEMALE,
        fullName: 'Trần Thị Lan',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.EXACT,
      },
      {
        id: IDS.voHai,
        birthYear: 1963,
        gender: Gender.FEMALE,
        fullName: 'Phạm Thị Hoa',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        id: IDS.chuUt,
        birthYear: 1956,
        gender: Gender.MALE,
        commonName: 'Chú Út',
        fullName: 'Nguyễn Văn Dũng',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        id: IDS.thimUt,
        birthYear: 1960,
        gender: Gender.FEMALE,
        fullName: 'Hoàng Thị Nga',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        id: IDS.coUt,
        birthYear: 1958,
        commonName: 'Cô Mai',
        gender: Gender.FEMALE,
        fullName: 'Nguyễn Thị Mai',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        id: IDS.chuRe,
        birthYear: 1955,
        gender: Gender.MALE,
        fullName: 'Ngô Văn Tùng',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        birthYear: 1986,
        id: IDS.conCoUt,
        gender: Gender.MALE,
        fullName: 'Ngô Gia Bảo',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        birthYear: 1976,
        id: IDS.anhHoNoi,
        gender: Gender.MALE,
        fullName: 'Nguyễn Đức Anh',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        birthYear: 1989,
        id: IDS.emHoNoi,
        gender: Gender.MALE,
        fullName: 'Nguyễn Hải Nam',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        birthDay: 8,
        birthMonth: 4,
        birthYear: 1979,
        id: IDS.anhTrai,
        gender: Gender.MALE,
        fullName: 'Nguyễn Minh Long',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.EXACT,
      },
      {
        id: IDS.toi,
        birthDay: 14,
        birthMonth: 9,
        birthYear: 1985,
        commonName: 'Quân',
        gender: Gender.MALE,
        fullName: 'Nguyễn Minh Quân',
        occupation: 'Kỹ sư phần mềm',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.EXACT,
      },
      {
        id: IDS.emGai,
        birthYear: 1988,
        gender: Gender.FEMALE,
        fullName: 'Nguyễn Minh Anh',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        birthYear: 1994,
        id: IDS.emCungCha,
        gender: Gender.MALE,
        fullName: 'Nguyễn Minh Khôi',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        birthYear: 1991,
        id: IDS.conNuoi,
        gender: Gender.MALE,
        fullName: 'Nguyễn Thành Đạt',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        id: IDS.vo,
        birthYear: 1987,
        hometown: 'Cần Thơ',
        gender: Gender.FEMALE,
        fullName: 'Lê Thị Hương',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        birthDay: 18,
        birthMonth: 2,
        birthYear: 2012,
        id: IDS.conTrai,
        gender: Gender.MALE,
        fullName: 'Nguyễn Gia Huy',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.EXACT,
      },
      {
        birthDay: 2,
        birthMonth: 10,
        id: IDS.conGai,
        birthYear: 2015,
        gender: Gender.FEMALE,
        fullName: 'Nguyễn Thảo Vy',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.EXACT,
      },
      {
        birthYear: 2036,
        id: IDS.chauNoi,
        gender: Gender.FEMALE,
        fullName: 'Nguyễn An Nhiên',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        id: IDS.anhChuaRo1,
        gender: Gender.MALE,
        livingStatus: LivingStatus.UNKNOWN,
        fullName: 'Nguyễn Chưa Rõ Thứ Tự A',
        birthDatePrecision: DatePrecision.UNKNOWN,
      },
      {
        id: IDS.anhChuaRo2,
        gender: Gender.MALE,
        livingStatus: LivingStatus.UNKNOWN,
        fullName: 'Nguyễn Chưa Rõ Thứ Tự B',
        birthDatePrecision: DatePrecision.UNKNOWN,
      },
      // Họ Trần (Bên ngoại)
      {
        birthYear: 1923,
        deathYear: 1999,
        hometown: 'Huế',
        id: IDS.ongNgoai,
        gender: Gender.MALE,
        fullName: 'Trần Văn Đức',
        livingStatus: LivingStatus.DECEASED,
        birthDatePrecision: DatePrecision.YEAR,
        deathDatePrecision: DatePrecision.YEAR,
      },
      {
        birthYear: 1928,
        id: IDS.baNgoai,
        gender: Gender.FEMALE,
        fullName: 'Bùi Thị Liên',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        birthYear: 1951,
        id: IDS.cauNgoai,
        gender: Gender.MALE,
        fullName: 'Trần Văn Hùng',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        birthYear: 1954,
        id: IDS.moNgoai,
        gender: Gender.FEMALE,
        fullName: 'Đặng Thị Thảo',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        birthYear: 1959,
        id: IDS.diNgoai,
        gender: Gender.FEMALE,
        fullName: 'Trần Thị Thu',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        birthYear: 1990,
        id: IDS.emHoNgoai,
        gender: Gender.MALE,
        fullName: 'Trần Quốc Khánh',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      // Họ Lê (Thông gia)
      {
        id: IDS.boVo,
        birthYear: 1956,
        gender: Gender.MALE,
        hometown: 'Cần Thơ',
        fullName: 'Lê Văn Thành',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        id: IDS.meVo,
        birthYear: 1959,
        gender: Gender.FEMALE,
        fullName: 'Dương Thị Mỹ',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
      {
        id: IDS.anhVo,
        birthYear: 1983,
        gender: Gender.MALE,
        fullName: 'Lê Hoàng Nam',
        livingStatus: LivingStatus.ALIVE,
        birthDatePrecision: DatePrecision.YEAR,
      },
    ];

    for (const p of persons) {
      await prisma.person.upsert({
        update: {},
        where: { id: p.id },
        create: { ...p, verificationStatus: VerificationStatus.CONFIRMED },
      });
    }

    console.log('4/8 Linking persons into genealogies (including cross-genealogy links)...');
    const gpLinks = [
      // Họ Nguyễn
      {
        generationIndex: 1,
        personId: IDS.kyOng,
        birthOrderInFamily: 1,
        genealogyId: IDS.gNoi,
        branchRole: 'Cụ Kỵ Tổ',
        isPrimaryAncestor: true,
        branchId: IDS.bChiTruong,
      },
      {
        generationIndex: 2,
        personId: IDS.cuOng,
        birthOrderInFamily: 1,
        genealogyId: IDS.gNoi,
        branchId: IDS.bChiTruong,
      },
      {
        generationIndex: 2,
        personId: IDS.cuBa,
        isPatrilineal: false,
        genealogyId: IDS.gNoi,
        branchId: IDS.bChiTruong,
      },
      {
        generationIndex: 3,
        personId: IDS.ongNoi,
        birthOrderInFamily: 1,
        genealogyId: IDS.gNoi,
        branchId: IDS.bChiTruong,
      },
      {
        generationIndex: 3,
        personId: IDS.baNoi,
        isPatrilineal: false,
        genealogyId: IDS.gNoi,
        branchId: IDS.bChiTruong,
      },
      {
        generationIndex: 3,
        birthOrderInFamily: 2,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
        personId: IDS.ongChuNoi,
      },
      {
        generationIndex: 4,
        birthOrderInFamily: 1,
        genealogyId: IDS.gNoi,
        personId: IDS.bacTrai,
        branchId: IDS.bChiTruong,
        branchRole: 'Trưởng chi',
      },
      {
        generationIndex: 4,
        isPatrilineal: false,
        personId: IDS.bacGai,
        genealogyId: IDS.gNoi,
        branchId: IDS.bChiTruong,
      },
      {
        personId: IDS.cha,
        generationIndex: 4,
        birthOrderInFamily: 2,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
        branchRole: 'Trưởng chi thứ',
      },
      {
        personId: IDS.me,
        generationIndex: 4,
        isPatrilineal: false,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
      },
      {
        generationIndex: 4,
        personId: IDS.voHai,
        isPatrilineal: false,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
      },
      {
        generationIndex: 4,
        personId: IDS.chuUt,
        birthOrderInFamily: 3,
        genealogyId: IDS.gNoi,
        branchId: IDS.bChiThu2A,
      },
      {
        generationIndex: 4,
        isPatrilineal: false,
        personId: IDS.thimUt,
        genealogyId: IDS.gNoi,
        branchId: IDS.bChiThu2A,
      },
      {
        generationIndex: 4,
        personId: IDS.coUt,
        birthOrderInFamily: 4,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
      },
      {
        generationIndex: 4,
        personId: IDS.chuRe,
        isPatrilineal: false,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
      },
      {
        generationIndex: 5,
        isPatrilineal: false,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
        personId: IDS.conCoUt,
      },
      {
        generationIndex: 5,
        birthOrderInFamily: 1,
        genealogyId: IDS.gNoi,
        personId: IDS.anhHoNoi,
        branchId: IDS.bChiTruong,
      },
      {
        generationIndex: 5,
        birthOrderInFamily: 1,
        genealogyId: IDS.gNoi,
        personId: IDS.emHoNoi,
        branchId: IDS.bChiThu2A,
      },
      {
        generationIndex: 5,
        birthOrderInFamily: 1,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
        personId: IDS.anhTrai,
      },
      {
        personId: IDS.toi,
        generationIndex: 5,
        birthOrderInFamily: 2,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
      },
      {
        generationIndex: 5,
        personId: IDS.emGai,
        birthOrderInFamily: 3,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
      },
      {
        generationIndex: 5,
        birthOrderInFamily: 4,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
        personId: IDS.emCungCha,
      },
      { generationIndex: 5, branchId: IDS.bChiThu, genealogyId: IDS.gNoi, personId: IDS.conNuoi },
      {
        personId: IDS.vo,
        generationIndex: 5,
        isPatrilineal: false,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
      },
      {
        generationIndex: 6,
        birthOrderInFamily: 1,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
        personId: IDS.conTrai,
      },
      {
        generationIndex: 6,
        personId: IDS.conGai,
        birthOrderInFamily: 2,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
      },
      {
        generationIndex: 7,
        birthOrderInFamily: 1,
        branchId: IDS.bChiThu,
        genealogyId: IDS.gNoi,
        personId: IDS.chauNoi,
      },
      {
        generationIndex: 6,
        genealogyId: IDS.gNoi,
        branchId: IDS.bChiTruong,
        personId: IDS.anhChuaRo1,
      },
      {
        generationIndex: 6,
        genealogyId: IDS.gNoi,
        branchId: IDS.bChiTruong,
        personId: IDS.anhChuaRo2,
      },

      // Họ Trần (Bên ngoại) — liên kết Mẹ (Trần Thị Lan)
      {
        generationIndex: 1,
        personId: IDS.ongNgoai,
        genealogyId: IDS.gNgoai,
        isPrimaryAncestor: true,
        branchId: IDS.bNgoaiTruong,
      },
      {
        generationIndex: 1,
        isPatrilineal: false,
        personId: IDS.baNgoai,
        genealogyId: IDS.gNgoai,
        branchId: IDS.bNgoaiTruong,
      },
      {
        generationIndex: 2,
        birthOrderInFamily: 1,
        personId: IDS.cauNgoai,
        genealogyId: IDS.gNgoai,
        branchId: IDS.bNgoaiTruong,
      },
      {
        generationIndex: 2,
        isPatrilineal: false,
        personId: IDS.moNgoai,
        genealogyId: IDS.gNgoai,
        branchId: IDS.bNgoaiTruong,
      },
      {
        personId: IDS.me,
        generationIndex: 2,
        birthOrderInFamily: 2,
        genealogyId: IDS.gNgoai,
        branchId: IDS.bNgoaiTruong,
      },
      {
        generationIndex: 2,
        birthOrderInFamily: 3,
        personId: IDS.diNgoai,
        genealogyId: IDS.gNgoai,
        branchId: IDS.bNgoaiTruong,
      },
      {
        generationIndex: 3,
        birthOrderInFamily: 1,
        genealogyId: IDS.gNgoai,
        personId: IDS.emHoNgoai,
        branchId: IDS.bNgoaiTruong,
      },

      // Họ Lê (Thông gia) — liên kết Vợ (Lê Thị Hương)
      {
        generationIndex: 1,
        personId: IDS.boVo,
        branchId: IDS.bLeTruong,
        isPrimaryAncestor: true,
        genealogyId: IDS.gThongGia,
      },
      {
        generationIndex: 1,
        personId: IDS.meVo,
        isPatrilineal: false,
        branchId: IDS.bLeTruong,
        genealogyId: IDS.gThongGia,
      },
      {
        generationIndex: 2,
        personId: IDS.anhVo,
        birthOrderInFamily: 1,
        branchId: IDS.bLeTruong,
        genealogyId: IDS.gThongGia,
      },
      {
        personId: IDS.vo,
        generationIndex: 2,
        birthOrderInFamily: 2,
        branchId: IDS.bLeTruong,
        genealogyId: IDS.gThongGia,
      },
    ];

    for (const gp of gpLinks) {
      await prisma.genealogyPerson.upsert({
        update: {},
        create: { ...gp, verificationStatus: VerificationStatus.CONFIRMED },
        where: { genealogyId_personId: { personId: gp.personId, genealogyId: gp.genealogyId } },
      });
    }

    console.log('5/8 Seeding marriages, parent-child, and sibling relationships...');
    const marriages = [
      {
        id: IDS.mCu,
        marriageOrderA: 1,
        marriageOrderB: 1,
        personBId: IDS.cuBa,
        personAId: IDS.cuOng,
        genealogyId: IDS.gNoi,
        status: MarriageStatus.WIDOWED,
      },
      {
        id: IDS.mOngBaNoi,
        marriageOrderA: 1,
        marriageOrderB: 1,
        personBId: IDS.baNoi,
        genealogyId: IDS.gNoi,
        personAId: IDS.ongNoi,
        status: MarriageStatus.WIDOWED,
      },
      {
        id: IDS.mBac,
        marriageOrderA: 1,
        marriageOrderB: 1,
        genealogyId: IDS.gNoi,
        personBId: IDS.bacGai,
        personAId: IDS.bacTrai,
        status: MarriageStatus.CURRENT,
      },
      {
        id: IDS.mChaMe,
        startYear: 1978,
        marriageOrderA: 1,
        marriageOrderB: 1,
        personBId: IDS.me,
        personAId: IDS.cha,
        genealogyId: IDS.gNoi,
        status: MarriageStatus.CURRENT,
        startDatePrecision: DatePrecision.YEAR,
      },
      {
        startYear: 1992,
        id: IDS.mChaVoHai,
        marriageOrderA: 2,
        marriageOrderB: 1,
        personAId: IDS.cha,
        personBId: IDS.voHai,
        genealogyId: IDS.gNoi,
        status: MarriageStatus.CURRENT,
        startDatePrecision: DatePrecision.YEAR,
      },
      {
        id: IDS.mChuThim,
        marriageOrderA: 1,
        marriageOrderB: 1,
        personAId: IDS.chuUt,
        genealogyId: IDS.gNoi,
        personBId: IDS.thimUt,
        status: MarriageStatus.CURRENT,
      },
      {
        id: IDS.mCoChuRe,
        marriageOrderA: 1,
        marriageOrderB: 1,
        personAId: IDS.coUt,
        personBId: IDS.chuRe,
        genealogyId: IDS.gNoi,
        status: MarriageStatus.CURRENT,
      },
      {
        id: IDS.mToiVo,
        startYear: 2010,
        marriageOrderA: 1,
        marriageOrderB: 1,
        personBId: IDS.vo,
        personAId: IDS.toi,
        genealogyId: IDS.gNoi,
        status: MarriageStatus.CURRENT,
        startDatePrecision: DatePrecision.YEAR,
      },
      {
        marriageOrderA: 1,
        marriageOrderB: 1,
        id: IDS.mOngBaNgoai,
        personBId: IDS.baNgoai,
        genealogyId: IDS.gNgoai,
        personAId: IDS.ongNgoai,
        status: MarriageStatus.WIDOWED,
      },
      {
        id: IDS.mCauMo,
        marriageOrderA: 1,
        marriageOrderB: 1,
        personBId: IDS.moNgoai,
        genealogyId: IDS.gNgoai,
        personAId: IDS.cauNgoai,
        status: MarriageStatus.CURRENT,
      },
      {
        id: IDS.mBoMeVo,
        marriageOrderA: 1,
        marriageOrderB: 1,
        personAId: IDS.boVo,
        personBId: IDS.meVo,
        genealogyId: IDS.gThongGia,
        status: MarriageStatus.CURRENT,
      },
    ];
    for (const m of marriages) {
      await prisma.marriage.upsert({
        update: {},
        where: { id: m.id },
        create: { ...m, verificationStatus: VerificationStatus.CONFIRMED },
      });
    }

    const pcLinks = [
      // Họ Nguyễn
      {
        birthOrder: 1,
        childId: IDS.cuOng,
        parentId: IDS.kyOng,
        genealogyId: IDS.gNoi,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 1,
        childId: IDS.ongNoi,
        marriageId: IDS.mCu,
        parentId: IDS.cuOng,
        genealogyId: IDS.gNoi,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 2,
        marriageId: IDS.mCu,
        parentId: IDS.cuOng,
        genealogyId: IDS.gNoi,
        childId: IDS.ongChuNoi,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 1,
        childId: IDS.bacTrai,
        parentId: IDS.ongNoi,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mOngBaNoi,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 2,
        childId: IDS.cha,
        parentId: IDS.ongNoi,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mOngBaNoi,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 3,
        childId: IDS.chuUt,
        parentId: IDS.ongNoi,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mOngBaNoi,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 4,
        childId: IDS.coUt,
        parentId: IDS.ongNoi,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mOngBaNoi,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 1,
        marriageId: IDS.mBac,
        childId: IDS.anhHoNoi,
        genealogyId: IDS.gNoi,
        parentId: IDS.bacTrai,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 1,
        parentId: IDS.chuUt,
        childId: IDS.emHoNoi,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mChuThim,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 1,
        parentId: IDS.coUt,
        childId: IDS.conCoUt,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mCoChuRe,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_MOTHER,
      },
      {
        birthOrder: 1,
        parentId: IDS.cha,
        childId: IDS.anhTrai,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mChaMe,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 2,
        childId: IDS.toi,
        parentId: IDS.cha,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mChaMe,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 3,
        parentId: IDS.cha,
        childId: IDS.emGai,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mChaMe,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 1,
        parentId: IDS.me,
        childId: IDS.anhTrai,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mChaMe,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_MOTHER,
      },
      {
        birthOrder: 2,
        childId: IDS.toi,
        parentId: IDS.me,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mChaMe,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_MOTHER,
      },
      {
        birthOrder: 3,
        parentId: IDS.me,
        childId: IDS.emGai,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mChaMe,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_MOTHER,
      },
      {
        birthOrder: 4,
        parentId: IDS.cha,
        genealogyId: IDS.gNoi,
        childId: IDS.emCungCha,
        marriageId: IDS.mChaVoHai,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 1,
        parentId: IDS.voHai,
        genealogyId: IDS.gNoi,
        childId: IDS.emCungCha,
        marriageId: IDS.mChaVoHai,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_MOTHER,
      },
      {
        parentId: IDS.cha,
        childId: IDS.conNuoi,
        genealogyId: IDS.gNoi,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.ADOPTIVE_FATHER,
      },
      {
        birthOrder: 1,
        parentId: IDS.toi,
        childId: IDS.conTrai,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mToiVo,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 2,
        parentId: IDS.toi,
        childId: IDS.conGai,
        genealogyId: IDS.gNoi,
        marriageId: IDS.mToiVo,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 1,
        childId: IDS.chauNoi,
        genealogyId: IDS.gNoi,
        parentId: IDS.conTrai,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      // Thiếu thứ tự sinh để test rule BC
      {
        genealogyId: IDS.gNoi,
        parentId: IDS.anhHoNoi,
        childId: IDS.anhChuaRo1,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        genealogyId: IDS.gNoi,
        parentId: IDS.anhHoNoi,
        childId: IDS.anhChuaRo2,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      // Họ Trần (Bên ngoại)
      {
        birthOrder: 1,
        childId: IDS.cauNgoai,
        parentId: IDS.ongNgoai,
        genealogyId: IDS.gNgoai,
        marriageId: IDS.mOngBaNgoai,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 2,
        childId: IDS.me,
        parentId: IDS.ongNgoai,
        genealogyId: IDS.gNgoai,
        marriageId: IDS.mOngBaNgoai,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 3,
        childId: IDS.diNgoai,
        parentId: IDS.ongNgoai,
        genealogyId: IDS.gNgoai,
        marriageId: IDS.mOngBaNgoai,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 1,
        childId: IDS.emHoNgoai,
        marriageId: IDS.mCauMo,
        parentId: IDS.cauNgoai,
        genealogyId: IDS.gNgoai,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      // Họ Lê (Thông gia)
      {
        birthOrder: 1,
        childId: IDS.anhVo,
        parentId: IDS.boVo,
        marriageId: IDS.mBoMeVo,
        genealogyId: IDS.gThongGia,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        birthOrder: 2,
        childId: IDS.vo,
        parentId: IDS.boVo,
        marriageId: IDS.mBoMeVo,
        genealogyId: IDS.gThongGia,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
    ];
    for (const rel of pcLinks) {
      await prisma.parentChildRelationship.upsert({
        update: {},
        create: rel,
        where: {
          genealogyId_parentId_childId_relationType: {
            childId: rel.childId,
            parentId: rel.parentId,
            genealogyId: rel.genealogyId,
            relationType: rel.relationType,
          },
        },
      });
    }

    // Explicit half-sibling & conflicted sibling edge for testing
    const [hA, hB] = [IDS.toi, IDS.emCungCha].sort();
    await prisma.siblingRelationship.upsert({
      update: {},
      where: {
        genealogyId_personAId_personBId: { personAId: hA, personBId: hB, genealogyId: IDS.gNoi },
      },
      create: {
        personAId: hA,
        personBId: hB,
        genealogyId: IDS.gNoi,
        status: VerificationStatus.CONFIRMED,
        siblingType: SiblingType.PATERNAL_HALF,
      },
    });

    console.log('6/8 Linking non-system-admin clan accounts to Person profiles...');
    // System admin must NEVER be linked to any Person profile
    await prisma.userPerson.deleteMany({
      where: {
        user: {
          roles: {
            some: {
              role: { name: 'system-admin' },
            },
          },
        },
      },
    });

    const memberUser =
      (await prisma.user.findFirst({
        where: {
          email: 'tacuong.vuong@gmail.com',
          roles: { none: { role: { name: 'system-admin' } } },
        },
      })) ??
      (await prisma.user.findFirst({
        orderBy: { createdAt: 'asc' },
        where: {
          isActive: true,
          roles: { none: { role: { name: 'system-admin' } } },
        },
      }));

    const clanAdminUser =
      (await prisma.user.findFirst({
        where: {
          email: 'hey.tacuong@gmail.com',
          roles: { none: { role: { name: 'system-admin' } } },
        },
      })) ??
      (await prisma.user.findFirst({
        orderBy: { createdAt: 'asc' },
        where: {
          isActive: true,
          roles: {
            some: { role: { name: 'admin' } },
            none: { role: { name: 'system-admin' } },
          },
        },
      })) ??
      memberUser;

    if (memberUser) {
      const approverId = clanAdminUser?.id ?? memberUser.id;

      await prisma.userPerson.upsert({
        where: { userId_personId: { personId: IDS.toi, userId: memberUser.id } },
        update: { isPrimary: true, assignedById: approverId, linkType: UserPersonLinkType.SELF },
        create: {
          isPrimary: true,
          personId: IDS.toi,
          userId: memberUser.id,
          assignedById: approverId,
          linkType: UserPersonLinkType.SELF,
          notes: 'Hồ sơ cá nhân chính của thành viên dòng họ',
        },
      });

      if (clanAdminUser && clanAdminUser.id !== memberUser.id) {
        await prisma.userPerson.upsert({
          where: { userId_personId: { personId: IDS.anhTrai, userId: clanAdminUser.id } },
          update: {
            isPrimary: true,
            assignedById: clanAdminUser.id,
            linkType: UserPersonLinkType.SELF,
          },
          create: {
            isPrimary: true,
            personId: IDS.anhTrai,
            userId: clanAdminUser.id,
            assignedById: clanAdminUser.id,
            linkType: UserPersonLinkType.SELF,
            notes: 'Hồ sơ cá nhân của Quản trị viên gia phả',
          },
        });
      }

      console.log('7/8 Seeding approvals & audit logs...');
      await prisma.approvalRequest.upsert({
        where: { id: IDS.approvalPending },
        update: {
          requesterId: memberUser.id,
        },
        create: {
          genealogyId: IDS.gNoi,
          id: IDS.approvalPending,
          branchId: IDS.bChiTruong,
          requesterId: memberUser.id,
          status: ApprovalStatus.PENDING,
          actionType: ApprovalActionType.UPDATE,
          entityType: 'ParentChildRelationship',
          proposedData: { birthOrderA: 1, birthOrderB: 2 },
          reason:
            'Bổ sung thứ tự sinh cho hai anh em Nguyễn Chưa Rõ Thứ Tự A & B theo bản gia phả cũ.',
        },
      });
      await prisma.approvalRequest.upsert({
        where: { id: IDS.approvalDone },
        update: {
          reviewerId: approverId,
          requesterId: memberUser.id,
        },
        create: {
          id: IDS.approvalDone,
          genealogyId: IDS.gNoi,
          entityType: 'Marriage',
          reviewedAt: new Date(),
          reviewerId: approverId,
          requesterId: memberUser.id,
          status: ApprovalStatus.APPROVED,
          actionType: ApprovalActionType.CREATE,
          reason: 'Xác nhận cuộc hôn nhân thứ hai của ông Nguyễn Văn Minh.',
          proposedData: { marriageOrderA: 2, personAId: IDS.cha, personBId: IDS.voHai },
        },
      });
      await prisma.auditLog.upsert({
        where: { id: IDS.audit1 },
        update: {
          actorId: approverId,
          approverId: approverId,
        },
        create: {
          id: IDS.audit1,
          source: 'SEED',
          entityId: IDS.gNoi,
          action: 'SEED_INIT',
          actorId: approverId,
          genealogyId: IDS.gNoi,
          approverId: approverId,
          entityType: 'Genealogy',
          reason: 'Khởi tạo dữ liệu mẫu đa gia phả 7 đời',
        },
      });
    }

    console.log('8/8 Seeding timeline, events, news, comments, and albums...');
    const timelines = [
      {
        eventYear: 1890,
        id: IDS.timeline1,
        personId: IDS.kyOng,
        genealogyId: IDS.gNoi,
        calendar: CalendarType.LUNAR,
        datePrecision: DatePrecision.APPROXIMATE,
        title: 'Cụ Kỵ Tổ lập nghiệp tại Nam Định',
        description: 'Gốc tích khởi nguồn của dòng họ Nguyễn.',
      },
      {
        eventYear: 1975,
        id: IDS.timeline2,
        personId: IDS.ongNoi,
        genealogyId: IDS.gNoi,
        calendar: CalendarType.SOLAR,
        datePrecision: DatePrecision.YEAR,
        title: 'Xây dựng nhà thờ tổ Chi Trưởng',
        description: 'Hoàn thành công trình từ đường tại quê gốc.',
      },
      {
        eventYear: 2026,
        id: IDS.timeline3,
        genealogyId: IDS.gNoi,
        calendar: CalendarType.SOLAR,
        datePrecision: DatePrecision.YEAR,
        title: 'Số hóa cuốn gia phả đầu tiên',
        description: 'Đưa toàn bộ dữ liệu 7 đời lên nền tảng GiaPha.',
      },
    ];
    for (const t of timelines) {
      await prisma.timelineEvent.upsert({ create: t, update: {}, where: { id: t.id } });
    }

    const events = [
      {
        eventDay: 15,
        eventMonth: 8,
        isRecurring: true,
        id: IDS.eventGioTo,
        genealogyId: IDS.gNoi,
        calendar: CalendarType.LUNAR,
        type: EventType.ANCESTOR_WORSHIP,
        location: 'Nhà thờ Tổ — Nam Định',
        title: 'Giỗ Tổ họ Nguyễn hằng năm',
      },
      {
        eventDay: 10,
        eventMonth: 1,
        isRecurring: true,
        id: IDS.eventHopHo,
        genealogyId: IDS.gNoi,
        calendar: CalendarType.LUNAR,
        type: EventType.CLAN_MEETING,
        location: 'Từ đường Chi Trưởng',
        title: 'Họp mặt đầu xuân các chi nhánh',
      },
      {
        eventDay: 12,
        eventMonth: 3,
        eventYear: 2028,
        location: 'Hà Nội',
        id: IDS.eventMungTho,
        genealogyId: IDS.gNoi,
        personId: IDS.bacTrai,
        calendar: CalendarType.SOLAR,
        type: EventType.LONGEVITY_CELEBRATION,
        title: 'Lễ mừng thọ Bác Nguyễn Văn Trưởng',
      },
    ];
    for (const ev of events) {
      await prisma.event.upsert({ create: ev, update: {}, where: { id: ev.id } });
    }
    if (memberUser) {
      await prisma.eventParticipant.upsert({
        update: {},
        where: { eventId_userId: { userId: memberUser.id, eventId: IDS.eventGioTo } },
        create: {
          userId: memberUser.id,
          eventId: IDS.eventGioTo,
          status: RsvpStatus.GOING,
          note: 'Cả gia đình tham dự',
        },
      });
    }

    // Second maternal genealogy for Father's 2nd wife (Phạm Thị Hoa) to demonstrate strict per-mother maternal navigation
    const gPhamId = '20000000-0000-4000-8000-000000000004';
    const ongNgoaiPhamId = '30000000-0000-4000-8000-000000000039';
    await prisma.genealogy.upsert({
      update: {},
      where: { id: gPhamId },
      create: {
        id: gPhamId,
        surname: 'Phạm',
        originPlace: 'Thái Bình',
        defaultRuleSetId: IDS.rsNorth,
        slug: 'ho-pham-ben-ngoai-vo-hai',
        visibility: GenealogyVisibility.PUBLIC,
        name: 'Gia phả họ Phạm (Họ mẹ của Nguyễn Minh Khôi)',
        description:
          'Gia phả dòng họ của bà Phạm Thị Hoa (vợ hai của ông Nguyễn Văn Minh) — dùng kiểm chứng quy tắc phân quyền bên ngoại theo đúng người mẹ.',
      },
    });
    await prisma.person.upsert({
      update: {},
      where: { id: ongNgoaiPhamId },
      create: {
        birthYear: 1935,
        deathYear: 2010,
        id: ongNgoaiPhamId,
        gender: Gender.MALE,
        hometown: 'Thái Bình',
        fullName: 'Phạm Văn Phúc',
        livingStatus: LivingStatus.DECEASED,
        birthDatePrecision: DatePrecision.YEAR,
        deathDatePrecision: DatePrecision.YEAR,
        verificationStatus: VerificationStatus.CONFIRMED,
      },
    });
    await prisma.genealogyPerson.upsert({
      update: {},
      where: { genealogyId_personId: { genealogyId: gPhamId, personId: ongNgoaiPhamId } },
      create: {
        generationIndex: 1,
        isPatrilineal: true,
        genealogyId: gPhamId,
        isPrimaryAncestor: true,
        personId: ongNgoaiPhamId,
        verificationStatus: VerificationStatus.CONFIRMED,
      },
    });
    await prisma.genealogyPerson.upsert({
      update: {},
      where: { genealogyId_personId: { personId: IDS.voHai, genealogyId: gPhamId } },
      create: {
        generationIndex: 2,
        isPatrilineal: true,
        personId: IDS.voHai,
        genealogyId: gPhamId,
        birthOrderInFamily: 1,
        verificationStatus: VerificationStatus.CONFIRMED,
      },
    });
    await prisma.parentChildRelationship.upsert({
      update: {},
      create: {
        birthOrder: 1,
        childId: IDS.voHai,
        genealogyId: gPhamId,
        parentId: ongNgoaiPhamId,
        status: VerificationStatus.CONFIRMED,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      where: {
        genealogyId_parentId_childId_relationType: {
          childId: IDS.voHai,
          genealogyId: gPhamId,
          parentId: ongNgoaiPhamId,
          relationType: ParentChildType.BIOLOGICAL_FATHER,
        },
      },
    });

    await prisma.album.upsert({
      update: {},
      where: { id: IDS.album1 },
      create: {
        id: IDS.album1,
        genealogyId: IDS.gNoi,
        visibility: MediaVisibility.GENEALOGY,
        title: 'Gia phả chữ Hán số hóa (1920–1960)',
        description: 'Bản chụp sắc phong, hoành phi, câu đối và sổ gia phả gốc.',
      },
    });
    await prisma.album.upsert({
      update: {},
      where: { id: IDS.album2 },
      create: {
        id: IDS.album2,
        genealogyId: IDS.gNoi,
        title: 'Ảnh họp họ & Giỗ Tổ các năm',
        visibility: MediaVisibility.GENEALOGY,
        description: 'Lưu giữ kỷ niệm gặp mặt con cháu các chi.',
      },
    });

    console.log(
      '✅ Seeded full GiaPha dataset: 4 rulesets, 3 genealogies, 5 branches, 38 persons, 11 marriages, 30 parent-child edges, approvals, audit logs, timeline, events, news & albums.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
