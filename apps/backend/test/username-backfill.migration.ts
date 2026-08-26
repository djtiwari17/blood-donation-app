/**
 * Exercises the username backfill from migration 20260826120000_user_username
 * against a real Postgres.
 *
 * `prisma migrate deploy` in CI runs that migration on an EMPTY users table, so
 * the plpgsql loop body never executes there — the DDL is proven, the logic is
 * not. That loop is the riskiest part of the change: on deploy it rewrites
 * every existing production row.
 *
 * This test inserts rows shaped like the awkward real-world cases, re-runs the
 * DO block EXTRACTED FROM THE MIGRATION FILE ITSELF (not a copy — a copy would
 * drift and prove nothing), and checks the results satisfy the same rules the
 * application enforces.
 *
 * Runs under its own jest config (test/jest-migration.json, `npm run
 * test:migration`) rather than alongside the e2e suites. It executes raw
 * DDL/DML across the entire users table, and sharing a run with them changed
 * their ordering enough to make trust-safety.e2e-spec.ts fail intermittently
 * with ECONNRESET. Keeping it in a separate invocation isolates that.
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { PrismaClient } from '@prisma/client';
import { validateUsername } from '../src/modules/users/username.util';

const prisma = new PrismaClient();

/** Distinctive prefix so cleanup can never touch a row this test did not make. */
const TEST_PHONE_PREFIX = '+99900';

const MIGRATION_SQL = join(
  __dirname, '..', '..', '..',
  'prisma', 'migrations', '20260826120000_user_username', 'migration.sql',
);

/** Pull the `DO $$ ... END $$;` block out of the shipped migration. */
const extractBackfillBlock = (): string => {
  const sql = readFileSync(MIGRATION_SQL, 'utf8');
  const match = sql.match(/DO \$\$[\s\S]*?END \$\$;/);
  if (!match) throw new Error('Backfill DO block not found in migration.sql');
  return match[0];
};

/** The awkward cases: punctuation-only, non-latin, leading digits, collisions. */
const TEST_USERS: Array<{ phone: string; name: string }> = [
  { phone: `${TEST_PHONE_PREFIX}00001`, name: 'Rahul Sharma' },
  { phone: `${TEST_PHONE_PREFIX}00002`, name: 'Rahul Sharma' },   // duplicate name
  { phone: `${TEST_PHONE_PREFIX}00003`, name: 'Rahul Sharma' },   // triplicate
  { phone: `${TEST_PHONE_PREFIX}00004`, name: '!!!' },            // nothing usable
  { phone: `${TEST_PHONE_PREFIX}00005`, name: 'राहुल शर्मा' },      // non-latin
  { phone: `${TEST_PHONE_PREFIX}00006`, name: '99 Problems' },    // leading digit
  { phone: `${TEST_PHONE_PREFIX}00007`, name: 'a'.repeat(90) },   // very long
  { phone: `${TEST_PHONE_PREFIX}00008`, name: "D'Souza, Maria" }, // punctuation
  { phone: `${TEST_PHONE_PREFIX}00009`, name: 'admin' },          // reserved word
  { phone: `${TEST_PHONE_PREFIX}00010`, name: '   ' },            // whitespace only
];

const cleanup = async () => {
  await prisma.$executeRawUnsafe(
    `DELETE FROM users WHERE phone LIKE '${TEST_PHONE_PREFIX}%'`,
  );
};

