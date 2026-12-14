# HMS Step 3 — export standardization status

Date: 06-Dec-2026. Local HMS only. **PARTIAL / production NO-GO.** This is the single consolidated Step 3 report. No production access, migration, financial posting change, or patient/financial record write was made.

## Counts and scope

- Source inventory includes **29 direct `window.print()` calls in 24 frontend feature/component files** after the fixes below. These include thermal or document-window calls that require individual classification.
- `ExportMenu` has two caller sites. The generic Super Admin module caller was removed because that placeholder screen supplied no records. `DataTable` supplies its full locally filtered array and visible columns, except the runtime mock ModulePlaceholder screen where export is disabled.
- An exact total of all supported export actions across PDF/Print/XLSX/CSV is **not yet verified**. Therefore the number fully document-verified is **0**. Passing builds or a button rendering are not counted as document verification.

## Implemented source changes

| Area | Source files | Change |
| --- | --- | --- |
| Shared export | `frontend/src/services/tableExportService.ts` | Structured jsPDF/autoTable, XLSX and isolated Print reused; HTML cell escaping, repeated print headers, safe CSV/XLSX strings, UTF-8 BOM, optional contact fields, configured-profile requirement, supported data-URI PDF logo. |
| Settings | `frontend/src/services/hospitalProfileService.ts` | Exports reject unprimed demo profile; missing hospital name/country from the server no longer inherit the client demo values. |
| Shared callers | `frontend/src/components/tables/ExportMenu.tsx`, `DataTable.tsx` | Removed fabricated preview, fake hash/page count and full-app Print. Real rows/columns only; DataTable exports visible columns from its filtered, unpaged array. |
| Unsupported placeholder | `frontend/src/features/shared/ModulePlaceholderView.tsx`, `features/superAdmin/SuperAdminModuleView.tsx` | Disabled or removed export controls with no authorized real dataset. |
| Hospital Invoices | `frontend/src/features/frontDesk/billing/HospitalInvoicesView.tsx` | PDF/Print/XLSX/CSV use one filtered row mapping, genuine XLSX, numeric money cells, configured HospitalProfile. Existing 80mm Overview actions remain separate. `transactions: true` bypasses the ordinary 200-invoice backend cap. |
| Appointments | `backend/src/modules/frontdesk/appointments.schemas.ts`, `appointments.service.ts`, `frontend/src/services/frontdeskApiService.ts`, `features/frontDesk/appointments/AppointmentsView.tsx`, generated `backend/api/index.js` | Existing authorized GET endpoint accepts read-only `all=true`; export refetches all matching date/department/doctor/status/search rows while screen list keeps its 100-row cap. CSV/XLSX/Print use the same columns. |
| Supplier ledger | `frontend/src/features/inventory/SupplierLedgerView.tsx` | Print uses filtered ledger rows and isolated report document; overall supplier outstanding is labeled separately. |
| This report | `reply.md` | Consolidated current status and pending paths. |

## Action coverage checklist

| Portal and existing action | Status |
| --- | --- |
| Front Desk Hospital Invoices non-Overview PDF/Print/XLSX/CSV | Implemented; document and financial parity verification PENDING |
| Front Desk Appointments Print/XLSX/CSV | Implemented with full read path; document, large-data and scope verification PENDING |
| Inventory Supplier Ledger Print | Implemented; document and ledger reconciliation PENDING |
| Shared DataTable ExportMenu PDF/Print/XLSX | Implemented for supplied real arrays; caller dataset completeness and document verification PENDING |
| Generic Super Admin module and shared placeholder exports | Unsupported controls removed/disabled because they lacked real data |
| OPD/OBS/ER Overview 80mm Print/PDF | Existing specialized path preserved; 7 isolated regression tests passed; live document check PENDING |
| Individual 80mm receipts and invoice slips | Existing path preserved; live document check PENDING |
| Super Admin/Admin dashboard, staff, admin users, patients, services, departments, panels, wards/rooms/beds and inventory overview Print | PENDING |
| Super Admin/Admin financial, cash, payroll and management report PDF/Print/XLSX/CSV | PENDING action-by-action document and reconciliation checks |
| Front Desk payment requests, admission records, ledger, dashboards and other reports | PENDING |
| Admission discharge and report exports | PENDING |
| Inventory stock, purchases, expenses, balance sheet, settlement and other report exports | PENDING |

