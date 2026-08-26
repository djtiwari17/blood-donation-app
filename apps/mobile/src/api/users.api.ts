import { apiClient } from './client';

export interface UpdateUserPayload {
  name?: string;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  dateOfBirth?: string;
  city?: string;
  area?: string;
  fcmToken?: string;
}

export type AvailabilityReason = 'TOGGLED_OFF' | 'RECENT_DONATION' | 'NOT_A_DONOR';

export interface Availability {
  status: 'AVAILABLE' | 'UNAVAILABLE';
  label: string;
  reason: AvailabilityReason | null;
  nextEligibleDate: string | null;
}

/** Public-safe projection returned by search and the by-username lookup. */
export interface PublicProfile {
  id: string;
  username: string;
  name: string;
  bloodGroup: string;
  city: string | null;
  area: string | null;
  isVerified: boolean;
  isDonor: boolean;
  availability: Availability;
  isExactMatch: boolean;
}

export interface UsernameAvailability {
  username: string;
  available: boolean;
  reason: string | null;
}

export const usersApi = {
  // NOTE: getMe returns the raw axios response — RootNavigator unwraps the
  // { success, data } envelope itself. Left as-is deliberately.
  getMe: () => apiClient.get('/users/me'),
  updateMe: (payload: UpdateUserPayload) => apiClient.patch('/users/me', payload),

  checkUsername: async (username: string): Promise<UsernameAvailability> => {
    const res = await apiClient.get('/users/username-available', { params: { u: username } });
    return res.data.data;
  },

  setUsername: async (username: string): Promise<{ username: string; changed: boolean }> => {
    const res = await apiClient.patch('/users/me/username', { username });
    return res.data.data;
  },

  searchByUsername: async (
    username: string,
  ): Promise<{ query: string; results: PublicProfile[]; total: number }> => {
    const res = await apiClient.get('/users/search', { params: { username } });
    return res.data.data;
  },

  getPublicProfile: async (username: string): Promise<PublicProfile> => {
    const res = await apiClient.get(`/users/by-username/${encodeURIComponent(username)}`);
    return res.data.data;
  },
};
