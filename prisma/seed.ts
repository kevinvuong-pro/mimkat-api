import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import {
  type Prisma,
  PrismaClient,
  PushPlatform,
  ConversationType,
  NotificationDeliveryStatus,
} from '../src/generated/prisma/client.js';
import { PrismaPg } from '@prisma/adapter-pg';

// ============================================================
// HELPERS & DETERMINISTIC UUIDS (UUID v4 compliant)
// ============================================================

function seedUuid(namespace: string, key: string | number): string {
  const hash = crypto.createHash('sha256').update(`mimkat-seed:${namespace}:${key}`).digest('hex');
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
// CONSTANTS (MATCHING EXISTING DATABASE & MIGRATIONS)
// ============================================================

const DEFAULT_SEED_PASSWORD = 'Password123!';

const SYSTEM_ROLES = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'system-admin',
    description: 'Full system access',
    isSystem: true,
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    name: 'admin',
    description: 'Business administration access',
    isSystem: true,
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    name: 'user',
    description: 'Standard user access',
    isSystem: true,
  },
] as const;

const CUSTOM_ROLES = [
  { name: 'moderator', description: 'Community & chat content moderation' },
  { name: 'support-agent', description: 'Customer support and user assistance' },
  { name: 'community-manager', description: 'Manage group chats and community announcements' },
  { name: 'notification-broadcaster', description: 'Broadcast notifications to users' },
  { name: 'group-host', description: 'Create and manage group conversations' },
  { name: 'chat-observer', description: 'Read-only chat access without sending or calling' },
  { name: 'auditor', description: 'Read-only access to roles, permissions, users, and audit logs' },
  { name: 'qa-tester', description: 'Quality assurance testing access across features' },
  { name: 'billing-viewer', description: 'View billing reports and usage analytics' },
  { name: 'content-editor', description: 'Create announcements and edit platform content' },
  { name: 'operations-lead', description: 'Manage users, roles, and operational settings' },
  { name: 'guest', description: 'Minimal role with no assigned permissions (RBAC edge case)' },
] as const;

const SYSTEM_PERMISSIONS = [
  {
    id: '00000000-0000-4000-8000-000000000101',
    resource: 'roles',
    action: 'read',
    description: 'View roles',
  },
  {
    id: '00000000-0000-4000-8000-000000000102',
    resource: 'roles',
    action: 'create',
    description: 'Create roles',
  },
  {
    id: '00000000-0000-4000-8000-000000000103',
    resource: 'roles',
    action: 'update',
    description: 'Update roles',
  },
  {
    id: '00000000-0000-4000-8000-000000000104',
    resource: 'roles',
    action: 'delete',
    description: 'Delete roles',
  },
  {
    id: '00000000-0000-4000-8000-000000000105',
    resource: 'permissions',
    action: 'read',
    description: 'View permissions',
  },
  {
    id: '00000000-0000-4000-8000-000000000106',
    resource: 'permissions',
    action: 'manage',
    description: 'Manage permissions',
  },
  {
    id: '00000000-0000-4000-8000-000000000107',
    resource: 'users',
    action: 'read',
    description: 'View users for role assignment',
  },
  {
    id: '00000000-0000-4000-8000-000000000108',
    resource: 'users',
    action: 'assign_roles',
    description: 'Assign roles to users',
  },
  {
    id: '00000000-0000-4000-8000-000000000109',
    resource: '*',
    action: '*',
    description: 'Full system access',
  },
  {
    id: '00000000-0000-4000-8000-000000000201',
    resource: 'notifications',
    action: 'read',
    description: 'View own notifications',
  },
  {
    id: '00000000-0000-4000-8000-000000000202',
    resource: 'notifications',
    action: 'manage_devices',
    description: 'Manage own push notification devices',
  },
  {
    id: '00000000-0000-4000-8000-000000000203',
    resource: 'notifications',
    action: 'create',
    description: 'Send notifications to users',
  },
  {
    id: '00000000-0000-4000-8000-000000000301',
    resource: 'chat',
    action: 'read',
    description: 'View chat conversations and messages',
  },
  {
    id: '00000000-0000-4000-8000-000000000302',
    resource: 'chat',
    action: 'send',
    description: 'Send chat messages and start direct chats',
  },
  {
    id: '00000000-0000-4000-8000-000000000303',
    resource: 'chat',
    action: 'call',
    description: 'Make and receive direct video calls',
  },
  {
    id: '00000000-0000-4000-8000-000000000304',
    resource: 'chat',
    action: 'manage_groups',
    description: 'Create and manage group conversations',
  },
] as const;

const CUSTOM_PERMISSIONS = [
  { resource: 'audit', action: 'read', description: 'View audit logs' },
  { resource: 'audit', action: 'export', description: 'Export audit logs' },
  { resource: 'reports', action: 'read', description: 'View operational reports' },
  { resource: 'reports', action: 'create', description: 'Generate new reports' },
  { resource: 'reports', action: 'export', description: 'Export reports to CSV/PDF' },
  { resource: 'users', action: 'update', description: 'Update user account status and details' },
  { resource: 'users', action: 'deactivate', description: 'Deactivate user accounts' },
  { resource: 'settings', action: 'read', description: 'View application settings' },
  { resource: 'settings', action: 'update', description: 'Modify application settings' },
  { resource: 'chat', action: 'moderate', description: 'Moderate messages and group members' },
  { resource: 'notifications', action: 'delete', description: 'Delete broadcast notifications' },
  { resource: 'analytics', action: 'read', description: 'View platform usage analytics' },
] as const;

const ROLE_PERMISSION_MATRIX: Record<string, string[]> = {
  'system-admin': ['*/*'],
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
    'chat/call',
    'chat/manage_groups',
  ],
  user: [
    'notifications/read',
    'notifications/manage_devices',
    'chat/read',
    'chat/send',
    'chat/call',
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
  'support-agent': [
    'users/read',
    'chat/read',
    'chat/send',
    'chat/call',
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
  ],
  'community-manager': [
    'chat/read',
    'chat/send',
    'chat/call',
    'chat/manage_groups',
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'analytics/read',
  ],
  'notification-broadcaster': [
    'users/read',
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'notifications/delete',
  ],
  'group-host': [
    'chat/read',
    'chat/send',
    'chat/call',
    'chat/manage_groups',
    'notifications/read',
    'notifications/manage_devices',
  ],
  'chat-observer': ['chat/read', 'notifications/read'],
  auditor: [
    'roles/read',
    'permissions/read',
    'users/read',
    'audit/read',
    'audit/export',
    'reports/read',
    'analytics/read',
  ],
  'qa-tester': [
    'roles/read',
    'permissions/read',
    'users/read',
    'chat/read',
    'chat/send',
    'chat/call',
    'chat/manage_groups',
    'notifications/read',
    'notifications/manage_devices',
    'notifications/create',
    'reports/read',
  ],
  'billing-viewer': ['reports/read', 'reports/export', 'analytics/read', 'notifications/read'],
  'content-editor': [
    'notifications/read',
    'notifications/create',
    'chat/read',
    'chat/send',
    'settings/read',
  ],
  'operations-lead': [
    'roles/read',
    'users/read',
    'users/update',
    'users/deactivate',
    'users/assign_roles',
    'settings/read',
    'settings/update',
    'reports/read',
    'reports/create',
    'audit/read',
  ],
  guest: [],
};

