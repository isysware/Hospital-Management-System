-- Store the master shift active when an IPD admission is created.
-- Nullable keeps all existing admissions valid and preserves historical data.
ALTER TABLE "admission_records"
  ADD COLUMN IF NOT EXISTS "admission_shift_id" TEXT;

ALTER TABLE "admission_records"
  ADD CONSTRAINT "admission_records_admission_shift_id_fkey"
  FOREIGN KEY ("admission_shift_id") REFERENCES "shifts"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "admission_records_admission_shift_id_idx"
  ON "admission_records"("admission_shift_id");
