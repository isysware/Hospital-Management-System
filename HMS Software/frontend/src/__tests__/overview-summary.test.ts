import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createThermalSalesSummaryPdf, thermalSalesSummaryHtml, salesSummaryRows, overviewDateKey, overviewDateParams, formatOverviewDisplayDate } from '../services/overviewSalesSummaryService';
import { summaryFixture } from './overview-summary.fixture';

for (const count of [0, 2, 80]) test(`80mm Print/PDF parity and page bounds with ${count} departments`, () => {
  const data = summaryFixture(count), html = thermalSalesSummaryHtml(data), pdf = createThermalSalesSummaryPdf(data);
  const output = pdf.output();
  for (const row of salesSummaryRows(data)) if (row.value) {
    assert.ok(html.includes(row.value), 'HTML value: ' + row.value);
    assert.ok(output.includes('(' + row.value + ')'), 'PDF value: ' + row.value);
  }
  const amounts = salesSummaryRows(data).map(r => r.value).filter((v): v is string => !!v?.startsWith('PKR'));
  for (const value of new Set(amounts)) {
    assert.equal(html.split('>' + value + '</td>').length - 1, amounts.filter(a => a === value).length);
    assert.equal(output.split('(' + value + ')').length - 1, amounts.filter(a => a === value).length);
  }
  assert.ok(html.includes('@page{size:80mm '));
  assert.ok(!/<(?:nav|aside|button|script|input)\b/.test(html));
  for (let page = 1; page <= pdf.getNumberOfPages(); page++) {
    pdf.setPage(page); assert.ok(Math.abs(pdf.internal.pageSize.getWidth() - 80) < 0.01);
    assert.ok(pdf.internal.pageSize.getHeight() <= 280.01);
    const commands = (pdf.internal as any).pages[page].join('\n');
    for (const match of commands.matchAll(/([\d.]+) ([\d.]+) Td/g)) {
      assert.ok(Number(match[1]) >= 0 && Number(match[1]) <= 80 * 72 / 25.4);
      assert.ok(Number(match[2]) >= 0 && Number(match[2]) <= pdf.internal.pageSize.getHeight() * 72 / 25.4);
    }
  }
  if (count === 80) assert.ok(pdf.getNumberOfPages() > 1);
  if (count === 80) {
    mkdirSync('tmp/pdfs', { recursive: true });
    writeFileSync('tmp/pdfs/overview-summary-long.pdf', Buffer.from(pdf.output('arraybuffer')));
  }
  if (count === 2) {
    mkdirSync('tmp/pdfs', { recursive: true });
    writeFileSync('tmp/pdfs/overview-summary.pdf', Buffer.from(pdf.output('arraybuffer')));
    writeFileSync('tmp/pdfs/overview-summary.html', html);
  }
});
test('escapes configured names without truncating provider names', () => {
  const d = summaryFixture(); d.hospitalName = '<script>unsafe & name</script>';
  const html = thermalSalesSummaryHtml(d);
  assert.ok(html.includes('&lt;script&gt;unsafe &amp; name&lt;/script&gt;'));
  assert.ok(html.includes('External provider with a long registered name'));
});
test('thermal slip is concise and omits accounting warnings and zero details', () => {
  const d = summaryFixture();
  d.billing.discounts = 0;
  d.refunds.postedInPeriod = 0;
  d.outstandingAsOfEnd = 0;
  d.panel.receivablesBilled = 0;
  d.panel.realizedRemittances = 0;
  d.reconciliation.warnings = ['historical as-of warning'];
  const text = salesSummaryRows(d).map(row => row.label).join('\n');
  assert.ok(text.includes('Encounters'));
  assert.ok(text.includes('Net Collections'));
  for (const removed of ['RECONCILIATION NOTES', 'historical as-of warning', 'Uninvoiced Advances', 'Discounts', 'Refunds', 'Outstanding', 'Panel Billed', 'Panel Realized']) {
    assert.ok(!text.includes(removed), removed);
  }
  assert.ok(text.includes('Period'));
  assert.equal(salesSummaryRows(d).find(row => row.label === 'Period')?.value, '02-06-2040');
  assert.ok(text.includes('Gross Billed'));
  assert.ok(!text.includes('Unclassified'));
  assert.ok(!text.includes('No billed services'));
  assert.ok(!text.includes('Net Collections (posted)'));
  assert.ok(!text.includes('Outstanding (as of end)'));
  const emptyDepartmentLabels = salesSummaryRows(summaryFixture(0)).map(row => row.label);
  assert.equal(emptyDepartmentLabels[emptyDepartmentLabels.indexOf('Patients') + 1], 'Gross Billed');
});
test('overview summary displays dates as day-month-year without changing API date keys', () => {
  assert.equal(formatOverviewDisplayDate('2026-12-12'), '12-12-2026');
  assert.equal(formatOverviewDisplayDate('2040-06-02'), '02-06-2040');
  assert.equal(formatOverviewDisplayDate(''), '');
  assert.equal(formatOverviewDisplayDate('Start'), 'Start');
});
test('configured optional footer appears in both normalized outputs', () => {
  const d = summaryFixture();
  d.footerText = 'Thank you for visiting';
  assert.equal(salesSummaryRows(d).at(-1)?.label, 'Thank you for visiting');
  assert.ok(thermalSalesSummaryHtml(d).includes('Thank you for visiting'));
  const pdfText = createThermalSalesSummaryPdf(d).output();
  assert.ok(pdfText.includes('Thank you for visiting'));
});
test('summary prop limited to three shared Admin/SuperAdmin overview instances', () => {
  const view = readFileSync('src/features/superAdmin/SuperAdminModuleView.tsx', 'utf8');
  assert.equal((view.match(/overviewEncounterType=/g) || []).length, 3);
  for (const value of ['OPD','OBSERVATION','EMERGENCY']) assert.ok(view.includes(`overviewEncounterType="${value}"`));
  const table = readFileSync('src/features/frontDesk/billing/HospitalInvoicesView.tsx', 'utf8');
  assert.ok(table.includes('overviewEncounterType ? handleOverviewSummaryPdf'));
  assert.ok(table.includes('overviewEncounterType ? handleOverviewSummaryPrint'));
  assert.ok(table.includes('overviewDateParams(startDate, endDate)'));
});
test('cleared dates mean overall, selected dates mean the exact custom range', () => {
  assert.deepEqual(overviewDateParams('', ''), { preset: 'all' });
  assert.deepEqual(overviewDateParams('2026-12-05', '2026-12-05'), { preset: 'custom', fromDate: '2026-12-05', toDate: '2026-12-05' });
  assert.throws(() => overviewDateParams('2026-12-05', ''));
});
test('Overview Today and row date keys use configured hospital timezone', () => {
  assert.equal(overviewDateKey('2026-12-04T20:00:00Z', 'Asia/Karachi'), '2026-12-05');
  assert.equal(overviewDateKey('2026-12-04T20:00:00Z', 'UTC'), '2026-12-04');
  assert.equal(overviewDateKey('2026-12-04T20:00:00Z', 'UTC+05:00 (Pakistan Standard Time)'), '2026-12-05');
});
