import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';

import {
  Gender,
  AuditScope,
  type Prisma,
  PrismaClient,
  ProposalType,
  PushPlatform,
  DatePrecision,
  GenealogyRole,
  MilestoneType,
  MarriageStatus,
  ProposalStatus,
  ParentChildType,
  ConversationType,
  MembershipStatus,
  NotificationDeliveryStatus,
} from '../src/generated/prisma/client.js';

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
// CONSTANTS (RBAC & PRIMARY ACCOUNTS)
// ============================================================

const DEFAULT_SEED_PASSWORD = 'Password123!';

const SYSTEM_ROLES = [
  {
    isSystem: true,
    name: 'system-admin',
    description: 'Full system access',
    id: '00000000-0000-4000-8000-000000000001',
  },
  {
    name: 'admin',
    isSystem: true,
    id: '00000000-0000-4000-8000-000000000002',
    description: 'Business administration access',
  },
  {
    name: 'user',
    isSystem: true,
    description: 'Standard user access',
    id: '00000000-0000-4000-8000-000000000003',
  },
] as const;

const CUSTOM_ROLES = [
  { name: 'moderator', description: 'Community & chat content moderation' },
  { name: 'notification-broadcaster', description: 'Broadcast notifications to users' },
  { name: 'group-host', description: 'Create and manage group conversations' },
  { name: 'chat-observer', description: 'Read-only chat access without sending' },
  { name: 'auditor', description: 'Read-only access to roles, permissions, and users' },
  { name: 'operations-lead', description: 'Manage users and view roles' },
  { name: 'guest', description: 'Minimal role with no assigned permissions (RBAC edge case)' },
] as const;

const SYSTEM_PERMISSIONS = [
  {
    action: 'read',
    resource: 'roles',
    description: 'View roles',
    id: '00000000-0000-4000-8000-000000000101',
  },
  {
    action: 'create',
    resource: 'roles',
    description: 'Create roles',
    id: '00000000-0000-4000-8000-000000000102',
  },
  {
    action: 'update',
    resource: 'roles',
    description: 'Update roles',
    id: '00000000-0000-4000-8000-000000000103',
  },
  {
    action: 'delete',
    resource: 'roles',
    description: 'Delete roles',
    id: '00000000-0000-4000-8000-000000000104',
  },
  {
    action: 'read',
    resource: 'permissions',
    description: 'View permissions',
    id: '00000000-0000-4000-8000-000000000105',
  },
  {
    action: 'manage',
    resource: 'permissions',
    description: 'Manage permissions',
    id: '00000000-0000-4000-8000-000000000106',
  },
  {
    action: 'read',
    resource: 'users',
    id: '00000000-0000-4000-8000-000000000107',
    description: 'View users for role assignment',
  },
  {
    resource: 'users',
    action: 'assign_roles',
    description: 'Assign roles to users',
    id: '00000000-0000-4000-8000-000000000108',
  },
  {
    action: '*',
    resource: '*',
    description: 'Full system access',
    id: '00000000-0000-4000-8000-000000000109',
  },
  {
    action: 'read',
    resource: 'notifications',
    description: 'View own notifications',
    id: '00000000-0000-4000-8000-000000000201',
  },
  {
    action: 'manage_devices',
    resource: 'notifications',
    id: '00000000-0000-4000-8000-000000000202',
    description: 'Manage own push notification devices',
  },
  {
    action: 'create',
    resource: 'notifications',
    description: 'Send notifications to users',
    id: '00000000-0000-4000-8000-000000000203',
  },
  {
    action: 'read',
    resource: 'chat',
    id: '00000000-0000-4000-8000-000000000301',
    description: 'View chat conversations and messages',
  },
  {
    action: 'send',
    resource: 'chat',
    id: '00000000-0000-4000-8000-000000000302',
    description: 'Send chat messages and start direct chats',
  },
  {
    resource: 'chat',
    action: 'manage_groups',
    id: '00000000-0000-4000-8000-000000000304',
    description: 'Create and manage group conversations',
  },
  {
    action: 'create',
    resource: 'genealogies',
    description: 'Create new genealogies',
    id: '00000000-0000-4000-8000-000000000401',
  },
  {
    action: 'read',
    resource: 'audit',
    description: 'View system audit logs',
    id: '00000000-0000-4000-8000-000000000402',
  },
] as const;

const CUSTOM_PERMISSIONS = [
  { action: 'update', resource: 'users', description: 'Update user account status and details' },
  { resource: 'users', action: 'deactivate', description: 'Deactivate user accounts' },
  { resource: 'chat', action: 'moderate', description: 'Moderate messages and group members' },
  { action: 'delete', resource: 'notifications', description: 'Delete broadcast notifications' },
] as const;

const ROLE_PERMISSION_MATRIX: Record<string, string[]> = {
  guest: [],
  'system-admin': ['*/*'],
  'chat-observer': ['chat/read', 'notifications/read'],
  auditor: ['roles/read', 'permissions/read', 'users/read'],
  user: ['notifications/read', 'notifications/manage_devices', 'chat/read', 'chat/send'],
  'operations-lead': [
    'roles/read',
    'users/read',
    'users/update',
    'users/deactivate',
    'users/assign_roles',
  ],
  'group-host': [
    'chat/read',
    'chat/send',
    'chat/manage_groups',
    'notifications/read',
    'notifications/manage_devices',
  ],
  'notification-broadcaster': [
    'users/read',
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'notifications/delete',
  ],
  moderator: [
    'users/read',
    'chat/read',
    'chat/send',
    'chat/manage_groups',
    'chat/moderate',
    'notifications/read',
    'notifications/manage_devices',
  ],
  admin: [
    'genealogies/create',
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'chat/read',
    'chat/send',
    'chat/manage_groups',
  ],
};

