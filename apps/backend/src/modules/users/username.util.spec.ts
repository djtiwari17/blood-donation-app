import { readFileSync } from 'fs';
import { join } from 'path';
import {
  USERNAME_MIN_LENGTH,
  USERNAME_MAX_LENGTH,
  USERNAME_PATTERN,
  USERNAME_RESERVED,
  USERNAME_EDIT_COOLDOWN_DAYS,
  normalizeUsername,
  validateUsername,
  slugifyName,
  generateUniqueUsername,
} from './username.util';

describe('username.util', () => {
  // ── Normalisation ─────────────────────────────────────────────────────────

  describe('normalizeUsername', () => {
    it('lowercases and trims', () => {
      expect(normalizeUsername('  Rahul_Sharma  ')).toBe('rahul_sharma');
    });

    it('treats Rahul and rahul as the same user', () => {
      expect(normalizeUsername('Rahul')).toBe(normalizeUsername('rahul'));
    });

    it('survives null/undefined without throwing', () => {
      expect(normalizeUsername(undefined as unknown as string)).toBe('');
      expect(normalizeUsername(null as unknown as string)).toBe('');
    });
  });

  // ── Validation ────────────────────────────────────────────────────────────

  describe('validateUsername', () => {
    it.each(['abc', 'rahul_sharma', 'a1b2c3', 'donor_4f9c', 'a'.repeat(20)])(
      'accepts %s',
      (value) => expect(validateUsername(value).valid).toBe(true),
    );

    it('accepts mixed case by normalising first', () => {
      expect(validateUsername('RahulSharma').valid).toBe(true);
    });

    it('rejects empty', () => {
      expect(validateUsername('')).toEqual({ valid: false, error: 'Username is required' });
    });

    it('rejects shorter than the minimum', () => {
      const result = validateUsername('ab');
      expect(result.valid).toBe(false);
      expect(result.error).toContain(String(USERNAME_MIN_LENGTH));
    });

    it('rejects longer than the maximum', () => {
      const result = validateUsername('a'.repeat(21));
      expect(result.valid).toBe(false);
      expect(result.error).toContain(String(USERNAME_MAX_LENGTH));
    });

    it('rejects a leading digit', () => {
      expect(validateUsername('1rahul').error).toBe('Username must start with a letter');
    });

    it('rejects a leading underscore', () => {
      expect(validateUsername('_rahul').error).toBe('Username must start with a letter');
    });

    it.each(['rahul sharma', 'rahul-sharma', 'rahul.sharma', 'rahul@1', 'rahul!'])(
      'rejects disallowed character in %s',
      (value) => expect(validateUsername(value).error).toBe('Use only letters, numbers and underscore'),
    );

    it.each([...USERNAME_RESERVED])('rejects reserved name %s', (value) => {
      expect(validateUsername(value)).toEqual({ valid: false, error: 'This username is reserved' });
    });

    it('rejects reserved names case-insensitively', () => {
      expect(validateUsername('ADMIN').valid).toBe(false);
    });

    it('allows a reserved word as a prefix', () => {
      expect(validateUsername('admin_rahul').valid).toBe(true);
    });
  });

  // ── Slugify ───────────────────────────────────────────────────────────────

  describe('slugifyName', () => {
    it('strips spaces and punctuation', () => {
      expect(slugifyName('Rahul Sharma')).toBe('rahulsharma');
      expect(slugifyName('D-Souza, Maria')).toBe('dsouzamaria');
    });

    it('prefixes a letter when the name starts with a digit', () => {
      expect(slugifyName('99 Rahul')).toBe('u99rahul');
    });

    it('falls back to donor when nothing usable is left', () => {
      expect(slugifyName('!!!')).toBe('donor');
      expect(slugifyName('')).toBe('donor');
      expect(slugifyName('   ')).toBe('donor');
    });

    it('handles a fully non-latin name', () => {
      expect(slugifyName('राहुल शर्मा')).toBe('donor');
    });

    it('truncates to leave room for the suffix', () => {
      expect(slugifyName('a'.repeat(50))).toHaveLength(14);
    });
  });

  // ── Generation ────────────────────────────────────────────────────────────

  describe('generateUniqueUsername', () => {
    const free = async () => false;

    it('produces a valid username from a normal name', async () => {
      const result = await generateUniqueUsername('Rahul Sharma', free);
      expect(result).toMatch(/^rahulsharma_[a-z0-9]{4}$/);
      expect(validateUsername(result).valid).toBe(true);
    });

    it('produces a valid username from an unusable name', async () => {
      const result = await generateUniqueUsername('!!!', free);
      expect(validateUsername(result).valid).toBe(true);
    });

    it('never exceeds the max length, even for a very long name', async () => {
      const result = await generateUniqueUsername('a'.repeat(80), free);
      expect(result.length).toBeLessThanOrEqual(USERNAME_MAX_LENGTH);
      expect(validateUsername(result).valid).toBe(true);
    });

    it('retries until it finds a free candidate', async () => {
      let calls = 0;
      const takenTwice = async () => {
        calls += 1;
        return calls <= 2;
      };
      const result = await generateUniqueUsername('Rahul', takenTwice);
      expect(calls).toBe(3);
      expect(validateUsername(result).valid).toBe(true);
    });

    it('widens the suffix after 20 collisions and still validates', async () => {
      let calls = 0;
      const takenTwentyTimes = async () => {
        calls += 1;
        return calls <= 20;
      };
      const result = await generateUniqueUsername('Rahul', takenTwentyTimes);
      expect(result).toMatch(/^rahul_[a-z0-9]{9}$/);
      expect(validateUsername(result).valid).toBe(true);
    });

    it('throws rather than looping forever when everything is taken', async () => {
      await expect(generateUniqueUsername('Rahul', async () => true))
        .rejects.toThrow(/Could not generate a unique username/);
    });
  });

  // ── Drift guard ───────────────────────────────────────────────────────────
  // The mobile app validates against packages/types. If these rules ever
  // diverge, the client would accept a username the server rejects (or worse,
  // the reverse). This reads the shared file as text — no import, so the
  // backend build's rootDir is unaffected.

  describe('parity with packages/types (canonical source)', () => {
    const shared = readFileSync(
      join(__dirname, '..', '..', '..', '..', '..', 'packages', 'types', 'src', 'index.ts'),
      'utf8',
    );

    const constant = (name: string): string => {
      const match = shared.match(new RegExp(`export const ${name}[^=]*=\\s*([^;]+);`));
      if (!match) throw new Error(`${name} not found in packages/types/src/index.ts`);
      return match[1].trim();
    };

    it('shares the same min/max length', () => {
      expect(constant('USERNAME_MIN_LENGTH')).toBe(String(USERNAME_MIN_LENGTH));
      expect(constant('USERNAME_MAX_LENGTH')).toBe(String(USERNAME_MAX_LENGTH));
    });

    it('shares the same pattern', () => {
      expect(constant('USERNAME_PATTERN')).toBe(USERNAME_PATTERN.toString());
    });

    it('shares the same edit cooldown', () => {
      expect(constant('USERNAME_EDIT_COOLDOWN_DAYS')).toBe(String(USERNAME_EDIT_COOLDOWN_DAYS));
    });

    it('shares the same reserved list', () => {
      const listed = (constant('USERNAME_RESERVED').match(/'([a-z]+)'/g) ?? [])
        .map((quoted) => quoted.replace(/'/g, ''));
      expect(listed).toEqual([...USERNAME_RESERVED]);
    });
  });
});
