// Render many designs onto one contact sheet, for choosing between them.
//   node tools/sheet.ts <design.json ...> [--out out/sheet.png] [--mode realistic|schematic]
//                       [--cols 6] [--width 240] [--title "Round 2"] [--reference ref.png] [--numbers]
// Each design is captioned with its piece count, median piece size, warnings and main colours.
import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { Renderer, type Mode } from './lib/browser.ts';
import { renderSheet } from './lib/sheet.ts';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const bool = (name: string) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const out = flag('--out') ?? 'out/sheet.png';
const mode = (flag('--mode') ?? 'realistic') as Mode;
const cols = flag('--cols');
const width = Number(flag('--width') ?? 240);
const title = flag('--title');
const reference = flag('--reference');
const numbers = bool('--numbers');
if (!args.length || !['schematic', 'realistic'].includes(mode)) {
  console.error('usage: node tools/sheet.ts <design.json ...> [--out out/sheet.png] [--mode realistic|schematic] [--cols 6] [--width 240] [--title "…"] [--reference ref.png] [--numbers]');
  process.exit(2);
}
const items = await Promise.all(args.map(async (f) => ({ label: basename(f, '.json'), json: await readFile(f, 'utf8') })));
const r = await Renderer.open();
try {
  const png = await renderSheet(r, items, { mode, cols: cols ? Number(cols) : undefined, cellWidth: width, title, reference, numbers });
  await writeFile(out, png);
  console.log(`wrote ${out} (${items.length} designs)`);
} finally {
  await r.close();
}
