import type { OverviewSalesSummary } from '../services/overviewSalesSummaryService';
export function summaryFixture(count = 2): OverviewSalesSummary {
  const data: OverviewSalesSummary = {
    hospitalName: 'CH Sharif & Saeed Hospital', currencyCode: 'PKR', reportTitle: 'OPD SALES SUMMARY',
    period: { label: '2040-06-02', from: '2040-06-02', to: '2040-06-02', timezone: 'Asia/Karachi', start: '2040-06-01T19:00:00Z', end: '2040-06-02T18:59:59.999Z' },
    scope: { encounterType: 'OPD', status: 'ALL', payerType: 'ALL' }, counts: { invoiceCount: 4, uniquePatientCount: 1 },
    breakdown: Array.from({ length: count }, (_, i) => ({ key: String(i), departmentId: String(i), label: i === 0 ? 'Consultation' : 'Diagnostic department ' + i + ' with long descriptive service name', ownership: i === 0 ? 'INTERNAL' : 'OUTSOURCED', providerName: i === 0 ? null : 'External provider with a long registered name', grossSale: i === 0 ? 240 : 225, discounts: i === 0 ? 10 : 45, netSale: i === 0 ? 230 : 180 })),
    billing: { grossSale: 465, discounts: 55, netSale: 410, voidedInvoiceCount: 1 }, refunds: { postedInPeriod: 120, count: 3, lineAllocation: 'UNALLOCATED_INVOICE_LEVEL' },
    collections: { netPosted: 220, unallocatedAdvances: 0, byMethod: [{ method: 'CASH', amount: 170 }, { method: 'ONLINE', amount: 50 }], byAccount: [{ account: 'ONLINE: QA named wallet', amount: 50 }] },
    panel: { receivablesBilled: 0, realizedRemittances: 20, outstandingAsOfEnd: 0 }, outstandingAsOfEnd: 190,
    reconciliation: { lineNetDifference: 0, warnings: ['As-of balances use current invoice snapshots. Historical edits cannot be reconstructed.'] },
  };
  if (count !== 2) {
    data.billing = { grossSale: data.breakdown.reduce((s,g) => s + g.grossSale, 0), discounts: data.breakdown.reduce((s,g) => s + g.discounts, 0), netSale: data.breakdown.reduce((s,g) => s + g.netSale, 0), voidedInvoiceCount: 0 };
    data.counts = { invoiceCount: count, uniquePatientCount: count ? 1 : 0 };
    data.collections = { netPosted: 0, unallocatedAdvances: 0, byMethod: [], byAccount: [] };
    data.refunds.postedInPeriod = 0; data.refunds.count = 0;
    data.panel = { receivablesBilled: 0, realizedRemittances: 0, outstandingAsOfEnd: 0 };
    data.outstandingAsOfEnd = data.billing.netSale;
  }
  return data;
}
