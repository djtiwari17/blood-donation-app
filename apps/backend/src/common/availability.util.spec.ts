import {
  DONATION_INTERVAL_DAYS,
  computeAvailability,
  isEligibleToDonate,
  nextEligibleDate,
} from './availability.util';

const daysAgo = (n: number): Date => new Date(Date.now() - n * 86_400_000);

describe('availability.util', () => {
  it('keeps the donation interval at 56 days', () => {
    // Guard: the matching engine SQL, the accept-match gate and the
    // donor_profiles."nextEligibleDate" generated column all hardcode 56.
    // If this changes, those three must change in the same commit.
    expect(DONATION_INTERVAL_DAYS).toBe(56);
  });

  // ── Eligibility ───────────────────────────────────────────────────────────

  describe('isEligibleToDonate', () => {
    it('treats a never-donated donor as eligible', () => {
      expect(isEligibleToDonate(null)).toBe(true);
    });

    it.each([
      [0, false],
      [30, false],
      [55, false],
      [56, true],
      [100, true],
    ])('%i days since last donation -> eligible=%s', (days, expected) => {
      expect(isEligibleToDonate(daysAgo(days as number))).toBe(expected);
    });

    it('accepts an ISO string as well as a Date', () => {
      expect(isEligibleToDonate(daysAgo(100).toISOString())).toBe(true);
      expect(isEligibleToDonate(daysAgo(10).toISOString())).toBe(false);
    });
  });

  describe('nextEligibleDate', () => {
    it('adds the interval to the last donation date', () => {
      const result = nextEligibleDate(new Date('2026-01-01T00:00:00Z'));
      expect(result.toISOString().slice(0, 10)).toBe('2026-02-26');
    });
  });

  // ── Combined status ───────────────────────────────────────────────────────

  describe('computeAvailability', () => {
    it('is available when toggled on and outside the interval', () => {
      expect(computeAvailability({ isAvailable: true, lastDonationDate: daysAgo(90) })).toEqual({
        status: 'AVAILABLE',
        label: 'Available to donate',
        reason: null,
        nextEligibleDate: expect.any(String),
      });
    });

    it('is available when toggled on and never donated', () => {
      expect(computeAvailability({ isAvailable: true, lastDonationDate: null })).toEqual({
        status: 'AVAILABLE',
        label: 'Available to donate',
        reason: null,
        nextEligibleDate: null,
      });
    });

    it('reports the manual toggle when eligible but switched off', () => {
      const result = computeAvailability({ isAvailable: false, lastDonationDate: null });
      expect(result.status).toBe('UNAVAILABLE');
      expect(result.label).toBe('Not available');
      expect(result.reason).toBe('TOGGLED_OFF');
    });

    it('reports the recent donation when inside the interval', () => {
      const result = computeAvailability({ isAvailable: true, lastDonationDate: daysAgo(10) });
      expect(result.status).toBe('UNAVAILABLE');
      expect(result.reason).toBe('RECENT_DONATION');
      expect(result.nextEligibleDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('prefers the recent donation over the toggle when both apply', () => {
      // The interval is the hard constraint and the one carrying a date.
      const result = computeAvailability({ isAvailable: false, lastDonationDate: daysAgo(10) });
      expect(result.reason).toBe('RECENT_DONATION');
    });

    it('still returns a next-eligible date when the reason is the toggle', () => {
      const result = computeAvailability({ isAvailable: false, lastDonationDate: daysAgo(90) });
      expect(result.reason).toBe('TOGGLED_OFF');
      expect(result.nextEligibleDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('reports a receiver-only account as not a donor', () => {
      expect(computeAvailability(null)).toEqual({
        status: 'UNAVAILABLE',
        label: 'Not available',
        reason: 'NOT_A_DONOR',
        nextEligibleDate: null,
      });
    });

    it('flips to available exactly at the interval boundary', () => {
      expect(computeAvailability({ isAvailable: true, lastDonationDate: daysAgo(55) }).status)
        .toBe('UNAVAILABLE');
      expect(computeAvailability({ isAvailable: true, lastDonationDate: daysAgo(56) }).status)
        .toBe('AVAILABLE');
    });

    it('never returns a status other than the two documented ones', () => {
      const inputs = [
        { isAvailable: true, lastDonationDate: null },
        { isAvailable: false, lastDonationDate: daysAgo(1) },
        { isAvailable: true, lastDonationDate: daysAgo(56) },
      ];
      inputs.forEach((input) => {
        expect(['AVAILABLE', 'UNAVAILABLE']).toContain(computeAvailability(input).status);
      });
    });
  });
});