const PRIMARY_USERS = [
  {
    username: 'kevinvuong',
    fullName: 'Kevin Vuong',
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
    roles: ['admin'],
    username: 'heytacuong',
    fullName: 'Hey TaCuong',
    phoneNumber: '+84902345678',
    email: 'hey.tacuong@gmail.com',
    id: 'b067197d-74de-409e-8b9d-310637347c84',
    avatar: 'https://api.dicebear.com/11.x/jonna-kids/svg?seed=Emil',
    password: '$2b$12$khxHM8K0XqQLQF.cuYvc0uZ59OYMlbAAlDbZCi9CaGXxqRT4B2Q36',
  },
  {
    googleId: null,
    roles: ['user'],
    username: 'tacuong',
    fullName: 'Ta Cuong',
    phoneNumber: '+84903456789',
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
    // --- Power / Admin / Staff Users ---
    {
      key: 'u01',
      username: 'minhnguyen',
      fullName: 'Nguyễn Đức Minh',
      phoneNumber: '+84912000101',
      roles: ['admin', 'auditor'],
      avatar: avatarUrl('minhnguyen'),
      email: 'minh.nguyen@gia-pha.dev',
    },
    {
      key: 'u02',
      roles: ['moderator'],
      username: 'linhtran',
      fullName: 'Trần Khánh Linh',
      phoneNumber: '+84912000102',
      avatar: avatarUrl('linhtran'),
      email: 'linh.tran@gia-pha.dev',
    },
    {
      key: 'u03',
      username: 'huyle',
      fullName: 'Lê Quang Huy',
      avatar: avatarUrl('huyle'),
      email: 'huy.le@gia-pha.dev',
      phoneNumber: '+84912000103',
      roles: ['operations-lead', 'notification-broadcaster'],
    },
    {
      key: 'u04',
      roles: ['user'],
      username: 'anhpham',
      fullName: 'Phạm Phương Anh',
      phoneNumber: '+84912000104',
      avatar: avatarUrl('anhpham'),
      email: 'anh.pham@gia-pha.dev',
    },
    {
      key: 'u05',
      roles: ['group-host'],
      username: 'tuanhoang',
      fullName: 'Hoàng Anh Tuấn',
      phoneNumber: '+84912000105',
      avatar: avatarUrl('tuanhoang'),
      email: 'tuan.hoang@gia-pha.dev',
    },
    {
      key: 'u06',
      username: 'thaovu',
      fullName: 'Vũ Thu Thảo',
      avatar: avatarUrl('thaovu'),
      phoneNumber: '+84912000106',
      email: 'thao.vu@gia-pha.dev',
      roles: ['notification-broadcaster'],
    },
    {
      key: 'u07',
      roles: ['auditor'],
      username: 'namdang',
      fullName: 'Đặng Hải Nam',
      phoneNumber: '+84912000107',
      avatar: avatarUrl('namdang'),
      email: 'nam.dang@gia-pha.dev',
    },
    {
      key: 'u08',
      username: 'vybui',
      fullName: 'Bùi Thảo Vy',
      avatar: avatarUrl('vybui'),
      email: 'vy.bui@gia-pha.dev',
      phoneNumber: '+84912000108',
      roles: ['group-host', 'user'],
    },

    // --- Standard Active Verified Users ---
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
      username: 'alexchen',
      fullName: 'Alex Chen',
      phoneNumber: '+14155550121',
      avatar: avatarUrl('alexchen'),
      email: 'alex.chen@gia-pha.dev',
    },
    {
      key: 'u22',
      roles: ['user'],
      username: 'sarahkim',
      fullName: 'Sarah Kim',
      phoneNumber: '+82105550122',
      avatar: avatarUrl('sarahkim'),
      email: 'sarah.kim@gia-pha.dev',
    },
    {
      key: 'u23',
      roles: ['user'],
      username: 'kenjisato',
      fullName: 'Kenji Sato',
      phoneNumber: '+81905550123',
      avatar: avatarUrl('kenjisato'),
      email: 'kenji.sato@gia-pha.dev',
    },
    {
      key: 'u24',
      roles: ['user'],
      username: 'elenarossi',
      fullName: 'Elena Rossi',
      phoneNumber: '+393405550124',
      avatar: avatarUrl('elenarossi'),
      email: 'elena.rossi@gia-pha.dev',
    },

    // --- Google OAuth-only Users (password: null) ---
    {
      key: 'u25',
      roles: ['user'],
      phoneNumber: null,
      hasPassword: false,
      username: 'googleonly1',
      avatar: avatarUrl('googleonly1'),
      email: 'google.only1@gia-pha.dev',
      fullName: 'Lê Nhật Minh (Google)',
      googleId: '100000000000000000101',
    },
    {
      key: 'u26',
      roles: ['user'],
      phoneNumber: null,
      hasPassword: false,
      username: 'googleonly2',
      avatar: avatarUrl('googleonly2'),
      email: 'google.only2@gia-pha.dev',
      googleId: '100000000000000000102',
      fullName: 'Nguyễn Bảo Trâm (Google)',
    },
    {
      key: 'u27',
      username: null,
      roles: ['user'],
      phoneNumber: null,
      hasPassword: false,
      avatar: avatarUrl('marcuswright'),
      email: 'google.only3@gia-pha.dev',
      googleId: '100000000000000000103',
      fullName: 'Marcus Wright (Google)',
    },
    {
      key: 'u28',
      roles: ['user'],
      hasPassword: false,
      username: 'priyapatel',
      phoneNumber: '+6591234567',
      avatar: avatarUrl('priyapatel'),
      fullName: 'Priya Patel (Google)',
      email: 'google.only4@gia-pha.dev',
      googleId: '100000000000000000104',
    },

    // --- Hybrid Password + Google Users ---
    {
      key: 'u29',
      hasPassword: true,
      username: 'hybriduser1',
      fullName: 'Phạm Hoàng Quân',
      phoneNumber: '+84912000129',
      roles: ['user', 'group-host'],
      avatar: avatarUrl('hybriduser1'),
      email: 'hybrid.user1@gia-pha.dev',
      googleId: '100000000000000000201',
    },
    {
      key: 'u30',
      hasPassword: true,
      roles: ['moderator'],
      fullName: 'Vũ Ngọc Hân',
      username: 'hybriduser2',
      phoneNumber: '+84912000130',
      avatar: avatarUrl('hybriduser2'),
      email: 'hybrid.user2@gia-pha.dev',
      googleId: '100000000000000000202',
    },

    // --- Chat Observer (read-only chat, no send) ---
    {
      key: 'u31',
      phoneNumber: null,
      roles: ['chat-observer'],
      username: 'chatobserver1',
      fullName: 'Trần Văn Giám Sát',
      email: 'observer1@gia-pha.dev',
      avatar: avatarUrl('chatobserver1'),
    },
    {
      key: 'u32',
      phoneNumber: null,
      roles: ['chat-observer'],
      username: 'chatobserver2',
      fullName: 'Lê Thị Quan Sát',
      email: 'observer2@gia-pha.dev',
      avatar: avatarUrl('chatobserver2'),
    },

    // --- Unverified Users (recent, valid verification token) ---
    {
      key: 'u33',
      avatar: null,
      roles: ['user'],
      phoneNumber: null,
      createdAt: daysAgo(1),
      isEmailVerified: false,
      username: 'unverified1',
      fullName: 'Nguyễn Chưa Xác Thực 1',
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
      username: 'unverified2',
      fullName: 'Trần Chưa Xác Thực 2',
      email: 'unverified.new2@gia-pha.dev',
      verificationToken: { expiresAt: hoursFromNow(12), token: 'seed-verify-token-valid-2' },
    },

    // --- Unverified Stale Users (>14 days old, expired token -> CleanupService test) ---
    {
      key: 'u35',
      avatar: null,
      roles: ['user'],
      phoneNumber: null,
      createdAt: daysAgo(20),
      isEmailVerified: false,
      username: 'unverifiedstale1',
      fullName: 'Tài Khoản Quá Hạn 1',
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
      username: 'unverifiedstale2',
      fullName: 'Tài Khoản Quá Hạn 2',
      email: 'unverified.stale2@gia-pha.dev',
      verificationToken: { expiresAt: daysAgo(25), token: 'seed-verify-token-expired-2' },
    },

    // --- Users with Active & Expired Password Reset Tokens ---
    {
      key: 'u37',
      roles: ['user'],
      username: 'resetactive',
      phoneNumber: '+84912000137',
      fullName: 'Phạm Quên Mật Khẩu',
      avatar: avatarUrl('resetactive'),
      email: 'reset.active@gia-pha.dev',
      passwordResetToken: { expiresAt: hoursFromNow(2), token: 'seed-reset-token-valid-1' },
    },
    {
      key: 'u38',
      roles: ['user'],
      username: 'resetexpired',
      phoneNumber: '+84912000138',
      fullName: 'Đỗ Token Hết Hạn',
      avatar: avatarUrl('resetexpired'),
      email: 'reset.expired@gia-pha.dev',
      passwordResetToken: { expiresAt: daysAgo(1), token: 'seed-reset-token-expired-1' },
    },

    // --- Inactive / Suspended Users (isActive: false) ---
    {
      key: 'u39',
      avatar: null,
      isActive: false,
      roles: ['user'],
      phoneNumber: null,
      username: 'inactive1',
      fullName: 'Tài Khoản Bị Khóa 1',
      email: 'inactive.user1@gia-pha.dev',
    },
    {
      key: 'u40',
      avatar: null,
      isActive: false,
      phoneNumber: null,
      roles: ['moderator'],
      username: 'inactive2',
      fullName: 'Tài Khoản Bị Khóa 2',
      email: 'inactive.user2@gia-pha.dev',
    },

    // --- Active Verified Users with NO Roles / Guest Role (RBAC denial test) ---
    {
      roles: [],
      key: 'u41',
      phoneNumber: null,
      username: 'noroleuser',
      avatar: avatarUrl('noroleuser'),
      email: 'norole.user@gia-pha.dev',
      fullName: 'Người Dùng Chưa Phân Quyền',
    },
    {
      key: 'u42',
      roles: ['guest'],
      phoneNumber: null,
      username: 'guestuser',
      fullName: 'Khách Trải Nghiệm',
      avatar: avatarUrl('guestuser'),
      email: 'guest.user@gia-pha.dev',
    },
  ];
}

