/* STEP 3 REGRESSION TESTS — Dashboard, Admissions, Patients & Inventory Caching Framework: TanStack Query v5 (@tanstack/react-query) Tests 13-18 covering Step 3: Dashboard & Operational Modules caching. */

import { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../queryClient';

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30 * 1000,
        gcTime: 30 * 60 * 1000,
        refetchOnWindowFocus: false,
        retry: 0,
      },
      mutations: { retry: 0 },
    },
  });
}

function assert(condition: boolean, msg: string) {
  if (!condition) throw new Error(`ASSERTION FAILED: ${msg}`);
}

export async function runStep3Suite() {
  console.log('=== HMS STEP 3 REGRESSION TESTS — Dashboard & Operational Caching ===');

  const qc = createTestQueryClient();
  try {
  qc.clear();

  // ── Test 13: Dashboard Query Key Isolation by Preset ──────────────────────
  console.log('[Test 13] Dashboard Query Key Isolation by Preset');
  const keyToday = JSON.stringify(queryKeys.dashboard.superAdmin('today'));
  const keyWeek = JSON.stringify(queryKeys.dashboard.superAdmin('this_week'));
  const keyCustom = JSON.stringify(queryKeys.dashboard.superAdmin('custom', '2026-11-01', '2026-11-30'));
  assert(keyToday !== keyWeek, 'today vs this_week keys must differ');
  assert(keyToday !== keyCustom, 'today vs custom keys must differ');
  assert(keyWeek !== keyCustom, 'this_week vs custom keys must differ');
  const keyObj = queryKeys.dashboard.superAdmin('today');
  assert(keyObj[4] === 'dashboard', 'dashboard key prefix [0] must be "dashboard"');
  assert(keyObj[5] === 'super-admin', 'dashboard key prefix [1] must be "super-admin"');
  console.log('✔ Test 13 Passed: Dashboard preset key isolation verified.');

  // ── Test 14: Dashboard.all() Invalidation Covers All Role Dashboards ──────
  console.log('[Test 14] Dashboard.all() Invalidation Pattern');
  qc.setQueryData(queryKeys.dashboard.superAdmin('today'), { periodLabel: 'Today', kpis: [] });
  qc.setQueryData(queryKeys.dashboard.frontDesk('2026-11-29', 'user-1'), { todayInvoicesCount: 5 });
  assert(qc.getQueryData(queryKeys.dashboard.superAdmin('today')) !== undefined, 'Super admin dashboard seeded');
  assert(qc.getQueryData(queryKeys.dashboard.frontDesk('2026-11-29', 'user-1')) !== undefined, 'Front desk dashboard seeded');
  await qc.invalidateQueries({ queryKey: queryKeys.dashboard.all() });
  const superAdminState = qc.getQueryState(queryKeys.dashboard.superAdmin('today'));
  const frontDeskState = qc.getQueryState(queryKeys.dashboard.frontDesk('2026-11-29', 'user-1'));
  assert(superAdminState?.isInvalidated === true, 'Super admin dashboard invalidated by dashboard.all()');
  assert(frontDeskState?.isInvalidated === true, 'Front desk dashboard invalidated by dashboard.all()');
  console.log('✔ Test 14 Passed: dashboard.all() invalidation covers all role dashboards.');

  // ── Test 15: Admissions List Cache & Filter Isolation ─────────────────────
  console.log('[Test 15] Admissions List Cache & Filter Isolation');
  const allAdmissions = [{ id: 'adm-1', admissionNumber: 'A001', status: 'ACTIVE' }];
  const activeAdmissions = [{ id: 'adm-1', admissionNumber: 'A001', status: 'ACTIVE' }];
  qc.setQueryData(queryKeys.admissions.list({}), allAdmissions);
  qc.setQueryData(queryKeys.admissions.list({ status: 'ACTIVE' }), activeAdmissions);
  assert(qc.getQueryData(queryKeys.admissions.list({})) !== undefined, 'All admissions cached');
  assert(qc.getQueryData(queryKeys.admissions.list({ status: 'ACTIVE' })) !== undefined, 'Active admissions cached');
  const listAllKey = JSON.stringify(queryKeys.admissions.list({}));
  const listActiveKey = JSON.stringify(queryKeys.admissions.list({ status: 'ACTIVE' }));
  assert(listAllKey !== listActiveKey, 'All vs Active admissions lists have different cache keys');
  console.log('✔ Test 15 Passed: Admissions list filter-aware cache isolation verified.');

  // ── Test 16: Admission Detail Caching & admissions.all() Invalidation ─────
  console.log('[Test 16] Admission Detail Caching & Bulk Invalidation');
  const fakeDetail = { id: 'adm-1', invoices: [], clearances: [] };
  qc.setQueryData(queryKeys.admissions.detail('adm-1'), fakeDetail);
  assert(qc.getQueryData(queryKeys.admissions.detail('adm-1')) !== undefined, 'Admission detail cached');
  await qc.invalidateQueries({ queryKey: queryKeys.admissions.all() });
  const listState = qc.getQueryState(queryKeys.admissions.list({}));
  const detailState = qc.getQueryState(queryKeys.admissions.detail('adm-1'));
  assert(listState?.isInvalidated === true, 'Admissions list invalidated by admissions.all()');
  assert(detailState?.isInvalidated === true, 'Admission detail invalidated by admissions.all()');
  console.log('✔ Test 16 Passed: Admission detail cache & bulk invalidation verified.');

  // ── Test 17: Patient Registry Cache Seed & Invalidation ───────────────────
  console.log('[Test 17] Patient Registry Cache Seed & Invalidation');
  const fakePatients = [{ id: 'pat-1', mrNumber: 'MR-000001', fullName: 'Ali Khan' }];
  qc.setQueryData(queryKeys.patients.all(), fakePatients);
  assert(qc.getQueryData(queryKeys.patients.all()) !== undefined, 'Patient registry cached');
  await qc.invalidateQueries({ queryKey: queryKeys.patients.all() });
  const patState = qc.getQueryState(queryKeys.patients.all());
  assert(patState?.isInvalidated === true, 'Patient registry cache invalidated');
  console.log('✔ Test 17 Passed: Patient registry cache seed & invalidation verified.');

  // ── Test 18: Inventory Stock Items, Suppliers & Ledger Cache + Invalidation ─
  console.log('[Test 18] Inventory Cache & Mutation Invalidation');
  const fakeStockItems = [{ id: 'item-1', name: 'Paracetamol', currentStock: 100 }];
  const fakeSuppliers = [{ id: 'sup-1', name: 'MedCo', isActive: true }];
  qc.setQueryData(queryKeys.inventory.stockItems(), fakeStockItems);
  qc.setQueryData(queryKeys.inventory.suppliers(), fakeSuppliers);
  qc.setQueryData(queryKeys.inventory.supplierLedger('sup-1'), [{ id: 'txn-1' }]);
  assert(qc.getQueryData(queryKeys.inventory.stockItems()) !== undefined, 'Stock items cached');
  assert(qc.getQueryData(queryKeys.inventory.suppliers()) !== undefined, 'Suppliers cached');
  assert(qc.getQueryData(queryKeys.inventory.supplierLedger('sup-1')) !== undefined, 'Supplier ledger cached');
  // Invalidate entire inventory subtree (simulates createPurchase / createAdjustment)
  await qc.invalidateQueries({ queryKey: queryKeys.inventory.all() });
  const stockState = qc.getQueryState(queryKeys.inventory.stockItems());
  const suppState = qc.getQueryState(queryKeys.inventory.suppliers());
  const ledgerState = qc.getQueryState(queryKeys.inventory.supplierLedger('sup-1'));
  assert(stockState?.isInvalidated === true, 'Stock items invalidated by inventory.all()');
  assert(suppState?.isInvalidated === true, 'Suppliers invalidated by inventory.all()');
  assert(ledgerState?.isInvalidated === true, 'Supplier ledger invalidated by inventory.all()');
  console.log('✔ Test 18 Passed: Inventory stock items, suppliers & ledger cache + invalidation verified.');

  console.log('\n>>> ALL STEP 3 TESTS (13-18) PASSED CLEANLY (100%) <<<');
  } finally { qc.clear(); }
}

if (process.argv[1]?.includes('hms-step3-caching.test')) {
  runStep3Suite().catch((err) => {
    console.error('\nFAILED STEP 3 TEST SUITE:', err);
    process.exitCode = 1;
  });
}
