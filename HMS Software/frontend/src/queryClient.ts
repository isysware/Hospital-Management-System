import { scopedKey, onSessionReset } from './sessionScope';
import { QueryClient } from '@tanstack/react-query';

/* Global Singleton TanStack Query Client for Hospital Management System (HMS) Configured for instant warm navigation, request deduplication, memory safety, and zero-retry financial and clinical transactional safety. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000, // 30 seconds default freshness for general queries
      gcTime: 30 * 60 * 1000, // 30 minutes in-memory retention for SWR cache hits
      refetchOnWindowFocus: false, // Prevents disrupting hospital staff during active data entry
      refetchOnReconnect: true,
      retry: 1, // Single retry on transient network failures for queries
    },
    mutations: {
      retry: 0, // Strict zero-retry policy to prevent duplicate financial or admission transactions
    },
  },
});

/* Canonical Type-Safe Query Keys Factory for HMS Software Guarantees consistent naming, parameter scoping, and multi-user/portal isolation. */
export { scopedKey } from './sessionScope';

onSessionReset(() => { void queryClient.cancelQueries(); queryClient.clear(); });

export const queryKeys = {
  // 1. Core Hospital Setup & Reference Data
  publicHospitalProfile: () => ['public', 'hospital-profile'] as const,
  hospitalProfile: () => scopedKey(['setup', 'hospital-profile'] as const),
  floors: () => scopedKey(['setup', 'floors'] as const),
  departments: {
    all: () => scopedKey(['setup', 'departments'] as const),
    detail: (id: string) => scopedKey(['setup', 'departments', id] as const),
  },
  services: {
    all: () => scopedKey(['setup', 'services'] as const),
    list: (filters?: Record<string, any>) => scopedKey(['setup', 'services', 'list', filters || {}] as const),
    detail: (id: string) => scopedKey(['setup', 'services', id] as const),
  },
  wards: {
    all: () => scopedKey(['setup', 'wards'] as const),
    hierarchy: () => scopedKey(['setup', 'wards', 'hierarchy'] as const),
    detail: (id: string) => scopedKey(['setup', 'wards', id] as const),
  },
  staff: {
    all: () => scopedKey(['staff'] as const),
    list: (filters?: Record<string, any>) => scopedKey(['staff', 'list', filters || {}] as const),
    doctors: () => scopedKey(['staff', 'doctors'] as const),
    detail: (id: string) => scopedKey(['staff', id] as const),
  },
  panels: {
    all: () => scopedKey(['panels'] as const),
    detail: (id: string) => scopedKey(['panels', id] as const),
  },
  shifts: {
    all: () => scopedKey(['shifts'] as const),
  },
  outsourcedProviders: {
    all: () => scopedKey(['outsourced-providers'] as const),
  },
  adminUsers: () => scopedKey(['setup', 'admin-users'] as const),

  // 2. Notifications & User Heartbeat (Isolated by Portal & User)
  notifications: {
    all: () => scopedKey(['notifications'] as const),
    list: (portal: string, userId?: string) => scopedKey(['notifications', portal, userId || 'anonymous'] as const),
    unreadCount: (portal: string, userId?: string) => scopedKey(['notifications', 'unread', portal, userId || 'anonymous'] as const),
  },

  // 3. Role-Based Dashboards
  dashboard: {
    all: () => scopedKey(['dashboard'] as const),
    superAdmin: (preset: string, fromDate?: string, toDate?: string, shiftId?: string) => scopedKey(['dashboard', 'super-admin', { preset, fromDate, toDate, shiftId }] as const),
    admin: (preset: string) => scopedKey(['dashboard', 'admin', preset] as const),
    frontDesk: (date: string, userId: string) => scopedKey(['dashboard', 'front-desk', date, userId] as const),
    admission: () => scopedKey(['dashboard', 'admission'] as const),
    inventory: () => scopedKey(['dashboard', 'inventory'] as const),
  },

  // 4. Patient Registry & Intake
  patients: {
    all: () => scopedKey(['patients'] as const),
    list: (params?: Record<string, any>) => scopedKey(['patients', 'list', params || {}] as const),
    detail: (id: string) => scopedKey(['patients', id] as const),
    encounters: (patientId: string) => scopedKey(['patients', patientId, 'encounters'] as const),
  },

  // 5. Billing, Cash & Invoices
  invoices: {
    all: () => scopedKey(['invoices'] as const),
    list: (filters?: Record<string, any>) => scopedKey(['invoices', 'list', filters || {}] as const),
    detail: (id: string) => scopedKey(['invoices', 'detail', id] as const),
    pendingDischarge: () => scopedKey(['invoices', 'pending-discharge'] as const),
  },
  cash: {
    balance: (userId: string, date?: string) => scopedKey(['cash', 'balance', userId, date || 'today'] as const),
    settlements: (userId?: string) => scopedKey(['cash', 'settlements', userId || 'all'] as const),
  },

  // 6. Admissions & Inpatient Management
  admissions: {
    all: () => scopedKey(['admissions'] as const),
    list: (filters?: Record<string, any>) => scopedKey(['admissions', 'list', filters || {}] as const),
    active: () => scopedKey(['admissions', 'active'] as const),
    planned: () => scopedKey(['admissions', 'planned'] as const),
    detail: (id: string) => scopedKey(['admissions', 'detail', id] as const),
    services: (admissionId: string) => scopedKey(['admissions', admissionId, 'services'] as const),
    bedBoard: () => scopedKey(['admissions', 'bed-board'] as const),
  },

  // 7. Pharmacy Integration & Settlements
  pharmacyBridge: {
    all: () => scopedKey(['pharmacy-bridge'] as const),
    requests: (filters?: Record<string, any>) => scopedKey(['pharmacy-bridge', 'requests', filters || {}] as const),
    settlements: (status?: string) => scopedKey(['pharmacy-bridge', 'settlements', status || 'ALL'] as const),
  },

  // 8. Management Reporting & Finance
  reports: {
    all: () => scopedKey(['reports'] as const),
    financial: (type: string, params: Record<string, any>) => scopedKey(['reports', 'financial', type, params] as const),
    incomeExpense: (params: Record<string, any>) => scopedKey(['reports', 'income-expense', params] as const),
    operatingProfit: (params: Record<string, any>) => scopedKey(['reports', 'operating-profit', params] as const),
  },

  // 9. Inventory & Suppliers
  inventory: {
    all: () => scopedKey(['inventory'] as const),
    stockItems: (category?: string) => scopedKey(['inventory', 'stock-items', category || 'all'] as const),
    suppliers: () => scopedKey(['inventory', 'suppliers'] as const),
    supplierLedger: (supplierId: string) => scopedKey(['inventory', 'suppliers', supplierId, 'ledger'] as const),
    expenses: (params?: Record<string, any>) => scopedKey(['inventory', 'expenses', params || {}] as const),
  },
};

