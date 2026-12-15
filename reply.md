# HMS Pre-Deployment Blocker Resolution Audit

**Audit date:** 15 December 2026  
**Scope:** `HMS Software` only. Local implementation and verification only.  
**Production/VPS status:** No VPS access, production database change, deployment, ZIP creation or data reset was performed.

## Executive decision

**NO-GO for production deployment.**

The requested backend lint blockers and the nine admission-related failures are resolved. IPD daily Ward/Room billing, rollback-only local database fixtures, doctor-wise token regression coverage, Prisma validation/generation, backend build, frontend lint and frontend build are green. Production approval is still blocked by unrelated full-suite failures, dirty/uncommitted deployment inputs, and unknown VPS migration/history state. No test was disabled and no assertion was weakened.

## 1. Issues fixed

### Backend quality

- Removed the empty development block in `backend/src/db/client.ts`.
- Replaced the invalid Express namespace augmentation with `express-serve-static-core` module augmentation and typed `isInternalBridge`.
- Backend lint now exits successfully: **0 errors, 181 existing warnings**.

### Admission regressions

The nine failures in `tests/admissionEstimate.test.ts` were stale test isolation/mocks after the admission billing and shift changes. The test fixture now includes the charge-log mock, an explicit unavailable-shift mock, and shared TanStack Query cache cleanup between invoice-detail tests. Production rules and assertions were preserved.

Focused admission result: **78/78 passed** across `admissionEstimate`, `admissionFulfillmentDefaults`, `phase5_admission` and `admissionRoomFulfillment`.

### IPD daily accommodation billing

Verified timestamp/24-hour due-cycle billing for Ward and Room/Bed independently, separate `WARD_DAILY` and `ROOM_BED_DAILY` charge types, same-date duplicate prevention, invoice-line quantity aggregation, partial/advance payment preservation, historical line integrity, cron retry idempotency and serialized concurrent scheduler execution.

Focused result: `tests/dailyIpdRoomBilling.test.ts` **3/3 passed**; rollback-only PostgreSQL fixture **1/1 passed**.

### Doctor-wise token permanent fix

The existing implementation was preserved. It retains doctor/date/shift/encounter separation, historical maximum reconciliation, transaction-scoped locking and immutable invoice token reuse.

- Unit regression: `tests/queueTokenSystem.test.ts` **13/13 passed**.
- Rollback-only local PostgreSQL regression: `tests/queueTokenSystem.database.test.ts` **1/1 passed**.
- Historical `007 -> 008`, same-doctor concurrency, shift reset and doctor separation are covered.
- Prisma schema/index review confirms doctor-aware uniqueness and reconciliation indexes.

## 2. Changed files

Relevant working-tree changes:

- `HMS Software/backend/src/db/client.ts`
- `HMS Software/backend/src/middleware/authenticate.ts`
- `HMS Software/backend/src/modules/admission/admission.service.ts`
- `HMS Software/frontend/src/services/apiClient.ts`
- `HMS Software/frontend/vite.config.ts`
- `HMS Software/backend/tests/admissionEstimate.test.ts`
- `HMS Software/backend/tests/admissionRoomFulfillment.test.ts`
- `HMS Software/backend/tests/dailyIpdRoomBilling.test.ts`
- `HMS Software/backend/tests/dailyIpdRoomBilling.database.test.ts`
- `HMS Software/backend/tests/phase5_admission.test.ts`

Generated outputs changed during verification: `HMS Software/backend/api/index.js` and `HMS Software/backend/tsconfig.tsbuildinfo`. Review them before packaging. No Pharmacy source or database rows were changed.

## 3. Actual verification results

| Check | Result |
|---|---|
| Backend lint | PASS — 0 errors, 181 warnings |
| Backend typecheck | PASS |
| Backend production build | PASS |
| Frontend lint (`tsc --noEmit`) | PASS |
| Frontend production build | PASS — existing chunk-size/dynamic-import warnings remain |
| Prisma validate | PASS |
| Prisma generate | PASS — Prisma Client 5.22.0 |
| Local `prisma migrate status` | PASS — 82 migrations, local database up to date |
| Focused admission/IPD/token tests | PASS — 94/94 |
| Rollback-only local DB fixtures | PASS — 2/2 |
| Full backend suite | FAIL — 23 unrelated tests; 613 passed, 31 skipped |
| Production API configuration | PASS — app uses `https://api.hms.isywarecloud.com/api/v1`; local development uses Vite `/api` proxy |
| `git diff --check` | PASS; line-ending warnings only |