// Existing real users observed in postgresql://localhost:5432/mimkat
const EXISTING_PRIMARY_USERS = [
  {
    id: '5f3adb76-cc50-4f3c-ac18-77fae230e017',
    email: 'kevinvuong.work@gmail.com',
    password: '$2b$12$khxHM8K0XqQLQF.cuYvc0uZ59OYMlbAAlDbZCi9CaGXxqRT4B2Q36',
    googleId: '118289335179566927292',
    username: 'kevinvuong',
    fullName: 'Kevin Vuong',
    avatar: 'https://giffiles.alphacoders.com/218/218663.gif',
    phoneNumber: '+84901234567',
    roles: ['system-admin'],
  },
  {
    id: 'b067197d-74de-409e-8b9d-310637347c84',
    email: 'hey.tacuong@gmail.com',
    password: '$2b$12$khxHM8K0XqQLQF.cuYvc0uZ59OYMlbAAlDbZCi9CaGXxqRT4B2Q36',
    googleId: null,
    username: 'heytacuong',
    fullName: 'Hey TaCuong',
    avatar: 'https://giffiles.alphacoders.com/155/15591.gif',
    phoneNumber: '+84902345678',
    roles: ['admin'],
  },
  {
    id: 'd69478ca-a6fa-4b16-904e-43ce5c954f74',
    email: 'tacuong.vuong@gmail.com',
    password: '$2b$12$TwpwRF.Vrf7dTFeRE0WzkeMqXg0PiEExdT0UAY7HbYdsqh22iZEA2',
    googleId: null,
    username: 'tacuong',
    fullName: 'Ta Cuong',
    avatar: '',
    phoneNumber: '+84903456789',
    roles: ['user'],
  },
] as const;

interface SeedUserSpec {
  key: string;
  email: string;
  username: string | null;
  fullName: string;
  phoneNumber: string | null;
  avatar: string | null;
  roles: string[];
  isActive?: boolean;
  isEmailVerified?: boolean;
  hasPassword?: boolean;
  googleId?: string | null;
  verificationToken?: { token: string; expiresAt: Date };
  passwordResetToken?: { token: string; expiresAt: Date };
  createdAt?: Date;
}

