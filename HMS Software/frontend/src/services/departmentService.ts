import { onSessionReset } from '../sessionScope';
import apiClient from './apiClient';
import { useQuery } from '@tanstack/react-query';
import { queryClient, queryKeys } from '../queryClient';
import {
  Department,
  DepartmentFilterState,
  DepartmentFormValues,
  DepartmentHeadOption,
  DepartmentImportRow,
  DepartmentImportValidationResult,
  DepartmentType,
} from '../types/department';
import { User } from '../types';
import { formatDisplayDate } from '../utils/dateConstants';

/* Live Departments service â€” every read/write round-trips through `/api/v1/setup/departments*`. `cachedDepartments` is an in-memory-only mirror of the last real fetch (never localStorage) so the many other screens that need a synchronous department list for dropdowns (Services & Rates, Wards/Rooms/Beds, Staff Users, Shift Management) keep working without every one of them becoming async â€” call `primeDepartmentsCache()` once per session (see `AuthContext`) to warm it. */

/* Helper to build standard audit user string e.g. "Prof. Dr. Tariq Saeed (Super Admin)" Kept for callers that still pass a `currentUser` â€” the backend now resolves and returns the authoritative actor label itself, so this is only used as a last-resort local fallback before a create/update response arrives. */
export const formatAuditUser = (user?: User | null): string => {
  if (!user) return 'System';
  return `${user.name} (${user.role})`;
};

export const formatAuditTimestamp = (): string => {
  const d = new Date();
  const dateStr = formatDisplayDate(d);
  const timeStr = d.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' });
  return `${dateStr}, ${timeStr}`;
};

/* OPD and Observation are care encounter services (managed under Services & Rates), not departments. Departments are clinical, surgical, diagnostic, and administrative units. */
export function isProtectedCoreDepartment(_dept?: { code?: string | null; name?: string | null; isDefaultPharmacy?: boolean } | null): boolean {
  if (!_dept) return false;
  return _dept.isDefaultPharmacy === true || _dept.code === 'DEP-0004' || _dept.name?.trim().toLowerCase() === 'pharmacy';
}

/** Valid department types list */
export const VALID_DEPARTMENT_TYPES: DepartmentType[] = [
  'Clinical',
  'Surgical',
  'Diagnostic',
  'Emergency',
  'Pharmacy',
  'Administrative',
  'Support Service',
  'Other',
];

const TYPE_TO_BACKEND: Record<DepartmentType, string> = {
  Clinical: 'CLINICAL',
  Surgical: 'SURGICAL',
  Diagnostic: 'DIAGNOSTIC',
  Emergency: 'EMERGENCY',
  Pharmacy: 'PHARMACY',
  Administrative: 'ADMINISTRATIVE',
  'Support Service': 'SUPPORT_SERVICE',
  Other: 'OTHER',
};
const TYPE_FROM_BACKEND: Record<string, DepartmentType> = Object.fromEntries(
  Object.entries(TYPE_TO_BACKEND).map(([fe, be]) => [be, fe as DepartmentType])
);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v?: string | null): v is string => !!v && UUID_REGEX.test(v);

function formatTimestamp(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dateStr = formatDisplayDate(d);
  const timeStr = d.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' });
  return `${dateStr}, ${timeStr}`;
}

