// Render a design file to PNG using the real app in headless Chromium.
//   node tools/render.ts <design.json> [out.png] [--mode schematic|realistic|both] [--numbers] [--width 700]
//                        [--underlay ref.png [--opacity 0.5]] [--grid] [--compare ref.png]
// --width      output image width in pixels (the opening plus a small margin).
// --mode both  writes <out>-schematic.png and <out>-realistic.png.
// --underlay   draws a reference image (straightened and cropped to the opening; see tools/rectify.ts)
//              over the glass and under the lead lines, to check a tracing.
// --grid       draws an inch grid, labelled every 5", for reading coordinates.
// --compare    also writes <out>-compare.png: the reference beside the render(s), same height.
import { writeFile, readFile } from 'node:fs/promises';
import { Renderer, dataUrl, gridHtml, pngDataUrl, type Mode } from './lib/browser.ts';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const bool = (name: string) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const mode = flag('--mode') ?? 'schematic';
const width = Math.max(200, Number(flag('--width') ?? 700));
const underlayFile = flag('--underlay');
const opacity = Number(flag('--opacity') ?? 0.5);
const compareFile = flag('--compare');
const numbers = bool('--numbers');
const grid = bool('--grid');
const [input, outArg] = args;
if (!input || !['schematic', 'realistic', 'both'].includes(mode)) {
  console.error('usage: node tools/render.ts <design.json> [out.png] [--mode schematic|realistic|both] [--numbers] [--width 700] [--underlay ref.png [--opacity 0.5]] [--grid] [--compare ref.png]');
  process.exit(2);
}
const out = outArg ?? input.replace(/\.json$/, '') + '.png';
const base = out.replace(/\.png$/, '');
const design = await readFile(input, 'utf8');
const underlay = underlayFile ? { src: await dataUrl(underlayFile), opacity } : undefined;

const r = await Renderer.open();
try {
  const modes: Mode[] = mode === 'both' ? ['schematic', 'realistic'] : [mode as Mode];
  const shots: { m: Mode; png: Buffer }[] = [];
  let info;
  for (const m of modes) {
    const res = await r.design(design, { mode: m, numbers, width, underlay, grid });
    const file = modes.length > 1 ? `${base}-${m}.png` : out;
    await writeFile(file, res.png);
    console.log(`wrote ${file}`);
    shots.push({ m, png: res.png });
    info = res.info;
  }
  if (compareFile) {
    const items = [{ src: await dataUrl(compareFile), title: 'Reference' }, ...shots.map((s) => ({ src: pngDataUrl(s.png), title: s.m }))];
    const cell = Math.min(width, 420);
    const png = await r.html(gridHtml(items, { cols: items.length, cellWidth: cell }), items.length * (cell + 14) + 32);
    await writeFile(`${base}-compare.png`, png);
    console.log(`wrote ${base}-compare.png`);
  }
  console.log(`panes: ${info!.panes}, strokes: ${info!.strokes}, dangling line ends: ${info!.dangling}`);
  if (r.errors.length) { console.error('page errors:\n' + r.errors.join('\n')); process.exitCode = 1; }
} finally {
  await r.close();
}