function buildSeedUserSpecs(): SeedUserSpec[] {
  const avatarUrl = (seed: string) =>
    `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(seed)}`;

  return [
    // --- Power / Admin / Staff Users ---
    {
      key: 'u01',
      email: 'minh.nguyen@mimkat.dev',
      username: 'minhnguyen',
      fullName: 'Nguyễn Đức Minh',
      phoneNumber: '+84912000101',
      avatar: avatarUrl('minhnguyen'),
      roles: ['admin', 'auditor'],
    },
    {
      key: 'u02',
      email: 'linh.tran@mimkat.dev',
      username: 'linhtran',
      fullName: 'Trần Khánh Linh',
      phoneNumber: '+84912000102',
      avatar: avatarUrl('linhtran'),
      roles: ['moderator', 'community-manager'],
    },
    {
      key: 'u03',
      email: 'huy.le@mimkat.dev',
      username: 'huyle',
      fullName: 'Lê Quang Huy',
      phoneNumber: '+84912000103',
      avatar: avatarUrl('huyle'),
      roles: ['operations-lead', 'notification-broadcaster'],
    },
    {
      key: 'u04',
      email: 'anh.pham@mimkat.dev',
      username: 'anhpham',
      fullName: 'Phạm Phương Anh',
      phoneNumber: '+84912000104',
      avatar: avatarUrl('anhpham'),
      roles: ['support-agent', 'user'],
    },
    {
      key: 'u05',
      email: 'tuan.hoang@mimkat.dev',
      username: 'tuanhoang',
      fullName: 'Hoàng Anh Tuấn',
      phoneNumber: '+84912000105',
      avatar: avatarUrl('tuanhoang'),
      roles: ['qa-tester', 'group-host'],
    },
    {
      key: 'u06',
      email: 'thao.vu@mimkat.dev',
      username: 'thaovu',
      fullName: 'Vũ Thu Thảo',
      phoneNumber: '+84912000106',
      avatar: avatarUrl('thaovu'),
      roles: ['content-editor', 'notification-broadcaster'],
    },
    {
      key: 'u07',
      email: 'nam.dang@mimkat.dev',
      username: 'namdang',
      fullName: 'Đặng Hải Nam',
      phoneNumber: '+84912000107',
      avatar: avatarUrl('namdang'),
      roles: ['auditor', 'billing-viewer'],
    },
    {
      key: 'u08',
      email: 'vy.bui@mimkat.dev',
      username: 'vybui',
      fullName: 'Bùi Thảo Vy',
      phoneNumber: '+84912000108',
      avatar: avatarUrl('vybui'),
      roles: ['group-host', 'user'],
    },

    // --- Standard Active Verified Users ---
    {
      key: 'u09',
      email: 'duy.do@mimkat.dev',
      username: 'duydo',
      fullName: 'Đỗ Bảo Duy',
      phoneNumber: '+84912000109',
      avatar: avatarUrl('duydo'),
      roles: ['user'],
    },
    {
      key: 'u10',
      email: 'ngoc.ho@mimkat.dev',
      username: 'ngocho',
      fullName: 'Hồ Minh Ngọc',
      phoneNumber: '+84912000110',
      avatar: avatarUrl('ngocho'),
      roles: ['user'],
    },
    {
      key: 'u11',
      email: 'khoa.ngo@mimkat.dev',
      username: 'khoango',
      fullName: 'Ngô Đăng Khoa',
      phoneNumber: '+84912000111',
      avatar: avatarUrl('khoango'),
      roles: ['user'],
    },
    {
      key: 'u12',
      email: 'mai.duong@mimkat.dev',
      username: 'maiduong',
      fullName: 'Dương Thanh Mai',
      phoneNumber: '+84912000112',
      avatar: avatarUrl('maiduong'),
      roles: ['user'],
    },
    {
      key: 'u13',
      email: 'phuc.ly@mimkat.dev',
      username: 'phucly',
      fullName: 'Lý Gia Phúc',
      phoneNumber: '+84912000113',
      avatar: avatarUrl('phucly'),
      roles: ['user'],
    },
    {
      key: 'u14',
      email: 'trang.vo@mimkat.dev',
      username: 'trangvo',
      fullName: 'Võ Huyền Trang',
      phoneNumber: '+84912000114',
      avatar: avatarUrl('trangvo'),
      roles: ['user'],
    },
    {
      key: 'u15',
      email: 'son.truong@mimkat.dev',
      username: 'sontruong',
      fullName: 'Trương Thái Sơn',
      phoneNumber: '+84912000115',
      avatar: avatarUrl('sontruong'),
      roles: ['user'],
    },
    {
      key: 'u16',
      email: 'nhi.dinh@mimkat.dev',
      username: 'nhidinh',
      fullName: 'Đinh Yến Nhi',
      phoneNumber: '+84912000116',
      avatar: avatarUrl('nhidinh'),
      roles: ['user'],
    },
    {
      key: 'u17',
      email: 'kien.trinh@mimkat.dev',
      username: 'kientrinh',
      fullName: 'Trịnh Trung Kiên',
      phoneNumber: '+84912000117',
      avatar: null,
      roles: ['user'],
    },
    {
      key: 'u18',
      email: 'ha.chu@mimkat.dev',
      username: 'hachu',
      fullName: 'Chu Thu Hà',
      phoneNumber: null,
      avatar: avatarUrl('hachu'),
      roles: ['user'],
    },
    {
      key: 'u19',
      email: 'long.phan@mimkat.dev',
      username: 'longphan',
      fullName: 'Phan Thành Long',
      phoneNumber: '+84912000119',
      avatar: avatarUrl('longphan'),
      roles: ['user'],
    },
    {
      key: 'u20',
      email: 'chi.luong@mimkat.dev',
      username: 'chiluong',
      fullName: 'Lương Kim Chi',
      phoneNumber: '+84912000120',
      avatar: avatarUrl('chiluong'),
      roles: ['user'],
    },
    {
      key: 'u21',
      email: 'alex.chen@mimkat.dev',
      username: 'alexchen',
      fullName: 'Alex Chen',
      phoneNumber: '+14155550121',
      avatar: avatarUrl('alexchen'),
      roles: ['user'],
    },
    {
      key: 'u22',
      email: 'sarah.kim@mimkat.dev',
      username: 'sarahkim',
      fullName: 'Sarah Kim',
      phoneNumber: '+82105550122',
      avatar: avatarUrl('sarahkim'),
      roles: ['user'],
    },
    {
      key: 'u23',
      email: 'kenji.sato@mimkat.dev',
      username: 'kenjisato',
      fullName: 'Kenji Sato',
      phoneNumber: '+81905550123',
      avatar: avatarUrl('kenjisato'),
      roles: ['user'],
    },
    {
      key: 'u24',
      email: 'elena.rossi@mimkat.dev',
      username: 'elenarossi',
      fullName: 'Elena Rossi',
      phoneNumber: '+393405550124',
      avatar: avatarUrl('elenarossi'),
      roles: ['user'],
    },

    // --- Google OAuth-only Users (password: null) ---
    {
      key: 'u25',
      email: 'google.only1@mimkat.dev',
      username: 'googleonly1',
      fullName: 'Lê Nhật Minh (Google)',
      phoneNumber: null,
      avatar: avatarUrl('googleonly1'),
      hasPassword: false,
      googleId: '100000000000000000101',
      roles: ['user'],
    },
    {
      key: 'u26',
      email: 'google.only2@mimkat.dev',
      username: 'googleonly2',
      fullName: 'Nguyễn Bảo Trâm (Google)',
      phoneNumber: null,
      avatar: avatarUrl('googleonly2'),
      hasPassword: false,
      googleId: '100000000000000000102',
      roles: ['user'],
    },
    {
      key: 'u27',
      email: 'google.only3@mimkat.dev',
      username: null,
      fullName: 'Marcus Wright (Google)',
      phoneNumber: null,
      avatar: avatarUrl('marcuswright'),
      hasPassword: false,
      googleId: '100000000000000000103',
      roles: ['user'],
    },
    {
      key: 'u28',
      email: 'google.only4@mimkat.dev',
      username: 'priyapatel',
      fullName: 'Priya Patel (Google)',
      phoneNumber: '+6591234567',
      avatar: avatarUrl('priyapatel'),
      hasPassword: false,
      googleId: '100000000000000000104',
      roles: ['support-agent'],
    },

    // --- Hybrid Password + Google Users ---
    {
      key: 'u29',
      email: 'hybrid.user1@mimkat.dev',
      username: 'hybriduser1',
      fullName: 'Phạm Hoàng Quân',
      phoneNumber: '+84912000129',
      avatar: avatarUrl('hybriduser1'),
      hasPassword: true,
      googleId: '100000000000000000201',
      roles: ['user', 'group-host'],
    },
    {
      key: 'u30',
      email: 'hybrid.user2@mimkat.dev',
      username: 'hybriduser2',
      fullName: 'Vũ Ngọc Hân',
      phoneNumber: '+84912000130',
      avatar: avatarUrl('hybriduser2'),
      hasPassword: true,
      googleId: '100000000000000000202',
      roles: ['moderator'],
    },

    // --- Chat Observer (read-only chat, no send/call) ---
    {
      key: 'u31',
      email: 'observer1@mimkat.dev',
      username: 'chatobserver1',
      fullName: 'Trần Văn Giám Sát',
      phoneNumber: null,
      avatar: avatarUrl('chatobserver1'),
      roles: ['chat-observer'],
    },
    {
      key: 'u32',
      email: 'observer2@mimkat.dev',
      username: 'chatobserver2',
      fullName: 'Lê Thị Quan Sát',
      phoneNumber: null,
      avatar: avatarUrl('chatobserver2'),
      roles: ['chat-observer'],
    },

    // --- Unverified Users (recent, valid verification token) ---
    {
      key: 'u33',
      email: 'unverified.new1@mimkat.dev',
      username: 'unverified1',
      fullName: 'Nguyễn Chưa Xác Thực 1',
      phoneNumber: null,
      avatar: null,
      isEmailVerified: false,
      verificationToken: { token: 'seed-verify-token-valid-1', expiresAt: hoursFromNow(24) },
      createdAt: daysAgo(1),
      roles: ['user'],
    },
    {
      key: 'u34',
      email: 'unverified.new2@mimkat.dev',
      username: 'unverified2',
      fullName: 'Trần Chưa Xác Thực 2',
      phoneNumber: null,
      avatar: null,
      isEmailVerified: false,
      verificationToken: { token: 'seed-verify-token-valid-2', expiresAt: hoursFromNow(12) },
      createdAt: daysAgo(2),
      roles: ['user'],
    },

    // --- Unverified Stale Users (>14 days old, expired token -> CleanupService test) ---
    {
      key: 'u35',
      email: 'unverified.stale1@mimkat.dev',
      username: 'unverifiedstale1',
      fullName: 'Tài Khoản Quá Hạn 1',
      phoneNumber: null,
      avatar: null,
      isEmailVerified: false,
      verificationToken: { token: 'seed-verify-token-expired-1', expiresAt: daysAgo(18) },
      createdAt: daysAgo(20),
      roles: ['user'],
    },
    {
      key: 'u36',
      email: 'unverified.stale2@mimkat.dev',
      username: 'unverifiedstale2',
      fullName: 'Tài Khoản Quá Hạn 2',
      phoneNumber: null,
      avatar: null,
      isEmailVerified: false,
      verificationToken: { token: 'seed-verify-token-expired-2', expiresAt: daysAgo(25) },
      createdAt: daysAgo(27),
      roles: ['user'],
    },

    // --- Users with Active & Expired Password Reset Tokens ---
    {
      key: 'u37',
      email: 'reset.active@mimkat.dev',
      username: 'resetactive',
      fullName: 'Phạm Quên Mật Khẩu',
      phoneNumber: '+84912000137',
      avatar: avatarUrl('resetactive'),
      passwordResetToken: { token: 'seed-reset-token-valid-1', expiresAt: hoursFromNow(2) },
      roles: ['user'],
    },
    {
      key: 'u38',
      email: 'reset.expired@mimkat.dev',
      username: 'resetexpired',
      fullName: 'Đỗ Token Hết Hạn',
      phoneNumber: '+84912000138',
      avatar: avatarUrl('resetexpired'),
      passwordResetToken: { token: 'seed-reset-token-expired-1', expiresAt: daysAgo(1) },
      roles: ['user'],
    },

    // --- Inactive / Suspended Users (isActive: false) ---
    {
      key: 'u39',
      email: 'inactive.user1@mimkat.dev',
      username: 'inactive1',
      fullName: 'Tài Khoản Bị Khóa 1',
      phoneNumber: null,
      avatar: null,
      isActive: false,
      roles: ['user'],
    },
    {
      key: 'u40',
      email: 'inactive.user2@mimkat.dev',
      username: 'inactive2',
      fullName: 'Tài Khoản Bị Khóa 2',
      phoneNumber: null,
      avatar: null,
      isActive: false,
      roles: ['moderator'],
    },

    // --- Active Verified Users with NO Roles / Guest Role (RBAC denial test) ---
    {
      key: 'u41',
      email: 'norole.user@mimkat.dev',
      username: 'noroleuser',
      fullName: 'Người Dùng Chưa Phân Quyền',
      phoneNumber: null,
      avatar: avatarUrl('noroleuser'),
      roles: [],
    },
    {
      key: 'u42',
      email: 'guest.user@mimkat.dev',
      username: 'guestuser',
      fullName: 'Khách Trải Nghiệm',
      phoneNumber: null,
      avatar: avatarUrl('guestuser'),
      roles: ['guest'],
    },
  ];
}

