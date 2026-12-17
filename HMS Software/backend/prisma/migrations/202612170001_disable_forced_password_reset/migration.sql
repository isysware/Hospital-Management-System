-- Portal users do not use forced first-login password changes.
-- Normalize existing accounts as well as the column default for future accounts.
UPDATE "PortalUser"
SET "must_reset_password" = false
WHERE "must_reset_password" = true;

ALTER TABLE "PortalUser"
  ALTER COLUMN "must_reset_password" SET DEFAULT false;
