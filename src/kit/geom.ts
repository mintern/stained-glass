// Design kit geometry: paths built only from straight lines and true circular arcs.
//
// Why: lead lines look elegant when they are straight or have steady curvature, and hand-tuned
// Bézier handles drift into lumps. A path here is a chain of line and arc segments joined
// tangentially (G1), so:
//   - every join is smooth by construction (no kinks);
//   - an offset of a path is exact (lines shift, arcs stay concentric), so a *family* of
//     near-parallel bands is one call (`family`);
//   - conversion to the file format's cubic Béziers is a fixed recipe (≤ 90° per cubic).
//
// Coordinates are inches, origin at the top-left of the opening, x right, **y down**.
// Angles in the public API are **degrees**. A heading of 0° points right (+x), 90° points
// **down** (+y), 180° left, 270° (or -90°) up. A positive turn is **clockwise on screen**,
// i.e. a turn to your right as you travel.
import type { Anchor, Vec } from '../model/types.ts';

const EPS = 1e-9;
const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

// ---------- vectors ----------
export const v = {
  add: (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]],
  sub: (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]],
  mul: (a: Vec, s: number): Vec => [a[0] * s, a[1] * s],
  dot: (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1],
  cross: (a: Vec, b: Vec) => a[0] * b[1] - a[1] * b[0],
  len: (a: Vec) => Math.hypot(a[0], a[1]),
  dist: (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]),
  norm: (a: Vec): Vec => { const l = Math.hypot(a[0], a[1]); return l > EPS ? [a[0] / l, a[1] / l] : [0, 0]; },
  lerp: (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
  /** Unit vector for a heading in degrees (0 = right, 90 = down). */
  dir: (deg: number): Vec => [Math.cos(deg * D2R), Math.sin(deg * D2R)],
  /** Heading of a vector, degrees in (-180, 180]. */
  heading: (a: Vec) => Math.atan2(a[1], a[0]) * R2D,
  /** Right-hand normal of a direction (clockwise 90° on screen). */
  right: (a: Vec): Vec => [-a[1], a[0]],
};

// ---------- segments ----------
export interface LineSeg { kind: 'line'; a: Vec; b: Vec }
/** Arc: centre c, radius r, start angle a0 (radians), signed sweep (radians; + = clockwise on screen). */
export interface ArcSeg { kind: 'arc'; c: Vec; r: number; a0: number; sweep: number }
export type Seg = LineSeg | ArcSeg;

const segLen = (s: Seg) => (s.kind === 'line' ? v.dist(s.a, s.b) : Math.abs(s.sweep) * s.r);
const arcPt = (s: ArcSeg, ang: number): Vec => [s.c[0] + s.r * Math.cos(ang), s.c[1] + s.r * Math.sin(ang)];

function segStart(s: Seg): Vec { return s.kind === 'line' ? s.a : arcPt(s, s.a0); }
function segEnd(s: Seg): Vec { return s.kind === 'line' ? s.b : arcPt(s, s.a0 + s.sweep); }

/** Point and unit tangent at distance d along a segment. */
function segAt(s: Seg, d: number): { p: Vec; t: Vec } {
  if (s.kind === 'line') {
    const L = segLen(s), t = v.norm(v.sub(s.b, s.a));
    return { p: L > EPS ? v.lerp(s.a, s.b, d / L) : s.a, t };
  }
  const sg = Math.sign(s.sweep) || 1;
  const ang = s.a0 + sg * (d / s.r);
  return { p: arcPt(s, ang), t: [-Math.sin(ang) * sg, Math.cos(ang) * sg] };
}

/** Sub-segment between distances d0 < d1 along s. */
function segSlice(s: Seg, d0: number, d1: number): Seg {
  if (s.kind === 'line') return { kind: 'line', a: segAt(s, d0).p, b: segAt(s, d1).p };
  const sg = Math.sign(s.sweep) || 1;
  return { kind: 'arc', c: s.c, r: s.r, a0: s.a0 + sg * (d0 / s.r), sweep: sg * ((d1 - d0) / s.r) };
}

function segReverse(s: Seg): Seg {
  if (s.kind === 'line') return { kind: 'line', a: s.b, b: s.a };
  return { kind: 'arc', c: s.c, r: s.r, a0: s.a0 + s.sweep, sweep: -s.sweep };
}

