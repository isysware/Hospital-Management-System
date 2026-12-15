# HMS Pre-Deployment Audit

**Audit date:** 15 December 2026
**Scope:** `HMS Software` only. Pharmacy source and database were not modified.
**Mode:** Strict read-only audit. No source code, database rows, migration history, VPS or ZIP archive was changed by this audit.

## Executive decision

**NO-GO for production deployment at this moment.**

The local Prisma schema and six new 15-Dec IPD migrations are internally aligned, the doctor-wise token unit suite passes, and both frontend/backend TypeScript checks pass. Production cannot yet be approved because the VPS migration state is unverified, the working tree contains uncommitted backend/IPD changes, the production frontend bundle still contains a localhost fallback literal, backend lint is failing, and the relevant IPD test suites are not fully green.

There is no reliable local deployment tag or exported production commit for 14-Dec. The latest dated commit before the 15-Dec work is `70acdbe` (14-Dec 20:06), while the repository HEAD is `728ce56` (15-Dec 17:20). Therefore the exact delta from the live VPS remains **REQUIRES VPS VERIFICATION**.

## 1. Changes since the last evidenced 14-Dec commit

### Committed 15-Dec changes

`29b298c` — Super Admin dashboard and management reporting:

- Added/expanded Super Admin dashboard aggregation and dashboard UI.
- Added management reports for income/expense, operating profit and detailed expenses.
- Added doctor/shift-aware report query schemas and filtering in management/reporting services.
- Updated invoice projection and report data mapping.

`728ce56` — IPD admission shift tracking and admission reports:

- Added nullable `AdmissionRecord.admissionShiftId`, relation to master `Shift`, and index.
- Captured the active master shift during IPD admission creation.
- Added/expanded IPD admission reporting and filter options.
- Added doctor/shift filters to relevant admission reporting queries and UI.
- Updated Front Desk invoice filtering to include doctor/shift dimensions where the invoice, appointment or admission provides them.

### Existing 14-Dec feature commits found

The repository also contains 14-Dec commits for Front Desk billing/invoicing/reporting, API bundle work, invoice UI, overview sales summary and the queue-token test work (`a8bccc8`, `d1ffe02`, `70acdbe`). These are already ancestors of HEAD; they are not new changes after `70acdbe`.

### Uncommitted local changes present before/at audit start

The working tree is dirty. The uncommitted backend work includes:

- `admission.service.ts`: timestamp-based daily ward and room/bed accommodation billing, line-quantity aggregation, exact ward/room descriptions, and scheduler changes.
- `schema.prisma`: daily accommodation log relation/uniqueness changes and `billingDueAt`.
- `app.ts`: direct timestamp-based IPD room-charge cron invocation.
- `admissionBilling.service.ts`: latest accommodation log display through the plural log relation.
- `.env.example`, generated `api/index.js`, and `tsconfig.tsbuildinfo`.
- New migrations `202612150002` through `202612150006`.

These changes are not part of a clean committed deployment baseline and must be reviewed/committed before packaging.

## 2. Doctor-wise token permanent-fix audit

### Source-level result: implementation is present and structurally correct

`backend/src/shared/idGenerator.ts` currently:

- Normalizes only OPD, Observation and Emergency/ER; IPD does not receive queue tokens.
- Resolves the active master shift and hospital business date.
- Keys the counter by encounter type, stable shift code, business date and doctor staff ID.
- Reconciles the counter against the maximum immutable historical invoice sequence before allocating.
- Uses a PostgreSQL transaction-scoped advisory lock with the same transaction that creates the invoice.
- Uses `Math.max(current counter, historical maximum) + 1`, so a missing/lagging counter cannot return to a lower value. Historical `007` therefore allocates `008`.
- Retries bounded `P2002`/`P2034` transaction conflicts.

The Prisma schema has:

