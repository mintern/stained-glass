// End-to-end check of the editing tools in headless Chromium.
//   node test/e2e-tools.ts        (writes screenshots to out/e2e-tools-*.png)
import { chromium, type Page } from 'playwright';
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

type V = [number, number];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const S = (fn: string, arg?: unknown) => page.evaluate(new Function('arg', `const {store, canvas} = window.sg; ${fn}`) as any, arg);
async function toClient(p: V): Promise<V> {
  return page.evaluate(([x, y]) => {
    const m = (document.querySelector('svg.canvas') as SVGSVGElement).getScreenCTM()!;
    return [x * m.a + m.e, y * m.d + m.f] as [number, number];
  }, p);
}
async function drag(from: V, to: V, steps = 8) {
  const a = await toClient(from), b = await toClient(to);
  await page.mouse.move(a[0], a[1]);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps);
  await page.mouse.up();
  await settle();
}
async function click(p: V) { const c = await toClient(p); await page.mouse.click(c[0], c[1]); await settle(); }
async function settle() { await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); }
const anchor = (stroke: string, i: number) => S(`return store.doc.strokes.find(s => s.id === arg.s).anchors[arg.i].p`, { s: stroke, i }) as Promise<V>;
const near = (a: number, b: number, eps: number, msg: string) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);
const shot = (name: string) => page.locator('#stage').screenshot({ path: join(root, `out/e2e-tools-${name}.png`) });
async function step(name: string, fn: () => Promise<void>) {
  try { await fn(); console.log(`✔ ${name}`); } catch (e) { console.log(`✖ ${name}\n   ${(e as Error).message}`); process.exitCode = 1; }
}

