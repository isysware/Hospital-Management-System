-- A single invoice accommodation line aggregates daily quantity; each daily
-- charge log must therefore be allowed to reference that same line.
DROP INDEX IF EXISTS "admission_room_charge_log_invoice_line_item_id_key";
