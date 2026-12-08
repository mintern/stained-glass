// Build design files from a design *source*: a TypeScript module written with the design kit.
//   node tools/build.ts designs/src/<name>.ts [--variant a,b] [--out designs] [--limits limits.json]
//                       [--render] [--sheet [out/<name>-sheet.png]] [--mode realistic|schematic] [--reference ref.png]
//
// The module's default export is a Design, or a function (params) => Design. If it also exports
// `variants` (an object of name → params), every variant is built, to designs/<name>-<variant>.json;
// otherwise the single design goes to designs/<name>.json. Each output is validated (with --limits,
// against the design targets) and summarised. --render writes schematic + realistic PNGs per output;
// --sheet writes one contact sheet of all of them (realistic by default).
import { writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { Design } from '../src/kit/index.ts';
import { validate } from './validate.ts';
import { Renderer, type Mode } from './lib/browser.ts';
import { renderSheet } from './lib/sheet.ts';
import type { Limits } from '../src/model/quality.ts';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const bool = (name: string) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const only = flag('--variant')?.split(',');
const outDir = flag('--out') ?? 'designs';
const limitsFile = flag('--limits');
const mode = (flag('--mode') ?? 'realistic') as Mode;
const reference = flag('--reference');
const render = bool('--render');
let sheet: string | undefined;
{
  const i = args.indexOf('--sheet');
  if (i >= 0) {
    const next = args[i + 1];
    const explicit = next && next.endsWith('.png');
    sheet = explicit ? next : '';
    args.splice(i, explicit ? 2 : 1);
  }
}
const [src] = args;
if (!src) {
  console.error('usage: node tools/build.ts designs/src/<name>.ts [--variant a,b] [--out designs] [--limits limits.json] [--render] [--sheet [file.png]] [--mode realistic|schematic] [--reference ref.png]');
  process.exit(2);
}

const name = basename(src).replace(/\.[cm]?[tj]s$/, '');
const mod = await import(pathToFileURL(resolve(src)).href);
const make = mod.default as Design | ((p: unknown) => Design);
if (!make) { console.error(`${src}: no default export (export a Design, or a function returning one)`); process.exit(2); }
const variants = (mod.variants ?? null) as Record<string, unknown> | null;
const limits = limitsFile ? JSON.parse(readFileSync(limitsFile, 'utf8')) as Limits : undefined;

const jobs: { file: string; label: string; params: unknown }[] = variants
  ? Object.entries(variants).filter(([k]) => !only || only.includes(k)).map(([k, p]) => ({ file: join(outDir, `${name}-${k}.json`), label: `${name}-${k}`, params: p }))
  : [{ file: join(outDir, `${name}.json`), label: name, params: undefined }];
if (!jobs.length) { console.error(`no variants match ${only}`); process.exit(2); }

const built: { label: string; json: string; file: string }[] = [];
let failed = false;
for (const j of jobs) {
  let d: Design;
  try {
    d = typeof make === 'function' ? make(j.params) : make;
    if (!(d instanceof Design)) throw new Error('the default export did not produce a Design');
    if (variants && typeof make === 'function' && !d.name.includes(j.label.slice(name.length + 1))) d.name = `${d.name} (${j.label.slice(name.length + 1)})`;
  } catch (e) {
    console.error(`✗ ${j.label}: ${(e as Error).message}`);
    failed = true;
    continue;
  }
  const json = d.toJSON();
  await writeFile(j.file, json + '\n');
  const rep = validate(json, limits);
  const s = rep.stats as Record<string, any>;
  console.log(`\n${rep.ok ? '✓' : '✗'} ${j.file}: ${s.pieces} pieces, median ${s.medianPieceSqIn} sq in, sizes ${JSON.stringify(s.pieceSizes)}`);
  console.log(`  colours: ${s.colorShares.join('; ')}`);
  console.log(`  junctions T ${s.junctions.T} / X ${s.junctions.X}; lines: ${s.lines.kinks} kinks, ${s.lines.wobbly} wobbly, ≤${s.lines.maxInflections} inflections`);
  if (d.nonStandard.length) console.log(`  not in the standard selection (confirm with your fabricator): ${[...new Set(d.nonStandard)].join(', ')}`);
  for (const e of rep.errors) console.log(`  ERROR: ${e}`);
  for (const w of rep.warnings) console.log(`  warning: ${w}`);
  if (!rep.ok) failed = true;
  built.push({ label: j.label, json, file: j.file });
}

if ((render || sheet !== undefined) && built.length) {
  const r = await Renderer.open();
  try {
    if (render) {
      for (const b of built) {
        for (const m of ['schematic', 'realistic'] as Mode[]) {
          const { png } = await r.design(b.json, { mode: m, numbers: m === 'schematic', width: 600 });
          const f = join('out', `${b.label}-${m}.png`);
          await writeFile(f, png);
          console.log(`wrote ${f}`);
        }
      }
    }
    if (sheet !== undefined) {
      const f = sheet || join('out', `${name}-sheet.png`);
      await writeFile(f, await renderSheet(r, built, { mode, title: name, reference }));
      console.log(`wrote ${f}`);
    }
  } finally {
    await r.close();
  }
}
process.exitCode = failed ? 1 : 0;