/** Exact offset: + = to the right of the direction of travel. */
function segOffset(s: Seg, d: number): Seg {
  if (s.kind === 'line') {
    const n = v.right(v.norm(v.sub(s.b, s.a)));
    return { kind: 'line', a: v.add(s.a, v.mul(n, d)), b: v.add(s.b, v.mul(n, d)) };
  }
  // For a clockwise (+) arc the centre is on the right, so moving right shrinks the radius.
  const r = s.r - d * Math.sign(s.sweep);
  if (r <= 0.05) {
    throw new KitError(`offset of ${d.toFixed(2)}" is larger than an arc's radius (${s.r.toFixed(2)}") — the band would fold over itself; use a smaller offset or a gentler curve`);
  }
  return { kind: 'arc', c: s.c, r, a0: s.a0, sweep: s.sweep };
}

export class KitError extends Error {}

// ---------- intersections ----------
/** Parameters (as distances along each segment) where two segments cross. */
function segIntersections(s: Seg, o: Seg): { ds: number; dO: number; p: Vec }[] {
  const out: { ds: number; dO: number; p: Vec }[] = [];
  const pts = rawIntersections(s, o);
  for (const p of pts) {
    const ds = distOn(s, p), dO = distOn(o, p);
    if (ds !== null && dO !== null) out.push({ ds, dO, p });
  }
  return out;
}

function rawIntersections(s: Seg, o: Seg): Vec[] {
  if (s.kind === 'line' && o.kind === 'line') {
    const r = v.sub(s.b, s.a), q = v.sub(o.b, o.a), den = v.cross(r, q);
    if (Math.abs(den) < EPS) return [];
    const t = v.cross(v.sub(o.a, s.a), q) / den;
    return [v.add(s.a, v.mul(r, t))];
  }
  if (s.kind === 'line' && o.kind === 'arc') return lineCircle(s.a, s.b, o.c, o.r);
  if (s.kind === 'arc' && o.kind === 'line') return lineCircle(o.a, o.b, s.c, s.r);
  const a = s as ArcSeg, b = o as ArcSeg;
  const d = v.dist(a.c, b.c);
  if (d < EPS || d > a.r + b.r || d < Math.abs(a.r - b.r)) return [];
  const x = (d * d + a.r * a.r - b.r * b.r) / (2 * d), h = Math.sqrt(Math.max(0, a.r * a.r - x * x));
  const u = v.norm(v.sub(b.c, a.c)), m = v.add(a.c, v.mul(u, x)), n = v.right(u);
  return h < 1e-7 ? [m] : [v.add(m, v.mul(n, h)), v.sub(m, v.mul(n, h))];
}

function lineCircle(a: Vec, b: Vec, c: Vec, r: number): Vec[] {
  const d = v.sub(b, a), f = v.sub(a, c);
  const A = v.dot(d, d), B = 2 * v.dot(f, d), C = v.dot(f, f) - r * r;
  const disc = B * B - 4 * A * C;
  if (A < EPS || disc < 0) return [];
  const sq = Math.sqrt(disc);
  return [(-B - sq) / (2 * A), (-B + sq) / (2 * A)].map((t) => v.add(a, v.mul(d, t)));
}

