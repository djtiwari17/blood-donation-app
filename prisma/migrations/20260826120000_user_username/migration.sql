-- =============================================================================
-- users.username — unique, lowercase-normalised handle for profile search
--
-- Safety notes (live table, rolling deploy):
--   * The column is added NULLABLE and stays nullable. A NOT NULL constraint
--     would 500 the DLT/OTP registration flow for any old API pod still
--     running mid-deploy. Non-null is guaranteed by the backfill below plus
--     app-level assignment in AuthService.register().
--   * Uniqueness is case-insensitive by storage convention: the app lowercases
--     on every read and write, so a plain UNIQUE index is sufficient and no
--     citext extension is needed on Neon.
--   * Column names are quoted camelCase to match the Prisma init migration.
--   * Reversal: see down.sql in this folder (Prisma does not auto-generate one).
-- =============================================================================

-- ─── 1. Columns (nullable, no default) ───────────────────────────────────────

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "username" VARCHAR(20);

-- NULL  = username is still the auto-generated one (app prompts the user once)
-- SET   = user has chosen/edited it; also drives the 30-day edit rate limit
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "usernameUpdatedAt" TIMESTAMPTZ;

-- ─── 2. Backfill every existing row ──────────────────────────────────────────
-- Deterministic shape: <name-slug>_<4 hex>  e.g. "rahulsharma_4f9c"
-- Guarantees the app's own rules: 3-20 chars, ^[a-z][a-z0-9_]*$, not reserved.
-- Soft-deleted rows are included — the unique index covers them too.

DO $$
DECLARE
  r            RECORD;
  slug         TEXT;
  candidate    TEXT;
  attempts     INT;
  reserved     TEXT[] := ARRAY['admin', 'support', 'blood', 'official', 'help', 'root'];
BEGIN
  FOR r IN SELECT "id", "name" FROM "users" WHERE "username" IS NULL LOOP

    -- a-z0-9 only, lowercased; strip everything else out of the display name
    slug := lower(regexp_replace(coalesce(r."name", ''), '[^a-zA-Z0-9]', '', 'g'));

    -- must start with a letter
    IF slug !~ '^[a-z]' THEN
      slug := 'u' || slug;
    END IF;

    -- leave room for the "_xxxx" suffix (14 + 1 + 4 = 19 <= 20)
    slug := left(slug, 14);

    -- pathological names ("...", "123") collapse to almost nothing
    IF length(slug) < 2 THEN
      slug := 'donor';
    END IF;

    attempts := 0;
    LOOP
      IF attempts < 20 THEN
        candidate := slug || '_' || substr(md5(random()::text || r."id"::text), 1, 4);
      ELSE
        -- after 20 collisions on the same slug (very common name), widen the
        -- random part rather than spinning on a 4-char keyspace
        candidate := left(slug, 9) || '_'
                     || substr(md5(random()::text || r."id"::text || clock_timestamp()::text), 1, 9);
      END IF;

      -- every candidate, widened or not, goes through the same check
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM "users" WHERE lower("username") = candidate
      ) AND NOT (candidate = ANY(reserved));

      attempts := attempts + 1;

      -- fail the migration loudly rather than hang the deploy
      IF attempts > 200 THEN
        RAISE EXCEPTION 'username backfill: no free candidate for user % after 200 attempts', r."id";
      END IF;
    END LOOP;

    UPDATE "users" SET "username" = candidate WHERE "id" = r."id";
  END LOOP;
END $$;

-- ─── 3. Uniqueness + lookup index ────────────────────────────────────────────
-- Name matches what Prisma's @unique generates, so migrate state stays in sync.

CREATE UNIQUE INDEX IF NOT EXISTS "users_username_key" ON "users"("username");
