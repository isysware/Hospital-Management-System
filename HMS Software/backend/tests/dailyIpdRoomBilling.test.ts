import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Decimal } from '@prisma/client/runtime/library';

const { db, state } = vi.hoisted(() => {
  const state = {
    logs: [] as Array<{ chargeType: string; businessDate: Date; invoiceLineItemId: string }>,
    lines: [] as any[],
    nextLine: 1,
  };
  const db: any = {
    $queryRaw: vi.fn(),
    admissionRecord: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    bed: { findUnique: vi.fn() },
    ward: { findUnique: vi.fn() },
    admissionRoomChargeLog: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    hospitalInvoice: {
      findFirst: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      update: vi.fn(),
    },
    invoiceLineItem: {
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    serviceRate: { findFirst: vi.fn() },
    panelPatient: { findUnique: vi.fn() },
    bedTransferHistory: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  };
  return { db, state };
});

vi.mock('@/db/client', () => ({ prisma: db }));
vi.mock('@/shared/notifications', () => ({ notificationsService: { createNotification: vi.fn() } }));
vi.mock('@/modules/notifications/notifications.service', () => ({ notificationsService: { createNotification: vi.fn() } }));

import { admissionService } from '../src/modules/admission/admission.service';

describe('IPD timestamp accommodation billing', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    state.logs.length = 0;
    state.lines.length = 0;
    state.nextLine = 1;
    process.env.IPD_BILLING_SYSTEM_ACTOR_ID = 'system-actor';

    db.$transaction.mockImplementation(async (work: (tx: any) => Promise<unknown>) => work(db));
    db.$queryRaw.mockResolvedValue([]);
    db.admissionRecord.findMany.mockResolvedValue([{
      id: 'admission-1',
      bedId: 'bed-1',
      admittedAt: new Date('2026-12-13T12:00:00.000Z'),
      createdAt: new Date('2026-12-13T12:00:00.000Z'),
      roomChargeLogs: [],
      bed: {
        room: { dailyRoomRate: new Decimal(1000), ward: { fixedPrice: new Decimal(500) } },
        ward: null,
      },
    }]);
    db.admissionRecord.findUnique.mockResolvedValue({
      id: 'admission-1', bedId: 'bed-1', status: 'ACTIVE', dischargedAt: null,
      departmentId: 'department-1', panelPatientId: null, selfPayEncounterId: 'self-pay-1',
      panelPatient: null,
    });
    db.bed.findUnique.mockResolvedValue({
      id: 'bed-1', bedNumber: 'Bed 1',
      room: {
        id: 'room-1', name: 'Room A', dailyRoomRate: new Decimal(1000),
        ward: { id: 'ward-1', name: 'General Ward', fixedPrice: new Decimal(500), departmentId: 'department-1' },
      },
      ward: null,
    });
    db.hospitalInvoice.findFirst.mockResolvedValue({
      id: 'invoice-1', admissionRecordId: 'admission-1', panelPatientId: null,
      lines: [], paidTotal: new Decimal(0),
    });
    db.hospitalInvoice.findUniqueOrThrow.mockImplementation(async () => ({
      id: 'invoice-1', admissionRecordId: 'admission-1', panelPatientId: null,
      lines: [...state.lines], paidTotal: new Decimal(0),
    }));
    db.hospitalInvoice.update.mockResolvedValue({});
    db.invoiceLineItem.findMany.mockImplementation(async () => [...state.lines]);
    db.invoiceLineItem.create.mockImplementation(async ({ data }: any) => {
      const line = { id: `line-${state.nextLine++}`, ...data };
      state.lines.push(line);
      return line;
    });
    db.invoiceLineItem.update.mockImplementation(async ({ where, data }: any) => {
      const line = state.lines.find((item) => item.id === where.id);
      Object.assign(line, data);
      return line;
    });
    db.admissionRoomChargeLog.findFirst.mockImplementation(async ({ where }: any) =>
      state.logs.find((log) => log.chargeType === where.chargeType && log.businessDate.getTime() === where.businessDate.getTime()) ?? null);
    db.admissionRoomChargeLog.create.mockImplementation(async ({ data }: any) => {
      const log = { chargeType: data.chargeType ?? 'ROOM_BED_DAILY', businessDate: data.businessDate, invoiceLineItemId: data.invoiceLineItemId };
      state.logs.push(log);
      return log;
    });
    db.serviceRate.findFirst.mockResolvedValue({ id: 'room-bed-service' });
    db.bedTransferHistory.findFirst.mockResolvedValue(null);
  });

  it('posts one Ward and one Room/Bed charge on the 24-hour due cycle and aggregates quantities', async () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const result = await admissionService.runScheduledRoomCharges(now);

    expect(result).toMatchObject({ processed: 1, checked: 1, mode: 'ADMISSION_24_HOUR_CYCLE' });
    expect(state.logs.map((log) => log.chargeType).sort()).toEqual(['ROOM_BED_DAILY', 'WARD_DAILY']);
    expect(state.lines.map((line) => Number(line.quantity))).toEqual([1, 1]);

    // A retry sees both charge-type idempotency keys and cannot create a second
    // line or log for the same admission/date.
    db.admissionRecord.findMany.mockResolvedValue([{
      id: 'admission-1', bedId: 'bed-1', admittedAt: new Date('2026-12-13T12:00:00.000Z'),
      createdAt: new Date('2026-12-13T12:00:00.000Z'), roomChargeLogs: state.logs,
      bed: { room: { dailyRoomRate: new Decimal(1000), ward: { fixedPrice: new Decimal(500) } }, ward: null },
    }]);
    const retry = await admissionService.runScheduledRoomCharges(now);
    expect(retry.processed).toBe(0);
    expect(state.logs).toHaveLength(2);
    expect(state.lines).toHaveLength(2);
  });

  it('keeps Ward and Room/Bed independently repairable when one type is already logged', async () => {
    state.logs.push({ chargeType: 'WARD_DAILY', businessDate: new Date('2026-12-14T00:00:00.000Z'), invoiceLineItemId: 'line-ward' });
    state.lines.push({ id: 'line-ward', billingSource: 'ROOM_BED', descriptionSnapshot: 'Ward - General Ward', rateSnapshot: new Decimal(500), quantity: new Decimal(1), lineGross: new Decimal(500), discountAmount: new Decimal(0), lineNet: new Decimal(500), patientShare: new Decimal(500), panelReceivable: new Decimal(0) });

    const result = await admissionService.runScheduledRoomCharges(new Date('2026-12-14T12:00:00.000Z'));

    expect(result.processed).toBe(1);
    expect(state.logs.map((log) => log.chargeType).sort()).toEqual(['ROOM_BED_DAILY', 'WARD_DAILY']);
  });

  it('serializes concurrent scheduler executions through the transaction boundary', async () => {
    let transactionTail = Promise.resolve();
    db.$transaction.mockImplementation((work: (tx: any) => Promise<unknown>) => {
      const run = transactionTail.then(() => work(db));
      transactionTail = run.then(() => undefined, () => undefined);
      return run;
    });

    const now = new Date('2026-12-14T12:00:00.000Z');
    const [first, second] = await Promise.all([
      admissionService.runScheduledRoomCharges(now),
      admissionService.runScheduledRoomCharges(now),
    ]);

    expect(state.logs).toHaveLength(2);
    expect(state.lines).toHaveLength(2);
    expect(first.processed + second.processed).toBe(1);
  });
});