/** Distance along s of a point known to be on s's line/circle, or null if outside the segment. */
function distOn(s: Seg, p: Vec): number | null {
  const tol = 1e-6;
  if (s.kind === 'line') {
    const L = segLen(s), t = v.norm(v.sub(s.b, s.a)), d = v.dot(v.sub(p, s.a), t);
    return d >= -tol && d <= L + tol ? Math.min(L, Math.max(0, d)) : null;
  }
  const sg = Math.sign(s.sweep) || 1;
  let delta = (Math.atan2(p[1] - s.c[1], p[0] - s.c[0]) - s.a0) * sg;
  delta = ((delta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const sw = Math.abs(s.sweep);
  if (delta > sw + tol / s.r) { if (2 * Math.PI - delta < tol / s.r) delta = 0; else return null; }
  return Math.min(sw, delta) * s.r;
}

// ---------- paths ----------
export interface PathPoint {
  /** The point. */
  p: Vec;
  /** Unit tangent (direction of travel). */
  t: Vec;
  /** Unit right-hand normal. */
  n: Vec;
  /** Heading in degrees. */
  heading: number;
  /** Distance along the path. */
  d: number;
}

/** Where to cut a path: a fraction 0..1 of its length, or "where it meets this other path". */
export type Cut = number | Path | { at: Path; nth?: number; from?: 'start' | 'end' };

/**
 * An immutable chain of line and arc segments. Build with `turtle`, `line`, `arc3`, `biarc`,
 * `through`, `circle`, `teardrop`; derive with `offset`, `reverse`, `slice`, `extend`.
 */
export class Path {
  readonly segs: readonly Seg[];
  readonly closed: boolean;
  constructor(segs: Seg[], closed = false) {
    if (!segs.length) throw new KitError('empty path');
    this.segs = segs;
    this.closed = closed;
  }

  get start(): Vec { return segStart(this.segs[0]); }
  get end(): Vec { return segEnd(this.segs[this.segs.length - 1]); }
  get length(): number { return this.segs.reduce((s, g) => s + segLen(g), 0); }

  /** Point at a fraction (0..1) of the length. */
  at(frac: number): PathPoint { return this.atDist(frac * this.length); }

  /** Point at a distance (inches) along the path. Negative = from the end. */
  atDist(d: number): PathPoint {
    const L = this.length;
    if (d < 0) d = L + d;
    d = Math.min(L, Math.max(0, d));
    let acc = 0;
    for (let i = 0; i < this.segs.length; i++) {
      const s = this.segs[i], sl = segLen(s);
      if (d <= acc + sl + EPS || i === this.segs.length - 1) {
        const { p, t } = segAt(s, Math.min(sl, d - acc));
        return { p, t, n: v.right(t), heading: v.heading(t), d };
      }
      acc += sl;
    }
    throw new Error('unreachable');
  }

  get startHeading(): number { return this.at(0).heading; }
  get endHeading(): number { return this.at(1).heading; }

  reverse(): Path { return new Path([...this.segs].reverse().map(segReverse), this.closed); }

  /**
   * A parallel copy, `d` inches to the right of the direction of travel (negative = left).
   * Exact: lines shift and arcs stay concentric, so bands have constant width.
   */
  offset(d: number): Path { return new Path(this.segs.map((s) => segOffset(s, d)), this.closed); }

  /** The part between two distances along the path. */
  sliceDist(d0: number, d1: number): Path {
    if (d1 < d0) [d0, d1] = [d1, d0];
    const out: Seg[] = [];
    let acc = 0;
    for (const s of this.segs) {
      const sl = segLen(s), a = Math.max(d0, acc), b = Math.min(d1, acc + sl);
      if (b - a > 1e-7) out.push(segSlice(s, a - acc, b - acc));
      acc += sl;
    }
    if (!out.length) throw new KitError('slice is empty');
    return new Path(out);
  }

  /**
   * The part between two cuts. A cut is a fraction (0..1), or another path (cut where they meet;
   * `{ at, nth }` picks the nth crossing counting from the start, `from: 'end'` counts from the end).
   * `slice(other)` keeps the part from the start up to the first crossing with `other`.
   */
  slice(from: Cut = 0, to: Cut = 1): Path {
    return this.sliceDist(this.cutDist(from), this.cutDist(to));
  }

  /** Keep the part from the start to where it first meets `other`. */
  until(other: Path, nth = 0): Path { return this.sliceDist(0, this.cutDist({ at: other, nth })); }
  /** Keep the part after where it (last) meets `other`. */
  after(other: Path, nth = 0): Path { return this.sliceDist(this.cutDist({ at: other, nth, from: 'end' }), this.length); }
  /** Keep the part between where it meets `a` and where it meets `b`. */
  between(a: Path, b: Path): Path {
    const da = this.hits(a).map((h) => h.d), db = this.hits(b).map((h) => h.d);
    if (!da.length) throw new KitError('between(): the path does not meet the first path');
    if (!db.length) throw new KitError('between(): the path does not meet the second path');
    let best: [number, number] | null = null;
    for (const x of da) for (const y of db) if (!best || Math.abs(x - y) < Math.abs(best[0] - best[1])) best = [x, y];
    return this.sliceDist(best![0], best![1]);
  }

  private cutDist(c: Cut): number {
    if (typeof c === 'number') return c * this.length;
    const spec = c instanceof Path ? { at: c, nth: 0, from: 'start' as const } : { nth: 0, from: 'start' as const, ...c };
    const hits = this.hits(spec.at).map((h) => h.d);
    if (!hits.length) throw new KitError('cut: the paths do not meet');
    if (spec.from === 'end') hits.reverse();
    const h = hits[spec.nth ?? 0];
    if (h === undefined) throw new KitError(`cut: asked for crossing #${spec.nth}, but there are only ${hits.length}`);
    return h;
  }

  /** Where this path meets another: points and distances along both, sorted along this path. */
  hits(other: Path): { p: Vec; d: number; dOther: number }[] {
    const out: { p: Vec; d: number; dOther: number }[] = [];
    let acc = 0;
    for (const s of this.segs) {
      let accO = 0;
      for (const o of other.segs) {
        for (const h of segIntersections(s, o)) out.push({ p: h.p, d: acc + h.ds, dOther: accO + h.dO });
        accO += segLen(o);
      }
      acc += segLen(s);
    }
    out.sort((a, b) => a.d - b.d);
    // Drop duplicates found at segment joins.
    return out.filter((h, i) => i === 0 || v.dist(h.p, out[i - 1].p) > 1e-5);
  }

  /** Extend the ends with straight tangent lines (inches). */
  extend(atStart: number, atEnd = atStart): Path {
    const segs = [...this.segs];
    if (atStart > 0) {
      const s = this.at(0);
      segs.unshift({ kind: 'line', a: v.sub(s.p, v.mul(s.t, atStart)), b: s.p });
    }
    if (atEnd > 0) {
      const e = this.at(1);
      segs.push({ kind: 'line', a: e.p, b: v.add(e.p, v.mul(e.t, atEnd)) });
    }
    return new Path(segs);
  }

  /**
   * Run both ends straight on (along their tangents) until they are `margin` past the edge of the
   * opening, so the lead line meets the frame cleanly. Ends already outside are left alone.
   */
  toEdges(frame: { width: number; height: number }, margin = 0.5): Path {
    const out = (p: Vec) => p[0] < -1e-6 || p[1] < -1e-6 || p[0] > frame.width + 1e-6 || p[1] > frame.height + 1e-6;
    const reach = (p: Vec, t: Vec) => {
      // Distance along t from p to the rectangle grown by `margin`.
      const lo: Vec = [-margin, -margin], hi: Vec = [frame.width + margin, frame.height + margin];
      let best = Infinity;
      for (let k = 0; k < 2; k++) {
        if (Math.abs(t[k]) < EPS) continue;
        for (const edge of [lo[k], hi[k]]) {
          const d = (edge - p[k]) / t[k];
          if (d > 0) best = Math.min(best, d);
        }
      }
      return Number.isFinite(best) ? best : 0;
    };
    const s = this.at(0), e = this.at(1);
    return this.extend(out(s.p) ? 0 : reach(s.p, v.mul(s.t, -1)), out(e.p) ? 0 : reach(e.p, e.t));
  }

  /** Join another path onto the end (it should start where this one ends). */
  concat(next: Path): Path {
    if (v.dist(this.end, next.start) > 0.01) throw new KitError(`concat: paths don't touch (${fmt(this.end)} vs ${fmt(next.start)})`);
    return new Path([...this.segs, ...next.segs]);
  }

  /** Sampled points, roughly every `step` inches (for plotting and tests). */
  sample(step = 0.25): Vec[] {
    const n = Math.max(2, Math.ceil(this.length / step) + 1);
    return Array.from({ length: n }, (_, i) => this.atDist((i / (n - 1)) * this.length).p);
  }

  /**
   * Cubic Bézier anchors in the file format (handles relative to their anchor). Arcs are split
   * into pieces of at most 60° and use the exact circle recipe h = 4/3·tan(θ/4)·r.
   */
  toAnchors(): Anchor[] {
    const pieces: { p0: Vec; p1: Vec; h0?: Vec; h1?: Vec }[] = [];
    for (const s of this.segs) {
      if (s.kind === 'line') { if (segLen(s) > 1e-7) pieces.push({ p0: s.a, p1: s.b }); continue; }
      const n = Math.max(1, Math.ceil(Math.abs(s.sweep) / (Math.PI / 3) - 1e-9)); // ≤ 60° keeps the cubic within ~r·2.5e-5 of the circle
      const th = s.sweep / n, h = (4 / 3) * Math.tan(Math.abs(th) / 4) * s.r;
      for (let i = 0; i < n; i++) {
        const a = s.a0 + th * i, b = a + th;
        const sg = Math.sign(th);
        const t0: Vec = [-Math.sin(a) * sg, Math.cos(a) * sg], t1: Vec = [-Math.sin(b) * sg, Math.cos(b) * sg];
        pieces.push({ p0: arcPt(s, a), p1: arcPt(s, b), h0: v.mul(t0, h), h1: v.mul(t1, -h) });
      }
    }
    if (!pieces.length) throw new KitError('path has zero length');
    const r4 = (x: Vec): Vec => [round4(x[0]), round4(x[1])];
    const anchors: Anchor[] = [];
    pieces.forEach((pc, i) => {
      if (i === 0) anchors.push({ p: r4(pc.p0) });
      anchors[anchors.length - 1].out = pc.h0 && r4(pc.h0);
      anchors.push({ p: r4(pc.p1), in: pc.h1 && r4(pc.h1) });
    });
    if (this.closed) {
      // The last anchor duplicates the first: fold its incoming handle into the first anchor.
      const last = anchors.pop()!;
      anchors[0].in = last.in;
    }
    // Drop undefined keys, mark tangent joins smooth and true corners as corners.
    const n = anchors.length;
    anchors.forEach((a, i) => {
      if (!a.in) delete a.in;
      if (!a.out) delete a.out;
      const interior = this.closed || (i > 0 && i < n - 1);
      if (!interior) return;
      const prev = pieces[(i - 1 + pieces.length) % pieces.length], next = pieces[i % pieces.length];
      const tin = prev.h1 ? v.norm(v.mul(prev.h1, -1)) : v.norm(v.sub(prev.p1, prev.p0));
      const tout = next.h0 ? v.norm(next.h0) : v.norm(v.sub(next.p1, next.p0));
      a.kind = v.dot(tin, tout) > Math.cos(2 * D2R) ? 'smooth' : 'corner';
    });
    return anchors;
  }
}

const round4 = (x: number) => Math.round(x * 1e4) / 1e4 || 0;
const fmt = (p: Vec) => `(${p[0].toFixed(2)}, ${p[1].toFixed(2)})`;

// ---------- constructors ----------

/** A straight line from a to b. */
export function line(a: Vec, b: Vec): Path { return new Path([{ kind: 'line', a, b }]); }

/** A straight line from p along a heading (degrees) for a length. */
export function ray(p: Vec, headingDeg: number, length = 200): Path { return line(p, v.add(p, v.mul(v.dir(headingDeg), length))); }

/** Arc segment from point p with unit tangent t, turning by `turnDeg` (+ = clockwise) on radius r. */
function arcFrom(p: Vec, t: Vec, r: number, turnDeg: number): ArcSeg {
  const sg = Math.sign(turnDeg) || 1;
  const n = v.mul(v.right(t), sg); // towards the centre
  const c = v.add(p, v.mul(n, r));
  return { kind: 'arc', c, r, a0: Math.atan2(p[1] - c[1], p[0] - c[0]), sweep: turnDeg * D2R };
}

/** The arc from p (tangent t) to q: the unique circle through both tangent to t at p. Line if collinear. */
function arcToPoint(p: Vec, t: Vec, q: Vec): Seg {
  const n = v.right(t), pq = v.sub(q, p);
  const den = 2 * v.dot(n, pq);
  if (Math.abs(den) < 1e-9 * Math.max(1, v.dot(pq, pq))) return { kind: 'line', a: p, b: q };
  const k = v.dot(pq, pq) / den; // signed distance from p to centre along n
  const c = v.add(p, v.mul(n, k)), r = Math.abs(k);
  if (r > 1e5) return { kind: 'line', a: p, b: q };
  const a0 = Math.atan2(p[1] - c[1], p[0] - c[0]), a1 = Math.atan2(q[1] - c[1], q[0] - c[0]);
  const sg = k > 0 ? 1 : -1; // centre on the right → clockwise
  let sweep = (a1 - a0) * sg;
  sweep = ((sweep % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return { kind: 'arc', c, r, a0, sweep: sweep * sg };
}

/**
 * Turtle-style construction, the most direct way to draw a graceful line:
 *
 *   turtle([3, -0.5], 80).forward(10).turn(-35, 40).turn(25, 30).path()
 *
 * starts just above the top edge heading 80° (down, slightly right), goes straight 10",
 * turns 35° left on a 40" radius, then 25° right on a 30" radius. Every join is tangent.
 */
export function turtle(start: Vec, headingDeg: number) { return new Turtle(start, headingDeg); }

export class Turtle {
  private segs: Seg[] = [];
  private p: Vec;
  private t: Vec;
  constructor(start: Vec, headingDeg: number) { this.p = start; this.t = v.dir(headingDeg); }
  get position(): Vec { return this.p; }
  get heading(): number { return v.heading(this.t); }
  /** Straight ahead for `length` inches. */
  forward(length: number): this {
    const b = v.add(this.p, v.mul(this.t, length));
    this.segs.push({ kind: 'line', a: this.p, b });
    this.p = b;
    return this;
  }
  /** Turn by `deg` (+ = clockwise / right) along an arc of radius `radius`. */
  turn(deg: number, radius: number): this {
    if (radius <= 0) throw new KitError('turn radius must be positive');
    const s = arcFrom(this.p, this.t, radius, deg);
    this.segs.push(s);
    this.p = segEnd(s);
    this.t = segAt(s, segLen(s)).t;
    return this;
  }
  /** Arc of the given radius, turning until the heading is `headingDeg` (shortest way round). */
  turnTo(headingDeg: number, radius: number): this {
    let d = headingDeg - this.heading;
    d = ((d + 540) % 360) - 180;
    return Math.abs(d) < 1e-9 ? this : this.turn(d, radius);
  }
  /** Smoothly to a point, arriving with a heading (two tangent arcs; see `biarc`). */
  to(p: Vec, arriveHeadingDeg?: number): this {
    const path = arriveHeadingDeg === undefined ? new Path([arcToPoint(this.p, this.t, p)]) : biarc(this.p, this.heading, p, arriveHeadingDeg);
    for (const s of path.segs) this.segs.push(s);
    this.p = path.end;
    this.t = v.dir(path.endHeading);
    return this;
  }
  path(): Path { return new Path(this.segs); }
}

/**
 * Two tangent circular arcs from p0 (leaving at heading h0) to p1 (arriving at heading h1):
 * the classic "biarc". This is the cleanest way to draw an S-curve or a sweep between two
 * known points with known directions.
 */
export function biarc(p0: Vec, h0Deg: number, p1: Vec, h1Deg: number): Path {
  const T0 = v.dir(h0Deg), T1 = v.dir(h1Deg), d = v.sub(p1, p0);
  if (v.len(d) < 1e-9) throw new KitError('biarc: start and end are the same point');
  const t = v.add(T0, T1), tt = v.dot(t, t), vt = v.dot(d, t), vv = v.dot(d, d);
  let k: number;
  const a = tt - 4;
  if (Math.abs(a) < 1e-9) {
    if (vt <= 1e-9) throw new KitError('biarc: with equal headings the end must lie ahead of the start');
    k = vv / (2 * vt);
  } else {
    const disc = vt * vt - a * vv;
    const r1 = (vt + Math.sqrt(Math.max(0, disc))) / a, r2 = (vt - Math.sqrt(Math.max(0, disc))) / a;
    k = [r1, r2].filter((x) => x > 1e-9).sort((x, y) => x - y)[0];
    if (k === undefined) throw new KitError('biarc: no solution for these headings');
  }
  const q0 = v.add(p0, v.mul(T0, k)), q1 = v.sub(p1, v.mul(T1, k));
  const j = v.lerp(q0, q1, 0.5);
  const s1 = arcToPoint(p0, T0, j);
  const tj = segAt(s1, segLen(s1)).t;
  const s2 = arcToPoint(j, tj, p1);
  return new Path([s1, s2].filter((s) => segLen(s) > 1e-7));
}

/** A single circular arc through three points (from a, via b, to c). */
export function arc3(a: Vec, b: Vec, c: Vec): Path {
  const cc = circumcenter(a, b, c);
  if (!cc) return line(a, c);
  const r = v.dist(a, cc), ang = (p: Vec) => Math.atan2(p[1] - cc[1], p[0] - cc[0]);
  const a0 = ang(a), tau = 2 * Math.PI;
  const ccw = (x: number) => ((((x - a0) % tau) + tau) % tau); // clockwise-on-screen angle from a
  const db = ccw(ang(b)), dc = ccw(ang(c));
  const sweep = db < dc ? dc : -(tau - dc);
  return new Path([{ kind: 'arc', c: cc, r, a0, sweep }]);
}

function circumcenter(a: Vec, b: Vec, c: Vec): Vec | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = v.dot(a, a), b2 = v.dot(b, b), c2 = v.dot(c, c);
  return [(a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d, (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d];
}

/** Heading at b of the circle through a, b, c (travelling a → b → c). */
function circleTangent(a: Vec, b: Vec, c: Vec): number {
  const cc = circumcenter(a, b, c);
  if (!cc) return v.heading(v.sub(c, a));
  let t = v.norm(v.right(v.sub(b, cc)));
  if (v.dot(t, v.sub(c, a)) < 0) t = v.mul(t, -1);
  return v.heading(t);
}

/**
 * A smooth line through a list of points, made of tangent arcs (a biarc between each pair).
 * The heading at each interior point is the tangent of the circle through it and its two
 * neighbours, so points that lie on a circle give exactly that circle. Give `startHeading` /
 * `endHeading` (degrees) to fix the end directions. Use few points (3–5): more points, more lumps.
 * Ideal for tracing a line off a reference image.
 */
export function through(points: Vec[], opts: { startHeading?: number; endHeading?: number } = {}): Path {
  if (points.length < 2) throw new KitError('through() needs at least 2 points');
  if (points.length === 2) {
    const h0 = opts.startHeading, h1 = opts.endHeading;
    if (h0 === undefined && h1 === undefined) return line(points[0], points[1]);
    if (h0 !== undefined && h1 !== undefined) return biarc(points[0], h0, points[1], h1);
    if (h0 !== undefined) return new Path([arcToPoint(points[0], v.dir(h0), points[1])]);
    return new Path([arcToPoint(points[1], v.dir(h1! + 180), points[0])]).reverse();
  }
  const n = points.length;
  const hs: number[] = points.map((_, i) => {
    if (i === 0) return opts.startHeading ?? circleTangentAtEnd(points[0], points[1], points[2], 'start');
    if (i === n - 1) return opts.endHeading ?? circleTangentAtEnd(points[n - 3], points[n - 2], points[n - 1], 'end');
    return circleTangent(points[i - 1], points[i], points[i + 1]);
  });
  let path: Path | null = null;
  for (let i = 0; i < n - 1; i++) {
    const seg = biarc(points[i], hs[i], points[i + 1], hs[i + 1]);
    path = path ? new Path([...path.segs, ...seg.segs]) : seg;
  }
  return path!;
}

function circleTangentAtEnd(a: Vec, b: Vec, c: Vec, which: 'start' | 'end'): number {
  const cc = circumcenter(a, b, c);
  if (!cc) return v.heading(v.sub(c, a));
  const p = which === 'start' ? a : c;
  let t = v.norm(v.right(v.sub(p, cc)));
  if (v.dot(t, v.sub(c, a)) < 0) t = v.mul(t, -1);
  return v.heading(t);
}

/** A full circle (closed path), starting at its top and running clockwise. */
export function circle(c: Vec, r: number): Path {
  return new Path([{ kind: 'arc', c, r, a0: -Math.PI / 2, sweep: 2 * Math.PI }], true);
}

/**
 * A teardrop: a round bulb of `radius` whose two sides run straight to a sharp `tip`.
 * `bulb` is the centre of the round end. The tip angle is 2·asin(r / distance); keep it
 * ≥ ~35° (tip not too far from the bulb) so the glass point doesn't snap.
 * Starts and ends at the tip (a corner), so attach connecting lines at the tip or the bulb.
 */
export function teardrop(tip: Vec, bulb: Vec, radius: number): Path {
  const L = v.dist(tip, bulb);
  if (L <= radius * 1.05) throw new KitError('teardrop: tip must be outside the bulb');
  const half = Math.asin(radius / L); // half the tip angle
  const toBulb = v.norm(v.sub(bulb, tip)), side = Math.sqrt(L * L - radius * radius);
  const rot = (u: Vec, a: number): Vec => [u[0] * Math.cos(a) - u[1] * Math.sin(a), u[0] * Math.sin(a) + u[1] * Math.cos(a)];
  const dirA = rot(toBulb, half);
  const A = v.add(tip, v.mul(dirA, side)), B = v.add(tip, v.mul(rot(toBulb, -half), side));
  // Round the back of the bulb from A to B, leaving A in the direction tip → A.
  const a0 = Math.atan2(A[1] - bulb[1], A[0] - bulb[0]), a1 = Math.atan2(B[1] - bulb[1], B[0] - bulb[0]);
  const sg = v.dot([-Math.sin(a0), Math.cos(a0)], dirA) > 0 ? 1 : -1;
  const tau = 2 * Math.PI, sweep = sg * (((((a1 - a0) * sg) % tau) + tau) % tau);
  return new Path([
    { kind: 'line', a: tip, b: A },
    { kind: 'arc', c: bulb, r: radius, a0, sweep },
    { kind: 'line', a: B, b: tip },
  ], true);
}

/** Teardrop by direction: tip at `tip`, bulb `length` inches away at heading `headingDeg`. */
export function teardropAt(tip: Vec, headingDeg: number, length: number, radius: number): Path {
  return teardrop(tip, v.add(tip, v.mul(v.dir(headingDeg), length)), radius);
}

/**
 * A family of parallel bands: copies of `base` offset by the running sum of `gaps`.
 * family(base, [1.5, 3, 0.8]) → [base, base+1.5, base+4.5, base+5.3] (to the right of travel;
 * negative gaps go left). Varied gaps read as natural; equal gaps read as mechanical.
 * Pass the frame to run every band on to the edges of the opening (see Path.toEdges).
 */
export function family(base: Path, gaps: number[], frame?: { width: number; height: number }): Path[] {
  const out = [base];
  let acc = 0;
  for (const g of gaps) { acc += g; out.push(base.offset(acc)); }
  // Offsets of a line that ran to the edge may stop short of it (or overshoot): re-extend each.
  return frame ? out.map((p) => p.toEdges(frame)) : out;
}

/**
 * A short connecting line ("tie" or "rung") from the point at `frac` along `from`, heading
 * across to `to` and stopping where it meets it. By default it leaves square to `from`
 * (whichever side `to` is on); `angleDeg` tilts it (+ = clockwise). Ties are what break long
 * bands into cuttable pieces: stagger them, don't line them up.
 */
export function tie(from: Path, frac: number, to: Path, angleDeg = 0): Path {
  const a = from.at(frac);
  let best: { p: Vec; d: number } | null = null;
  for (const sgn of [1, -1]) {
    const dir = v.dir(v.heading(v.mul(a.n, sgn)) + angleDeg * sgn);
    const r = line(a.p, v.add(a.p, v.mul(dir, 400)));
    for (const h of r.hits(to)) if (h.d > 1e-4 && (!best || h.d < best.d)) best = { p: h.p, d: h.d };
  }
  if (!best) throw new KitError(`tie: nothing to meet from ${fmt(a.p)}`);
  return line(a.p, best.p);
}

/** The rectangle of the opening as a closed path (handy for `until(frameEdge)` etc.). */
export function frameRect(frame: { width: number; height: number }): Path {
  const { width: w, height: h } = frame;
  return new Path([
    { kind: 'line', a: [0, 0], b: [w, 0] }, { kind: 'line', a: [w, 0], b: [w, h] },
    { kind: 'line', a: [w, h], b: [0, h] }, { kind: 'line', a: [0, h], b: [0, 0] },
  ], true);
}