// ============================================================
// DEVICE / LOCATION PRESETS FOR SESSIONS & FCM
// ============================================================

const DEVICE_PRESETS = [
  {
    deviceType: 'web',
    latitude: 21.028511,
    longitude: 105.804817,
    ipAddress: '14.232.164.21',
    platform: PushPlatform.WEB,
    deviceName: 'MacBook Pro (Chrome)',
    location: 'Thành phố Hà Nội, Việt Nam',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  {
    deviceType: 'web',
    latitude: 10.823099,
    longitude: 106.629664,
    ipAddress: '113.161.72.88',
    platform: PushPlatform.WEB,
    deviceName: 'Windows 11 (Edge)',
    location: 'Thành phố Hồ Chí Minh, Việt Nam',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  },
  {
    latitude: 16.054407,
    deviceType: 'mobile',
    longitude: 108.202167,
    ipAddress: '117.5.142.33',
    platform: PushPlatform.IOS,
    deviceName: 'iPhone 16 Pro',
    location: 'Thành phố Đà Nẵng, Việt Nam',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
  {
    latitude: 20.844912,
    deviceType: 'mobile',
    longitude: 106.688084,
    ipAddress: '171.244.19.104',
    platform: PushPlatform.ANDROID,
    deviceName: 'Samsung Galaxy S25 Ultra',
    location: 'Thành phố Hải Phòng, Việt Nam',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    latitude: 1.352083,
    deviceType: 'tablet',
    longitude: 103.819836,
    deviceName: 'iPad Pro M4',
    ipAddress: '103.28.248.15',
    platform: PushPlatform.IOS,
    location: 'Singapore, Singapore',
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
  {
    latitude: 35.676192,
    deviceType: 'desktop',
    longitude: 139.650311,
    location: 'Tokyo, Japan',
    ipAddress: '133.242.18.92',
    platform: PushPlatform.WEB,
    deviceName: 'Ubuntu Linux (Firefox)',
    userAgent: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0',
  },
  {
    latitude: 37.774929,
    deviceType: 'mobile',
    longitude: -122.419416,
    deviceName: 'Pixel 9 Pro',
    ipAddress: '34.82.114.66',
    platform: PushPlatform.ANDROID,
    location: 'San Francisco, United States',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
];

// ============================================================
// SAMPLE CHAT MESSAGES (VIETNAMESE + ENGLISH + LONG + EMOJI)
// ============================================================

const SAMPLE_CHAT_MESSAGES = [
  'Chào mọi người, hôm nay tiến độ sprint thế nào rồi?',
  'Mình vừa push xong PR cho phần realtime chat và push notification, mọi người review giúp nhé!',
  'Đã test thử trên Chrome và Safari, kết nối realtime chat khá mượt 🎉',
  'OK để mình check lại phần phân trang tin nhắn khi cuộn ngược lên trên.',
  'Có ai bị lỗi token hết hạn khi mở nhiều tab cùng lúc không?',
  'Không nhé, refresh token rotation chạy ổn rồi, session list cập nhật realtime luôn.',
  'Trưa nay team mình đi ăn bún chả hay phở cuốn đây mọi người? 😋',
  'Mình vote bún chả Hàng Quạt, 12h xuất phát nhé!',
  'Nhớ kiểm tra lại quyền chat/manage_groups cho role moderator trước khi release nha.',
  'Đã xác nhận: user thường không tạo được group nhưng vẫn chat 1-1 bình thường.',
  'Mình vừa gửi thông báo bảo trì hệ thống đến toàn bộ người dùng, mọi người kiểm tra thử xem có nhận được push không.',
  'Nhận được rồi nha, bấm vào notification nó điều hướng thẳng sang trang chi tiết luôn 👍',
  'Quick update from QA: pagination on /rbac/roles and /rbac/permissions looks solid across all pages.',
  'Thanks! Let us also double check the unread badge counter when marking a conversation as read.',
  'Đây là một tin nhắn khá dài để kiểm thử tính năng cắt ngắn preview trong danh sách cuộc hội thoại và nội dung push notification (vượt quá 200 ký tự). Khi người dùng offline, hệ thống sẽ tự động cắt bớt phần nội dung thừa và thêm dấu ba chấm ở cuối để đảm bảo thông báo hiển thị gọn gàng trên cả Web, iOS và Android.',
  'Mọi người nhớ backup database trước khi chạy migration mới trên môi trường staging nhé!',
  'Chốt lịch họp review cuối tuần vào 15:00 thứ Sáu tại phòng họp tầng 5.',
  'Mình hơi bận chút, 10 phút nữa nhắn lại bàn tiếp nhé 💬',
  'Sounds good, ping me whenever you are ready!',
  'Tuyệt vời, cảm ơn cả nhà rất nhiều 🚀',
];

const NOTIFICATION_TEMPLATES = [
  {
    type: 'announcement',
    url: '/notifications',
    title: 'Cập nhật phiên bản Gia Pha 2.4',
    metadata: { version: '2.4.0', category: 'release' },
    body: 'Phiên bản mới bổ sung quản lý nhiều phiên đăng nhập và cải thiện tốc độ tải tin nhắn.',
  },
  {
    url: '/notifications',
    type: 'system.maintenance',
    title: 'Lịch bảo trì hệ thống định kỳ',
    metadata: { severity: 'info', windowMinutes: 30 },
    body: 'Hệ thống sẽ bảo trì từ 02:00 đến 02:30 sáng Chủ Nhật để nâng cấp cơ sở dữ liệu PostgreSQL.',
  },
  {
    url: '/settings/sessions',
    type: 'security.new_login',
    title: 'Phát hiện đăng nhập từ thiết bị mới',
    metadata: { city: 'Hanoi', deviceType: 'web' },
    body: 'Tài khoản của bạn vừa đăng nhập trên MacBook Pro (Chrome) tại Thành phố Hà Nội, Việt Nam.',
  },
  {
    url: '/profile',
    type: 'role.assigned',
    metadata: { source: 'rbac' },
    title: 'Cập nhật vai trò tài khoản',
    body: 'Quản trị viên đã cập nhật danh sách vai trò và quyền hạn truy cập cho tài khoản của bạn.',
  },
  {
    url: '/messages',
    type: 'chat.mention',
    metadata: { mention: true },
    title: 'Bạn được nhắc đến trong nhóm chat',
    body: 'Nguyễn Đức Minh đã nhắc đến bạn trong cuộc hội thoại "Gia Pha Core Engineering".',
  },
  {
    url: '/messages',
    type: 'chat.group_invite',
    title: 'Lời mời tham gia nhóm mới',
    metadata: { action: 'group_invite' },
    body: 'Bạn vừa được thêm vào nhóm "QA & Release Readiness".',
  },
  {
    url: '/profile',
    type: 'account.welcome',
    metadata: { onboarding: true },
    title: 'Chào mừng bạn đến với Gia Pha!',
    body: 'Hãy hoàn thiện hồ sơ cá nhân và bật thông báo đẩy để không bỏ lỡ tin nhắn quan trọng.',
  },
  {
    url: '/admin/roles',
    type: 'release.update',
    metadata: { feature: 'rbac' },
    title: 'Tính năng mới: Phân quyền RBAC linh hoạt',
    body: 'Giờ đây quản trị viên có thể tạo vai trò tùy chỉnh và gán chi tiết từng quyền cho từng nhóm người dùng.',
  },
  {
    url: null,
    metadata: null,
    type: 'billing.reminder',
    title: 'Báo cáo hoạt động hàng tháng đã sẵn sàng',
    body: 'Xem tổng quan mức sử dụng hệ thống và thống kê tin nhắn trong tháng vừa qua.',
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
    console.warn('Starting Gia Pha comprehensive Prisma seed...');

    // ----------------------------------------------------------
    // 1. ROLES & PERMISSIONS (RBAC)
    // ----------------------------------------------------------
    const roleIdByName = new Map<string, string>();
    const permissionIdByCode = new Map<string, string>();

    const systemRoleRows: Prisma.RoleCreateManyInput[] = SYSTEM_ROLES.map((role) => {
      roleIdByName.set(role.name, role.id);
      return {
        id: role.id,
        isSystem: true,
        name: role.name,
        description: role.description,
      };
    });

    const customRoleRows: Prisma.RoleCreateManyInput[] = CUSTOM_ROLES.map((role) => {
      const id = seedUuid('role', role.name);
      roleIdByName.set(role.name, id);
      return {
        id,
        isSystem: false,
        name: role.name,
        description: role.description,
      };
    });

    // System roles & permissions may already be inserted by Prisma migrations on a fresh DB
    await prisma.role.createMany({ data: systemRoleRows, skipDuplicates: true });
    await prisma.role.createMany({ data: customRoleRows });

    const systemPermissionRows: Prisma.PermissionCreateManyInput[] = SYSTEM_PERMISSIONS.map(
      (perm) => {
        permissionIdByCode.set(`${perm.resource}/${perm.action}`, perm.id);
        return {
          id: perm.id,
          action: perm.action,
          resource: perm.resource,
          description: perm.description,
        };
      },
    );

    const customPermissionRows: Prisma.PermissionCreateManyInput[] = CUSTOM_PERMISSIONS.map(
      (perm) => {
        const id = seedUuid('permission', `${perm.resource}/${perm.action}`);
        permissionIdByCode.set(`${perm.resource}/${perm.action}`, id);
        return {
          id,
          action: perm.action,
          resource: perm.resource,
          description: perm.description,
        };
      },
    );

    await prisma.permission.createMany({ skipDuplicates: true, data: systemPermissionRows });
    await prisma.permission.createMany({ data: customPermissionRows });

    const systemRoleNames = new Set<string>(SYSTEM_ROLES.map((r) => r.name));
    const systemRolePermissionPairs: Prisma.RolePermissionCreateManyInput[] = [];
    const customRolePermissionPairs: Prisma.RolePermissionCreateManyInput[] = [];

    for (const [roleName, permCodes] of Object.entries(ROLE_PERMISSION_MATRIX)) {
      const roleId = roleIdByName.get(roleName);
      if (!roleId) continue;
      for (const code of permCodes) {
        const permissionId = permissionIdByCode.get(code);
        if (!permissionId) continue;
        if (systemRoleNames.has(roleName)) {
          systemRolePermissionPairs.push({ roleId, permissionId });
        } else {
          customRolePermissionPairs.push({ roleId, permissionId });
        }
      }
    }

    // Authoritatively sync system role permissions (removes legacy migration grants not in matrix)
    await prisma.rolePermission.deleteMany({
      where: {
        roleId: { in: SYSTEM_ROLES.map((role) => role.id) },
      },
    });
    await prisma.rolePermission.createMany({
      skipDuplicates: true,
      data: systemRolePermissionPairs,
    });
    await prisma.rolePermission.createMany({
      data: customRolePermissionPairs,
    });

    // ----------------------------------------------------------
    // 2. USERS & USER ROLES
    // ----------------------------------------------------------
    const defaultPasswordHash = await bcrypt.hash(DEFAULT_SEED_PASSWORD, 12);
    const userIdByEmail = new Map<string, string>();
    const activeVerifiedUserIds: string[] = [];
    const userRows: Prisma.UserCreateManyInput[] = [];

    // 2a. Primary accounts
    for (const primary of PRIMARY_USERS) {
      userRows.push({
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
      });
      userIdByEmail.set(primary.email, primary.id);
      activeVerifiedUserIds.push(primary.id);
    }

    const kevinId = userIdByEmail.get('kevinvuong.work@gmail.com')!;
    const heyId = userIdByEmail.get('hey.tacuong@gmail.com')!;
    const taCuongId = userIdByEmail.get('tacuong.vuong@gmail.com')!;

    const userRoleRows: Prisma.UserRoleCreateManyInput[] = [
      {
        userId: kevinId,
        assignedBy: kevinId,
        roleId: roleIdByName.get('system-admin')!,
      },
      {
        userId: heyId,
        assignedBy: kevinId,
        roleId: roleIdByName.get('admin')!,
      },
      {
        assignedBy: null,
        userId: taCuongId,
        roleId: roleIdByName.get('user')!,
      },
    ];

    // 2b. 42 seeded test users
    const seedSpecs = buildSeedUserSpecs();
    for (let i = 0; i < seedSpecs.length; i++) {
      const spec = seedSpecs[i];
      const userId = seedUuid('user', spec.key);
      const isActive = spec.isActive ?? true;
      const isEmailVerified = spec.isEmailVerified ?? true;
      const hasPassword = spec.hasPassword ?? true;

      userRows.push({
        isActive,
        id: userId,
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
      });

      userIdByEmail.set(spec.email, userId);
      if (isActive && isEmailVerified && spec.roles.length > 0 && !spec.roles.includes('guest')) {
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

    await prisma.user.createMany({ data: userRows });
    await prisma.userRole.createMany({ data: userRoleRows });

    const minhId = userIdByEmail.get('minh.nguyen@gia-pha.dev')!;
    const linhId = userIdByEmail.get('linh.tran@gia-pha.dev')!;
    const huyId = userIdByEmail.get('huy.le@gia-pha.dev')!;
    const anhId = userIdByEmail.get('anh.pham@gia-pha.dev')!;
    const tuanId = userIdByEmail.get('tuan.hoang@gia-pha.dev')!;
    const thaoId = userIdByEmail.get('thao.vu@gia-pha.dev')!;
    const namId = userIdByEmail.get('nam.dang@gia-pha.dev')!;
    const vyId = userIdByEmail.get('vy.bui@gia-pha.dev')!;

    // ----------------------------------------------------------
    // 3. SESSIONS (ACTIVE, MULTI-DEVICE, NEAR-LIMIT, EXPIRED)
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

    // Primary 3 accounts: 5 active sessions + 1 expired session each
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
        createFcm: true, // Token tied to expired session -> tests buildActiveFcmTokenWhere
        createdDaysAgo: 35,
        absoluteExpired: uIdx === 0,
        lastUsedMinutesAgo: 15 * 24 * 60,
        presetIndex: (uIdx + 5) % DEVICE_PRESETS.length,
        id: seedUuid('session', `primary-${uIdx}-expired`),
      });
    }

    // Power user (minh.nguyen): 11 active sessions (near MAX_CONCURRENT_SESSIONS = 12)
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

    // Other active users: 1-2 active sessions + some expired sessions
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

    // Hash refresh tokens in parallel batches (cost 10, matching AuthService.hashRefreshToken)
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
    // 4. FCM TOKENS (WEB, IOS, ANDROID - ACTIVE & REVOKED)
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
    // 5. REALTIME CHAT (CONVERSATIONS, MEMBERS, MESSAGES)
    // ----------------------------------------------------------
    const allChatUsers = activeVerifiedUserIds;
    const conversationRows: Prisma.ConversationCreateManyInput[] = [];
    const messageRows: Prisma.ChatMessageCreateManyInput[] = [];
    const memberRows: Prisma.ConversationMemberCreateManyInput[] = [];

    // Helper to populate messages & members for a conversation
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

    // 5a. 20 DIRECT Conversations
    const directPairs: {
      key: string;
      userA: string;
      userB: string;
      messageCount: number;
      startDaysAgo: number;
      endMinutesAgo: number;
    }[] = [
      // Heavy direct conversation (65 messages) for pagination testing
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
      // Empty direct conversation (0 messages edge case)
      {
        userA: kevinId,
        messageCount: 0,
        startDaysAgo: 2,
        endMinutesAgo: 1440,
        key: 'dm-kevin-empty',
        userB: allChatUsers[14],
      },
      // Direct chats for Hey TaCuong & Ta Cuong & other users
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

    // 5b. 10 GROUP Conversations
    const groupSpecs = [
      {
        title: 'Dogs',
        key: 'grp-dogs',
        endMinutesAgo: 8,
        messageCount: 25,
        startDaysAgo: 15,
        createdById: kevinId,
        id: 'd16968ce-c248-436d-8b3f-058478429c7a',
        memberIds: [kevinId, heyId, taCuongId, minhId, linhId],
      },
      {
        endMinutesAgo: 2,
        messageCount: 68, // Deep message pagination test
        startDaysAgo: 29,
        key: 'grp-core-eng',
        createdById: kevinId,
        title: 'Gia Pha Core Engineering',
        id: seedUuid('conversation', 'grp-core-eng'),
        memberIds: [
          kevinId,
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
        createdById: heyId,
        key: 'grp-product-design',
        title: 'Product & Design Sync',
        id: seedUuid('conversation', 'grp-product-design'),
        memberIds: [
          kevinId,
          heyId,
          linhId,
          anhId,
          thaoId,
          vyId,
          allChatUsers[12],
          allChatUsers[13],
        ],
      },
      {
        messageCount: 42,
        startDaysAgo: 21,
        endMinutesAgo: 32,
        createdById: tuanId,
        key: 'grp-qa-release',
        title: 'QA & Release Readiness',
        id: seedUuid('conversation', 'grp-qa-release'),
        memberIds: [
          kevinId,
          heyId,
          taCuongId,
          minhId,
          tuanId,
          huyId,
          namId,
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
        key: 'grp-hanoi-lunch',
        title: 'Hà Nội Coffee & Lunch',
        memberIds: allChatUsers.slice(0, 15),
        id: seedUuid('conversation', 'grp-hanoi-lunch'),
      },
      {
        messageCount: 24,
        startDaysAgo: 16,
        createdById: heyId,
        endMinutesAgo: 110,
        key: 'grp-support',
        title: 'Customer Support Escalations',
        id: seedUuid('conversation', 'grp-support'),
        memberIds: [kevinId, heyId, anhId, huyId, allChatUsers[26], allChatUsers[27]],
      },
      {
        messageCount: 20,
        startDaysAgo: 14,
        endMinutesAgo: 190,
        key: 'grp-security',
        createdById: kevinId,
        title: 'Security & Incident Response',
        id: seedUuid('conversation', 'grp-security'),
        memberIds: [kevinId, heyId, minhId, huyId, namId],
      },
      {
        messageCount: 28,
        startDaysAgo: 12,
        createdById: vyId,
        endMinutesAgo: 260,
        key: 'grp-beta-testers',
        title: 'Mobile App Beta Testers',
        memberIds: allChatUsers.slice(0, 18),
        id: seedUuid('conversation', 'grp-beta-testers'),
      },
      {
        endMinutesAgo: 6,
        messageCount: 48,
        startDaysAgo: 27,
        createdById: kevinId,
        key: 'grp-community-hall',
        title: 'Gia Pha Community Hall',
        memberIds: allChatUsers.slice(0, 30), // Large 30-member group
        id: seedUuid('conversation', 'grp-community-hall'),
      },
      {
        messageCount: 0, // Empty group edge case
        startDaysAgo: 3,
        createdById: heyId,
        endMinutesAgo: 400,
        key: 'grp-empty-planning',
        title: 'Empty Planning Room',
        memberIds: [kevinId, heyId, taCuongId, minhId],
        id: seedUuid('conversation', 'grp-empty-planning'),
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
    // 6. NOTIFICATIONS & NOTIFICATION DELIVERIES
    // ----------------------------------------------------------
    const notificationRows: Prisma.NotificationCreateManyInput[] = [];
    const deliveryRows: Prisma.NotificationDeliveryCreateManyInput[] = [];

    const actors = [kevinId, heyId, minhId, linhId, huyId, null];

    function addNotificationsForUser(userId: string, userTag: string, count: number) {
      const userTokens = fcmTokensByUser.get(userId) ?? [];

      for (let n = 0; n < count; n++) {
        const tpl = NOTIFICATION_TEMPLATES[n % NOTIFICATION_TEMPLATES.length];
        const notifId = seedUuid('notification', `${userTag}-${n}`);
        const createdAt = minutesAgo(n * 95 + 15);
        // Roughly 40% unread, 60% read (recent ones mostly unread)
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
          metadata: tpl.metadata ? { ...tpl.metadata, seedIndex: n } : undefined,
          title: `${tpl.title}${n >= NOTIFICATION_TEMPLATES.length ? ` #${n + 1}` : ''}`,
        });

        // Create NotificationDelivery rows covering all 5 statuses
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
            lastError = 'Requested entity was not found.';
          } else if (n % 11 === 8) {
            status = NotificationDeliveryStatus.FAILED;
            attempts = 5;
            failedAt = new Date(createdAt.getTime() + 10 * 60 * 1000);
            errorCode = 'messaging/internal-error';
            lastError = 'FCM backend encountered an internal error after 5 attempts.';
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

    // 4+ pages of notifications for each of the 3 primary accounts
    addNotificationsForUser(kevinId, 'kevin', 42);
    addNotificationsForUser(heyId, 'hey', 38);
    addNotificationsForUser(taCuongId, 'tacuong', 36);

    // Additional notifications across 20 other seeded users
    for (let i = 3; i < Math.min(23, activeVerifiedUserIds.length); i++) {
      addNotificationsForUser(activeVerifiedUserIds[i], `user-${i}`, 6);
    }

    await prisma.notification.createMany({ data: notificationRows });
    await prisma.notificationDelivery.createMany({ data: deliveryRows });

    // ----------------------------------------------------------
    // 6. GENEALOGY DOMAIN SAMPLE DATA (IDEMPOTENT)
    // ----------------------------------------------------------
    const nguyenId = seedUuid('genealogy', 'ho-nguyen');
    const tranId = seedUuid('genealogy', 'ho-tran');

    await prisma.genealogy.createMany({
      skipDuplicates: true,
      data: [
        {
          id: nguyenId,
          ownerId: heyId,
          isDiscoverable: true,
          name: 'Gia phả họ Nguyễn Đức',
          description:
            'Dòng họ Nguyễn Đức khởi nguồn từ vùng đồng bằng Bắc Bộ, lưu giữ thông tin các thế hệ và ngày giỗ truyền thống.',
        },
        {
          id: tranId,
          ownerId: minhId,
          isDiscoverable: true,
          name: 'Gia phả họ Trần Minh',
          description:
            'Tư liệu gia phả chi trưởng họ Trần Minh tại miền Trung, kết nối các chi nhánh trong và ngoài nước.',
        },
      ],
    });

    // Memberships:
    // - kevin (system-admin) intentionally has NO genealogy membership
    // - hey (admin) is OWNER of ho Nguyen, MEMBER of ho Tran
    // - minh (admin) is ADMIN of ho Nguyen, OWNER of ho Tran
    // - tacuong (user) is MEMBER of BOTH genealogies
    // - anh (user) has a PENDING join request to ho Nguyen
    await prisma.genealogyMembership.createMany({
      skipDuplicates: true,
      data: [
        {
          userId: heyId,
          reviewedById: heyId,
          genealogyId: nguyenId,
          reviewedAt: daysAgo(90),
          role: GenealogyRole.OWNER,
          status: MembershipStatus.APPROVED,
          id: seedUuid('gmem', 'nguyen-hey'),
        },
        {
          userId: minhId,
          reviewedById: heyId,
          genealogyId: nguyenId,
          reviewedAt: daysAgo(85),
          role: GenealogyRole.ADMIN,
          status: MembershipStatus.APPROVED,
          id: seedUuid('gmem', 'nguyen-minh'),
        },
        {
          userId: taCuongId,
          reviewedById: heyId,
          genealogyId: nguyenId,
          reviewedAt: daysAgo(60),
          role: GenealogyRole.MEMBER,
          status: MembershipStatus.APPROVED,
          id: seedUuid('gmem', 'nguyen-tacuong'),
        },
        {
          userId: anhId,
          genealogyId: nguyenId,
          role: GenealogyRole.MEMBER,
          status: MembershipStatus.PENDING,
          id: seedUuid('gmem', 'nguyen-anh-pending'),
          message:
            'Cháu thuộc chi 2 họ Nguyễn Đức, xin phép gia nhập để cập nhật thông tin ông bà.',
        },
        {
          userId: minhId,
          genealogyId: tranId,
          reviewedById: minhId,
          reviewedAt: daysAgo(70),
          role: GenealogyRole.OWNER,
          id: seedUuid('gmem', 'tran-minh'),
          status: MembershipStatus.APPROVED,
        },
        {
          userId: heyId,
          genealogyId: tranId,
          reviewedById: minhId,
          reviewedAt: daysAgo(50),
          role: GenealogyRole.MEMBER,
          id: seedUuid('gmem', 'tran-hey'),
          status: MembershipStatus.APPROVED,
        },
        {
          userId: taCuongId,
          genealogyId: tranId,
          reviewedById: minhId,
          reviewedAt: daysAgo(45),
          role: GenealogyRole.MEMBER,
          status: MembershipStatus.APPROVED,
          id: seedUuid('gmem', 'tran-tacuong'),
        },
      ],
    });

    // Persons in Ho Nguyen (4 generations, male & female branches, partial dates, lunar death)
    const pN = (k: string) => seedUuid('person-nguyen', k);
    await prisma.genealogyPerson.createMany({
      skipDuplicates: true,
      data: [
        {
          birthYear: 1920,
          deathYear: 1995,
          isDeceased: true,
          deathLunarDay: 15,
          createdById: heyId,
          deathIsLunar: true,
          deathLunarMonth: 8,
          gender: Gender.MALE,
          deathLunarYear: 1995,
          deathPlace: 'Hà Nội',
          genealogyId: nguyenId,
          id: pN('gen1-to-ong'),
          birthPlace: 'Nam Định',
          fullName: 'Nguyễn Đức Tổ',
          deathDatePrecision: DatePrecision.DAY,
          birthDatePrecision: DatePrecision.YEAR,
          biography: 'Cụ tổ chi trưởng họ Nguyễn Đức.',
        },
        {
          birthYear: 1924,
          deathYear: 2002,
          isDeceased: true,
          deathLunarDay: 10,
          createdById: heyId,
          deathIsLunar: true,
          deathLunarMonth: 3,
          deathLunarYear: 2002,
          id: pN('gen1-to-ba'),
          gender: Gender.FEMALE,
          genealogyId: nguyenId,
          birthPlace: 'Thái Bình',
          fullName: 'Lê Thị Hiền',
          deathDatePrecision: DatePrecision.DAY,
          birthDatePrecision: DatePrecision.YEAR,
        },
        {
          birthDay: 20,
          birthMonth: 4,
          birthYear: 1952,
          isDeceased: false,
          createdById: heyId,
          id: pN('gen2-nam'),
          gender: Gender.MALE,
          birthPlace: 'Hà Nội',
          genealogyId: nguyenId,
          fullName: 'Nguyễn Đức Nam',
          birthDatePrecision: DatePrecision.DAY,
        },
        {
          birthMonth: 11,
          birthYear: 1956,
          isDeceased: false,
          createdById: heyId,
          id: pN('gen2-lan'),
          birthPlace: 'Hà Nội',
          gender: Gender.FEMALE,
          genealogyId: nguyenId,
          fullName: 'Nguyễn Thị Lan',
          birthDatePrecision: DatePrecision.MONTH,
          notes: 'Nhánh ngoại — con cháu theo họ mẹ vẫn được ghi nhận đầy đủ.',
        },
        {
          birthDay: 12,
          birthMonth: 6,
          birthYear: 1982,
          isDeceased: false,
          createdById: heyId,
          gender: Gender.MALE,
          id: pN('gen3-minh'),
          birthPlace: 'Hà Nội',
          genealogyId: nguyenId,
          fullName: 'Nguyễn Đức Minh',
          birthDatePrecision: DatePrecision.DAY,
        },
        {
          birthDay: 14,
          birthMonth: 2,
          birthYear: 1990,
          isDeceased: false,
          createdById: heyId,
          gender: Gender.MALE,
          id: pN('gen3-cuong'),
          genealogyId: nguyenId,
          fullName: 'Nguyễn Đức Cường',
          birthPlace: 'TP. Hồ Chí Minh',
          birthDatePrecision: DatePrecision.DAY,
        },
        {
          birthDay: 5,
          birthMonth: 9,
          birthYear: 1986,
          isDeceased: false,
          createdById: heyId,
          id: pN('gen3-mai'),
          birthPlace: 'Hà Nội',
          gender: Gender.FEMALE,
          genealogyId: nguyenId,
          fullName: 'Phạm Thị Mai',
          birthDatePrecision: DatePrecision.DAY,
          notes: 'Con của bà Nguyễn Thị Lan (nhánh ngoại).',
        },
        {
          birthYear: 1975,
          isDeceased: false,
          createdById: heyId,
          gender: Gender.MALE,
          genealogyId: nguyenId,
          id: pN('independent-root'),
          birthDatePrecision: DatePrecision.YEAR,
          fullName: 'Nguyễn Văn Khải (chưa rõ nhánh)',
          notes: 'Hồ sơ độc lập chờ xác minh quan hệ tổ tiên.',
        },
        {
          birthDay: 3,
          birthMonth: 7,
          birthYear: 1989,
          isDeceased: false,
          createdById: heyId,
          id: pN('gen3-hoa'),
          birthPlace: 'Hà Nội',
          gender: Gender.FEMALE,
          genealogyId: nguyenId,
          fullName: 'Nguyễn Thị Hoa',
          birthDatePrecision: DatePrecision.DAY,
          notes: 'Con nuôi của ông Nguyễn Đức Nam (cùng thế hệ đời 3).',
        },
        {
          birthDay: 19,
          birthMonth: 11,
          birthYear: 2012,
          isDeceased: false,
          createdById: heyId,
          id: pN('gen4-bao'),
          gender: Gender.MALE,
          birthPlace: 'Hà Nội',
          genealogyId: nguyenId,
          fullName: 'Nguyễn Đức Bảo',
          birthDatePrecision: DatePrecision.DAY,
          notes: 'Chắt đích tôn (đời 4) — con của Nguyễn Đức Minh.',
        },
      ],
    });

    // Persons in Ho Tran (separate Person record for the same User tacuong!)
    const pT = (k: string) => seedUuid('person-tran', k);
    await prisma.genealogyPerson.createMany({
      skipDuplicates: true,
      data: [
        {
          birthYear: 1930,
          deathYear: 2010,
          isDeceased: true,
          id: pT('gen1-ong'),
          createdById: minhId,
          gender: Gender.MALE,
          genealogyId: tranId,
          fullName: 'Trần Minh Khang',
          birthDatePrecision: DatePrecision.YEAR,
          deathDatePrecision: DatePrecision.YEAR,
        },
        {
          birthDay: 14,
          birthMonth: 2,
          birthYear: 1990,
          isDeceased: false,
          createdById: minhId,
          gender: Gender.MALE,
          genealogyId: tranId,
          id: pT('gen2-tacuong'),
          fullName: 'Trần Bảo Cường',
          birthDatePrecision: DatePrecision.DAY,
        },
      ],
    });

    // Link tacuong account to TWO DIFFERENT Person records across two genealogies
    await prisma.personAccountAssociation.createMany({
      skipDuplicates: true,
      data: [
        {
          linkedById: heyId,
          userId: taCuongId,
          genealogyId: nguyenId,
          personId: pN('gen3-cuong'),
          id: seedUuid('paa', 'nguyen-tacuong'),
        },
        {
          userId: taCuongId,
          linkedById: minhId,
          genealogyId: tranId,
          personId: pT('gen2-tacuong'),
          id: seedUuid('paa', 'tran-tacuong'),
        },
      ],
    });

    // Parent-child relationships in Ho Nguyen (including female branch having child)
    await prisma.parentChildRelationship.createMany({
      skipDuplicates: true,
      data: [
        {
          createdById: heyId,
          genealogyId: nguyenId,
          childId: pN('gen2-nam'),
          id: seedUuid('pc', 'n-1'),
          parentId: pN('gen1-to-ong'),
          type: ParentChildType.BIOLOGICAL,
        },
        {
          createdById: heyId,
          genealogyId: nguyenId,
          childId: pN('gen2-nam'),
          id: seedUuid('pc', 'n-2'),
          parentId: pN('gen1-to-ba'),
          type: ParentChildType.BIOLOGICAL,
        },
        {
          createdById: heyId,
          genealogyId: nguyenId,
          childId: pN('gen2-lan'),
          id: seedUuid('pc', 'n-3'),
          parentId: pN('gen1-to-ong'),
          type: ParentChildType.BIOLOGICAL,
        },
        {
          createdById: heyId,
          genealogyId: nguyenId,
          childId: pN('gen2-lan'),
          id: seedUuid('pc', 'n-4'),
          parentId: pN('gen1-to-ba'),
          type: ParentChildType.BIOLOGICAL,
        },
        {
          createdById: heyId,
          genealogyId: nguyenId,
          childId: pN('gen3-minh'),
          parentId: pN('gen2-nam'),
          id: seedUuid('pc', 'n-5'),
          type: ParentChildType.BIOLOGICAL,
        },
        {
          createdById: heyId,
          genealogyId: nguyenId,
          parentId: pN('gen2-nam'),
          childId: pN('gen3-cuong'),
          id: seedUuid('pc', 'n-6'),
          type: ParentChildType.BIOLOGICAL,
        },
        {
          createdById: heyId,
          genealogyId: nguyenId,
          childId: pN('gen3-mai'),
          parentId: pN('gen2-lan'),
          id: seedUuid('pc', 'n-7'),
          type: ParentChildType.BIOLOGICAL,
        },
        {
          createdById: heyId,
          genealogyId: nguyenId,
          childId: pN('gen3-hoa'),
          parentId: pN('gen2-nam'),
          id: seedUuid('pc', 'n-8'),
          notes: 'Quan hệ con nuôi.',
          type: ParentChildType.ADOPTED,
        },
        {
          createdById: heyId,
          genealogyId: nguyenId,
          childId: pN('gen4-bao'),
          id: seedUuid('pc', 'n-9'),
          parentId: pN('gen3-minh'),
          type: ParentChildType.BIOLOGICAL,
        },
        {
          createdById: minhId,
          genealogyId: tranId,
          parentId: pT('gen1-ong'),
          id: seedUuid('pc', 't-1'),
          childId: pT('gen2-tacuong'),
          type: ParentChildType.BIOLOGICAL,
        },
      ],
    });

    // Marriages (linked Person spouse + external non-Person spouse + remarriage history)
    await prisma.marriageRelationship.createMany({
      skipDuplicates: true,
      data: [
        {
          endYear: 1995,
          startYear: 1948,
          createdById: heyId,
          genealogyId: nguyenId,
          spouseName: 'Lê Thị Hiền',
          id: seedUuid('mar', 'n-1'),
          personId: pN('gen1-to-ong'),
          spouseGender: Gender.FEMALE,
          status: MarriageStatus.WIDOWED,
          spousePersonId: pN('gen1-to-ba'),
          endDatePrecision: DatePrecision.YEAR,
          startDatePrecision: DatePrecision.YEAR,
        },
        {
          sortOrder: 0,
          endYear: 1986,
          startYear: 1978,
          createdById: heyId,
          genealogyId: nguyenId,
          personId: pN('gen2-nam'),
          id: seedUuid('mar', 'n-2'),
          spouseName: 'Trần Thị Thu',
          spouseGender: Gender.FEMALE,
          status: MarriageStatus.DIVORCED,
          endDatePrecision: DatePrecision.YEAR,
          startDatePrecision: DatePrecision.YEAR,
          notes: 'Vợ/chồng không có node riêng trong cây gia phả.',
        },
        {
          sortOrder: 1,
          startDay: 12,
          startMonth: 10,
          startYear: 1988,
          createdById: heyId,
          genealogyId: nguyenId,
          personId: pN('gen2-nam'),
          spouseName: 'Đỗ Thị Hạnh',
          id: seedUuid('mar', 'n-3'),
          spouseGender: Gender.FEMALE,
          status: MarriageStatus.CURRENT,
          startDatePrecision: DatePrecision.DAY,
        },
      ],
    });

    // Milestones (including lunar recurring death anniversary)
    await prisma.milestone.createMany({
      skipDuplicates: true,
      data: [
        {
          lunarDay: 15,
          isLunar: true,
          lunarMonth: 8,
          eventYear: 1995,
          lunarYear: 1995,
          isRecurring: true,
          createdById: heyId,
          genealogyId: nguyenId,
          personId: pN('gen1-to-ong'),
          id: seedUuid('ms', 'n-gio-to'),
          datePrecision: DatePrecision.DAY,
          title: 'Ngày giỗ cụ Nguyễn Đức Tổ',
          type: MilestoneType.DEATH_ANNIVERSARY,
          description: 'Lễ giỗ thường niên tại nhà thờ họ Nguyễn Đức (15/8 Âm lịch).',
        },
        {
          eventDay: 22,
          eventMonth: 2,
          eventYear: 2026,
          isRecurring: true,
          createdById: heyId,
          genealogyId: nguyenId,
          type: MilestoneType.REUNION,
          id: seedUuid('ms', 'n-hop-mat'),
          datePrecision: DatePrecision.DAY,
          title: 'Họp mặt đầu xuân dòng họ Nguyễn Đức',
          description: 'Gặp gỡ con cháu các chi nhân dịp đầu năm mới.',
        },
        {
          eventDay: 20,
          eventMonth: 4,
          eventYear: 1952,
          isRecurring: true,
          createdById: heyId,
          genealogyId: nguyenId,
          personId: pN('gen2-nam'),
          type: MilestoneType.BIRTHDAY,
          id: seedUuid('ms', 'n-sn-nam'),
          datePrecision: DatePrecision.DAY,
          title: 'Mừng thọ ông Nguyễn Đức Nam',
        },
      ],
    });

    // Document Categories
    const catPhado = seedUuid('doccat', 'nguyen-pha-do');
    const catAnh = seedUuid('doccat', 'nguyen-hinh-anh');
    await prisma.documentCategory.createMany({
      skipDuplicates: true,
      data: [
        {
          id: catPhado,
          sortOrder: 0,
          createdById: heyId,
          genealogyId: nguyenId,
          name: 'Phả đồ & Văn tự cổ',
          description: 'Bản chụp sắc phong, gia phả cũ và văn tự lịch sử.',
        },
        {
          id: catAnh,
          sortOrder: 1,
          createdById: heyId,
          genealogyId: nguyenId,
          name: 'Hình ảnh gia đình',
          description: 'Ảnh tư liệu các buổi họp mặt và chân dung tiền nhân.',
        },
      ],
    });

    // Change Proposals (PENDING CREATE_PERSON does NOT exist in genealogy_persons!)
    const pendingPropId = seedUuid('prop', 'n-pending-create');
    const approvedPropId = seedUuid('prop', 'n-approved-update');
    const rejectedPropId = seedUuid('prop', 'n-rejected-spouse');
    await prisma.changeProposal.createMany({
      skipDuplicates: true,
      data: [
        {
          id: pendingPropId,
          genealogyId: nguyenId,
          submittedById: taCuongId,
          targetEntityType: 'PERSON',
          status: ProposalStatus.PENDING,
          type: ProposalType.CREATE_PERSON,
          title: 'Đề xuất thêm thành viên Nguyễn Đức An',
          reason: 'Cháu mới sinh năm 2024, là con của anh Nguyễn Đức Minh.',
          payload: {
            birthDay: 18,
            birthMonth: 5,
            birthYear: 2024,
            isDeceased: false,
            gender: Gender.MALE,
            fullName: 'Nguyễn Đức An',
            parentIds: [pN('gen3-minh')],
            birthDatePrecision: DatePrecision.DAY,
          },
        },
        {
          baseVersion: 1,
          reviewerId: heyId,
          id: approvedPropId,
          genealogyId: nguyenId,
          reviewedAt: daysAgo(10),
          submittedById: taCuongId,
          targetEntityType: 'PERSON',
          targetEntityId: pN('gen2-nam'),
          appliedEntityId: pN('gen2-nam'),
          status: ProposalStatus.APPROVED,
          type: ProposalType.UPDATE_PERSON,
          payload: { birthPlace: 'Hà Nội' },
          beforeSnapshot: { birthPlace: null },
          title: 'Bổ sung nơi sinh cho ông Nguyễn Đức Nam',
        },
        {
          id: rejectedPropId,
          reviewerId: minhId,
          genealogyId: nguyenId,
          reviewedAt: daysAgo(5),
          submittedById: taCuongId,
          targetEntityType: 'PERSON',
          type: ProposalType.ADD_SPOUSE,
          status: ProposalStatus.REJECTED,
          targetEntityId: pN('gen3-minh'),
          title: 'Đề xuất bổ sung hôn nhân cho Nguyễn Đức Minh',
          payload: { spouseGender: Gender.FEMALE, spouseName: 'Chưa xác định' },
          rejectionReason: 'Thông tin chưa đầy đủ, vui lòng bổ sung họ tên và năm kết hôn.',
        },
      ],
    });

    await prisma.approvalHistory.createMany({
      skipDuplicates: true,
      data: [
        {
          actorId: taCuongId,
          action: 'SUBMITTED',
          proposalId: pendingPropId,
          id: seedUuid('apphist', '1'),
          note: 'Gửi đề xuất thêm thành viên mới',
        },
        {
          actorId: taCuongId,
          action: 'SUBMITTED',
          proposalId: approvedPropId,
          id: seedUuid('apphist', '2'),
        },
        {
          actorId: heyId,
          action: 'APPROVED',
          proposalId: approvedPropId,
          id: seedUuid('apphist', '3'),
          note: 'Đã xác nhận thông tin chính xác.',
        },
        {
          actorId: taCuongId,
          action: 'SUBMITTED',
          proposalId: rejectedPropId,
          id: seedUuid('apphist', '4'),
        },
        {
          actorId: minhId,
          action: 'REJECTED',
          proposalId: rejectedPropId,
          id: seedUuid('apphist', '5'),
          note: 'Thông tin chưa đầy đủ, vui lòng bổ sung họ tên và năm kết hôn.',
        },
      ],
    });

    await prisma.auditLog.createMany({
      skipDuplicates: true,
      data: [
        {
          entityId: heyId,
          actorId: kevinId,
          entityType: 'USER',
          action: 'ROLE_ASSIGNED',
          scope: AuditScope.SYSTEM,
          metadata: { role: 'admin' },
          id: seedUuid('audit', 'sys-role-grant'),
        },
        {
          actorId: heyId,
          entityId: nguyenId,
          genealogyId: nguyenId,
          entityType: 'GENEALOGY',
          action: 'GENEALOGY_CREATED',
          scope: AuditScope.GENEALOGY,
          id: seedUuid('audit', 'gen-create-nguyen'),
          metadata: { name: 'Gia phả họ Nguyễn Đức' },
        },
      ],
    });

    // ----------------------------------------------------------
    // SUMMARY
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
      personCount,
      parentChildCount,
      marriageCount,
      milestoneCount,
      proposalCount,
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
      prisma.genealogyPerson.count(),
      prisma.parentChildRelationship.count(),
      prisma.marriageRelationship.count(),
      prisma.milestone.count(),
      prisma.changeProposal.count(),
    ]);

    console.warn('Seed completed successfully!');
    console.warn(
      JSON.stringify(
        {
          roles: roleCount,
          users: userCount,
          fcmTokens: fcmCount,
          chatMessages: msgCount,
          sessions: sessionCount,
          conversations: convCount,
          userRoles: userRoleCount,
          notifications: notifCount,
          milestones: milestoneCount,
          genealogies: genealogyCount,
          permissions: permissionCount,
          genealogyPersons: personCount,
          changeProposals: proposalCount,
          rolePermissions: rolePermCount,
          conversationMembers: memberCount,
          marriageRelationships: marriageCount,
          notificationDeliveries: deliveryCount,
          defaultSeedPassword: DEFAULT_SEED_PASSWORD,
          parentChildRelationships: parentChildCount,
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
  console.error('Seed failed:', error);
  process.exit(1);
});