### Direct Print call sites still requiring classification or correction

- Super Admin/Admin: `dashboard/SuperAdminDashboard.tsx`; `superAdmin/servicesRates/SuperAdminServicesRatesView.tsx`, `ServiceExportModal.tsx`; `superAdmin/wardsRoomsBeds/WardsRoomsBedsExportModal.tsx`, `SuperAdminWardsRoomsBedsView.tsx` (3 actions); `superAdmin/hospitalOverview/PrintHospitalProfileModal.tsx`; `superAdmin/patientRegistry/PatientExportModal.tsx`, `PatientDossierModal.tsx`; `superAdmin/departments/SuperAdminDepartmentsView.tsx`, `ExportDepartmentDossierModal.tsx`; `superAdmin/corporatePanels/PanelDiscountsView.tsx`; `superAdmin/inventory/SuperAdminInventoryOverview.tsx`; `superAdmin/staffUsers/SuperAdminStaffUsersView.tsx`, `StaffUserDossierModal.tsx`; `superAdmin/adminUsers/SuperAdminAdminUsersView.tsx`.
- Front Desk/shared: `dashboard/FrontDeskDashboard.tsx` (2 actions); `frontDesk/paymentRequests/AdmissionPaymentRequestsView.tsx`; `frontDesk/newAdmission/NewAdmissionView.tsx` (document-window fallback); `frontDesk/admissionRecords/AdmissionPatientRecordsView.tsx`, `AdmissionLedgerModal.tsx` (document-window script); `frontDesk/billing/InvoiceDetailModal.tsx` (document-window script); `shared/DischargedPatientsView.tsx` (2 actions).
- Admission/thermal: `admission/DischargeSlipPrintModal.tsx`; `components/common/ThermalPaymentReceipt.tsx` (2 actions).

## Data, styling and financial verification

- Shared exports use configured HospitalProfile after it loads. Missing name/contact fields are omitted in the updated shared service. URL logos in jsPDF, optional footer/header configuration, and every independent domain export service still need verification or implementation.
- Standard A4 PDF uses jsPDF Helvetica; browser Print uses system fonts. Urdu glyph embedding and identical PDF/Print font coverage are **PENDING**. No claim of Unicode PDF correctness is made.
- XLSX is a real workbook for updated paths, with numeric money fields where mapped. CSV uses UTF-8 BOM, quoted worksheet serialization and formula protection. Binary XLSX and downloaded CSV inspection against actual local records is **PENDING**.
- No financial reconciliation against canonical backend totals, full-filtered export parity check, role-scope test, no-write trace, or long A4 output inspection has been completed for the new paths. These remain blockers.

## Tests actually run

- HMS frontend `npm run lint`: PASS.
- HMS frontend `npm run build`: PASS.
- HMS backend `npm run typecheck` and `npm run build` after appointments API change: PASS.
- Frontend `npm test`: PASS, including 78 Node tests and existing Chrome browser regression. This browser suite checks app behavior, not the new export documents.
- 80mm `overview-summary.test.ts`: 7 PASS (earlier Step 3 pass).
- Prior full backend suite: 604 passed, 32 failed, 29 skipped before this batch; it was not rerun or resolved here.

**Production readiness: NO-GO.** No Step 3 action has completed the required live document-level, financial and permission verification. Remaining portal paths must be corrected and verified before completion.

## OPD / OBS / ER 80mm Sales Summary correction (06-Dec-2026)

**Scope:** Existing Super Admin/Admin OPD, Observation and Emergency Overview summary only. Existing HMS-wide Step 3 export paths remain separate. No posting or historical business records were changed.

### Root causes and corrections