/* Common Invalidation Utilities */
export const queryInvalidation = {
  /** Purges 100% of cached data on logout or session expiration */
  clearAll: () => {
    queryClient.clear();
  },
  /** Invalidates master setup data */
  referenceData: () => {
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.departments.all() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.services.all() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.wards.all() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.staff.all() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.panels.all() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.shifts.all() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.outsourcedProviders.all() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.floors() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.hospitalProfile() }),
    ]);
  },
  departments: () => queryClient.invalidateQueries({ queryKey: queryKeys.departments.all() }),
  services: () => queryClient.invalidateQueries({ queryKey: queryKeys.services.all() }),
  wards: () => queryClient.invalidateQueries({ queryKey: queryKeys.wards.all() }),
  staff: () => queryClient.invalidateQueries({ queryKey: queryKeys.staff.all() }),
  adminUsers: () => queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers() }),
  panels: () => queryClient.invalidateQueries({ queryKey: queryKeys.panels.all() }),
  shifts: () => queryClient.invalidateQueries({ queryKey: queryKeys.shifts.all() }),
  outsourcedProviders: () => queryClient.invalidateQueries({ queryKey: queryKeys.outsourcedProviders.all() }),
  /** Invalidates hospital invoices and dependent dashboard counters */
  invoices: (userId?: string) => {
    const promises: Promise<void>[] = [
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all() }),
    ];
    if (userId) {
      promises.push(queryClient.invalidateQueries({ queryKey: queryKeys.cash.balance(userId) }));
    }
    return Promise.all(promises);
  },
  /** Invalidates admissions and bed board */
  admissions: () => {
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.admissions.all() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.wards.hierarchy() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all() }),
    ]);
  },
};
