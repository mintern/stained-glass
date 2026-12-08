// Import Oceanside's sheet-glass listing into src/data/oceanside-glass.ts.
//
// Usage: node tools/import-oceanside.ts "<saved page>.html" [out.ts]
//
// Save https://www.oceansideglass.com/collections/sheet-glass (fully scrolled, "Web page, complete")
// and pass the .html; the swatch images are read from its "_files" folder. Needs ImageMagick
// (`magick`) to measure colours; on macOS, AVIF swatches are decoded with `sips` when ImageMagick can't. Only names, codes, textures and measured colours are written:
// no images or page text.
//
// Colours are measured from Oceanside's backlit swatch photos: the trimmed mean (middle half by
// luminance) of the photo, skipping the logo in the top-right corner. Texture highlights and shadows
// fall in the trimmed tails, so the result is close to the glass's flat transmitted colour.
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import type { TextureId } from '../src/model/types.ts';

const [src, outArg] = process.argv.slice(2);
if (!src) { console.error('usage: node tools/import-oceanside.ts <saved page.html> [out.ts]'); process.exit(2); }
const out = resolve(outArg ?? new URL('../src/data/oceanside-glass.ts', import.meta.url).pathname);
const html = readFileSync(src, 'utf8');

const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

interface Raw { name: string; sku: string; img: string }
const raws: Raw[] = [];
for (const m of html.matchAll(/<div class="product-item product-item--border[\s\S]*?product-item__hover-container/g)) {
  const b = m[0];
  const name = /product-item__product-title[^>]*><a [^>]*>([^<]*)<\/a>/.exec(b)?.[1];
  const sku = /product-item__sku">\s*([^<]*?)\s*<\/div>/.exec(b)?.[1];
  const img = /<img[^>]*\ssrc="([^"]*)"/.exec(b)?.[1];
  if (name && sku && img) raws.push({ name: unescape(name).replace(/\s+/g, ' ').trim(), sku: sku.trim(), img: decodeURIComponent(img) });
  else console.warn(`skip (incomplete listing): ${name ?? '?'} ${sku ?? ''}`);
}
if (!raws.length) { console.error('No products found. Is this the saved sheet-glass collection page?'); process.exit(1); }

// SKU texture suffix → app texture. Vecchio and Crackle have no exact counterpart; they're rendered
// with the nearest texture at a different scale.
const SUFFIX: Record<string, { texture: TextureId; textureScale?: number; label?: string }> = {
  S: { texture: 'smooth' }, A: { texture: 'artique' }, W: { texture: 'waterglass' }, RR: { texture: 'rough-rolled' },
  H: { texture: 'hammered' }, HS: { texture: 'hammered', textureScale: 0.55, label: 'Small Hammered' },
  G: { texture: 'granite' }, GG: { texture: 'ice' }, K: { texture: 'krinkle' }, QR: { texture: 'reeded' },
  C: { texture: 'reeded', textureScale: 0.35, label: 'Cord' }, RW: { texture: 'rain', label: 'RainWater' },
  SN: { texture: 'satin', label: 'Satin' }, Seedy: { texture: 'seedy' },
  V: { texture: 'artique', textureScale: 1.6, label: 'Vecchio' }, CRACKLE: { texture: 'krinkle', textureScale: 1.6, label: 'Crackle' },
};
// What the product name says the texture is, to catch listing errors (a SKU pasted onto the wrong product).
const NAME_TEXTURE: [RegExp, string[]][] = [
  [/Artique/, ['A']], [/Waterglass/, ['W']], [/Rough Rolled/, ['RR']], [/Small\) Hammered/, ['HS']], [/Hammered/, ['H']],
  [/Crystal Ice/, ['GG']], [/Granite/, ['G']], [/Seedy/, ['Seedy']], [/Quarter-Reed/, ['QR']], [/Cord/, ['C']],
  [/RainWater/, ['RW']], [/Satin/, ['SN']], [/Vecchio/, ['V']], [/Krinkle/, ['K']], [/Crackle/, ['CRACKLE']],
  [/Smooth/, ['S']],
];

