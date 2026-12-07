// Vector + cubic Bézier helpers. Pure functions, no DOM.
import type { Vec, Anchor, Stroke } from './types.ts';

export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
export const scale = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: Vec, b: Vec) => a[0] * b[1] - a[1] * b[0];
export const len = (a: Vec) => Math.hypot(a[0], a[1]);
export const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lerp = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const norm = (a: Vec): Vec => { const l = len(a); return l > 1e-12 ? [a[0] / l, a[1] / l] : [0, 0]; };

/** Absolute control points of one cubic segment. */
export type Cubic = [Vec, Vec, Vec, Vec];

export function evalCubic(c: Cubic, t: number): Vec {
  const mt = 1 - t;
  const a = mt * mt * mt, b = 3 * mt * mt * t, d = 3 * mt * t * t, e = t * t * t;
  return [
    a * c[0][0] + b * c[1][0] + d * c[2][0] + e * c[3][0],
    a * c[0][1] + b * c[1][1] + d * c[2][1] + e * c[3][1],
  ];
}

export function derivCubic(c: Cubic, t: number): Vec {
  const mt = 1 - t;
  const a = 3 * mt * mt, b = 6 * mt * t, d = 3 * t * t;
  return [
    a * (c[1][0] - c[0][0]) + b * (c[2][0] - c[1][0]) + d * (c[3][0] - c[2][0]),
    a * (c[1][1] - c[0][1]) + b * (c[2][1] - c[1][1]) + d * (c[3][1] - c[2][1]),
  ];
}

/** de Casteljau split at t. */
export function splitCubic(c: Cubic, t: number): [Cubic, Cubic] {
  const p01 = lerp(c[0], c[1], t), p12 = lerp(c[1], c[2], t), p23 = lerp(c[2], c[3], t);
  const p012 = lerp(p01, p12, t), p123 = lerp(p12, p23, t);
  const m = lerp(p012, p123, t);
  return [[c[0], p01, p012, m], [m, p123, p23, c[3]]];
}

/** Rough length via control polygon / chord average. */
export function approxLength(c: Cubic): number {
  const poly = dist(c[0], c[1]) + dist(c[1], c[2]) + dist(c[2], c[3]);
  return (poly + dist(c[0], c[3])) / 2;
}

/** Segments of a stroke as absolute cubics. Closed strokes wrap. */
export function strokeCubics(s: Stroke): Cubic[] {
  const out: Cubic[] = [];
  const n = s.anchors.length;
  const segs = s.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = s.anchors[i], b = s.anchors[(i + 1) % n];
    out.push(anchorCubic(a, b));
  }
  return out;
}

export function anchorCubic(a: Anchor, b: Anchor): Cubic {
  // A segment with no handles at either end is a straight line; put the control points at
  // the thirds so the curve parameter is uniform along it (t = 0.25 is a quarter of the way).
  if (isZero(a.out) && isZero(b.in)) return [a.p, lerp(a.p, b.p, 1 / 3), lerp(a.p, b.p, 2 / 3), b.p];
  return [a.p, add(a.p, a.out ?? [0, 0]), add(b.p, b.in ?? [0, 0]), b.p];
}

const isZero = (v?: Vec) => !v || (Math.abs(v[0]) < 1e-12 && Math.abs(v[1]) < 1e-12);

/** True if the segment between two anchors is a straight line with no handles. */
export function isStraight(a: Anchor, b: Anchor): boolean {
  return isZero(a.out) && isZero(b.in);
}

export function segmentCount(s: Stroke): number {
  return s.closed ? s.anchors.length : Math.max(0, s.anchors.length - 1);
}

/** Evaluate a stroke at global parameter T = segment index + local t. */
export function evalStroke(s: Stroke, T: number): Vec {
  const cubics = strokeCubics(s);
  if (cubics.length === 0) return s.anchors[0]?.p ?? [0, 0];
  const { seg, t } = splitParam(T, cubics.length);
  return evalCubic(cubics[seg], t);
}

export function tangentStroke(s: Stroke, T: number): Vec {
  const cubics = strokeCubics(s);
  if (cubics.length === 0) return [1, 0];
  const { seg, t } = splitParam(T, cubics.length);
  return derivCubic(cubics[seg], t);
}

export function splitParam(T: number, nSegs: number): { seg: number; t: number } {
  const clamped = Math.max(0, Math.min(nSegs, T));
  let seg = Math.floor(clamped);
  if (seg >= nSegs) seg = nSegs - 1;
  return { seg, t: clamped - seg };
}

/** Number of flattening steps for a cubic, aiming for ~`step` inches per chord. */
export function flattenSteps(c: Cubic, step = 0.12): number {
  // Straight lines need 1 step.
  const l = approxLength(c);
  const chord = dist(c[0], c[3]);
  if (l - chord < 1e-6 * Math.max(1, chord)) return 1;
  return Math.max(6, Math.min(256, Math.ceil(l / step)));
}

/**
 * Flatten a stroke to a polyline. Returns points and their global params.
 * For closed strokes the last point equals the first.
 */
export function flattenStroke(s: Stroke, step = 0.12): { pts: Vec[]; ts: number[] } {
  const cubics = strokeCubics(s);
  const pts: Vec[] = [], ts: number[] = [];
  if (cubics.length === 0) return { pts, ts };
  cubics.forEach((c, i) => {
    const n = flattenSteps(c, step);
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      pts.push(k === n ? c[3] : evalCubic(c, t));
      ts.push(i + t);
    }
  });
  return { pts, ts };
}

