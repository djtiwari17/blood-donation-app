-- =============================================================================
-- Prefix-search index for GET /v1/users/search
--
-- users_username_key (the UNIQUE index from 20260826120000_user_username)
-- serves exact lookups, but it is built with the database's default collation,
-- so Postgres cannot use it for LIKE 'value%'. text_pattern_ops gives the
-- planner an index it can use for the prefix half of the search, keeping it
-- off a sequential scan of users as the table grows.
--
-- Additive and reversible: see down.sql.
-- =============================================================================

CREATE INDEX IF NOT EXISTS "users_username_prefix_idx"
  ON "users" ("username" text_pattern_ops);
