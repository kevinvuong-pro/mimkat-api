import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';

import {
  type Prisma,
  PrismaClient,
  PushPlatform,
  ConversationType,
  NotificationDeliveryStatus,
} from '../src/generated/prisma/client.js';
import { seedGiaPha } from './seed-giapha.js';

// ============================================================
// HELPERS & DETERMINISTIC UUIDS (UUID v4 compliant)
// ============================================================

function seedUuid(namespace: string, key: number | string): string {
  const hash = crypto.createHash('sha256').update(`gia-pha-seed:${namespace}:${key}`).digest('hex');
  // Format as valid UUID v4 (version=4, variant=8) so @IsUUID('4') DTOs accept every seeded ID
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `4${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function daysAgo(days: number, extraMinutes = 0): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000 - extraMinutes * 60 * 1000);
}

function hoursFromNow(hours: number): Date {
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

function minutesAgo(minutes: number): Date {
  return new Date(Date.now() - minutes * 60 * 1000);
}

function makeDirectPrivateKey(userA: string, userB: string): string {
  return [userA, userB].sort().join(':');
}

// ============================================================
// PHÂN QUYỀN (RBAC) — TIẾNG VIỆT CHUẨN CHO HỆ THỐNG GIA PHẢ + TIN NHẮN + THÔNG BÁO
// ============================================================

const DEFAULT_SEED_PASSWORD = 'Password123!';

const ROLE_GUEST_EMPTY = 'Tài khoản khách (chưa cấp quyền)';

const SYSTEM_ROLES = [
  {
    isSystem: true,
    name: 'system-admin',
    id: '00000000-0000-4000-8000-000000000001',
    description:
      'Quản trị viên hệ thống: quản lý tài khoản, vai trò, danh mục quyền, thông báo hệ thống, nhóm trò chuyện và nhật ký hệ thống (không can thiệp dữ liệu gia phả)',
  },
  {
    name: 'admin',
    isSystem: true,
    id: '00000000-0000-4000-8000-000000000002',
    description:
      'Quản trị viên gia phả: quản lý toàn diện các sổ gia phả, phê duyệt đề xuất, tư liệu sự kiện, tin nhắn, thông báo và phân quyền thành viên',
  },
  {
    name: 'user',
    isSystem: true,
    id: '00000000-0000-4000-8000-000000000003',
    description:
      'Tài khoản người dùng thông thường: gửi yêu cầu tham gia dòng họ/chi họ, tra cứu gia phả được duyệt, gửi đề xuất chỉnh sửa, nhắn tin và nhận thông báo',
  },
  {
    isSystem: true,
    name: 'genealogy-admin',
    id: '00000000-0000-4000-8000-000000000005',
    description:
      'Quản trị viên dòng họ: quản lý toàn bộ dữ liệu, chi họ, phê duyệt thành viên và đề xuất thuộc dòng họ được giao',
  },
  {
    isSystem: true,
    name: 'branch-admin',
    id: '00000000-0000-4000-8000-000000000006',
    description:
      'Quản trị viên chi họ: quản lý thành viên, dữ liệu và phê duyệt đề xuất trong phạm vi chi họ được giao',
  },
  {
    isSystem: true,
    name: 'genealogy-admin',
    id: '00000000-0000-4000-8000-000000000005',
    description:
      'Quản trị viên dòng họ: quản lý toàn bộ dữ liệu, chi họ, phê duyệt thành viên và đề xuất thuộc dòng họ được giao',
  },
  {
    isSystem: true,
    name: 'branch-admin',
    id: '00000000-0000-4000-8000-000000000006',
    description:
      'Quản trị viên chi họ: quản lý thành viên, dữ liệu và phê duyệt đề xuất trong phạm vi chi họ được giao',
  },
] as const;

const CUSTOM_ROLES = [
  {
    name: 'Biên tập viên gia phả',
    id: '00000000-0000-4000-8000-000000000004',
    description:
      'Biên soạn sổ gia phả, chi nhánh, hồ sơ tộc nhân, quan hệ huyết thống – hôn nhân, quy tắc xưng hô và tư liệu dòng họ',
  },
  {
    name: 'Hội đồng phê duyệt gia tộc',
    description:
      'Thẩm định, phê duyệt hoặc từ chối các đề xuất chỉnh sửa phả hệ, đối chiếu danh tính và kiểm tra lịch sử thay đổi',
  },
  {
    name: 'Trưởng chi / Quản lý nhánh',
    description:
      'Cập nhật hồ sơ tộc nhân, quan hệ gia đình trong chi nhánh, tổ chức nhóm trò chuyện chi phái và gửi thông báo việc họ',
  },
  {
    name: 'Quản lý tư liệu & sự kiện dòng họ',
    description:
      'Số hóa sắc phong, gia phả cổ, quản lý bộ sưu tập hình ảnh, mốc lịch sử, lịch giỗ tổ và gửi thông báo sự kiện',
  },
  {
    name: 'Cố vấn phả học & quy tắc xưng hô',
    description:
      'Tra cứu phả hệ và thiết lập bộ quy tắc xưng hô vùng miền hoặc quy ước riêng cho từng dòng họ',
  },
  {
    name: 'Điều phối nhóm trò chuyện',
    description:
      'Tạo và quản lý các phòng trò chuyện trực tuyến của dòng họ, chi nhánh và ban liên lạc',
  },
  {
    name: 'Phụ trách thông báo dòng họ',
    description:
      'Soạn và phát thông báo lịch giỗ tổ, họp họ, tin tức quan trọng tới các thành viên',
  },
  {
    name: 'Giám sát nhật ký & phân quyền',
    description:
      'Xem danh sách người dùng, vai trò, danh mục quyền và đối soát nhật ký lịch sử thay đổi (chỉ xem)',
  },
  {
    name: 'Thành viên chỉ xem tin nhắn',
    description: 'Theo dõi các cuộc hội thoại và thông báo trong dòng họ nhưng không gửi tin nhắn',
  },
  {
    name: 'Khách tham quan gia phả',
    description:
      'Chỉ xem thông tin gia phả, phả đồ, vai vế và sự kiện công khai; không chỉnh sửa hay nhắn tin',
  },
  {
    name: ROLE_GUEST_EMPTY,
    description:
      'Vai trò tối thiểu chưa được gán quyền hạn nào (dùng kiểm thử giới hạn phân quyền)',
  },
] as const;

const SYSTEM_PERMISSIONS = [
  // Phân quyền & Tài khoản (RBAC & Users)
  {
    action: 'read',
    resource: 'roles',
    id: '00000000-0000-4000-8000-000000000101',
    description: 'Xem danh sách và chi tiết các vai trò phân quyền',
  },
  {
    action: 'create',
    resource: 'roles',
    description: 'Tạo vai trò phân quyền mới',
    id: '00000000-0000-4000-8000-000000000102',
  },
  {
    action: 'update',
    resource: 'roles',
    id: '00000000-0000-4000-8000-000000000103',
    description: 'Chỉnh sửa mô tả và danh sách quyền của vai trò',
  },
  {
    action: 'delete',
    resource: 'roles',
    id: '00000000-0000-4000-8000-000000000104',
    description: 'Xóa vai trò tùy chỉnh khỏi hệ thống',
  },
  {
    action: 'read',
    resource: 'permissions',
    id: '00000000-0000-4000-8000-000000000105',
    description: 'Xem danh mục quyền hạn trong hệ thống',
  },
  {
    action: 'manage',
    resource: 'permissions',
    id: '00000000-0000-4000-8000-000000000106',
    description: 'Thêm mới, cập nhật và xóa quyền hạn trong danh mục',
  },
  {
    action: 'read',
    resource: 'users',
    id: '00000000-0000-4000-8000-000000000107',
    description: 'Xem danh sách tài khoản người dùng để quản trị và phân quyền',
  },
  {
    resource: 'users',
    action: 'assign_roles',
    id: '00000000-0000-4000-8000-000000000108',
    description: 'Gán và thu hồi vai trò truy cập cho tài khoản người dùng',
  },

  // Thông báo (Notifications)
  {
    action: 'read',
    resource: 'notifications',
    id: '00000000-0000-4000-8000-000000000201',
    description: 'Xem hộp thư thông báo của tài khoản cá nhân',
  },
  {
    action: 'manage_devices',
    resource: 'notifications',
    id: '00000000-0000-4000-8000-000000000202',
    description: 'Quản lý thiết bị nhận thông báo đẩy của cá nhân',
  },
  {
    action: 'create',
    resource: 'notifications',
    id: '00000000-0000-4000-8000-000000000203',
    description: 'Gửi thông báo hệ thống hoặc thông báo dòng họ tới người dùng',
  },

  // Tin nhắn trực tuyến (Chat)
  {
    action: 'read',
    resource: 'chat',
    id: '00000000-0000-4000-8000-000000000301',
    description: 'Xem danh sách hội thoại và đọc tin nhắn trực tuyến',
  },
  {
    action: 'send',
    resource: 'chat',
    id: '00000000-0000-4000-8000-000000000302',
    description: 'Gửi tin nhắn và bắt đầu cuộc trò chuyện trực tiếp',
  },
  {
    resource: 'chat',
    action: 'manage_groups',
    id: '00000000-0000-4000-8000-000000000304',
    description: 'Tạo nhóm trò chuyện, đổi tên nhóm và quản lý thành viên nhóm',
  },

  // Sổ gia phả & Chi nhánh (Genealogies)
  {
    action: 'read',
    resource: 'genealogies',
    id: '00000000-0000-4000-8000-000000000401',
    description: 'Xem sổ gia phả, chi nhánh, phả đồ truyền thống và sơ đồ họ hàng',
  },
  {
    action: 'create',
    resource: 'genealogies',
    id: '00000000-0000-4000-8000-000000000402',
    description: 'Khởi tạo sổ gia phả mới cho dòng họ',
  },
  {
    action: 'update',
    resource: 'genealogies',
    id: '00000000-0000-4000-8000-000000000403',
    description: 'Cập nhật thông tin sổ gia phả, chi nhánh và ghi danh tộc nhân',
  },
  {
    action: 'delete',
    resource: 'genealogies',
    id: '00000000-0000-4000-8000-000000000404',
    description: 'Xóa chi nhánh hoặc gỡ hồ sơ cá nhân khỏi sổ gia phả',
  },

  // Hồ sơ cá nhân (Persons)
  {
    action: 'read',
    resource: 'persons',
    id: '00000000-0000-4000-8000-000000000501',
    description: 'Xem danh mục hồ sơ cá nhân, tiểu sử và liên kết danh tính',
  },
  {
    action: 'create',
    resource: 'persons',
    id: '00000000-0000-4000-8000-000000000502',
    description: 'Tạo hồ sơ cá nhân mới và đề xuất đối chiếu hồ sơ trùng',
  },
  {
    action: 'update',
    resource: 'persons',
    id: '00000000-0000-4000-8000-000000000503',
    description: 'Chỉnh sửa tiểu sử cá nhân và liên kết tài khoản thành viên',
  },
  {
    action: 'delete',
    resource: 'persons',
    id: '00000000-0000-4000-8000-000000000504',
    description: 'Lưu trữ ẩn hồ sơ cá nhân khỏi danh sách tra cứu',
  },

  // Quan hệ huyết thống & Hôn nhân (Relationships)
  {
    action: 'read',
    resource: 'relationships',
    id: '00000000-0000-4000-8000-000000000601',
    description: 'Xem quan hệ huyết thống cha mẹ – con, anh chị em và hôn nhân',
  },
  {
    action: 'create',
    resource: 'relationships',
    id: '00000000-0000-4000-8000-000000000602',
    description: 'Tạo quan hệ cha mẹ – con, hôn nhân, anh chị em và đính kèm tư liệu chứng cứ',
  },
  {
    action: 'update',
    resource: 'relationships',
    id: '00000000-0000-4000-8000-000000000603',
    description: 'Cập nhật thông tin quan hệ cha mẹ – con và hôn nhân',
  },
  {
    action: 'delete',
    resource: 'relationships',
    id: '00000000-0000-4000-8000-000000000604',
    description: 'Xóa quan hệ cha mẹ – con, hôn nhân và anh chị em',
  },

  // Tra cứu vai vế & Xưng hô (Kinship)
  {
    action: 'read',
    resource: 'kinship',
    id: '00000000-0000-4000-8000-000000000701',
    description: 'Tra cứu vai vế, xưng hô hai chiều và xem bộ quy tắc vùng miền',
  },
  {
    resource: 'kinship',
    action: 'manage_rules',
    id: '00000000-0000-4000-8000-000000000702',
    description: 'Thiết lập quy tắc xưng hô riêng cho từng dòng họ hoặc chi nhánh',
  },

  // Đề xuất & Phê duyệt (Approvals)
  {
    action: 'read',
    resource: 'approvals',
    id: '00000000-0000-4000-8000-000000000801',
    description: 'Xem danh sách đề xuất bổ sung và chỉnh sửa gia phả',
  },
  {
    action: 'create',
    resource: 'approvals',
    id: '00000000-0000-4000-8000-000000000802',
    description: 'Gửi và rút lại đề xuất cập nhật thông tin gia phả',
  },
  {
    action: 'review',
    resource: 'approvals',
    id: '00000000-0000-4000-8000-000000000803',
    description: 'Phê duyệt hoặc từ chối các đề xuất thay đổi gia phả',
  },

  // Tư liệu, Mốc lịch sử & Sự kiện dòng họ (Content)
  {
    action: 'read',
    resource: 'content',
    id: '00000000-0000-4000-8000-000000000901',
    description: 'Xem mốc lịch sử dòng họ, lịch giỗ tổ, sự kiện, bộ sưu tập và tư liệu',
  },
  {
    action: 'manage',
    resource: 'content',
    id: '00000000-0000-4000-8000-000000000902',
    description: 'Tạo và quản lý mốc lịch sử, sự kiện việc họ, bộ sưu tập và tư liệu lưu trữ',
  },
  {
    action: 'rsvp',
    resource: 'content',
    id: '00000000-0000-4000-8000-000000000903',
    description: 'Đăng ký xác nhận tham dự giỗ tổ và sự kiện dòng họ',
  },

  // Nhật ký lịch sử thay đổi (Audit)
  {
    action: 'read',
    resource: 'audit',
    id: '00000000-0000-4000-8000-000000000a01',
    description: 'Xem nhật ký lịch sử thay đổi theo phạm vi phân quyền',
  },

  // Thành viên & Yêu cầu tham gia gia tộc (Memberships)
  {
    action: 'read',
    resource: 'memberships',
    id: '00000000-0000-4000-8000-000000000b01',
    description: 'Xem danh sách thành viên và yêu cầu tham gia dòng họ/chi họ',
  },
  {
    action: 'request',
    resource: 'memberships',
    id: '00000000-0000-4000-8000-000000000b02',
    description: 'Gửi yêu cầu tham gia dòng họ/chi họ',
  },
  {
    action: 'review',
    resource: 'memberships',
    id: '00000000-0000-4000-8000-000000000b03',
    description: 'Phê duyệt hoặc từ chối yêu cầu tham gia dòng họ/chi họ',
  },
  {
    action: 'manage',
    resource: 'memberships',
    id: '00000000-0000-4000-8000-000000000b04',
    description: 'Thay đổi vai trò hoặc xóa thành viên trong dòng họ/chi họ',
  },
] as const;

const ROLE_PERMISSION_MATRIX: Record<string, string[]> = {
  [ROLE_GUEST_EMPTY]: [],
  'Thành viên chỉ xem tin nhắn': ['chat/read', 'notifications/read'],
  'Điều phối nhóm trò chuyện': [
    'chat/read',
    'chat/send',
    'chat/manage_groups',
    'notifications/read',
    'notifications/manage_devices',
  ],
  'Giám sát nhật ký & phân quyền': [
    'roles/read',
    'permissions/read',
    'users/read',
    'genealogies/read',
    'audit/read',
    'notifications/read',
  ],
  'Khách tham quan gia phả': [
    'genealogies/read',
    'persons/read',
    'relationships/read',
    'kinship/read',
    'content/read',
    'notifications/read',
  ],
  'Phụ trách thông báo dòng họ': [
    'users/read',
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'chat/read',
    'chat/send',
  ],
  'Cố vấn phả học & quy tắc xưng hô': [
    'notifications/read',
    'notifications/manage_devices',
    'chat/read',
    'chat/send',
    'genealogies/read',
    'persons/read',
    'relationships/read',
    'kinship/read',
    'kinship/manage_rules',
    'content/read',
  ],
  user: [
    'notifications/read',
    'notifications/manage_devices',
    'chat/read',
    'chat/send',
    'memberships/request',
    'genealogies/read',
    'persons/read',
    'relationships/read',
    'kinship/read',
    'approvals/read',
    'approvals/create',
    'content/read',
    'content/rsvp',
  ],
  'Quản lý tư liệu & sự kiện dòng họ': [
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'chat/read',
    'chat/send',
    'memberships/request',
    'genealogies/read',
    'persons/read',
    'kinship/read',
    'content/read',
    'content/manage',
    'content/rsvp',
  ],
  // Quản trị viên hệ thống: chỉ quản trị nền tảng + tin nhắn + thông báo + nhật ký hệ thống, KHÔNG có bất kỳ quyền gia phả nào
  'system-admin': [
    'roles/read',
    'roles/create',
    'roles/update',
    'roles/delete',
    'permissions/read',
    'permissions/manage',
    'users/read',
    'users/assign_roles',
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'chat/read',
    'chat/send',
    'chat/manage_groups',
    'audit/read',
  ],
  'Hội đồng phê duyệt gia tộc': [
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'chat/read',
    'chat/send',
    'genealogies/read',
    'persons/read',
    'relationships/read',
    'kinship/read',
    'approvals/read',
    'approvals/create',
    'approvals/review',
    'content/read',
    'content/rsvp',
    'audit/read',
  ],
  'Trưởng chi / Quản lý nhánh': [
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'chat/read',
    'chat/send',
    'chat/manage_groups',
    'genealogies/read',
    'genealogies/update',
    'persons/read',
    'persons/create',
    'persons/update',
    'relationships/read',
    'relationships/create',
    'relationships/update',
    'kinship/read',
    'approvals/read',
    'approvals/create',
    'content/read',
    'content/manage',
    'content/rsvp',
  ],
  'Biên tập viên gia phả': [
    'notifications/read',
    'notifications/manage_devices',
    'chat/read',
    'chat/send',
    'genealogies/read',
    'genealogies/create',
    'genealogies/update',
    'persons/read',
    'persons/create',
    'persons/update',
    'relationships/read',
    'relationships/create',
    'relationships/update',
    'relationships/delete',
    'kinship/read',
    'kinship/manage_rules',
    'approvals/read',
    'approvals/create',
    'content/read',
    'content/manage',
    'content/rsvp',
  ],
  'branch-admin': [
    'notifications/read',
    'notifications/manage_devices',
    'chat/read',
    'chat/send',
    'memberships/read',
    'memberships/request',
    'memberships/review',
    'genealogies/read',
    'genealogies/update',
    'persons/read',
    'persons/create',
    'persons/update',
    'relationships/read',
    'relationships/create',
    'relationships/update',
    'kinship/read',
    'approvals/read',
    'approvals/create',
    'approvals/review',
    'content/read',
    'content/manage',
    'content/rsvp',
    'audit/read',
  ],
  'genealogy-admin': [
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'chat/read',
    'chat/send',
    'chat/manage_groups',
    'memberships/read',
    'memberships/request',
    'memberships/review',
    'memberships/manage',
    'genealogies/read',
    'genealogies/create',
    'genealogies/update',
    'genealogies/delete',
    'persons/read',
    'persons/create',
    'persons/update',
    'persons/delete',
    'relationships/read',
    'relationships/create',
    'relationships/update',
    'relationships/delete',
    'kinship/read',
    'kinship/manage_rules',
    'approvals/read',
    'approvals/create',
    'approvals/review',
    'content/read',
    'content/manage',
    'content/rsvp',
    'audit/read',
  ],
  admin: [
    'roles/read',
    'roles/create',
    'roles/update',
    'roles/delete',
    'permissions/read',
    'permissions/manage',
    'users/read',
    'users/assign_roles',
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'chat/read',
    'chat/send',
    'chat/manage_groups',
    'genealogies/read',
    'genealogies/create',
    'genealogies/update',
    'genealogies/delete',
    'persons/read',
    'persons/create',
    'persons/update',
    'persons/delete',
    'relationships/read',
    'relationships/create',
    'relationships/update',
    'relationships/delete',
    'kinship/read',
    'kinship/manage_rules',
    'approvals/read',
    'approvals/create',
    'approvals/review',
    'content/read',
    'content/manage',
    'content/rsvp',
    'audit/read',
    'memberships/read',
    'memberships/request',
    'memberships/review',
    'memberships/manage',
  ],
};

const PRIMARY_USERS = [
  {
    username: 'kevinvuong',
    fullName: 'Vương Cương',
    roles: ['system-admin'],
    phoneNumber: '+84901234567',
    googleId: '118289335179566927292',
    email: 'kevinvuong.work@gmail.com',
    id: '5f3adb76-cc50-4f3c-ac18-77fae230e017',
    avatar: 'https://api.dicebear.com/11.x/jonna-kids/svg?seed=Cesar',
    password: '$2b$12$khxHM8K0XqQLQF.cuYvc0uZ59OYMlbAAlDbZCi9CaGXxqRT4B2Q36',
  },
  {
    googleId: null,
    username: 'heytacuong',
    roles: ['genealogy-admin'],
    phoneNumber: '+84902345678',
    fullName: 'Nguyễn Minh Long',
    email: 'hey.tacuong@gmail.com',
    id: 'b067197d-74de-409e-8b9d-310637347c84',
    avatar: 'https://api.dicebear.com/11.x/jonna-kids/svg?seed=Emil',
    password: '$2b$12$khxHM8K0XqQLQF.cuYvc0uZ59OYMlbAAlDbZCi9CaGXxqRT4B2Q36',
  },
  {
    googleId: null,
    roles: ['user'],
    username: 'tacuong',
    phoneNumber: '+84903456789',
    fullName: 'Nguyễn Minh Quân',
    email: 'tacuong.vuong@gmail.com',
    id: 'd69478ca-a6fa-4b16-904e-43ce5c954f74',
    avatar: 'https://api.dicebear.com/11.x/jonna-kids/svg?seed=Haf',
    password: '$2b$12$TwpwRF.Vrf7dTFeRE0WzkeMqXg0PiEExdT0UAY7HbYdsqh22iZEA2',
  },
] as const;

interface SeedUserSpec {
  key: string;
  email: string;
  roles: string[];
  createdAt?: Date;
  fullName: string;
  isActive?: boolean;
  avatar: null | string;
  hasPassword?: boolean;
  username: null | string;
  googleId?: null | string;
  isEmailVerified?: boolean;
  phoneNumber: null | string;
  verificationToken?: { token: string; expiresAt: Date };
  passwordResetToken?: { token: string; expiresAt: Date };
}

function buildSeedUserSpecs(): SeedUserSpec[] {
  const avatarUrl = (seed: string) =>
    `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(seed)}`;

  return [
    // --- Ban quản trị gia tộc & Ban biên tập ---
    {
      key: 'u01',
      username: 'minhnguyen',
      fullName: 'Vũ Đức Minh',
      roles: ['genealogy-admin'],
      phoneNumber: '+84912000101',
      avatar: avatarUrl('minhnguyen'),
      email: 'minh.nguyen@gia-pha.dev',
    },
    {
      key: 'u02',
      username: 'linhtran',
      fullName: 'Trần Khánh Linh',
      phoneNumber: '+84912000102',
      avatar: avatarUrl('linhtran'),
      email: 'linh.tran@gia-pha.dev',
      roles: ['branch-admin', 'user'],
    },
    {
      key: 'u03',
      roles: ['user'],
      username: 'huyle',
      fullName: 'Lê Quang Huy',
      avatar: avatarUrl('huyle'),
      email: 'huy.le@gia-pha.dev',
      phoneNumber: '+84912000103',
    },
    {
      key: 'u04',
      username: 'anhpham',
      fullName: 'Phạm Phương Anh',
      phoneNumber: '+84912000104',
      avatar: avatarUrl('anhpham'),
      email: 'anh.pham@gia-pha.dev',
      roles: ['branch-admin', 'user'],
    },
    {
      key: 'u05',
      roles: ['user'],
      username: 'tuanhoang',
      fullName: 'Hoàng Anh Tuấn',
      phoneNumber: '+84912000105',
      avatar: avatarUrl('tuanhoang'),
      email: 'tuan.hoang@gia-pha.dev',
    },
    {
      key: 'u06',
      roles: ['user'],
      username: 'thaovu',
      fullName: 'Vũ Thu Thảo',
      avatar: avatarUrl('thaovu'),
      phoneNumber: '+84912000106',
      email: 'thao.vu@gia-pha.dev',
    },
    {
      key: 'u07',
      username: 'namdang',
      fullName: 'Đặng Hải Nam',
      phoneNumber: '+84912000107',
      avatar: avatarUrl('namdang'),
      email: 'nam.dang@gia-pha.dev',
      roles: ['Giám sát nhật ký & phân quyền'],
    },
    {
      key: 'u08',
      username: 'vybui',
      fullName: 'Bùi Thảo Vy',
      avatar: avatarUrl('vybui'),
      email: 'vy.bui@gia-pha.dev',
      phoneNumber: '+84912000108',
      roles: ['Điều phối nhóm trò chuyện', 'user'],
    },

    // --- Thành viên dòng họ đã xác thực ---
    {
      key: 'u09',
      roles: ['user'],
      username: 'duydo',
      fullName: 'Đỗ Bảo Duy',
      avatar: avatarUrl('duydo'),
      email: 'duy.do@gia-pha.dev',
      phoneNumber: '+84912000109',
    },
    {
      key: 'u10',
      roles: ['user'],
      username: 'ngocho',
      fullName: 'Hồ Minh Ngọc',
      avatar: avatarUrl('ngocho'),
      phoneNumber: '+84912000110',
      email: 'ngoc.ho@gia-pha.dev',
    },
    {
      key: 'u11',
      roles: ['user'],
      username: 'khoango',
      fullName: 'Ngô Đăng Khoa',
      phoneNumber: '+84912000111',
      avatar: avatarUrl('khoango'),
      email: 'khoa.ngo@gia-pha.dev',
    },
    {
      key: 'u12',
      roles: ['user'],
      username: 'maiduong',
      fullName: 'Dương Thanh Mai',
      phoneNumber: '+84912000112',
      avatar: avatarUrl('maiduong'),
      email: 'mai.duong@gia-pha.dev',
    },
    {
      key: 'u13',
      roles: ['user'],
      username: 'phucly',
      fullName: 'Lý Gia Phúc',
      avatar: avatarUrl('phucly'),
      phoneNumber: '+84912000113',
      email: 'phuc.ly@gia-pha.dev',
    },
    {
      key: 'u14',
      roles: ['user'],
      username: 'trangvo',
      fullName: 'Võ Huyền Trang',
      phoneNumber: '+84912000114',
      avatar: avatarUrl('trangvo'),
      email: 'trang.vo@gia-pha.dev',
    },
    {
      key: 'u15',
      roles: ['user'],
      username: 'sontruong',
      fullName: 'Trương Thái Sơn',
      phoneNumber: '+84912000115',
      avatar: avatarUrl('sontruong'),
      email: 'son.truong@gia-pha.dev',
    },
    {
      key: 'u16',
      roles: ['user'],
      username: 'nhidinh',
      fullName: 'Đinh Yến Nhi',
      phoneNumber: '+84912000116',
      avatar: avatarUrl('nhidinh'),
      email: 'nhi.dinh@gia-pha.dev',
    },
    {
      key: 'u17',
      avatar: null,
      roles: ['user'],
      username: 'kientrinh',
      phoneNumber: '+84912000117',
      fullName: 'Trịnh Trung Kiên',
      email: 'kien.trinh@gia-pha.dev',
    },
    {
      key: 'u18',
      roles: ['user'],
      phoneNumber: null,
      username: 'hachu',
      fullName: 'Chu Thu Hà',
      avatar: avatarUrl('hachu'),
      email: 'ha.chu@gia-pha.dev',
    },
    {
      key: 'u19',
      roles: ['user'],
      username: 'longphan',
      fullName: 'Phan Thành Long',
      phoneNumber: '+84912000119',
      avatar: avatarUrl('longphan'),
      email: 'long.phan@gia-pha.dev',
    },
    {
      key: 'u20',
      roles: ['user'],
      username: 'chiluong',
      fullName: 'Lương Kim Chi',
      phoneNumber: '+84912000120',
      avatar: avatarUrl('chiluong'),
      email: 'chi.luong@gia-pha.dev',
    },
    {
      key: 'u21',
      roles: ['user'],
      username: 'hungnguyen',
      phoneNumber: '+84912000121',
      fullName: 'Nguyễn Quốc Hưng',
      avatar: avatarUrl('hungnguyen'),
      email: 'hung.nguyen@gia-pha.dev',
    },
    {
      key: 'u22',
      roles: ['user'],
      username: 'lantran',
      fullName: 'Trần Ngọc Lan',
      phoneNumber: '+84912000122',
      avatar: avatarUrl('lantran'),
      email: 'lan.tran@gia-pha.dev',
    },
    {
      key: 'u23',
      username: 'baole',
      fullName: 'Lê Gia Bảo',
      avatar: avatarUrl('baole'),
      email: 'bao.le@gia-pha.dev',
      phoneNumber: '+84912000123',
      roles: ['Khách tham quan gia phả'],
    },
    {
      key: 'u24',
      username: 'huongdoan',
      fullName: 'Đoàn Thu Hương',
      phoneNumber: '+84912000124',
      avatar: avatarUrl('huongdoan'),
      email: 'huong.doan@gia-pha.dev',
      roles: ['Khách tham quan gia phả'],
    },

    // --- Tài khoản đăng nhập qua Google OAuth (password: null) ---
    {
      key: 'u25',
      roles: ['user'],
      phoneNumber: null,
      hasPassword: false,
      username: 'nhatminhle',
      fullName: 'Lê Nhật Minh',
      avatar: avatarUrl('googleonly1'),
      email: 'google.only1@gia-pha.dev',
      googleId: '100000000000000000101',
    },
    {
      key: 'u26',
      roles: ['user'],
      phoneNumber: null,
      hasPassword: false,
      username: 'baotramnguyen',
      fullName: 'Nguyễn Bảo Trâm',
      avatar: avatarUrl('googleonly2'),
      email: 'google.only2@gia-pha.dev',
      googleId: '100000000000000000102',
    },
    {
      key: 'u27',
      username: null,
      roles: ['user'],
      phoneNumber: null,
      hasPassword: false,
      fullName: 'Tạ Quang Vinh',
      avatar: avatarUrl('taquangvinh'),
      email: 'google.only3@gia-pha.dev',
      googleId: '100000000000000000103',
    },
    {
      key: 'u28',
      hasPassword: false,
      username: 'thanhhahoang',
      fullName: 'Hoàng Thanh Hà',
      phoneNumber: '+84912000128',
      avatar: avatarUrl('thanhhahoang'),
      email: 'google.only4@gia-pha.dev',
      googleId: '100000000000000000104',
      roles: ['Phụ trách thông báo dòng họ'],
    },

    // --- Tài khoản kết hợp Mật khẩu + Google ---
    {
      key: 'u29',
      hasPassword: true,
      username: 'hoangquanpham',
      fullName: 'Phạm Hoàng Quân',
      phoneNumber: '+84912000129',
      avatar: avatarUrl('hybriduser1'),
      email: 'hybrid.user1@gia-pha.dev',
      googleId: '100000000000000000201',
      roles: ['user', 'Điều phối nhóm trò chuyện'],
    },
    {
      key: 'u30',
      hasPassword: true,
      username: 'ngochanvu',
      fullName: 'Vũ Ngọc Hân',
      phoneNumber: '+84912000130',
      avatar: avatarUrl('hybriduser2'),
      roles: ['Biên tập viên gia phả'],
      email: 'hybrid.user2@gia-pha.dev',
      googleId: '100000000000000000202',
    },

    // --- Thành viên chỉ xem tin nhắn (không gửi tin nhắn) ---
    {
      key: 'u31',
      phoneNumber: null,
      fullName: 'Trần Văn Điền',
      username: 'chatobserver1',
      email: 'observer1@gia-pha.dev',
      avatar: avatarUrl('chatobserver1'),
      roles: ['Thành viên chỉ xem tin nhắn'],
    },
    {
      key: 'u32',
      phoneNumber: null,
      fullName: 'Lê Thị Hiền',
      username: 'chatobserver2',
      email: 'observer2@gia-pha.dev',
      avatar: avatarUrl('chatobserver2'),
      roles: ['Thành viên chỉ xem tin nhắn'],
    },

    // --- Tài khoản chưa xác thực email (token còn hiệu lực) ---
    {
      key: 'u33',
      avatar: null,
      roles: ['user'],
      phoneNumber: null,
      createdAt: daysAgo(1),
      isEmailVerified: false,
      username: 'chuaxacthuc1',
      fullName: 'Nguyễn Minh Tân',
      email: 'unverified.new1@gia-pha.dev',
      verificationToken: { expiresAt: hoursFromNow(24), token: 'seed-verify-token-valid-1' },
    },
    {
      key: 'u34',
      avatar: null,
      roles: ['user'],
      phoneNumber: null,
      createdAt: daysAgo(2),
      isEmailVerified: false,
      fullName: 'Trần Hải Yến',
      username: 'chuaxacthuc2',
      email: 'unverified.new2@gia-pha.dev',
      verificationToken: { expiresAt: hoursFromNow(12), token: 'seed-verify-token-valid-2' },
    },

    // --- Tài khoản chưa xác thực quá hạn (>14 ngày, kiểm thử CleanupService) ---
    {
      key: 'u35',
      avatar: null,
      roles: ['user'],
      phoneNumber: null,
      createdAt: daysAgo(20),
      isEmailVerified: false,
      fullName: 'Phạm Văn Tùng',
      username: 'quahanxacthuc1',
      email: 'unverified.stale1@gia-pha.dev',
      verificationToken: { expiresAt: daysAgo(18), token: 'seed-verify-token-expired-1' },
    },
    {
      key: 'u36',
      avatar: null,
      roles: ['user'],
      phoneNumber: null,
      createdAt: daysAgo(27),
      isEmailVerified: false,
      fullName: 'Lê Hồng Nhung',
      username: 'quahanxacthuc2',
      email: 'unverified.stale2@gia-pha.dev',
      verificationToken: { expiresAt: daysAgo(25), token: 'seed-verify-token-expired-2' },
    },

    // --- Tài khoản đang đặt lại mật khẩu (còn hạn & hết hạn) ---
    {
      key: 'u37',
      roles: ['user'],
      username: 'quenmatkhau1',
      fullName: 'Phạm Hữu Phước',
      phoneNumber: '+84912000137',
      avatar: avatarUrl('resetactive'),
      email: 'reset.active@gia-pha.dev',
      passwordResetToken: { expiresAt: hoursFromNow(2), token: 'seed-reset-token-valid-1' },
    },
    {
      key: 'u38',
      roles: ['user'],
      username: 'quenmatkhau2',
      fullName: 'Đỗ Mạnh Cường',
      phoneNumber: '+84912000138',
      avatar: avatarUrl('resetexpired'),
      email: 'reset.expired@gia-pha.dev',
      passwordResetToken: { expiresAt: daysAgo(1), token: 'seed-reset-token-expired-1' },
    },

    // --- Tài khoản tạm khóa (isActive: false) ---
    {
      key: 'u39',
      avatar: null,
      isActive: false,
      roles: ['user'],
      phoneNumber: null,
      username: 'tamkhoa1',
      fullName: 'Nguyễn Văn Tạm Khóa',
      email: 'inactive.user1@gia-pha.dev',
    },
    {
      key: 'u40',
      avatar: null,
      isActive: false,
      phoneNumber: null,
      username: 'tamkhoa2',
      fullName: 'Trần Thị Tạm Ngưng',
      roles: ['Biên tập viên gia phả'],
      email: 'inactive.user2@gia-pha.dev',
    },

    // --- Tài khoản chưa gán vai trò / Vai trò khách rỗng (kiểm thử từ chối RBAC) ---
    {
      roles: [],
      key: 'u41',
      phoneNumber: null,
      username: 'chuaphanquyen',
      avatar: avatarUrl('noroleuser'),
      email: 'norole.user@gia-pha.dev',
      fullName: 'Người Dùng Chưa Phân Quyền',
    },
    {
      key: 'u42',
      phoneNumber: null,
      roles: [ROLE_GUEST_EMPTY],
      username: 'khachtrainghiem',
      fullName: 'Khách Trải Nghiệm',
      avatar: avatarUrl('guestuser'),
      email: 'guest.user@gia-pha.dev',
    },
  ];
}

// ============================================================
// THIẾT BỊ & ĐỊA ĐIỂM PHIÊN ĐĂNG NHẬP (TIẾNG VIỆT)
// ============================================================

const DEVICE_PRESETS = [
  {
    deviceType: 'web',
    latitude: 21.028511,
    longitude: 105.804817,
    ipAddress: '14.232.164.21',
    platform: PushPlatform.WEB,
    location: 'Thành phố Hà Nội, Việt Nam',
    deviceName: 'Máy tính MacBook Pro (Trình duyệt Chrome)',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  {
    deviceType: 'web',
    latitude: 10.823099,
    longitude: 106.629664,
    ipAddress: '113.161.72.88',
    platform: PushPlatform.WEB,
    location: 'Thành phố Hồ Chí Minh, Việt Nam',
    deviceName: 'Máy tính Windows 11 (Trình duyệt Edge)',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  },
  {
    latitude: 16.054407,
    deviceType: 'mobile',
    longitude: 108.202167,
    ipAddress: '117.5.142.33',
    platform: PushPlatform.IOS,
    deviceName: 'Điện thoại iPhone 16 Pro',
    location: 'Thành phố Đà Nẵng, Việt Nam',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
  {
    latitude: 20.420001,
    deviceType: 'mobile',
    longitude: 106.168333,
    ipAddress: '171.244.19.104',
    platform: PushPlatform.ANDROID,
    location: 'Tỉnh Nam Định, Việt Nam',
    deviceName: 'Điện thoại Samsung Galaxy S25',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    latitude: 16.463713,
    deviceType: 'tablet',
    longitude: 107.590866,
    ipAddress: '103.28.248.15',
    platform: PushPlatform.IOS,
    location: 'Thành phố Huế, Việt Nam',
    deviceName: 'Máy tính bảng iPad Pro',
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
  {
    latitude: 10.045162,
    deviceType: 'desktop',
    longitude: 105.746857,
    ipAddress: '14.169.18.92',
    platform: PushPlatform.WEB,
    location: 'Thành phố Cần Thơ, Việt Nam',
    deviceName: 'Máy tính để bàn Linux (Trình duyệt Firefox)',
    userAgent: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0',
  },
  {
    latitude: 20.844912,
    deviceType: 'mobile',
    longitude: 106.688084,
    ipAddress: '113.190.114.66',
    platform: PushPlatform.ANDROID,
    deviceName: 'Điện thoại Xiaomi 14',
    location: 'Thành phố Hải Phòng, Việt Nam',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
];

// ============================================================
// MẪU TIN NHẮN & THÔNG BÁO TIẾNG VIỆT (GIA PHẢ + TIN NHẮN + THÔNG BÁO)
// ============================================================

const SAMPLE_CHAT_MESSAGES = [
  'Kính chào cô chú anh chị trong ban liên lạc, hôm nay tiến độ số hóa sổ phả tới đâu rồi ạ?',
  'Mình vừa bổ sung xong bản chụp gia phả cổ Chi Trưởng và đối chiếu năm sinh Âm lịch các cụ đời thứ 3.',
  'Con cháu các nhánh vừa kiểm tra tính năng tra cứu vai vế xưng hô Bắc – Trung – Nam, hiển thị rất rõ ràng!',
  'Nhờ Hội đồng phê duyệt xem giúp đề xuất cập nhật thứ tự sinh cho hai anh em ở Chi Trưởng nhé.',
  'Năm nay lễ Giỗ Tổ ngày 15 tháng 8 Âm lịch dự kiến tập trung tại Từ đường lúc 08:00 sáng phải không ạ?',
  'Đúng rồi bác ơi, Ban tổ chức đã gửi thông báo đẩy tới các gia đình để mọi người đăng ký tham dự sớm.',
  'Gia đình cháu ở Hà Nội đăng ký về quê Nam Định từ chiều hôm trước để phụ dọn dẹp nhà thờ Tổ ạ.',
  'Tuyệt quá, nhớ nhắc các em bật thông báo trên điện thoại để nhận lịch họp họ chi tiết nhé!',
  'Mình vừa tạo thêm phòng trò chuyện riêng cho Chi Thứ để bà con tiện trao đổi việc mừng thọ đầu xuân.',
  'Đã kiểm tra phân quyền mới: Quản trị viên hệ thống chỉ quản lý tài khoản và phân quyền nền tảng, không can thiệp vào dữ liệu gia phả riêng của các dòng họ.',
  'Mình vừa gửi thông báo nhắc lịch họp mặt đầu xuân tới toàn thể thành viên, mọi người kiểm tra hộp thư thông báo nhé.',
  'Cháu nhận được thông báo ngay trên điện thoại rồi ạ, bấm vào là mở thẳng trang sự kiện dòng họ luôn 👍',
  'Các bác bên họ Trần ở Huế cũng đã hoàn thiện phần liên kết gia phả bên ngoại qua hồ sơ cụ bà Trần Thị Lan.',
  'Cảm ơn Ban biên tập, nhờ vậy con cháu tra cứu quan hệ Nội – Ngoại và thông gia rất mạch lạc.',
  'Đây là tin nhắn tổng hợp nội dung dài để kiểm thử hiển thị tóm tắt danh sách hội thoại và thông báo đẩy trên cả trình duyệt máy tính lẫn điện thoại: khi thành viên ngoại tuyến, hệ thống tự động rút gọn nội dung dài quá giới hạn để thông báo luôn gọn gàng, dễ đọc.',
  'Mọi người lưu ý khi thấy hai hồ sơ trùng họ tên thì gửi yêu cầu đối chiếu chứ không tự ý gộp nhé!',
  'Chốt lịch họp Ban biên tập gia phả vào 20:00 tối thứ Bảy tuần này qua nhóm trò chuyện trực tuyến.',
  'Mình đang dở việc một chút, lát nữa mình gửi thêm ảnh bia mộ và sắc phong vào kho tư liệu nhé.',
  'Nhất trí ạ, khi nào tải lên xong anh nhắn vào nhóm để mọi người cùng kiểm chứng.',
  'Cảm ơn sự chung tay gìn giữ cội nguồn của toàn thể cô chú và anh chị em trong họ!',
];

const NOTIFICATION_TEMPLATES = [
  {
    url: '/events',
    type: 'clan.event_reminder',
    title: 'Nhắc lịch Giỗ Tổ dòng họ hằng năm',
    metadata: { calendar: 'LUNAR', category: 'gioto' },
    body: 'Lễ Giỗ Tổ ngày 15 tháng 8 Âm lịch sẽ cử hành tại Nhà thờ Tổ. Mời con cháu các chi xác nhận tham dự.',
  },
  {
    url: '/approvals',
    type: 'genealogy.approval_submitted',
    metadata: { action: 'approval_pending' },
    title: 'Có đề xuất cập nhật gia phả mới',
    body: 'Một thành viên trong họ vừa gửi đề xuất bổ sung thông tin phả hệ đang chờ Hội đồng gia tộc xét duyệt.',
  },
  {
    url: '/sessions',
    type: 'security.new_login',
    title: 'Phát hiện đăng nhập trên thiết bị mới',
    metadata: { deviceType: 'web', location: 'Hà Nội' },
    body: 'Tài khoản của bạn vừa đăng nhập trên Máy tính MacBook Pro tại Thành phố Hà Nội, Việt Nam.',
  },
  {
    type: 'role.assigned',
    url: '/notifications',
    metadata: { source: 'rbac' },
    title: 'Cập nhật vai trò và quyền truy cập',
    body: 'Quản trị viên vừa cập nhật vai trò phân quyền cho tài khoản của bạn trên hệ thống.',
  },
  {
    url: '/messages',
    type: 'chat.mention',
    metadata: { mention: true },
    title: 'Bạn có tin nhắn nhắc tên trong nhóm',
    body: 'Nguyễn Đức Minh đã nhắc đến bạn trong nhóm trò chuyện "Ban Liên lạc Gia phả Dòng họ".',
  },
  {
    url: '/messages',
    type: 'chat.group_invite',
    metadata: { action: 'group_invite' },
    title: 'Mời tham gia nhóm trò chuyện dòng họ',
    body: 'Bạn vừa được thêm vào phòng trò chuyện "Ban Tổ chức Lễ Giỗ Tổ & Việc họ".',
  },
  {
    url: '/home',
    type: 'account.welcome',
    metadata: { onboarding: true },
    title: 'Chào mừng bạn tham gia hệ thống Gia phả!',
    body: 'Hãy bật nhận thông báo đẩy trên thiết bị để không bỏ lỡ lịch giỗ tổ, việc họ và tin nhắn từ người thân.',
  },
  {
    url: '/notifications',
    type: 'system.maintenance',
    title: 'Thông báo bảo trì hệ thống định kỳ',
    metadata: { windowMinutes: 30, severity: 'thong-tin' },
    body: 'Hệ thống sẽ bảo trì nâng cấp máy chủ từ 02:00 đến 02:30 sáng Chủ nhật để đảm bảo an toàn dữ liệu.',
  },
  {
    url: '/archive',
    type: 'archive.new_document',
    metadata: { section: 'tu-lieu-co' },
    title: 'Tư liệu gia phả cổ mới được số hóa',
    body: 'Ban tư liệu vừa đăng tải bộ ảnh chụp sắc phong và sổ gia phả chữ Hán lên kho lưu trữ dòng họ.',
  },
] as const;

// ============================================================
// MAIN SEED LOGIC
// ============================================================

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run prisma seed');
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });

  try {
    console.warn(
      'Đang khởi tạo dữ liệu mẫu toàn diện (Phân quyền, Tài khoản, Tin nhắn, Thông báo)...',
    );

    // Clean ephemeral runtime tables so seed can safely re-run idempotently without wiping genealogy trees
    await prisma.notificationDelivery.deleteMany();
    await prisma.notification.deleteMany();
    await prisma.chatMessage.deleteMany();
    await prisma.conversationMember.deleteMany();
    await prisma.conversation.deleteMany();
    await prisma.fcmToken.deleteMany();
    await prisma.session.deleteMany();

    // ----------------------------------------------------------
    // 1. VAI TRÒ & QUYỀN HẠN (RBAC 100% TIẾNG VIỆT)
    // ----------------------------------------------------------
    const roleIdByName = new Map<string, string>();
    const permissionIdByCode = new Map<string, string>();

    const validPermissionIds = SYSTEM_PERMISSIONS.map((p) => p.id);
    await prisma.permission.deleteMany({
      where: { id: { notIn: validPermissionIds } },
    });

    for (const perm of SYSTEM_PERMISSIONS) {
      permissionIdByCode.set(`${perm.resource}/${perm.action}`, perm.id);
      await prisma.permission.upsert({
        where: { id: perm.id },
        update: {
          action: perm.action,
          resource: perm.resource,
          description: perm.description,
        },
        create: {
          id: perm.id,
          action: perm.action,
          resource: perm.resource,
          description: perm.description,
        },
      });
    }

    const allSeededRoleIds: string[] = [];

    for (const role of SYSTEM_ROLES) {
      roleIdByName.set(role.name, role.id);
      allSeededRoleIds.push(role.id);
      await prisma.role.upsert({
        where: { id: role.id },
        update: {
          name: role.name,
          isSystem: role.isSystem,
          description: role.description,
        },
        create: {
          id: role.id,
          name: role.name,
          isSystem: role.isSystem,
          description: role.description,
        },
      });
    }

    for (const role of CUSTOM_ROLES) {
      const id = 'id' in role && role.id ? role.id : seedUuid('role', role.name);
      roleIdByName.set(role.name, id);
      allSeededRoleIds.push(id);
      await prisma.role.upsert({
        where: { id },
        update: {
          isSystem: false,
          name: role.name,
          description: role.description,
        },
        create: {
          id,
          isSystem: false,
          name: role.name,
          description: role.description,
        },
      });
    }

    // Remove obsolete non-system roles from older English seeds
    await prisma.role.deleteMany({
      where: {
        isSystem: false,
        id: { notIn: allSeededRoleIds },
      },
    });

    // Synchronize exact role-permission mappings
    await prisma.rolePermission.deleteMany({
      where: { roleId: { in: allSeededRoleIds } },
    });

    const rolePermissionPairs: Prisma.RolePermissionCreateManyInput[] = [];
    for (const [roleName, permCodes] of Object.entries(ROLE_PERMISSION_MATRIX)) {
      const roleId = roleIdByName.get(roleName);
      if (!roleId) continue;
      for (const code of permCodes) {
        const permissionId = permissionIdByCode.get(code);
        if (!permissionId) continue;
        rolePermissionPairs.push({ roleId, permissionId });
      }
    }

    await prisma.rolePermission.createMany({
      skipDuplicates: true,
      data: rolePermissionPairs,
    });

    // ----------------------------------------------------------
    // 2. NGƯỜI DÙNG & GÁN VAI TRÒ (SYSTEM ADMIN ĐỘC LẬP, KHÔNG LIÊN KẾT PERSON)
    // ----------------------------------------------------------
    const defaultPasswordHash = await bcrypt.hash(DEFAULT_SEED_PASSWORD, 12);
    const userIdByEmail = new Map<string, string>();
    const activeVerifiedUserIds: string[] = [];

    for (const primary of PRIMARY_USERS) {
      await prisma.user.upsert({
        where: { id: primary.id },
        update: {
          isActive: true,
          email: primary.email,
          isEmailVerified: true,
          avatar: primary.avatar,
          fullName: primary.fullName,
          googleId: primary.googleId,
          password: primary.password,
          username: primary.username,
          phoneNumber: primary.phoneNumber,
        },
        create: {
          id: primary.id,
          isActive: true,
          email: primary.email,
          isEmailVerified: true,
          avatar: primary.avatar,
          fullName: primary.fullName,
          googleId: primary.googleId,
          password: primary.password,
          username: primary.username,
          phoneNumber: primary.phoneNumber,
        },
      });
      userIdByEmail.set(primary.email, primary.id);
      activeVerifiedUserIds.push(primary.id);
    }

    const kevinId = userIdByEmail.get('kevinvuong.work@gmail.com')!;
    const heyId = userIdByEmail.get('hey.tacuong@gmail.com')!;
    const taCuongId = userIdByEmail.get('tacuong.vuong@gmail.com')!;

    // Guarantee system-admin never has any genealogy membership
    await prisma.genealogyMembership.deleteMany({ where: { userId: kevinId } });

    const userRoleRows: Prisma.UserRoleCreateManyInput[] = [
      {
        userId: kevinId,
        assignedBy: kevinId,
        roleId: roleIdByName.get('system-admin')!,
      },
      {
        userId: heyId,
        assignedBy: kevinId,
        roleId: roleIdByName.get('genealogy-admin')!,
      },
      {
        assignedBy: heyId,
        userId: taCuongId,
        roleId: roleIdByName.get('user')!,
      },
    ];

    const seedSpecs = buildSeedUserSpecs();
    const allSeededUserIds = [kevinId, heyId, taCuongId];

    for (let i = 0; i < seedSpecs.length; i++) {
      const spec = seedSpecs[i];
      const userId = seedUuid('user', spec.key);
      allSeededUserIds.push(userId);
      const isActive = spec.isActive ?? true;
      const isEmailVerified = spec.isEmailVerified ?? true;
      const hasPassword = spec.hasPassword ?? true;

      const userData = {
        isActive,
        isEmailVerified,
        email: spec.email,
        avatar: spec.avatar,
        fullName: spec.fullName,
        username: spec.username,
        phoneNumber: spec.phoneNumber,
        googleId: spec.googleId ?? null,
        password: hasPassword ? defaultPasswordHash : null,
        createdAt: spec.createdAt ?? daysAgo(35 - (i % 30)),
        verificationTokenExpiry: spec.verificationToken?.expiresAt ?? null,
        passwordResetTokenExpiry: spec.passwordResetToken?.expiresAt ?? null,
        verificationTokenDigest: spec.verificationToken
          ? sha256Hex(spec.verificationToken.token)
          : null,
        passwordResetTokenDigest: spec.passwordResetToken
          ? sha256Hex(spec.passwordResetToken.token)
          : null,
      };

      await prisma.user.upsert({
        update: userData,
        where: { id: userId },
        create: { id: userId, ...userData },
      });

      userIdByEmail.set(spec.email, userId);
      if (
        isActive &&
        isEmailVerified &&
        spec.roles.length > 0 &&
        !spec.roles.includes(ROLE_GUEST_EMPTY)
      ) {
        activeVerifiedUserIds.push(userId);
      }

      for (const roleName of spec.roles) {
        const roleId = roleIdByName.get(roleName);
        if (!roleId) continue;
        userRoleRows.push({
          roleId,
          userId,
          assignedAt: daysAgo(25 - (i % 20)),
          assignedBy: roleName === 'user' ? null : i % 2 === 0 ? kevinId : heyId,
        });
      }
    }

    await prisma.userRole.deleteMany({
      where: { userId: { in: allSeededUserIds } },
    });
    await prisma.userRole.createMany({ data: userRoleRows, skipDuplicates: true });

    // Seed system-level RBAC audit logs so system-admin sees platform audit history
    const systemAuditSpecs = [
      {
        actorId: kevinId,
        entityType: 'Role',
        action: 'SEED_INIT',
        createdAt: daysAgo(30),
        id: seedUuid('sys-audit', 'rbac-init'),
        entityId: roleIdByName.get('system-admin')!,
        reason: 'Khởi tạo danh mục vai trò và quyền hạn hệ thống bằng tiếng Việt',
        afterData: {
          name: 'system-admin',
          description: 'Quản trị viên hệ thống độc lập với dữ liệu gia phả',
        },
      },
      {
        entityId: heyId,
        actorId: kevinId,
        action: 'ASSIGN_ROLES',
        createdAt: daysAgo(28),
        entityType: 'UserRole',
        afterData: { roles: ['admin'] },
        beforeData: { roles: ['user'] },
        id: seedUuid('sys-audit', 'assign-admin'),
        reason: 'Bổ nhiệm tài khoản Quản trị viên gia phả phụ trách các dòng họ',
      },
      {
        action: 'CREATE',
        actorId: kevinId,
        entityType: 'Role',
        createdAt: daysAgo(26),
        id: seedUuid('sys-audit', 'create-council'),
        entityId: roleIdByName.get('Hội đồng phê duyệt gia tộc')!,
        reason: 'Thiết lập vai trò Hội đồng phê duyệt gia tộc cho ban thẩm định phả hệ',
        afterData: {
          name: 'Hội đồng phê duyệt gia tộc',
          description: 'Thẩm định, phê duyệt hoặc từ chối các đề xuất chỉnh sửa phả hệ',
        },
      },
    ];

    for (const log of systemAuditSpecs) {
      await prisma.auditLog.upsert({
        where: { id: log.id },
        update: {
          source: 'SEED',
          genealogyId: null,
          action: log.action,
          reason: log.reason,
          actorId: log.actorId,
          entityId: log.entityId,
          afterData: log.afterData,
          entityType: log.entityType,
          beforeData: 'beforeData' in log ? log.beforeData : undefined,
        },
        create: {
          id: log.id,
          source: 'SEED',
          genealogyId: null,
          action: log.action,
          reason: log.reason,
          actorId: log.actorId,
          entityId: log.entityId,
          afterData: log.afterData,
          createdAt: log.createdAt,
          entityType: log.entityType,
          beforeData: 'beforeData' in log ? log.beforeData : undefined,
        },
      });
    }

    const minhId = userIdByEmail.get('minh.nguyen@gia-pha.dev')!;
    const linhId = userIdByEmail.get('linh.tran@gia-pha.dev')!;
    const huyId = userIdByEmail.get('huy.le@gia-pha.dev')!;
    const anhId = userIdByEmail.get('anh.pham@gia-pha.dev')!;
    const tuanId = userIdByEmail.get('tuan.hoang@gia-pha.dev')!;
    const thaoId = userIdByEmail.get('thao.vu@gia-pha.dev')!;
    const namId = userIdByEmail.get('nam.dang@gia-pha.dev')!;
    const vyId = userIdByEmail.get('vy.bui@gia-pha.dev')!;

    // ----------------------------------------------------------
    // 3. PHIÊN ĐĂNG NHẬP (SESSIONS)
    // ----------------------------------------------------------
    interface SeedSessionPlan {
      id: string;
      userId: string;
      expired: boolean;
      createFcm?: boolean;
      presetIndex: number;
      fcmRevoked?: boolean;
      createdDaysAgo: number;
      absoluteExpired?: boolean;
      lastUsedMinutesAgo: number;
      fcmNeverSucceeded?: boolean;
    }

    const sessionPlans: SeedSessionPlan[] = [];

    for (const [uIdx, uid] of [kevinId, heyId, taCuongId].entries()) {
      for (let s = 0; s < 5; s++) {
        sessionPlans.push({
          userId: uid,
          expired: false,
          createFcm: s < 4,
          fcmRevoked: s === 3,
          createdDaysAgo: s * 3 + 1,
          fcmNeverSucceeded: s === 2,
          lastUsedMinutesAgo: s * 45 + 5,
          presetIndex: (uIdx + s) % DEVICE_PRESETS.length,
          id: seedUuid('session', `primary-${uIdx}-active-${s}`),
        });
      }
      sessionPlans.push({
        userId: uid,
        expired: true,
        createFcm: true,
        createdDaysAgo: 35,
        absoluteExpired: uIdx === 0,
        lastUsedMinutesAgo: 15 * 24 * 60,
        presetIndex: (uIdx + 5) % DEVICE_PRESETS.length,
        id: seedUuid('session', `primary-${uIdx}-expired`),
      });
    }

    for (let s = 0; s < 11; s++) {
      sessionPlans.push({
        expired: false,
        userId: minhId,
        createFcm: s < 3,
        fcmRevoked: s === 2,
        createdDaysAgo: s + 1,
        lastUsedMinutesAgo: s * 30 + 10,
        presetIndex: s % DEVICE_PRESETS.length,
        id: seedUuid('session', `minh-concurrent-${s}`),
      });
    }

    const otherUsers = activeVerifiedUserIds.filter(
      (id) => id !== kevinId && id !== heyId && id !== taCuongId && id !== minhId,
    );
    otherUsers.forEach((uid, idx) => {
      sessionPlans.push({
        userId: uid,
        expired: false,
        createFcm: idx < 22,
        fcmRevoked: idx % 7 === 0,
        createdDaysAgo: (idx % 12) + 1,
        fcmNeverSucceeded: idx % 5 === 0,
        lastUsedMinutesAgo: (idx % 24) * 20 + 5,
        presetIndex: idx % DEVICE_PRESETS.length,
        id: seedUuid('session', `other-${idx}-a`),
      });

      if (idx % 2 === 0) {
        sessionPlans.push({
          userId: uid,
          expired: false,
          createFcm: idx < 12,
          createdDaysAgo: (idx % 8) + 2,
          lastUsedMinutesAgo: (idx % 15) * 35 + 15,
          id: seedUuid('session', `other-${idx}-b`),
          presetIndex: (idx + 2) % DEVICE_PRESETS.length,
        });
      }

      if (idx % 4 === 0) {
        sessionPlans.push({
          userId: uid,
          expired: true,
          createdDaysAgo: 32,
          createFcm: idx < 8,
          absoluteExpired: idx % 8 === 0,
          lastUsedMinutesAgo: 12 * 24 * 60,
          presetIndex: (idx + 3) % DEVICE_PRESETS.length,
          id: seedUuid('session', `other-${idx}-expired`),
        });
      }
    });

    const sessionRows: Prisma.SessionCreateManyInput[] = [];
    const batchSize = 20;
    for (let i = 0; i < sessionPlans.length; i += batchSize) {
      const batch = sessionPlans.slice(i, i + batchSize);
      const hashes = await Promise.all(
        batch.map((plan) => bcrypt.hash(sha256Hex(`seed-refresh-token:${plan.id}`), 10)),
      );
      batch.forEach((plan, j) => {
        const preset = DEVICE_PRESETS[plan.presetIndex];
        const createdAt = daysAgo(plan.createdDaysAgo);
        const lastUsedAt = minutesAgo(plan.lastUsedMinutesAgo);
        const expiresAt = plan.expired ? daysAgo(2) : daysFromNow(7);
        const absoluteExpiresAt = plan.absoluteExpired ? daysAgo(1) : daysFromNow(30);

        sessionRows.push({
          createdAt,
          expiresAt,
          lastUsedAt,
          id: plan.id,
          absoluteExpiresAt,
          userId: plan.userId,
          latitude: preset.latitude,
          location: preset.location,
          ipAddress: preset.ipAddress,
          longitude: preset.longitude,
          refreshTokenHash: hashes[j],
          userAgent: preset.userAgent,
          deviceName: preset.deviceName,
          deviceType: preset.deviceType,
        });
      });
    }

    await prisma.session.createMany({ data: sessionRows });

    // ----------------------------------------------------------
    // 4. THIẾT BỊ THÔNG BÁO ĐẨY (FCM TOKENS)
    // ----------------------------------------------------------
    const fcmRows: Prisma.FcmTokenCreateManyInput[] = [];
    const fcmTokensByUser = new Map<string, { id: string; expired: boolean; revoked: boolean }[]>();

    for (const plan of sessionPlans) {
      if (!plan.createFcm) continue;
      const preset = DEVICE_PRESETS[plan.presetIndex];
      const fcmId = seedUuid('fcm', plan.id);
      const tokenString = `seed_fcm_${preset.platform.toLowerCase()}_${sha256Hex(plan.id).slice(0, 48)}`;
      const createdAt = daysAgo(plan.createdDaysAgo);
      const lastUsedAt = minutesAgo(plan.lastUsedMinutesAgo);

      fcmRows.push({
        createdAt,
        id: fcmId,
        lastUsedAt,
        sessionId: plan.id,
        token: tokenString,
        userId: plan.userId,
        platform: preset.platform,
        userAgent: preset.userAgent,
        deviceName: preset.deviceName,
        deviceType: preset.deviceType,
        revokedAt: plan.fcmRevoked ? daysAgo(1) : null,
        lastSuccessAt:
          plan.fcmNeverSucceeded || plan.fcmRevoked
            ? null
            : minutesAgo(plan.lastUsedMinutesAgo + 10),
      });

      const list = fcmTokensByUser.get(plan.userId) ?? [];
      list.push({ id: fcmId, expired: plan.expired, revoked: Boolean(plan.fcmRevoked) });
      fcmTokensByUser.set(plan.userId, list);
    }

    await prisma.fcmToken.createMany({ data: fcmRows });

    // ----------------------------------------------------------
    // 5. TIN NHẮN TRỰC TUYẾN (HỘI THOẠI TRỰC TIẾP & NHÓM DÒNG HỌ)
    // ----------------------------------------------------------
    const allChatUsers = activeVerifiedUserIds;
    const conversationRows: Prisma.ConversationCreateManyInput[] = [];
    const messageRows: Prisma.ChatMessageCreateManyInput[] = [];
    const memberRows: Prisma.ConversationMemberCreateManyInput[] = [];

    function scheduleMessagesForConversation(params: {
      seedKey: string;
      memberIds: string[];
      messageCount: number;
      startDaysAgo: number;
      endMinutesAgo: number;
      conversationId: string;
      unreadForUser?: Map<string, number>;
    }) {
      const {
        seedKey,
        memberIds,
        messageCount,
        startDaysAgo,
        endMinutesAgo,
        unreadForUser,
        conversationId,
      } = params;

      const joinedAt = daysAgo(startDaysAgo + 1);
      const startMs = daysAgo(startDaysAgo).getTime();
      const endMs = minutesAgo(endMinutesAgo).getTime();
      const spanMs = Math.max(1000, endMs - startMs);

      let lastSenderId: null | string = null;
      let latestCreatedAt = joinedAt;

      for (let m = 0; m < messageCount; m++) {
        const senderId = memberIds[(m + seedKey.length) % memberIds.length];
        const ratio = messageCount === 1 ? 1 : m / (messageCount - 1);
        const createdAt = new Date(Math.round(startMs + spanMs * ratio));
        const baseText =
          SAMPLE_CHAT_MESSAGES[(m * 3 + seedKey.length) % SAMPLE_CHAT_MESSAGES.length];
        const content = messageCount >= 40 && m % 12 === 0 ? `[#${m + 1}] ${baseText}` : baseText;

        messageRows.push({
          content,
          senderId,
          createdAt,
          conversationId,
          id: seedUuid('chat-msg', `${seedKey}-${m}`),
        });

        lastSenderId = senderId;
        latestCreatedAt = createdAt;
      }

      for (const uid of memberIds) {
        const defaultUnread =
          messageCount === 0
            ? 0
            : uid === lastSenderId
              ? 0
              : Math.min(messageCount, ((uid.charCodeAt(0) + messageCount) % 7) + 1);
        memberRows.push({
          joinedAt,
          userId: uid,
          conversationId,
          unreadCount: unreadForUser?.get(uid) ?? defaultUnread,
        });
      }

      return latestCreatedAt;
    }

    const directPairs: {
      key: string;
      userA: string;
      userB: string;
      messageCount: number;
      startDaysAgo: number;
      endMinutesAgo: number;
    }[] = [
      {
        userB: heyId,
        userA: kevinId,
        endMinutesAgo: 3,
        messageCount: 65,
        startDaysAgo: 28,
        key: 'dm-kevin-hey',
      },
      {
        userA: kevinId,
        messageCount: 32,
        startDaysAgo: 22,
        userB: taCuongId,
        endMinutesAgo: 12,
        key: 'dm-kevin-tacuong',
      },
      {
        userB: minhId,
        userA: kevinId,
        messageCount: 24,
        startDaysAgo: 20,
        endMinutesAgo: 25,
        key: 'dm-kevin-minh',
      },
      {
        userB: linhId,
        userA: kevinId,
        messageCount: 18,
        startDaysAgo: 18,
        endMinutesAgo: 40,
        key: 'dm-kevin-linh',
      },
      {
        userB: huyId,
        userA: kevinId,
        messageCount: 15,
        startDaysAgo: 16,
        endMinutesAgo: 75,
        key: 'dm-kevin-huy',
      },
      {
        userB: anhId,
        userA: kevinId,
        messageCount: 12,
        startDaysAgo: 14,
        endMinutesAgo: 120,
        key: 'dm-kevin-anh',
      },
      {
        userB: tuanId,
        userA: kevinId,
        messageCount: 10,
        startDaysAgo: 12,
        endMinutesAgo: 200,
        key: 'dm-kevin-tuan',
      },
      {
        userB: thaoId,
        userA: kevinId,
        messageCount: 9,
        startDaysAgo: 11,
        endMinutesAgo: 310,
        key: 'dm-kevin-thao',
      },
      {
        userB: namId,
        userA: kevinId,
        messageCount: 8,
        startDaysAgo: 10,
        endMinutesAgo: 420,
        key: 'dm-kevin-nam',
      },
      {
        userB: vyId,
        userA: kevinId,
        messageCount: 7,
        startDaysAgo: 9,
        endMinutesAgo: 560,
        key: 'dm-kevin-vy',
      },
      {
        userA: kevinId,
        messageCount: 6,
        startDaysAgo: 8,
        endMinutesAgo: 700,
        key: 'dm-kevin-u09',
        userB: allChatUsers[11],
      },
      {
        userA: kevinId,
        messageCount: 5,
        startDaysAgo: 7,
        endMinutesAgo: 900,
        key: 'dm-kevin-u10',
        userB: allChatUsers[12],
      },
      {
        userA: kevinId,
        messageCount: 4,
        startDaysAgo: 6,
        endMinutesAgo: 1100,
        key: 'dm-kevin-u11',
        userB: allChatUsers[13],
      },
      {
        userA: kevinId,
        messageCount: 0,
        startDaysAgo: 2,
        endMinutesAgo: 1440,
        key: 'dm-kevin-empty',
        userB: allChatUsers[14],
      },
      {
        userA: heyId,
        messageCount: 22,
        startDaysAgo: 19,
        userB: taCuongId,
        endMinutesAgo: 18,
        key: 'dm-hey-tacuong',
      },
      {
        userA: heyId,
        userB: minhId,
        messageCount: 14,
        startDaysAgo: 15,
        endMinutesAgo: 95,
        key: 'dm-hey-minh',
      },
      {
        userA: heyId,
        userB: linhId,
        messageCount: 11,
        startDaysAgo: 13,
        endMinutesAgo: 180,
        key: 'dm-hey-linh',
      },
      {
        userB: anhId,
        messageCount: 10,
        startDaysAgo: 11,
        userA: taCuongId,
        endMinutesAgo: 240,
        key: 'dm-tacuong-anh',
      },
      {
        userA: minhId,
        userB: tuanId,
        messageCount: 12,
        startDaysAgo: 10,
        endMinutesAgo: 300,
        key: 'dm-minh-tuan',
      },
      {
        userB: vyId,
        userA: linhId,
        messageCount: 9,
        startDaysAgo: 8,
        key: 'dm-linh-vy',
        endMinutesAgo: 450,
      },
    ];

    const dmConversationIds: string[] = [];
    for (const pair of directPairs) {
      const conversationId = seedUuid('conversation', pair.key);
      const privateKey = makeDirectPrivateKey(pair.userA, pair.userB);
      dmConversationIds.push(conversationId);

      const updatedAt = scheduleMessagesForConversation({
        conversationId,
        seedKey: pair.key,
        messageCount: pair.messageCount,
        startDaysAgo: pair.startDaysAgo,
        endMinutesAgo: pair.endMinutesAgo,
        memberIds: [pair.userA, pair.userB],
      });

      conversationRows.push({
        updatedAt,
        privateKey,
        title: null,
        id: conversationId,
        createdById: pair.userA,
        type: ConversationType.DIRECT,
        createdAt: daysAgo(pair.startDaysAgo + 1),
      });
    }

    const groupSpecs = [
      {
        endMinutesAgo: 8,
        messageCount: 25,
        startDaysAgo: 15,
        createdById: heyId,
        key: 'grp-ban-lien-lac',
        title: 'Ban Liên lạc Gia phả Dòng họ',
        id: 'd16968ce-c248-436d-8b3f-058478429c7a',
        memberIds: [heyId, taCuongId, minhId, linhId, huyId],
      },
      {
        endMinutesAgo: 2,
        messageCount: 68,
        startDaysAgo: 29,
        createdById: heyId,
        key: 'grp-hoi-dong-gia-toc',
        id: seedUuid('conversation', 'grp-core-eng'),
        title: 'Hội đồng Gia tộc & Biên soạn Phả hệ',
        memberIds: [
          heyId,
          taCuongId,
          minhId,
          linhId,
          huyId,
          anhId,
          tuanId,
          thaoId,
          namId,
          vyId,
          allChatUsers[11],
        ],
      },
      {
        messageCount: 36,
        startDaysAgo: 24,
        endMinutesAgo: 15,
        createdById: anhId,
        key: 'grp-chi-truong',
        title: 'Chi Trưởng — Việc họ & Mừng thọ',
        id: seedUuid('conversation', 'grp-product-design'),
        memberIds: [heyId, linhId, anhId, thaoId, vyId, allChatUsers[12], allChatUsers[13]],
      },
      {
        messageCount: 42,
        startDaysAgo: 21,
        endMinutesAgo: 32,
        key: 'grp-gio-to',
        createdById: thaoId,
        title: 'Ban Tổ chức Lễ Giỗ Tổ & Việc họ',
        id: seedUuid('conversation', 'grp-qa-release'),
        memberIds: [
          heyId,
          taCuongId,
          minhId,
          tuanId,
          huyId,
          thaoId,
          allChatUsers[14],
          allChatUsers[15],
          allChatUsers[16],
        ],
      },
      {
        messageCount: 30,
        startDaysAgo: 18,
        endMinutesAgo: 55,
        createdById: linhId,
        key: 'grp-gap-mat-xuan',
        memberIds: allChatUsers.slice(1, 15),
        title: 'Họp mặt Đầu xuân Con cháu Hà Nội',
        id: seedUuid('conversation', 'grp-hanoi-lunch'),
      },
      {
        messageCount: 24,
        startDaysAgo: 16,
        endMinutesAgo: 110,
        createdById: kevinId,
        key: 'grp-ho-tro-tai-khoan',
        id: seedUuid('conversation', 'grp-support'),
        title: 'Hỗ trợ Tài khoản & Phân quyền Hệ thống',
        memberIds: [kevinId, heyId, minhId, namId, huyId],
      },
      {
        messageCount: 20,
        startDaysAgo: 14,
        endMinutesAgo: 190,
        createdById: kevinId,
        key: 'grp-van-hanh-he-thong',
        memberIds: [kevinId, heyId, minhId, namId],
        id: seedUuid('conversation', 'grp-security'),
        title: 'Ban Quản trị Kỹ thuật & Bảo trì Hệ thống',
      },
      {
        messageCount: 28,
        startDaysAgo: 12,
        endMinutesAgo: 260,
        createdById: thaoId,
        key: 'grp-so-hoa-tu-lieu',
        memberIds: allChatUsers.slice(1, 18),
        title: 'Số hóa Sắc phong & Gia phả chữ Hán',
        id: seedUuid('conversation', 'grp-beta-testers'),
      },
      {
        endMinutesAgo: 6,
        messageCount: 48,
        startDaysAgo: 27,
        createdById: heyId,
        key: 'grp-dai-gia-dinh',
        memberIds: allChatUsers.slice(1, 30),
        id: seedUuid('conversation', 'grp-community-hall'),
        title: 'Phòng Truyền thống Đại gia đình Nội – Ngoại',
      },
      {
        messageCount: 0,
        startDaysAgo: 3,
        createdById: heyId,
        endMinutesAgo: 400,
        key: 'grp-du-an-tu-duong',
        memberIds: [heyId, taCuongId, minhId, anhId],
        id: seedUuid('conversation', 'grp-empty-planning'),
        title: 'Dự thảo Trùng tu Từ đường (Chưa có tin nhắn)',
      },
    ];

    for (const grp of groupSpecs) {
      const uniqueMemberIds = [...new Set(grp.memberIds.filter(Boolean))];
      const updatedAt = scheduleMessagesForConversation({
        seedKey: grp.key,
        conversationId: grp.id,
        memberIds: uniqueMemberIds,
        messageCount: grp.messageCount,
        startDaysAgo: grp.startDaysAgo,
        endMinutesAgo: grp.endMinutesAgo,
      });

      conversationRows.push({
        updatedAt,
        id: grp.id,
        privateKey: null,
        title: grp.title,
        createdById: grp.createdById,
        type: ConversationType.GROUP,
        createdAt: daysAgo(grp.startDaysAgo + 1),
      });
    }

    await prisma.conversation.createMany({ data: conversationRows });
    await prisma.conversationMember.createMany({ data: memberRows });
    await prisma.chatMessage.createMany({ data: messageRows });

    // ----------------------------------------------------------
    // 6. THÔNG BÁO & LỊCH SỬ GỬI THÔNG BÁO ĐẨY
    // ----------------------------------------------------------
    const notificationRows: Prisma.NotificationCreateManyInput[] = [];
    const deliveryRows: Prisma.NotificationDeliveryCreateManyInput[] = [];

    // System admin only receives platform/chat/security notifications, never genealogy notifications
    const SYSTEM_ADMIN_NOTIFICATION_TEMPLATES = NOTIFICATION_TEMPLATES.filter((tpl) =>
      ['security.new_login', 'role.assigned', 'chat.mention', 'system.maintenance'].includes(
        tpl.type,
      ),
    );

    const actors = [heyId, minhId, linhId, huyId, thaoId, null];

    function addNotificationsForUser(
      userId: string,
      userTag: string,
      count: number,
      isSysAdmin = false,
    ) {
      const userTokens = fcmTokensByUser.get(userId) ?? [];
      const templates = isSysAdmin ? SYSTEM_ADMIN_NOTIFICATION_TEMPLATES : NOTIFICATION_TEMPLATES;

      for (let n = 0; n < count; n++) {
        const tpl = templates[n % templates.length];
        const notifId = seedUuid('notification', `${userTag}-${n}`);
        const createdAt = minutesAgo(n * 95 + 15);
        const isRead = n >= Math.ceil(count * 0.4) && n % 5 !== 0;
        const readAt = isRead ? new Date(createdAt.getTime() + 18 * 60 * 1000) : null;
        const actorId = actors[(n + userTag.length) % actors.length];
        const finalActorId = actorId === userId ? null : actorId;

        const url =
          tpl.url === '/messages' && dmConversationIds.length > 0
            ? `/messages?conversation=${dmConversationIds[n % dmConversationIds.length]}`
            : tpl.url;

        notificationRows.push({
          url,
          readAt,
          userId,
          createdAt,
          id: notifId,
          body: tpl.body,
          type: tpl.type,
          actorId: finalActorId,
          dedupKey: n % 4 === 0 ? `seed-dedup:${tpl.type}:${n}` : null,
          title: `${tpl.title}${n >= templates.length ? ` #${n + 1}` : ''}`,
          metadata: tpl.metadata ? { ...tpl.metadata, seedIndex: n } : undefined,
        });

        if (userTokens.length > 0 && n < 22) {
          const tokenInfo = userTokens[n % userTokens.length];
          let status: NotificationDeliveryStatus;
          let attempts = 1;
          let nextAttemptAt: Date | null = null;
          let acceptedAt: Date | null = null;
          let failedAt: Date | null = null;
          let providerMessageId: null | string = null;
          let errorCode: null | string = null;
          let lastError: null | string = null;

          if (tokenInfo.revoked || n % 11 === 10) {
            status = NotificationDeliveryStatus.INVALID_TOKEN;
            attempts = 1;
            failedAt = new Date(createdAt.getTime() + 5_000);
            errorCode = 'messaging/registration-token-not-registered';
            lastError = 'Mã đăng ký thiết bị thông báo đẩy đã hết hiệu lực.';
          } else if (n % 11 === 8) {
            status = NotificationDeliveryStatus.FAILED;
            attempts = 5;
            failedAt = new Date(createdAt.getTime() + 10 * 60 * 1000);
            errorCode = 'messaging/internal-error';
            lastError = 'Máy chủ thông báo đẩy gặp sự cố tạm thời sau 5 lần thử lại.';
          } else if (n % 11 === 7) {
            status = NotificationDeliveryStatus.PROCESSING;
            attempts = 1;
            nextAttemptAt = minutesAgo(1);
          } else if (n % 11 === 6) {
            status = NotificationDeliveryStatus.PENDING;
            attempts = n % 2;
            nextAttemptAt = hoursFromNow(1);
          } else {
            status = NotificationDeliveryStatus.ACCEPTED;
            attempts = 1;
            acceptedAt = new Date(createdAt.getTime() + 2_000);
            providerMessageId = `projects/gia-pha/messages/${sha256Hex(`${notifId}:${tokenInfo.id}`).slice(0, 24)}`;
          }

          deliveryRows.push({
            status,
            attempts,
            failedAt,
            createdAt,
            errorCode,
            lastError,
            acceptedAt,
            nextAttemptAt,
            providerMessageId,
            notificationId: notifId,
            fcmTokenId: tokenInfo.id,
            id: seedUuid('delivery', `${notifId}-${tokenInfo.id}`),
          });
        }
      }
    }

    addNotificationsForUser(kevinId, 'kevin', 24, true);
    addNotificationsForUser(heyId, 'hey', 38, false);
    addNotificationsForUser(taCuongId, 'tacuong', 36, false);

    for (let i = 3; i < Math.min(23, activeVerifiedUserIds.length); i++) {
      addNotificationsForUser(activeVerifiedUserIds[i], `user-${i}`, 6, false);
    }

    await prisma.notification.createMany({ data: notificationRows });
    await prisma.notificationDelivery.createMany({ data: deliveryRows });

    // ----------------------------------------------------------
    // KHỞI TẠO TOÀN BỘ DỮ LIỆU GIA PHẢ, CHI HỌ, THÀNH VIÊN & MEMBERSHIP
    // ----------------------------------------------------------
    await seedGiaPha(prisma);

    // ----------------------------------------------------------
    // TỔNG KẾT
    // ----------------------------------------------------------
    const [
      roleCount,
      permissionCount,
      rolePermCount,
      userCount,
      userRoleCount,
      sessionCount,
      fcmCount,
      convCount,
      memberCount,
      msgCount,
      notifCount,
      deliveryCount,
      genealogyCount,
      branchCount,
      personCount,
      membershipCount,
      approvalCount,
      sysAdminMemberships,
    ] = await Promise.all([
      prisma.role.count(),
      prisma.permission.count(),
      prisma.rolePermission.count(),
      prisma.user.count(),
      prisma.userRole.count(),
      prisma.session.count(),
      prisma.fcmToken.count(),
      prisma.conversation.count(),
      prisma.conversationMember.count(),
      prisma.chatMessage.count(),
      prisma.notification.count(),
      prisma.notificationDelivery.count(),
      prisma.genealogy.count(),
      prisma.branch.count(),
      prisma.person.count(),
      prisma.genealogyMembership.count(),
      prisma.approvalRequest.count(),
      prisma.genealogyMembership.count({
        where: { user: { roles: { some: { role: { name: 'system-admin' } } } } },
      }),
    ]);

    console.warn('Hoàn tất khởi tạo dữ liệu mẫu toàn hệ thống Gia Phả Việt!');
    console.warn(
      JSON.stringify(
        {
          roles: roleCount,
          users: userCount,
          fcmTokens: fcmCount,
          persons: personCount,
          branches: branchCount,
          chatMessages: msgCount,
          sessions: sessionCount,
          conversations: convCount,
          userRoles: userRoleCount,
          notifications: notifCount,
          genealogies: genealogyCount,
          permissions: permissionCount,
          rolePermissions: rolePermCount,
          approvalRequests: approvalCount,
          conversationMembers: memberCount,
          genealogyMemberships: membershipCount,
          notificationDeliveries: deliveryCount,
          defaultSeedPassword: DEFAULT_SEED_PASSWORD,
          systemAdminMemberships: sysAdminMemberships,
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('Khởi tạo dữ liệu mẫu thất bại:', error);
  process.exit(1);
});