/** Maps a backend department row (as returned by `setup.service.ts`) onto the frontend `Department` shape. */
function toDepartment(raw: Record<string, any>): Department {
  return {
    id: raw.id,
    code: raw.code,
    name: raw.name,
    type: TYPE_FROM_BACKEND[raw.departmentType] || 'Other',
    description: raw.description || '',
    headUserId: raw.headStaffId || '',
    headName: raw.headName || 'Not Assigned',
    contactExtension: raw.contactExtension || '',
    location: raw.location || '',
    floor: raw.floor || raw.location || '',
    fixedPrice: raw.fixedPrice != null ? Number(raw.fixedPrice) : null,
    opdEnabled: !!raw.supportsOpd,
    observationEnabled: !!raw.supportsObservation,
    emergencyEnabled: !!raw.supportsEmergency,
    admissionEnabled: !!raw.supportsAdmission,
    pharmacyRelated: !!raw.pharmacyRelated,
    isDefaultPharmacy: !!raw.isDefaultPharmacy,
    fulfillmentOwnership: raw.fulfillmentOwnership === 'OUTSOURCED' ? 'Outsourced' : 'Internal',
    outsourcedProviderId: raw.outsourcedProviderId || '',
    outsourcedProviderName: raw.outsourcedProvider?.name || '',
    doctorCount: raw.doctorCount ?? 0,
    staffCount: raw.staffCount ?? 0,
    serviceCount: raw.serviceCount ?? 0,
    wardCount: raw.wardCount ?? 0,
    status: raw.isActive ? 'Active' : 'Inactive',
    createdBy: raw.createdByLabel || 'System',
    createdAt: formatTimestamp(raw.createdAt),
    updatedBy: raw.updatedByLabel || 'System',
    updatedAt: formatTimestamp(raw.updatedAt),
    statusChangedBy: raw.statusChangedBy || '',
    statusChangedAt: raw.statusChangedAt ? formatTimestamp(raw.statusChangedAt) : '',
  };
}

/* Maps the frontend form shape onto the backend request body. NOTE: `headUserId` is only forwarded when it is a real Staff UUID â€” the "Head / In-charge" picker still sources its options from `departmentMockData.ts`'s placeholder `DOC-xxx` ids until Staff Users (Phase 2.8 of `SUPERADMIN_COMPLETION_PLAN.md`) is wired to real Staff records, so a placeholder id is intentionally left unset rather than sent to a foreign key that doesn't exist. */
function toBackendPayload(payload: DepartmentFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    // Left blank, the backend auto-generates a unique code.
    code: payload.code.trim() ? payload.code.trim().toUpperCase() : undefined,
    name: payload.name.trim(),
    description: payload.description?.trim() || undefined,
    departmentType: TYPE_TO_BACKEND[payload.type] || 'OTHER',
    contactExtension: payload.contactExtension?.trim() || undefined,
    location: payload.location?.trim() || payload.floor?.trim() || undefined,
    floor: payload.floor?.trim() || undefined,
    fixedPrice: payload.fixedPrice != null && !isNaN(Number(payload.fixedPrice)) ? Number(payload.fixedPrice) : null,
    supportsOpd: payload.opdEnabled,
    supportsObservation: payload.observationEnabled,
    supportsEmergency: payload.emergencyEnabled,
    supportsAdmission: payload.admissionEnabled,
    pharmacyRelated: payload.pharmacyRelated,
    fulfillmentOwnership: payload.fulfillmentOwnership === 'Outsourced' ? 'OUTSOURCED' : 'INTERNAL',
    outsourcedProviderId: payload.fulfillmentOwnership === 'Outsourced' && payload.outsourcedProviderId ? payload.outsourcedProviderId : null,
    isActive: payload.status === 'Active',
    headStaffId: isUuid(payload.headUserId) ? payload.headUserId : null,
  };
  return body;
}

let cachedDepartments: Department[] = [];

export const fetchDepartmentsOptions = () => ({
    queryKey: queryKeys.departments.all(),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const res = await apiClient.get<{ data: Record<string, any>[] }>('/setup/departments', { signal });
      const mapped = res.data.data.map(toDepartment);
      cachedDepartments = mapped;
      return mapped;
    },
    staleTime: 15 * 60 * 1000, // 15 min freshness for clinical & administrative departments
  });

export async function fetchDepartments(): Promise<Department[]> {
  return queryClient.fetchQuery(fetchDepartmentsOptions());
}

/** Hook for components consuming departments reactively */
export function useDepartmentsQuery() {
  return useQuery(fetchDepartmentsOptions());
}

/** Async warm-up â€” call once at app startup (post-login) so sync readers below have real data. */
export async function primeDepartmentsCache(): Promise<void> {
  try {
    await fetchDepartments();
  } catch {
    // Leave cache empty; the Departments page itself will surface the real error on its own fetch.
  }
}

/* Client service layer for Departments module â€” backed by the live API. */
import { downloadDepartmentsBulkTemplate } from '../utils/hmsBulkImportTemplates';

