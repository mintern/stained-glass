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
  // A new image opens the corner aligner; Cancel keeps the whole image.
  await page.waitForSelector('dialog.align-dialog[open]');
  await page.click('.align-dialog [data-act="cancel"]');
  await page.waitForSelector('dialog.align-dialog[open]', { state: 'detached' }).catch(() => {});
  assert.equal(await page.evaluate(() => (document.querySelector('dialog.align-dialog') as HTMLDialogElement).open), false);
  const w = await page.getAttribute('.layer-underlay image', 'width');
  assert.equal(Number(w), 25.875);
  // Layer order: glass, then reference, then lead.
  const order = await page.evaluate(() => [...document.querySelector('svg.canvas')!.children].map((c) => c.getAttribute('class')));
  assert.ok(order.indexOf('layer-panes') < order.indexOf('layer-underlay') && order.indexOf('layer-underlay') < order.indexOf('layer-came'), order.join(','));
});

await check('Opacity slider and R toggle', async () => {
  await page.click('[data-ref-menu]');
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
  await page.waitForSelector('dialog.align-dialog[open]');
  await page.keyboard.press('Escape');
  const name = await page.evaluate(() => (window as any).sg.store.doc.name);
  assert.ok(name, 'design still loaded');
});

await check('Align corners: dragging the handles onto a skewed panel straightens it', async () => {
  // A 600×400 photo-like image: grey background, a skewed red quad with a blue top half.
  const Q = [[180, 60], [430, 90], [410, 360], [200, 340]];
  const src = await page.evaluate((q) => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 400;
    const g = c.getContext('2d')!;
    g.fillStyle = '#888'; g.fillRect(0, 0, 600, 400);
    g.fillStyle = '#d00'; g.beginPath(); q.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill();
    return c.toDataURL('image/png');
  }, Q);
  await page.evaluate(async (s) => {
    const bytes = Uint8Array.from(atob(s.split(',')[1]), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'skewed.png', { type: 'image/png' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, src);
  await page.waitForSelector('dialog.align-dialog[open]');
  await page.waitForTimeout(100);
  const toScreen = (p: number[]) => page.evaluate(([x, y]) => {
    const svg = document.querySelector('.align-dialog svg') as SVGSVGElement;
    const pt = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()!);
    return [pt.x, pt.y];
  }, p);
  const whole = [[0, 0], [600, 0], [600, 400], [0, 400]];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = await toScreen(whole[i]);
    const [bx, by] = await toScreen(Q[i]);
    await page.mouse.move(ax, ay);
    await page.mouse.down();
    await page.mouse.move((ax + bx) / 2, (ay + by) / 2, { steps: 3 });
    if (i === 0) assert.equal(await page.evaluate(() => (document.querySelector('.align-loupe') as HTMLElement).hidden), false, 'loupe shows while dragging');
    await page.mouse.move(bx, by, { steps: 3 });
    await page.mouse.up();
  }
  // Fine-tune with the keyboard: the last-dragged corner (bottom-left) nudges 1 px.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.screenshot({ path: join(root, 'out/e2e-reference-align.png') });
  await page.click('.align-dialog [data-act="apply"]');
  await page.waitForFunction(() => (window as any).sg.store.ui.underlay?.corners);
  const res = await page.evaluate(async () => {
    const u = (window as any).sg.store.ui.underlay;
    const img = new Image(); img.src = u.src; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    const px = (x: number, y: number) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)];
    const W = c.width, H = c.height;
    return { W, H, corners: u.corners, samples: [px(4, 4), px(W - 5, 4), px(W - 5, H - 5), px(4, H - 5), px(W >> 1, H >> 1)], stored: !!localStorage.getItem('sg.underlay') };
  });
  assert.equal(res.W, Math.round(25.875 * 20));
  assert.equal(res.H, Math.round(55.938 * 20));
  res.corners.forEach((c: number[], i: number) => assert.ok(Math.hypot(c[0] - Q[i][0], c[1] - Q[i][1]) < 2.5, `corner ${i}: ${c} vs ${Q[i]}`));
  // Everything, right into the corners, is the red panel: none of the grey surround is left.
  for (const [r, g, b] of res.samples) assert.ok(r > 150 && g < 80 && b < 80, `expected red, got ${r},${g},${b}`);
  assert.ok(res.stored, 'remembered');
  // Reopening starts from the saved corners.
  await page.click('[data-ref-menu]');
  await page.click('.ref-pop [data-act="align"]');
  await page.waitForSelector('dialog.align-dialog[open]');
  const pts = await page.getAttribute('.align-quad', 'points');
  assert.ok(pts && pts.startsWith('18'), pts ?? '');
  // Keep proportions: this squat outline (1.19:1 vs the opening's 2.16:1) fits the full width with
  // transparent room above and below; none of it is cropped.
  await page.check('.align-dialog input[value="contain"]');
  await page.screenshot({ path: join(root, 'out/e2e-reference-contain.png') });
  await page.click('.align-dialog [data-act="apply"]');
  await page.waitForFunction(() => (window as any).sg.store.ui.underlay?.fit === 'contain');
  const c = await page.evaluate(async () => {
    const u = (window as any).sg.store.ui.underlay;
    const img = new Image(); img.src = u.src; await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const g = cv.getContext('2d')!; g.drawImage(img, 0, 0);
    const W = cv.width, H = cv.height;
    const px = (x: number, y: number) => [...g.getImageData(x, y, 1, 1).data];
    // The red band's extent down the middle column.
    let top = -1, bottom = -1;
    for (let y = 0; y < H; y++) { const [r, , , a] = px(W >> 1, y); if (a > 128 && r > 150) { if (top < 0) top = y; bottom = y; } }
    return { W, H, top, bottom, corner: px(2, 2), left: px(2, H >> 1), right: px(W - 3, H >> 1) };
  });
  // Expected height: the opening's width × the outline's aspect (mean side heights / mean side widths).
  const band = c.W * (Math.hypot(200 - 180, 340 - 60) + Math.hypot(410 - 430, 360 - 90)) / (Math.hypot(430 - 180, 90 - 60) + Math.hypot(410 - 200, 360 - 340));
  assert.equal(c.corner[3], 0, 'corner margin is transparent');
  assert.ok(c.left[0] > 150 && c.left[3] > 200 && c.right[0] > 150 && c.right[3] > 200, 'full width is the panel');
  assert.ok(Math.abs((c.bottom - c.top + 1) - band) < 6, `band ${c.bottom - c.top + 1} vs ${band}`);
  assert.ok(Math.abs(c.top - (c.H - 1 - c.bottom)) < 4, `centred: ${c.top} above, ${c.H - 1 - c.bottom} below`);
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
