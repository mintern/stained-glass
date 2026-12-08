// Measures of design quality that can be computed rather than eyeballed:
// line elegance (kinks, wobble, inflections, tight curves), colour proportions, piece sizes.
import type { DesignDoc, Stroke, Vec } from './types.ts';
import type { SlottedPane } from './panes.ts';
import { derivCubic, evalCubic, strokeCubics, isStraight, type Cubic } from './bezier.ts';
import { presetForColor, familyById } from '../data/glass-catalog.ts';

export interface StrokeQuality {
  id: string;
  /** Visible corners where a curve meets something at an angle (not deliberate line corners). */
  kinks: { p: Vec; deg: number }[];
  /** Changes of bending direction (an S-curve has 1). */
  inflections: number;
  /** Bends whose curvature rises and falls more than once: lumps. */
  wobbles: { p: Vec }[];
  /** Tightest radius on the visible part, inches (Infinity for straight lines). */
  minRadius: number;
  minRadiusAt: Vec | null;
}

const KINK_DEG = 4;
/** Curvature below this (radius > 150") counts as straight. */
const FLAT_K = 1 / 150;
/** A curvature peak must be this much higher than the dips either side to count. */
const PEAK_RATIO = 1.5;

const curvature = (c: Cubic, t: number) => {
  const d1 = derivCubic(c, t);
  // Second derivative of a cubic.
  const a = c[0], b = c[1], cc = c[2], d = c[3];
  const d2: Vec = [
    6 * (1 - t) * (cc[0] - 2 * b[0] + a[0]) + 6 * t * (d[0] - 2 * cc[0] + b[0]),
    6 * (1 - t) * (cc[1] - 2 * b[1] + a[1]) + 6 * t * (d[1] - 2 * cc[1] + b[1]),
  ];
  const sp = Math.hypot(d1[0], d1[1]);
  return sp < 1e-9 ? 0 : (d1[0] * d2[1] - d1[1] * d2[0]) / (sp * sp * sp);
};

const angleBetween = (a: Vec, b: Vec) => {
  const la = Math.hypot(a[0], a[1]), lb = Math.hypot(b[0], b[1]);
  if (la < 1e-9 || lb < 1e-9) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (la * lb)))) * 180) / Math.PI;
};

/** Tangent at the start / end of a cubic, robust to zero-length handles. */
function endTangent(c: Cubic, which: 'start' | 'end'): Vec {
  const pts = which === 'start' ? [c[0], c[1], c[2], c[3]] : [c[3], c[2], c[1], c[0]];
  for (let i = 1; i < 4; i++) {
    const d: Vec = [pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]];
    if (Math.hypot(d[0], d[1]) > 1e-6) return which === 'start' ? d : [-d[0], -d[1]];
  }
  return [0, 0];
}