// ============================================================
// DEVICE / LOCATION PRESETS FOR SESSIONS & FCM
// ============================================================

const DEVICE_PRESETS = [
  {
    deviceName: 'MacBook Pro (Chrome)',
    deviceType: 'web',
    platform: PushPlatform.WEB,
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    location: 'Thành phố Hà Nội, Việt Nam',
    ipAddress: '14.232.164.21',
    latitude: 21.028511,
    longitude: 105.804817,
  },
  {
    deviceName: 'Windows 11 (Edge)',
    deviceType: 'web',
    platform: PushPlatform.WEB,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    location: 'Thành phố Hồ Chí Minh, Việt Nam',
    ipAddress: '113.161.72.88',
    latitude: 10.823099,
    longitude: 106.629664,
  },
  {
    deviceName: 'iPhone 16 Pro',
    deviceType: 'mobile',
    platform: PushPlatform.IOS,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    location: 'Thành phố Đà Nẵng, Việt Nam',
    ipAddress: '117.5.142.33',
    latitude: 16.054407,
    longitude: 108.202167,
  },
  {
    deviceName: 'Samsung Galaxy S25 Ultra',
    deviceType: 'mobile',
    platform: PushPlatform.ANDROID,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    location: 'Thành phố Hải Phòng, Việt Nam',
    ipAddress: '171.244.19.104',
    latitude: 20.844912,
    longitude: 106.688084,
  },
  {
    deviceName: 'iPad Pro M4',
    deviceType: 'tablet',
    platform: PushPlatform.IOS,
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    location: 'Singapore, Singapore',
    ipAddress: '103.28.248.15',
    latitude: 1.352083,
    longitude: 103.819836,
  },
  {
    deviceName: 'Ubuntu Linux (Firefox)',
    deviceType: 'desktop',
    platform: PushPlatform.WEB,
    userAgent: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0',
    location: 'Tokyo, Japan',
    ipAddress: '133.242.18.92',
    latitude: 35.676192,
    longitude: 139.650311,
  },
  {
    deviceName: 'Pixel 9 Pro',
    deviceType: 'mobile',
    platform: PushPlatform.ANDROID,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    location: 'San Francisco, United States',
    ipAddress: '34.82.114.66',
    latitude: 37.774929,
    longitude: -122.419416,
  },
];

// ============================================================
// SAMPLE CHAT MESSAGES (VIETNAMESE + ENGLISH + LONG + EMOJI)
// ============================================================

const SAMPLE_CHAT_MESSAGES = [
  'Chào mọi người, hôm nay tiến độ sprint thế nào rồi?',
  'Mình vừa push xong PR cho phần realtime chat và push notification, mọi người review giúp nhé!',
  'Đã test thử trên Chrome và Safari, WebRTC video call kết nối khá mượt 🎉',
  'OK để mình check lại phần phân trang tin nhắn khi cuộn ngược lên trên.',
  'Có ai bị lỗi token hết hạn khi mở nhiều tab cùng lúc không?',
  'Không nhé, refresh token rotation chạy ổn rồi, session list cập nhật realtime luôn.',
  'Trưa nay team mình đi ăn bún chả hay phở cuốn đây mọi người? 😋',
  'Mình vote bún chả Hàng Quạt, 12h xuất phát nhé!',
  'Nhớ kiểm tra lại quyền chat/manage_groups cho role moderator trước khi release nha.',
  'Đã xác nhận: user thường không tạo được group nhưng vẫn chat 1-1 và gọi video bình thường.',
  'Mình vừa gửi thông báo bảo trì hệ thống đến toàn bộ người dùng, mọi người kiểm tra thử xem có nhận được push không.',
  'Nhận được rồi nha, bấm vào notification nó điều hướng thẳng sang trang chi tiết luôn 👍',
  'Quick update from QA: pagination on /rbac/roles and /rbac/permissions looks solid across all pages.',
  'Thanks! Let us also double check the unread badge counter when marking a conversation as read.',
  'Đây là một tin nhắn khá dài để kiểm thử tính năng cắt ngắn preview trong danh sách cuộc hội thoại và nội dung push notification (vượt quá 200 ký tự). Khi người dùng offline, hệ thống sẽ tự động cắt bớt phần nội dung thừa và thêm dấu ba chấm ở cuối để đảm bảo thông báo hiển thị gọn gàng trên cả Web, iOS và Android.',
  'Mọi người nhớ backup database trước khi chạy migration mới trên môi trường staging nhé!',
  'Chốt lịch họp review cuối tuần vào 15:00 thứ Sáu tại phòng họp tầng 5.',
  'Mình hơi bận chút, 10 phút nữa gọi lại video call bàn tiếp nhé 📞',
  'Sounds good, ping me whenever you are ready!',
  'Tuyệt vời, cảm ơn cả nhà rất nhiều 🚀',
];

