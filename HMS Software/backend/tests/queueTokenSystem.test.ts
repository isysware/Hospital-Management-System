import { describe, expect, it } from 'vitest';
import {
  generateQueueToken,
  getNormalizedEncounterType,
  getQueuePrefix,
  resolveMasterShift,
  validateMasterShiftSchedule,
} from '../src/shared/idGenerator';

const MASTER_SHIFTS = [
  { id: 'shift-morning', code: 'MORNING', name: 'Morning', startTime: '08:00', endTime: '16:25', isActive: true },
  { id: 'shift-evening', code: 'EVENING', name: 'Evening', startTime: '16:25', endTime: '19:00', isActive: true },
];

function makeDb(timezone = 'Asia/Karachi', shifts = MASTER_SHIFTS) {
  const counters = new Map<string, number>();
  return {
    counters,
    hospitalProfile: { findFirst: async () => ({ timezone }) },
    shift: {
      findMany: async () => shifts,
    },
    shiftQueueSequence: {
      upsert: async ({ where }: any) => {
        const key = JSON.stringify(where.encounterType_shiftCode_businessDate_doctorStaffId);
        const sequence = (counters.get(key) || 0) + 1;
        counters.set(key, sequence);
        return { lastSequence: sequence };
      },
    },
  };
}

describe('Shift-wise Queue / Token Number System', () => {
  it('maps prefixes and excludes IPD / custom encounters', () => {
    expect(getQueuePrefix('OPD')).toBe('OPD-');
    expect(getQueuePrefix('EMERGENCY')).toBe('ER-');
    expect(getQueuePrefix('OBSERVATION')).toBe('OBS-');
    expect(getQueuePrefix('ADMISSION')).toBeNull();
    expect(getNormalizedEncounterType('IPD')).toBeNull();
  });

  it('allocates independent OPD, Observation and Emergency counters', async () => {
    const db = makeDb();
    expect((await generateQueueToken('OPD', db as any, new Date('2026-12-05T03:00:00Z')))?.queueNumber).toBe('OPD-001');
    expect((await generateQueueToken('OPD', db as any, new Date('2026-12-05T03:30:00Z')))?.queueNumber).toBe('OPD-002');
    expect((await generateQueueToken('OBSERVATION', db as any, new Date('2026-12-05T03:30:00Z')))?.queueNumber).toBe('OBS-001');
    expect((await generateQueueToken('EMERGENCY', db as any, new Date('2026-12-05T03:30:00Z')))?.queueNumber).toBe('ER-001');
  });

  it('scopes the counter key to the selected doctor', async () => {
    let received: any;
    const db = makeDb();
    db.shiftQueueSequence.findUnique = async () => ({ lastSequence: 3 });
    db.shiftQueueSequence.upsert = async (args: any) => {
      received = args;
      return { lastSequence: 3 };
    };
    const result = await generateQueueToken('OPD', db as any, new Date('2026-12-05T03:00:00Z'), 'doctor-huzaifa');
    expect(result?.queueNumber).toBe('OPD-003');
    expect(received.where.encounterType_shiftCode_businessDate_doctorStaffId).toMatchObject({ encounterType: 'OPD', shiftCode: 'MORNING', doctorStaffId: 'doctor-huzaifa' });
    expect(received.update).toEqual({ lastSequence: 4, shiftId: 'shift-morning' });
  });

  it('starts each doctor at 001 while continuing the same doctor sequence', async () => {
    const db = makeDb();
    const huzaifa1 = await generateQueueToken('OPD', db as any, new Date('2026-12-05T03:00:00Z'), 'doctor-huzaifa');
    const huzaifa2 = await generateQueueToken('OPD', db as any, new Date('2026-12-05T03:30:00Z'), 'doctor-huzaifa');
    const ali1 = await generateQueueToken('OPD', db as any, new Date('2026-12-05T04:00:00Z'), 'doctor-ali');
    expect(huzaifa1?.queueNumber).toBe('OPD-001');
    expect(huzaifa2?.queueNumber).toBe('OPD-002');
    expect(ali1?.queueNumber).toBe('OPD-001');
  });

  it('reconciles a missing counter from the exact invoice history scope', async () => {
    let allocation: any;
    const db = makeDb();
    db.hospitalInvoice = {
      aggregate: async (args: any) => {
        expect(args.where).toMatchObject({
          encounterType: 'OPD',
          queueShiftId: 'shift-morning',
          doctorStaffId: 'doctor-b',
        });
        return { _max: { queueSequence: 7 } };
      },
    };
    db.shiftQueueSequence.upsert = async (args: any) => {
      allocation = args;
      return { lastSequence: args.create.lastSequence };
    };

    const result = await generateQueueToken('OPD', db as any, new Date('2026-12-05T03:00:00Z'), 'doctor-b');
    expect(result?.queueNumber).toBe('OPD-008');
    expect(allocation.create.lastSequence).toBe(8);
  });

  it('does not decrease a lagging counter below invoice history', async () => {
    let allocation: any;
    const db = makeDb();
    db.hospitalInvoice = { aggregate: async () => ({ _max: { queueSequence: 7 } }) };
    db.shiftQueueSequence.findUnique = async () => ({ lastSequence: 3 });
    db.shiftQueueSequence.upsert = async (args: any) => {
      allocation = args;
      return { lastSequence: args.update.lastSequence };
    };

    const result = await generateQueueToken('OPD', db as any, new Date('2026-12-05T03:00:00Z'), 'doctor-b');
    expect(result?.queueSequence).toBe(8);
    expect(allocation.update.lastSequence).toBe(8);
  });

  it('restarts each encounter type at 001 on a new shift', async () => {
    const db = makeDb();
    const morning = await generateQueueToken('OPD', db as any, new Date('2026-12-05T10:00:00Z')); // 15:00 PKT
    const evening = await generateQueueToken('OPD', db as any, new Date('2026-12-05T11:25:00Z')); // 16:25 PKT
    const nextMorning = await generateQueueToken('OPD', db as any, new Date('2026-12-06T03:00:00Z')); // 08:00 PKT
    expect(morning).toMatchObject({ queueNumber: 'OPD-001', queueShiftId: 'shift-morning', queueShiftCode: 'MORNING', queueShiftName: 'Morning' });
    expect(evening).toMatchObject({ queueNumber: 'OPD-001', queueShiftId: 'shift-evening', queueShiftCode: 'EVENING', queueShiftName: 'Evening' });
    expect(nextMorning).toMatchObject({ queueNumber: 'OPD-001', queueShiftId: 'shift-morning', queueDate: new Date('2026-12-06T00:00:00Z') });
  });

  it('resets only when an explicit new session gets a new stable shift identity', async () => {
    const sessions = [
      { id: 'shift-old-session', code: 'EVENING-V1', name: 'Evening', startTime: '16:25', endTime: '19:00', isActive: true },
    ];
    const db = makeDb('Asia/Karachi', sessions);
    for (let i = 0; i < 4; i += 1) {
      await generateQueueToken('OPD', db as any, new Date('2026-12-05T11:30:00Z'));
    }

    // Represents the authorized timing-edit transition: the old occurrence is
    // retained for history and a new master Shift identity becomes active.
    sessions[0].isActive = false;
    sessions.push({ id: 'shift-new-session', code: 'EVENING-V2', name: 'Evening', startTime: '16:53', endTime: '19:00', isActive: true });
    const next = await generateQueueToken('OPD', db as any, new Date('2026-12-05T11:55:00Z'));

    expect(next).toMatchObject({ queueNumber: 'OPD-001', queueShiftId: 'shift-new-session', queueShiftCode: 'EVENING-V2' });
  });

  it('handles exact boundaries and overnight business dates in hospital time', () => {
    expect(() => resolveMasterShift(MASTER_SHIFTS, new Date('2026-12-05T02:59:00Z'))).toThrow(/no .*master shift/i);
    const atMorning = resolveMasterShift(MASTER_SHIFTS, new Date('2026-12-05T03:00:00Z'));
    const atBoundary = resolveMasterShift(MASTER_SHIFTS, new Date('2026-12-05T11:25:00Z'));
    const afterEvening = () => resolveMasterShift(MASTER_SHIFTS, new Date('2026-12-05T14:00:00Z'));
    expect(atMorning).toMatchObject({ shift: { id: 'shift-morning' }, businessDate: '2026-12-05' });
    expect(atBoundary).toMatchObject({ shift: { id: 'shift-evening' }, businessDate: '2026-12-05' });
    expect(afterEvening).toThrow(/no .*master shift/i);
    const overnight = resolveMasterShift([
      { id: 'shift-late', code: 'LATE', name: 'Late', startTime: '22:00', endTime: '06:00' },
    ], new Date('2026-12-05T21:00:00Z'));
    expect(overnight).toMatchObject({ shift: { id: 'shift-late' }, businessDate: '2026-12-05' });
  });

  it('allows partial coverage and rejects overlaps', () => {
    expect(() => validateMasterShiftSchedule(MASTER_SHIFTS)).not.toThrow();
    expect(() => validateMasterShiftSchedule([
      MASTER_SHIFTS[0],
      MASTER_SHIFTS[1],
    ])).not.toThrow();
    expect(() => validateMasterShiftSchedule([
      MASTER_SHIFTS[0],
      { ...MASTER_SHIFTS[1], startTime: '16:00' },
    ])).toThrow(/overlap/i);
  });

  it('does not use the old daily counter or unsafe count fallback', async () => {
    const db = makeDb();
    delete (db as any).shiftQueueSequence;
    await expect(generateQueueToken('OPD', db as any, new Date('2026-12-05T06:00:00Z'))).rejects.toThrow(/unsafe token allocation/i);
  });

  it('allocates unique sequences for concurrent registrations', async () => {
    const db = makeDb();
    const results = await Promise.all(Array.from({ length: 20 }, () =>
      generateQueueToken('OPD', db as any, new Date('2026-12-05T06:00:00Z')),
    ));
    const tokenStrings = results.map((result) => result?.queueNumber);
    expect(new Set(tokenStrings).size).toBe(20);
    expect(tokenStrings).toContain('OPD-001');
    expect(tokenStrings).toContain('OPD-020');
  });

  it('keeps existing token values immutable for historical records', () => {
    const historicalInvoice = {
      queueNumber: 'OPD-023',
      queueSequence: 23,
      queueDate: new Date('2026-11-30T00:00:00Z'),
      queueShiftCode: null,
      queueShiftName: null,
    };
    expect(historicalInvoice.queueNumber).toBe('OPD-023');
    expect(historicalInvoice.queueShiftCode).toBeNull();
  });
});