export function strokeQuality(s: Stroke, frame: { width: number; height: number }): StrokeQuality {
  const cubics = strokeCubics(s);
  const n = s.anchors.length;
  const inside = (p: Vec) => p[0] >= 0.05 && p[1] >= 0.05 && p[0] <= frame.width - 0.05 && p[1] <= frame.height - 0.05;

  // Kinks: at an anchor joining two segments where at least one is curved and it isn't marked a corner.
  const kinks: StrokeQuality['kinks'] = [];
  const joins = s.closed ? n : n - 2;
  for (let j = 0; j < joins; j++) {
    const ai = s.closed ? j : j + 1;
    const a = s.anchors[ai];
    // A sharp point (no handles either side, e.g. a teardrop tip) or a marked corner is deliberate.
    if (a.kind === 'corner' || (!a.in && !a.out) || !inside(a.p)) continue;
    const prev = cubics[(ai - 1 + cubics.length) % cubics.length], next = cubics[ai % cubics.length];
    if (!prev || !next) continue;
    const curvedPrev = !isStraight(s.anchors[(ai - 1 + n) % n], a), curvedNext = !isStraight(a, s.anchors[(ai + 1) % n]);
    if (!curvedPrev && !curvedNext) continue; // two straight lines meeting: a deliberate corner
    const deg = angleBetween(endTangent(prev, 'end'), endTangent(next, 'start'));
    // Curve-to-curve: any visible angle is a kink. Curve-to-line: only shallow angles (steep ones are corners).
    const both = !!a.in && !!a.out;
    if (deg > KINK_DEG && (both || deg < 60)) kinks.push({ p: a.p, deg: Math.round(deg) });
  }

  // Curvature profile along the visible part of the stroke.
  const samples: { k: number; p: Vec }[] = [];
  cubics.forEach((c, i) => {
    const straight = isStraight(s.anchors[i], s.anchors[(i + 1) % n]);
    const N = 32;
    for (let k = 0; k <= N; k++) {
      if (k === 0 && i > 0) continue;
      const t = k / N, p = evalCubic(c, t);
      if (!inside(p)) { samples.push({ k: NaN, p }); continue; }
      samples.push({ k: straight ? 0 : curvature(c, t), p });
    }
  });

  let minRadius = Infinity, minRadiusAt: Vec | null = null;
  for (const x of samples) if (Number.isFinite(x.k) && Math.abs(x.k) > 1e-9 && 1 / Math.abs(x.k) < minRadius) { minRadius = 1 / Math.abs(x.k); minRadiusAt = x.p; }

  // Split into runs of one bending direction (gaps: outside the frame, or straight).
  let inflections = 0, lastSign = 0;
  const runs: { k: number; p: Vec }[][] = [];
  let run: { k: number; p: Vec }[] = [];
  const flush = () => { if (run.length) runs.push(run); run = []; };
  for (const x of samples) {
    if (!Number.isFinite(x.k)) { flush(); lastSign = 0; continue; }
    if (Math.abs(x.k) < FLAT_K) { flush(); continue; }
    const sg = Math.sign(x.k);
    if (lastSign && sg !== lastSign) { inflections++; flush(); }
    lastSign = sg;
    run.push(x);
  }
  flush();

  // Wobble: within one bend, more than one prominent curvature peak.
  const wobbles: StrokeQuality['wobbles'] = [];
  for (const r of s.closed ? [] : runs) { // closed shapes (drops, ovals) bend unevenly by design
    const m = r.map((x) => Math.abs(x.k));
    const peaks: number[] = [];
    for (let i = 1; i < m.length - 1; i++) {
      if (!(m[i] > m[i - 1] && m[i] >= m[i + 1])) continue;
      let lo = m[i], ro = m[i];
      for (let j = i - 1; j >= 0 && m[j] <= m[i]; j--) lo = Math.min(lo, m[j]);
      for (let j = i + 1; j < m.length && m[j] <= m[i]; j++) ro = Math.min(ro, m[j]);
      if (m[i] >= PEAK_RATIO * Math.max(lo, ro) && m[i] > 1 / 60) peaks.push(i);
    }
    if (peaks.length >= 2) wobbles.push({ p: r[peaks[1]].p });
  }

  return { id: s.id, kinks, inflections, wobbles, minRadius, minRadiusAt };
}

export interface ColorShare {
  colorId: string;
  name: string;
  /** Family group from the catalogue (clear, blue, red, …), when known. */
  group?: string;
  area: number;
  share: number;
  pieces: number;
}

/** Glass area per colour, largest first. */
export function colorShares(doc: DesignDoc, slotted: SlottedPane[]): ColorShare[] {
  const total = slotted.reduce((s, p) => s + p.pane.area, 0) || 1;
  const by = new Map<string, { area: number; pieces: number }>();
  for (const sp of slotted) {
    const cid = doc.slots.find((s) => s.id === sp.slot)?.color ?? '?';
    const e = by.get(cid) ?? { area: 0, pieces: 0 };
    e.area += sp.pane.area; e.pieces++;
    by.set(cid, e);
  }
  return [...by].map(([colorId, e]) => {
    const c = doc.colors.find((x) => x.id === colorId);
    const preset = c ? presetForColor(c) : undefined;
    return { colorId, name: c?.name ?? colorId, group: preset ? familyById(preset.family)?.group : undefined, area: e.area, share: e.area / total, pieces: e.pieces };
  }).sort((a, b) => b.area - a.area);
}

