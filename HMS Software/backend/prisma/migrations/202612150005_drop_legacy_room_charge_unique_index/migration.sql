-- Remove the legacy standalone unique index left behind by the original
-- daily-room billing migration. The valid idempotency key now includes the
-- charge type so Ward and Room can both bill on the same date.
DROP INDEX IF EXISTS "admission_room_charge_log_admission_record_id_business_date_key";
