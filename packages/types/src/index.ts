// =============================================================================
// Shared types used by both apps/mobile and apps/backend
// Primitive enums and DTOs — no framework-specific imports
// =============================================================================

export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';
export type Gender = 'MALE' | 'FEMALE' | 'OTHER';
export type UserRole = 'DONOR' | 'RECEIVER' | 'DONOR_RECEIVER' | 'ADMIN' | 'SUPER_ADMIN';
export type VerifStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
export type UrgencyLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type RequestStatus = 'PENDING' | 'PARTIALLY_FULFILLED' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED';
export type MatchStatus = 'NOTIFIED' | 'ACCEPTED' | 'DONATED' | 'CANCELLED' | 'TIMED_OUT';

export interface UserDto {
  id: string;
  phone: string;
  name: string;
  email?: string;
  bloodGroup: BloodGroup;
  gender?: Gender;
  dateOfBirth?: string;
  city?: string;
  area?: string;
  role: UserRole;
  verifStatus: VerifStatus;
  createdAt: string;
  [key: string]: unknown;
}

export interface DonorProfileDto {
  id: string;
  userId: string;
  isAvailable: boolean;
  lastDonationDate?: string;
  nextEligibleDate?: string;
  totalDonations: number;
  livesSaved: number;
  locationLat?: number;
  locationLng?: number;
}

export interface BloodRequestDto {
  id: string;
  requestCode: string;
  patientName: string;
  hospitalName: string;
  hospitalLat?: number;
  hospitalLng?: number;
  bloodGroup: BloodGroup;
  unitsNeeded: number;
  unitsFulfilled: number;
  urgency: UrgencyLevel;
  requiredBy: string;
  status: RequestStatus;
  createdAt: string;
}

export interface MatchedDonorDto {
  matchId: string;
  userId: string;
  name: string;
  bloodGroup: BloodGroup;
  distanceKm: number;
  totalDonations: number;
  isVerified: boolean;
  phone: string; // masked unless matchStatus === 'ACCEPTED'
  matchStatus: MatchStatus;
  score: number;
}

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  relatedId?: string;
  createdAt: string;
}

// ABO/Rh compatibility matrix — source of truth (no derivation in UI)
export const BLOOD_COMPATIBILITY: Record<BloodGroup, BloodGroup[]> = {
  'A+':  ['A+', 'A-', 'O+', 'O-'],
  'A-':  ['A-', 'O-'],
  'B+':  ['B+', 'B-', 'O+', 'O-'],
  'B-':  ['B-', 'O-'],
  'AB+': ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
  'AB-': ['A-', 'B-', 'AB-', 'O-'],
  'O+':  ['O+', 'O-'],
  'O-':  ['O-'],
};

export const BLOOD_GROUPS: BloodGroup[] = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export const DONOR_MIN_AGE = 18;
export const DONOR_MAX_AGE = 65;
export const DONATION_INTERVAL_DAYS = 56;
export const OTP_LENGTH = 6;
export const OTP_TTL_SECONDS = 300;
export const OTP_MAX_ATTEMPTS = 3;
export const OTP_LOCKOUT_MINUTES = 30;
export const MATCH_TIMEOUT_HOURS = 2;

// =============================================================================
// Username — public profile handle
//
// CANONICAL SOURCE. The backend keeps its own copy of these rules in
// apps/backend/src/modules/users/username.util.ts because it cannot import
// this package without changing tsc's inferred rootDir (which would move the
// production build from dist/main to dist/apps/backend/src/main). A drift
// guard in username.util.spec.ts reads THIS file from disk and fails CI if the
// two ever disagree — so edit both, or neither.
// =============================================================================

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
