import { summaryFixture } from './overview-summary.fixture';
import { thermalSalesSummaryHtml, printThermalSalesSummary, salesSummaryRows, fitThermalPrintPage } from '../services/overviewSalesSummaryService';

(window as any).runFixture = async () => {
  document.body.innerHTML = '<aside>APPLICATION SIDEBAR</aside><nav>APPLICATION NAVIGATION</nav>';
  const data = summaryFixture();
  printThermalSalesSummary(data);
  const iframe = document.getElementById('thermal-sales-summary-print') as HTMLIFrameElement;
  let printed = 0; iframe.contentWindow!.print = () => { printed++; };
  await new Promise(resolve => setTimeout(resolve, 350));
  if (printed !== 1) throw new Error('Isolated iframe print not called');
  const text = iframe.contentDocument!.body.innerText;
  if (text.includes('APPLICATION')) throw new Error('Application UI leaked into receipt');
  for (const row of salesSummaryRows(data)) if (row.value && !text.includes(row.value)) throw new Error('Missing printed amount ' + row.value);
  const parsed = new DOMParser().parseFromString(thermalSalesSummaryHtml(data), 'text/html');
  document.head.innerHTML = parsed.head.innerHTML;
  document.body.innerHTML = parsed.body.innerHTML;
  await document.fonts.ready;
  fitThermalPrintPage(document);
  const table = document.querySelector('table')!;
  if (table.getBoundingClientRect().width > 281) throw new Error('Receipt exceeds 74mm content width');
  for (const row of document.querySelectorAll('tr')) {
    const cells = row.querySelectorAll('td');
    if (cells.length === 2 && cells[0].getBoundingClientRect().right > cells[1].getBoundingClientRect().left + 0.1) throw new Error('Amount overlap');
  }
  return { iframePrint: true, appUiExcluded: true, valuesMatched: true, contentWidthPx: table.getBoundingClientRect().width };
};
