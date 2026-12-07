import { onSessionReset } from '../sessionScope';
import apiClient from './apiClient';
import { HospitalProfile, DEFAULT_HOSPITAL_PROFILE, INITIAL_WORKING_HOURS } from '../types/hospital';
import { formatDisplayDate } from '../utils/dateConstants';
import { useQuery } from '@tanstack/react-query';
import { queryClient, queryKeys } from '../queryClient';

/**
 * Live Hospital Profile service — every field is fetched from and
 * persisted to `GET/PUT /api/v1/setup/hospital-profile` (backed by the
 * `hospital_profile` table). Backed by TanStack Query for instant
 * deduplication, caching, and synchronized updates across all portals.
 */

function formatServerTimestamp(iso?: string | Date | null): string {
  if (!iso) return DEFAULT_HOSPITAL_PROFILE.updatedAt;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return DEFAULT_HOSPITAL_PROFILE.updatedAt;
  const dateStr = formatDisplayDate(d);
  const timeStr = d.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' });
  return `${dateStr}, ${timeStr}`;
}

/** Maps the backend's flat + JSON-blob response onto the full frontend `HospitalProfile` shape. */
function toHospitalProfile(raw: Record<string, unknown>): HospitalProfile {
  return {
    ...DEFAULT_HOSPITAL_PROFILE,
    ...raw,
    name: typeof raw.name === 'string' ? raw.name : '',
    country: typeof raw.country === 'string' ? raw.country : '',
    id: String(raw.id ?? DEFAULT_HOSPITAL_PROFILE.id),
    logo: (raw.logo as string | null) ?? null,
    workingHours:
      Array.isArray(raw.workingHours) && raw.workingHours.length > 0
        ? (raw.workingHours as HospitalProfile['workingHours'])
        : INITIAL_WORKING_HOURS,
    createdAt: formatServerTimestamp(raw.createdAt as string | undefined),
    updatedAt: formatServerTimestamp(raw.updatedAt as string | undefined),
    createdBy: (raw.createdBy as string) || 'Not configured',
    updatedBy: (raw.updatedBy as string) || 'Not configured',
  } as HospitalProfile;
}

// In-memory cache fallback for legacy/print utilities that cannot await
let cachedProfile: HospitalProfile = DEFAULT_HOSPITAL_PROFILE;
let hasLoadedConfiguredProfile = false;

type ProfileListener = (profile: HospitalProfile) => void;
const listeners = new Set<ProfileListener>();

export function subscribeHospitalProfile(fn: ProfileListener): () => void {
  listeners.add(fn);
  fn(getHospitalProfile());
  return () => {
    listeners.delete(fn);
  };
}

function notifyProfileSubscribers(profile: HospitalProfile) {
  listeners.forEach((fn) => {
    try {
      fn(profile);
    } catch (e) {
      console.error(e);
    }
  });
}

/**
 * Low-level query function that performs the network GET with AbortSignal
 */
async function fetchHospitalProfileFn(signal?: AbortSignal): Promise<HospitalProfile> {
  const res = await apiClient.get<{ data: Record<string, unknown> }>('/setup/hospital-profile', { signal });
  const profile = toHospitalProfile(res.data.data);
  cachedProfile = profile;
  hasLoadedConfiguredProfile = true;
  notifyProfileSubscribers(profile);
  return profile;
}

/**
 * Fetches the authenticated hospital profile through the centralized QueryClient.
 * Deduplicates concurrent calls and caches results.
 */
export async function fetchHospitalProfile(): Promise<HospitalProfile> {
  return queryClient.fetchQuery({
    queryKey: queryKeys.hospitalProfile(),
    queryFn: ({ signal }) => fetchHospitalProfileFn(signal),
    staleTime: 10 * 60 * 1000, // 10 minutes freshness
  });
}

/** React hook that subscribes to live hospital profile and logo changes across the whole app */
export function useHospitalProfile(): HospitalProfile {
  const { data } = useQuery({
    queryKey: queryKeys.hospitalProfile(),
    queryFn: ({ signal }) => fetchHospitalProfileFn(signal),
    staleTime: 10 * 60 * 1000,
  });
  return data || cachedProfile;
}

