import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/db/client';
import { addCalendarDays, dateOnlyUtc, DEFAULT_HOSPITAL_TIMEZONE, hospitalClock } from '@/shared/hospitalClock';

type PrismaClientOrTx = any;

/** Retries the complete token-producing transaction for transient serialization
 * or unique conflicts. The retry is bounded and never retries validation or
 * financial errors. */
export async function withQueueTokenTransaction<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(work);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (!['P2002', 'P2034'].includes(code ?? '') || attempt === 2) throw error;
    }
  }
  throw new Error('Token transaction retry exhausted');
}

/* Returns current 2-digit year (e.g. '26' for 2026). */
export function currentYear2(): string {
  return String(new Date().getFullYear()).slice(-2);
}

/* Generates a compact random uppercase alphanumeric string (excluding visually ambiguous characters 0, O, 1, I). */
export function compactRandom(length = 4): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let res = '';
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    res += chars[bytes[i]! % chars.length];
  }
  return res;
}

/* Generic helper for collision-safe sequential ID generation: Format: `${prefix}${String(seq).padStart(padLength, '0')}` -> e.g. `INV-26-0001` Falls back gracefully to `${prefix}${compactRandom()}` if DB is unavailable or mocked. */
async function generateSequentialId(
  tx: PrismaClientOrTx,
  modelName: string,
  field: string,
  prefix: string,
  padLength = 4,
): Promise<string> {
  const db = tx || prisma;
  const model = db?.[modelName];

  if (typeof model?.count === 'function') {
    try {
      const count = await model.count({
        where: { [field]: { startsWith: prefix } },
      });

      for (let offset = 1; offset <= 15; offset++) {
        const candidate = `${prefix}${String(count + offset).padStart(padLength, '0')}`;
        if (typeof model.findUnique === 'function') {
          const exists = await model.findUnique({
            where: { [field]: candidate },
            select: { id: true },
          });
          if (!exists) return candidate;
        } else if (typeof model.findFirst === 'function') {
          const exists = await model.findFirst({
            where: { [field]: candidate },
            select: { id: true },
          });
          if (!exists) return candidate;
        } else {
          return candidate;
        }
      }
    } catch {
      // Fall through to compact random fallback
    }
  }

  return `${prefix}${compactRandom(padLength)}`;
}

/* Short Invoice Number: e.g. `INV-26-0001` */
export async function generateInvoiceNumber(tx?: PrismaClientOrTx): Promise<string> {
  const prefix = `INV-${currentYear2()}-`;
  return generateSequentialId(tx, 'hospitalInvoice', 'invoiceNumber', prefix, 4);
}

/* Short Receipt Number: e.g. `REC-26-0001` */
export async function generateReceiptNumber(tx?: PrismaClientOrTx): Promise<string> {
  const prefix = `REC-${currentYear2()}-`;
  return generateSequentialId(tx, 'paymentReceipt', 'receiptNumber', prefix, 4);
}

/* Professional Medical Record Number (MRN): e.g. `MR-000001` Lifelong patient identifier without year prefix. A patient is EITHER a `PanelPatient` OR a `SelfPayEncounter` row, but both draw from this one shared sequence — a self-pay visitor and a panel patient must never be handed the same MR number. `generateSequentialId` only checks one model, so this counts and probes across both. */
export async function generateMrNumber(tx?: PrismaClientOrTx): Promise<string> {
  const db = tx || prisma;
  const prefix = 'MR-';
  const padLength = 6;

  try {
    const [panelCount, selfPayCount] = await Promise.all([
      db.panelPatient.count({ where: { mrNumber: { startsWith: prefix } } }),
      db.selfPayEncounter.count({ where: { mrNumber: { startsWith: prefix } } }),
    ]);
    const baseCount = panelCount + selfPayCount;

    for (let offset = 1; offset <= 15; offset++) {
      const candidate = `${prefix}${String(baseCount + offset).padStart(padLength, '0')}`;
      const [existsPanel, existsSelfPay] = await Promise.all([
        db.panelPatient.findUnique({ where: { mrNumber: candidate }, select: { id: true } }),
        db.selfPayEncounter.findUnique({ where: { mrNumber: candidate }, select: { id: true } }),
      ]);
      if (!existsPanel && !existsSelfPay) return candidate;
    }
  } catch {
    // Fall through to compact random fallback
  }

  return `${prefix}${compactRandom(padLength)}`;
}

/* Short Admission Number: e.g. `ADM-26-0001` */
export async function generateAdmissionNumber(tx?: PrismaClientOrTx): Promise<string> {
  const prefix = `ADM-${currentYear2()}-`;
  return generateSequentialId(tx, 'admissionRecord', 'admissionNumber', prefix, 4);
}

/* Short Panel Remittance Number: e.g. `PRM-26-0001` */
export async function generateRemittanceNumber(tx?: PrismaClientOrTx): Promise<string> {
  const prefix = `PRM-${currentYear2()}-`;
  return generateSequentialId(tx, 'panelRemittance', 'remittanceNumber', prefix, 4);
}

