// Planar arrangement: turn strokes (lead lines) into panes (faces).
//
// 1. Flatten every stroke (plus the frame) to a polyline.
// 2. Find all crossings between polylines, and snap loose endpoints that land on a line.
// 3. Split polylines at those points into graph edges; weld coincident vertices.
// 4. Build a half-edge structure (outgoing edges sorted by angle) and walk faces.
// 5. Positive-area cycles are panes; negative cycles are outer boundaries of connected
//    components, which become holes of the pane that contains them.
import type { DesignDoc, Stroke, Vec } from './types.ts';
import {
  flattenStroke, segIntersect, polygonArea, pointInPolygon, bboxOf, interiorPoint, dist, sub, type BBox,
} from './bezier.ts';
import { frameStroke } from './doc.ts';

export interface Pane {
  /** Index within this arrangement (not stable across edits). */
  index: number;
  outer: Vec[];
  holes: Vec[][];
  /** Net area in square inches. */
  area: number;
  /** A point comfortably inside the pane. */
  interior: Vec;
  bbox: BBox;
  /** Stroke ids that bound this pane (frame included as "frame"). */
  strokes: string[];
}

export interface Junction { p: Vec; degree: number }

export interface Arrangement {
  panes: Pane[];
  /** Vertices of the lead-line graph; degree 1 = dangling line end. */
  junctions: Junction[];
}

interface Event { pos: number; v: number }
interface Edge { a: number; b: number; pts: Vec[]; stroke: string }
interface Half { from: number; to: number; pts: Vec[]; twin: number; angle: number; stroke: string; used?: boolean }

const SNAP_TOL = 0.03; // inches: a loose endpoint this close to a line joins it
const WELD = 0.004; // inches: vertices closer than this are the same junction

