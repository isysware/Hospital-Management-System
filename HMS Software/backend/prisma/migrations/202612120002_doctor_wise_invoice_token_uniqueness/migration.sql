-- Allow the same token sequence for different doctors in the same shift.
DROP INDEX IF EXISTS "hospital_invoices_encounter_type_queue_date_queue_shift_id_queue_sequence_key";

CREATE UNIQUE INDEX "hospital_invoices_encounter_type_queue_date_queue_shift_id_queue_sequence_doctor_staff_id_key"
  ON "hospital_invoices"("encounter_type", "queue_date", "queue_shift_id", "queue_sequence", "doctor_staff_id");
