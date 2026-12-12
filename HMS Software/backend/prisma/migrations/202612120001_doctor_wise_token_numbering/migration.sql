-- Add the doctor dimension to shift-wise token counters.
ALTER TABLE "shift_queue_sequences"
  ADD COLUMN "doctor_staff_id" TEXT;

-- The old keys allowed only one counter per encounter/shift/date.
DROP INDEX IF EXISTS "shift_queue_sequences_encounter_type_shift_id_business_date_key";
DROP INDEX IF EXISTS "shift_queue_sequences_encounter_type_shift_code_business_date_key";

CREATE UNIQUE INDEX "shift_queue_sequences_encounter_type_shift_id_business_date_doctor_staff_id_key"
  ON "shift_queue_sequences"("encounter_type", "shift_id", "business_date", "doctor_staff_id");

CREATE UNIQUE INDEX "shift_queue_sequences_encounter_type_shift_code_business_date_doctor_staff_id_key"
  ON "shift_queue_sequences"("encounter_type", "shift_code", "business_date", "doctor_staff_id");
