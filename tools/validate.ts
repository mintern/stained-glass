// Validate a design file and report fabrication-relevant facts and measurable design quality.
//   node tools/validate.ts <design.json> [--limits limits.json] [--json] [--strict]
// --limits checks design targets (piece count, colour shares, …; see `Limits` in
// src/model/quality.ts and docs/DESIGN-AGENT.md) and reports misses as warnings.
// Exit code: 0 OK (warnings allowed), 1 hard errors (or warnings with --strict), 2 usage.
import { readFile } from 'node:fs/promises';
import { normalizeDoc, DocError, FRAME_ID } from '../src/model/doc.ts';
import { buildArrangement, paneContains } from '../src/model/arrangement.ts';
import { slotsForDoc } from '../src/model/panes.ts';
import { dist, nearestOnStroke, polygonArea } from '../src/model/bezier.ts';
import { findHinges, describeHinge } from '../src/model/hinges.ts';
import { strokeQuality, colorShares, sizeHistogram, checkLimits, type Limits } from '../src/model/quality.ts';

export interface Report {
  ok: boolean;
  errors: string[];
  warnings: string[];
  stats: Record<string, unknown>;
}

/** Thinness: 1 for a circle, → 0 for slivers (isoperimetric ratio 4πA/P²). */
function roundness(outer: [number, number][]): number {
  let p = 0;
  for (let i = 0; i < outer.length; i++) p += dist(outer[i], outer[(i + 1) % outer.length]);
  return p > 0 ? (4 * Math.PI * Math.abs(polygonArea(outer))) / (p * p) : 0;
}

