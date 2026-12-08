// End-to-end check of the palette, glass picker and realistic rendering in headless Chromium.
//   node test/e2e-palette.ts      (writes screenshots to out/e2e-palette-*.png)
import { chromium } from 'playwright';
import { readFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '..');
execFileSync('node', [join(root, 'scripts/build.ts')], { stdio: 'inherit' });
await mkdir(join(root, 'out'), { recursive: true });
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
  try { res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }).end(await readFile(join(root, p === '/' ? 'index.html' : p))); }
  catch { res.writeHead(404).end(); }
}).listen(0);
const port = (server.address() as any).port;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2 });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const S = (fn: string, arg?: unknown) => page.evaluate(new Function('arg', `const {store, canvas} = window.sg; ${fn}`) as any, arg);
const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const shot = (name: string, sel = 'body') => page.locator(sel).screenshot({ path: join(root, `out/e2e-palette-${name}.png`) });
async function step(name: string, fn: () => Promise<void>) {
  try { await fn(); console.log(`✔ ${name}`); } catch (e) { console.log(`✖ ${name}\n   ${(e as Error).message}`); process.exitCode = 1; }
}

try {
  await page.goto(`http://localhost:${port}/index.html`);
  await page.waitForFunction(() => (window as any).sg?.ready);
  const sample = await readFile(join(root, 'designs/sample-flow.json'), 'utf8');
  await S(`store.load(arg); store.flush(); canvas.fit();`, sample);
  await settle();

  await step('palette renders slots and colours', async () => {
    assert.equal(await page.locator('#palette .slot[data-slot]').count(), 12);
    assert.equal(await page.locator('#palette .color-row').count(), 6);
  });

  await step('hovering a slot highlights exactly its panes', async () => {
    await page.locator('#palette .slot[data-slot="2"]').hover();
    await settle();
    const expected = (await S(`return store.slotted.map((s, i) => s.slot === 2 ? i : -1).filter(i => i >= 0)`)) as number[];
    const lit = await page.locator('.layer-panes .pane.hl').evaluateAll((els) => els.map((e) => Number((e as SVGElement).dataset.pane)));
    assert.deepEqual(lit.sort(), expected.sort());
    assert.ok(expected.length > 0);
    await shot('hover-slot', '#workspace');
  });

  await step('hovering a colour highlights panes of every slot using it', async () => {
    await page.locator('#palette .color-row[data-color="c1"] .color-name').hover();
    await settle();
    const expected = (await S(`const ids = new Set(store.doc.slots.filter(s => s.color === 'c1').map(s => s.id)); return store.slotted.map((s, i) => ids.has(s.slot) ? i : -1).filter(i => i >= 0)`)) as number[];
    const lit = await page.locator('.layer-panes .pane.hl').count();
    assert.equal(lit, expected.length);
    assert.ok(await page.locator('#palette .slot[data-slot="2"].related').count());
  });

  await step('clicking a slot pins it; clicking again unpins', async () => {
    await page.locator('#palette .slot[data-slot="3"]').click();
    assert.deepEqual(await S('return store.ui.pinned'), { kind: 'slot', id: 3 });
    await page.mouse.move(700, 500); // leave palette: highlight stays pinned
    await settle();
    assert.ok((await page.locator('.layer-panes .pane.hl').count()) > 0);
    await page.locator('#palette .slot[data-slot="3"]').click();
    assert.equal(await S('return store.ui.pinned'), null);
  });

  await step('drag a colour onto a slot reassigns it (undoable)', async () => {
    await page.locator('#palette .color-row[data-color="c6"]').dragTo(page.locator('#palette .slot[data-slot="2"]'));
    assert.equal(await S('return store.doc.slots.find(s => s.id === 2).color'), 'c6');
    await S('store.undo()');
    assert.equal(await S('return store.doc.slots.find(s => s.id === 2).color'), 'c1');
  });

  await step('slot detail: set colour and paint toggle', async () => {
    await page.locator('#palette .slot[data-slot="5"]').click();
    await page.locator('#palette .detail-colors [data-color="c2"]').click();
    assert.equal(await S('return store.doc.slots.find(s => s.id === 5).color'), 'c2');
    await page.locator('#palette [data-action="paint"]').click();
    assert.equal(await S('return store.ui.paintSlot'), 5);
    await shot('sidebar', '#sidebar');
    await page.locator('#palette [data-action="paint"]').click();
    assert.equal(await S('return store.ui.paintSlot'), null);
  });

  await step('selected panes + click slot assigns them', async () => {
    await S('store.select({ panes: [0, 1] })');
    await page.locator('#palette .slot[data-slot="9"]').click();
    assert.deepEqual(await S('return [store.slotted[0].slot, store.slotted[1].slot]'), [9, 9]);
    await S('store.select({})');
  });

  await step('glass picker: choose a standard preset updates all slots using the colour', async () => {
    await page.locator('#palette .color-row[data-color="c2"] [data-action="edit-color"]').first().click();
    await page.locator('dialog.glass-picker[open]').waitFor();
    await page.waitForTimeout(400); // swatches fill in batches
    await shot('picker-standard', 'dialog.glass-picker');
    await page.locator('dialog.glass-picker [data-preset="grape-artique"]').click();
    const c = (await S(`return store.doc.colors.find(c => c.id === 'c2')`)) as any;
    assert.equal(c.glass, 'grape-artique');
    assert.equal(c.texture, 'artique');
    const fills = await page.locator('.layer-panes .pane').evaluateAll((els) => els.map((e) => e.getAttribute('fill')));
    const expected = (await S(`return store.slotted.map(s => store.colorForSlot(s.slot).hex)`)) as string[];
    assert.deepEqual(fills, expected);
  });

  await step('glass picker: Oceanside tab flags non-standard combos', async () => {
    await page.locator('dialog.glass-picker [data-tab="mix"]').click();
    await page.locator('dialog.glass-picker [data-family="ruby-red"]').click();
    await page.waitForTimeout(400);
    await shot('picker-mix', 'dialog.glass-picker');
    await page.locator('dialog.glass-picker [data-preset="oc:152W"]').click();
    let text = await page.locator('dialog.glass-picker .gp-avail').textContent();
    assert.match(text ?? '', /Oceanside's current line.*Confirm with your fabricator/);
    assert.equal(await S(`return store.doc.colors.find(c => c.id === 'c2').name`), 'Ruby Red Waterglass');
    await page.locator('dialog.glass-picker [data-preset="mix:ruby-red:krinkle"]').click();
    text = await page.locator('dialog.glass-picker .gp-avail').textContent();
    assert.match(text ?? '', /Not in the standard selection/);
    // Search narrows the colour list.
    await page.locator('dialog.glass-picker .gp-search').fill('topaz');
    assert.equal(await page.locator('dialog.glass-picker .gp-fam').count(), 2);
    await shot('picker-mix-search', 'dialog.glass-picker');
    await page.locator('dialog.glass-picker .gp-search').fill('');
  });

  await step('glass picker: rename and custom', async () => {
    await page.locator('dialog.glass-picker .gp-name').fill('Our red');
    await page.locator('dialog.glass-picker .gp-name').press('Tab');
    assert.equal(await S(`return store.doc.colors.find(c => c.id === 'c2').name`), 'Our red');
    await page.locator('dialog.glass-picker [data-tab="custom"]').click();
    await page.locator('dialog.glass-picker .gp-texture').selectOption('seedy');
    assert.equal(await S(`return store.doc.colors.find(c => c.id === 'c2').texture`), 'seedy');
    await page.locator('dialog.glass-picker .gp-done').click();
    assert.equal(await page.locator('dialog.glass-picker[open]').count(), 0);
  });

  await step('add and delete a colour', async () => {
    await page.locator('#palette .pal-add-color').click();
    await page.locator('dialog.glass-picker .gp-done').click();
    assert.equal(await S('return store.doc.colors.length'), 7);
    await page.locator('#palette .color-row').last().locator('[data-action="delete-color"]').click();
    assert.equal(await S('return store.doc.colors.length'), 6);
  });

  await step('caming selector changes doc.caming', async () => {
    await page.locator('#palette .caming-select').selectOption('round-brass-7-32');
    assert.equal(await S('return store.doc.caming.finish'), 'brass');
    await S('store.undo()');
    assert.equal(await S('return store.doc.caming.finish'), 'black-patina');
  });

  await step('realistic view renders and stays fast while dragging', async () => {
    await S(`store.load(arg); store.setUI({ mode: 'realistic' }); store.flush(); canvas.fit();`, sample);
    await settle();
    assert.ok((await page.locator('.layer-panes .pane[fill^="url(#glass-"]').count()) > 0);
    // Time live updates like a drag does (render on every frame).
    const ms = (await S(`
      const s = store.doc.strokes[0];
      store.beginEdit();
      const t0 = performance.now();
      for (let i = 0; i < 20; i++) { store.updateLive(d => { d.strokes[0].anchors[1].p[0] += 0.05; }); store.flush(); }
      const t = (performance.now() - t0) / 20;
      store.cancelEdit(); store.flush();
      return t;`)) as number;
    console.log(`   realistic live update: ${ms.toFixed(1)} ms/frame`);
    assert.ok(ms < 40, `${ms} ms per frame`);
    await page.locator('#palette .slot[data-slot="2"]').hover();
    await settle();
    await shot('realistic-hover', '#workspace');
  });

  if (errors.length) { console.log('page errors:\n' + errors.join('\n')); process.exitCode = 1; }
} finally {
  await browser.close();
  server.close();
}