const NOTIFICATION_TEMPLATES = [
  {
    type: 'announcement',
    title: 'Cập nhật phiên bản Mimkat 2.4',
    body: 'Phiên bản mới bổ sung gọi video trực tiếp, quản lý nhiều phiên đăng nhập và cải thiện tốc độ tải tin nhắn.',
    url: '/notifications',
    metadata: { version: '2.4.0', category: 'release' },
  },
  {
    type: 'system.maintenance',
    title: 'Lịch bảo trì hệ thống định kỳ',
    body: 'Hệ thống sẽ bảo trì từ 02:00 đến 02:30 sáng Chủ Nhật để nâng cấp cơ sở dữ liệu PostgreSQL.',
    url: '/notifications',
    metadata: { windowMinutes: 30, severity: 'info' },
  },
  {
    type: 'security.new_login',
    title: 'Phát hiện đăng nhập từ thiết bị mới',
    body: 'Tài khoản của bạn vừa đăng nhập trên MacBook Pro (Chrome) tại Thành phố Hà Nội, Việt Nam.',
    url: '/settings/sessions',
    metadata: { deviceType: 'web', city: 'Hanoi' },
  },
  {
    type: 'role.assigned',
    title: 'Cập nhật vai trò tài khoản',
    body: 'Quản trị viên đã cập nhật danh sách vai trò và quyền hạn truy cập cho tài khoản của bạn.',
    url: '/profile',
    metadata: { source: 'rbac' },
  },
  {
    type: 'chat.mention',
    title: 'Bạn được nhắc đến trong nhóm chat',
    body: 'Nguyễn Đức Minh đã nhắc đến bạn trong cuộc hội thoại "Mimkat Core Engineering".',
    url: '/messages',
    metadata: { mention: true },
  },
  {
    type: 'chat.group_invite',
    title: 'Lời mời tham gia nhóm mới',
    body: 'Bạn vừa được thêm vào nhóm "QA & Release Readiness".',
    url: '/messages',
    metadata: { action: 'group_invite' },
  },
  {
    type: 'chat.missed_call',
    title: 'Cuộc gọi video nhỡ',
    body: 'Bạn có một cuộc gọi video nhỡ từ Hey TaCuong.',
    url: '/messages',
    metadata: { callType: 'video', missed: true },
  },
  {
    type: 'account.welcome',
    title: 'Chào mừng bạn đến với Mimkat!',
    body: 'Hãy hoàn thiện hồ sơ cá nhân và bật thông báo đẩy để không bỏ lỡ tin nhắn quan trọng.',
    url: '/profile',
    metadata: { onboarding: true },
  },
  {
    type: 'release.update',
    title: 'Tính năng mới: Phân quyền RBAC linh hoạt',
    body: 'Giờ đây quản trị viên có thể tạo vai trò tùy chỉnh và gán chi tiết từng quyền cho từng nhóm người dùng.',
    url: '/admin/roles',
    metadata: { feature: 'rbac' },
  },
  {
    type: 'billing.reminder',
    title: 'Báo cáo hoạt động hàng tháng đã sẵn sàng',
    body: 'Xem tổng quan mức sử dụng hệ thống và thống kê tin nhắn trong tháng vừa qua.',
    url: null,
    metadata: null,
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
    console.warn('Starting Mimkat comprehensive Prisma seed...');

    // ----------------------------------------------------------
    // 1. ROLES & PERMISSIONS (RBAC)
    // ----------------------------------------------------------
    const roleIdByName = new Map<string, string>();
    const permissionIdByCode = new Map<string, string>();

    for (const role of SYSTEM_ROLES) {
      const record = await prisma.role.upsert({
        where: { name: role.name },
        update: { description: role.description, isSystem: true },
        create: {
          id: role.id,
          name: role.name,
          description: role.description,
          isSystem: true,
        },
      });
      roleIdByName.set(record.name, record.id);
    }

    for (const role of CUSTOM_ROLES) {
      const record = await prisma.role.upsert({
        where: { name: role.name },
        update: { description: role.description },
        create: {
          id: seedUuid('role', role.name),
          name: role.name,
          description: role.description,
          isSystem: false,
        },
      });
      roleIdByName.set(record.name, record.id);
    }

    for (const perm of SYSTEM_PERMISSIONS) {
      const record = await prisma.permission.upsert({
        where: { resource_action: { resource: perm.resource, action: perm.action } },
        update: { description: perm.description },
        create: {
          id: perm.id,
          resource: perm.resource,
          action: perm.action,
          description: perm.description,
        },
      });
      permissionIdByCode.set(`${record.resource}/${record.action}`, record.id);
    }

    for (const perm of CUSTOM_PERMISSIONS) {
      const record = await prisma.permission.upsert({
        where: { resource_action: { resource: perm.resource, action: perm.action } },
        update: { description: perm.description },
        create: {
          id: seedUuid('permission', `${perm.resource}/${perm.action}`),
          resource: perm.resource,
          action: perm.action,
          description: perm.description,
        },
      });
      permissionIdByCode.set(`${record.resource}/${record.action}`, record.id);
    }

    const rolePermissionPairs: { roleId: string; permissionId: string }[] = [];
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
      data: rolePermissionPairs,
      skipDuplicates: true,
    });

    // ----------------------------------------------------------
    // 2. USERS & USER ROLES
    // ----------------------------------------------------------
    const defaultPasswordHash = await bcrypt.hash(DEFAULT_SEED_PASSWORD, 12);
    const userIdByEmail = new Map<string, string>();
    const activeVerifiedUserIds: string[] = [];

    // 2a. Preserve / upsert the 3 existing primary accounts
    for (const primary of EXISTING_PRIMARY_USERS) {
      const user = await prisma.user.upsert({
        where: { email: primary.email },
        update: {}, // Never overwrite live user profile/password/googleId
        create: {
          id: primary.id,
          email: primary.email,
          password: primary.password,
          googleId: primary.googleId,
          username: primary.username,
          fullName: primary.fullName,
          avatar: primary.avatar,
          phoneNumber: primary.phoneNumber,
          isActive: true,
          isEmailVerified: true,
        },
      });
      userIdByEmail.set(user.email, user.id);
      activeVerifiedUserIds.push(user.id);
    }

    const kevinId = userIdByEmail.get('kevinvuong.work@gmail.com')!;
    const heyId = userIdByEmail.get('hey.tacuong@gmail.com')!;
    const taCuongId = userIdByEmail.get('tacuong.vuong@gmail.com')!;

    // Ensure primary users have their roles
    const userRoleRows: Prisma.UserRoleCreateManyInput[] = [
      {
        userId: kevinId,
        roleId: roleIdByName.get('system-admin')!,
        assignedBy: kevinId,
      },
      {
        userId: heyId,
        roleId: roleIdByName.get('admin')!,
        assignedBy: kevinId,
      },
      {
        userId: taCuongId,
        roleId: roleIdByName.get('user')!,
        assignedBy: null,
      },
    ];

    // 2b. Upsert 42 rich seeded test users
    const seedSpecs = buildSeedUserSpecs();
    for (let i = 0; i < seedSpecs.length; i++) {
      const spec = seedSpecs[i];
      const isActive = spec.isActive ?? true;
      const isEmailVerified = spec.isEmailVerified ?? true;
      const hasPassword = spec.hasPassword ?? true;

      const user = await prisma.user.upsert({
        where: { email: spec.email },
        update: {
          fullName: spec.fullName,
          phoneNumber: spec.phoneNumber,
          avatar: spec.avatar,
          isActive,
          isEmailVerified,
        },
        create: {
          id: seedUuid('user', spec.key),
          email: spec.email,
          password: hasPassword ? defaultPasswordHash : null,
          googleId: spec.googleId ?? null,
          username: spec.username,
          fullName: spec.fullName,
          phoneNumber: spec.phoneNumber,
          avatar: spec.avatar,
          isActive,
          isEmailVerified,
          verificationTokenDigest: spec.verificationToken
            ? sha256Hex(spec.verificationToken.token)
            : null,
          verificationTokenExpiry: spec.verificationToken?.expiresAt ?? null,
          passwordResetTokenDigest: spec.passwordResetToken
            ? sha256Hex(spec.passwordResetToken.token)
            : null,
          passwordResetTokenExpiry: spec.passwordResetToken?.expiresAt ?? null,
          createdAt: spec.createdAt ?? daysAgo(35 - (i % 30)),
        },
      });

      userIdByEmail.set(user.email, user.id);
      if (isActive && isEmailVerified && spec.roles.length > 0 && !spec.roles.includes('guest')) {
        activeVerifiedUserIds.push(user.id);
      }

      for (const roleName of spec.roles) {
        const roleId = roleIdByName.get(roleName);
        if (!roleId) continue;
        userRoleRows.push({
          userId: user.id,
          roleId,
          assignedBy: roleName === 'user' ? null : i % 2 === 0 ? kevinId : heyId,
          assignedAt: daysAgo(25 - (i % 20)),
        });
      }
    }

    await prisma.userRole.createMany({
      data: userRoleRows,
      skipDuplicates: true,
    });

    const minhId = userIdByEmail.get('minh.nguyen@mimkat.dev')!;
    const linhId = userIdByEmail.get('linh.tran@mimkat.dev')!;
    const huyId = userIdByEmail.get('huy.le@mimkat.dev')!;
    const anhId = userIdByEmail.get('anh.pham@mimkat.dev')!;
    const tuanId = userIdByEmail.get('tuan.hoang@mimkat.dev')!;
    const thaoId = userIdByEmail.get('thao.vu@mimkat.dev')!;
    const namId = userIdByEmail.get('nam.dang@mimkat.dev')!;
    const vyId = userIdByEmail.get('vy.bui@mimkat.dev')!;

    // ----------------------------------------------------------
    // 3. SESSIONS (ACTIVE, MULTI-DEVICE, NEAR-LIMIT, EXPIRED)
    // ----------------------------------------------------------
    interface SeedSessionPlan {
      id: string;
      userId: string;
      presetIndex: number;
      expired: boolean;
      absoluteExpired?: boolean;
      createdDaysAgo: number;
      lastUsedMinutesAgo: number;
      createFcm?: boolean;
      fcmRevoked?: boolean;
      fcmNeverSucceeded?: boolean;
    }

    const sessionPlans: SeedSessionPlan[] = [];

    // Primary 3 accounts: 5 active sessions + 1 expired session each
    for (const [uIdx, uid] of [kevinId, heyId, taCuongId].entries()) {
      for (let s = 0; s < 5; s++) {
        sessionPlans.push({
          id: seedUuid('session', `primary-${uIdx}-active-${s}`),
          userId: uid,
          presetIndex: (uIdx + s) % DEVICE_PRESETS.length,
          expired: false,
          createdDaysAgo: s * 3 + 1,
          lastUsedMinutesAgo: s * 45 + 5,
          createFcm: s < 4,
          fcmRevoked: s === 3,
          fcmNeverSucceeded: s === 2,
        });
      }
      sessionPlans.push({
        id: seedUuid('session', `primary-${uIdx}-expired`),
        userId: uid,
        presetIndex: (uIdx + 5) % DEVICE_PRESETS.length,
        expired: true,
        absoluteExpired: uIdx === 0,
        createdDaysAgo: 35,
        lastUsedMinutesAgo: 15 * 24 * 60,
        createFcm: true, // Token tied to expired session -> tests buildActiveFcmTokenWhere
      });
    }

    // Power user (minh.nguyen): 11 active sessions (near MAX_CONCURRENT_SESSIONS = 12)
    for (let s = 0; s < 11; s++) {
      sessionPlans.push({
        id: seedUuid('session', `minh-concurrent-${s}`),
        userId: minhId,
        presetIndex: s % DEVICE_PRESETS.length,
        expired: false,
        createdDaysAgo: s + 1,
        lastUsedMinutesAgo: s * 30 + 10,
        createFcm: s < 3,
        fcmRevoked: s === 2,
      });
    }

    // Other active users: 1-2 active sessions + some expired sessions
    const otherUsers = activeVerifiedUserIds.filter(
      (id) => id !== kevinId && id !== heyId && id !== taCuongId && id !== minhId,
    );
    otherUsers.forEach((uid, idx) => {
      sessionPlans.push({
        id: seedUuid('session', `other-${idx}-a`),
        userId: uid,
        presetIndex: idx % DEVICE_PRESETS.length,
        expired: false,
        createdDaysAgo: (idx % 12) + 1,
        lastUsedMinutesAgo: (idx % 24) * 20 + 5,
        createFcm: idx < 22,
        fcmRevoked: idx % 7 === 0,
        fcmNeverSucceeded: idx % 5 === 0,
      });

      if (idx % 2 === 0) {
        sessionPlans.push({
          id: seedUuid('session', `other-${idx}-b`),
          userId: uid,
          presetIndex: (idx + 2) % DEVICE_PRESETS.length,
          expired: false,
          createdDaysAgo: (idx % 8) + 2,
          lastUsedMinutesAgo: (idx % 15) * 35 + 15,
          createFcm: idx < 12,
        });
      }

      if (idx % 4 === 0) {
        sessionPlans.push({
          id: seedUuid('session', `other-${idx}-expired`),
          userId: uid,
          presetIndex: (idx + 3) % DEVICE_PRESETS.length,
          expired: true,
          absoluteExpired: idx % 8 === 0,
          createdDaysAgo: 32,
          lastUsedMinutesAgo: 12 * 24 * 60,
          createFcm: idx < 8,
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
          id: plan.id,
          userId: plan.userId,
          deviceName: preset.deviceName,
          deviceType: preset.deviceType,
          userAgent: preset.userAgent,
          ipAddress: preset.ipAddress,
          location: preset.location,
          latitude: preset.latitude,
          longitude: preset.longitude,
          createdAt,
          lastUsedAt,
          expiresAt,
          absoluteExpiresAt,
          refreshTokenHash: hashes[j],
        });
      });
    }

    await prisma.session.createMany({
      data: sessionRows,
      skipDuplicates: true,
    });

    // ----------------------------------------------------------
    // 4. FCM TOKENS (WEB, IOS, ANDROID - ACTIVE & REVOKED)
    // ----------------------------------------------------------
    const fcmRows: Prisma.FcmTokenCreateManyInput[] = [];
    const fcmTokensByUser = new Map<string, { id: string; revoked: boolean; expired: boolean }[]>();

    for (const plan of sessionPlans) {
      if (!plan.createFcm) continue;
      const preset = DEVICE_PRESETS[plan.presetIndex];
      const fcmId = seedUuid('fcm', plan.id);
      const tokenString = `seed_fcm_${preset.platform.toLowerCase()}_${sha256Hex(plan.id).slice(0, 48)}`;
      const createdAt = daysAgo(plan.createdDaysAgo);
      const lastUsedAt = minutesAgo(plan.lastUsedMinutesAgo);

      fcmRows.push({
        id: fcmId,
        userId: plan.userId,
        sessionId: plan.id,
        token: tokenString,
        platform: preset.platform,
        deviceName: preset.deviceName,
        deviceType: preset.deviceType,
        userAgent: preset.userAgent,
        lastUsedAt,
        lastSuccessAt:
          plan.fcmNeverSucceeded || plan.fcmRevoked
            ? null
            : minutesAgo(plan.lastUsedMinutesAgo + 10),
        revokedAt: plan.fcmRevoked ? daysAgo(1) : null,
        createdAt,
      });

      const list = fcmTokensByUser.get(plan.userId) ?? [];
      list.push({ id: fcmId, revoked: Boolean(plan.fcmRevoked), expired: plan.expired });
      fcmTokensByUser.set(plan.userId, list);
    }

    await prisma.fcmToken.createMany({
      data: fcmRows,
      skipDuplicates: true,
    });

    // ----------------------------------------------------------
    // 5. REALTIME CHAT (CONVERSATIONS, MEMBERS, MESSAGES)
    // ----------------------------------------------------------
    const allChatUsers = activeVerifiedUserIds;
    const messageRows: Prisma.ChatMessageCreateManyInput[] = [];
    const memberRows: Prisma.ConversationMemberCreateManyInput[] = [];
    const conversationLastActivity = new Map<string, Date>();

    // Helper to populate messages & members for a conversation
    function scheduleMessagesForConversation(params: {
      conversationId: string;
      seedKey: string;
      memberIds: string[];
      messageCount: number;
      startDaysAgo: number;
      endMinutesAgo: number;
      unreadForUser?: Map<string, number>;
    }) {
      const {
        conversationId,
        seedKey,
        memberIds,
        messageCount,
        startDaysAgo,
        endMinutesAgo,
        unreadForUser,
      } = params;

      const joinedAt = daysAgo(startDaysAgo + 1);
      const startMs = daysAgo(startDaysAgo).getTime();
      const endMs = minutesAgo(endMinutesAgo).getTime();
      const spanMs = Math.max(1000, endMs - startMs);

      let lastSenderId: string | null = null;
      let latestCreatedAt = joinedAt;

      for (let m = 0; m < messageCount; m++) {
        const senderId = memberIds[(m + seedKey.length) % memberIds.length];
        const ratio = messageCount === 1 ? 1 : m / (messageCount - 1);
        const createdAt = new Date(Math.round(startMs + spanMs * ratio));
        const baseText =
          SAMPLE_CHAT_MESSAGES[(m * 3 + seedKey.length) % SAMPLE_CHAT_MESSAGES.length];
        const content = messageCount >= 40 && m % 12 === 0 ? `[#${m + 1}] ${baseText}` : baseText;

        messageRows.push({
          id: seedUuid('chat-msg', `${seedKey}-${m}`),
          conversationId,
          senderId,
          content,
          createdAt,
        });

        lastSenderId = senderId;
        latestCreatedAt = createdAt;
      }

      conversationLastActivity.set(conversationId, latestCreatedAt);

      for (const uid of memberIds) {
        const defaultUnread =
          messageCount === 0
            ? 0
            : uid === lastSenderId
              ? 0
              : Math.min(messageCount, ((uid.charCodeAt(0) + messageCount) % 7) + 1);
        memberRows.push({
          conversationId,
          userId: uid,
          joinedAt,
          unreadCount: unreadForUser?.get(uid) ?? defaultUnread,
        });
      }
    }

    // 5a. 20 DIRECT Conversations (preserving existing Kevin <-> Hey TaCuong)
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
        key: 'dm-kevin-hey',
        userA: kevinId,
        userB: heyId,
        messageCount: 65,
        startDaysAgo: 28,
        endMinutesAgo: 3,
      },
      {
        key: 'dm-kevin-tacuong',
        userA: kevinId,
        userB: taCuongId,
        messageCount: 32,
        startDaysAgo: 22,
        endMinutesAgo: 12,
      },
      {
        key: 'dm-kevin-minh',
        userA: kevinId,
        userB: minhId,
        messageCount: 24,
        startDaysAgo: 20,
        endMinutesAgo: 25,
      },
      {
        key: 'dm-kevin-linh',
        userA: kevinId,
        userB: linhId,
        messageCount: 18,
        startDaysAgo: 18,
        endMinutesAgo: 40,
      },
      {
        key: 'dm-kevin-huy',
        userA: kevinId,
        userB: huyId,
        messageCount: 15,
        startDaysAgo: 16,
        endMinutesAgo: 75,
      },
      {
        key: 'dm-kevin-anh',
        userA: kevinId,
        userB: anhId,
        messageCount: 12,
        startDaysAgo: 14,
        endMinutesAgo: 120,
      },
      {
        key: 'dm-kevin-tuan',
        userA: kevinId,
        userB: tuanId,
        messageCount: 10,
        startDaysAgo: 12,
        endMinutesAgo: 200,
      },
      {
        key: 'dm-kevin-thao',
        userA: kevinId,
        userB: thaoId,
        messageCount: 9,
        startDaysAgo: 11,
        endMinutesAgo: 310,
      },
      {
        key: 'dm-kevin-nam',
        userA: kevinId,
        userB: namId,
        messageCount: 8,
        startDaysAgo: 10,
        endMinutesAgo: 420,
      },
      {
        key: 'dm-kevin-vy',
        userA: kevinId,
        userB: vyId,
        messageCount: 7,
        startDaysAgo: 9,
        endMinutesAgo: 560,
      },
      {
        key: 'dm-kevin-u09',
        userA: kevinId,
        userB: allChatUsers[11],
        messageCount: 6,
        startDaysAgo: 8,
        endMinutesAgo: 700,
      },
      {
        key: 'dm-kevin-u10',
        userA: kevinId,
        userB: allChatUsers[12],
        messageCount: 5,
        startDaysAgo: 7,
        endMinutesAgo: 900,
      },
      {
        key: 'dm-kevin-u11',
        userA: kevinId,
        userB: allChatUsers[13],
        messageCount: 4,
        startDaysAgo: 6,
        endMinutesAgo: 1100,
      },
      // Empty direct conversation (0 messages edge case)
      {
        key: 'dm-kevin-empty',
        userA: kevinId,
        userB: allChatUsers[14],
        messageCount: 0,
        startDaysAgo: 2,
        endMinutesAgo: 1440,
      },
      // Direct chats for Hey TaCuong & Ta Cuong & other users
      {
        key: 'dm-hey-tacuong',
        userA: heyId,
        userB: taCuongId,
        messageCount: 22,
        startDaysAgo: 19,
        endMinutesAgo: 18,
      },
      {
        key: 'dm-hey-minh',
        userA: heyId,
        userB: minhId,
        messageCount: 14,
        startDaysAgo: 15,
        endMinutesAgo: 95,
      },
      {
        key: 'dm-hey-linh',
        userA: heyId,
        userB: linhId,
        messageCount: 11,
        startDaysAgo: 13,
        endMinutesAgo: 180,
      },
      {
        key: 'dm-tacuong-anh',
        userA: taCuongId,
        userB: anhId,
        messageCount: 10,
        startDaysAgo: 11,
        endMinutesAgo: 240,
      },
      {
        key: 'dm-minh-tuan',
        userA: minhId,
        userB: tuanId,
        messageCount: 12,
        startDaysAgo: 10,
        endMinutesAgo: 300,
      },
      {
        key: 'dm-linh-vy',
        userA: linhId,
        userB: vyId,
        messageCount: 9,
        startDaysAgo: 8,
        endMinutesAgo: 450,
      },
    ];

    const dmConversationIds: string[] = [];
    for (const pair of directPairs) {
      const privateKey = makeDirectPrivateKey(pair.userA, pair.userB);
      const conv = await prisma.conversation.upsert({
        where: { privateKey },
        update: {},
        create: {
          id: seedUuid('conversation', pair.key),
          type: ConversationType.DIRECT,
          title: null,
          privateKey,
          createdById: pair.userA,
          createdAt: daysAgo(pair.startDaysAgo + 1),
        },
      });
      dmConversationIds.push(conv.id);

      scheduleMessagesForConversation({
        conversationId: conv.id,
        seedKey: pair.key,
        memberIds: [pair.userA, pair.userB],
        messageCount: pair.messageCount,
        startDaysAgo: pair.startDaysAgo,
        endMinutesAgo: pair.endMinutesAgo,
      });
    }

    // 5b. 10 GROUP Conversations (preserving existing "Dogs" group)
    const groupSpecs = [
      {
        id: 'd16968ce-c248-436d-8b3f-058478429c7a', // Existing group in DB
        key: 'grp-dogs',
        title: 'Dogs',
        createdById: kevinId,
        memberIds: [kevinId, heyId, taCuongId, minhId, linhId],
        messageCount: 25,
        startDaysAgo: 15,
        endMinutesAgo: 8,
      },
      {
        id: seedUuid('conversation', 'grp-core-eng'),
        key: 'grp-core-eng',
        title: 'Mimkat Core Engineering',
        createdById: kevinId,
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
        messageCount: 68, // Deep message pagination test
        startDaysAgo: 29,
        endMinutesAgo: 2,
      },
      {
        id: seedUuid('conversation', 'grp-product-design'),
        key: 'grp-product-design',
        title: 'Product & Design Sync',
        createdById: heyId,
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
        messageCount: 36,
        startDaysAgo: 24,
        endMinutesAgo: 15,
      },
      {
        id: seedUuid('conversation', 'grp-qa-release'),
        key: 'grp-qa-release',
        title: 'QA & Release Readiness',
        createdById: tuanId,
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
        messageCount: 42,
        startDaysAgo: 21,
        endMinutesAgo: 32,
      },
      {
        id: seedUuid('conversation', 'grp-hanoi-lunch'),
        key: 'grp-hanoi-lunch',
        title: 'Hà Nội Coffee & Lunch',
        createdById: linhId,
        memberIds: allChatUsers.slice(0, 15),
        messageCount: 30,
        startDaysAgo: 18,
        endMinutesAgo: 55,
      },
      {
        id: seedUuid('conversation', 'grp-support'),
        key: 'grp-support',
        title: 'Customer Support Escalations',
        createdById: heyId,
        memberIds: [kevinId, heyId, anhId, huyId, allChatUsers[26], allChatUsers[27]],
        messageCount: 24,
        startDaysAgo: 16,
        endMinutesAgo: 110,
      },
      {
        id: seedUuid('conversation', 'grp-security'),
        key: 'grp-security',
        title: 'Security & Incident Response',
        createdById: kevinId,
        memberIds: [kevinId, heyId, minhId, huyId, namId],
        messageCount: 20,
        startDaysAgo: 14,
        endMinutesAgo: 190,
      },
      {
        id: seedUuid('conversation', 'grp-beta-testers'),
        key: 'grp-beta-testers',
        title: 'Mobile App Beta Testers',
        createdById: vyId,
        memberIds: allChatUsers.slice(0, 18),
        messageCount: 28,
        startDaysAgo: 12,
        endMinutesAgo: 260,
      },
      {
        id: seedUuid('conversation', 'grp-community-hall'),
        key: 'grp-community-hall',
        title: 'Mimkat Community Hall',
        createdById: kevinId,
        memberIds: allChatUsers.slice(0, 30), // Large 30-member group
        messageCount: 48,
        startDaysAgo: 27,
        endMinutesAgo: 6,
      },
      {
        id: seedUuid('conversation', 'grp-empty-planning'),
        key: 'grp-empty-planning',
        title: 'Empty Planning Room',
        createdById: heyId,
        memberIds: [kevinId, heyId, taCuongId, minhId],
        messageCount: 0, // Empty group edge case
        startDaysAgo: 3,
        endMinutesAgo: 400,
      },
    ];

    for (const grp of groupSpecs) {
      const uniqueMemberIds = [...new Set(grp.memberIds.filter(Boolean))];
      const conv = await prisma.conversation.upsert({
        where: { id: grp.id },
        update: {},
        create: {
          id: grp.id,
          type: ConversationType.GROUP,
          title: grp.title,
          privateKey: null,
          createdById: grp.createdById,
          createdAt: daysAgo(grp.startDaysAgo + 1),
        },
      });

      scheduleMessagesForConversation({
        conversationId: conv.id,
        seedKey: grp.key,
        memberIds: uniqueMemberIds,
        messageCount: grp.messageCount,
        startDaysAgo: grp.startDaysAgo,
        endMinutesAgo: grp.endMinutesAgo,
      });
    }

    await prisma.conversationMember.createMany({
      data: memberRows,
      skipDuplicates: true,
    });

    await prisma.chatMessage.createMany({
      data: messageRows,
      skipDuplicates: true,
    });

    // Sync conversation.updatedAt with latest message timestamp for realistic sorting
    for (const [conversationId, updatedAt] of conversationLastActivity.entries()) {
      await prisma.conversation.update({
        where: { id: conversationId },
        data: { updatedAt },
      });
    }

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
          id: notifId,
          userId,
          actorId: finalActorId,
          type: tpl.type,
          title: `${tpl.title}${n >= NOTIFICATION_TEMPLATES.length ? ` #${n + 1}` : ''}`,
          body: tpl.body,
          url,
          metadata: tpl.metadata ? { ...tpl.metadata, seedIndex: n } : undefined,
          readAt,
          dedupKey: n % 4 === 0 ? `seed-dedup:${tpl.type}:${n}` : null,
          createdAt,
        });

        // Create NotificationDelivery rows covering all 5 statuses
        if (userTokens.length > 0 && n < 22) {
          const tokenInfo = userTokens[n % userTokens.length];
          let status: NotificationDeliveryStatus;
          let attempts = 1;
          let nextAttemptAt: Date | null = null;
          let acceptedAt: Date | null = null;
          let failedAt: Date | null = null;
          let providerMessageId: string | null = null;
          let errorCode: string | null = null;
          let lastError: string | null = null;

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
            providerMessageId = `projects/mimkat/messages/${sha256Hex(`${notifId}:${tokenInfo.id}`).slice(0, 24)}`;
          }

          deliveryRows.push({
            id: seedUuid('delivery', `${notifId}-${tokenInfo.id}`),
            notificationId: notifId,
            fcmTokenId: tokenInfo.id,
            status,
            attempts,
            nextAttemptAt,
            acceptedAt,
            failedAt,
            providerMessageId,
            errorCode,
            lastError,
            createdAt,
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

    await prisma.notification.createMany({
      data: notificationRows,
      skipDuplicates: true,
    });

    await prisma.notificationDelivery.createMany({
      data: deliveryRows,
      skipDuplicates: true,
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
    ]);

    console.warn('Seed completed successfully!');
    console.warn(
      JSON.stringify(
        {
          roles: roleCount,
          permissions: permissionCount,
          rolePermissions: rolePermCount,
          users: userCount,
          userRoles: userRoleCount,
          sessions: sessionCount,
          fcmTokens: fcmCount,
          conversations: convCount,
          conversationMembers: memberCount,
          chatMessages: msgCount,
          notifications: notifCount,
          notificationDeliveries: deliveryCount,
          defaultSeedPassword: DEFAULT_SEED_PASSWORD,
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
