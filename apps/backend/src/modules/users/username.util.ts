/**
 * Username rules — server-side copy.
 *
 * The canonical definition lives in packages/types/src/index.ts (imported by
 * the mobile app and the admin portal). The backend cannot import that package:
 * doing so pulls a file outside apps/backend into the TS program, which changes
 * tsc's inferred rootDir and moves the build output from dist/main.js to
 * dist/apps/backend/src/main.js — breaking `node dist/main` in production.
 *
 * username.util.spec.ts reads the shared file from disk and asserts these
 * values match it exactly, so the client and server can never drift.
 */

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;

/** 3-20 chars, starts with a letter, then lowercase letters/digits/underscore. */
export const USERNAME_PATTERN = /^[a-z][a-z0-9_]{2,19}$/;

/** Exact matches only — "admin_rahul" is fine, "admin" is not. */
export const USERNAME_RESERVED: readonly string[] = [
  'admin', 'support', 'blood', 'official', 'help', 'root',
];

/** A username may be changed once per this many days. */
export const USERNAME_EDIT_COOLDOWN_DAYS = 30;

/** Storage/comparison form: trimmed and lowercased. */
export function normalizeUsername(raw: string): string {
  return String(raw ?? '').trim().toLowerCase();
}

/**
 * Validates the normalised form. Returns the first failure reason so the UI can
 * show one specific message rather than a generic "invalid username".
 */
export function validateUsername(raw: string): { valid: boolean; error?: string } {
  const value = normalizeUsername(raw);

  if (!value) {
    return { valid: false, error: 'Username is required' };
  }
  if (value.length < USERNAME_MIN_LENGTH) {
    return { valid: false, error: `Username must be at least ${USERNAME_MIN_LENGTH} characters` };
  }
  if (value.length > USERNAME_MAX_LENGTH) {
    return { valid: false, error: `Username must be at most ${USERNAME_MAX_LENGTH} characters` };
  }
  if (!/^[a-z]/.test(value)) {
    return { valid: false, error: 'Username must start with a letter' };
  }
  if (!USERNAME_PATTERN.test(value)) {
    return { valid: false, error: 'Use only letters, numbers and underscore' };
  }
  if (USERNAME_RESERVED.includes(value)) {
    return { valid: false, error: 'This username is reserved' };
  }
  return { valid: true };
}

// ── Auto-generation ──────────────────────────────────────────────────────────

/**
 * Turns a display name into the stem of a username: lowercase a-z0-9 only,
 * guaranteed to start with a letter, short enough to leave room for a suffix.
 *
 * Mirrors the plpgsql backfill in migration 20260826120000_user_username so a
 * user registering today gets the same shape as one backfilled yesterday.
 */
export function slugifyName(name: string, maxLength = 14): string {
  let slug = String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

  if (!/^[a-z]/.test(slug)) slug = `u${slug}`;
  slug = slug.slice(0, maxLength);
  if (slug.length < 2) slug = 'donor';

  return slug;
}

function randomSuffix(length: number): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

/**
 * Builds a unique auto-username of the form <name-slug>_<4 random>.
 *
 * `isTaken` is injected rather than hitting Prisma directly so this stays a
 * pure function under test. Widens the random part after repeated collisions
 * and finally throws rather than looping forever.
 */
export async function generateUniqueUsername(
  name: string,
  isTaken: (candidate: string) => Promise<boolean>,
  maxAttempts = 25,
): Promise<string> {
  const slug = slugifyName(name);

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = attempt < 20
      ? `${slug}_${randomSuffix(4)}`
      : `${slug.slice(0, 9)}_${randomSuffix(9)}`;

    // Never hand out a reserved name, even by coincidence.
    if (USERNAME_RESERVED.includes(candidate)) continue;
    // eslint-disable-next-line no-await-in-loop
    if (!(await isTaken(candidate))) return candidate;
  }

  throw new Error(`Could not generate a unique username for "${name}"`);
}
