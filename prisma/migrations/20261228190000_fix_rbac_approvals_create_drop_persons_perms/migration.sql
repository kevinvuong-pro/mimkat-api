-- ============================================================
-- Migration: Grant approvals/create to admin role,
-- remove unused persons/* permissions, update role descriptions
-- ============================================================

-- 1. Grant approvals/create to admin so an ADMIN of genealogy A
--    can still submit proposals when acting as MEMBER in genealogy B
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p
  ON p."resource" = 'approvals' AND p."action" = 'create'
WHERE r."name" = 'admin'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- 2. Remove unused persons/* permissions (genealogies/* covers person management)
DELETE FROM "permissions" WHERE "resource" = 'persons';

-- 3. Update role descriptions to reflect current architecture
UPDATE "roles"
SET
  "description" = 'Quản trị viên hệ thống: quản lý tài khoản, vai trò, danh mục quyền, thông báo hệ thống và nhóm trò chuyện (không can thiệp dữ liệu gia phả)',
  "updatedAt" = NOW()
WHERE "name" = 'system-admin';

UPDATE "roles"
SET
  "description" = 'Tài khoản người dùng thông thường: gửi yêu cầu tham gia dòng họ, tra cứu gia phả được duyệt, gửi đề xuất chỉnh sửa, nhắn tin và nhận thông báo',
  "updatedAt" = NOW()
WHERE "name" = 'user';
