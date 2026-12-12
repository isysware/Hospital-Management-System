import { onSessionReset } from '../sessionScope';
import apiClient from './apiClient';
import { HospitalFloor } from '../types/department';
import { useQuery } from '@tanstack/react-query';
import { queryClient, queryKeys } from '../queryClient';

export interface CreateFloorInput {
  floorNumber: number;
  name: string;
  building?: string;
  description?: string;
  isActive?: boolean;
}

export interface UpdateFloorInput {
  floorNumber?: number;
  name?: string;
  building?: string;
  description?: string;
  isActive?: boolean;
}

let cachedFloors: HospitalFloor[] = [];

/* Low-level query function to fetch hospital floors with AbortSignal support */
async function fetchFloorsFn(signal?: AbortSignal): Promise<HospitalFloor[]> {
  try {
    const res = await apiClient.get<{ data: HospitalFloor[] }>('/setup/floors', { signal });
    cachedFloors = res.data.data;
    return cachedFloors;
  } catch (err) {
    console.error('Failed to fetch hospital floors:', err);
    throw err;
  }
}

export class FloorService {
  /* Fetches all hospital floors from backend PostgreSQL database via TanStack Query. Concurrent requests are automatically deduplicated into a single network call. */
  static async fetchFloors(): Promise<HospitalFloor[]> {
    return queryClient.fetchQuery({
      queryKey: queryKeys.floors(),
      queryFn: ({ signal }) => fetchFloorsFn(signal),
      staleTime: 15 * 60 * 1000, // 15 minutes freshness
    });
  }

  /* Gets cached floors synchronously from TanStack Query memory or local fallback. */
  static getCachedFloors(): HospitalFloor[] {
    const fromQuery = queryClient.getQueryData<HospitalFloor[]>(queryKeys.floors());
    return fromQuery && fromQuery.length > 0 ? fromQuery : cachedFloors;
  }

  /* Creates a new hospital floor in database and invalidates floor query cache. */
  static async createFloor(data: CreateFloorInput): Promise<HospitalFloor> {
    const res = await apiClient.post<{ data: HospitalFloor }>('/setup/floors', data);
    const created = res.data.data;
    cachedFloors = [...cachedFloors, created].sort((a, b) => a.floorNumber - b.floorNumber);
    queryClient.setQueryData(queryKeys.floors(), cachedFloors);
    queryClient.invalidateQueries({ queryKey: queryKeys.floors() }).catch(() => {});
    return created;
  }

  /* Updates an existing hospital floor in database and invalidates floor query cache. */
  static async updateFloor(id: string, data: UpdateFloorInput): Promise<HospitalFloor> {
    const res = await apiClient.patch<{ data: HospitalFloor }>(`/setup/floors/${id}`, data);
    const updated = res.data.data;
    cachedFloors = cachedFloors.map((f) => (f.id === id ? updated : f)).sort((a, b) => a.floorNumber - b.floorNumber);
    queryClient.setQueryData(queryKeys.floors(), cachedFloors);
    queryClient.invalidateQueries({ queryKey: queryKeys.floors() }).catch(() => {});
    return updated;
  }

  /* Deletes a floor from database and invalidates floor query cache. */
  static async deleteFloor(id: string): Promise<void> {
    await apiClient.delete(`/setup/floors/${id}`);
    cachedFloors = cachedFloors.filter((f) => f.id !== id);
    queryClient.setQueryData(queryKeys.floors(), cachedFloors);
    queryClient.invalidateQueries({ queryKey: queryKeys.floors() }).catch(() => {});
  }
}

/* Declarative React hook for subscribing to hospital floors */
export function useFloorsQuery() {
  return useQuery({
    queryKey: queryKeys.floors(),
    queryFn: ({ signal }) => fetchFloorsFn(signal),
    staleTime: 15 * 60 * 1000,
  });
}

// Synchronous print/legacy readers must never retain a previous session.
onSessionReset(() => {
  cachedFloors = [];
});