export class DepartmentService {
  /** Helper to get current authoritative department list from TanStack Query or fallback */
  private static getLiveList(): Department[] {
    const fromQuery = queryClient.getQueryData<Department[]>(queryKeys.departments.all());
    return fromQuery && fromQuery.length > 0 ? fromQuery : cachedDepartments;
  }

  /* Legacy entry point kept for existing call sites: returns the real, backend-sourced cache rather than reading/seeding localStorage. */
  static loadDepartmentsFromStorage(_initialData?: Department[]): Department[] {
    return DepartmentService.getLiveList();
  }

  /** No-op: persistence now happens per-mutation against the real backend, never as a client-side snapshot. */
  static saveDepartmentsToStorage(_departments: Department[]): void {
    // Intentionally empty.
  }

  /* Canonical helper to resolve a department reference (id, code, or exact name) into a standardized { id, name, code }. */
  static resolveCanonicalDepartment(
    rawId?: string | null,
    rawName?: string | null,
    departmentsList?: Department[]
  ): { id: string; name: string; code: string } {
    const departments = departmentsList && departmentsList.length > 0 ? departmentsList : DepartmentService.getLiveList();

    const cleanId = (rawId || '').trim();
    const cleanName = (rawName || '').trim();

    if (cleanId) {
      const matchId = departments.find((d) => d.id.toLowerCase() === cleanId.toLowerCase());
      if (matchId) return { id: matchId.id, name: matchId.name, code: matchId.code };

      const matchCode = departments.find((d) => d.code.toLowerCase() === cleanId.toLowerCase());
      if (matchCode) return { id: matchCode.id, name: matchCode.name, code: matchCode.code };
    }

    const nameToMatch = cleanName || cleanId;
    if (nameToMatch) {
      const exact = departments.find((d) => d.name.toLowerCase() === nameToMatch.toLowerCase());
      if (exact) return { id: exact.id, name: exact.name, code: exact.code };
    }

    const firstActive = departments.find((d) => d.status === 'Active') || departments[0];
    return {
      id: cleanId || firstActive?.id || '',
      name: cleanName || firstActive?.name || 'Unassigned',
      code: firstActive?.code || '',
    };
  }

  /** Retrieve departments â€” accepts optional array (for local-state filtering) and filter parameters. */
  static getDepartments(allDepartments?: Department[], filters?: DepartmentFilterState): Department[] {
    const list = allDepartments && allDepartments.length > 0 ? allDepartments : DepartmentService.getLiveList();

    if (!filters) return list;

    return list.filter((dept) => {
      if (filters.searchTerm?.trim()) {
        const query = filters.searchTerm.toLowerCase().trim();
        const matchCode = dept.code.toLowerCase().includes(query);
        const matchName = dept.name.toLowerCase().includes(query);
        const matchHead = dept.headName.toLowerCase().includes(query);
        if (!matchCode && !matchName && !matchHead) return false;
      }
      if (filters.type && filters.type !== 'All' && dept.type !== filters.type) return false;
      if (filters.status && filters.status !== 'All' && dept.status !== filters.status) return false;
      if (filters.capability && filters.capability !== 'All') {
        switch (filters.capability) {
          case 'OPD':
            if (!dept.opdEnabled) return false;
            break;
          case 'Observation':
            if (!dept.observationEnabled) return false;
            break;
          case 'Emergency':
            if (!dept.emergencyEnabled) return false;
            break;
          case 'Admission':
            if (!dept.admissionEnabled) return false;
            break;
          case 'Pharmacy Related':
            if (!dept.pharmacyRelated) return false;
            break;
          case 'None':
            if (dept.opdEnabled || dept.observationEnabled || dept.emergencyEnabled || dept.admissionEnabled || dept.pharmacyRelated) {
              return false;
            }
            break;
        }
      }
      return true;
    });
  }

  /** Retrieve department by ID â€” accepts (departments, id) or just (id). */
  static getDepartmentById(allDepartmentsOrId: Department[] | string, idOrUndefined?: string): Department | undefined {
    let list: Department[];
    let targetId: string;
    if (typeof allDepartmentsOrId === 'string') {
      targetId = allDepartmentsOrId;
      list = DepartmentService.getLiveList();
    } else {
      list = allDepartmentsOrId;
      targetId = idOrUndefined || '';
    }
    return list.find((d) => d.id === targetId || d.code === targetId);
  }

