-- Allow one daily ward line and one daily room/bed line for the same
-- admission/date while keeping each charge type idempotent.
ALTER TABLE "admission_room_charge_log"
  DROP CONSTRAINT IF EXISTS "admission_room_charge_log_admission_record_id_business_date_key";

ALTER TABLE "admission_room_charge_log"
  ADD CONSTRAINT "admission_room_charge_log_admission_record_id_business_date_charge_type_key"
  UNIQUE ("admission_record_id", "business_date", "charge_type");
