import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { PrismaClient, Prisma } from '@prisma/client';

// Explicit opt-in + exact local-host gate BEFORE constructing/connecting any client.
const enabled = process.env.HMS_LOCAL_REPORT_QA === '1';
describe.skipIf(!enabled)('Local PostgreSQL overview reconciliation (rollback-only fixtures)', () => {
  it('reconciles canonical invoice, receipt and panel ledgers across OPD/OBS/ER without persisting fixtures', async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/chss_hms') throw new Error('QA refuses non-local or unexpected database');
    const db = new PrismaClient();
    const { overviewSalesSummaryService: service } = await import('@/modules/reports/overviewSalesSummary.service');
    const prefix = 'qa-summary-' + randomUUID();
    const rollback = new Error('ROLLBACK_QA_FIXTURES');
    let checks = 0;
    try {
      await db.$transaction(async tx => {
        const profile = await tx.hospitalProfile.findFirst();
        expect(profile?.timezone || 'Asia/Karachi').toBe('Asia/Karachi');
        const user = await tx.portalUser.create({ data: { username: prefix, passwordHash: 'not-a-login-hash', role: 'ADMIN' } });
        const patient = await tx.selfPayEncounter.create({ data: { mrNumber: prefix, fullName: 'QA rollback fixture' } });
        const panel = await tx.corporatePanel.create({ data: { organizationName: prefix } });
        const panelPatient = await tx.panelPatient.create({ data: { mrNumber: prefix + '-panel', fullName: 'QA panel', corporatePanelId: panel.id } });
        const provider = await tx.outsourcedProvider.create({ data: { name: 'QA External Diagnostics', allowedPaymentMethods: ['CASH'] } });
        const internal = await tx.department.create({ data: { code: prefix + '-a', name: 'QA consultation', departmentType: 'CLINICAL' } });
        const external = await tx.department.create({ data: { code: prefix + '-b', name: 'QA outsourced diagnostics', departmentType: 'DIAGNOSTIC', fulfillmentOwnership: 'OUTSOURCED', outsourcedProviderId: provider.id } });
        await tx.department.create({ data: { code: prefix + '-unused', name: 'QA unbilled', departmentType: 'OTHER' } });
        const rate = await tx.serviceRate.create({ data: { code: prefix, name: 'QA external rate', departmentId: external.id, providerType: 'OUTSOURCED', billingUnit: 'service', standardRate: 200 } });
        const ids: string[] = [];
        const start = new Date('2040-06-01T19:00:00Z'), middle = new Date('2040-06-02T07:00:00Z'), previous = new Date('2040-06-01T07:00:00Z'), next = new Date('2040-06-02T19:00:00Z');
        async function invoice(type: 'OPD' | 'OBSERVATION' | 'EMERGENCY', lines: Array<{ gross: number; discount?: number; pharmacy?: boolean; external?: boolean; panel?: number }>, createdAt = middle, isPanel = false, status: 'UNPAID' | 'VOID' = 'UNPAID') {
          const total = lines.reduce((s,l) => s + l.gross - (l.discount || 0), 0), panelTotal = lines.reduce((s,l) => s + (l.panel || 0), 0);
          const inv = await tx.hospitalInvoice.create({ data: { invoiceNumber: prefix + ids.length, sourceType: 'WALK_IN', encounterType: type, departmentId: internal.id, createdAt, status,
            ...(isPanel ? { panelPatientId: panelPatient.id, corporatePanelId: panel.id } : { selfPayEncounterId: patient.id }), subtotal: lines.reduce((s,l) => s+l.gross,0), discountTotal: lines.reduce((s,l)=>s+(l.discount||0),0), total, patientShare: total-panelTotal, panelReceivable: panelTotal,
            lines: { create: lines.map(l => ({ rateSnapshot: l.gross, lineGross: l.gross, discountAmount: l.discount || 0, lineNet: l.gross-(l.discount||0), patientShare: l.gross-(l.discount||0)-(l.panel||0), panelReceivable: l.panel || 0,
              billingSource: l.pharmacy ? 'PHARMACY' : l.external ? 'OUTSOURCED_SERVICE' : 'HOSPITAL_SERVICE', serviceRateId: l.external ? rate.id : undefined })) } } }); ids.push(inv.id); return inv;
        }
        let seq = 0;
        async function receipt(id: string, amount: number, method: 'CASH'|'ONLINE' = 'CASH', at = middle, reversed = false) {
          return tx.paymentReceipt.create({ data: { receiptNumber: prefix + '-r' + seq++, hospitalInvoiceId: id, amount, method, paymentAccount: method === 'ONLINE' ? 'QA named wallet' : null, collectedById: user.id, collectedAt: at, isReversed: reversed } });
        }
        async function remit(id: string, amount: number, at: Date) {
          return tx.panelRemittance.create({ data: { remittanceNumber: prefix + '-p' + seq++, corporatePanelId: panel.id, amount, method: 'BANK', receivedById: user.id, receivedAt: at, allocations: { create: { hospitalInvoiceId: id, allocatedAmount: amount } } } });
        }
        // Restrict reads to newly inserted fixture IDs; all finance math and joins run on real PostgreSQL.
        let readCount = 0;
        const reader = new Proxy(tx, { get(target, key) {
          if (key === 'hospitalProfile') return { findFirst: (args: any) => { readCount++; return target.hospitalProfile.findFirst(args); } };
          if (key === 'hospitalInvoice') return { findMany: (args: any) => { readCount++; return target.hospitalInvoice.findMany({ ...args, where: { AND: [args.where, { id: { in: ids } }] } }); } };
          if (key === 'paymentReceipt') return { findMany: (args: any) => { readCount++; return target.paymentReceipt.findMany({ ...args, where: { AND: [args.where, { collectedById: user.id }] } }); } };
          throw new Error('Report attempted non-read operation: ' + String(key));
        } }) as Prisma.TransactionClient;
        const query = { preset: 'custom' as const, fromDate: '2040-06-02', toDate: '2040-06-02' };
        for (const type of ['OPD','OBSERVATION','EMERGENCY'] as const) {
          const a = await invoice(type, [{ gross: 100, discount: 10 }, { gross: 200, discount: 20, external: true }], start);
          await receipt(a.id, 100); await receipt(a.id, 50, 'ONLINE'); await receipt(a.id, -20); await receipt(a.id, 999, 'CASH', middle, true);
          const mixed = await invoice(type, [{ gross: 100 }, { gross: 100, pharmacy: true }]); await receipt(mixed.id, 100);
          const pharmacy = await invoice(type, [{ gross: 900, pharmacy: true }]); await receipt(pharmacy.id, 900); await receipt(pharmacy.id, -100);
          const old = await invoice(type, [{ gross: 80 }], previous); await receipt(old.id, 40); await receipt(old.id, -10, 'CASH', next);
          const p = await invoice(type, [{ gross: 100, panel: 80 }], previous, true); await receipt(p.id, 20, 'CASH', previous); await remit(p.id, 30, previous); await remit(p.id, 20, middle); await remit(p.id, 30, next);
          const full = await invoice(type, [{ gross: 40 }]); await receipt(full.id, 40); await receipt(full.id, -40);
          const voided = await invoice(type, [{ gross: 60 }], middle, false, 'VOID'); await receipt(voided.id, 60); await receipt(voided.id, -60);
          await invoice(type, [{ gross: 999 }], next);
          await invoice(type, [{ gross: 25, discount: 25, external: true }]);
          const before = await tx.paymentReceipt.count({ where: { collectedById: user.id } });
          const result = await service.getReport({ ...query, encounterType: type }, reader);
          expect(result.billing).toMatchObject({ grossSale: 465, discounts: 55, netSale: 410, voidedInvoiceCount: 1 });
          expect(result.counts).toEqual({ invoiceCount: 4, uniquePatientCount: 1 });
          expect(result.breakdown.map(d => d.label).sort()).toEqual(['QA consultation','QA outsourced diagnostics']);
          expect(result.breakdown.find(d => d.departmentId === external.id)).toMatchObject({ grossSale: 225, discounts: 45, netSale: 180, providerName: provider.name });
          expect(result.collections.netPosted).toBe(220); expect(result.refunds.postedInPeriod).toBe(120); expect(result.refunds.count).toBe(3);
          expect(result.collections.byMethod).toEqual([{ method: 'CASH', amount: 170 }, { method: 'ONLINE', amount: 50 }]);
          expect(result.collections.byAccount[0]).toEqual({ account: 'ONLINE: QA named wallet', amount: 50 });
          expect(result.panel).toEqual({ receivablesBilled: 0, realizedRemittances: 20, outstandingAsOfEnd: 0 });
          expect(result.outstandingAsOfEnd).toBe(190); expect(result.reconciliation.lineNetDifference).toBe(0);
          expect(result.period.start).toBe('2040-06-01T19:00:00.000Z');
          expect(await tx.paymentReceipt.count({ where: { collectedById: user.id } })).toBe(before);
          const panelOnly = await service.getReport({ ...query, encounterType: type, payerType: 'PANEL' }, reader);
          expect(panelOnly.collections.netPosted).toBe(0); expect(panelOnly.outstandingAsOfEnd).toBe(0);
          const voidOnly = await service.getReport({ ...query, encounterType: type, status: 'VOID' }, reader);
          expect(voidOnly.billing.netSale).toBe(0); expect(voidOnly.refunds.postedInPeriod).toBe(60);
          const empty = await service.getReport({ ...query, fromDate: '2030-01-01', toDate: '2030-01-01', encounterType: type }, reader);
          expect(empty.counts.invoiceCount).toBe(0); expect(empty.outstandingAsOfEnd).toBe(0);
          const tomorrow = await service.getReport({ ...query, fromDate: '2040-06-03', toDate: '2040-06-03', encounterType: type }, reader);
          expect(tomorrow.billing.netSale).toBe(999);
          expect(tomorrow.refunds.postedInPeriod).toBe(10);
          expect(tomorrow.collections.netPosted).toBe(-10);
          expect(tomorrow.panel.realizedRemittances).toBe(30);
          vi.useFakeTimers({ toFake: ['Date'] });
          try {
            vi.setSystemTime(middle);
            const today = await service.getReport({ preset: 'today', encounterType: type }, reader);
            expect(today).toEqual(result);
            const overall = await service.getReport({ preset: 'all', encounterType: type }, reader);
            expect(overall.billing.netSale).toBe(590);
            expect(overall.outstandingAsOfEnd).toBe(260);
            expect(overall.panel).toEqual({ receivablesBilled: 80, realizedRemittances: 50, outstandingAsOfEnd: 30 });
            expect(overall.period.start).toBeNull();
            expect(overall.period.label).toContain('Overall');
          } finally { vi.useRealTimers(); }
          checks++;
        }
        const currentPanel = await invoice('EMERGENCY', [{ gross: 1000, panel: 800 }], middle, true);
        await receipt(currentPanel.id, 200); await remit(currentPanel.id, 300, middle);
        const currentPanelReport = await service.getReport({ ...query, encounterType: 'EMERGENCY' }, reader);
        expect(currentPanelReport.panel.outstandingAsOfEnd).toBe(500);
        expect(currentPanelReport.outstandingAsOfEnd).toBe(690);
        const appointment = await tx.appointment.create({ data: { selfPayEncounterId: patient.id, departmentId: internal.id, slotAt: middle, estimatedAmount: 35 } });
        const advance = await tx.paymentReceipt.create({ data: { receiptNumber: prefix + '-advance', appointmentId: appointment.id, amount: 35, method: 'CASH', collectedById: user.id, collectedAt: middle } });
        const advanceReport = await service.getReport({ ...query, encounterType: 'OPD' }, reader);
        expect(advanceReport.collections.netPosted).toBe(255); expect(advanceReport.collections.unallocatedAdvances).toBe(35);
        await tx.paymentReceipt.update({ where: { id: advance.id }, data: { hospitalInvoiceId: ids[0] } });
        const linkedReport = await service.getReport({ ...query, encounterType: 'OPD' }, reader);
        expect(linkedReport.collections.netPosted).toBe(255); expect(linkedReport.collections.unallocatedAdvances).toBe(0);
        const provider2 = await tx.outsourcedProvider.create({ data: { name: 'QA Second Provider', allowedPaymentMethods: [] } });
        const external2 = await tx.department.create({ data: { code: prefix + '-c', name: 'QA second outsourced service', departmentType: 'DIAGNOSTIC', fulfillmentOwnership: 'OUTSOURCED', outsourcedProviderId: provider2.id } });
        const rate2 = await tx.serviceRate.create({ data: { code: prefix + '-rate2', name: 'QA second rate', departmentId: external2.id, providerType: 'OUTSOURCED', billingUnit: 'service', standardRate: 0.03 } });
        const cents = await tx.hospitalInvoice.create({ data: { invoiceNumber: prefix + '-cents', sourceType: 'WALK_IN', encounterType: 'OPD', selfPayEncounterId: patient.id, createdAt: middle, total: 0.03, patientShare: 0.03,
          lines: { create: { serviceRateId: rate2.id, billingSource: 'OUTSOURCED_SERVICE', rateSnapshot: 0.03, lineGross: 0.03, lineNet: 0.03, patientShare: 0.03 } } } });
        ids.push(cents.id); await receipt(cents.id, 0.01); await receipt(cents.id, 0.02, 'ONLINE');
        const multi = await service.getReport({ ...query, encounterType: 'OPD' }, reader);
        expect(multi.breakdown.find(d => d.departmentId === external2.id)).toMatchObject({ providerName: 'QA Second Provider', netSale: 0.03 });
        expect(multi.collections.netPosted).toBe(255.03);
        expect(readCount).toBeGreaterThan(20);
        throw rollback;
      }, { timeout: 60000 });
    } catch (error) { if (error !== rollback) throw error; }
    finally {
      expect(await db.hospitalInvoice.count({ where: { invoiceNumber: { startsWith: prefix } } })).toBe(0);
      expect(await db.portalUser.count({ where: { username: prefix } })).toBe(0);
      await db.$disconnect();
    }
    expect(checks).toBe(3);
    console.log('OPD/OBS/ER: selected-date outstanding 190 (panel 0), overall outstanding 260 (panel 30). Selected ER panel invoice retains its own 500 due. All fixtures rolled back.');
  }, 90000);
  it('reads existing local ledgers under PostgreSQL READ ONLY without business-record writes', async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/chss_hms') throw new Error('Local database required');
    const { prisma } = await import('@/db/client');
    const { overviewSalesSummaryService: service } = await import('@/modules/reports/overviewSalesSummary.service');
    let checking = false;
    const operations: string[] = [];
    prisma.$use(async (params, next) => {
      if (checking) {
        operations.push(params.action);
        if (params.model && !['findFirst','findMany','findUnique','count','aggregate'].includes(params.action)) throw new Error('Business write during report: ' + params.action);
      }
      return next(params);
    });
    const before = await Promise.all([prisma.hospitalInvoice.count(), prisma.paymentReceipt.count(), prisma.shift.count(), prisma.panelRemittance.count()]);
    checking = true;
    try {
      for (const encounterType of ['OPD','OBSERVATION','EMERGENCY'] as const) {
        const r = await service.getReport({ preset: 'today', encounterType });
        expect(r.breakdown.reduce((s,g) => s + g.netSale, 0)).toBeCloseTo(r.billing.netSale, 2);
        expect(r.collections.byMethod.reduce((s,g) => s + g.amount, 0)).toBeCloseTo(r.collections.netPosted, 2);
        const selected = await prisma.hospitalInvoice.findMany({ where: { encounterType, status: { not: 'VOID' }, lines: { some: { billingSource: { not: 'PHARMACY' } } }, createdAt: { lte: new Date() } }, select: { id: true }, take: 5 });
        const cohort = await service.getReport({ preset: 'all', encounterType, invoiceIds: selected.map(row => row.id) });
        expect(cohort.counts.invoiceCount).toBe(selected.length);
        expect(cohort.breakdown.reduce((s,g) => s + g.netSale, 0)).toBeCloseTo(cohort.billing.netSale, 2);
        expect(cohort.collections.byMethod.reduce((s,g) => s + g.amount, 0)).toBeCloseTo(cohort.collections.netPosted, 2);
      }
    } finally { checking = false; }
    expect(operations).toContain('executeRaw'); // SET TRANSACTION READ ONLY
    const after = await Promise.all([prisma.hospitalInvoice.count(), prisma.paymentReceipt.count(), prisma.shift.count(), prisma.panelRemittance.count()]);
    expect(after).toEqual(before);
    console.log('Existing local OPD/OBS/ER reports read successfully; invoice/receipt/shift/remittance counts unchanged; read-only transaction enforced.');
  }, 90000);
});