- `ShiftQueueSequence.doctorStaffId`.
- Compound uniqueness for encounter type, shift code, business date and doctor.
- Hospital invoice uniqueness allowing the same sequence for different doctors in the same encounter/shift/date scope.
- Reconciliation index on invoice token history.

Appointment check-in is protected by `withQueueTokenTransaction`. If an invoice already exists, it reuses the immutable invoice token; it does not allocate another token. If no invoice exists, it allocates once inside the transaction.

### Automated result

`tests/queueTokenSystem.test.ts`: **13/13 passed**.

Covered cases include:

- OPD/OBS/ER separation.
- Doctor-specific counters.
- Historical maximum `7` producing `8`.
- A lagging counter never decreasing below history.
- Shift and business-date boundaries.
- Stable shift identity changes.
- Refusal of unsafe fallback allocation.
- 20 concurrent mocked registrations producing unique sequences.
- Existing historical token immutability.

The database rollback-only QA test was not executed because this audit prohibited database writes, even temporary transaction writes. VPS indexes and generated-client alignment remain **REQUIRES VPS VERIFICATION**.

## 3. Prisma migration audit

Local result: `82 migrations found`; `prisma migrate status` reports **Database schema is up to date** against the local PostgreSQL database. `prisma validate` passed and `prisma generate` was run successfully earlier in the local verification cycle. This does not prove the VPS state.

| Migration name | Purpose | Local status | Production requirement |
|---|---|---|---|
| `202612050001_shift_wise_token_numbering` | Shift/date token counter foundation | Present in local history; production was manually applied per supplied history | VPS verification required; do not reapply blindly |
| `202612050002_master_shift_token_numbering` | Master-shift token identity/index changes | Present in local history; production was manually applied per supplied history | VPS verification required; do not reapply blindly |
| `202612120001_doctor_wise_token_numbering` | Adds doctor dimension to token counters and replaces old indexes | Present locally; production was manually applied per supplied history | VPS verification required; confirm both indexes and generated client |
| `202612120002_doctor_wise_invoice_token_uniqueness` | Allows same sequence for different doctors | Present locally; production was manually applied per supplied history | VPS verification required; confirm constraint/index |
| `202612140001_queue_history_reconciliation_index` | Historical invoice lookup index for counter reconciliation | Present locally; production status unknown | **REQUIRES VPS VERIFICATION** |
| `202612150001_ipd_admission_intake_shift` | Adds nullable admission shift FK and index | Present locally and applied locally | Verify column, FK and index on VPS before applying/marking |
| `202612150002_daily_ward_accommodation_charge` | Replaces admission/date uniqueness with admission/date/charge-type uniqueness | Present locally and applied locally | Verify legacy constraint/index first; required for Ward + Room on same date |
| `202612150003_accommodation_billing_due_at` | Adds nullable exact-cycle due timestamp | Present locally and applied locally | Verify column on VPS; additive migration |
| `202612150004_allow_daily_ward_charge_type` | Allows `WARD_DAILY` alongside `ROOM_BED_DAILY` | Present locally and applied locally | Verify current check constraint before applying |
| `202612150005_drop_legacy_room_charge_unique_index` | Removes legacy admission/date unique index left outside the new composite key | Present locally and applied locally | Verify index name and duplicate data before applying |
| `202612150006_allow_multiple_daily_logs_per_invoice_line` | Allows multiple daily logs to aggregate into one invoice line quantity | Present locally and applied locally | Verify/drop old invoice-line unique index before applying |

### Migration safety finding

Do **not** use the old runbook instruction to blindly run `prisma db push`, and do not run `prisma migrate deploy` without first inspecting the VPS migration table and actual indexes. Migration `202612150001` has an `ADD CONSTRAINT` without `IF NOT EXISTS`; a manually-created production FK could make it fail if history is drifted. The other IPD migrations also assume the expected legacy table/constraint names. Production application must be a controlled, evidence-based migration procedure.

