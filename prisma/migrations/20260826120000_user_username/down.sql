-- =============================================================================
-- Reversal for 20260826120000_user_username
-- Prisma has no `migrate down`; apply manually with psql if a rollback is needed:
--   psql "$DIRECT_URL" -f prisma/migrations/20260826120000_user_username/down.sql
-- then delete the row from _prisma_migrations so migrate deploy can re-apply.
-- Destroys all chosen usernames — export "users"("id","username") first if the
-- data matters.
-- =============================================================================

DROP INDEX IF EXISTS "users_username_key";

ALTER TABLE "users" DROP COLUMN IF EXISTS "usernameUpdatedAt";
ALTER TABLE "users" DROP COLUMN IF EXISTS "username";