- `frontend/src/services/overviewSalesSummaryService.ts` previously printed backend reconciliation warnings, a long accounting-method paragraph, unallocated advance detail and zero-value rows directly on the thermal slip. The normalized Print/PDF row model is now a compact hospital/title/date header, counts, dynamically billed departments, key financial amounts, and nonzero payment/panel details. Backend `reconciliation.warnings` remain in the read-side response. A nonzero line-net reconciliation difference blocks Print/PDF with an actionable toast in `HospitalInvoicesView.tsx`.
- The Overview date filter previously used each transaction row's posting timestamp, while billed sales were grouped by invoice creation date. For the six Overview instances, the visible cohort now filters by the hospital-local invoice creation date. The summary sends unique IDs from the full filtered invoice array to a new management-authorized, read-only POST `/reports/overview-sales-summary/cohort` route. This supports search, status, payer and outstanding-only selections without silently dropping them. Backend encounter/date rules and management authorization still apply; payer/status/search/outstanding selections are carried by the exact displayed invoice-ID cohort. Associated receipt/refund/remittance activity is limited to the selected invoices and selected posting period, with outstanding as of its end. Unlinked appointment advances are excluded from this invoice-cohort mode. The old GET endpoint is preserved for other callers/tests.
- Before the summary request, the invoice list refetches. If its data changed, the export blocks and asks the user to review the refreshed Overview. The selected IDs are de-duplicated, and an oversized selection blocks rather than truncates. Today and inclusive custom ranges continue to use the configured hospital timezone.
- Backend `HospitalProfile` supplies optional hospital name/logo, configured currency and a recognized configured footer text (`footerText`, `text` or `message`) when present. The presentation omits a missing name or unsupported logo instead of inventing values. Browser Print uses the existing Payment Receipt font stack, 74mm content width, compact spacing and dashed section rules. PDF and Print use the same rows and amounts. The browser print page height is measured after font layout, preventing an extra blank page.

### Changed files for this focused correction

- Backend: `src/modules/reports/overviewSalesSummary.service.ts`, `frontdeskReports.schemas.ts`, `reports.routes.ts`, `dashboard.controller.ts`, `tests/overviewSalesSummary.test.ts`, `tests/overviewSalesSummary.database.test.ts`, generated `api/index.js`.
- Frontend: `src/features/frontDesk/billing/HospitalInvoicesView.tsx`, `src/services/overviewSalesSummaryService.ts`, `src/__tests__/overview-summary.fixture.ts`, `overview-summary.test.ts`, `overview-summary.browser-fixture.ts`, `run-overview-summary-browser.mjs`.
- Evidence: `frontend/tmp/pdfs/thermal-summary-compact-pdf.pdf`, `thermal-summary-compact-print.pdf`, `thermal-summary-compact-print.png` (isolated synthetic test fixture only; no patient data).

### Verification actually completed

- Backend overview route/range/authorization tests: 15 passed. POST cohort validation and management-role gate included.
- Local PostgreSQL **read-only** test: OPD/OBS/ER canonical department and method sums reconciled; selected-ID cohort invoice counts matched existing selected non-VOID hospital invoices (local eligible counts: OPD 2, OBS 3, ER 0 at verification time); invoice/receipt/shift/remittance record counts unchanged. The rollback-fixture test was intentionally skipped.
- Thermal frontend tests: 9 passed, including zero departments, long 80-department pagination, matching Print/PDF amounts, concise zero suppression, escaping and date-key behavior.
- Chrome isolated print test: passed (app sidebar/navigation excluded; rows/amounts matched; 74mm content width about 279.7px; one-page print PDF assertion). Generated browser PDF and jsPDF fixture PDF each had one page at 80mm width after the page-height fix. Visual screenshot reviewed.
- Existing backend thermal receipt tests: 6 passed. Backend/frontend typechecks and builds passed.

### Limits and readiness

The local database test was a read-only selection and did not exercise an authenticated browser session with all combinations of search, status, payer and outstanding-only filters. The PDF uses jsPDF Courier while browser Print uses the Payment Receipt font stack; exact glyph-by-glyph font parity, especially Urdu PDF embedding, is not certified. The jsPDF binary was checked for 80mm page bounds, content commands and one-page output, but Chrome PDF-viewer screenshot was blank, so a direct visual review of that PDF remains pending. The local profile had no configured footer; an isolated fixture verified optional footer parity in Print/PDF. The optional configured logo was absent from the visual fixture. Historical as-of reconstruction limits remain in backend warnings and are intentionally absent from the thermal slip. **Do not treat this as unconditional production financial sign-off.**