The full-suite failures are outside the requested admission/IPD/token scope: doctor-availability API/schema contract expectations, management reporting/export fixtures, and inventory mocks/timeouts. They remain release blockers and were not suppressed.

The compiled frontend contains the canonical HMS API URL and no application fallback to `localhost:5000` or `127.0.0.1:5000`. A generic Axios browser-environment sentinel contains `http://localhost`; it is not used as the HMS API base URL.

## 4. Migrations reviewed

Required order after the known doctor-wise token migrations:

1. `202612140001_queue_history_reconciliation_index`
2. `202612150001_ipd_admission_intake_shift`
3. `202612150002_daily_ward_accommodation_charge`
4. `202612150003_accommodation_billing_due_at`
5. `202612150004_allow_daily_ward_charge_type`
6. `202612150005_drop_legacy_room_charge_unique_index`
7. `202612150006_allow_multiple_daily_logs_per_invoice_line`

Local review confirms the intended dependency chain: nullable admission-shift FK/index; admission/date/charge-type idempotency; additive `billing_due_at`; expanded charge-type check; removal of legacy admission/date and invoice-line unique indexes; and doctor-aware queue/history indexes consistent with the Prisma schema.

Historical migration SQL was not modified silently. Production has known migration-history drift, so local alignment does not prove that these migrations are safe to apply on the VPS.

## 5. Exact read-only VPS verification commands

Run only after setting the approved production `DATABASE_URL`. These commands inspect state; they do not run `migrate deploy`, `db push`, `migrate resolve`, DDL or data changes.

```bash
cd /home/isywouhn/api.hms.isywarecloud.com
export DATABASE_URL='***use-the-approved-production-connection-string***'
npx prisma migrate status
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c 'SELECT migration_name, started_at, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY started_at, migration_name;'
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename IN ('shift_queue_sequences','hospital_invoices','admission_records','admission_room_charge_log') ORDER BY tablename,indexname;"
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT conrelid::regclass AS table_name, conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid IN ('shift_queue_sequences'::regclass,'hospital_invoices'::regclass,'admission_records'::regclass,'admission_room_charge_log'::regclass) ORDER BY table_name,conname;"
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT table_name,column_name,data_type,is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('admission_records','admission_room_charge_log') ORDER BY table_name,ordinal_position;"
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT admission_record_id,business_date,charge_type,COUNT(*) AS duplicate_count FROM admission_room_charge_log GROUP BY admission_record_id,business_date,charge_type HAVING COUNT(*)>1 ORDER BY duplicate_count DESC;"
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT invoice_line_item_id,COUNT(*) AS log_count FROM admission_room_charge_log WHERE invoice_line_item_id IS NOT NULL GROUP BY invoice_line_item_id HAVING COUNT(*)>1 ORDER BY log_count DESC LIMIT 50;"
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='hospital_invoices' AND (indexdef ILIKE '%queue_sequence%' OR indexdef ILIKE '%doctor_staff_id%') ORDER BY indexname;"
```

Interpret the output against the seven migration files and approved production change history. Do not blindly run `prisma migrate deploy`: `202612150001` has an explicit FK addition and the IPD migrations assume specific legacy constraint/index names.

## 6. Remaining blockers

- VPS migration table, actual constraints/indexes and schema drift are unverified.
- Working tree is not a clean committed deployment baseline; generated outputs require review.
- Full backend suite still has 23 failures outside the admission/IPD/token scope. They include doctor-availability, management reporting/export and inventory behavior.
- Non-fatal test warnings include absent local master-shift fixtures and unavailable Pharmacy Bridge endpoints.
- No production backup, migration approval, restart/smoke test or deployment evidence exists in this local audit.

## Final deployment decision

**NO-GO.**

Requested local remediation is implemented and verified, but approval must wait for the unrelated full-suite failures to be resolved or formally accepted, a clean reviewed commit, and the read-only VPS migration/schema verification above. No ZIP was created and no production database action was taken.

---

# Production Build and ZIP Packaging Addendum

**Packaging date:** 15 December 2026  
**Mode:** Build/package only. No source, schema, migration SQL, database, VPS, deployment or Pharmacy project was modified.

## Build results