  /** `POST /setup/departments` */
  static async createDepartment(payload: DepartmentFormValues, _currentUser?: User | null, _existing?: Department[]): Promise<Department> {
    const res = await apiClient.post<{ data: Record<string, any> }>('/setup/departments', toBackendPayload(payload));
    const created = toDepartment(res.data.data);
    cachedDepartments = [created, ...cachedDepartments];
    queryClient.setQueryData(queryKeys.departments.all(), cachedDepartments);
    await queryClient.invalidateQueries({ queryKey: queryKeys.departments.all() });
    return created;
  }

  /** `PATCH /setup/departments/:id` */
  static async updateDepartment(id: string, payload: DepartmentFormValues, _currentUser?: User | null, _existing?: Department[]): Promise<Department> {
    const res = await apiClient.patch<{ data: Record<string, any> }>(`/setup/departments/${id}`, toBackendPayload(payload));
    const updated = toDepartment(res.data.data);
    cachedDepartments = cachedDepartments.map((d) => (d.id === id ? updated : d));
    queryClient.setQueryData(queryKeys.departments.all(), cachedDepartments);
    await queryClient.invalidateQueries({ queryKey: queryKeys.departments.all() });
    return updated;
  }

  /** `PATCH /setup/departments/:id` (isActive:true) or `POST /setup/departments/:id/deactivate` */
  static async updateDepartmentStatus(id: string, newStatus: 'Active' | 'Inactive', _currentUser?: User | null, _existing?: Department[]): Promise<Department> {
    const res =
      newStatus === 'Inactive'
        ? await apiClient.post<{ data: Record<string, any> }>(`/setup/departments/${id}/deactivate`)
        : await apiClient.patch<{ data: Record<string, any> }>(`/setup/departments/${id}`, { isActive: true });
    const updated = toDepartment(res.data.data);
    cachedDepartments = cachedDepartments.map((d) => (d.id === id ? updated : d));
    queryClient.setQueryData(queryKeys.departments.all(), cachedDepartments);
    await queryClient.invalidateQueries({ queryKey: queryKeys.departments.all() });
    return updated;
  }

  /** `DELETE /setup/departments/:id` */
  static async deleteDepartment(id: string, existingDepartments?: Department[]): Promise<void> {
    const currentList = DepartmentService.getLiveList();
    const dept = (existingDepartments || currentList).find((d) => d.id === id);
    if (dept && isProtectedCoreDepartment(dept)) {
      throw new Error(`Core hospital care department "${dept.name}" (${dept.code}) is protected by the hospital system and cannot be deleted.`);
    }
    await apiClient.delete(`/setup/departments/${id}`);
    cachedDepartments = cachedDepartments.filter((d) => d.id !== id);
    queryClient.setQueryData(queryKeys.departments.all(), cachedDepartments);
    await queryClient.invalidateQueries({ queryKey: queryKeys.departments.all() });
  }

  /** Persists one already-validated import row against the real backend. */
  static async createDepartmentFromImportRow(draft: Department): Promise<Department> {
    return DepartmentService.createDepartment({
      code: draft.code,
      name: draft.name,
      type: draft.type,
      description: draft.description,
      headUserId: draft.headUserId,
      headName: draft.headName,
      contactExtension: draft.contactExtension,
      location: draft.location,
      opdEnabled: draft.opdEnabled,
      observationEnabled: draft.observationEnabled,
      emergencyEnabled: draft.emergencyEnabled,
      admissionEnabled: draft.admissionEnabled,
      pharmacyRelated: draft.pharmacyRelated,
      fulfillmentOwnership: draft.fulfillmentOwnership || 'Internal',
      outsourcedProviderId: draft.outsourcedProviderId || '',
      status: draft.status,
    });
  }