## OPD / OBSV / ER verification-only pass (06-Dec-2026)

No application or financial business logic was changed in this pass. Tests ran against the local PostgreSQL database only; the rollback fixture was transaction-scoped and the existing-ledger check enforced a read-only transaction.

### Database-backed expected vs returned results

The rollback fixture ran the same matrix separately for `OPD`, `OBSERVATION` (OBSV) and `EMERGENCY` (ER). Each encounter type returned the same expected canonical values:

| Check | Expected | Returned | Result |
|---|---:|---:|---|
| Selected 2040-06-02 invoice count | 4 | 4 | PASS |
| Selected gross billed | 465.00 | 465.00 | PASS |
| Selected discounts | 55.00 | 55.00 | PASS |
| Selected net billed | 410.00 | 410.00 | PASS |
| Selected net posted collections | 220.00 | 220.00 | PASS |
| Selected refunds | 120.00 | 120.00 | PASS |
| Selected outstanding | 190.00 | 190.00 | PASS |
| Selected panel billed | 0.00 | 0.00 | PASS |
| Selected panel realized | 20.00 | 20.00 | PASS |
| Line department net sum minus report net | 0.00 | 0.00 | PASS |
| Cash method | 170.00 | 170.00 | PASS |
| Online method | 50.00 | 50.00 | PASS |
| Overall outstanding | 260.00 | 260.00 | PASS |
| Overall panel outstanding | 30.00 | 30.00 | PASS |

The fixture also passed void invoices, reversed/negative receipts, cross-day collections and refunds, panel remittances, mixed Pharmacy/Hospital lines (Pharmacy excluded), empty periods, multiple invoices for one patient, dynamically linked outsourced departments/providers, partial payments, and cents-level amounts. OPD, OBSV and ER each completed the same assertions. All fixture rows were rolled back.

### Filter and security matrix

| Filter / condition | OPD | OBSV | ER | Result |
|---|---:|---:|---:|---|
| Today in hospital timezone | PASS | PASS | PASS | Exact local-day cohort |
| Custom single-day range | PASS | PASS | PASS | Inclusive date bounds |
| Cross-day posting activity | PASS | PASS | PASS | Posting date/as-of rules preserved |
| Status = VOID | PASS | PASS | PASS | Billing excluded; refund behavior retained |
| Payer = PANEL | PASS | PASS | PASS | Patient collections and outstanding isolated |
| Empty period | PASS | PASS | PASS | Zero records and zero outstanding |
| Pharmacy exclusion | PASS | PASS | PASS | Pharmacy lines omitted from hospital breakdown |
| Multiple invoices per patient | PASS | PASS | PASS | Invoice count and distinct patient count separate |
| Outsourced department | PASS | PASS | PASS | Dynamic department/provider label and amount |
| Admin/Super Admin authorization | PASS | PASS | PASS | Route/schema tests passed |
| Other role / missing user denial | PASS | PASS | PASS | 403/authorization denial tests passed |

### PDF and browser Print verification

- Frontend thermal document tests: **9/9 passed**. PDF and Print use the same normalized rows, labels and amounts; zero-value detail suppression, long dynamic department wrapping, one-page bounds and configured footer parity passed.
- Local Chrome isolated browser check: **PASS**. Print was routed through an isolated document, application UI was absent, values matched, content width measured about 279.7px (74mm usable content on 80mm paper), and the browser PDF remained one page.
- The browser document check uses the normalized thermal fixture rather than an authenticated live portal session. Direct authenticated UI triggering for all OPD, OBSV and ER filter combinations was not completed. Exact Urdu glyph parity in jsPDF remains uncertified.

### Tests and readiness

- Backend overview route/range/security tests: **15 passed**.
- Local PostgreSQL rollback/read-only tests: **2 passed**.
- Combined backend targeted result: **17/17 passed**.
- Frontend thermal tests: **9/9 passed**.
- Backend `npm run typecheck`: **PASS**.
- Frontend `npm run lint`: **PASS**.

