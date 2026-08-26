#!/usr/bin/env bash
# Runs ON the VPS (piped in over SSH by the deploy job). Idempotent, so it is
# safe for the deploy job to retry this whole script on a transient SSH failure.
# Requires: HEALTH_URL in the environment.
set -euo pipefail

cd "/home/$USER/blood-donation"

# ── 1. Save current commit for rollback ──────────────────────────────────────
PREV_COMMIT=$(git rev-parse HEAD)
echo "[deploy] previous commit: $PREV_COMMIT"

# ── 2. Pull latest code ──────────────────────────────────────────────────────
git pull origin main

# ── 3. Install / update dependencies ─────────────────────────────────────────
npm ci --workspace=apps/backend

# ── 4. Generate Prisma client ────────────────────────────────────────────────
npx prisma generate --schema=prisma/schema.prisma

# ── 4b. Fix @prisma/client resolution for the compiled runtime ───────────────
# schema.prisma's custom `output` generates the real client into
# apps/backend/node_modules/.prisma/client, but the hoisted @prisma/client
# package (root node_modules) resolves `.prisma/client` from its OWN location
# first, finding a stale/empty stub. Point root at the real client.
rm -rf node_modules/.prisma/client
ln -s ../../apps/backend/node_modules/.prisma/client node_modules/.prisma/client

# ── 5. Run pending migrations ────────────────────────────────────────────────
# Source the live DB URLs from the VPS env file. That file is the single source
# of truth for which database this deploy migrates; the GitHub Actions runner's
# secrets are not used here at all.
#
# (This comment used to assert "the database lives on this VPS", which
# contradicts docs/migration-hostinger.md — that document says Neon Postgres is
# kept as a managed service. Whichever is true, it is /etc/blood-donation/.env
# that decides, so the claim has been removed rather than guessed at.)
set -a
. <(grep -E '^(DATABASE_URL|DIRECT_URL)=' /etc/blood-donation/.env)
set +a
npx prisma migrate deploy --schema=prisma/schema.prisma

# ── 6. Build TypeScript ──────────────────────────────────────────────────────
npm run build --workspace=apps/backend

# ── 7. Zero-downtime reload ──────────────────────────────────────────────────
pm2 reload ecosystem.config.js --update-env

# ── 8. Health check (rollback on failure) ────────────────────────────────────
echo "[deploy] waiting for processes to stabilise..."
sleep 8
HTTP_CODE=$(curl --silent --output /dev/null --write-out "%{http_code}" --max-time 15 "$HEALTH_URL")
if [ "$HTTP_CODE" != "200" ]; then
  echo "[deploy] health check returned $HTTP_CODE — rolling back to $PREV_COMMIT"
  git checkout "$PREV_COMMIT"
  npm run build --workspace=apps/backend
  pm2 reload ecosystem.config.js --update-env
  exit 1
fi
echo "[deploy] health check OK ($HTTP_CODE) — deploy complete"
