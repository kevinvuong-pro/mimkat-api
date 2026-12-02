/*
  Warnings:

  - A unique constraint covering the columns `[refreshTokenHash]` on the table `sessions` will be added. If there are existing duplicate values, this will fail.

*/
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
    ('00000000-0000-4000-8000-000000000001', 'system-admin', 'Full system access', true, CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000002', 'admin', 'Business administration access', true, CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000003', 'user', 'Standard user access', true, CURRENT_TIMESTAMP);

INSERT INTO "permissions" ("id", "action", "resource", "description", "updatedAt")
VALUES
    ('00000000-0000-4000-8000-000000000101', 'read', 'roles', 'View roles', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000102', 'create', 'roles', 'Create roles', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000103', 'update', 'roles', 'Update roles', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000104', 'delete', 'roles', 'Delete roles', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000105', 'read', 'permissions', 'View permissions', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000106', 'manage', 'permissions', 'Manage permissions', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000107', 'read', 'users', 'View users for role assignment', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000108', 'assign_roles', 'users', 'Assign roles to users', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000109', '*', '*', 'Full system access', CURRENT_TIMESTAMP);

INSERT INTO "role_permissions" ("roleId", "permissionId")
VALUES
    ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000109'),
    ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000101'),
    ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000102'),
    ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000103'),
    ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000104'),
    ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000105'),
    ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000106'),
    ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000107'),
    ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000108');

INSERT INTO "user_roles" ("userId", "roleId")
SELECT "id", '00000000-0000-4000-8000-000000000003'
FROM "users";