/** Closest point on a cubic to p. Returns local t and distance. */
export function nearestOnCubic(c: Cubic, p: Vec): { t: number; d: number; pt: Vec } {
  const N = 24;
  let bestT = 0, bestD = Infinity;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const d = dist(evalCubic(c, t), p);
    if (d < bestD) { bestD = d; bestT = t; }
  }
  // Refine by ternary-ish search around the best sample.
  let lo = Math.max(0, bestT - 1 / N), hi = Math.min(1, bestT + 1 / N);
  for (let it = 0; it < 30; it++) {
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    if (dist(evalCubic(c, m1), p) < dist(evalCubic(c, m2), p)) hi = m2; else lo = m1;
  }
  const t = (lo + hi) / 2;
  const pt = evalCubic(c, t);
  return { t, d: dist(pt, p), pt };
}

/** Closest point on a whole stroke; T is the global parameter. */
export function nearestOnStroke(s: Stroke, p: Vec): { T: number; d: number; pt: Vec } {
  let best = { T: 0, d: Infinity, pt: s.anchors[0]?.p ?? ([0, 0] as Vec) };
  strokeCubics(s).forEach((c, i) => {
    const r = nearestOnCubic(c, p);
    if (r.d < best.d) best = { T: i + r.t, d: r.d, pt: r.pt };
  });
  return best;
}

/**
 * "Bend" a cubic so that the point at parameter t moves to `target`, keeping endpoints
 * fixed (Illustrator curvature / Figma bend). Returns new absolute control points P1, P2.
 */
export function bendCubic(c: Cubic, t: number, target: Vec): [Vec, Vec] {
  const tc = Math.max(0.05, Math.min(0.95, t));
  const delta = sub(target, evalCubic(c, tc));
  const mt = 1 - tc;
  // Move P1 by delta*mt*k and P2 by delta*tc*k so that B(t) moves by exactly delta.
  const k = 1 / (3 * tc * mt * (mt * mt + tc * tc));
  return [add(c[1], scale(delta, mt * k)), add(c[2], scale(delta, tc * k))];
}

/** Split segment `seg` of a stroke at local t, inserting a new anchor. Mutates and returns the stroke. */
export function insertAnchor(s: Stroke, seg: number, t: number): Stroke {
  const n = s.anchors.length;
  const a = s.anchors[seg], b = s.anchors[(seg + 1) % n];
  const [l, r] = splitCubic(anchorCubic(a, b), t);
  a.out = sub(l[1], l[0]);
  const mid: Anchor = { p: l[3], in: sub(l[2], l[3]), out: sub(r[1], r[0]), kind: 'smooth' };
  b.in = sub(r[2], r[3]);
  s.anchors.splice(seg + 1, 0, mid);
  // Shift attachment params of anything pointing at this stroke is the caller's job.
  return s;
}

/** SVG path data for a stroke (absolute coordinates). */
export function strokePathD(s: Stroke): string {
  const cubics = strokeCubics(s);
  if (cubics.length === 0) return '';
  const f = (v: Vec) => `${r4(v[0])} ${r4(v[1])}`;
  let d = `M${f(cubics[0][0])}`;
  const n = s.anchors.length;
  cubics.forEach((c, i) => {
    const straight = isStraight(s.anchors[i], s.anchors[(i + 1) % n]);
    d += straight ? ` L${f(c[3])}` : ` C${f(c[1])} ${f(c[2])} ${f(c[3])}`;
  });
  if (s.closed) d += ' Z';
  return d;
}

export const r4 = (x: number) => Math.round(x * 10000) / 10000;

// ---------- polygons ----------

export function polygonArea(poly: Vec[]): number {
  let a = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function pointInPolygon(p: Vec, poly: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export interface BBox { x0: number; y0: number; x1: number; y1: number }

export function bboxOf(pts: Vec[]): BBox {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

export const bboxOverlap = (a: BBox, b: BBox, pad = 0) =>
  a.x0 - pad <= b.x1 && b.x0 - pad <= a.x1 && a.y0 - pad <= b.y1 && b.y0 - pad <= a.y1;

/** Segment intersection; returns params (u along ab, v along cd) or null. */
export function segIntersect(a: Vec, b: Vec, c: Vec, d: Vec): [number, number] | null {
  const r = sub(b, a), s = sub(d, c);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-14) return null; // parallel / collinear: ignored
  const ac = sub(c, a);
  const u = cross(ac, s) / den, v = cross(ac, r) / den;
  if (u < -1e-9 || u > 1 + 1e-9 || v < -1e-9 || v > 1 + 1e-9) return null;
  return [Math.max(0, Math.min(1, u)), Math.max(0, Math.min(1, v))];
}

/**
 * A point well inside a polygon (with optional holes): scans several horizontal lines and
 * returns the midpoint of the widest interior run. Good enough for labels and identity.
 */
export function interiorPoint(outer: Vec[], holes: Vec[][] = []): Vec {
  const bb = bboxOf(outer);
  const rings = [outer, ...holes];
  let best: Vec = [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2];
  let bestScore = -1;
  const N = 15;
  for (let i = 1; i <= N; i++) {
    const y = bb.y0 + ((bb.y1 - bb.y0) * i) / (N + 1);
    const xs: number[] = [];
    for (const ring of rings) {
      for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
        const a = ring[k], b = ring[j];
        if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const w = xs[k + 1] - xs[k];
      // Prefer wide runs near the vertical middle of the shape.
      const vy = 1 - Math.abs(i / (N + 1) - 0.5);
      const score = w * (0.6 + 0.4 * vy);
      if (score > bestScore) { bestScore = score; best = [(xs[k] + xs[k + 1]) / 2, y]; }
    }
  }
  return best;
}