export function buildArrangement(doc: DesignDoc): Arrangement {
  const strokes: Stroke[] = [frameStroke(doc), ...doc.strokes];
  const lines = strokes.map((s) => {
    const { pts } = flattenStroke(s);
    return { s, pts, events: [] as Event[] };
  });

  const verts: Vec[] = [];
  const addVert = (p: Vec) => (verts.push(p), verts.length - 1);

  // --- segment index (uniform grid) ---
  type SegRef = { li: number; k: number; bb: BBox };
  const segs: SegRef[] = [];
  lines.forEach((L, li) => {
    for (let k = 0; k + 1 < L.pts.length; k++) segs.push({ li, k, bb: bboxOf([L.pts[k], L.pts[k + 1]]) });
  });
  const cell = 0.75;
  const grid = new Map<string, number[]>();
  segs.forEach((sg, i) => {
    for (let gx = Math.floor(sg.bb.x0 / cell); gx <= Math.floor(sg.bb.x1 / cell); gx++)
      for (let gy = Math.floor(sg.bb.y0 / cell); gy <= Math.floor(sg.bb.y1 / cell); gy++) {
        const key = gx + ',' + gy;
        let arr = grid.get(key);
        if (!arr) grid.set(key, (arr = []));
        arr.push(i);
      }
  });
  const nearbySegs = (bb: BBox, pad: number): Set<number> => {
    const out = new Set<number>();
    for (let gx = Math.floor((bb.x0 - pad) / cell); gx <= Math.floor((bb.x1 + pad) / cell); gx++)
      for (let gy = Math.floor((bb.y0 - pad) / cell); gy <= Math.floor((bb.y1 + pad) / cell); gy++)
        for (const i of grid.get(gx + ',' + gy) ?? []) out.add(i);
    return out;
  };

  // --- crossings ---
  segs.forEach((A, i) => {
    for (const j of nearbySegs(A.bb, 0)) {
      if (j <= i) continue;
      const B = segs[j];
      if (A.li === B.li) {
        // Skip neighbours on the same polyline (they share a vertex).
        const n = lines[A.li].pts.length - 1;
        const d = Math.abs(A.k - B.k);
        if (d <= 1) continue;
        if (lines[A.li].s.closed && d === n - 1) continue;
      }
      if (A.bb.x0 > B.bb.x1 || B.bb.x0 > A.bb.x1 || A.bb.y0 > B.bb.y1 || B.bb.y0 > A.bb.y1) continue;
      const La = lines[A.li], Lb = lines[B.li];
      const hit = segIntersect(La.pts[A.k], La.pts[A.k + 1], Lb.pts[B.k], Lb.pts[B.k + 1]);
      if (!hit) continue;
      const p: Vec = [
        La.pts[A.k][0] + (La.pts[A.k + 1][0] - La.pts[A.k][0]) * hit[0],
        La.pts[A.k][1] + (La.pts[A.k + 1][1] - La.pts[A.k][1]) * hit[0],
      ];
      const v = addVert(p);
      La.events.push({ pos: A.k + hit[0], v });
      Lb.events.push({ pos: B.k + hit[1], v });
    }
  });

  // --- stroke endpoints (and closed-stroke seams); snap loose ends onto nearby lines ---
  lines.forEach((L, li) => {
    if (L.pts.length < 2) return;
    const ends: [number, Vec][] = L.s.closed ? [[0, L.pts[0]]] : [[0, L.pts[0]], [L.pts.length - 1, L.pts[L.pts.length - 1]]];
    for (const [pos, p] of ends) {
      const v = addVert(p);
      L.events.push({ pos, v });
      if (L.s.closed) L.events.push({ pos: L.pts.length - 1, v });
      if (L.s.closed) continue;
      // Find the nearest point on any other segment (not the adjacent ones of this line).
      let best: { li: number; pos: number; d: number; q: Vec } | null = null;
      for (const j of nearbySegs({ x0: p[0], y0: p[1], x1: p[0], y1: p[1] }, SNAP_TOL)) {
        const S = segs[j];
        if (S.li === li && Math.abs(S.k - Math.min(pos, L.pts.length - 2)) <= 1) continue;
        const a = lines[S.li].pts[S.k], b = lines[S.li].pts[S.k + 1];
        const ab = sub(b, a), l2 = ab[0] * ab[0] + ab[1] * ab[1];
        const u = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / l2)) : 0;
        const q: Vec = [a[0] + ab[0] * u, a[1] + ab[1] * u];
        const d = dist(p, q);
        if (d <= SNAP_TOL && (!best || d < best.d)) best = { li: S.li, pos: S.k + u, d, q };
      }
      if (best) {
        verts[v] = best.q;
        lines[best.li].events.push({ pos: best.pos, v });
      }
    }
  });

  // --- weld vertices (union-find on a hash grid) ---
  const parent = verts.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const vgrid = new Map<string, number[]>();
  verts.forEach((p, i) => {
    const gx = Math.floor(p[0] / WELD), gy = Math.floor(p[1] / WELD);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const j of vgrid.get(gx + dx + ',' + (gy + dy)) ?? []) if (dist(p, verts[j]) <= WELD) parent[find(i)] = find(j);
    const key = gx + ',' + gy;
    let arr = vgrid.get(key);
    if (!arr) vgrid.set(key, (arr = []));
    arr.push(i);
  });

  // --- split polylines into edges ---
  const edges: Edge[] = [];
  const pointAt = (pts: Vec[], pos: number): Vec => {
    const k = Math.min(Math.floor(pos), pts.length - 2), u = pos - k;
    return [pts[k][0] + (pts[k + 1][0] - pts[k][0]) * u, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * u];
  };
  for (const L of lines) {
    if (L.pts.length < 2) continue;
    const ev = L.events.map((e) => ({ pos: e.pos, v: find(e.v) })).sort((a, b) => a.pos - b.pos);
    for (let i = 0; i + 1 < ev.length; i++) {
      const e0 = ev[i], e1 = ev[i + 1];
      const pts: Vec[] = [verts[e0.v]];
      for (let k = Math.floor(e0.pos) + 1; k <= Math.ceil(e1.pos) - 1; k++) if (k > e0.pos && k < e1.pos) pts.push(L.pts[k]);
      pts.push(verts[e1.v]);
      // Length check: drop degenerate edges.
      let length = 0;
      for (let k = 0; k + 1 < pts.length; k++) length += dist(pts[k], pts[k + 1]);
      if (length < WELD) continue;
      if (e0.v === e1.v && pts.length < 3) continue;
      void pointAt;
      edges.push({ a: e0.v, b: e1.v, pts, stroke: L.s.id });
    }
  }

  // Drop duplicate edges (identical endpoints and nearly identical midpoint).
  const seen = new Map<string, Edge[]>();
  const uniq: Edge[] = [];
  for (const e of edges) {
    const key = e.a < e.b ? e.a + '-' + e.b : e.b + '-' + e.a;
    const mid = e.pts[Math.floor(e.pts.length / 2)];
    const prev = seen.get(key) ?? [];
    if (prev.some((o) => dist(o.pts[Math.floor(o.pts.length / 2)], mid) < 0.01)) continue;
    prev.push(e);
    seen.set(key, prev);
    uniq.push(e);
  }

  // --- half-edges ---
  const halves: Half[] = [];
  const out = new Map<number, number[]>();
  const leaveAngle = (pts: Vec[]): number => {
    // Direction leaving pts[0], measured a short distance along to avoid tiny-segment noise.
    const p0 = pts[0];
    let q = pts[1];
    for (let k = 1; k < pts.length; k++) {
      q = pts[k];
      if (dist(p0, q) > 0.02) break;
    }
    return Math.atan2(q[1] - p0[1], q[0] - p0[0]);
  };
  for (const e of uniq) {
    const rev = [...e.pts].reverse();
    const h1: Half = { from: e.a, to: e.b, pts: e.pts, twin: halves.length + 1, angle: leaveAngle(e.pts), stroke: e.stroke };
    const h2: Half = { from: e.b, to: e.a, pts: rev, twin: halves.length, angle: leaveAngle(rev), stroke: e.stroke };
    for (const h of [h1, h2]) {
      const idx = halves.length;
      halves.push(h);
      let arr = out.get(h.from);
      if (!arr) out.set(h.from, (arr = []));
      arr.push(idx);
    }
  }
  for (const arr of out.values()) arr.sort((i, j) => halves[i].angle - halves[j].angle);

  const nextOf = (hi: number): number => {
    const h = halves[hi];
    const arr = out.get(h.to)!;
    const k = arr.indexOf(h.twin);
    return arr[(k - 1 + arr.length) % arr.length];
  };

  // --- walk cycles ---
  interface Cycle { poly: Vec[]; area: number; strokes: Set<string> }
  const cycles: Cycle[] = [];
  for (let i = 0; i < halves.length; i++) {
    if (halves[i].used) continue;
    const poly: Vec[] = [];
    const strokesUsed = new Set<string>();
    let hi = i, guard = 0;
    while (!halves[hi].used && guard++ < 100000) {
      const h = halves[hi];
      h.used = true;
      strokesUsed.add(h.stroke);
      for (let k = 0; k < h.pts.length - 1; k++) poly.push(h.pts[k]);
      hi = nextOf(hi);
    }
    if (poly.length >= 3) cycles.push({ poly, area: polygonArea(poly), strokes: strokesUsed });
  }

  const { width: W, height: H } = doc.frame;
  const insideFrame = (p: Vec) => p[0] > 0 && p[0] < W && p[1] > 0 && p[1] < H;

  const faces = cycles.filter((c) => c.area > 1e-4);
  const holes = cycles.filter((c) => c.area < -1e-4);
  const faceHoles: Vec[][][] = faces.map(() => []);
  for (const hc of holes) {
    // The hole cycle walks around the outside of a component; find the smallest face containing it.
    const probe = hc.poly[0];
    let best = -1, bestArea = Infinity;
    faces.forEach((f, fi) => {
      if (f.area < bestArea && f.area > -hc.area - 1e-9 && pointInPolygon(probe, f.poly) && !f.poly.some((q) => q === probe)) {
        best = fi; bestArea = f.area;
      }
    });
    if (best >= 0) faceHoles[best].push(hc.poly);
  }

  const panes: Pane[] = [];
  faces.forEach((f, fi) => {
    const hs = faceHoles[fi];
    const area = f.area + hs.reduce((s, h) => s + polygonArea(h), 0);
    const interior = interiorPoint(f.poly, hs);
    if (!insideFrame(interior)) return;
    panes.push({ index: panes.length, outer: f.poly, holes: hs, area, interior, bbox: bboxOf(f.poly), strokes: [...f.strokes] });
  });

  const junctions: Junction[] = [];
  const inside = (p: Vec) => p[0] > WELD && p[0] < W - WELD && p[1] > WELD && p[1] < H - WELD;
  for (const [v, arr] of out) if (inside(verts[v])) junctions.push({ p: verts[v], degree: arr.length });

  return { panes, junctions };
}

/** SVG path data for a pane (outer + holes, use fill-rule evenodd). */
export function panePathD(p: Pane): string {
  const ring = (r: Vec[]) => 'M' + r.map((v) => `${v[0].toFixed(4)} ${v[1].toFixed(4)}`).join('L') + 'Z';
  return ring(p.outer) + p.holes.map(ring).join('');
}

export function paneContains(p: Pane, pt: Vec): boolean {
  if (pt[0] < p.bbox.x0 || pt[0] > p.bbox.x1 || pt[1] < p.bbox.y0 || pt[1] > p.bbox.y1) return false;
  return pointInPolygon(pt, p.outer) && !p.holes.some((h) => pointInPolygon(pt, h));
}