  /* Future API endpoint: POST /departments/import Validate uploaded Excel / CSV rows against schema and existing data */
  static validateImportRows(
    rows: any[],
    existingDepartments: Department[],
    headOptions: DepartmentHeadOption[]
  ): DepartmentImportValidationResult[] {
    const existingCodes = new Set(existingDepartments.map((d) => d.code.toUpperCase()));
    const seenFileCodes = new Set<string>();

    return rows.map((row, idx) => {
      const rowNumber = idx + 2; // Row 1 is header

      const rawCode = String(
        row['Department Code'] || row.department_code || row.departmentcode || row.code || row['Code'] || ''
      ).trim().toUpperCase();

      const rawName = String(
        row['Department Name *'] || row['Department Name'] || row.department_name || row.departmentname || row.name || row['Name'] || ''
      ).trim();

      const rawType = String(
        row['Department Type *'] || row['Department Type'] || row.department_type || row.departmenttype || row.type || row['Type'] || 'Clinical'
      ).trim();

      const rawHead = String(
        row['Head Doctor / Incharge'] || row['Head Doctor'] || row.head_identifier || row.headidentifier || row.head_doctor || row['Head'] || ''
      ).trim();

      const rawDesc = String(
        row['Description'] || row.description || ''
      ).trim();

      const rawExt = String(
        row['Contact Extension'] || row.contact_extension || row.contactextension || row.extension || ''
      ).trim();

      const rawLoc = String(
        row['Location / Floor'] || row['Location'] || row.location || row['Floor'] || row.floor || ''
      ).trim();

      const rawStatus = String(
        row['Status (Active/Inactive)'] || row['Status'] || row.status || 'Active'
      ).trim();

      // Department Code is optional â€” if omitted, auto-generate a readable code
      let deptCode = rawCode;
      if (deptCode) {
        const codeRegex = /^[A-Z0-9-]+$/;
        if (!codeRegex.test(deptCode)) {
          return {
            rowNumber,
            data: row,
            status: 'Invalid',
            errorMessage: 'Department Code must contain uppercase letters, numbers, and hyphens only',
          };
        }

        if (existingCodes.has(deptCode) || seenFileCodes.has(deptCode)) {
          return {
            rowNumber,
            data: row,
            status: 'Duplicate',
            errorMessage: `Duplicate code "${deptCode}" already registered in hospital system`,
          };
        }
        seenFileCodes.add(deptCode);
      } else {
        // Auto-generate clean code e.g. DEP-001 or DEP-CARD
        const cleanNamePart = rawName.slice(0, 4).toUpperCase().replace(/[^A-Z]/g, '') || 'GEN';
        deptCode = `DEP-${cleanNamePart}-${String(idx + 1).padStart(2, '0')}`;
        let counter = idx + 1;
        while (existingCodes.has(deptCode) || seenFileCodes.has(deptCode)) {
          counter++;
          deptCode = `DEP-${cleanNamePart}-${String(counter).padStart(2, '0')}`;
        }
        seenFileCodes.add(deptCode);
      }

      if (!rawName) {
        return { rowNumber, data: row, status: 'Invalid', errorMessage: 'Missing required Department Name' };
      }

      // Forgiving type matching
      let matchedType = VALID_DEPARTMENT_TYPES.find((t) => t.toLowerCase() === rawType.toLowerCase());
      if (!matchedType) {
        matchedType = VALID_DEPARTMENT_TYPES.find((t) => t.toLowerCase().includes(rawType.toLowerCase()) || rawType.toLowerCase().includes(t.toLowerCase())) || 'Clinical';
      }

      const normalizedStatus = rawStatus.toLowerCase() === 'inactive' ? 'Inactive' : 'Active';

      let resolvedHeadUserId = '';
      let resolvedHeadName = 'Not Assigned';
      if (rawHead && rawHead.toLowerCase() !== 'not assigned' && rawHead !== 'â€”') {
        const foundHead = headOptions.find(
          (h) => h.userId.toLowerCase() === rawHead.toLowerCase() || h.name.toLowerCase() === rawHead.toLowerCase()
        );
        if (foundHead) {
          resolvedHeadUserId = foundHead.userId;
          resolvedHeadName = foundHead.name;
        } else {
          // Accept the name as typed rather than failing the import
          resolvedHeadName = rawHead;
        }
      }

      const parseBool = (val: any, defaultVal = false): boolean => {
        if (val === undefined || val === null || val === '') return defaultVal;
        if (typeof val === 'boolean') return val;
        if (typeof val === 'string') {
          const lower = val.trim().toLowerCase();
          return lower === 'true' || lower === '1' || lower === 'yes' || lower === 'y';
        }
        return defaultVal;
      };

      const convertedDept: Department = {
        id: `DEP-IMP-${Date.now().toString().slice(-4)}-${idx}`,
        code: deptCode,
        name: rawName,
        type: matchedType as DepartmentType,
        description: rawDesc,
        headUserId: resolvedHeadUserId,
        headName: resolvedHeadName,
        contactExtension: rawExt,
        location: rawLoc,
        floor: rawLoc,
        opdEnabled: row['OPD Enabled (Yes/No)'] !== undefined || row.opd_enabled !== undefined
          ? parseBool(row['OPD Enabled (Yes/No)'] ?? row.opd_enabled, true)
          : matchedType !== 'Pharmacy',
        observationEnabled: row['Observation Enabled (Yes/No)'] !== undefined || row.observation_enabled !== undefined
          ? parseBool(row['Observation Enabled (Yes/No)'] ?? row.observation_enabled, false)
          : (matchedType === 'Emergency' || matchedType === 'Clinical' || matchedType === 'Surgical'),
        emergencyEnabled: row['Emergency Enabled (Yes/No)'] !== undefined || row.emergency_enabled !== undefined
          ? parseBool(row['Emergency Enabled (Yes/No)'] ?? row.emergency_enabled, false)
          : matchedType === 'Emergency',
        admissionEnabled: row['Admission Enabled (Yes/No)'] !== undefined || row.admission_enabled !== undefined
          ? parseBool(row['Admission Enabled (Yes/No)'] ?? row.admission_enabled, true)
          : (matchedType === 'Clinical' || matchedType === 'Surgical' || matchedType === 'Emergency'),
        pharmacyRelated: row['Pharmacy Related (Yes/No)'] !== undefined || row.pharmacy_related !== undefined
          ? parseBool(row['Pharmacy Related (Yes/No)'] ?? row.pharmacy_related, false)
          : matchedType === 'Pharmacy',
        doctorCount: 0,
        staffCount: 0,
        serviceCount: 0,
        wardCount: 0,
        status: normalizedStatus,
        createdBy: 'Excel Batch Import',
        createdAt: formatAuditTimestamp(),
        updatedBy: 'Excel Batch Import',
        updatedAt: formatAuditTimestamp(),
        statusChangedBy: 'Excel Batch Import',
        statusChangedAt: formatAuditTimestamp(),
      };

      return { rowNumber, data: row, status: 'Valid', convertedDepartment: convertedDept };
    });
  }

