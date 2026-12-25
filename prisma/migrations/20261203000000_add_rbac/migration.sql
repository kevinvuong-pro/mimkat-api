-- DropIndex
DROP INDEX "sessions_lastUsedAt_idx";

-- DropIndex
DROP INDEX "sessions_userId_idx";

-- DropIndex
DROP INDEX "users_email_idx";

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "description" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "assignedBy" TEXT,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("userId","roleId")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "roleId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("roleId","permissionId")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_resource_action_key" ON "permissions"("resource", "action");

-- CreateIndex
CREATE INDEX "user_roles_roleId_idx" ON "user_roles"("roleId");

-- CreateIndex
CREATE INDEX "user_roles_assignedBy_idx" ON "user_roles"("assignedBy");

-- CreateIndex
CREATE INDEX "role_permissions_permissionId_idx" ON "role_permissions"("permissionId");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_refreshTokenHash_key" ON "sessions"("refreshTokenHash");

-- CreateIndex
CREATE INDEX "sessions_userId_lastUsedAt_idx" ON "sessions"("userId", "lastUsedAt");

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_assignedBy_fkey" FOREIGN KEY ("assignedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "roles" ("id", "name", "description", "isSystem", "updatedAt")
VALUES
    ('00000000-0000-4000-8000-000000000001', 'system-admin', 'Quản trị viên hệ thống: quản lý tài khoản, vai trò, danh mục quyền, thông báo hệ thống, nhóm trò chuyện và nhật ký hệ thống (không can thiệp dữ liệu gia phả)', true, CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000002', 'admin', 'Quản trị viên gia phả: quản lý toàn diện các sổ gia phả, phê duyệt đề xuất, tư liệu sự kiện, tin nhắn, thông báo và phân quyền thành viên', true, CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000003', 'user', 'Thành viên dòng họ: tra cứu gia phả, vai vế xưng hô, gửi đề xuất bổ sung, báo danh sự kiện, nhắn tin và nhận thông báo', true, CURRENT_TIMESTAMP);

INSERT INTO "permissions" ("id", "action", "resource", "description", "updatedAt")
VALUES
    ('00000000-0000-4000-8000-000000000101', 'read', 'roles', 'Xem danh sách và chi tiết các vai trò phân quyền', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000102', 'create', 'roles', 'Tạo vai trò phân quyền mới', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000103', 'update', 'roles', 'Chỉnh sửa mô tả và danh sách quyền của vai trò', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000104', 'delete', 'roles', 'Xóa vai trò tùy chỉnh khỏi hệ thống', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000105', 'read', 'permissions', 'Xem danh mục quyền hạn trong hệ thống', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000106', 'manage', 'permissions', 'Thêm mới, cập nhật và xóa quyền hạn trong danh mục', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000107', 'read', 'users', 'Xem danh sách tài khoản người dùng để quản trị và phân quyền', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000108', 'assign_roles', 'users', 'Gán và thu hồi vai trò truy cập cho tài khoản người dùng', CURRENT_TIMESTAMP);

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" AS r
CROSS JOIN "permissions" AS p
WHERE r."name" IN ('system-admin', 'admin')
  AND p."resource" IN ('roles', 'permissions', 'users');

INSERT INTO "user_roles" ("userId", "roleId")
SELECT "id", '00000000-0000-4000-8000-000000000003'
FROM "users";
