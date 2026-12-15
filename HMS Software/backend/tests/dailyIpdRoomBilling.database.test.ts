import 'dotenv/config';
import { describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';

const enabled = process.env.HMS_LOCAL_IPD_BILLING_QA === '1';

describe.skipIf(!enabled)('Local PostgreSQL IPD accommodation constraints (rollback-only)', () => {
  it('allows Ward and Room/Bed on one date but rejects a duplicate charge type', async () => {
    const db = new PrismaClient();
    const rollback = new Error('ROLLBACK_IPD_BILLING_QA_FIXTURE');
    try {
      await db.$transaction(async (tx) => {
        const admission = await tx.admissionRecord.findFirst({
          where: { hospitalInvoices: { some: {} } },
          select: { id: true },
        });
        if (!admission) return;

        const line = await tx.invoiceLineItem.findFirst({
          where: { hospitalInvoice: { admissionRecordId: admission.id } },
          select: { id: true },
        });
        if (!line) return;

        const businessDate = new Date('2099-01-15T00:00:00.000Z');
        const base = {
          admissionRecordId: admission.id,
          businessDate,
          invoiceLineItemId: line.id,
          postedBy: null,
          ratePosted: 1,
          billingDueAt: businessDate,
        };

        await tx.admissionRoomChargeLog.create({ data: { ...base, chargeType: 'WARD_DAILY' } });
        await tx.admissionRoomChargeLog.create({ data: { ...base, chargeType: 'ROOM_BED_DAILY' } });
        await expect(tx.admissionRoomChargeLog.create({ data: { ...base, chargeType: 'WARD_DAILY' } })).rejects.toMatchObject({ code: 'P2002' });

        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await db.$disconnect();
    }
  });
});