| Artifact | Result | Verification |
|---|---|---|
| HMS backend | PASS | `npm.cmd run build`; Prisma Client 5.22.0 generated; `dist/server.js` exists; compiled `api/index.js` generated; no build errors |
| HMS frontend | PASS | `npm.cmd run build`; Vite production build completed; `dist/index.html` and assets exist |
| Frontend production API | PASS | Bundle contains `https://api.hms.isywarecloud.com/api/v1`; no application `localhost:5000` or `127.0.0.1:5000` API fallback |

The frontend build retains existing Vite warnings about a large chunk and a mixed static/dynamic import. These did not fail the build. The only localhost string found in the compiled frontend is Axios's generic browser-origin sentinel, not the HMS API base URL or a deployed application fallback.

## ZIP results

| ZIP | Status | Size | SHA-256 |
|---|---|---:|---|
| [hms-frontend-prod.zip](E:/CH%20HOSPITAL%20MANAGEMENT%20SYSTEM/hms-frontend-prod.zip) | Created and verified | 1,605,916 bytes | `9FA5664AB2341CE43D54D43117C65A8A45196487B10C89932663188287F80DFA` |
| [hms-backend-prod.zip](E:/CH%20HOSPITAL%20MANAGEMENT%20SYSTEM/hms-backend-prod.zip) | Created and verified | 828,705 bytes | `8B89D38DCC1FA7C5D83C5ED9C100C92EC8100DE5D9B2AA30DE1A2DF1DA283453` |

Archive checks:

- Frontend archive has compiled files directly at its root, including `index.html`, `.htaccess`, `images/` and `assets/`.
- Backend archive has `dist/`, `prisma/`, `package.json` and `package-lock.json`; `dist/server.js` and `prisma/schema.prisma` are present.
- No `.env`, `.env.*`, `node_modules`, `.git`, source/test directories, private-key files, database backups, local database files, Pharmacy project files or credentials were found in either archive.
- Backend source maps are generated build artifacts; they do not contain embedded `sourcesContent` in the verification scan.
- All seven requested migrations are included in the backend Prisma package.
- The backend package is structurally compatible with the existing systemd service entrypoint `dist/server.js`; service environment variables remain VPS-owned and were not packaged.

The archives are package-valid, but they are **not declared deployment-approved** because the prior audit's full-suite and VPS migration-history blockers remain open.

## Seven migration analysis

### `202612140001_queue_history_reconciliation_index`

- SQL: creates `hospital_invoices_token_history_reconciliation_idx` on `hospital_invoices(encounter_type, queue_date, queue_shift_id, doctor_staff_id, queue_sequence)`.
- Dependency: should follow the doctor-wise invoice/token schema migrations; it is read-only/index-only and precedes the IPD migrations.
- Risk: existing index with the same name, an already-created equivalent index, or production column/index drift.
- Read-only check: `SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='hospital_invoices' AND indexname='hospital_invoices_token_history_reconciliation_idx';`

### `202612150001_ipd_admission_intake_shift`

- SQL: adds nullable `admission_records.admission_shift_id TEXT` if absent; adds FK `admission_records_admission_shift_id_fkey` to `shifts(id)` with `ON DELETE SET NULL ON UPDATE CASCADE`; adds `admission_records_admission_shift_id_idx` if absent.
- Dependency: `admission_records` and `shifts` must exist; runs before reports consume admission shift data.
- Risk: the column is guarded, but the FK is not `IF NOT EXISTS`; a manually-created FK or differently named equivalent constraint can make migration application fail. Existing invalid non-null values must be absent; nullable design preserves historical rows.
- Read-only checks: inspect `information_schema.columns`, `pg_constraint` for the FK, `pg_indexes` for the index, and `SELECT COUNT(*) FROM admission_records WHERE admission_shift_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM shifts WHERE shifts.id=admission_shift_id);`.

### `202612150002_daily_ward_accommodation_charge`

- SQL: drops legacy constraint `admission_room_charge_log_admission_record_id_business_date_key` if present; adds unique constraint `admission_room_charge_log_admission_record_id_business_date_charge_type_key` on `(admission_record_id,business_date,charge_type)`.
- Dependency: `admission_room_charge_log` and its legacy constraint naming must match production; it is the base key for Ward and Room/Bed idempotency.
- Risk: duplicate existing rows for the new three-column key will reject the constraint; unknown legacy constraint names can leave an old uniqueness rule active.
- Read-only check: `SELECT admission_record_id,business_date,charge_type,COUNT(*) FROM admission_room_charge_log GROUP BY admission_record_id,business_date,charge_type HAVING COUNT(*)>1;` plus `pg_constraint` inspection.