  /** Helper to trigger download of professional styled Excel template with Navy Blue headers */
  static downloadTemplate(): void {
    downloadDepartmentsBulkTemplate();
  }

  /** Export CSV utility respecting active filters */
  static exportToCSV(departments: Department[], filename = 'CHSS_Department_Directory.csv'): void {
    const headers = [
      'Department Code',
      'Department Name',
      'Department Type',
      'Head / In-charge',
      'Location / Floor',
      'Contact Extension',
      'OPD Enabled',
      'Observation Enabled',
      'Emergency Enabled',
      'Admission Enabled',
      'Pharmacy Related',
      'Doctors Count',
      'Staff Count',
      'Services Count',
      'Wards Count',
      'Status',
      'Updated By',
      'Updated Date',
    ].join(',');

    const rows = departments.map((d) => {
      const escape = (str: string) => `"${(str || '').replace(/"/g, '""')}"`;
      return [
        escape(d.code),
        escape(d.name),
        escape(d.type),
        escape(d.headName),
        escape(d.location),
        escape(d.contactExtension),
        d.opdEnabled ? 'YES' : 'NO',
        d.observationEnabled ? 'YES' : 'NO',
        d.emergencyEnabled ? 'YES' : 'NO',
        d.admissionEnabled ? 'YES' : 'NO',
        d.pharmacyRelated ? 'YES' : 'NO',
        d.doctorCount,
        d.staffCount,
        d.serviceCount,
        d.wardCount,
        escape(d.status),
        escape(d.updatedBy),
        escape(d.updatedAt),
      ].join(',');
    });

    const csvContent = `${headers}\n${rows.join('\n')}\n`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}

// Synchronous print/legacy readers must never retain a previous session.
onSessionReset(() => {
  cachedDepartments = [];
});
