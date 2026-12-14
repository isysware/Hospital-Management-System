import { jsPDF } from 'jspdf';

export type OverviewEncounterType = 'OPD' | 'OBSERVATION' | 'EMERGENCY';
export function overviewDateKey(value: string | Date, timezone = 'Asia/Karachi'): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  let zone = timezone;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { zone = 'Asia/Karachi'; }
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)!.value).join('-');
}
export function overviewDateParams(fromDate: string, toDate: string): Pick<OverviewSummaryParams, 'preset' | 'fromDate' | 'toDate'> {
  if (Boolean(fromDate) !== Boolean(toDate)) throw new Error('Select both From and To dates for the sales summary.');
  return fromDate && toDate ? { preset: 'custom', fromDate, toDate } : { preset: 'all' };
}
/** Display-only date format for Admin/Super Admin overview receipts. */
export function formatOverviewDisplayDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : value;
}
export type OverviewSummaryParams = {
  preset: 'all' | 'today' | 'yesterday' | 'this_week' | 'this_month' | 'custom';
  fromDate?: string;
  toDate?: string;
  encounterType: OverviewEncounterType;
  status?: string;
  payerType?: 'SELF_PAY' | 'PANEL';
  doctorStaffId?: string;
  shiftId?: string;
  doctorName?: string;
  shiftName?: string;
  invoiceIds?: string[];
};
export interface OverviewSalesSummary {
  hospitalName: string;
  hospitalLogo?: string | null;
  footerText?: string;
  currencyCode?: string;
  reportTitle: string;
  period: { label: string; from: string; to: string; timezone: string; start: string | null; end: string };
  scope: { encounterType: OverviewEncounterType; status?: string; payerType?: string; doctorName?: string; shiftName?: string };
  counts: { invoiceCount: number; uniquePatientCount: number };
  breakdown: Array<{ key: string; label: string; departmentId: string | null; ownership: string | null; providerName: string | null; grossSale: number; discounts: number; netSale: number }>;
  billing: { grossSale: number; discounts: number; netSale: number; voidedInvoiceCount: number };
  refunds: { postedInPeriod: number; count: number; lineAllocation: string };
  collections: { netPosted: number; unallocatedAdvances?: number; byMethod: Array<{ method: string; amount: number }>; byAccount: Array<{ account: string; amount: number }> };
  panel: { receivablesBilled: number; realizedRemittances: number; outstandingAsOfEnd?: number };
  outstandingAsOfEnd: number;
  reconciliation: { lineNetDifference: number; warnings: string[] };
}

const n = (value: any) => Number(value ?? 0);
export async function fetchOverviewSalesSummary(params: OverviewSummaryParams): Promise<OverviewSalesSummary> {
  const { default: apiClient } = await import('./apiClient');
  const response = params.invoiceIds
    ? await apiClient.post<{ data: OverviewSalesSummary }>('/reports/overview-sales-summary/cohort', params)
    : await apiClient.get<{ data: OverviewSalesSummary }>('/reports/overview-sales-summary', { params });
  const d = response.data.data;
  return {
    ...d,
    counts: { invoiceCount: n(d.counts?.invoiceCount), uniquePatientCount: n(d.counts?.uniquePatientCount) },
    billing: { ...d.billing, grossSale: n(d.billing?.grossSale), discounts: n(d.billing?.discounts), netSale: n(d.billing?.netSale), voidedInvoiceCount: n(d.billing?.voidedInvoiceCount) },
    refunds: { ...d.refunds, postedInPeriod: n(d.refunds?.postedInPeriod), count: n(d.refunds?.count) },
    collections: { unallocatedAdvances: n(d.collections?.unallocatedAdvances), netPosted: n(d.collections?.netPosted), byMethod: (d.collections?.byMethod || []).map((x: any) => ({ ...x, amount: n(x.amount) })), byAccount: (d.collections?.byAccount || []).map((x: any) => ({ ...x, amount: n(x.amount) })) },
    panel: { outstandingAsOfEnd: n(d.panel?.outstandingAsOfEnd), receivablesBilled: n(d.panel?.receivablesBilled), realizedRemittances: n(d.panel?.realizedRemittances) },
    outstandingAsOfEnd: n(d.outstandingAsOfEnd),
    breakdown: (d.breakdown || []).map((x: any) => ({ ...x, grossSale: n(x.grossSale), discounts: n(x.discounts), netSale: n(x.netSale) })),
  };
}