No patient, invoice, payment, refund, shift, pharmacy or ledger records remained changed; generated test artifacts were restored after verification. **Production readiness: NO-GO for unconditional release.** Financial reconciliation and read-only safety passed, but authenticated browser verification for every live filter combination, direct visual inspection of the jsPDF PDF, and certified Urdu/font parity remain blockers.

**Current handoff status:** Work was stopped at the user's request. The final backend and frontend builds both exited successfully (code 0); the frontend build reported existing bundle-size/dynamic-import warnings. The generated TypeScript build cache was restored, leaving the source changes, this report and three synthetic document-evidence files in the working tree. No deployment was performed. Authenticated browser filter-combination checks, direct jsPDF visual inspection and Urdu/font parity remain pending; Step 3 system-wide export completion also remains pending.

## Super Admin management PDF/Print targeted pass

- **Changed pages:** Hospital Services & Rates and Hospital Departments. Their direct toolbar and export-modal PDF/Print actions now pass the complete filtered in-memory list (before table pagination) into one A4 landscape report model per page. The old direct `window.print()` calls on those actions are removed. Columns and filter labels are shared by each page's PDF and isolated Print output.
- **Changed source:** `frontend/src/services/superAdminManagementDocumentService.ts` (new), `frontend/src/services/tableExportService.ts` (management-only A4 header option), `frontend/src/features/superAdmin/servicesRates/SuperAdminServicesRatesView.tsx`, `ServiceExportModal.tsx`, `frontend/src/features/superAdmin/departments/SuperAdminDepartmentsView.tsx`, `ExportDepartmentDossierModal.tsx`. Only configured HospitalProfile identity is used in the new output; missing optional values are omitted. The PDF header includes the configured address. Existing thermal receipts and backend/business logic were untouched.
- **Verification:** Frontend `npm run lint` and `npm run build` both passed after the final header adjustment (the build retained its existing bundle/dynamic-import warnings). Source inspection confirms these two pages' Print actions use isolated report windows, repeated print table headers, and filtered arrays rather than visible page slices. An isolated Chrome browser fixture attempt produced PDFs, but its report-only DOM assertion failed, so those files are **not accepted as verified previews**. Browser PDF/Print preview against an authenticated Super Admin session, visual pagination and live record parity remain **PENDING**. Other Super Admin management `window.print()` callers (staff, wards/rooms/beds, panels, admin users, inventory, patient/profile dossiers) are **PENDING** in this targeted pass. This pass is **not production-ready** and does not close the wider Step 3 export inventory.

### Thermal print size follow-up

At the user's request, the sales summary browser Print page now matches the existing HMS Payment Receipt paper geometry: 80mm paper, zero page margin, and a centered 76mm body with 1mm side padding (74mm usable content). The measured print page height remains dynamic. The PDF remains 80mm wide. The nine focused summary tests passed again; the Chrome iframe print check passed with application UI excluded, matching values, approximately 279.7px usable width, and a one-page browser PDF. Fresh synthetic PDF/PNG evidence was copied to the three `thermal-summary-compact-*` files above. This follow-up changes only the summary print layout; the Payment Receipt component is unchanged.

## PICU department mapping read-only audit (06-Dec-2026)

### Verified root cause

`PICU` is hardcoded in the Hospital Invoices table UI at `frontend/src/features/frontDesk/billing/HospitalInvoicesView.tsx:885`:

```tsx
{inv.departmentName || 'PICU'}
```

The fallback is shown whenever the API supplies an empty department name. It is not read from a department record and is not a valid fallback under the hospital data rules.

### Frontend → API → Prisma trace

- The table receives `InvoiceSummary` from `fetchInvoicesOptions()` in `frontend/src/services/invoiceService.ts`.
- `toInvoiceSummary()` maps only `raw.department?.name` to `departmentName`; a null API relation becomes `''`.
- `GET /invoices` is handled by `backend/src/modules/frontdesk/invoices.service.ts:listInvoices()`. Its list projection includes `department: { id, name, code }`, but list line rows only include `lineNet` and `quantity`, so the invoice table does not receive line-level service departments.
- Prisma `HospitalInvoice.departmentId` is nullable and related to `Department`. `InvoiceLineItem.serviceRate.departmentId` is separately nullable and related to `Department`; they are not interchangeable.
- Detail/receipt endpoints include the invoice department, appointment/admission department, and service-rate departments. The list table currently displays only the invoice-header department and then applies the hardcoded PICU fallback.

