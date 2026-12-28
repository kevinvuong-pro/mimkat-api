-- ============================================================
-- Migration: Simplify roles (system-admin, admin, user),
-- drop branches, drop kinship tables, drop genealogy slug & visibility
-- ============================================================

-- 1. Drop foreign keys referencing branches and kinship_rule_sets
ALTER TABLE "conversations" DROP CONSTRAINT IF EXISTS "conversations_branchId_fkey";
ALTER TABLE "genealogy_memberships" DROP CONSTRAINT IF EXISTS "genealogy_memberships_branchId_fkey";
ALTER TABLE "genealogies" DROP CONSTRAINT IF EXISTS "genealogies_defaultRuleSetId_fkey";
ALTER TABLE "genealogy_persons" DROP CONSTRAINT IF EXISTS "genealogy_persons_branchId_fkey";
ALTER TABLE "approval_requests" DROP CONSTRAINT IF EXISTS "approval_requests_branchId_fkey";
ALTER TABLE "events" DROP CONSTRAINT IF EXISTS "events_branchId_fkey";
ALTER TABLE "branches" DROP CONSTRAINT IF EXISTS "branches_genealogyId_fkey";
ALTER TABLE "branches" DROP CONSTRAINT IF EXISTS "branches_parentBranchId_fkey";
ALTER TABLE "branches" DROP CONSTRAINT IF EXISTS "branches_headPersonId_fkey";
ALTER TABLE "kinship_rule_sets" DROP CONSTRAINT IF EXISTS "kinship_rule_sets_genealogyId_fkey";
ALTER TABLE "kinship_rule_sets" DROP CONSTRAINT IF EXISTS "kinship_rule_sets_branchId_fkey";
ALTER TABLE "kinship_rule_sets" DROP CONSTRAINT IF EXISTS "kinship_rule_sets_parentRuleSetId_fkey";
ALTER TABLE "kinship_rules" DROP CONSTRAINT IF EXISTS "kinship_rules_ruleSetId_fkey";
ALTER TABLE "kinship_query_history" DROP CONSTRAINT IF EXISTS "kinship_query_history_userId_fkey";
ALTER TABLE "kinship_query_history" DROP CONSTRAINT IF EXISTS "kinship_query_history_personAId_fkey";
ALTER TABLE "kinship_query_history" DROP CONSTRAINT IF EXISTS "kinship_query_history_personBId_fkey";

-- 2. Drop indexes on removed columns
DROP INDEX IF EXISTS "conversations_branchId_idx";
DROP INDEX IF EXISTS "genealogy_memberships_genealogyId_branchId_status_idx";
DROP INDEX IF EXISTS "genealogies_slug_key";
DROP INDEX IF EXISTS "genealogies_visibility_idx";
DROP INDEX IF EXISTS "genealogy_persons_genealogyId_branchId_generationIndex_idx";
DROP INDEX IF EXISTS "events_branchId_idx";

-- 3. Drop removed columns
ALTER TABLE "conversations" DROP COLUMN IF EXISTS "branchId";
ALTER TABLE "genealogy_memberships" DROP COLUMN IF EXISTS "branchId";
ALTER TABLE "genealogies" DROP COLUMN IF EXISTS "slug";
ALTER TABLE "genealogies" DROP COLUMN IF EXISTS "visibility";
ALTER TABLE "genealogies" DROP COLUMN IF EXISTS "defaultRuleSetId";
ALTER TABLE "genealogy_persons" DROP COLUMN IF EXISTS "branchId";
ALTER TABLE "genealogy_persons" DROP COLUMN IF EXISTS "branchRole";
ALTER TABLE "approval_requests" DROP COLUMN IF EXISTS "branchId";
ALTER TABLE "events" DROP COLUMN IF EXISTS "branchId";

-- 4. Drop removed tables
DROP TABLE IF EXISTS "kinship_query_history";
DROP TABLE IF EXISTS "kinship_rules";
DROP TABLE IF EXISTS "kinship_rule_sets";
DROP TABLE IF EXISTS "branches";

-- 5. Migrate MembershipRole enum: (MEMBER, BRANCH_ADMIN, GENEALOGY_ADMIN) -> (MEMBER, ADMIN)
CREATE TYPE "MembershipRole_new" AS ENUM ('MEMBER', 'ADMIN');
ALTER TABLE "genealogy_memberships" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "genealogy_memberships"
  ALTER COLUMN "role" TYPE "MembershipRole_new"
  USING (
    CASE "role"::text
      WHEN 'GENEALOGY_ADMIN' THEN 'ADMIN'
      WHEN 'BRANCH_ADMIN' THEN 'ADMIN'
      WHEN 'ADMIN' THEN 'ADMIN'
      ELSE 'MEMBER'
    END::"MembershipRole_new"
  );
ALTER TYPE "MembershipRole" RENAME TO "MembershipRole_old";
ALTER TYPE "MembershipRole_new" RENAME TO "MembershipRole";
DROP TYPE "MembershipRole_old";
ALTER TABLE "genealogy_memberships" ALTER COLUMN "role" SET DEFAULT 'MEMBER';

-- 6. Migrate ApprovalActionType enum: remove MOVE_BRANCH
CREATE TYPE "ApprovalActionType_new" AS ENUM ('CREATE', 'UPDATE', 'DELETE', 'CHANGE_GENERATION');
ALTER TABLE "approval_requests"
  ALTER COLUMN "actionType" TYPE "ApprovalActionType_new"
  USING (
    CASE "actionType"::text
      WHEN 'MOVE_BRANCH' THEN 'UPDATE'
      ELSE "actionType"::text
    END::"ApprovalActionType_new"
  );
