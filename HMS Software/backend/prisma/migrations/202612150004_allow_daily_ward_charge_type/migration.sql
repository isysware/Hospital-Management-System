-- The original daily-room migration restricted charge_type to room/bed only.
-- Daily ward accommodation is now a separate, valid charge type.
ALTER TABLE "admission_room_charge_log"
  DROP CONSTRAINT IF EXISTS "daily_room_charge_type";

ALTER TABLE "admission_room_charge_log"
  ADD CONSTRAINT "daily_room_charge_type"
  CHECK ("charge_type" IN ('ROOM_BED_DAILY', 'WARD_DAILY'));
