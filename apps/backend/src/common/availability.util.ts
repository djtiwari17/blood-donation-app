/**
 * Donor availability — the single answer to "can this person donate right now?"
 *
 * Two independent things decide it:
 *   1. the donor's own manual toggle (donor_profiles."isAvailable"), and
 *   2. the donation-interval rule, derived from lastDonationDate.
 *
 * The interval stays at 56 days. It is not a magic number here, but it is also
 * not free to change: the same 56 is enforced in the matching engine's PostGIS
 * query (matching.service.ts), the accept-match gate (requests.service.ts) and
 * a STORED generated column, donor_profiles."nextEligibleDate", created in
 * migration 20260623190000_postgis_geography. Changing this constant alone
 * would put the app's display out of step with who actually gets matched.
 */

export const DONATION_INTERVAL_DAYS = 56;

export type AvailabilityReason =
  /** Donor turned their availability switch off. */
  | 'TOGGLED_OFF'
  /** Inside the donation-interval window after their last donation. */
  | 'RECENT_DONATION'
  /** Receiver-only account — no donor profile to be available with. */
  | 'NOT_A_DONOR';

export interface Availability {
  status: 'AVAILABLE' | 'UNAVAILABLE';
  /** Ready to display; the client should not have to build this string. */
  label: string;
  reason: AvailabilityReason | null;
  /** ISO yyyy-mm-dd, present whenever a last donation date is known. */
  nextEligibleDate: string | null;
}

export interface AvailabilityInput {
  isAvailable: boolean;
  lastDonationDate: Date | string | null;
}

/**
 * Same rule as DonorsService.isEligible — whole days elapsed since the last
 * donation, floored. Kept identical on purpose so the profile screen and the
 * matching engine never disagree about a given donor.
 */
export function isEligibleToDonate(lastDonationDate: Date | string | null): boolean {
  if (!lastDonationDate) return true;

  const daysSince = Math.floor(
    (Date.now() - new Date(lastDonationDate).getTime()) / 86_400_000,
  );
  return daysSince >= DONATION_INTERVAL_DAYS;
}

export function nextEligibleDate(lastDonationDate: Date | string): Date {
  const date = new Date(lastDonationDate);
  date.setDate(date.getDate() + DONATION_INTERVAL_DAYS);
  return date;
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Collapses the toggle and the interval rule into one unambiguous status.
 *
 * When a donor is both toggled off and inside the interval window, the
 * interval is reported: it is the hard constraint, and it is the one with a
 * date attached. nextEligibleDate is filled in whenever a last donation date
 * exists, whatever the reason, so the UI can always show "eligible again on X".
 *
 * @param profile null for a user with no donor profile (receiver-only account)
 */
export function computeAvailability(profile: AvailabilityInput | null): Availability {
  if (!profile) {
    return {
      status: 'UNAVAILABLE',
      label: 'Not available',
      reason: 'NOT_A_DONOR',
      nextEligibleDate: null,
    };
  }

  const eligible = isEligibleToDonate(profile.lastDonationDate);
  const nextDate = profile.lastDonationDate
    ? toIsoDate(nextEligibleDate(profile.lastDonationDate))
    : null;

  if (!eligible) {
    return {
      status: 'UNAVAILABLE',
      label: 'Not available',
      reason: 'RECENT_DONATION',
      nextEligibleDate: nextDate,
    };
  }

  if (!profile.isAvailable) {
    return {
      status: 'UNAVAILABLE',
      label: 'Not available',
      reason: 'TOGGLED_OFF',
      nextEligibleDate: nextDate,
    };
  }

  return {
    status: 'AVAILABLE',
    label: 'Available to donate',
    reason: null,
    nextEligibleDate: nextDate,
  };
}