ALTER TYPE "ApprovalActionType" RENAME TO "ApprovalActionType_old";
ALTER TYPE "ApprovalActionType_new" RENAME TO "ApprovalActionType";
DROP TYPE "ApprovalActionType_old";

-- 7. Migrate MediaVisibility enum: remove BRANCH (convert to GENEALOGY)
CREATE TYPE "MediaVisibility_new" AS ENUM ('PUBLIC', 'GENEALOGY', 'ADMIN_ONLY', 'PRIVATE');
ALTER TABLE "genealogy_persons" ALTER COLUMN "privacyLevel" DROP DEFAULT;
ALTER TABLE "albums" ALTER COLUMN "visibility" DROP DEFAULT;
ALTER TABLE "media" ALTER COLUMN "visibility" DROP DEFAULT;

ALTER TABLE "genealogy_persons"
  ALTER COLUMN "privacyLevel" TYPE "MediaVisibility_new"
  USING (CASE "privacyLevel"::text WHEN 'BRANCH' THEN 'GENEALOGY' ELSE "privacyLevel"::text END::"MediaVisibility_new");
ALTER TABLE "albums"
  ALTER COLUMN "visibility" TYPE "MediaVisibility_new"
  USING (CASE "visibility"::text WHEN 'BRANCH' THEN 'GENEALOGY' ELSE "visibility"::text END::"MediaVisibility_new");
ALTER TABLE "media"
  ALTER COLUMN "visibility" TYPE "MediaVisibility_new"
  USING (CASE "visibility"::text WHEN 'BRANCH' THEN 'GENEALOGY' ELSE "visibility"::text END::"MediaVisibility_new");

ALTER TYPE "MediaVisibility" RENAME TO "MediaVisibility_old";
ALTER TYPE "MediaVisibility_new" RENAME TO "MediaVisibility";
DROP TYPE "MediaVisibility_old";

ALTER TABLE "genealogy_persons" ALTER COLUMN "privacyLevel" SET DEFAULT 'GENEALOGY';
ALTER TABLE "albums" ALTER COLUMN "visibility" SET DEFAULT 'GENEALOGY';
ALTER TABLE "media" ALTER COLUMN "visibility" SET DEFAULT 'GENEALOGY';

-- 8. Drop unused enums
DROP TYPE IF EXISTS "GenealogyVisibility";
DROP TYPE IF EXISTS "KinshipRuleSetScope";

-- 9. Migrate RBAC roles data: merge genealogy-admin & branch-admin -> admin; guest -> user
INSERT INTO "roles" ("id", "name", "description", "isSystem", "createdAt", "updatedAt")
VALUES (
  '00000000-0000-4000-8000-000000000005',
  'admin',
  'Quản trị viên gia phả: quản lý toàn bộ dữ liệu, thành viên và phê duyệt đề xuất trong phạm vi gia phả được phân quyền',
  true,
  NOW(),
  NOW()
)
ON CONFLICT ("name") DO UPDATE
  SET "description" = EXCLUDED."description",
      "isSystem" = true,
      "updatedAt" = NOW();

-- Move user_roles from genealogy-admin / branch-admin to admin
INSERT INTO "user_roles" ("userId", "roleId", "assignedBy", "assignedAt")
SELECT DISTINCT ur."userId", admin_role."id", ur."assignedBy", ur."assignedAt"
FROM "user_roles" ur
JOIN "roles" old_role ON old_role."id" = ur."roleId"
CROSS JOIN "roles" admin_role
WHERE old_role."name" IN ('genealogy-admin', 'branch-admin')
  AND admin_role."name" = 'admin'
ON CONFLICT ("userId", "roleId") DO NOTHING;

-- Move user_roles from guest to user (if guest role exists)
INSERT INTO "user_roles" ("userId", "roleId", "assignedBy", "assignedAt")
SELECT DISTINCT ur."userId", user_role."id", ur."assignedBy", ur."assignedAt"
FROM "user_roles" ur
JOIN "roles" old_role ON old_role."id" = ur."roleId"
CROSS JOIN "roles" user_role
WHERE old_role."name" = 'guest'
  AND user_role."name" = 'user'
ON CONFLICT ("userId", "roleId") DO NOTHING;

-- Remove old roles
DELETE FROM "roles" WHERE "name" IN ('genealogy-admin', 'branch-admin', 'guest');

-- Remove obsolete kinship permissions (cascade removes role_permissions)
DELETE FROM "permissions" WHERE "resource" = 'kinship';

-- Sync role_permissions for admin (all genealogy-admin perms except kinship/* and approvals/create)
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON (p."resource" || '/' || p."action") IN (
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
  'approvals/read',
  'approvals/review',
  'content/read',
  'content/manage',
  'content/rsvp'
)
WHERE r."name" = 'admin'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Remove approvals/create from admin
DELETE FROM "role_permissions" rp
USING "roles" r, "permissions" p
WHERE rp."roleId" = r."id"
  AND rp."permissionId" = p."id"
  AND r."name" = 'admin'
  AND p."resource" = 'approvals'
  AND p."action" = 'create';

-- Ensure user role has approvals/read so users can view/edit/delete their own proposals
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."resource" = 'approvals' AND p."action" = 'read'
WHERE r."name" = 'user'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