interface Product { code: string; colorCode: string; colorName: string; suffix: string; texture: TextureId; textureScale?: number; label?: string; img: string }
const products: Product[] = [];
const seen = new Set<string>();
for (const r of raws) {
  // Skip variants that look the same as their base glass in a design (coatings, thicknesses, low-iron
  // clears) and reactive glass, which only shows its colour after fusing.
  if (/-IR$|-MIR$|-IR\b|\b[25]MM\b|ICE|XTL/.test(r.sku) || /Iridescent|Irid\b|Thin|Double Thick|Reactive/.test(r.name)) continue;
  const sku = r.sku.replace(/-F$/, '');
  const clean = r.name.replace(/[®™]/g, '').replace(/\s*Fusible\s*$/, '').replace(/,?\s*"Chrome"$/, '').trim();
  let colorCode: string, suffix: string;
  let m: RegExpExecArray | null;
  if (/^BR-/.test(sku)) {
    // Baroque: the code names the colour; BR-Clear is clear Baroque.
    colorCode = sku === 'BR-Clear' ? '100' : sku; suffix = 'BR';
  } else if ((m = /^(\d{3,4}(?:-\d{1,2})?)(Seedy|CRACKLE|HS|RR|GG|QR|RW|SN|S|A|W|H|G|K|C|V)$/.exec(sku))) {
    colorCode = m[1]; suffix = m[2];
  } else if ((m = /^(\d{3,4}(?:-\d{1,2})?)(AV|FL)$/.exec(sku))) {
    colorCode = sku; suffix = 'S'; // Aventurine, FireLight: one-off sheets
  } else if ((m = /^((?:Spirit-|OA-)?[\d-]+?(?:CC)?)S?$/.exec(sku))) {
    colorCode = m[1]; suffix = 'S'; // specialty opals (60-, 6000-…CC, Spirit, OpalArt)
  } else { console.warn(`skip (unrecognised SKU): ${r.sku} ${r.name}`); continue; }
  const expected = NAME_TEXTURE.find(([re]) => re.test(clean))?.[1];
  if (suffix !== 'BR' && expected && !expected.includes(suffix)) { console.warn(`skip (SKU ${r.sku} doesn't match name "${r.name}")`); continue; }
  const code = sku === 'BR-Clear' ? 'BR-Clear' : sku;
  if (seen.has(code)) { console.warn(`skip (duplicate SKU): ${r.sku} ${r.name}`); continue; }
  seen.add(code);
  const colorName = clean
    .replace(/Med\. /, 'Medium ')
    .replace(/\s*(Transparent|Smooth|Artique|Waterglass|Rough Rolled|\(Small\) Hammered|Hammered|Crystal Ice|Granite|Seedy|Quarter-Reed|Cord|RainWater|Satin|Vecchio|Krinkle|Crackle|Baroque)\b,?/g, ' ')
    .replace(/\s+,/g, ',').replace(/,\s*$/, '').replace(/\s+/g, ' ').trim()
    .replace(/^Clear\/Clear$/, 'Clear').replace(/^Clear \(\)$/, 'Clear');
  const tex = suffix === 'BR' ? { texture: 'baroque' as TextureId } : SUFFIX[suffix];
  const img = join(dirname(src), r.img);
  if (!existsSync(img)) { console.warn(`skip (no swatch image): ${r.sku}`); continue; }
  products.push({ code, colorCode, colorName, suffix, ...tex, img });
}