try {
  await page.goto(`http://localhost:${port}/index.html`);
  await page.waitForFunction(() => (window as any).sg?.ready);
  const sample = await readFile(join(root, 'designs/sample-flow.json'), 'utf8');
  await S(`store.load(arg); store.flush(); canvas.fit();`, sample);
  await settle();
  const panes0 = (await S('return store.slotted.length')) as number;

  await step('anchor drag moves anchor', async () => {
    await drag([12, 24], [13, 25.5]);
    const p = await anchor('sweep1', 1);
    near(p[0], 13, 0.05, 'x'); near(p[1], 25.5, 0.05, 'y');
  });

  await step('dragging a pane moves its bounding lines and attached lines follow', async () => {
    const c0 = await anchor('circle1', 0);
    const panesBefore = (await S('return store.slotted.length')) as number;
    await drag([20, 11], [21, 13]);
    const c1 = await anchor('circle1', 0);
    near(c1[0] - c0[0], 1, 0.05, 'circle dx'); near(c1[1] - c0[1], 2, 0.05, 'circle dy');
    const tie = await anchor('tie2', 1);
    near(tie[0], c1[0], 0.01, 'tie follows x'); near(tie[1], c1[1], 0.01, 'tie follows y');
    const tieStart = await anchor('tie2', 0);
    near(tieStart[1], 0, 0.01, 'tie start stays on frame');
    assert.equal((await S('return store.slotted.length')) as number, panesBefore, 'pane count unchanged');
    const slot = (await S(`const sp = store.slotted.find(sp => Math.hypot(sp.pane.interior[0]-21, sp.pane.interior[1]-13) < 1.5); return sp && sp.slot;`)) as number;
    assert.equal(slot, 4, 'moved circle keeps its slot');
    await shot('pane-move');
  });

  await step('segment bend passes through cursor', async () => {
    const grab = (await S(`const s = store.doc.strokes.find(s => s.id === 'sweep2');
      const c = [s.anchors[0], s.anchors[1]]; const P0=c[0].p, P1=[P0[0]+c[0].out[0], P0[1]+c[0].out[1]], P3=c[1].p, P2=[P3[0]+c[1].in[0], P3[1]+c[1].in[1]];
      const t=0.5, mt=0.5; return [mt*mt*mt*P0[0]+3*mt*mt*t*P1[0]+3*mt*t*t*P2[0]+t*t*t*P3[0], mt*mt*mt*P0[1]+3*mt*mt*t*P1[1]+3*mt*t*t*P2[1]+t*t*t*P3[1]];`)) as V;
    const target: V = [grab[0] + 1.5, grab[1]];
    await drag(grab, target);
    const d = (await S(`const s = store.doc.strokes.find(s => s.id === 'sweep2');
      let best = 1e9; for (let i = 0; i <= 400; i++) { const T = i / 200; const seg = Math.min(1, Math.floor(T)); const t = T - seg;
        const a = s.anchors[seg], b = s.anchors[seg+1]; const P0=a.p, P1=[P0[0]+(a.out?.[0]??0), P0[1]+(a.out?.[1]??0)], P3=b.p, P2=[P3[0]+(b.in?.[0]??0), P3[1]+(b.in?.[1]??0)];
        const mt=1-t; const x = mt*mt*mt*P0[0]+3*mt*mt*t*P1[0]+3*mt*t*t*P2[0]+t*t*t*P3[0], y = mt*mt*mt*P0[1]+3*mt*mt*t*P1[1]+3*mt*t*t*P2[1]+t*t*t*P3[1];
        best = Math.min(best, Math.hypot(x - arg[0], y - arg[1])); } return best;`, target)) as number;
    assert.ok(d < 0.1, `curve misses target by ${d}`);
    await shot('1-bend');
  });

  await step('Alt-drag translates a whole stroke', async () => {
    const before = (await S(`return structuredClone(store.doc.strokes.find(s => s.id === 'sweep5').anchors.map(a => a.p))`)) as V[];
    const grab = (await S(`return store.doc.strokes.find(s => s.id === 'sweep5').anchors[1].p`)) as V;
    // Grab the line a little away from the anchor (on the curve near T≈1.3).
    const g = (await S(`const s = store.doc.strokes.find(s => s.id === 'sweep5'); const a = s.anchors[1], b = s.anchors[2];
      const P0=a.p, P1=[P0[0]+a.out[0], P0[1]+a.out[1]], P3=b.p, P2=[P3[0]+b.in[0], P3[1]+b.in[1]]; const t=0.3, mt=0.7;
      return [mt*mt*mt*P0[0]+3*mt*mt*t*P1[0]+3*mt*t*t*P2[0]+t*t*t*P3[0], mt*mt*mt*P0[1]+3*mt*mt*t*P1[1]+3*mt*t*t*P2[1]+t*t*t*P3[1]];`)) as V;
    void grab;
    await page.keyboard.down('Alt');
    await drag(g, [g[0], g[1] + 1]);
    await page.keyboard.up('Alt');
    const after = (await S(`return store.doc.strokes.find(s => s.id === 'sweep5').anchors.map(a => a.p)`)) as V[];
    after.forEach((p, i) => { near(p[0], before[i][0], 0.05, `x${i}`); near(p[1], before[i][1] + 1, 0.05, `y${i}`); });
  });

  await step('Cmd-drag soft-pulls nearby anchors with falloff', async () => {
    await S(`store.setUI({ softRadius: 5 })`);
    const near1 = await anchor('sweep1', 1);
    const far = await anchor('sweep3', 2);
    const grab: V = [near1[0] + 0.3, near1[1] + 0.3];
    const a = await toClient(grab);
    await page.mouse.move(a[0], a[1]);
    await page.keyboard.down('Meta');
    await settle();
    await shot('2-soft-hover');
    await drag(grab, [grab[0] + 2, grab[1]]);
    await page.keyboard.up('Meta');
    const n2 = await anchor('sweep1', 1), f2 = await anchor('sweep3', 2);
    assert.ok(n2[0] - near1[0] > 1.5, `near anchor moved ${n2[0] - near1[0]}`);
    near(f2[0], far[0], 1e-6, 'far anchor unchanged');
  });

  await step('pen draws an attached line across the panel; pane count increases', async () => {
    const before = (await S('return store.slotted.length')) as number;
    const nStrokes = (await S('return store.doc.strokes.length')) as number;
    await page.keyboard.press('p');
    await click([0.02, 20]);
    await click([12, 19]);
    await click([25.86, 21]);
    const after = (await S('return store.slotted.length')) as number;
    const s = (await S('return store.doc.strokes.at(-1)')) as any;
    assert.equal((await S('return store.doc.strokes.length')) as number, nStrokes + 1);
    assert.equal(s.start?.to, 'frame'); assert.equal(s.end?.to, 'frame');
    assert.ok(after > before, `panes ${before} -> ${after}`);
    await shot('3-pen');
  });

  await step('circle tool adds a closed stroke and a pane', async () => {
    const before = (await S('return store.slotted.length')) as number;
    await page.keyboard.press('o');
    await drag([3, 49.5], [6, 52.5]);
    const s = (await S('return store.doc.strokes.at(-1)')) as any;
    assert.ok(s.closed, 'closed');
    assert.equal((await S('return store.ui.tool')) as string, 'select');
    assert.ok(((await S('return store.slotted.length')) as number) > before);
  });

  await step('delete removes the selected circle; undo restores it', async () => {
    const n = (await S('return store.doc.strokes.length')) as number;
    await page.keyboard.press('Backspace');
    await settle();
    assert.equal((await S('return store.doc.strokes.length')) as number, n - 1);
    await page.keyboard.press('Meta+z');
    await settle();
    assert.equal((await S('return store.doc.strokes.length')) as number, n);
  });

  await step('teardrop tool + insert anchor with pen on selected line', async () => {
    await page.keyboard.press('t');
    await drag([19, 44], [22, 49]);
    const td = (await S('return store.doc.strokes.at(-1)')) as any;
    assert.ok(td.closed && td.anchors[0].kind === 'corner');
    // Select sweep5 and insert an anchor with the pen.
    await page.keyboard.press('v');
    const g = (await S(`const s = store.doc.strokes.find(s => s.id === 'sweep5'); const a = s.anchors[0], b = s.anchors[1];
      const P0=a.p, P1=[P0[0]+a.out[0], P0[1]+a.out[1]], P3=b.p, P2=[P3[0]+b.in[0], P3[1]+b.in[1]]; const t=0.5, mt=0.5;
      return [mt*mt*mt*P0[0]+3*mt*mt*t*P1[0]+3*mt*t*t*P2[0]+t*t*t*P3[0], mt*mt*mt*P0[1]+3*mt*mt*t*P1[1]+3*mt*t*t*P2[1]+t*t*t*P3[1]];`)) as V;
    await click(g);
    assert.deepEqual((await S('return store.selection.strokes')) as string[], ['sweep5']);
    await page.keyboard.press('p');
    await click(g);
    assert.equal((await S(`return store.doc.strokes.find(s => s.id === 'sweep5').anchors.length`)) as number, 4);
    await page.keyboard.press('v');
  });

  await step('number keys assign selected panes; paint bucket assigns on click', async () => {
    const pt: V = [3, 25];
    await click(pt);
    const idx = (await S('return store.selection.panes[0]')) as number;
    assert.ok(idx >= 0, 'pane selected');
    await page.keyboard.press('9');
    await settle();
    assert.equal((await S('return store.slotted[store.selection.panes[0]].slot')) as number, 9);
    await S('store.setUI({ paintSlot: 4 })');
    await click([22, 52]);
    const slot = (await S(`const i = store.slotted.findIndex(sp => { const {x0,y0,x1,y1} = sp.pane.bbox; return 22>=x0&&22<=x1&&52>=y0&&52<=y1 && sp.pane.interior; });
      return store.slotted.filter(sp => { const p=[22,52]; let inside=false; const poly=sp.pane.outer; for (let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j]; if((a[1]>p[1])!==(b[1]>p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) inside=!inside;} return inside; })[0]?.slot;`)) as number;
    assert.equal(slot, 4);
    await page.keyboard.press('Escape');
    assert.equal((await S('return store.ui.paintSlot')) as any, null);
  });

  await step('marquee selects anchors; lint overlay; selection screenshot', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.down('Shift');
    await drag([10, 20], [17, 28]);
    await page.keyboard.up('Shift');
    const n = ((await S('return store.selection.anchors.length')) as number);
    assert.ok(n >= 1, `selected ${n} anchors`);
    await page.keyboard.press('l');
    await settle();
    await shot('4-selection-lint');
    await page.keyboard.press('l');
  });

  await step('anchor endpoint snaps & attaches to a line when dropped near it', async () => {
    // tie3 runs frame→frame; drag its end to sweep4.
    const target = (await S(`const s = store.doc.strokes.find(s => s.id === 'sweep4'); const a = s.anchors[1], b = s.anchors[2];
      const P0=a.p, P1=[P0[0]+a.out[0], P0[1]+a.out[1]], P3=b.p, P2=[P3[0]+b.in[0], P3[1]+b.in[1]]; const t=0.85, mt=0.15;
      return [mt*mt*mt*P0[0]+3*mt*mt*t*P1[0]+3*mt*t*t*P2[0]+t*t*t*P3[0], mt*mt*mt*P0[1]+3*mt*mt*t*P1[1]+3*mt*t*t*P2[1]+t*t*t*P3[1]];`)) as V;
    const end = await anchor('tie3', 1);
    // Pull it off the frame first (beyond slide tolerance), then drop near sweep4.
    const a = await toClient(end), b = await toClient([target[0] + 0.05, target[1]]);
    await page.mouse.move(a[0], a[1]); await page.mouse.down();
    await page.mouse.move(a[0] - 80, a[1] - 60, { steps: 5 });
    await page.mouse.move(b[0], b[1], { steps: 10 });
    await page.mouse.up();
    await settle();
    const s = (await S(`return store.doc.strokes.find(s => s.id === 'tie3')`)) as any;
    assert.equal(s.end?.to, 'sweep4');
  });

  await step('undo all the way restores the original pane count', async () => {
    for (let i = 0; i < 40; i++) await page.keyboard.press('Meta+z');
    await settle();
    assert.equal((await S('return store.slotted.length')) as number, panes0);
  });

  await step('help dialog opens with ?', async () => {
    await page.keyboard.press('?');
    await settle();
    assert.ok(await page.locator('dialog.help-dialog[open]').count());
    await page.screenshot({ path: join(root, 'out/e2e-tools-5-help.png') });
    await page.keyboard.press('Escape');
  });

  if (errors.length) { console.log('page errors:\n' + errors.join('\n')); process.exitCode = 1; }
} finally {
  await browser.close();
  server.close();
}