/* Short Medicine Request Number: e.g. `REQ-0001` */
export async function generateMedicineRequestNumber(tx?: PrismaClientOrTx): Promise<string> {
  const prefix = 'REQ-';
  return generateSequentialId(tx, 'pharmacyClearance', 'medicineRequestNumber', prefix, 4);
}

/* Short Admission Final Bill Number: e.g. `FBL-26-0001` — generated exactly once per admission by `admissionBillingService.generateFinalBill`. */
export async function generateFinalBillNumber(tx?: PrismaClientOrTx): Promise<string> {
  const prefix = `FBL-${currentYear2()}-`;
  return generateSequentialId(tx, 'admissionRecord', 'finalBillNumber', prefix, 4);
}

/* Expense Number: e.g. `EXP-26-0001` */
export async function generateExpenseNumber(tx?: PrismaClientOrTx): Promise<string> {
  const prefix = `EXP-${currentYear2()}-`;
  return generateSequentialId(tx, 'expense', 'expenseNumber', prefix, 4);
}

export interface QueueTokenResult {
  queueNumber: string;
  queueSequence: number;
  queueDate: Date;
  queueShiftId: string;
  queueShiftCode: string;
  queueShiftName: string;
}

export interface MasterShiftDefinition {
  id: string;
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  isActive?: boolean;
}

function minutesOf(value: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(`Invalid token shift time: ${value}`);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new Error(`Invalid token shift time: ${value}`);
  return hour * 60 + minute;
}

export function validateMasterShiftSchedule(shifts: MasterShiftDefinition[]): void {
  const active = shifts.filter((shift) => shift.isActive !== false);
  if (active.length === 0) throw new Error('No active master shifts are configured for token registration');

  const occupied = new Array<boolean>(24 * 60).fill(false);
  for (const shift of active) {
    const start = minutesOf(shift.startTime);
    const end = minutesOf(shift.endTime);
    if (start === end) throw new Error(`Token shift ${shift.code} cannot run for 24 hours`);
    let minute = start;
    do {
      if (occupied[minute]) throw new Error('Token shifts cannot overlap');
      occupied[minute] = true;
      minute = (minute + 1) % (24 * 60);
    } while (minute !== end);
  }
}

function containsMinute(shift: MasterShiftDefinition, minute: number): boolean {
  const start = minutesOf(shift.startTime);
  const end = minutesOf(shift.endTime);
  if (start < end) return minute >= start && minute < end;
  return minute >= start || minute < end;
}

export function resolveMasterShift(shifts: MasterShiftDefinition[], now: Date, timezone = DEFAULT_HOSPITAL_TIMEZONE) {
  validateMasterShiftSchedule(shifts);
  const local = hospitalClock(now, timezone);
  const active = shifts.filter((shift) => shift.isActive !== false);
  const shift = active.find((candidate) => containsMinute(candidate, local.minutes));
  if (!shift) throw new Error(`No applicable active master shift for ${local.date} at ${String(Math.floor(local.minutes / 60)).padStart(2, '0')}:${String(local.minutes % 60).padStart(2, '0')} in ${timezone}`);

  const start = minutesOf(shift.startTime);
  const end = minutesOf(shift.endTime);
  const crossesMidnight = end <= start;
  const businessDate = crossesMidnight && local.minutes < end
    ? addCalendarDays(local.date, -1)
    : local.date;
  return { shift, localDate: local.date, businessDate, crossesMidnight };
}

/** Resolve the master shift active at a timestamp for non-token workflows (for example IPD intake). */
export async function resolveCurrentMasterShift(db: PrismaClientOrTx, at = new Date()) {
  const timezone = await getHospitalTimezone(db);
  const shifts = await loadMasterShifts(db);
  return resolveMasterShift(shifts, at, timezone).shift;
}

async function getHospitalTimezone(db: PrismaClientOrTx): Promise<string> {
  if (typeof db?.hospitalProfile?.findFirst !== 'function') return DEFAULT_HOSPITAL_TIMEZONE;
  try {
    const row = await db.hospitalProfile.findFirst({ select: { timezone: true } });
    return row?.timezone || DEFAULT_HOSPITAL_TIMEZONE;
  } catch {
    return DEFAULT_HOSPITAL_TIMEZONE;
  }
}

async function loadMasterShifts(db: PrismaClientOrTx): Promise<MasterShiftDefinition[]> {
  if (typeof db?.shift?.findMany !== 'function') {
    throw new Error('Master shift configuration is unavailable; refusing token allocation');
  }

  const rows = await db.shift.findMany({
    where: { isActive: true },
    orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
    select: { id: true, code: true, name: true, startTime: true, endTime: true, isActive: true },
  });
  const shifts = rows.map((row: MasterShiftDefinition) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    startTime: row.startTime,
    endTime: row.endTime,
    isActive: row.isActive,
  }));
  validateMasterShiftSchedule(shifts);
  return shifts;
}