export function validate(text: string, limits?: Limits): Report {
  const errors: string[] = [], warnings: string[] = [];
  let raw: any;
  try { raw = JSON.parse(text); } catch (e) { return { ok: false, errors: [`Not valid JSON: ${(e as Error).message}`], warnings, stats: {} }; }
  let doc;
  try { doc = normalizeDoc(raw); } catch (e) {
    return { ok: false, errors: [e instanceof DocError ? e.message : String(e)], warnings, stats: {} };
  }
  if (raw.format !== 'stained-glass-design/1') warnings.push(`format should be "stained-glass-design/1" (got ${JSON.stringify(raw.format)})`);

  // Attachments that were dropped or don't land on their host.
  (raw.strokes ?? []).forEach((s: any, i: number) => {
    for (const which of ['start', 'end'] as const) {
      if (!s?.[which]?.to) continue;
      const st = doc.strokes[i];
      if (!st?.[which]) { warnings.push(`stroke "${s.id}": ${which} attachment to "${s[which].to}" ignored (unknown stroke${s.closed ? ', or stroke is closed' : ''})`); continue; }
      if (st[which]!.to === FRAME_ID) continue;
      const host = doc.strokes.find((h) => h.id === st[which]!.to)!;
      const end = which === 'start' ? st.anchors[0].p : st.anchors[st.anchors.length - 1].p;
      if (nearestOnStroke(host, end).d > 0.01) warnings.push(`stroke "${st.id}": ${which} attachment to "${host.id}" could not be resolved (attachment cycle?)`);
    }
  });

  const arr = buildArrangement(doc);
  const slotted = slotsForDoc(doc, arr);
  const { width: W, height: H } = doc.frame;

  // Panes.
  const small = slotted.filter((s) => s.pane.area < 1.5).sort((a, b) => a.pane.area - b.pane.area);
  for (const s of small) warnings.push(`tiny piece: ${s.pane.area.toFixed(2)} sq in near (${s.pane.interior.map((v) => v.toFixed(1)).join(', ')}) — hard to cut; under ~1.5 sq in`);
  const slivers = slotted.filter((s) => s.pane.area >= 1.5 && roundness(s.pane.outer) < 0.12);
  for (const s of slivers) warnings.push(`sliver piece: ${s.pane.area.toFixed(1)} sq in, roundness ${roundness(s.pane.outer).toFixed(2)} near (${s.pane.interior.map((v) => v.toFixed(1)).join(', ')}) — long thin pieces crack`);
  const holed = slotted.filter((s) => s.pane.holes.length);
  for (const s of holed) warnings.push(`piece near (${s.pane.interior.map((v) => v.toFixed(1)).join(', ')}) surrounds a floating shape (no lead line connects it) — a piece of glass can't have a hole; connect it with a line`);

  // Dangling ends.
  const dangling = arr.junctions.filter((j) => j.degree === 1);
  for (const j of dangling) warnings.push(`dangling line end at (${j.p[0].toFixed(2)}, ${j.p[1].toFixed(2)}) — lead that ends mid-glass is decorative only; end lines on another line or the frame`);

  // Hinge lines: straight lead across the whole panel lets it fold.
  const hinges = findHinges(doc);
  for (const h of hinges) warnings.push(`${describeHinge(h)} — the panel can fold along unbroken straight lead; curve it, or stagger junctions so lines end against other lines (or ask the fabricator to reinforce it)`);

  // Line elegance: kinks, wobbles, too many direction changes, curves too tight to cut.
  const fmtP = (p: [number, number]) => `(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`;
  const quality = doc.strokes.map((s) => strokeQuality(s, doc.frame));
  for (const q of quality) {
    for (const k of q.kinks) warnings.push(`kink in "${q.id}" at ${fmtP(k.p)}: the line turns ${k.deg}° abruptly — make the handles collinear (or mark the anchor a corner if it's deliberate)`);
    if (q.wobbles.length) warnings.push(`wobbly line "${q.id}" near ${fmtP(q.wobbles[0].p)}: its curvature rises and falls within one bend (a lump) — redraw it as one or two clean arcs`);
    if (q.inflections > 2) warnings.push(`line "${q.id}" changes bending direction ${q.inflections} times — reads as a wiggle; a sweep is one bend or an S (≤ 2)`);
    if (q.minRadius < 0.75 && q.minRadiusAt) warnings.push(`tight curve in "${q.id}" at ${fmtP(q.minRadiusAt)}: radius ${q.minRadius.toFixed(2)}" — inside curves under ~1" are hard to cut`);
  }

  // Strokes that touch nothing (no pane boundary uses them).
  const used = new Set(arr.panes.flatMap((p) => p.strokes));
  for (const s of doc.strokes) if (!used.has(s.id)) warnings.push(`stroke "${s.id}" doesn't bound any piece (outside the frame, or only dangling)`);

  // Hints.
  for (const h of doc.panes) if (!arr.panes.some((p) => paneContains(p, h.at))) warnings.push(`pane hint at (${h.at.join(', ')}) slot ${h.slot} is not inside any piece`);
  const slotIds = new Set(doc.slots.map((s) => s.id));
  for (const h of doc.panes) if (!slotIds.has(h.slot)) errors.push(`pane hint at (${h.at.join(', ')}) uses slot ${h.slot}, which isn't in "slots"`);

  // Colour usage.
  const bySlot = new Map<number, number>();
  for (const s of slotted) bySlot.set(s.slot, (bySlot.get(s.slot) ?? 0) + 1);
  const colorUse = new Map<string, number>();
  for (const [slot, n] of bySlot) {
    const c = doc.slots.find((x) => x.id === slot)?.color;
    if (c) colorUse.set(c, (colorUse.get(c) ?? 0) + n);
  }
  const colors = [...colorUse].map(([id, n]) => {
    const c = doc.colors.find((x) => x.id === id)!;
    return `${c.name} (${c.texture}): ${n}`;
  });

  const areas = slotted.map((s) => s.pane.area).sort((a, b) => a - b);
  const shares = colorShares(doc, slotted);
  const crossings = arr.junctions.filter((j) => j.degree >= 4).length;
  const median = areas.length ? areas[Math.floor(areas.length / 2)] : 0;
  if (limits) warnings.push(...checkLimits(limits, { pieces: slotted.length, median, max: areas[areas.length - 1] ?? 0, shares, crossings, quality }));
  const stats = {
    name: doc.name,
    frame: `${W} × ${H} in`,
    strokes: doc.strokes.length,
    pieces: slotted.length,
    smallestPieceSqIn: areas.length ? +areas[0].toFixed(2) : null,
    medianPieceSqIn: areas.length ? +areas[Math.floor(areas.length / 2)].toFixed(1) : null,
    largestPieceSqIn: areas.length ? +areas[areas.length - 1].toFixed(1) : null,
    pieceSizes: sizeHistogram(areas),
    danglingEnds: dangling.length,
    hingeLines: hinges.length,
    junctions: { T: arr.junctions.filter((j) => j.degree === 3).length, X: crossings },
    lines: { kinks: quality.reduce((a, q) => a + q.kinks.length, 0), wobbly: quality.filter((q) => q.wobbles.length).length, maxInflections: Math.max(0, ...quality.map((q) => q.inflections)) },
    colorShares: shares.map((s) => `${s.name} ${(s.share * 100).toFixed(1)}% (${s.pieces})`),
    piecesPerColor: colors,
    piecesPerSlot: Object.fromEntries([...bySlot].sort((a, b) => a[0] - b[0])),
  };
  return { ok: errors.length === 0, errors, warnings, stats };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const json = args.includes('--json'), strict = args.includes('--strict');
  const li = args.indexOf('--limits');
  const limitsFile = li >= 0 ? args.splice(li, 2)[1] : undefined;
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) { console.error('usage: node tools/validate.ts <design.json> [--limits limits.json] [--json] [--strict]'); process.exit(2); }
  const limits = limitsFile ? JSON.parse(await readFile(limitsFile, 'utf8')) as Limits : undefined;
  const r = validate(await readFile(file, 'utf8'), limits);
  if (json) console.log(JSON.stringify(r, null, 2));
  else {
    for (const [k, v] of Object.entries(r.stats)) console.log(`${k}: ${Array.isArray(v) ? v.join('; ') : typeof v === 'object' ? JSON.stringify(v) : v}`);
    for (const e of r.errors) console.log(`ERROR: ${e}`);
    for (const w of r.warnings) console.log(`warning: ${w}`);
    console.log(r.ok ? (r.warnings.length ? `OK with ${r.warnings.length} warning(s)` : 'OK') : `FAILED with ${r.errors.length} error(s)`);
  }
  process.exit(!r.ok || (strict && r.warnings.length) ? 1 : 0);
}
