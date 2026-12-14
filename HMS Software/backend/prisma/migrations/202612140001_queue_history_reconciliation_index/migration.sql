-- Supports the exact doctor/shift/date history lookup used when a counter is
-- missing or behind immutable HospitalInvoice history.
CREATE INDEX "hospital_invoices_token_history_reconciliation_idx"
  ON "hospital_invoices"("encounter_type", "queue_date", "queue_shift_id", "doctor_staff_id", "queue_sequence");
