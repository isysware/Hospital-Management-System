import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { generateQueueToken } from '../src/shared/idGenerator';

const enabled = process.env.HMS_LOCAL_QUEUE_QA === '1';

function localDateTimeToUtc(date: string, time: string, timezone: string): Date {
  const naive = Date.parse(`${date}T${time}:00Z`);
  let result = new Date(naive);
  for (let i = 0; i < 4; i += 1) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(result);
    const get = (key: string) => Number(parts.find((part) => part.type === key)?.value);
    const represented = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    if (represented === naive) break;
    result = new Date(result.getTime() + naive - represented);
  }
  return result;
}

describe.skipIf(!enabled)('Local PostgreSQL doctor-wise token allocation (rollback-only)', () => {
  it('uses the generated Prisma compound key atomically without persisting counters', async () => {
    const db = new PrismaClient();
    const rollback = new Error('ROLLBACK_QUEUE_QA_FIXTURE');
    try {
      await db.$transaction(async (tx) => {
        const profile = await tx.hospitalProfile.findFirst({ select: { timezone: true } });
        const shifts = await tx.shift.findMany({ where: { isActive: true }, orderBy: [{ startTime: 'asc' }, { id: 'asc' }] });
        expect(shifts.length).toBeGreaterThan(0);
        const shift = shifts[0]!;
        const targetDate = localDateTimeToUtc('2099-01-15', shift.startTime, profile?.timezone || 'Asia/Karachi');
        const doctorA = randomUUID();
        const doctorB = randomUUID();

        const first = await generateQueueToken('OPD', tx, targetDate, doctorA);
        const second = await generateQueueToken('OPD', tx, targetDate, doctorA);
        const otherDoctor = await generateQueueToken('OPD', tx, targetDate, doctorB);

        expect(first?.queueNumber).toBe('OPD-001');
        expect(second?.queueNumber).toBe('OPD-002');
        expect(otherDoctor?.queueNumber).toBe('OPD-001');
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await db.$disconnect();
    }
  });
});
