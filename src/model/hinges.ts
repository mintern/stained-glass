// Hinge lines: straight runs of lead that cross the whole panel.
//
// Glass is rigid and lead is soft, so a leaded panel can only bend along a straight line that
// crosses nothing but lead. If such a line runs from frame to frame (one long straight came, or
// several straight cames meeting in line at junctions), the panel can fold along it. Glaziers avoid
// these, especially horizontal ones across the middle: curve the line, or stagger junctions so
// lines end against other lines instead of continuing straight through.
//
// Border lines are fine. The panel is supported all round its edge, so the bending it sees (its own
// weight, wind, a slammed door) is greatest mid-span and falls to almost nothing at the frame. A
// straight line in a narrow band along an edge, such as the inner edge of a traditional border, has
// almost no leverage on it. Lines that stay within BORDER_BAND of a frame edge are not flagged.
//
// Method: find straight runs in every lead line, extend each run's line to the frame, and walk
// along it checking that every point lies on some lead (within half a came width). Runs that are
// covered from frame to frame are hinge lines.
import type { DesignDoc, Vec } from './types.ts';
import { flattenStroke, dist, sub } from './bezier.ts';

export interface Hinge {
  a: Vec;
  b: Vec;
  length: number;
  /** Lead lines the hinge runs along. */
  strokes: string[];
  orientation: 'horizontal' | 'vertical' | 'diagonal';
}

interface Seg { a: Vec; b: Vec; stroke: string }

const CELL = 1; // inches, spatial grid for coverage lookups

/** Width of the edge band where straight lines are fine: 3", or 12% of the span on narrow panels. */
export const borderBand = (span: number) => Math.min(3, 0.12 * span);

const cache = new WeakMap<object, Hinge[]>();

/**
 * Hinge lines in a design. `key` (e.g. the store's current arrangement object) memoises the result
 * while the design is unchanged.
 */
export function findHinges(doc: DesignDoc, key?: object): Hinge[] {
  if (key && cache.has(key)) return cache.get(key)!;
  const r = computeHinges(doc);
  if (key) cache.set(key, r);
  return r;
}

function computeHinges(doc: DesignDoc): Hinge[] {
  const { width: W, height: H } = doc.frame;
  // A fold has to stay inside the came, so "on the lead" means within half the came width.
  const tol = Math.min(0.2, Math.max(0.06, (doc.caming?.width ?? 0.21875) / 2));
  const minSpan = 0.4 * Math.min(W, H); // shorter cuts (across a corner) are not panel-scale hinges
  const minRun = 2;

  // Lead polylines and a grid of their segments.
  const lines = doc.strokes.map((s) => ({ id: s.id, pts: flattenStroke(s, 0.1).pts }));
  const grid = new Map<string, Seg[]>();
  const cellKey = (i: number, j: number) => `${i},${j}`;
  for (const { id, pts } of lines) {
    for (let k = 0; k + 1 < pts.length; k++) {
      const seg = { a: pts[k], b: pts[k + 1], stroke: id };
      const i0 = Math.floor((Math.min(seg.a[0], seg.b[0]) - tol) / CELL), i1 = Math.floor((Math.max(seg.a[0], seg.b[0]) + tol) / CELL);
      const j0 = Math.floor((Math.min(seg.a[1], seg.b[1]) - tol) / CELL), j1 = Math.floor((Math.max(seg.a[1], seg.b[1]) + tol) / CELL);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const kk = cellKey(i, j);
        const list = grid.get(kk);
        if (list) list.push(seg); else grid.set(kk, [seg]);
      }
    }
  }
  const leadAt = (p: Vec): string | null => {
    const list = grid.get(cellKey(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL)));
    if (!list) return null;
    for (const s of list) if (segDist(p, s.a, s.b) <= tol) return s.stroke;
    return null;
  };
  const nearFrame = (p: Vec) => p[0] < tol || p[1] < tol || p[0] > W - tol || p[1] > H - tol;

  const found: Hinge[] = [];
  for (const { pts } of lines) {
    for (const [a, b] of straightRuns(pts, tol * 0.75, minRun)) {
      const chord = clipLine(a, sub(b, a), W, H);
      if (!chord) continue;
      const [p0, p1] = chord;
      const L = dist(p0, p1);
      if (L < minSpan) continue;
      // Skip lines along the frame or in a border band next to it: no leverage there.
      if (inBorderBand(p0, p1, W, H)) continue;
      if (found.some((h) => sameLine(h, p0, p1, 2 * tol))) continue;

      const n = Math.ceil(L / (tol * 0.8));
      const used = new Set<string>();
      let covered = true;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const p: Vec = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
        if (nearFrame(p)) continue;
        const id = leadAt(p);
        if (!id) { covered = false; break; }
        used.add(id);
      }
      if (!covered) continue;
      const ang = Math.abs(Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180 / Math.PI) % 180;
      const orientation = ang < 15 || ang > 165 ? 'horizontal' : Math.abs(ang - 90) < 15 ? 'vertical' : 'diagonal';
      found.push({ a: p0, b: p1, length: L, strokes: [...used], orientation });
    }
  }
  return found.sort((x, y) => y.length - x.length);
}

