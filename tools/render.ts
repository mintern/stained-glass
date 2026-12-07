// Render a design file to PNG using the real app in headless Chromium.
//   node tools/render.ts <design.json> [out.png] [--mode schematic|realistic|both] [--numbers] [--width 900]
// With --mode both, writes <out>-schematic.png and <out>-realistic.png.
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const bool = (name: string) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const mode = flag('--mode') ?? 'schematic';
const width = Number(flag('--width') ?? 700);
const numbers = bool('--numbers');
const [input, outArg] = args;
if (!input) { console.error('usage: node tools/render.ts <design.json> [out.png] [--mode schematic|realistic|both] [--numbers]'); process.exit(2); }
const out = outArg ?? input.replace(/\.json$/, '') + '.png';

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
const port = (server.address() as any).port;

const design = await readFile(input, 'utf8');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${port}/index.html`);
  await page.waitForFunction(() => (window as any).sg?.ready);
  await page.evaluate(([d, n]) => {
    const { store } = (window as any).sg;
    store.load(d);
    store.setUI({ showNumbers: n });
  }, [design, numbers] as const);
  const modes = mode === 'both' ? ['schematic', 'realistic'] : [mode];
  for (const m of modes) {
    await page.evaluate((m) => { const { store, canvas } = (window as any).sg; store.setUI({ mode: m }); store.flush(); canvas.fit(); }, m);
    await page.waitForTimeout(150);
    const file = modes.length > 1 ? out.replace(/\.png$/, `-${m}.png`) : out;
    const stage = page.locator('#stage');
    await stage.screenshot({ path: file });
    console.log(`wrote ${file}`);
  }
  const info = await page.evaluate(() => {
    const { store } = (window as any).sg;
    return { panes: store.slotted.length, strokes: store.doc.strokes.length, dangling: store.arrangement.junctions.filter((j: any) => j.degree === 1).length };
  });
  console.log(`panes: ${info.panes}, strokes: ${info.strokes}, dangling line ends: ${info.dangling}`);
  if (errors.length) { console.error('page errors:\n' + errors.join('\n')); process.exitCode = 1; }
  void width;
} finally {
  await browser.close();
  server.close();
}
