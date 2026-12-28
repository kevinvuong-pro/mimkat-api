import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';

import {
  Gender,
  EventType,
  RsvpStatus,
  CalendarType,
  LivingStatus,
  PrismaClient,
  DatePrecision,
  ApprovalStatus,
  MarriageStatus,
  MembershipRole,
  ParentChildType,
  MembershipStatus,
  ApprovalActionType,
  VerificationStatus,
} from '../src/generated/prisma/client.js';

export const GIAPHA_SEED_IDS = {
  me: '30000000-0000-4000-8000-000000000010', // Vợ 1 của ông Nguyễn Văn Minh
  vo: '30000000-0000-4000-8000-000000000024', // Vợ Nguyễn Minh Quân

  cha: '30000000-0000-4000-8000-000000000009', // Đời 4 (đa hôn nhân)
  gVu: '20000000-0000-4000-8000-000000000002',
  // Marriages
  mCu: '40000000-0000-4000-8000-000000000001',
  toi: '30000000-0000-4000-8000-000000000020', // Đời 5 (con vợ 1)
  coUt: '30000000-0000-4000-8000-000000000014', // Em gái cha (nút lá trên cây họ nội)
  cuBa: '30000000-0000-4000-8000-000000000003',
  mBac: '40000000-0000-4000-8000-000000000003',
  // Persons — Họ Vũ (3 đời họ nội độc lập)
  vuTo: '30000000-0000-4000-8000-000000000041', // Đời 1
  baNoi: '30000000-0000-4000-8000-000000000005',
  chuRe: '30000000-0000-4000-8000-000000000015', // Chồng cô út
  chuUt: '30000000-0000-4000-8000-000000000012', // Đời 4
  cuOng: '30000000-0000-4000-8000-000000000002', // Đời 2
  emGai: '30000000-0000-4000-8000-000000000021', // Đời 5 (con gái vợ 1)
  // Persons — Họ Nguyễn (7 đời họ nội)
  kyOng: '30000000-0000-4000-8000-000000000001', // Đời 1
  mVuTo: '40000000-0000-4000-8000-000000000009',
  voHai: '30000000-0000-4000-8000-000000000011', // Vợ 2 của ông Nguyễn Văn Minh
  vuNhi: '30000000-0000-4000-8000-000000000045', // Đời 2
  album1: '64000000-0000-4000-8000-000000000001',
  album2: '64000000-0000-4000-8000-000000000002',
  bacGai: '30000000-0000-4000-8000-000000000008',
  conGai: '30000000-0000-4000-8000-000000000026', // Đời 6
  mChaMe: '40000000-0000-4000-8000-000000000004',
  mToiVo: '40000000-0000-4000-8000-000000000008',
  ongNoi: '30000000-0000-4000-8000-000000000004', // Đời 3
  thimUt: '30000000-0000-4000-8000-000000000013',
  vuChau: '30000000-0000-4000-8000-000000000046', // Đời 3
  vuToBa: '30000000-0000-4000-8000-000000000042',
  anhTrai: '30000000-0000-4000-8000-000000000019', // Đời 5 (con vợ 1)
  bacTrai: '30000000-0000-4000-8000-000000000007', // Đời 4

  chauNoi: '30000000-0000-4000-8000-000000000027', // Đời 7
  conCoUt: '30000000-0000-4000-8000-000000000016', // Con cô út (giữ trong DB, ẩn trên cây họ nội)
  conNuoi: '30000000-0000-4000-8000-000000000023', // Đời 5 (con nuôi)
  conTrai: '30000000-0000-4000-8000-000000000025', // Đời 6
  emHoNoi: '30000000-0000-4000-8000-000000000018', // Đời 5 (con chú út)
  // Genealogies (100% Patrilineal — Dòng họ nội độc lập)
  gNguyen: '20000000-0000-4000-8000-000000000001',

  albumVu1: '64000000-0000-4000-8000-000000000003',
  anhHoNoi: '30000000-0000-4000-8000-000000000017', // Đời 5 (con bác trai)
  mChuThim: '40000000-0000-4000-8000-000000000006',
  mCoChuRe: '40000000-0000-4000-8000-000000000007',
  vuTruong: '30000000-0000-4000-8000-000000000043', // Đời 2
  emCungCha: '30000000-0000-4000-8000-000000000022', // Đời 5 (con vợ 2)
  mChaVoHai: '40000000-0000-4000-8000-000000000005',
  mOngBaNoi: '40000000-0000-4000-8000-000000000002',
  mVuTruong: '40000000-0000-4000-8000-000000000010',
  ongChuNoi: '30000000-0000-4000-8000-000000000006',

  // Content
  timeline1: '60000000-0000-4000-8000-000000000001',
  timeline2: '60000000-0000-4000-8000-000000000002',
  timeline3: '60000000-0000-4000-8000-000000000003',
  anhChuaRo1: '30000000-0000-4000-8000-000000000028', // Đời 6 (thiếu năm sinh)
  anhChuaRo2: '30000000-0000-4000-8000-000000000029',
  eventGioTo: '61000000-0000-4000-8000-000000000001',
  eventHopHo: '61000000-0000-4000-8000-000000000002',

  vuTruongVo: '30000000-0000-4000-8000-000000000044',
  timelineVu1: '60000000-0000-4000-8000-000000000004',
  approvalDone: '50000000-0000-4000-8000-000000000003',
  eventMungTho: '61000000-0000-4000-8000-000000000003',
  eventVuGioTo: '61000000-0000-4000-8000-000000000004',
  approvalHistory1: '50500000-0000-4000-8000-000000000001',
  approvalHistory2: '50500000-0000-4000-8000-000000000002',
  approvalHistory3: '50500000-0000-4000-8000-000000000003',
  approvalHistory4: '50500000-0000-4000-8000-000000000004',
  // Approvals & History
  approvalPending1: '50000000-0000-4000-8000-000000000001',
  approvalPending2: '50000000-0000-4000-8000-000000000002',
} as const;