function inBorderBand(p0: Vec, p1: Vec, W: number, H: number): boolean {
  const bx = borderBand(W), by = borderBand(H);
  const xs = [p0[0], p1[0]], ys = [p0[1], p1[1]];
  return Math.max(...xs) <= bx || Math.min(...xs) >= W - bx || Math.max(...ys) <= by || Math.min(...ys) >= H - by;
}

/** Maximal runs of a polyline that stay within `tol` of their chord and are at least `minLen` long. */
function straightRuns(pts: Vec[], tol: number, minLen: number): [Vec, Vec][] {
  const runs: [Vec, Vec][] = [];
  let i = 0;
  while (i < pts.length - 1) {
    let j = i + 1;
    while (j + 1 < pts.length && withinChord(pts, i, j + 1, tol)) j++;
    if (dist(pts[i], pts[j]) >= minLen) runs.push([pts[i], pts[j]]);
    i = j;
  }
  return runs;
}

function withinChord(pts: Vec[], i: number, j: number, tol: number): boolean {
  for (let k = i + 1; k < j; k++) if (segDist(pts[k], pts[i], pts[j]) > tol) return false;
  return true;
}

function segDist(p: Vec, a: Vec, b: Vec): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** The infinite line through `a` with direction `d`, clipped to the frame rectangle. */
function clipLine(a: Vec, d: Vec, W: number, H: number): [Vec, Vec] | null {
  let t0 = -Infinity, t1 = Infinity;
  for (const [p, dp, lo, hi] of [[a[0], d[0], 0, W], [a[1], d[1], 0, H]] as const) {
    if (Math.abs(dp) < 1e-12) { if (p < lo || p > hi) return null; continue; }
    let ta = (lo - p) / dp, tb = (hi - p) / dp;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
  }
  if (!(t1 > t0)) return null;
  return [[a[0] + d[0] * t0, a[1] + d[1] * t0], [a[0] + d[0] * t1, a[1] + d[1] * t1]];
}

function sameLine(h: Hinge, p0: Vec, p1: Vec, tol: number): boolean {
  return (dist(h.a, p0) < tol && dist(h.b, p1) < tol) || (dist(h.a, p1) < tol && dist(h.b, p0) < tol);
}

/** One-line description for reports and the status bar. */
export function describeHinge(h: Hinge): string {
  const f = (v: Vec) => `(${v[0].toFixed(1)}, ${v[1].toFixed(1)})`;
  return `${h.orientation} hinge line, ${h.length.toFixed(1)} in from ${f(h.a)} to ${f(h.b)} along ${h.strokes.map((s) => `"${s}"`).join(', ')}`;
}
