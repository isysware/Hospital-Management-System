/* HMS FRONTEND PERFORMANCE OPTIMIZATION — COMPLETE MASTER REGRESSION RUNNER Framework: TanStack Query v5 (@tanstack/react-query) Executes all 30 tests across Step 1, 2, 3, 4, and 5 in a single unified process. */

import { runHmsRegressionSuite } from './hms-query-caching.test';
import { runStep3Suite } from './hms-step3-caching.test';
import { runStep4Suite } from './hms-step4-caching.test';
import { runStep5FinalAuditSuite } from './hms-step5-final-audit.test';

async function runMasterSuite() {
  const suiteStart = performance.now();
  console.log('================================================================');
  console.log('  CH SHARIF & SAEED HOSPITAL MANAGEMENT SYSTEM (HMS)');
  console.log('  FRONTEND PERFORMANCE OPTIMIZATION — COMPLETE MASTER SUITE');
  console.log('  Verification of Steps 1 through 5 (Tests 1–30)');
  console.log('================================================================\n');

  console.log('>>> [PHASE 1] Executing Step 1 & 2 Foundation & Reference Data Tests (1–12)...');
  await runHmsRegressionSuite();

  console.log('\n>>> [PHASE 2] Executing Step 3 Dashboards & Operational Tests (13–18)...');
  await runStep3Suite();

  console.log('\n>>> [PHASE 3] Executing Step 4 Billing, Finance, Reports & Polling Tests (19–24)...');
  await runStep4Suite();

  console.log('\n>>> [PHASE 4] Executing Step 5 Synthetic Contract, Concurrency & Security Tests (25–30)...');
  await runStep5FinalAuditSuite();

  const totalTime = performance.now() - suiteStart;
  console.log('\n================================================================');
  console.log(`  >>> ALL 30 SYNTHETIC CONTRACT TESTS PASSED <<<`);
  console.log(`  Total Execution Time: ${totalTime.toFixed(2)}ms`);
  console.log('  Step 1: Foundation, Lifecycle & Pilot Services       [PASS]');
  console.log('  Step 2: Reference Data Caching & Fast Nav            [PASS]');
  console.log('  Step 3: Dashboards & Core Operational Modules        [PASS]');
  console.log('  Step 4: Billing, Finance, Reports & Polling Guard   [PASS]');
  console.log('  Step 5: Synthetic Contracts (not browser validation)   [PASS]');
  console.log('================================================================\n');
}

runMasterSuite().catch((err) => {
  console.error('\n>>> MASTER REGRESSION SUITE FAILED:', err);
  process.exitCode = 1;
});
