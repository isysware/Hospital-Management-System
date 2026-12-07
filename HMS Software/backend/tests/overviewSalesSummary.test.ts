import { describe, it, expect, vi } from 'vitest';
vi.mock('@/db/client', () => ({ prisma: {} }));
import { localDateStartUtc, resolveHospitalRange } from '@/modules/reports/overviewSalesSummary.service';
import { overviewSalesSummaryQuerySchema } from '@/modules/reports/frontdeskReports.schemas';
import { overviewSalesSummaryCohortSchema } from '@/modules/reports/frontdeskReports.schemas';
import { authorize } from '@/middleware/authorize';
import express from 'express';
import { once } from 'node:events';
import router from '@/modules/reports/reports.routes';
import { overviewSalesSummaryService } from '@/modules/reports/overviewSalesSummary.service';

describe('Overview sales range and authorization regression', () => {
  it('no dates defaults to overall without an artificial lower cutoff', () => {
    const query = overviewSalesSummaryQuerySchema.parse({ encounterType: 'OPD' });
    expect(query.preset).toBe('all');
    const now = new Date('2026-12-05T10:00:00Z');
    const range = resolveHospitalRange(query, 'Asia/Karachi', now);
    expect(range.start).toBeNull(); expect(range.end).toEqual(now); expect(range.label).toContain('Overall');
  });
  it('actual report route enforces management roles and validates dates over local HTTP', async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { if (req.headers['x-qa-role']) (req as any).user = { role: req.headers['x-qa-role'] }; next(); });
    app.use('/api/v1/reports', router);
    app.use((err: any, _req: any, res: any, _next: any) => res.status(err.statusCode || (err.name === 'ZodError' ? 400 : 500)).json({ error: err.message }));
    const report = vi.spyOn(overviewSalesSummaryService, 'getReport').mockResolvedValue({ qa: true } as any);
    const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    try {
      const url = `http://127.0.0.1:${(server.address() as any).port}/api/v1/reports/overview-sales-summary?encounterType=OPD`;
      expect((await fetch(url)).status).toBe(401);
      for (const role of ['FRONT_DESK_BILLING','ADMISSION','INVENTORY_MANAGEMENT','PHARMACY_SUPER_ADMIN']) expect((await fetch(url, { headers: { 'x-qa-role': role } })).status).toBe(403);
      for (const role of ['SUPER_ADMIN','ADMIN']) expect((await fetch(url, { headers: { 'x-qa-role': role } })).status).toBe(200);
      expect((await fetch(url + '&preset=custom', { headers: { 'x-qa-role': 'ADMIN' } })).status).toBe(400);
      const cohortUrl = url.split('?')[0] + '/cohort';
      const cohort = await fetch(cohortUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-qa-role': 'ADMIN' }, body: JSON.stringify({ encounterType: 'OPD', preset: 'today', invoiceIds: [] }) });
      expect(cohort.status).toBe(200);
      expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ invoiceIds: [], encounterType: 'OPD', preset: 'today' }));
      expect((await fetch(cohortUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-qa-role': 'FRONT_DESK_BILLING' }, body: JSON.stringify({ encounterType: 'OPD', invoiceIds: [] }) })).status).toBe(403);
      expect(overviewSalesSummaryCohortSchema.safeParse({ encounterType: 'OPD', invoiceIds: ['invalid'] }).success).toBe(false);
      expect(report).toHaveBeenCalledTimes(3);
    } finally { report.mockRestore(); await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
  });
  it('converts Karachi midnight (regression: old two-pass conversion returned UTC midnight)', () => {
    expect(localDateStartUtc('2026-12-05', 'Asia/Karachi').toISOString()).toBe('2026-12-04T19:00:00.000Z');
  });
  it('Today follows hospital calendar rather than UTC calendar', () => {
    const r = resolveHospitalRange({ preset: 'today', encounterType: 'OPD' }, 'Asia/Karachi', new Date('2026-12-04T20:00:00Z'));
    expect(r.from).toBe('2026-12-05'); expect(r.end.toISOString()).toBe('2026-12-05T18:59:59.999Z');
  });
  it('custom ranges include the whole final local date', () => {
    const r = resolveHospitalRange({ preset: 'custom', encounterType: 'OPD', fromDate: '2026-12-01', toDate: '2026-12-05' }, 'Asia/Karachi');
    expect(r.start?.toISOString()).toBe('2026-11-30T19:00:00.000Z'); expect(r.end.toISOString()).toBe('2026-12-05T18:59:59.999Z');
  });
  it.each([{}, { fromDate: '2026-02-30', toDate: '2026-03-01' }, { fromDate: '2026-12-05', toDate: '2026-12-04' }])('rejects invalid custom dates %j', dates => {
    expect(overviewSalesSummaryQuerySchema.safeParse({ preset: 'custom', encounterType: 'OPD', ...dates }).success).toBe(false);
  });
  it.each(['SUPER_ADMIN', 'ADMIN'])('allows %s management report access', role => {
    const next = vi.fn(); authorize('management-reports', 'view')({ user: { role } } as any, {} as any, next); expect(next).toHaveBeenCalledOnce();
  });
  it.each(['FRONT_DESK_BILLING', 'ADMISSION', 'INVENTORY_MANAGEMENT', 'PHARMACY_SUPER_ADMIN'])('denies %s even with general report access', role => {
    expect(() => authorize('management-reports', 'view')({ user: { role } } as any, {} as any, vi.fn())).toThrow();
  });
  it('denies unauthenticated and bridge credentials', () => {
    expect(() => authorize('management-reports', 'view')({} as any, {} as any, vi.fn())).toThrow();
    expect(() => authorize('management-reports', 'view')({ user: { role: 'SUPER_ADMIN' }, isInternalBridge: true } as any, {} as any, vi.fn())).toThrow();
  });
});
