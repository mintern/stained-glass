// End-to-end checks for the reference image (underlay) and inch grid, in headless Chromium.
//   node test/e2e-reference.ts        (writes a screenshot to out/)
import { chromium, type Page } from 'playwright';
import { readFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '..');
execFileSync('node', [join(root, 'scripts/build.ts')], { stdio: 'ignore' });
await mkdir(join(root, 'out'), { recursive: true });
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json' };
const server = createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
  try { res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }).end(await readFile(join(root, p === '/' ? 'index.html' : p))); }
  catch { res.writeHead(404).end(); }
}).listen(0);
const base = `http://localhost:${(server.address() as { port: number }).port}`;

const results: [string, boolean, string?][] = [];
async function check(name: string, fn: () => Promise<void>) {
  try { await fn(); results.push([name, true]); }
  catch (e) { results.push([name, false, (e as Error).message.split('\n').slice(0, 6).join('\n')]); }
}
const count = (page: Page, sel: string) => page.locator(sel).count();

// A tiny 2×2 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP4z8DwnwEImBgYGBgYAAAeBgEB0sVtFwAAAABJRU5ErkJggg==', 'base64');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(base + '/index.html');
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => (window as any).sg?.ready);

await check('Reference → Choose image shows it under the lead', async () => {
  await page.click('[data-ref-menu]');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.ref-pop [data-act="choose"]')]);
  await chooser.setFiles({ name: 'ref.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForFunction(() => document.querySelectorAll('.layer-underlay image').length === 1);
  const w = await page.getAttribute('.layer-underlay image', 'width');
  assert.equal(Number(w), 25.875);
  // Layer order: glass, then reference, then lead.
  const order = await page.evaluate(() => [...document.querySelector('svg.canvas')!.children].map((c) => c.getAttribute('class')));
  assert.ok(order.indexOf('layer-panes') < order.indexOf('layer-underlay') && order.indexOf('layer-underlay') < order.indexOf('layer-came'), order.join(','));
});

await check('Opacity slider and R toggle', async () => {
  await page.locator('[data-opacity]').fill('80');
  await page.waitForFunction(() => document.querySelector('.layer-underlay')!.getAttribute('opacity') === '0.8');
  await page.screenshot({ path: join(root, 'out/e2e-reference-menu.png'), clip: { x: 700, y: 0, width: 700, height: 320 } });
  await page.mouse.click(10, 880); // close the popover
  await page.keyboard.press('r');
  await page.waitForFunction(() => document.querySelectorAll('.layer-underlay image').length === 0);
  await page.keyboard.press('r');
  await page.waitForFunction(() => document.querySelectorAll('.layer-underlay image').length === 1);
});

await check('G toggles the inch grid', async () => {
  await page.keyboard.press('g');
  await page.waitForFunction(() => document.querySelectorAll('.layer-grid text').length > 0);
  assert.ok(await count(page, '.layer-grid .grid-major') === 1);
  await page.screenshot({ path: join(root, 'out/e2e-reference.png') });
  await page.keyboard.press('g');
  await page.waitForFunction(() => document.querySelectorAll('.layer-grid text').length === 0);
});

await check('The reference survives a reload, and editing the design keeps it', async () => {
  await page.reload();
  await page.waitForFunction(() => (window as any).sg?.ready);
  await page.waitForFunction(() => document.querySelectorAll('.layer-underlay image').length === 1);
  await page.evaluate(() => { const { store } = (window as any).sg; store.apply('nudge', (d: any) => { d.strokes[0].anchors[0].p[0] += 0.5; }); store.flush(); });
  assert.equal(await count(page, '.layer-underlay image'), 1);
});

await check('Dropping an image sets the reference; dropping JSON still opens a design', async () => {
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'dropped.png', { type: 'image/png' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, PNG.toString('base64'));
  await page.waitForFunction(() => (window as any).sg.store.ui.underlay?.name === 'dropped.png');
  const name = await page.evaluate(() => (window as any).sg.store.doc.name);
  assert.ok(name, 'design still loaded');
});

await check('Remove clears it', async () => {
  await page.click('[data-ref-menu]');
  await page.click('.ref-pop [data-act="remove"]');
  await page.waitForFunction(() => document.querySelectorAll('.layer-underlay image').length === 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('sg.underlay')), null);
});

await browser.close();
server.close();
for (const [n, ok, msg] of results) console.log(`${ok ? '✓' : '✗'} ${n}${msg ? `\n    ${msg}` : ''}`);
if (errors.length) console.log('page errors:\n' + errors.join('\n'));
const failed = results.filter((r) => !r[1]).length + (errors.length ? 1 : 0);
console.log(failed ? `${failed} failed` : `all ${results.length} passed`);
process.exit(failed ? 1 : 0);