describe('username backfill (migration 20260826120000)', () => {
  let backfilled: Array<{ phone: string; name: string; username: string | null }>;

  beforeAll(async () => {
    // Guard: never run this against anything that looks like production.
    const url = process.env.DATABASE_URL ?? '';
    const isLocal = /localhost|127\.0\.0\.1/.test(url);
    if (process.env.NODE_ENV === 'production' || !isLocal) {
      throw new Error('Refusing to run the backfill test against a non-local database');
    }

    await cleanup();

    // Insert with username explicitly NULL, exactly the state the migration
    // finds existing rows in.
    for (const user of TEST_USERS) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO users (phone, name, "bloodGroup", "username")
         VALUES ($1, $2, 'O+'::"BloodGroup", NULL)`,
        user.phone,
        user.name,
      );
    }

    // Soft-deleted row: it holds a username the unique index still covers.
    await prisma.$executeRawUnsafe(
      `UPDATE users SET "deletedAt" = NOW() WHERE phone = $1`,
      `${TEST_PHONE_PREFIX}00010`,
    );

    await prisma.$executeRawUnsafe(extractBackfillBlock());

    backfilled = await prisma.$queryRawUnsafe(
      `SELECT phone, name, "username" FROM users
       WHERE phone LIKE '${TEST_PHONE_PREFIX}%' ORDER BY phone`,
    );
  }, 60_000);

  afterAll(async () => {
    await cleanup();
    await prisma.$disconnect();
  });

  it('leaves no row without a username', () => {
    expect(backfilled).toHaveLength(TEST_USERS.length);
    backfilled.forEach((row) => {
      expect(row.username).toBeTruthy();
    });
  });

  it('backfills soft-deleted rows too', () => {
    // The unique index covers them, so they must be filled in as well.
    const softDeleted = backfilled.find((r) => r.phone === `${TEST_PHONE_PREFIX}00010`);
    expect(softDeleted?.username).toBeTruthy();
  });

  it('produces usernames the application considers valid', () => {
    backfilled.forEach((row) => {
      const result = validateUsername(row.username as string);
      expect({ name: row.name, username: row.username, ...result })
        .toMatchObject({ valid: true });
    });
  });

  it('produces unique usernames even for identical display names', () => {
    const usernames = backfilled.map((r) => r.username);
    expect(new Set(usernames).size).toBe(usernames.length);

    const rahuls = backfilled
      .filter((r) => r.name === 'Rahul Sharma')
      .map((r) => r.username as string);
    expect(rahuls).toHaveLength(3);
    rahuls.forEach((u) => expect(u).toMatch(/^rahulsharma_[a-z0-9]{4}$/));
  });

  it('derives the slug from the display name where it can', () => {
    const byPhone = (suffix: string) =>
      backfilled.find((r) => r.phone === `${TEST_PHONE_PREFIX}${suffix}`)?.username as string;

    expect(byPhone('00006')).toMatch(/^u99problems_/);   // leading digit prefixed
    expect(byPhone('00008')).toMatch(/^dsouzamaria_/);   // punctuation stripped
    expect(byPhone('00009')).toMatch(/^admin_/);         // reserved only as exact match
  });

  it('falls back for names with nothing usable in them', () => {
    const byPhone = (suffix: string) =>
      backfilled.find((r) => r.phone === `${TEST_PHONE_PREFIX}${suffix}`)?.username as string;

    expect(byPhone('00004')).toMatch(/^donor_/);  // "!!!"
    expect(byPhone('00005')).toMatch(/^donor_/);  // non-latin
    expect(byPhone('00010')).toMatch(/^donor_/);  // whitespace only
  });

  it('never exceeds the column width', () => {
    backfilled.forEach((row) => {
      expect((row.username as string).length).toBeLessThanOrEqual(20);
    });
  });

  it('agrees with the TypeScript generator on shape', () => {
    // slugifyName + a 4-char suffix — the migration and username.util.ts are
    // meant to produce interchangeable results.
    const long = backfilled.find((r) => r.phone === `${TEST_PHONE_PREFIX}00007`)
      ?.username as string;
    expect(long).toMatch(/^a{14}_[a-z0-9]{4}$/);
  });

  it('is idempotent — a second run changes nothing', async () => {
    await prisma.$executeRawUnsafe(extractBackfillBlock());

    const after: Array<{ phone: string; username: string }> = await prisma.$queryRawUnsafe(
      `SELECT phone, "username" FROM users
       WHERE phone LIKE '${TEST_PHONE_PREFIX}%' ORDER BY phone`,
    );

    expect(after.map((r) => r.username)).toEqual(backfilled.map((r) => r.username));
  });
});