export async function seedGiaPha(prisma: PrismaClient): Promise<void> {
  const IDS = GIAPHA_SEED_IDS;

  console.warn('2/6 Khởi tạo 2 sổ gia phả họ nội độc lập (Họ Nguyễn & Họ Vũ)...');
  const heyAdmin = await prisma.user.findUnique({ where: { email: 'hey.tacuong@gmail.com' } });
  const minhAdmin = await prisma.user.findUnique({ where: { email: 'minh.nguyen@gia-pha.dev' } });

  await prisma.genealogy.upsert({
    where: { id: IDS.gNguyen },
    update: {
      surname: 'Nguyễn',
      originPlace: 'Nam Định',
      createdById: heyAdmin?.id ?? null,
      name: 'Gia phả họ Nguyễn (Nam Định)',
      description: 'Phả hệ dòng họ Nguyễn tại làng Đông An, tỉnh Nam Định trải qua 7 đời họ nội.',
    },
    create: {
      id: IDS.gNguyen,
      surname: 'Nguyễn',
      originPlace: 'Nam Định',
      createdById: heyAdmin?.id ?? null,
      name: 'Gia phả họ Nguyễn (Nam Định)',
      description: 'Phả hệ dòng họ Nguyễn tại làng Đông An, tỉnh Nam Định trải qua 7 đời họ nội.',
    },
  });

  await prisma.genealogy.upsert({
    where: { id: IDS.gVu },
    update: {
      surname: 'Vũ',
      originPlace: 'Hải Dương',
      name: 'Gia phả họ Vũ (Hải Dương)',
      createdById: minhAdmin?.id ?? null,
      description:
        'Phả hệ dòng họ Vũ tại Mộ Trạch, Hải Dương gồm 3 đời họ nội (dùng kiểm thử phân tách quyền giữa các dòng họ).',
    },
    create: {
      id: IDS.gVu,
      surname: 'Vũ',
      originPlace: 'Hải Dương',
      name: 'Gia phả họ Vũ (Hải Dương)',
      createdById: minhAdmin?.id ?? null,
      description:
        'Phả hệ dòng họ Vũ tại Mộ Trạch, Hải Dương gồm 3 đời họ nội (dùng kiểm thử phân tách quyền giữa các dòng họ).',
    },
  });

  console.warn('3/6 Khởi tạo danh sách thành viên gia phả (Person gắn trực tiếp genealogyId)...');
  const persons = [
    // --- Họ Nguyễn (7 đời họ nội) ---
    {
      deathDay: 15,
      deathMonth: 8,
      id: IDS.kyOng,
      birthYear: 1865,
      deathYear: 1938,
      generationIndex: 1,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 1,
      isPrimaryAncestor: true,
      courtesyName: 'Cụ Kỵ Tổ',
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Công Khởi',
      birthDateText: 'Khoảng năm 1865',
      deathCalendar: CalendarType.LUNAR,
      livingStatus: LivingStatus.DECEASED,
      deathDatePrecision: DatePrecision.EXACT,
      deathDateText: '15/8 âm lịch (Mậu Dần)',
      birthDatePrecision: DatePrecision.APPROXIMATE,
      biography: 'Thủy tổ khai cơ dòng họ Nguyễn tại làng Đông An, tỉnh Nam Định.',
    },
    {
      id: IDS.cuOng,
      birthYear: 1892,
      deathYear: 1966,
      generationIndex: 2,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 1,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Văn Cụ',
      livingStatus: LivingStatus.DECEASED,
      birthDatePrecision: DatePrecision.YEAR,
      deathDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.cuBa,
      birthYear: 1896,
      deathYear: 1972,
      generationIndex: 2,
      hometown: 'Nam Định',
      isPatrilineal: false,
      fullName: 'Đỗ Thị An',
      gender: Gender.FEMALE,
      genealogyId: IDS.gNguyen,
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
      generationIndex: 3,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 1,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Văn Tổ',
      occupation: 'Nhà giáo Nho học',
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
      generationIndex: 3,
      hometown: 'Nam Định',
      isPatrilineal: false,
      gender: Gender.FEMALE,
      fullName: 'Phan Thị Cúc',
      genealogyId: IDS.gNguyen,
      livingStatus: LivingStatus.DECEASED,
      birthDatePrecision: DatePrecision.YEAR,
      deathDatePrecision: DatePrecision.YEAR,
    },
    {
      birthYear: 1928,
      deathYear: 2005,
      id: IDS.ongChuNoi,
      generationIndex: 3,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 2,
      genealogyId: IDS.gNguyen,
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
      generationIndex: 4,
      gender: Gender.MALE,
      isPatrilineal: true,
      commonName: 'Bác Cả',
      hometown: 'Nam Định',
      birthOrderInFamily: 1,
      genealogyId: IDS.gNguyen,
      occupation: 'Kỹ sư xây dựng',
      fullName: 'Nguyễn Văn Trưởng',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.EXACT,
    },
    {
      id: IDS.bacGai,
      birthYear: 1951,
      generationIndex: 4,
      hometown: 'Hà Nam',
      isPatrilineal: false,
      gender: Gender.FEMALE,
      fullName: 'Vũ Thị Sen',
      genealogyId: IDS.gNguyen,
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.cha,
      birthDay: 20,
      birthMonth: 7,
      birthYear: 1952,
      generationIndex: 4,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 2,
      commonName: 'Ông Minh',
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Văn Minh',
      occupation: 'Bác sĩ y khoa',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.EXACT,
    },
    {
      id: IDS.me,
      birthDay: 5,
      birthMonth: 11,
      birthYear: 1955,
      hometown: 'Huế',
      generationIndex: 4,
      commonName: 'Bà Lan',
      isPatrilineal: false,
      gender: Gender.FEMALE,
      fullName: 'Trần Thị Lan',
      genealogyId: IDS.gNguyen,
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.EXACT,
    },
    {
      id: IDS.voHai,
      birthYear: 1963,
      generationIndex: 4,
      isPatrilineal: false,
      gender: Gender.FEMALE,
      hometown: 'Thái Bình',
      fullName: 'Phạm Thị Hoa',
      genealogyId: IDS.gNguyen,
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.chuUt,
      birthYear: 1956,
      generationIndex: 4,
      gender: Gender.MALE,
      isPatrilineal: true,
      commonName: 'Chú Út',
      hometown: 'Nam Định',
      birthOrderInFamily: 3,
      occupation: 'Giáo viên',
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Văn Dũng',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.thimUt,
      birthYear: 1960,
      generationIndex: 4,
      isPatrilineal: false,
      gender: Gender.FEMALE,
      hometown: 'Ninh Bình',
      genealogyId: IDS.gNguyen,
      fullName: 'Hoàng Thị Nga',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.coUt,
      birthYear: 1958,
      generationIndex: 4,
      isPatrilineal: true,
      commonName: 'Cô Mai',
      hometown: 'Nam Định',
      birthOrderInFamily: 4,
      gender: Gender.FEMALE,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Thị Mai',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.chuRe,
      birthYear: 1955,
      generationIndex: 4,
      hometown: 'Hà Nội',
      gender: Gender.MALE,
      isPatrilineal: false,
      fullName: 'Ngô Văn Tùng',
      genealogyId: IDS.gNguyen,
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      birthYear: 1986,
      id: IDS.conCoUt,
      generationIndex: 5,
      hometown: 'Hà Nội',
      gender: Gender.MALE,
      isPatrilineal: false,
      birthOrderInFamily: 1,
      fullName: 'Ngô Gia Bảo',
      genealogyId: IDS.gNguyen,
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      birthYear: 1976,
      id: IDS.anhHoNoi,
      generationIndex: 5,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 1,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Đức Anh',
      occupation: 'Kiến trúc sư',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      birthYear: 1989,
      id: IDS.emHoNoi,
      generationIndex: 5,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 1,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Hải Nam',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      birthDay: 8,
      birthMonth: 4,
      birthYear: 1979,
      id: IDS.anhTrai,
      generationIndex: 5,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 1,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Minh Long',
      livingStatus: LivingStatus.ALIVE,
      occupation: 'Giảng viên đại học',
      birthDatePrecision: DatePrecision.EXACT,
    },
    {
      id: IDS.toi,
      birthDay: 14,
      birthMonth: 9,
      birthYear: 1985,
      commonName: 'Quân',
      generationIndex: 5,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 2,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Minh Quân',
      occupation: 'Kỹ sư phần mềm',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.EXACT,
    },
    {
      id: IDS.emGai,
      birthYear: 1988,
      generationIndex: 5,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 3,
      gender: Gender.FEMALE,
      occupation: 'Dược sĩ',
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Minh Anh',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      birthYear: 1994,
      id: IDS.emCungCha,
      generationIndex: 5,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 4,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Minh Khôi',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      birthYear: 1991,
      id: IDS.conNuoi,
      generationIndex: 5,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      birthOrderInFamily: 5,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Thành Đạt',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.vo,
      birthYear: 1987,
      generationIndex: 5,
      hometown: 'Cần Thơ',
      isPatrilineal: false,
      gender: Gender.FEMALE,
      fullName: 'Lê Thị Hương',
      genealogyId: IDS.gNguyen,
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      birthDay: 18,
      birthMonth: 2,
      birthYear: 2012,
      id: IDS.conTrai,
      generationIndex: 6,
      hometown: 'Hà Nội',
      gender: Gender.MALE,
      isPatrilineal: true,
      birthOrderInFamily: 1,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Gia Huy',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.EXACT,
    },
    {
      birthDay: 2,
      birthMonth: 10,
      id: IDS.conGai,
      birthYear: 2015,
      generationIndex: 6,
      hometown: 'Hà Nội',
      isPatrilineal: true,
      birthOrderInFamily: 2,
      gender: Gender.FEMALE,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Thảo Vy',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.EXACT,
    },
    {
      birthYear: 2026,
      id: IDS.chauNoi,
      generationIndex: 7,
      hometown: 'Hà Nội',
      isPatrilineal: true,
      birthOrderInFamily: 1,
      gender: Gender.FEMALE,
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn An Nhiên',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      generationIndex: 6,
      id: IDS.anhChuaRo1,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Đình Phong',
      livingStatus: LivingStatus.UNKNOWN,
      birthDatePrecision: DatePrecision.UNKNOWN,
      notes: 'Tư liệu gia phả cổ ghi tên nhưng chưa rõ năm sinh chính xác.',
    },
    {
      generationIndex: 6,
      id: IDS.anhChuaRo2,
      gender: Gender.MALE,
      isPatrilineal: true,
      hometown: 'Nam Định',
      genealogyId: IDS.gNguyen,
      fullName: 'Nguyễn Đình Bách',
      livingStatus: LivingStatus.UNKNOWN,
      birthDatePrecision: DatePrecision.UNKNOWN,
      notes: 'Em ruột ông Nguyễn Đình Phong, đang chờ đối chiếu năm sinh.',
    },

    // --- Họ Vũ (3 đời họ nội) ---
    {
      id: IDS.vuTo,
      birthYear: 1915,
      deathYear: 1988,
      generationIndex: 1,
      gender: Gender.MALE,
      isPatrilineal: true,
      genealogyId: IDS.gVu,
      birthOrderInFamily: 1,
      hometown: 'Hải Dương',
      isPrimaryAncestor: true,
      fullName: 'Vũ Đình Chính',
      courtesyName: 'Cụ Tổ Chi Đông',
      livingStatus: LivingStatus.DECEASED,
      birthDatePrecision: DatePrecision.YEAR,
      deathDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.vuToBa,
      birthYear: 1919,
      deathYear: 1996,
      generationIndex: 1,
      genealogyId: IDS.gVu,
      isPatrilineal: false,
      gender: Gender.FEMALE,
      hometown: 'Hải Dương',
      fullName: 'Đặng Thị Lựu',
      livingStatus: LivingStatus.DECEASED,
      birthDatePrecision: DatePrecision.YEAR,
      deathDatePrecision: DatePrecision.YEAR,
    },
    {
      birthYear: 1946,
      id: IDS.vuTruong,
      generationIndex: 2,
      gender: Gender.MALE,
      isPatrilineal: true,
      genealogyId: IDS.gVu,
      birthOrderInFamily: 1,
      hometown: 'Hải Dương',
      fullName: 'Vũ Đình Khánh',
      occupation: 'Cán bộ hưu trí',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      birthYear: 1950,
      generationIndex: 2,
      id: IDS.vuTruongVo,
      genealogyId: IDS.gVu,
      hometown: 'Hưng Yên',
      isPatrilineal: false,
      gender: Gender.FEMALE,
      fullName: 'Phạm Thị Nhàn',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.vuNhi,
      birthYear: 1952,
      generationIndex: 2,
      gender: Gender.MALE,
      isPatrilineal: true,
      genealogyId: IDS.gVu,
      birthOrderInFamily: 2,
      hometown: 'Hải Dương',
      fullName: 'Vũ Đình Hòa',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.vuChau,
      birthYear: 1978,
      generationIndex: 3,
      gender: Gender.MALE,
      isPatrilineal: true,
      genealogyId: IDS.gVu,
      birthOrderInFamily: 1,
      hometown: 'Hải Dương',
      fullName: 'Vũ Đình Bảo',
      occupation: 'Kỹ sư điện',
      livingStatus: LivingStatus.ALIVE,
      birthDatePrecision: DatePrecision.YEAR,
    },
  ];

  for (const p of persons) {
    await prisma.person.upsert({
      update: p,
      where: { id: p.id },
      create: { ...p, verificationStatus: VerificationStatus.CONFIRMED },
    });
  }

  console.warn('4/6 Khởi tạo quan hệ hôn nhân & cha mẹ – con...');
  const marriages = [
    {
      id: IDS.mCu,
      startYear: 1916,
      marriageOrderA: 1,
      marriageOrderB: 1,
      personBId: IDS.cuBa,
      personAId: IDS.cuOng,
      genealogyId: IDS.gNguyen,
      status: MarriageStatus.WIDOWED,
      startDatePrecision: DatePrecision.YEAR,
    },
    {
      startYear: 1945,
      id: IDS.mOngBaNoi,
      marriageOrderA: 1,
      marriageOrderB: 1,
      personBId: IDS.baNoi,
      personAId: IDS.ongNoi,
      genealogyId: IDS.gNguyen,
      status: MarriageStatus.WIDOWED,
      startDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.mBac,
      startYear: 1973,
      marriageOrderA: 1,
      marriageOrderB: 1,
      personBId: IDS.bacGai,
      personAId: IDS.bacTrai,
      genealogyId: IDS.gNguyen,
      status: MarriageStatus.CURRENT,
      startDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.mChaMe,
      startYear: 1977,
      marriageOrderA: 1,
      marriageOrderB: 1,
      personBId: IDS.me,
      personAId: IDS.cha,
      genealogyId: IDS.gNguyen,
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
      genealogyId: IDS.gNguyen,
      status: MarriageStatus.CURRENT,
      startDatePrecision: DatePrecision.YEAR,
      notes: 'Hôn nhân đời vợ thứ hai của ông Nguyễn Văn Minh.',
    },
    {
      startYear: 1985,
      id: IDS.mChuThim,
      marriageOrderA: 1,
      marriageOrderB: 1,
      personAId: IDS.chuUt,
      personBId: IDS.thimUt,
      genealogyId: IDS.gNguyen,
      status: MarriageStatus.CURRENT,
      startDatePrecision: DatePrecision.YEAR,
    },
    {
      startYear: 1983,
      id: IDS.mCoChuRe,
      marriageOrderA: 1,
      marriageOrderB: 1,
      personAId: IDS.coUt,
      personBId: IDS.chuRe,
      genealogyId: IDS.gNguyen,
      status: MarriageStatus.CURRENT,
      startDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.mToiVo,
      startYear: 2010,
      marriageOrderA: 1,
      marriageOrderB: 1,
      personBId: IDS.vo,
      personAId: IDS.toi,
      genealogyId: IDS.gNguyen,
      status: MarriageStatus.CURRENT,
      startDatePrecision: DatePrecision.YEAR,
    },
    {
      id: IDS.mVuTo,
      startYear: 1942,
      marriageOrderA: 1,
      marriageOrderB: 1,
      personAId: IDS.vuTo,
      genealogyId: IDS.gVu,
      personBId: IDS.vuToBa,
      status: MarriageStatus.WIDOWED,
      startDatePrecision: DatePrecision.YEAR,
    },
    {
      startYear: 1974,
      id: IDS.mVuTruong,
      marriageOrderA: 1,
      marriageOrderB: 1,
      genealogyId: IDS.gVu,
      personAId: IDS.vuTruong,
      personBId: IDS.vuTruongVo,
      status: MarriageStatus.CURRENT,
      startDatePrecision: DatePrecision.YEAR,
    },
  ];
  for (const m of marriages) {
    await prisma.marriage.upsert({
      update: m,
      where: { id: m.id },
      create: { ...m, verificationStatus: VerificationStatus.CONFIRMED },
    });
  }

  const pcLinks = [
    // Đời 1 -> Đời 2
    {
      birthOrder: 1,
      childId: IDS.cuOng,
      parentId: IDS.kyOng,
      genealogyId: IDS.gNguyen,
      marriageId: null as null | string,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    // Đời 2 -> Đời 3
    {
      birthOrder: 1,
      childId: IDS.ongNoi,
      marriageId: IDS.mCu,
      parentId: IDS.cuOng,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 1,
      parentId: IDS.cuBa,
      childId: IDS.ongNoi,
      marriageId: IDS.mCu,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    {
      birthOrder: 2,
      marriageId: IDS.mCu,
      parentId: IDS.cuOng,
      childId: IDS.ongChuNoi,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 2,
      parentId: IDS.cuBa,
      marriageId: IDS.mCu,
      childId: IDS.ongChuNoi,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    // Đời 3 -> Đời 4
    {
      birthOrder: 1,
      childId: IDS.bacTrai,
      parentId: IDS.ongNoi,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mOngBaNoi,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 1,
      parentId: IDS.baNoi,
      childId: IDS.bacTrai,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mOngBaNoi,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    {
      birthOrder: 2,
      childId: IDS.cha,
      parentId: IDS.ongNoi,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mOngBaNoi,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 2,
      childId: IDS.cha,
      parentId: IDS.baNoi,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mOngBaNoi,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    {
      birthOrder: 3,
      childId: IDS.chuUt,
      parentId: IDS.ongNoi,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mOngBaNoi,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 3,
      childId: IDS.chuUt,
      parentId: IDS.baNoi,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mOngBaNoi,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    {
      birthOrder: 4,
      childId: IDS.coUt,
      parentId: IDS.ongNoi,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mOngBaNoi,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 4,
      childId: IDS.coUt,
      parentId: IDS.baNoi,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mOngBaNoi,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    // Đời 4 -> Đời 5 (con bác cả)
    {
      birthOrder: 1,
      marriageId: IDS.mBac,
      childId: IDS.anhHoNoi,
      parentId: IDS.bacTrai,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 1,
      marriageId: IDS.mBac,
      parentId: IDS.bacGai,
      childId: IDS.anhHoNoi,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    // Đời 4 -> Đời 5 (con chú út)
    {
      birthOrder: 1,
      parentId: IDS.chuUt,
      childId: IDS.emHoNoi,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mChuThim,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 1,
      childId: IDS.emHoNoi,
      parentId: IDS.thimUt,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mChuThim,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    // Đời 4 -> Đời 5 (con cô út — giữ trong DB, hiển thị qua hồ sơ chi tiết)
    {
      birthOrder: 1,
      parentId: IDS.coUt,
      childId: IDS.conCoUt,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mCoChuRe,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    {
      birthOrder: 1,
      parentId: IDS.chuRe,
      childId: IDS.conCoUt,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mCoChuRe,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    // Đời 4 -> Đời 5 (con vợ 1 của ông Nguyễn Văn Minh)
    {
      birthOrder: 1,
      parentId: IDS.cha,
      childId: IDS.anhTrai,
      marriageId: IDS.mChaMe,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 1,
      parentId: IDS.me,
      childId: IDS.anhTrai,
      marriageId: IDS.mChaMe,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    {
      birthOrder: 2,
      childId: IDS.toi,
      parentId: IDS.cha,
      marriageId: IDS.mChaMe,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 2,
      childId: IDS.toi,
      parentId: IDS.me,
      marriageId: IDS.mChaMe,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    {
      birthOrder: 3,
      parentId: IDS.cha,
      childId: IDS.emGai,
      marriageId: IDS.mChaMe,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 3,
      parentId: IDS.me,
      childId: IDS.emGai,
      marriageId: IDS.mChaMe,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    // Đời 4 -> Đời 5 (con vợ 2 của ông Nguyễn Văn Minh)
    {
      birthOrder: 4,
      parentId: IDS.cha,
      childId: IDS.emCungCha,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mChaVoHai,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 1,
      parentId: IDS.voHai,
      childId: IDS.emCungCha,
      genealogyId: IDS.gNguyen,
      marriageId: IDS.mChaVoHai,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    // Đời 4 -> Đời 5 (con nuôi)
    {
      birthOrder: 5,
      parentId: IDS.cha,
      childId: IDS.conNuoi,
      genealogyId: IDS.gNguyen,
      marriageId: null as null | string,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.ADOPTIVE_FATHER,
    },
    // Đời 5 -> Đời 6
    {
      birthOrder: 1,
      parentId: IDS.toi,
      childId: IDS.conTrai,
      marriageId: IDS.mToiVo,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 1,
      parentId: IDS.vo,
      childId: IDS.conTrai,
      marriageId: IDS.mToiVo,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    {
      birthOrder: 2,
      parentId: IDS.toi,
      childId: IDS.conGai,
      marriageId: IDS.mToiVo,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 2,
      parentId: IDS.vo,
      childId: IDS.conGai,
      marriageId: IDS.mToiVo,
      genealogyId: IDS.gNguyen,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    {
      parentId: IDS.anhHoNoi,
      childId: IDS.anhChuaRo1,
      genealogyId: IDS.gNguyen,
      marriageId: null as null | string,
      status: VerificationStatus.POSSIBLE,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      parentId: IDS.anhHoNoi,
      childId: IDS.anhChuaRo2,
      genealogyId: IDS.gNguyen,
      marriageId: null as null | string,
      status: VerificationStatus.POSSIBLE,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    // Đời 6 -> Đời 7
    {
      birthOrder: 1,
      childId: IDS.chauNoi,
      parentId: IDS.conTrai,
      genealogyId: IDS.gNguyen,
      marriageId: null as null | string,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },

    // --- Họ Vũ (3 đời) ---
    {
      birthOrder: 1,
      parentId: IDS.vuTo,
      genealogyId: IDS.gVu,
      childId: IDS.vuTruong,
      marriageId: IDS.mVuTo,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 1,
      genealogyId: IDS.gVu,
      parentId: IDS.vuToBa,
      childId: IDS.vuTruong,
      marriageId: IDS.mVuTo,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    {
      birthOrder: 2,
      childId: IDS.vuNhi,
      parentId: IDS.vuTo,
      genealogyId: IDS.gVu,
      marriageId: IDS.mVuTo,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 2,
      childId: IDS.vuNhi,
      genealogyId: IDS.gVu,
      parentId: IDS.vuToBa,
      marriageId: IDS.mVuTo,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
    {
      birthOrder: 1,
      childId: IDS.vuChau,
      genealogyId: IDS.gVu,
      parentId: IDS.vuTruong,
      marriageId: IDS.mVuTruong,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_FATHER,
    },
    {
      birthOrder: 1,
      childId: IDS.vuChau,
      genealogyId: IDS.gVu,
      parentId: IDS.vuTruongVo,
      marriageId: IDS.mVuTruong,
      status: VerificationStatus.CONFIRMED,
      relationType: ParentChildType.BIOLOGICAL_MOTHER,
    },
  ];

  for (const rel of pcLinks) {
    await prisma.parentChildRelationship.upsert({
      create: rel,
      update: rel,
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

  console.warn('5/6 Khởi tạo thành viên gia tộc (GenealogyMemberships — ADMIN & MEMBER)...');
  // Đảm bảo system-admin tuyệt đối không thuộc bất kỳ dòng họ nào
  await prisma.genealogyMembership.deleteMany({
    where: { user: { roles: { some: { role: { name: 'system-admin' } } } } },
  });

  const usersByEmail = new Map(
    (
      await prisma.user.findMany({
        select: { id: true, email: true },
        where: {
          email: {
            in: [
              'hey.tacuong@gmail.com',
              'tacuong.vuong@gmail.com',
              'minh.nguyen@gia-pha.dev',
              'linh.tran@gia-pha.dev',
              'huy.le@gia-pha.dev',
              'anh.pham@gia-pha.dev',
              'tuan.hoang@gia-pha.dev',
              'thao.vu@gia-pha.dev',
              'duy.do@gia-pha.dev',
              'ngoc.ho@gia-pha.dev',
              'khoa.ngo@gia-pha.dev',
            ],
          },
        },
      })
    ).map((u) => [u.email, u.id]),
  );

  const membershipSeeds: Array<{
    email: string;
    genealogyId: string;
    requestNote: string;
    reviewNote?: string;
    role: MembershipRole;
    reviewerEmail?: string;
    status: MembershipStatus;
  }> = [
    // Họ Nguyễn
    {
      genealogyId: IDS.gNguyen,
      role: MembershipRole.ADMIN,
      email: 'hey.tacuong@gmail.com',
      status: MembershipStatus.APPROVED,
      reviewerEmail: 'hey.tacuong@gmail.com',
      requestNote: 'Trưởng ban biên soạn & Quản trị viên dòng họ Nguyễn (Nam Định).',
    },
    {
      genealogyId: IDS.gNguyen,
      role: MembershipRole.ADMIN,
      email: 'anh.pham@gia-pha.dev',
      status: MembershipStatus.APPROVED,
      reviewerEmail: 'hey.tacuong@gmail.com',
      requestNote: 'Quản trị viên hỗ trợ biên tập gia phả họ Nguyễn.',
    },
    {
      genealogyId: IDS.gNguyen,
      role: MembershipRole.MEMBER,
      email: 'tacuong.vuong@gmail.com',
      status: MembershipStatus.APPROVED,
      reviewerEmail: 'hey.tacuong@gmail.com',
      requestNote: 'Thành viên họ Nguyễn xin phép tham gia tra cứu gia phả.',
    },
    {
      genealogyId: IDS.gNguyen,
      email: 'huy.le@gia-pha.dev',
      role: MembershipRole.MEMBER,
      status: MembershipStatus.APPROVED,
      reviewerEmail: 'hey.tacuong@gmail.com',
      requestNote: 'Con cháu họ Nguyễn xin gia nhập dòng họ.',
    },
    {
      genealogyId: IDS.gNguyen,
      email: 'duy.do@gia-pha.dev',
      role: MembershipRole.MEMBER,
      status: MembershipStatus.PENDING,
      requestNote: 'Cháu nội tại Nam Định, xin phép được duyệt xem cây gia phả.',
    },
    {
      genealogyId: IDS.gNguyen,
      role: MembershipRole.MEMBER,
      email: 'ngoc.ho@gia-pha.dev',
      status: MembershipStatus.PENDING,
      requestNote: 'Xin gia nhập họ Nguyễn để tra cứu thông tin ông bà.',
    },
    {
      genealogyId: IDS.gNguyen,
      role: MembershipRole.MEMBER,
      email: 'khoa.ngo@gia-pha.dev',
      status: MembershipStatus.REJECTED,
      reviewerEmail: 'hey.tacuong@gmail.com',
      requestNote: 'Xin tham gia xem thử sổ gia phả.',
      reviewNote: 'Vui lòng bổ sung thông tin đời ông cha để Ban quản trị đối chiếu.',
    },

    // Họ Vũ (dòng họ độc lập thứ 2)
    {
      genealogyId: IDS.gVu,
      role: MembershipRole.ADMIN,
      email: 'minh.nguyen@gia-pha.dev',
      status: MembershipStatus.APPROVED,
      reviewerEmail: 'minh.nguyen@gia-pha.dev',
      requestNote: 'Quản trị viên dòng họ Vũ (Hải Dương).',
    },
    {
      genealogyId: IDS.gVu,
      role: MembershipRole.ADMIN,
      email: 'linh.tran@gia-pha.dev',
      status: MembershipStatus.APPROVED,
      reviewerEmail: 'minh.nguyen@gia-pha.dev',
      requestNote: 'Quản trị viên đồng phụ trách họ Vũ.',
    },
    {
      genealogyId: IDS.gVu,
      role: MembershipRole.MEMBER,
      email: 'tuan.hoang@gia-pha.dev',
      status: MembershipStatus.APPROVED,
      reviewerEmail: 'minh.nguyen@gia-pha.dev',
      requestNote: 'Thành viên họ Vũ tại Hải Dương.',
    },
    {
      genealogyId: IDS.gVu,
      role: MembershipRole.MEMBER,
      email: 'thao.vu@gia-pha.dev',
      status: MembershipStatus.PENDING,
      requestNote: 'Con cháu họ Vũ xin phép gia nhập gia tộc.',
    },
  ];

  for (const m of membershipSeeds) {
    const userId = usersByEmail.get(m.email);
    if (!userId) continue;
    const reviewerId = m.reviewerEmail ? (usersByEmail.get(m.reviewerEmail) ?? null) : null;
    const reviewedAt = m.status === MembershipStatus.PENDING ? null : new Date();

    await prisma.genealogyMembership.upsert({
      where: { userId_genealogyId: { userId, genealogyId: m.genealogyId } },
      update: {
        reviewedAt,
        role: m.role,
        status: m.status,
        reviewedById: reviewerId,
        requestNote: m.requestNote,
        reviewNote: m.reviewNote ?? null,
      },
      create: {
        userId,
        reviewedAt,
        role: m.role,
        status: m.status,
        reviewedById: reviewerId,
        genealogyId: m.genealogyId,
        requestNote: m.requestNote,
        reviewNote: m.reviewNote ?? null,
      },
    });
  }

  console.warn(
    '6/6 Khởi tạo đề xuất chỉnh sửa, lịch sử thay đổi, mốc lịch sử, sự kiện & lưu trữ...',
  );
  const memberId = usersByEmail.get('tacuong.vuong@gmail.com');
  const huyMemberId = usersByEmail.get('huy.le@gia-pha.dev');
  const approverId = usersByEmail.get('hey.tacuong@gmail.com');
  const vuApproverId = usersByEmail.get('minh.nguyen@gia-pha.dev');

  if (memberId && approverId) {
    await prisma.approvalRequest.upsert({
      where: { id: IDS.approvalPending1 },
      update: {
        entityId: IDS.toi,
        requesterId: memberId,
        status: ApprovalStatus.PENDING,
      },
      create: {
        entityId: IDS.toi,
        entityType: 'Person',
        requesterId: memberId,
        genealogyId: IDS.gNguyen,
        id: IDS.approvalPending1,
        status: ApprovalStatus.PENDING,
        actionType: ApprovalActionType.UPDATE,
        beforeSnapshot: { hometown: 'Nam Định', occupation: 'Kỹ sư phần mềm' },
        reason: 'Cập nhật nơi quán chi tiết và chức danh nghề nghiệp hiện tại.',
        proposedData: {
          fullName: 'Nguyễn Minh Quân',
          hometown: 'Đông An, Nam Định',
          occupation: 'Kiến trúc sư phần mềm',
        },
      },
    });

    await prisma.approvalHistory.upsert({
      update: {},
      where: { id: IDS.approvalHistory1 },
      create: {
        fromStatus: null,
        actorId: memberId,
        id: IDS.approvalHistory1,
        requestId: IDS.approvalPending1,
        toStatus: ApprovalStatus.PENDING,
        note: 'Thành viên gửi yêu cầu chỉnh sửa thông tin cá nhân.',
      },
    });

    if (huyMemberId) {
      await prisma.approvalRequest.upsert({
        where: { id: IDS.approvalPending2 },
        update: {
          entityId: IDS.anhChuaRo1,
          requesterId: huyMemberId,
          status: ApprovalStatus.PENDING,
        },
        create: {
          entityType: 'Person',
          entityId: IDS.anhChuaRo1,
          genealogyId: IDS.gNguyen,
          id: IDS.approvalPending2,
          requesterId: huyMemberId,
          status: ApprovalStatus.PENDING,
          actionType: ApprovalActionType.UPDATE,
          reason: 'Đã đối chiếu năm sinh 2004 trong cuốn gia phả cũ.',
          beforeSnapshot: { birthYear: null, fullName: 'Nguyễn Đình Phong' },
          proposedData: {
            birthYear: 2004,
            hometown: 'Nam Định',
            fullName: 'Nguyễn Đình Phong',
          },
        },
      });

      await prisma.approvalHistory.upsert({
        update: {},
        where: { id: IDS.approvalHistory2 },
        create: {
          fromStatus: null,
          actorId: huyMemberId,
          id: IDS.approvalHistory2,
          requestId: IDS.approvalPending2,
          toStatus: ApprovalStatus.PENDING,
          note: 'Bổ sung năm sinh sau khi tra cứu sổ gốc.',
        },
      });
    }

    await prisma.approvalRequest.upsert({
      where: { id: IDS.approvalDone },
      update: {
        requesterId: memberId,
        reviewerId: approverId,
      },
      create: {
        id: IDS.approvalDone,
        requesterId: memberId,
        entityType: 'Marriage',
        reviewedAt: new Date(),
        reviewerId: approverId,
        entityId: IDS.mChaVoHai,
        genealogyId: IDS.gNguyen,
        status: ApprovalStatus.APPROVED,
        actionType: ApprovalActionType.CREATE,
        reviewNote: 'Đã đối chiếu sổ phả và phê duyệt.',
        reason: 'Ghi nhận thông tin cuộc hôn nhân thứ hai của ông Nguyễn Văn Minh.',
        proposedData: { marriageOrderA: 2, personAId: IDS.cha, personBId: IDS.voHai },
      },
    });

    await prisma.approvalHistory.upsert({
      update: {},
      where: { id: IDS.approvalHistory3 },
      create: {
        fromStatus: null,
        actorId: memberId,
        id: IDS.approvalHistory3,
        requestId: IDS.approvalDone,
        toStatus: ApprovalStatus.PENDING,
        note: 'Gửi đề xuất bổ sung thông tin hôn nhân.',
      },
    });
    await prisma.approvalHistory.upsert({
      update: {},
      where: { id: IDS.approvalHistory4 },
      create: {
        actorId: approverId,
        id: IDS.approvalHistory4,
        requestId: IDS.approvalDone,
        toStatus: ApprovalStatus.APPROVED,
        fromStatus: ApprovalStatus.PENDING,
        note: 'Đã kiểm chứng tư liệu và chấp thuận.',
      },
    });
  }

  const timelines = [
    {
      eventYear: 1890,
      id: IDS.timeline1,
      personId: IDS.kyOng,
      genealogyId: IDS.gNguyen,
      calendar: CalendarType.LUNAR,
      createdById: approverId ?? null,
      datePrecision: DatePrecision.APPROXIMATE,
      title: 'Thủy tổ Nguyễn Công Khởi lập nghiệp tại Nam Định',
      description: 'Khai khẩn điền trang, đặt nền móng cho dòng họ Nguyễn tại làng Đông An.',
    },
    {
      eventYear: 1975,
      id: IDS.timeline2,
      personId: IDS.ongNoi,
      genealogyId: IDS.gNguyen,
      calendar: CalendarType.SOLAR,
      createdById: approverId ?? null,
      datePrecision: DatePrecision.YEAR,
      title: 'Trùng tu từ đường họ Nguyễn lần thứ nhất',
      description: 'Con cháu trong họ đóng góp tu bổ nhà thờ tổ tại quê hương.',
    },
    {
      eventYear: 2026,
      id: IDS.timeline3,
      genealogyId: IDS.gNguyen,
      calendar: CalendarType.SOLAR,
      createdById: approverId ?? null,
      datePrecision: DatePrecision.YEAR,
      title: 'Số hóa toàn bộ phả đồ 7 đời lên hệ thống Gia Phả Việt',
      description: 'Chuẩn hóa dữ liệu thế hệ và lưu trữ tư liệu số của dòng họ.',
    },
    {
      eventYear: 1960,
      personId: IDS.vuTo,
      id: IDS.timelineVu1,
      genealogyId: IDS.gVu,
      calendar: CalendarType.SOLAR,
      createdById: vuApproverId ?? null,
      datePrecision: DatePrecision.YEAR,
      title: 'Lập sổ gia phả họ Vũ tại Hải Dương',
      description: 'Biên chép các thế hệ con cháu cụ Vũ Đình Chính.',
    },
  ];
  for (const t of timelines) {
    await prisma.timelineEvent.upsert({ create: t, update: t, where: { id: t.id } });
  }

  const events = [
    {
      eventDay: 15,
      eventMonth: 8,
      isRecurring: true,
      id: IDS.eventGioTo,
      genealogyId: IDS.gNguyen,
      calendar: CalendarType.LUNAR,
      createdById: approverId ?? null,
      type: EventType.ANCESTOR_WORSHIP,
      location: 'Nhà thờ Tổ họ Nguyễn — Đông An, Nam Định',
      title: 'Đại lễ Giỗ Tổ họ Nguyễn hằng năm (Rằm tháng Tám)',
      description: 'Con cháu quy tụ dâng hương tưởng niệm Thủy tổ và các bậc tiên tổ.',
    },
    {
      eventDay: 10,
      eventMonth: 1,
      isRecurring: true,
      id: IDS.eventHopHo,
      genealogyId: IDS.gNguyen,
      calendar: CalendarType.LUNAR,
      type: EventType.CLAN_MEETING,
      createdById: approverId ?? null,
      title: 'Họp mặt đầu xuân & Mừng thọ',
      location: 'Nhà thờ họ Nguyễn — Nam Định',
      description: 'Tổng kết việc họ đầu năm, khuyến học khuyến tài cho con cháu.',
    },
    {
      eventDay: 12,
      eventMonth: 3,
      eventYear: 2028,
      id: IDS.eventMungTho,
      location: 'Nam Định',
      personId: IDS.bacTrai,
      genealogyId: IDS.gNguyen,
      calendar: CalendarType.SOLAR,
      createdById: approverId ?? null,
      type: EventType.LONGEVITY_CELEBRATION,
      title: 'Lễ mừng thượng thọ 80 tuổi Bác Cả Nguyễn Văn Trưởng',
    },
    {
      eventDay: 3,
      eventMonth: 12,
      isRecurring: true,
      genealogyId: IDS.gVu,
      id: IDS.eventVuGioTo,
      calendar: CalendarType.LUNAR,
      type: EventType.ANCESTOR_WORSHIP,
      createdById: vuApproverId ?? null,
      title: 'Lễ Giỗ Tổ dòng họ Vũ hằng năm',
      location: 'Mộ Trạch, Bình Giang, Hải Dương',
    },
  ];
  for (const ev of events) {
    await prisma.event.upsert({ create: ev, update: ev, where: { id: ev.id } });
  }

  if (memberId) {
    await prisma.eventParticipant.upsert({
      update: { status: RsvpStatus.GOING },
      where: { eventId_userId: { userId: memberId, eventId: IDS.eventGioTo } },
      create: {
        userId: memberId,
        eventId: IDS.eventGioTo,
        status: RsvpStatus.GOING,
        note: 'Gia đình 4 người về dự lễ từ chiều hôm trước.',
      },
    });
  }

  const albums = [
    {
      id: IDS.album1,
      genealogyId: IDS.gNguyen,
      createdById: approverId ?? null,
      title: 'Tư liệu Gia phả chữ Hán & Sắc phong số hóa (1920–1960)',
      description: 'Bản chụp sắc phong, hoành phi, câu đối và cuốn phả gốc của dòng họ Nguyễn.',
    },
    {
      id: IDS.album2,
      genealogyId: IDS.gNguyen,
      createdById: approverId ?? null,
      title: 'Hình ảnh Đại lễ Giỗ Tổ & Họp họ qua các năm',
      description: 'Lưu giữ tư liệu ảnh sum họp con cháu họ Nguyễn.',
    },
    {
      id: IDS.albumVu1,
      genealogyId: IDS.gVu,
      createdById: vuApproverId ?? null,
      title: 'Tư liệu Từ đường họ Vũ — Hải Dương',
      description: 'Ảnh kiến trúc nhà thờ họ và văn bia dòng họ Vũ.',
    },
  ];
  for (const al of albums) {
    await prisma.album.upsert({ create: al, update: al, where: { id: al.id } });
  }

  console.warn(
    'Hoàn tất khởi tạo dữ liệu mẫu Gia Phả: 2 dòng họ nội độc lập (Họ Nguyễn 7 đời & Họ Vũ 3 đời), 35 thành viên, 10 hôn nhân, 36 quan hệ cha mẹ – con, 11 membership (ADMIN & MEMBER), đề xuất phê duyệt, sự kiện & kho tư liệu.',
  );
}

async function runStandalone() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  try {
    await seedGiaPha(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  runStandalone().catch((err) => {
    console.error('GiaPha seed failed:', err);
    process.exit(1);
  });
}
