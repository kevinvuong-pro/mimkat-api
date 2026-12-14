-- AlterTable: Preserve group conversations when creator account is deleted
ALTER TABLE "conversations" DROP CONSTRAINT "conversations_createdById_fkey";
ALTER TABLE "conversations" ALTER COLUMN "createdById" DROP NOT NULL;
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- DropIndex: Covered by composite (userId, revokedAt)
DROP INDEX IF EXISTS "fcm_tokens_userId_idx";

-- CreateIndex: Missing FK, cleanup, and worker indexes
CREATE INDEX "users_isEmailVerified_createdAt_idx" ON "users"("isEmailVerified", "createdAt");
CREATE INDEX "users_verificationTokenExpiry_idx" ON "users"("verificationTokenExpiry");
CREATE INDEX "users_passwordResetTokenExpiry_idx" ON "users"("passwordResetTokenExpiry");
CREATE INDEX "conversations_createdById_idx" ON "conversations"("createdById");
CREATE INDEX "fcm_tokens_revokedAt_idx" ON "fcm_tokens"("revokedAt");
CREATE INDEX "notifications_actorId_idx" ON "notifications"("actorId");
CREATE INDEX "notification_deliveries_status_updatedAt_idx" ON "notification_deliveries"("status", "updatedAt");

-- CreateIndex: Enforce case-insensitive username uniqueness and accelerate case-insensitive lookups
CREATE UNIQUE INDEX "users_username_lower_key" ON "users"(LOWER("username"));