### Actual local database values

The read-only local Prisma query returned exactly one department: `Pharmacy` (`DEP-0001`, active). There is no persisted `PICU` department in the current local database.

The current OPD/OBSERVATION records have `HospitalInvoice.departmentId = null`. Their default service lines also have `ServiceRate.departmentId = null`:

- OPD service `SRV-0001` / `OPD`: default encounter service, department null.
- OBS service `SRV-0002` / `OBS`: default encounter service, department null.
- ER service `SRV-0003` / `ER`: default encounter service, department null (no current ER invoice was present in the inspected sample).

The local API projection therefore returns `department: null` for these invoices, and the frontend converts that to an empty string. The visible `PICU` value is produced only by the UI fallback.

Three historical mixed invoices also contain an actual persisted inconsistency: `Lab test` lines marked `OUTSOURCED_SERVICE` point through `ServiceRate.departmentId` to the `Pharmacy` department. This is database data, not the PICU fallback. It affects the mixed-line department allocation and requires a separate controlled data correction decision; this audit did not modify it.

### Default mapping and service design

Backend `serviceClassification.ts` explicitly treats OPD/OBSERVATION/EMERGENCY defaults as department-less core encounter services. `setup.service.ts:updateServiceRate()` rejects assigning a department to those defaults. `invoices.service.ts:createEncounter()` stores the submitted `body.departmentId` or null; adding a later service line may set the invoice header from that service's department only when the header is still null. `WalkInIntakeView.tsx` can select a real doctor/service department when one exists, but no code assigns the literal PICU. The only exact PICU occurrence relevant to this screen is the UI fallback; other PICU strings are ward-type/template/dashboard content.

### Impact on reports and documents

- **Hospital Invoices table:** displays false `PICU` for every invoice whose header department is empty.
- **Services & Rates:** blank OPD/OBS/ER Department cells are consistent with the persisted core-service rule, not evidence of a PICU mapping.
- **Departments page:** showing only Pharmacy reflects the actual local department table, not a stale UI-only list in this trace.
- **OPD/OBS/ER Sales Summary:** does not use the PICU UI fallback. Core lines with no invoice/service department are grouped as `Unclassified / legacy`; mixed outsourced lines currently linked to Pharmacy are grouped under Pharmacy. Pharmacy exclusion only removes lines whose `billingSource` is `PHARMACY`, so the incorrectly classified outsourced Lab rows can affect department breakdowns and allocated collections.
- **Receipts and backend reports:** use persisted invoice/service/appointment/admission relations and do not contain the PICU literal. Any invoice-list export that reuses the UI's displayed department value can inherit the same false label; line-aware reports can instead expose the persisted Pharmacy inconsistency.

### Minimal safe correction recommendation (not implemented)

Remove the `|| 'PICU'` display fallback and render an empty value when no department is assigned. Keep invoice-header department and billed service departments separate in detail/report views, with an explicit `Unassigned`/blank label only where the report contract allows it. Do not backfill historical department IDs automatically. Separately review the three persisted `OUTSOURCED_SERVICE → Pharmacy` service-rate links with an authorized data owner before any correction. No code, database, migration, or production changes were made during this audit.

## Hardcoded department fallback fix (06-Dec-2026)

Implemented the minimal local correction requested. `HospitalInvoicesView.tsx` now renders `inv.departmentName || ''`; the literal `PICU` fallback is gone. Related invoice/detail and billing mappings now preserve actual API department names and return an empty string when the relation is null: `invoiceService.ts`, `InvoiceDetailModal.tsx`, `panelBillingService.ts`, `admissionBillingService.ts`, and `admissionService.ts`. Front Desk report rows in `backend/src/modules/reports/frontdeskReports.service.ts` no longer substitute `Hospital Department`; null department relations export as blank. OPD/OBS/ER core service null department behavior and all assignment/financial logic remain unchanged. The historical outsourced Lab → Pharmacy links were not modified.