async function lockQueueCounter(db: PrismaClientOrTx, key: string): Promise<void> {
  // The lock is transaction-scoped. In production this function is called with
  // the same Prisma transaction that creates the invoice, so a failed invoice
  // rolls back both the counter and the token allocation.
  if (typeof db?.$executeRaw === 'function') {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
}

export function getQueuePrefix(encounterType: string): string | null {
  const norm = String(encounterType || '').toUpperCase();
  if (norm === 'OPD') return 'OPD-';
  if (norm === 'EMERGENCY' || norm === 'ER') return 'ER-';
  if (norm === 'OBSERVATION' || norm === 'OBS') return 'OBS-';
  // Custom billing, IPD, and unsupported encounter types do not get queue tokens
  return null;
}

export function getNormalizedEncounterType(encounterType: string): 'OPD' | 'EMERGENCY' | 'OBSERVATION' | null {
  const norm = String(encounterType || '').toUpperCase();
  if (norm === 'OPD') return 'OPD';
  if (norm === 'EMERGENCY' || norm === 'ER') return 'EMERGENCY';
  if (norm === 'OBSERVATION' || norm === 'OBS') return 'OBSERVATION';
  return null;
}

/* Generates an automated, shift/date/doctor-scoped Queue/Token Number for
 * OPD, ER, and Observation encounters. Strictly NEVER generates a token for
 * IPD / Admission. The advisory lock makes history reconciliation and the
 * counter mutation one serialized operation; both are in the caller's
 * transaction, so a failed invoice cannot consume a committed token. */
export async function generateQueueToken(
  encounterType: string,
  tx?: PrismaClientOrTx,
  targetDate?: Date,
  doctorStaffId?: string,
): Promise<QueueTokenResult | null> {
  const normType = getNormalizedEncounterType(encounterType);
  const prefix = getQueuePrefix(encounterType);
  if (!normType || !prefix) {
    return null; // IPD / Admission or unsupported encounter types do not get queue tokens
  }

  const db = tx || prisma;
  const d = targetDate || new Date();
  const timezone = await getHospitalTimezone(db);
  const shifts = await loadMasterShifts(db);
  const resolved = resolveMasterShift(shifts, d, timezone);
  const queueDate = dateOnlyUtc(resolved.businessDate);

  if (typeof db?.shiftQueueSequence?.upsert !== 'function') {
    throw new Error('Shift queue counter is unavailable; refusing unsafe token allocation');
  }

  const counterKey = [normType, resolved.shift.id, queueDate.toISOString().slice(0, 10), doctorStaffId ?? 'NULL'].join('|');
  await lockQueueCounter(db, counterKey);

  // Reconcile from immutable invoices before every allocation. This covers a
  // missing counter and a counter that is behind historical invoice data.
  const history = typeof db?.hospitalInvoice?.aggregate === 'function'
    ? await db.hospitalInvoice.aggregate({
      where: {
        encounterType: normType,
        queueShiftId: resolved.shift.id,
        queueDate,
        doctorStaffId: doctorStaffId ?? null,
      },
      _max: { queueSequence: true },
    })
    : null;
  const historicalMax = Number(history?._max?.queueSequence ?? 0);
  const compoundKey = {
    encounterType_shiftCode_businessDate_doctorStaffId: {
      encounterType: normType,
      shiftCode: resolved.shift.code,
      businessDate: queueDate,
      doctorStaffId: doctorStaffId ?? null,
    },
  };
  const current = typeof db.shiftQueueSequence.findUnique === 'function'
    ? await db.shiftQueueSequence.findUnique({ where: compoundKey, select: { lastSequence: true } })
    : null;
  const nextSequence = Math.max(Number(current?.lastSequence ?? 0), historicalMax) + 1;

  const record = await db.shiftQueueSequence.upsert({
    where: {
      // `shift_code` is the legacy-stable key. Rows created before the master
      // Shift migration can have a null `shift_id`; using the newer shiftId
      // key would miss those rows and collide on the existing shiftCode key.
      encounterType_shiftCode_businessDate_doctorStaffId: {
        encounterType: normType,
        shiftCode: resolved.shift.code,
        businessDate: queueDate,
        doctorStaffId: doctorStaffId ?? null,
      },
    },
    create: {
      encounterType: normType,
      shiftId: resolved.shift.id,
      shiftCode: resolved.shift.code,
      doctorStaffId: doctorStaffId ?? null,
      businessDate: queueDate,
      lastSequence: nextSequence,
    },
    // Never decrease/reset a counter. The lock makes this reconciliation
    // safe with simultaneous registrations for the same doctor/session.
    update: { lastSequence: nextSequence, shiftId: resolved.shift.id },
    select: { lastSequence: true },
  });
  const sequence = record.lastSequence;

  const queueNumber = `${prefix}${String(sequence).padStart(3, '0')}`;
  return {
    queueNumber,
    queueSequence: sequence,
    queueDate,
    queueShiftId: resolved.shift.id,
    queueShiftCode: resolved.shift.code,
    queueShiftName: resolved.shift.name,
  };
}

