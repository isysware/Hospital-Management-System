// Isolated Chrome + real React components; every API call uses the fixture adapter.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, access, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { once } from 'node:events';

const candidates = [process.env.HMS_TEST_BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean);
let executable;
for (const candidate of candidates) { try { await access(candidate); executable = candidate; break; } catch {} }
if (!executable) throw new Error('No isolated browser found. Set HMS_TEST_BROWSER to Chrome/Chromium; no dependencies are installed automatically.');
const bundled = await build({ entryPoints: [resolve('src/__tests__/overview-summary.browser-fixture.ts')], bundle: true, write: false, loader: { '.css': 'empty' }, format: 'iife', platform: 'browser', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent' });
const server = createServer((req, res) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src 'self' data:");
  res.setHeader('Content-Type', req.url === '/fixture.js' ? 'application/javascript' : 'text/html');
  res.end(req.url === '/fixture.js' ? bundled.outputFiles[0].text : '<!doctype html><div id="root"></div><script src="/fixture.js"></script>');
});
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const profile = await mkdtemp(join(tmpdir(), 'hms-browser-fixture-'));
const browser = spawn(executable, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
const exited = once(browser, 'exit');
let ws, seq = 0; const pending = new Map();
function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 20000);
    pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}
try {
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chrome startup timeout')), 15000);
    let output = '';
    browser.stderr.on('data', data => { output += data; const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/); if (match) { clearTimeout(timer); resolve(match[1]); } });
    browser.once('error', error => { clearTimeout(timer); reject(error); });
  });
  ws = new WebSocket(endpoint); await once(ws, 'open');
  ws.addEventListener('message', event => { const m = JSON.parse(event.data); const item = pending.get(m.id); if (item) { pending.delete(m.id); m.error ? item.reject(new Error(m.error.message)) : item.resolve(m.result); } });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Runtime.enable', {}, sessionId);
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}` }, sessionId);
  for (let attempt = 0; attempt < 100; attempt++) {
    const ready = await send('Runtime.evaluate', { expression: 'typeof window.runFixture === \'function\'', returnByValue: true }, sessionId).catch(() => ({}));
    if (ready.result?.value) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const outcome = await send('Runtime.evaluate', { expression: `(async () => { for(let i=0;i<100 && !window.runFixture;i++) await new Promise(r=>setTimeout(r,50)); return await window.runFixture(); })()`, awaitPromise: true, returnByValue: true }, sessionId);
  if (outcome.exceptionDetails) {
    console.error(JSON.stringify(await send('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true }, sessionId)));
    throw new Error(outcome.exceptionDetails.exception?.description || outcome.exceptionDetails.text);
  }
  await mkdir('tmp/pdfs', { recursive: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 1200, deviceScaleFactor: 1, mobile: false }, sessionId);
  const screenshot = await send('Page.captureScreenshot', { captureBeyondViewport: true }, sessionId);
  await writeFile('tmp/pdfs/overview-print-browser.png', Buffer.from(screenshot.data, 'base64'));
  const printed = await send('Page.printToPDF', { preferCSSPageSize: true, displayHeaderFooter: false, printBackground: true }, sessionId);
  const printPdf = Buffer.from(printed.data, 'base64');
  const printPdfText = printPdf.toString('latin1');
  if ((printPdfText.match(/\/Type\s*\/Page\b/g) || []).length !== 1) throw new Error('Compact thermal print generated an extra page');
  await writeFile('tmp/pdfs/overview-browser-print.pdf', printPdf);
  console.log(JSON.stringify({ browser: executable, passed: outcome.result.value }, null, 2));
} finally {
  if (ws?.readyState === WebSocket.OPEN) { await send('Browser.close').catch(() => {}); ws.close(); }
  await exited;
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