Verification: exact `PICU` search in affected invoice/billing mappings returned no runtime fallback; backend `npm run typecheck`, frontend `npm run lint`, and frontend `npm run build` passed. The build retained existing bundle-size/dynamic-import warnings. No database records, migrations, production systems, receipts, tokens or posting logic were changed.

## Compact OPD/OBS/ER thermal sales summary follow-up (06-Dec-2026)

- **Files changed:** `HMS Software/frontend/src/services/overviewSalesSummaryService.ts`, `HMS Software/backend/src/modules/reports/overviewSalesSummary.service.ts`, and `HMS Software/frontend/src/__tests__/overview-summary.test.ts`.
- **Layout:** The normalized 80mm Print/PDF model now uses one-line `Period`, `Encounters`, `Patients`, `Gross Billed`, `Discounts`, `Net Billed`, `Refunds`, `Net Collections`, and `Outstanding` labels. Verbose `(posted)` / `(as of end)` wording and the empty-state `No billed services` line were removed. Existing receipt-compatible monospace styling, aligned amounts, dynamic height and 80mm width remain shared by browser Print and PDF.
- **Departments:** Only rows with a real `departmentId` and database/API department name are rendered under the compact `DEPARTMENTS` heading. Department-less OPD/OBS/ER core services now show no fabricated/legacy department row; financial rows begin directly with `Gross Billed`. No hospital branding or business values were hardcoded, and no financial posting logic or records were changed.
- **Verification:** Focused thermal tests **9/9 passed** (0, 2 and 80 department cases, Print/PDF parity, escaping and zero suppression). Chrome browser check passed: isolated iframe print, application UI excluded, values matched, usable width ~279.7px. Frontend `npm run lint` and `npm run build` passed; backend `npx tsc --noEmit` passed. Build output retained only existing bundle-size/dynamic-import warnings. Live authenticated OPD/OBS/ER preview against every filter combination remains outside this local fixture verification.

### PDF separator parity follow-up

The 80mm jsPDF renderer now draws the same dashed section separators used by browser Print (`DEPARTMENTS`, `Net Billed`, `Net Collections`, and `PAYMENTS` headings), with matching compact courier hierarchy for hospital/title/section rows. The normalized rows and amounts remain unchanged, so OPD, OBS and ER PDF/Print values stay identical. Thermal parity tests remained **9/9 passed** and frontend TypeScript lint passed. No records or financial posting logic were changed.

### Hospital-name overflow correction

Long configured hospital names are now measured using their actual 13pt PDF header font, wrapped to the 72mm content area, and centered line-by-line. Report titles use the same bounded centered treatment, preventing branding text from extending outside the 80mm paper. Focused thermal tests and frontend typecheck passed again.

## OPD / OBS / ER production 500 — Prisma doctor-wise token key (14-Dec-2026)

### Root cause

`src/shared/idGenerator.ts` intentionally uses doctor-wise token numbering. The approved behavior is one atomic counter per encounter type + master shift code + business date + doctor: each doctor starts at `001` within a shift, while the same doctor continues at `002`, `003`, etc. The runtime code referenced `encounterType_shiftCode_businessDate_doctorStaffId`, but the deployed/generated Prisma Client was stale and did not contain that compound unique input. This caused `PrismaClientValidationError` during `POST /api/v1/encounters`; it was not a financial or historical-token data problem.

### Local changes

- Confirmed the doctor-wise rule in the latest migrations and existing `queueTokenSystem.test.ts`; the code was not downgraded to shift-only numbering.
- Kept the existing additive migrations `202612120001_doctor_wise_token_numbering` and `202612120002_doctor_wise_invoice_token_uniqueness`. Local `prisma migrate status` reports the schema up to date.
- Updated `backend/package.json` so every `npm run build` executes `prisma generate` before compiling. `vercel-build` now delegates to that one canonical build path, preventing a stale Prisma Client in deployments.
- Added rollback-only local DB smoke coverage in `backend/tests/queueTokenSystem.database.test.ts`. It exercises the actual generated Prisma compound upsert: same doctor `OPD-001` → `OPD-002`, another doctor `OPD-001`, then rolls the transaction back.
- No historical invoices, tokens, financial records, or production databases were modified.

### Verification

