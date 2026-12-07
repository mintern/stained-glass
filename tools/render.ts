// Render a design file to PNG using the real app in headless Chromium.
//   node tools/render.ts <design.json> [out.png] [--mode schematic|realistic|both] [--numbers] [--width 700]
// --width is the output image width in pixels (the opening plus a small margin).
// With --mode both, writes <out>-schematic.png and <out>-realistic.png.
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { normalizeDoc } from '../src/model/doc.ts';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const bool = (name: string) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const mode = flag('--mode') ?? 'schematic';
const width = Math.max(200, Number(flag('--width') ?? 700));
const numbers = bool('--numbers');
const [input, outArg] = args;
if (!input || !['schematic', 'realistic', 'both'].includes(mode)) {
  console.error('usage: node tools/render.ts <design.json> [out.png] [--mode schematic|realistic|both] [--numbers] [--width 700]');
  process.exit(2);
}
const out = outArg ?? input.replace(/\.json$/, '') + '.png';

const design = await readFile(input, 'utf8');
const doc = normalizeDoc(design); // fail fast with a readable error
const root = resolve(import.meta.dirname, '..');
execFileSync('node', [join(root, 'scripts/build.ts')], { stdio: 'ignore' });

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json' };
const server = createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
  try {
    const body = await readFile(join(root, p === '/' ? 'index.html' : p));
    res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(0);
const port = (server.address() as { port: number }).port;

// Size the viewport to the design's aspect so the opening fills it (Canvas.fit leaves 40px margins).
const margin = 40;
const vw = width + 2 * margin - 2 * 12;
const vh = Math.round((vw - 2 * margin) * (doc.frame.height / doc.frame.width)) + 2 * margin;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${port}/index.html`);
  await page.waitForFunction(() => (window as any).sg?.ready);
  // Hide the app chrome so the stage is the whole viewport.
  await page.addStyleTag({ content: '#topbar,#toolbar,#sidebar,#statusbar{display:none!important} body{display:block} #workspace{display:block;height:100vh} #stage{height:100vh}' });
  await page.evaluate(([d, n]) => {
    const { store } = (window as any).sg;
    store.load(d);
    store.setUI({ showNumbers: n });
  }, [design, numbers] as const);
  const modes = mode === 'both' ? ['schematic', 'realistic'] : [mode];
  for (const m of modes) {
    await page.evaluate((m) => { const { store, canvas } = (window as any).sg; store.setUI({ mode: m, hover: null, pinned: null }); store.select({}); store.flush(); canvas.fit(); store.flush(); }, m);
    await page.waitForTimeout(m === 'realistic' ? 400 : 150);
    // Crop to the opening (frame came bounds) plus a small margin.
    const box = await page.evaluate(() => {
      const el = document.querySelector('.frame-came') ?? document.querySelector('.layer-panes');
      const r = el!.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    });
    const pad = 12;
    const clip = {
      x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad),
      width: Math.min(vw, box.width + 2 * pad), height: Math.min(vh, box.height + 2 * pad),
    };
    const file = modes.length > 1 ? out.replace(/\.png$/, '') + `-${m}.png` : out;
    await page.screenshot({ path: file, clip });
    console.log(`wrote ${file}`);
  }
  const info = await page.evaluate(() => {
    const { store } = (window as any).sg;
    return { panes: store.slotted.length, strokes: store.doc.strokes.length, dangling: store.arrangement.junctions.filter((j: any) => j.degree === 1).length };
  });
  console.log(`panes: ${info.panes}, strokes: ${info.strokes}, dangling line ends: ${info.dangling}`);
  if (errors.length) { console.error('page errors:\n' + errors.join('\n')); process.exitCode = 1; }
} finally {
  await browser.close();
  server.close();
}
