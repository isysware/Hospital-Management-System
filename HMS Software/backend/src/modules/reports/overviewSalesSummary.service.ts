import { Prisma } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { prisma } from '@/db/client';
import { hospitalClock, DEFAULT_HOSPITAL_TIMEZONE, addCalendarDays } from '@/shared/hospitalClock';
import { allocateInvoiceAmount, invoiceBalance } from '@/shared/departmentCollections';
import { hospitalServiceDepartment } from '@/shared/hospitalRevenueRecognition';
import type { OverviewSalesSummaryQuery, OverviewSalesSummaryCohortQuery } from './frontdeskReports.schemas';
type SummaryQuery = OverviewSalesSummaryQuery | OverviewSalesSummaryCohortQuery;

const zero = () => new Decimal(0);
const num = (value: Decimal) => value.toNumber();
export function localDateStartUtc(date: string, timezone: string) {
  const naive = Date.parse(date + 'T00:00:00Z');
  let result = new Date(naive);
  for (let i = 0; i < 4; i++) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(result);
    const get = (key: string) => Number(parts.find(p => p.type === key)?.value);
    const represented = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    if (represented === naive) break;
    result = new Date(result.getTime() + naive - represented);
  }
  return result;
}
export function resolveHospitalRange(query: OverviewSalesSummaryQuery, timezone: string, now = new Date()) {
  const today = hospitalClock(now, timezone).date;
  if (query.preset === 'all') return { start: null, end: now, from: '', to: today, label: 'Overall (through ' + today + ')' };
  let from = today, to = today;
  if (query.preset === 'custom') { from = query.fromDate!; to = query.toDate!; }
  else if (query.preset === 'yesterday') from = to = addCalendarDays(today, -1);
  else if (query.preset === 'this_week') {
    const day = new Date(today + 'T00:00:00Z').getUTCDay();
    from = addCalendarDays(today, -(day === 0 ? 6 : day - 1));
  } else if (query.preset === 'this_month') from = today.slice(0, 7) + '-01';
  return { start: localDateStartUtc(from, timezone), end: new Date(localDateStartUtc(addCalendarDays(to, 1), timezone).getTime() - 1), from, to, label: from === to ? from : from + ' to ' + to };
}
const department = { select: { id: true, name: true, fulfillmentOwnership: true, outsourcedProvider: { select: { name: true } } } } as const;
const invoiceSelect = {
  id: true, createdAt: true, status: true, total: true, patientShare: true, panelReceivable: true,
  panelPatientId: true, corporatePanelId: true, selfPayEncounterId: true, department,
  doctorStaffId: true, doctor: { select: { id: true, fullName: true } },
  queueShiftId: true, queueShiftCode: true, queueShiftName: true,
  appointment: { select: { department } },
  lines: { select: { id: true, billingSource: true, lineGross: true, discountAmount: true, lineNet: true, patientShare: true, panelReceivable: true,
    serviceRate: { select: { providerType: true, department } } } },
  paymentReceipts: { select: { amount: true, method: true, paymentAccount: true, isReversed: true, collectedAt: true } },
  panelRemittanceAllocations: { select: { allocatedAmount: true, panelRemittance: { select: { receivedAt: true } } } },
} satisfies Prisma.HospitalInvoiceSelect;
type Invoice = Prisma.HospitalInvoiceGetPayload<{ select: typeof invoiceSelect }>;
const hospitalAmount = (amount: Decimal, invoice: Invoice, basis: 'patientShare' | 'panelReceivable' | 'lineNet') =>
  allocateInvoiceAmount(amount, invoice, basis, { excludePharmacy: true }).reduce((sum, row) => sum.plus(row.amount), zero());