export const SIZE_BUCKETS = [4, 8, 15, 30, 60] as const;

/** Piece counts by area: <4, 4–8, 8–15, 15–30, 30–60, ≥60 sq in. */
export function sizeHistogram(areas: number[]): Record<string, number> {
  const labels = ['<4', '4-8', '8-15', '15-30', '30-60', '60+'];
  const out: Record<string, number> = Object.fromEntries(labels.map((l) => [l, 0]));
  for (const a of areas) {
    const i = SIZE_BUCKETS.findIndex((b) => a < b);
    out[labels[i < 0 ? labels.length - 1 : i]]++;
  }
  return out;
}

/** Design targets checked by `validate --limits` (all optional). Ranges are [min, max]. */
export interface Limits {
  pieces?: [number, number];
  medianPieceSqIn?: [number, number];
  /** Largest single piece, sq in. */
  maxPieceSqIn?: number;
  /**
   * Share of glass area (0..1) per colour. Keys match a colour's name or id (case-insensitive
   * substring, e.g. "steel blue"), or a catalogue group with "group:" (e.g. "group:clear").
   */
  colorShare?: Record<string, [number, number]>;
  /** Most distinct glasses. */
  maxColors?: number;
  /** Most X-crossings (four lines meeting); lines that cross everywhere read as busy. */
  maxCrossings?: number;
  /** Most bending-direction changes allowed in one line. */
  maxInflections?: number;
}

export function checkLimits(l: Limits, facts: { pieces: number; median: number; max: number; shares: ColorShare[]; crossings: number; quality: StrokeQuality[] }): string[] {
  const out: string[] = [];
  const range = (what: string, v: number, r: [number, number] | undefined, fmt = (x: number) => String(+x.toFixed(1))) => {
    if (!r) return;
    if (v < r[0]) out.push(`${what} ${fmt(v)} is below the target ${fmt(r[0])}–${fmt(r[1])}`);
    if (v > r[1]) out.push(`${what} ${fmt(v)} is above the target ${fmt(r[0])}–${fmt(r[1])}`);
  };
  range('piece count', facts.pieces, l.pieces);
  range('median piece (sq in)', facts.median, l.medianPieceSqIn);
  if (l.maxPieceSqIn !== undefined && facts.max > l.maxPieceSqIn) out.push(`largest piece ${facts.max.toFixed(0)} sq in is above the target ${l.maxPieceSqIn}`);
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  for (const [key, r] of Object.entries(l.colorShare ?? {})) {
    const k = key.toLowerCase();
    const hit = k.startsWith('group:')
      ? facts.shares.filter((s) => s.group === k.slice(6))
      : facts.shares.filter((s) => s.name.toLowerCase().includes(k) || s.colorId.toLowerCase() === k);
    const share = hit.reduce((a, s) => a + s.share, 0);
    range(`"${key}" share of glass area`, share, r, pct);
  }
  if (l.maxColors !== undefined && facts.shares.length > l.maxColors) out.push(`${facts.shares.length} glasses used; target is at most ${l.maxColors}`);
  if (l.maxCrossings !== undefined && facts.crossings > l.maxCrossings) out.push(`${facts.crossings} X-crossings (four-way junctions); target is at most ${l.maxCrossings}`);
  if (l.maxInflections !== undefined) {
    for (const q of facts.quality) if (q.inflections > l.maxInflections) out.push(`line "${q.id}" changes bending direction ${q.inflections} times; target is at most ${l.maxInflections}`);
  }
  return out.map((s) => `limit: ${s}`);
}