No production migration, `migrate resolve`, `db push`, or VPS command was run.

## 4. API and frontend changes

Relevant mounted API areas verified in source:

- `/api/v1/reports/dashboard/super-admin`
- `/api/v1/reports/frontdesk-billing`
- `/api/v1/reports/frontdesk/*`
- `/api/v1/reports/admission/*`
- `/api/v1/reports/management/income-expense-ledger`
- `/api/v1/reports/management/operating-profit`
- `/api/v1/reports/management/detailed-expenses`
- `/api/v1/reports/management/filter-options`
- `/api/v1/invoices` list/detail paths with doctor/shift filtering.
- `/api/v1/admissions` list/create/check-in and admission report paths with admission shift support.
- `/api/cron/ipd-room-charges` for timestamp-based accommodation billing.

Frontend changes are in dashboard, Super Admin reports, Front Desk invoice/reporting, and IPD admission/reporting screens. No frontend source files are uncommitted in the current working tree.

## 5. Build, schema and test results

| Check | Result | Evidence/notes |
|---|---|---|
| Frontend TypeScript/lint command | PASS | `npm run lint` / `tsc --noEmit` exited 0 |
| Frontend production build | PASS | Vite build completed; existing dynamic-import and large-chunk warnings remain |
| Backend typecheck | PASS | `npm run typecheck` exited 0 |
| Backend production build | PASS in clean local run | Build script runs `prisma generate`, cleans `dist`, runs `tsc`, `tsc-alias`, then bundles `api/index.js`; a later concurrent run can hit Windows Prisma engine file-lock if the backend is running |
| Prisma schema validation | PASS | `prisma validate` |
| Prisma client generation | PASS | `prisma generate` |
| Local migration status | PASS | 82 migrations; local database up to date |
| Backend lint | FAIL | 2 errors: empty block in `src/db/client.ts`; namespace syntax in `src/middleware/authenticate.ts`; 182 warnings |
| Queue token unit suite | PASS | 13/13 |
| Admission room/fulfillment suite | FAIL | 14/19 passed; 5 fixture/expectation failures, including old API-call shape and missing mocked fulfillment value |
| Phase-5 admission suite | FAIL | 38/42 passed; 4 mock/expectation failures in clearance/pharmacy paths |
| Full backend test command | NOT VALID | Existing Vitest script does not accept Jest `--runInBand`; alternate max-worker invocation conflicts with Vitest thread options |
| `git diff --check` | PASS | Only line-ending warnings |

There is no dedicated fully green automated suite specifically covering all new daily Ward/Room billing paths. Local read-only database inspection previously found no duplicate accommodation keys, no malformed `Bed Bed` descriptions, and matching aggregated quantities for the existing local test data; that is smoke evidence, not production certification.

## 6. Frontend production URL and packaging audit

The frontend chooses the hosted API in a normal production browser context, but `apiClient.ts` intentionally retains the literal `http://localhost:5000/api/v1` fallback for development/localhost sessions. The current compiled production bundle contains that literal. This fails the strict requirement “no localhost URLs in compiled production frontend” and must be resolved or explicitly accepted before GO.

The existing packaging script is `scripts/package_deployments.js`. It packages:

- HMS frontend `frontend/dist/*`.
- HMS backend `dist/`, `api/`, `prisma/`, `package.json`, `package-lock.json`, `app.js`.

It explicitly excludes `.env` and `node_modules` from the backend staging directory. Existing HMS ZIP listings were inspected read-only; they contain frontend `dist` assets/`.htaccess` and backend build/prisma/package contents, not `.env` or `node_modules`. No new ZIP was created.

The documented HMS deployment layout is `/home/isywouhn/api.hms.isywarecloud.com/` for backend and `/home/isywouhn/hms.isywarecloud.com/` for frontend. The supplied documentation describes cPanel Node 20 restart handling; no `hms-api.service` unit file was available locally, so exact service compatibility is **REQUIRES VPS VERIFICATION**.