/** Read-only aggregation; injected transaction is used by rollback-only database QA. */
async function readReport(query: SummaryQuery, db: Prisma.TransactionClient) {
  const profile = await db.hospitalProfile.findFirst({ select: { name: true, logoUrl: true, timezone: true, currencyCode: true, printFooterConfig: true } });
  const footerConfig = profile?.printFooterConfig;
  const footerObject = footerConfig && typeof footerConfig === 'object' && !Array.isArray(footerConfig) ? footerConfig as Record<string, unknown> : null;
  const footerCandidate = footerObject?.footerText ?? footerObject?.text ?? footerObject?.message;
  const footerText = typeof footerCandidate === 'string' ? footerCandidate.trim() : '';
  const timezone = profile?.timezone || DEFAULT_HOSPITAL_TIMEZONE;
  const range = resolveHospitalRange(query, timezone);
  const inPeriod = (d: Date) => (!range.start || d >= range.start) && d <= range.end;
  const payer = query.payerType === 'PANEL' ? { panelPatientId: { not: null } } : query.payerType === 'SELF_PAY' ? { panelPatientId: null } : {};
  const cohortIds = 'invoiceIds' in query ? query.invoiceIds : null;
  const encounter = query.encounterType === 'OPD' ? { OR: [{ encounterType: 'OPD' as const }, { sourceType: 'APPOINTMENT' as const, encounterType: null }] } : { encounterType: query.encounterType };
  const invoices = await db.hospitalInvoice.findMany({ where: {
    ...encounter,
    ...(!cohortIds ? payer : {}),
    ...(cohortIds ? { id: { in: cohortIds } } : {}),
    ...(query.doctorStaffId ? { doctorStaffId: query.doctorStaffId } : {}),
    ...(query.shiftId ? { queueShiftId: query.shiftId } : {}),
    createdAt: { lte: range.end },
  }, select: invoiceSelect });
  const groups = new Map<string, { key: string; label: string; departmentId: string | null; ownership: string | null; providerName: string | null; grossSale: Decimal; discounts: Decimal; netSale: Decimal }>();
  const warnings = new Set<string>(), patients = new Set<string>();
  const methods = new Map<string, Decimal>(), accounts = new Map<string, Decimal>();
  let gross = zero(), discounts = zero(), net = zero(), difference = zero(), collections = zero(), refunds = zero(), outstanding = zero(), panelBilled = zero(), panelRealized = zero(), panelOutstanding = zero(), advances = zero();
  let invoiceCount = 0, refundCount = 0, voidedInvoiceCount = 0;
  const post = (amount: Decimal, method: string, account: string | null) => {
    collections = collections.plus(amount);
    if (amount.lt(0)) { refunds = refunds.plus(amount.abs()); refundCount++; }
    methods.set(method, (methods.get(method) ?? zero()).plus(amount));
    if (method !== 'CASH') { const label = method + ': ' + (account || 'Account not recorded'); accounts.set(label, (accounts.get(label) ?? zero()).plus(amount)); }
  };
  for (const inv of invoices) {
    if (cohortIds && !inPeriod(inv.createdAt)) continue;
    const hospitalLines = inv.lines.filter(l => l.billingSource !== 'PHARMACY');
    if (inv.lines.length && !hospitalLines.length) continue;
    const receipts = inv.paymentReceipts.filter(r => r.collectedAt <= range.end && (!r.isReversed || r.amount.lt(0)));
    const remittances = inv.panelRemittanceAllocations.filter(a => a.panelRemittance.receivedAt <= range.end);
    const balance = invoiceBalance({ ...inv, paidTotal: zero(), paymentReceipts: receipts, panelRemittanceAllocations: remittances });
    if (!cohortIds && query.status && (query.status === 'VOID' ? inv.status !== 'VOID' : balance.status !== query.status)) continue;
    if (inPeriod(inv.createdAt)) {
      if (inv.status === 'VOID') {
        voidedInvoiceCount++;
        if (cohortIds) {
          invoiceCount++;
          if (inv.panelPatientId) patients.add('panel:' + inv.panelPatientId);
          else if (inv.selfPayEncounterId) patients.add('self:' + inv.selfPayEncounterId);
        }
      }
      else {
        invoiceCount++;
        if (inv.panelPatientId) patients.add('panel:' + inv.panelPatientId);
        else if (inv.selfPayEncounterId) patients.add('self:' + inv.selfPayEncounterId);
        else warnings.add('Some invoices have no canonical patient identity; unique-patient count excludes those records.');
        for (const line of hospitalLines) {
          const d = hospitalServiceDepartment(line, inv) as Invoice['department'];
          const key = d?.id ?? 'unclassified';
          // A missing department is a valid state for core OPD/OBS/ER services.
          // Keep the financial group, but never fabricate a display department.
          const row = groups.get(key) ?? { key, label: d?.name ?? '', departmentId: d?.id ?? null, ownership: d?.fulfillmentOwnership ?? null, providerName: d?.outsourcedProvider?.name ?? null, grossSale: zero(), discounts: zero(), netSale: zero() };
          row.grossSale = row.grossSale.plus(line.lineGross); row.discounts = row.discounts.plus(line.discountAmount); row.netSale = row.netSale.plus(line.lineNet); groups.set(key, row);
          gross = gross.plus(line.lineGross); discounts = discounts.plus(line.discountAmount); net = net.plus(line.lineNet);
        }
        difference = difference.plus(inv.lines.reduce((s, l) => s.plus(l.lineNet), zero()).minus(inv.total));
        panelBilled = panelBilled.plus(hospitalAmount(inv.panelReceivable, inv, 'panelReceivable'));
      }
    }
    for (const r of receipts) if (inPeriod(r.collectedAt)) post(hospitalAmount(r.amount, inv, 'patientShare'), r.method, r.paymentAccount);
    for (const a of remittances) if (inPeriod(a.panelRemittance.receivedAt)) panelRealized = panelRealized.plus(hospitalAmount(a.allocatedAmount, inv, 'panelReceivable'));
    // Overview balances belong to the selected invoice cohort, not the entire historical ledger.
    if (inPeriod(inv.createdAt)) {
      outstanding = outstanding.plus(hospitalAmount(balance.patientDue, inv, 'patientShare')).plus(hospitalAmount(balance.panelDue, inv, 'panelReceivable'));
      panelOutstanding = panelOutstanding.plus(hospitalAmount(balance.panelDue, inv, 'panelReceivable'));
    }
    if (inv.lines.some(l => l.billingSource === 'PHARMACY')) warnings.add('Mixed-invoice collections, refunds and balances exclude Pharmacy using canonical cent-rounded payer-share allocation; refund service attribution is unavailable.');
    if (!inv.lines.length) warnings.add('Legacy invoices without service lines cannot provide a department billing breakdown.');
    if (inv.status === 'VOID') warnings.add('Void status is current: historical void timing cannot be reconstructed from this invoice schema.');
  }
  // Booking advances belong to OPD only and are not double-counted after invoice linkage.
  if (!cohortIds && query.encounterType === 'OPD' && !query.status) {
    const unallocated = await db.paymentReceipt.findMany({ where: { hospitalInvoiceId: null, appointmentId: { not: null }, appointment: payer,
      collectedAt: { ...(range.start ? { gte: range.start } : {}), lte: range.end }, OR: [{ isReversed: false }, { amount: { lt: 0 } }] }, select: { amount: true, method: true, paymentAccount: true } });
    for (const r of unallocated) { post(r.amount, r.method, r.paymentAccount); advances = advances.plus(r.amount); }
  }
  if (!difference.isZero()) warnings.add('Invoice totals and service-line net snapshots do not reconcile; review legacy adjustments.');
  warnings.add('As-of balances use receipts/remittances through period end with current invoice/line snapshots; subsequent service edits or reversals cannot be reconstructed historically.');
  warnings.add('Unique patients counts distinct stored patient identities, not deduplicated people across separate self-pay registrations.');
  if (query.status) warnings.add('Status filters use as-of receipt-derived financial status (current void flag); uninvoiced appointment advances are excluded.');
  return {
    hospitalName: profile?.name || '', hospitalLogo: profile?.logoUrl || null, footerText, currencyCode: profile?.currencyCode || '', reportTitle: (query.encounterType === 'OBSERVATION' ? 'OBS' : query.encounterType === 'EMERGENCY' ? 'ER' : 'OPD') + ' SALES SUMMARY',
    period: { label: range.label, from: range.from, to: range.to, timezone, start: range.start?.toISOString() ?? null, end: range.end.toISOString() },
    scope: {
      encounterType: query.encounterType,
      status: query.status ?? 'ALL',
      payerType: query.payerType ?? 'ALL',
      doctorName: query.doctorName || 'All Doctors',
      shiftName: query.shiftName || 'All Shifts',
      salesBasis: 'INVOICE_CREATED',
      collectionsBasis: 'RECEIPT_POSTED',
      outstandingBasis: 'SELECTED_INVOICE_PERIOD_BALANCE_AT_END',
    },
    counts: { invoiceCount, uniquePatientCount: patients.size },
    breakdown: [...groups.values()].sort((a,b) => a.label.localeCompare(b.label)).map(r => ({ ...r, grossSale: num(r.grossSale), discounts: num(r.discounts), netSale: num(r.netSale) })),
    billing: { grossSale: num(gross), discounts: num(discounts), netSale: num(net), voidedInvoiceCount },
    refunds: { postedInPeriod: num(refunds), count: refundCount, lineAllocation: 'UNALLOCATED_INVOICE_LEVEL' },
    collections: { netPosted: num(collections), unallocatedAdvances: num(advances), byMethod: [...methods].sort().map(([method, amount]) => ({ method, amount: num(amount) })), byAccount: [...accounts].sort().map(([account, amount]) => ({ account, amount: num(amount) })) },
    panel: { receivablesBilled: num(panelBilled), realizedRemittances: num(panelRealized), outstandingAsOfEnd: num(panelOutstanding) },
    outstandingAsOfEnd: num(outstanding), reconciliation: { lineNetDifference: num(difference), warnings: [...warnings] },
  };
}
export const overviewSalesSummaryService = {
  getReport(query: SummaryQuery, db?: Prisma.TransactionClient) {
    if (db) return readReport(query, db);
    return prisma.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return readReport(query, tx);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000 });
  },
};