export const publicHospitalProfileOptions = () => ({
  queryKey: queryKeys.publicHospitalProfile(),
  staleTime: 10 * 60 * 1000,
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<HospitalProfile> => {
    const res = await apiClient.get<{ data: Record<string, unknown> }>('/public/hospital-profile', { signal });
    return toHospitalProfile({ ...res.data.data, addressLine1: res.data.data.address });
  },
});
export function fetchPublicHospitalProfile(): Promise<HospitalProfile> {
  return queryClient.fetchQuery(publicHospitalProfileOptions());
}
export function usePublicHospitalProfile(): HospitalProfile {
  return useQuery(publicHospitalProfileOptions()).data || DEFAULT_HOSPITAL_PROFILE;
}

export async function saveHospitalProfile(profile: HospitalProfile): Promise<HospitalProfile> {
  // Strip client-only/derived fields (id, audit trail) — the backend owns those.
  const { id: _id, createdAt: _createdAt, createdBy: _createdBy, updatedAt: _updatedAt, updatedBy: _updatedBy, ...payload } = profile;
  const res = await apiClient.put<{ data: Record<string, unknown> }>('/setup/hospital-profile', {
    ...payload,
    logo: profile.logo,
    logoUrl: profile.logo,
  });
  const updated = toHospitalProfile(res.data.data);
  cachedProfile = updated;
  queryClient.setQueryData(queryKeys.hospitalProfile(), updated);
  notifyProfileSubscribers(updated);
  queryClient.invalidateQueries({ queryKey: queryKeys.hospitalProfile() }).catch(() => {});
  return updated;
}

/** Direct one-shot helper to update or clear the hospital logo */
export async function updateHospitalLogo(logoDataUrl: string | null): Promise<HospitalProfile> {
  return saveHospitalProfile({
    ...getHospitalProfile(),
    logo: logoDataUrl,
  });
}

/** Async warm-up — call once at app startup (post-login) so sync readers below have real data. */
export async function primeHospitalProfileCache(): Promise<void> {
  try {
    await fetchHospitalProfile();
  } catch {
    // Leave defaults in place; the Hospital Overview page will surface the real error on its own fetch.
  }
}

/**
 * Synchronous read of the last-fetched hospital profile, for print/export
 * utilities that cannot await. Always sourced from TanStack Query memory cache
 * or local cachedProfile fallback — never a mock or localStorage value.
 */
export function getHospitalProfile(): HospitalProfile {
  const fromQuery = queryClient.getQueryData<HospitalProfile>(queryKeys.hospitalProfile());
  return fromQuery || cachedProfile;
}

/** Exports must not silently print the client-side demonstration profile. */
export function getConfiguredHospitalProfile(): HospitalProfile {
  const fromQuery = queryClient.getQueryData<HospitalProfile>(queryKeys.hospitalProfile());
  if (fromQuery) return fromQuery;
  if (hasLoadedConfiguredProfile) return cachedProfile;
  throw new Error('Hospital settings have not been loaded for this export.');
}

/**
 * Helper to format hospital physical address from profile.
 * Returns 'Not configured' if empty.
 */
export function formatHospitalAddress(profile: HospitalProfile): string {
  const parts = [
    profile.addressLine1,
    profile.addressLine2,
    profile.city,
    profile.province,
    profile.postalCode,
    profile.country,
  ].filter((p) => p && typeof p === 'string' && p.trim().length > 0);

  return parts.length > 0 ? parts.join(', ') : 'Not configured';
}

/**
 * Helper to display field value or 'Not configured'
 */
export function getProfileFieldValue(val?: string | null): string {
  if (val && typeof val === 'string' && val.trim().length > 0) {
    return val.trim();
  }
  return 'Not configured';
}

// Synchronous print/legacy readers must never retain a previous session.
onSessionReset(() => {
  cachedProfile = DEFAULT_HOSPITAL_PROFILE;
  hasLoadedConfiguredProfile = false;
});