## 7. Risks and blockers

### Blocking deployment risks

- VPS migration table, constraints and indexes are unknown. **REQUIRES VPS VERIFICATION.**
- No authoritative live-production commit/tag from 14-Dec exists locally.
- Uncommitted backend/IPD source, schema and migrations are mixed with generated build artifacts.
- Compiled frontend includes localhost fallback text under the strict packaging requirement.
- Backend lint fails two errors.
- Admission-related automated suites are not fully green.
- Daily accommodation billing has no complete dedicated automated test suite.
- Existing local smoke data includes synthetic repeated accommodation quantities from earlier testing; it must not be treated as production evidence.

### Data/behavior risks to verify before release

- Existing production `admission_room_charge_log` rows must be checked for duplicate `(admission_record_id, business_date, charge_type)` keys before applying the new uniqueness constraint.
- Existing production invoice-line uniqueness must be checked before migration `202612150006`.
- Existing historical admissions with null doctor or null admission shift must remain reportable as unassigned.
- Verify that all report filters use the correct source dimension: invoice/appointment queue shift for OPD/OBS/ER, admission shift for IPD.
- Verify cron authentication, server scheduling frequency and restart behavior on the actual VPS.
- Pharmacy Bridge source was not changed, but its related admission test mocks are among the failing tests; run its integration checks separately before release.

## 8. Recommended build/package commands

Do not execute these until the blockers above are cleared and the working tree is committed:

```powershell
cd "E:\CH HOSPITAL MANAGEMENT SYSTEM\HMS Software\backend"
npm ci
npm run build
npm run typecheck
npx prisma validate

cd "E:\CH HOSPITAL MANAGEMENT SYSTEM\HMS Software\frontend"
npm ci
npm run lint
npm run build

cd "E:\CH HOSPITAL MANAGEMENT SYSTEM"
node scripts/package_deployments.js
```

Before uploading, inspect the archive contents and confirm no `.env`, credentials, `node_modules`, local database files, temporary staging folders or unrelated Pharmacy files are included. Do not package from a dirty/unreviewed tree.

## 9. Required VPS procedure if migrations are approved

This is a procedure recommendation only; it was not executed.

1. Take a verified PostgreSQL backup.
2. Record `SELECT * FROM "_prisma_migrations" ORDER BY started_at` and inspect the actual columns, constraints and indexes for `shift_queue_sequences`, `hospital_invoices`, `admission_records` and `admission_room_charge_log`.
3. Compare those objects with migrations `202612140001` and `202612150001`–`202612150006`.
4. Resolve only genuinely already-applied migrations using the approved production change record; do not mark unknown work applied.
5. Apply only the missing compatible migrations in order using the production-approved Prisma migration process.
6. Validate unique keys, check constraints, FK/index presence and row counts after migration.
7. Deploy matching backend/frontend builds, restart the HMS API process, and run authenticated smoke checks for health, login, dashboard, billing, token allocation and IPD accommodation billing.

The VPS portion is explicitly **REQUIRES VPS VERIFICATION**. No production database action is authorized by this audit.

## DEPLOYMENT DECISION

- **Frontend ready?** Build/typecheck pass, but strict localhost-bundle requirement fails; **not ready for GO**.
- **Backend ready?** Typecheck/build pass, but lint and admission test suites fail; **not ready for GO**.
- **Prisma migration required?** Yes, six 15-Dec local migrations are new relative to the known 14-Dec deployment window; exact production need is **REQUIRES VPS VERIFICATION**.
- **Production database action required?** Likely yes if the six IPD objects are absent, but no action may be taken until VPS schema/history inspection.
- **Safe to generate ZIPs?** **No**—wait for clean commit, test fixes/waivers, localhost-bundle decision and VPS migration verification.

**Final status: NO-GO pending remediation and VPS verification.**