### `202612150003_accommodation_billing_due_at`

- SQL: adds nullable `admission_room_charge_log.billing_due_at TIMESTAMP(3)` if absent.
- Dependency: the charge-log table must exist; scheduler uses `created_at` fallback for historical nulls.
- Risk: production type/precision mismatch or application code assuming the column is non-null; additive nullable design preserves old rows.
- Read-only check: `SELECT column_name,data_type,datetime_precision,is_nullable FROM information_schema.columns WHERE table_name='admission_room_charge_log' AND column_name='billing_due_at';`.

### `202612150004_allow_daily_ward_charge_type`

- SQL: drops `daily_room_charge_type` if present; adds check constraint with allowed values `ROOM_BED_DAILY` and `WARD_DAILY`.
- Dependency: must run after the new Ward charge behavior is represented in the application and after any legacy check is inspected.
- Risk: existing rows with another charge type fail the new check; a manually-created differently named check can remain; duplicate constraint names can fail.
- Read-only check: `SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='admission_room_charge_log'::regclass AND contype='c';` and `SELECT charge_type,COUNT(*) FROM admission_room_charge_log GROUP BY charge_type;`.

### `202612150005_drop_legacy_room_charge_unique_index`

- SQL: drops index `admission_room_charge_log_admission_record_id_business_date_key` if present.
- Dependency: the replacement admission/date/charge-type uniqueness must already be confirmed; this removes the old key so Ward and Room/Bed can coexist on one date.
- Risk: the object may be a constraint-backed index rather than a standalone index, or production may use a different name; blindly dropping an object is not authorized.
- Read-only check: `SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='admission_room_charge_log' AND indexname='admission_room_charge_log_admission_record_id_business_date_key';` and inspect `pg_constraint` before any action.

### `202612150006_allow_multiple_daily_logs_per_invoice_line`

- SQL: drops index `admission_room_charge_log_invoice_line_item_id_key` if present.
- Dependency: application aggregation must be deployed with the migration because multiple daily logs intentionally point to one aggregated invoice line.
- Risk: object may be absent, differently named or constraint-backed; historical duplicate references should be counted and preserved, not deleted.
- Read-only check: `SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='admission_room_charge_log' AND indexname='admission_room_charge_log_invoice_line_item_id_key';` and `SELECT invoice_line_item_id,COUNT(*) FROM admission_room_charge_log WHERE invoice_line_item_id IS NOT NULL GROUP BY invoice_line_item_id HAVING COUNT(*)>1;`.

## VPS migration verification command set

These commands are read-only and must be run with the approved VPS `DATABASE_URL`; they do not approve or apply migrations:

```bash
cd /home/isywouhn/api.hms.isywarecloud.com
export DATABASE_URL='***use-approved-production-connection-string***'
npx prisma migrate status
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c 'SELECT migration_name,started_at,finished_at,rolled_back_at FROM "_prisma_migrations" ORDER BY started_at,migration_name;'
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT schemaname,tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename IN ('hospital_invoices','admission_records','admission_room_charge_log','shift_queue_sequences') ORDER BY tablename,indexname;"
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT conrelid::regclass AS table_name,conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid IN ('hospital_invoices'::regclass,'admission_records'::regclass,'admission_room_charge_log'::regclass,'shift_queue_sequences'::regclass) ORDER BY table_name,conname;"
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT table_name,column_name,data_type,is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('admission_records','admission_room_charge_log') ORDER BY table_name,ordinal_position;"
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT admission_record_id,business_date,charge_type,COUNT(*) AS duplicate_count FROM admission_room_charge_log GROUP BY admission_record_id,business_date,charge_type HAVING COUNT(*)>1;"
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT invoice_line_item_id,COUNT(*) AS log_count FROM admission_room_charge_log WHERE invoice_line_item_id IS NOT NULL GROUP BY invoice_line_item_id HAVING COUNT(*)>1 LIMIT 50;"
```

Do **not** blindly run `prisma migrate deploy`, `prisma db push` or `prisma migrate resolve` on the VPS. First compare the migration table and actual objects above with the seven SQL files and the approved production change record.

## Packaging decision

- Backend Build: **PASS**
- Frontend Build: **PASS**
- Backend ZIP: **Created/Verified**
- Frontend ZIP: **Created/Verified**
- Security/environment-file verification: **PASS**
- Production deployment approval: **NO-GO pending prior full-suite and VPS migration verification blockers**
