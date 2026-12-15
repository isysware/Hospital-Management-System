-- Preserve the exact 24-hour cadence for each accommodation cycle. Existing
-- rows fall back to created_at in the scheduler, so this is additive.
ALTER TABLE "admission_room_charge_log"
  ADD COLUMN IF NOT EXISTS "billing_due_at" TIMESTAMP(3);