- `npx prisma generate`: PASS.
- `npx prisma migrate status`: local database up to date; no migration applied by this fix.
- `npm run typecheck`: PASS.
- `npm run build`: PASS; generated Prisma Client and backend bundle rebuilt.
- `npx vitest run tests/queueTokenSystem.test.ts tests/phase4_frontdesk.test.ts`: 37 passed.
- `HMS_LOCAL_QUEUE_QA=1 npx vitest run tests/queueTokenSystem.database.test.ts`: 1 passed, rollback-only.
- `HMS_LOCAL_REPORT_QA=1 npx vitest run tests/overviewSalesSummary.database.test.ts`: 2 passed, existing read-only/rollback local checks.

### Production deployment requirements

This code fix itself does not change the database schema because the required doctor field and indexes are already represented by the two existing migrations. Before deploying the backend, the release owner must verify the production `_prisma_migrations` table contains both `202612120001_doctor_wise_token_numbering` and `202612120002_doctor_wise_invoice_token_uniqueness`. If either is pending, follow the normal approved release/database backup process and run only:

```powershell
npm ci
npx prisma migrate deploy
npm run build
npm start
```

Do not run `prisma migrate dev`, reset commands, ad-hoc SQL, or old pending migrations blindly against production. If both migrations are already applied, no new migration is required; `npm run build` is still required so Prisma Client is generated from the current schema before the backend is started.

## Permanent doctor-wise token counter fix — 2026-12-14

### Root cause

`generateQueueToken()` used an atomic counter upsert, but a missing doctor counter was created with `lastSequence = 1` without reconciling existing `HospitalInvoice` history. For Doctor B whose historical maximum was `007`, the next allocation therefore became `001` and violated the invoice uniqueness constraint (`P2002`).

### Exact implementation

- `HMS Software/backend/src/shared/idGenerator.ts`: resolves the existing master Shift and hospital-local business date, takes a PostgreSQL transaction-scoped advisory lock for encounter type + master Shift ID + business date + doctor, reads the exact-scope invoice maximum, and allocates `max(counter, historicalMax) + 1`.
- Missing history starts at `001`; history `007` continues at `008`; a lagging counter is advanced but never decreased/reset.
- Counter mutation and invoice creation remain in the same Prisma transaction. `P2002`/`P2034` gets a bounded three-attempt retry of the complete encounter transaction.
- `HMS Software/backend/src/modules/frontdesk/invoices.service.ts` and `appointments.service.ts`: applied the retry wrapper to immediate encounters and appointment check-in. Existing appointment invoices/tokens are still reused; no second token is allocated.
- `HMS Software/backend/prisma/schema.prisma` plus additive migration `202612140001_queue_history_reconciliation_index`: adds the exact history lookup index. Existing migrations were not edited.
- `HMS Software/backend/tests/queueTokenSystem.test.ts`: covers missing counter → `008`, lagging counter continuation, doctor independence, OPD/OBS/ER, shift/date boundaries, concurrency mock coverage, and token reuse regression coverage.
- The build regenerated `backend/api/index.js`; the unrelated pre-existing frontend change was not touched. No invoices, appointments, payments, cash ledgers, issued tokens, or production databases were modified.

### Verification

- `npx prisma generate`: PASS.
- `npm run typecheck`: PASS.
- `npm run build`: PASS.
- Focused regression: `39 passed, 1 skipped` across `queueTokenSystem.test.ts`, `phase4_frontdesk.test.ts`, and the rollback-only database test. The real PostgreSQL fixture is skipped unless `HMS_LOCAL_QUEUE_QA=1` is provided; no local database fixture was committed or left behind.
- `git diff --check`: PASS.

### Safe VPS release commands

Run only from the approved backend release directory after backup/release approval; these commands do not access or mutate production from this local session:

```powershell
npm ci
npx prisma migrate deploy
npx prisma generate
npm run build
pm2 reload hms-backend --update-env
```

Do not use `prisma migrate dev`, `prisma migrate reset`, destructive SQL, or manual counter resets. Confirm the new additive migration is applied and then verify one OPD, one OBSERVATION, and one ER registration per doctor/shift through the API, including the returned `queueNumber` and `queueSequence`.