export function money(value: number, currencyCode = '') { return `${currencyCode ? currencyCode + ' ' : ''}${Number(value || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
function esc(value: unknown) { return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'); }
function shortMethod(value: string) { return value === 'ONLINE' ? 'Online' : value.charAt(0) + value.slice(1).toLowerCase(); }


export type SummaryRow = { label: string; value?: string; heading?: boolean };
/** Single normalized receipt model: no independent PDF/print financial calculations. */
export function salesSummaryRows(d: OverviewSalesSummary): SummaryRow[] {
  const amount = (value: number) => money(value, d.currencyCode);
  const rows: SummaryRow[] = [
    ...(d.hospitalName ? [{ label: d.hospitalName, heading: true }] : []),
    { label: d.reportTitle, heading: true },
    { label: 'Period', value: d.period.from === d.period.to ? formatOverviewDisplayDate(d.period.to) : `${d.period.from ? formatOverviewDisplayDate(d.period.from) : 'Start'} to ${formatOverviewDisplayDate(d.period.to)}` },
    ...(d.scope.status && d.scope.status !== 'ALL' ? [{ label: `Status: ${d.scope.status}` }] : []),
    ...(d.scope.payerType && d.scope.payerType !== 'ALL' ? [{ label: `Payer: ${d.scope.payerType}` }] : []),
    ...(d.scope.doctorName ? [{ label: 'Doctor', value: d.scope.doctorName }] : []),
    ...(d.scope.shiftName && d.scope.shiftName !== 'All Shifts' ? [{ label: 'Shift', value: d.scope.shiftName }] : []),
    { label: 'Encounters', value: String(d.counts.invoiceCount) },
    { label: 'Patients', value: String(d.counts.uniquePatientCount) },
  ];
  const departments = d.breakdown.filter(r => Boolean(r.departmentId && r.label.trim()));
  if (departments.length) rows.push({ label: 'DEPARTMENTS', heading: true }, ...departments.map(r => ({ label: r.label + (r.providerName ? ` (${r.providerName})` : ''), value: amount(r.netSale) })));
  rows.push({ label: 'Gross Billed', value: amount(d.billing.grossSale) });
  if (d.billing.discounts) rows.push({ label: 'Discounts', value: amount(d.billing.discounts) });
  rows.push({ label: 'Net Billed', value: amount(d.billing.netSale), heading: true });
  if (d.refunds.postedInPeriod) rows.push({ label: 'Refunds', value: amount(d.refunds.postedInPeriod) });
  rows.push({ label: 'Net Collections', value: amount(d.collections.netPosted), heading: true });
  if (d.outstandingAsOfEnd) rows.push({ label: 'Outstanding', value: amount(d.outstandingAsOfEnd) });
  const methods = d.collections.byMethod.filter(r => r.amount !== 0);
  if (methods.length) rows.push({ label: 'PAYMENTS', heading: true }, ...methods.map(r => ({ label: shortMethod(r.method), value: amount(r.amount) })));
  if (d.panel.receivablesBilled) rows.push({ label: 'Panel Billed', value: amount(d.panel.receivablesBilled) });
  if (d.panel.realizedRemittances) rows.push({ label: 'Panel Realized', value: amount(d.panel.realizedRemittances) });
  if (d.footerText?.trim()) rows.push({ label: d.footerText.trim() });
  return rows;
}
function layoutRows(data: OverviewSalesSummary) {
  const pdf = new jsPDF({ unit: 'mm', format: [80, 280] });
  const rows = salesSummaryRows(data).map((row, index) => {
    const isHospital = index === 0 && data.hospitalName;
    const isTitle = index === (data.hospitalName ? 1 : 0);
    const fontSize = isHospital ? 13 : isTitle ? 11 : 8;
    const lineHeight = isHospital ? 4.8 : isTitle ? 4.2 : 3.5;
    pdf.setFont('courier', row.heading ? 'bold' : 'normal'); pdf.setFontSize(fontSize);
    const amountWidth = row.value ? Math.min(40, pdf.getTextWidth(row.value) + 2) : 0;
    const lines = pdf.splitTextToSize(row.label, 72 - amountWidth) as string[];
    return { ...row, lines, lineHeight, height: Math.max(1, lines.length) * lineHeight + 1.5 };
  });
  const logoHeight = data.hospitalLogo && /^data:image\/(png|jpeg);base64,/i.test(data.hospitalLogo) ? 14 : 0;
  const contentHeight = 10 + logoHeight + rows.reduce((s, r) => s + r.height, 0) + 6;
  return { rows, logoHeight, height: Math.max(82, Math.ceil(contentHeight)) };
}
export function thermalSalesSummaryHtml(data: OverviewSalesSummary) {
  const { logoHeight } = layoutRows(data);
  const logo = logoHeight && data.hospitalLogo ? `<div class="logo"><img src="${esc(data.hospitalLogo)}" alt="" /></div>` : '';
  const rows = salesSummaryRows(data).map((row, index) => '<tr class="' + (index === 0 && data.hospitalName ? 'hospital' : index === (data.hospitalName ? 1 : 0) ? 'title' : row.heading ? 'heading' : '') + '"><td' + (row.value === undefined ? ' colspan="2"' : '') + '>' + esc(row.label) + '</td>' + (row.value === undefined ? '' : '<td class="amount">' + esc(row.value) + '</td>') + '</tr>').join('');
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(data.reportTitle) + '</title><style>'
    + '@page{size:80mm auto;margin:0mm}'
    + '@media print{html,body{width:76mm!important;max-width:76mm!important;margin:0 auto!important;padding:1.5mm 1mm 3mm 1mm!important;background:#fff!important;color:#000!important;overflow:visible!important;height:auto!important}}'
    + '*{box-sizing:border-box}html{width:76mm;margin:0 auto;background:white}body{width:76mm;max-width:76mm;margin:0 auto;padding:1.5mm 1mm 3mm;background:white;color:#000;font:11px/1.25 "Share Tech Mono","Space Mono",Consolas,"Courier New",monospace;letter-spacing:.1px}.logo{text-align:center;height:14mm}.logo img{max-width:12mm;max-height:12mm}table{width:100%;border-collapse:collapse;table-layout:fixed}tr{break-inside:avoid}td{padding:.45mm 0;vertical-align:top;overflow-wrap:anywhere}td:first-child{width:62%}td.amount{text-align:right;white-space:nowrap;padding-left:1mm;width:38%;font-weight:700}.hospital td{text-align:center;font-size:13px;font-weight:700;line-height:1.2}.title td{text-align:center;font-size:11px;font-weight:700;letter-spacing:.5px;padding-bottom:1.5mm}.heading{font-weight:700;border-top:1px dashed #000}.heading td{padding-top:1mm}'
    + '</style></head><body>' + logo + '<table>' + rows + '</table></body></html>';
}
/** Match the browser's actual wrapped text height before invoking the print engine. */
export function fitThermalPrintPage(doc: Document): number {
  const tableHeight = doc.querySelector('table')?.getBoundingClientRect().height || 0;
  const logoHeight = doc.querySelector('.logo')?.getBoundingClientRect().height || 0;
  const heightMm = Math.max(82, Math.ceil((tableHeight + logoHeight) * 25.4 / 96) + 8);
  let style = doc.getElementById('thermal-page-size') as HTMLStyleElement | null;
  if (!style) { style = doc.createElement('style'); style.id = 'thermal-page-size'; doc.head.appendChild(style); }
  style.textContent = `@page{size:80mm auto;margin:0mm}`;
  return heightMm;
}
export function printThermalSalesSummary(data: OverviewSalesSummary) {
  document.getElementById('thermal-sales-summary-print')?.remove();
  const iframe = document.createElement('iframe'); iframe.id = 'thermal-sales-summary-print';
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' });
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument; if (!doc) { iframe.remove(); return; }
  doc.open(); doc.write(thermalSalesSummaryHtml(data)); doc.close();
  setTimeout(async () => {
    await doc.fonts?.ready;
    if (!iframe.isConnected) return;
    fitThermalPrintPage(doc);
    iframe.contentWindow?.focus(); iframe.contentWindow?.print();
  }, 200);
}
export function createThermalSalesSummaryPdf(data: OverviewSalesSummary) {
  const { rows, height, logoHeight } = layoutRows(data);
  const pdf = new jsPDF({ unit: 'mm', format: [80, height] });
  if (logoHeight && data.hospitalLogo) {
    try { pdf.addImage(data.hospitalLogo, data.hospitalLogo.startsWith('data:image/png') ? 'PNG' : 'JPEG', 34, 3, 12, 12); } catch { /* inaccessible configured image omitted */ }
  }
  let y = 7 + logoHeight;
  for (const [index, row] of rows.entries()) {
    // Keep ordinary department labels with their amount across page boundaries.
    if (row.height <= height - 12 && y + row.height > height - 5) { pdf.addPage([80, height]); y = 7; }
    const isHospital = index === 0 && data.hospitalName;
    const isTitle = index === (data.hospitalName ? 1 : 0);
    const isSectionHeading = Boolean(row.heading && !isHospital && !isTitle);
    if (isSectionHeading) {
      // Match the browser Print document's 1px dashed section separator.
      pdf.setDrawColor(0, 0, 0); pdf.setLineWidth(0.2);
      pdf.setLineDashPattern([1, 1], 0); pdf.line(4, Math.max(3, y - 2.2), 76, Math.max(3, y - 2.2)); pdf.setLineDashPattern([], 0);
    }
    pdf.setFont('courier', row.heading ? 'bold' : 'normal'); pdf.setFontSize(isHospital ? 13 : isTitle ? 11 : 8);
    for (let i = 0; i < row.lines.length; i++) {
      if (y > height - 5) { pdf.addPage([80, height]); y = 7; }
      if (isHospital || isTitle) pdf.text(row.lines[i], 40, y, { align: 'center' });
      else pdf.text(row.lines[i], 4, y);
      if (i === 0 && row.value !== undefined) pdf.text(row.value, 76, y, { align: 'right' });
      y += row.lineHeight;
    }
    y += 1.5;
  }
  return pdf;
}
export function downloadThermalSalesSummaryPdf(data: OverviewSalesSummary) {
  createThermalSalesSummaryPdf(data).save(data.reportTitle.replace(/[^A-Z0-9]+/gi, '_') + '_' + (data.period.from || 'overall') + '.pdf');
}