/** Trimmed-mean colour of a swatch photo, ignoring the logo (top-right). */
const scratch = mkdtempSync(join(tmpdir(), 'oceanside-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
function measure(file: string): [number, number, number] {
  const N = 48;
  const raw = (f: string) => execFileSync('magick', [f, '-resize', `${N}x${N}!`, '-colorspace', 'sRGB', '-depth', '8', 'rgb:-'], { maxBuffer: 1 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
  let buf: Buffer;
  try { buf = raw(file); } catch {
    const png = join(scratch, 'swatch.png');
    execFileSync('sips', ['-s', 'format', 'png', '--resampleWidth', '200', file, '--out', png], { stdio: 'ignore' });
    buf = raw(png);
  }
  const px: [number, number, number, number][] = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (x > N * 0.62 && y < N * 0.38) continue;
    const i = (y * N + x) * 3;
    const [r, g, b] = [buf[i], buf[i + 1], buf[i + 2]];
    px.push([r, g, b, 0.2126 * r + 0.7152 * g + 0.0722 * b]);
  }
  px.sort((a, b) => a[3] - b[3]);
  const mid = px.slice(Math.floor(px.length * 0.25), Math.ceil(px.length * 0.75));
  const avg = (k: number) => Math.round(mid.reduce((s, p) => s + p[k], 0) / mid.length);
  return [avg(0), avg(1), avg(2)];
}
const hex = (c: number[]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');

// Opacity and the texture a "smooth" opal sheet renders with, from the colour name.
function look(code: string, name: string): { opacity: number; opal?: 'opalescent' | 'wispy' } {
  if (/Transparent/.test(name) || /^Clear$/.test(name)) return { opacity: 0 };
  if (/^1009/.test(code)) return { opacity: 1, opal: 'opalescent' };
  if (/^200$/.test(code)) return { opacity: 0.95, opal: 'opalescent' };
  if (/Pearl Opal|Spirit|OpalArt|FireLight/.test(name)) return { opacity: 0.85, opal: 'opalescent' };
  if (/\bOpal\b/.test(name) || /^2\d\d-/.test(code)) return { opacity: 0.9, opal: 'opalescent' }; // 2xx: opal series
  if (/Aventurine/.test(name)) return { opacity: 0.5 };
  if (/^BR-/.test(code)) return { opacity: /White/.test(name) ? 0.45 : 0.15 };
  if (/White|Ivory|Lamp Mix|Wispy/.test(name)) {
    if (/Wispy/.test(name)) return { opacity: 0.4, opal: 'wispy' };
    if (/^White$/.test(name)) return { opacity: 0.6, opal: 'opalescent' };
    return { opacity: 0.65, opal: 'wispy' };
  }
  return { opacity: 0 };
}

// Colour group: the earliest colour word in the name (white/clear only when there's no other), else
// the measured hue.
const GROUP_WORDS: [RegExp, string][] = [
  [/clear/i, 'clear'], [/white|ivory|vanilla|almond|cream|crystal opal|firelight|pearl opal$/i, 'white'],
  [/gray|grey|pewter|sterling|cinder|raincloud|murano/i, 'gray'], [/black\b|charcoal|licorice/i, 'black'],
  [/amber|gold|marigold|persimmon/i, 'amber'], [/yellow|sunflower|meadowlark|mimosa|lemongrass/i, 'yellow'],
  [/orange|flame|inferno|rust|terra cotta/i, 'orange'], [/red\b|ruby|cherry|burgundy|strawberr/i, 'red'],
  [/pink|champagne|cinnamon/i, 'pink'], [/purple|lavender|lilac|grape|violet|blackberry/i, 'purple'],
  [/blue|aqua|sky|navy|topaz|chambray|hydrangea|mariner/i, 'blue'],
  [/green|olive|lime|jade|celadon|teal|emerald|seafoam|fern|moss|congo|rainforest|lagoon/i, 'green'],
  [/brown|bronze|chocolate|chestnut|taupe|khaki|hawkwings|sierra/i, 'brown'],
];
function group(name: string, rgb: number[]): string {
  let best: [number, string] | undefined;
  for (const [re, g] of GROUP_WORDS) {
    const m = re.exec(name);
    const at = m ? m.index + (g === 'white' || g === 'clear' ? 1000 : 0) : Infinity;
    if (m && (!best || at < best[0])) best = [at, g];
  }
  if (best) return best[1];
  const [r, g, b] = rgb.map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.08) return max > 0.85 ? 'clear' : max < 0.2 ? 'black' : 'gray';
  const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  return h < 15 || h >= 340 ? 'red' : h < 35 ? 'orange' : h < 55 ? 'amber' : h < 70 ? 'yellow' : h < 165 ? 'green' : h < 255 ? 'blue' : 'purple';
}

interface Color { code: string; name: string; hex: string; opacity: number; group: string; products: { code: string; texture: TextureId; textureScale?: number; label?: string }[] }
const colors = new Map<string, Color & { swatch?: string; prefer: number }>();
const PREF = (s: string) => (s === 'S' ? 0 : s === 'A' ? 1 : 2); // which swatch represents the colour
for (const p of products) {
  let c = colors.get(p.colorCode);
  if (!c) colors.set(p.colorCode, c = { code: p.colorCode, name: p.colorName, hex: '', opacity: 0, group: '', products: [], prefer: 9 });
  if (PREF(p.suffix) < c.prefer) { c.prefer = PREF(p.suffix); c.swatch = p.img; c.name = p.colorName; }
}
for (const p of products) {
  const c = colors.get(p.colorCode)!;
  const { opal } = look(c.code, c.name);
  const texture = p.texture === 'smooth' && opal ? opal : p.texture;
  const prod: Color['products'][number] = { code: p.code, texture };
  if (p.textureScale) prod.textureScale = p.textureScale;
  if (p.label) prod.label = p.label;
  c.products.push(prod);
}
const list: Color[] = [];
for (const c of colors.values()) {
  const rgb = measure(c.swatch!);
  const { opacity } = look(c.code, c.name);
  list.push({ code: c.code, name: c.name, hex: hex(rgb), opacity, group: group(c.name, rgb), products: c.products });
}

const today = new Date().toISOString().slice(0, 10);
const body = list.map((c) => `  ${JSON.stringify(c).replace(/"(\w+)":/g, '$1: ').replace(/,(?=[a-z]+: |\{)/g, ', ')},`).join('\n');
writeFileSync(out, `// Oceanside Glass sheet glass: every colour in their current sheet-glass line, with the textures each
// is made in. GENERATED by tools/import-oceanside.ts on ${today}; don't edit by hand, re-run the tool.
//
// Codes are Oceanside's (formerly Spectrum Glass) without the "-F" fusible suffix. \`hex\` is measured
// from Oceanside's backlit swatch photo: an approximation of the transmitted colour, not a colour-accurate
// reference. \`opacity\` is estimated from the name (opal, streaky, wispy).
import type { TextureId } from '../model/types.ts';

export interface OceansideProduct {
  code: string;
  texture: TextureId;
  textureScale?: number;
  /** Texture name when it differs from the app's texture name (e.g. Cord, Vecchio). */
  label?: string;
}

export interface OceansideColor {
  /** Colour code: the SKU without its texture suffix, e.g. 152 (Ruby Red), 538-4 (Steel Blue). */
  code: string;
  name: string;
  hex: string;
  opacity: number;
  group: string;
  products: OceansideProduct[];
}

/** In Oceanside's listing order (roughly by colour). */
export const OCEANSIDE: OceansideColor[] = [
${body}
];
`);
console.log(`${list.length} colours, ${products.length} products → ${out}`);
