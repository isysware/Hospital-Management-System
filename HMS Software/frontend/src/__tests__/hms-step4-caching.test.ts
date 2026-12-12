/* STEP 4 REGRESSION TESTS — Billing, Finance, Reports & Polling Optimization Framework: TanStack Query v5 (@tanstack/react-query) Tests 19-24 covering Step 4: Billing, Finance, Reports, Settlements & Cache Safety. */

import { QueryClient } from '@tanstack/react-query';
import { queryKeys, queryInvalidation } from '../queryClient';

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

export async function runStep4Suite() {
  console.log('=== HMS STEP 4 REGRESSION TESTS — Billing, Finance, Reports & Polling ===');

  const qc = createTestQueryClient();
  try {
  qc.clear();

  // ── Test 19: Invoices List & Filter Isolation ─────────────────────────────
  console.log('[Test 19] Invoices List & Filter-Aware Key Isolation');
  const allInvoicesKey = JSON.stringify(queryKeys.invoices.list({}));
  const unpaidInvoicesKey = JSON.stringify(queryKeys.invoices.list({ status: 'UNPAID' }));
  const discountedInvoicesKey = JSON.stringify(queryKeys.invoices.list({ hasDiscount: true }));
  const outstandingInvoicesKey = JSON.stringify(queryKeys.invoices.list({ hasOutstandingBalance: true }));

  assert(allInvoicesKey !== unpaidInvoicesKey, 'All vs Unpaid invoice keys must differ');
  assert(unpaidInvoicesKey !== discountedInvoicesKey, 'Unpaid vs Discounted invoice keys must differ');
  assert(discountedInvoicesKey !== outstandingInvoicesKey, 'Discounted vs Outstanding keys must differ');

  // Seed sample data under different filters
  qc.setQueryData(queryKeys.invoices.list({}), [{ id: 'inv-1', invoiceNumber: 'INV-001' }]);
  qc.setQueryData(queryKeys.invoices.list({ status: 'UNPAID' }), [{ id: 'inv-2', invoiceNumber: 'INV-002' }]);

  // Invalidate invoices.all() — must invalidate all filtered lists
  await qc.invalidateQueries({ queryKey: queryKeys.invoices.all() });
  assert(qc.getQueryState(queryKeys.invoices.list({}))?.isInvalidated === true, 'All invoices invalidated by invoices.all()');
  assert(qc.getQueryState(queryKeys.invoices.list({ status: 'UNPAID' }))?.isInvalidated === true, 'Unpaid invoices invalidated by invoices.all()');
  console.log('✔ Test 19 Passed: Invoices filter-aware keys and bulk invalidation verified.');

  // ── Test 20: Invoice Detail Caching & Payment Mutation Invalidation ──────
  console.log('[Test 20] Invoice Detail Caching & Mutation Invalidation Cascade');
  const fakeDetail = { id: 'inv-1', invoiceNumber: 'INV-001', total: 5000, paidTotal: 0, balanceDue: 5000, lines: [], receipts: [] };
  qc.setQueryData(queryKeys.invoices.detail('inv-1'), fakeDetail);
  assert(qc.getQueryData(queryKeys.invoices.detail('inv-1')) !== undefined, 'Invoice detail cached');

  // Seed dependent caches (dashboard and reports)
  qc.setQueryData(queryKeys.invoices.list({}), [{ id: 'inv-1', invoiceNumber: 'INV-001' }]);
  qc.setQueryData(queryKeys.dashboard.superAdmin('today'), { periodLabel: 'Today' });
  qc.setQueryData(queryKeys.reports.financial('income-expense-ledger', { preset: 'today' }), { totalRecords: 10 });

  // Simulate payment / refund mutation cascade
  await Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.invoices.detail('inv-1') }),
    qc.invalidateQueries({ queryKey: queryKeys.invoices.all() }),
    qc.invalidateQueries({ queryKey: queryKeys.dashboard.all() }),
    qc.invalidateQueries({ queryKey: queryKeys.reports.all() }),
  ]);

  assert(qc.getQueryState(queryKeys.invoices.detail('inv-1'))?.isInvalidated === true, 'Invoice detail invalidated on payment');
  assert(qc.getQueryState(queryKeys.invoices.list({}))?.isInvalidated === true, 'Invoice list invalidated on payment');
  assert(qc.getQueryState(queryKeys.dashboard.superAdmin('today'))?.isInvalidated === true, 'Dashboard invalidated on payment');
  assert(qc.getQueryState(queryKeys.reports.financial('income-expense-ledger', { preset: 'today' }))?.isInvalidated === true, 'Reports invalidated on payment');
  console.log('✔ Test 20 Passed: Payment/refund invalidation cascade verified.');

  // ── Test 21: Financial Reports Filter Isolation & Caching ─────────────────
  console.log('[Test 21] Financial Reports Parameter Isolation & Instant Revisit');
  const reportKeyToday = JSON.stringify(queryKeys.reports.financial('operating-profit', { preset: 'today' }));
  const reportKeyMonth = JSON.stringify(queryKeys.reports.financial('operating-profit', { preset: 'this_month' }));
  const reportKeyCustom = JSON.stringify(queryKeys.reports.financial('operating-profit', { preset: 'custom', fromDate: '2026-11-01', toDate: '2026-11-29' }));

  assert(reportKeyToday !== reportKeyMonth, 'Today vs Month report keys must differ');
  assert(reportKeyToday !== reportKeyCustom, 'Today vs Custom report keys must differ');

  // Seed report cache and verify instant retrieval
  const fakeReport = { periodLabel: 'Today', rows: [{ key: 'rev', item: 'Revenue', amount: 50000 }] };
  qc.setQueryData(queryKeys.reports.financial('operating-profit', { preset: 'today' }), fakeReport);

  const start = performance.now();
  const cachedReport = qc.getQueryData(queryKeys.reports.financial('operating-profit', { preset: 'today' }));
  const duration = performance.now() - start;

  assert(cachedReport !== undefined, 'Cached report retrieved successfully');
  assert(duration < 5, `Instant report cache hit took ${duration.toFixed(2)}ms (<5ms threshold)`);
  console.log(`✔ Test 21 Passed: Financial report cached and served in ${duration.toFixed(2)}ms with strict parameter isolation.`);

  // ── Test 22: Admission Billing & Ledger Invalidation ──────────────────────
  console.log('[Test 22] Admission Billing & Ledger Invalidation');
  const admissionId = 'adm-test-101';
  qc.setQueryData(['admission-billing', admissionId, 'statement'], { admissionId, consolidated: { total: 10000 } });
  qc.setQueryData(['admission-billing', admissionId, 'ledger', 'live'], { summary: { totalBilled: 10000 } });
  qc.setQueryData(['admission-billing', 'records'], [{ id: admissionId, admissionNumber: 'A-101' }]);

  assert(qc.getQueryData(['admission-billing', admissionId, 'statement']) !== undefined, 'Admission statement cached');
  assert(qc.getQueryData(['admission-billing', admissionId, 'ledger', 'live']) !== undefined, 'Admission ledger cached');
  assert(qc.getQueryData(['admission-billing', 'records']) !== undefined, 'Admission records cached');

  // Simulate collectAdmissionPayment invalidation
  await Promise.all([
    qc.invalidateQueries({ queryKey: ['admission-billing', admissionId] }),
    qc.invalidateQueries({ queryKey: queryKeys.admissions.detail(admissionId) }),
    qc.invalidateQueries({ queryKey: queryKeys.invoices.all() }),
    qc.invalidateQueries({ queryKey: queryKeys.dashboard.all() }),
    qc.invalidateQueries({ queryKey: queryKeys.reports.all() }),
  ]);

  assert(qc.getQueryState(['admission-billing', admissionId, 'statement'])?.isInvalidated === true, 'Admission statement invalidated');
  assert(qc.getQueryState(['admission-billing', admissionId, 'ledger', 'live'])?.isInvalidated === true, 'Admission ledger invalidated');
  console.log('✔ Test 22 Passed: Admission billing & ledger invalidation verified.');

  // ── Test 23: Pharmacy Settlements Caching & Release Invalidation ──────────
  console.log('[Test 23] Pharmacy Settlements Caching & Release Invalidation');
  const fakeSettlements = [{ id: 'set-1', settlementNumber: 'SET-001', remainingAmount: 5000, status: 'REQUESTED' }];
  qc.setQueryData(queryKeys.pharmacyBridge.settlements(), fakeSettlements);
  assert(qc.getQueryData(queryKeys.pharmacyBridge.settlements()) !== undefined, 'Pharmacy settlements cached');

  // Invalidate upon settlement release
  await Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.pharmacyBridge.all() }),
    qc.invalidateQueries({ queryKey: queryKeys.dashboard.all() }),
    qc.invalidateQueries({ queryKey: queryKeys.reports.all() }),
  ]);

  assert(qc.getQueryState(queryKeys.pharmacyBridge.settlements())?.isInvalidated === true, 'Pharmacy settlements invalidated on release');
  console.log('✔ Test 23 Passed: Pharmacy settlements cache and release invalidation verified.');

  // ── Test 24: Cash Balance Isolation & Session Purge ───────────────────────
  console.log('[Test 24] Cash Balance User Isolation & Session Purge');
  const cashier1Balance = { cashInDrawer: 15000, unsettledAmount: 15000 };
  const cashier2Balance = { cashInDrawer: 8000, unsettledAmount: 8000 };

  qc.setQueryData(queryKeys.cash.balance('cashier-1', '2026-11-29'), cashier1Balance);
  qc.setQueryData(queryKeys.cash.balance('cashier-2', '2026-11-29'), cashier2Balance);

  const c1Key = JSON.stringify(queryKeys.cash.balance('cashier-1', '2026-11-29'));
  const c2Key = JSON.stringify(queryKeys.cash.balance('cashier-2', '2026-11-29'));
  assert(c1Key !== c2Key, 'Cashier 1 and Cashier 2 must have separate cash balance cache keys');

  // Purge all data (simulates user logout)
  qc.clear();
  assert(qc.getQueryData(queryKeys.cash.balance('cashier-1', '2026-11-29')) === undefined, 'Cashier 1 balance cleared on logout');
  assert(qc.getQueryData(queryKeys.cash.balance('cashier-2', '2026-11-29')) === undefined, 'Cashier 2 balance cleared on logout');
  assert(qc.getQueryData(queryKeys.invoices.list({})) === undefined, 'Invoices cache cleared on logout');
  assert(qc.getQueryData(queryKeys.pharmacyBridge.settlements()) === undefined, 'Settlements cache cleared on logout');
  console.log('✔ Test 24 Passed: Cashier balance isolation and 100% session purge verified.');

  console.log('\n>>> ALL STEP 4 TESTS (19-24) PASSED CLEANLY (100%) <<<');
  } finally { qc.clear(); }
}

if (process.argv[1]?.includes('hms-step4-caching.test')) {
  runStep4Suite().catch((err) => {
    console.error('\nFAILED STEP 4 TEST SUITE:', err);
    process.exitCode = 1;
  });
}
