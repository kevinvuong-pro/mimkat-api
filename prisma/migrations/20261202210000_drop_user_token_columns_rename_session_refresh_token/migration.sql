-- Drop redundant bcrypt-hashed token columns; SHA-256 digests remain the lookup values.
DROP INDEX IF EXISTS "users_verificationToken_key";
DROP INDEX IF EXISTS "users_passwordResetToken_key";

ALTER TABLE "users"
DROP COLUMN "verificationToken",
DROP COLUMN "passwordResetToken";

ALTER TABLE "sessions"
RENAME COLUMN "refreshToken" TO "refreshTokenHash";

CREATE UNIQUE INDEX "sessions_refreshTokenHash_key" ON "sessions"("refreshTokenHash");
