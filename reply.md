# HMS Final Backend Build & ZIP Report

**Audit date:** 17 December 2026  
**Scope:** Targeted HMS backend fix only. No VPS access, production database command, migration execution, deployment, or restart was performed.

## Results

- **Backend build: PASS.** The locking process was identified as HMS Node PID `2652`, which had the Prisma Windows query engine loaded. Only that process was stopped. Prisma Client `5.22.0` generated successfully; fresh `dist/server.js` and compiled authentication files were verified.
- **Authentication test: PASS.** `tests/sessionSecurity.test.ts`: 12/12 passed. Only the outdated forced-reset expectation was updated; session validation, revocation, legacy-token refresh, bridge authentication, login session binding, logout, and password-change checks remain covered.
- **Frontend:** no frontend source changed; the previously verified frontend ZIP was reused. SHA-256 is unchanged.

## Migration verification

**MIGRATION REQUIRED** — `202612170001_disable_forced_password_reset`

Prisma model `PortalUser` has `@@map("portal_users")`; the initial migration creates `portal_users`. The new migration was corrected to use the real table name:

```sql
UPDATE "portal_users"
SET "must_reset_password" = false
WHERE "must_reset_password" = true;

ALTER TABLE "portal_users"
  ALTER COLUMN "must_reset_password" SET DEFAULT false;
```

This preserves accounts, credentials, roles, and all other fields. It only clears the obsolete forced-reset flag for existing users and sets the future default to `false`. `prisma validate` passed. The migration was not executed.

Production verification required before applying it: confirm `202612170001_disable_forced_password_reset` is absent from `_prisma_migrations`, confirm the `portal_users.must_reset_password` column exists, then apply this migration once through the approved process and verify all rows are `false` and the default is `false`.

## ZIPs

- Backend: [hms-backend-prod.zip](E:/CH%20HOSPITAL%20MANAGEMENT%20SYSTEM/hms-backend-prod.zip) — 829,084 bytes — SHA-256 `02DA8812911F099B08D8294434F5745AB9FB6CC7ECE0DF59FEF24C0E5D7C8A61`
- Frontend: [hms-frontend-prod.zip](E:/CH%20HOSPITAL%20MANAGEMENT%20SYSTEM/hms-frontend-prod.zip) — 1,605,915 bytes — SHA-256 `AAF237C319BD253542598F605649C0D66CB884FFE96612193807D3A59178B6C4`

Backend ZIP contains only `dist/`, `prisma/`, `package.json`, and `package-lock.json`. Frontend compiled files are at ZIP root with `index.html`, `assets/`, `images/`, and `.htaccess`. Both archives contain no `.env`, `.env.*`, `.git`, `node_modules`, local database, backup, private-key file, or Pharmacy project files.

## Security review

The backend source has a fallback bridge-auth secret and a fallback local Pharmacy URL. The secret fallback is an actual production risk if `INTERNAL_BRIDGE_SECRET` is missing from production `.env`; production configuration must explicitly provide a unique secret. The local Pharmacy URL is not a credential but would misroute bridge calls if not overridden. Production `.env` was not inspected or modified, so explicit environment verification remains required.

## Deployment readiness

**READY FOR BUILD ARTIFACT HANDOFF, CONDITIONAL ON:** production environment verification for the bridge secret/Pharmacy URL and read-only migration-history verification before applying `202612170001`. No production deployment or database modification was performed.
