// Pure document operations used by the editing tools. No DOM; unit-tested in Node.
import type { DesignDoc, Stroke, Vec, Anchor } from '../model/types.ts';
import {
  add, sub, scale, len, dist, norm, anchorCubic, bendCubic, insertAnchor, nearestOnStroke, segmentCount, polygonArea,
} from '../model/bezier.ts';
import { FRAME_ID, projectToFrame, reattach } from '../model/doc.ts';
import type { Pane } from '../model/arrangement.ts';

export const KAPPA = 0.5523;

// ---------- small vector helpers ----------

/** Constrain a delta to the nearest 45° direction (Shift-drag). */
export function constrain45(d: Vec): Vec {
  const l = len(d);
  if (l < 1e-12) return d;
  const a = Math.round(Math.atan2(d[1], d[0]) / (Math.PI / 4)) * (Math.PI / 4);
  // Project onto that direction so the cursor still controls distance.
  const u: Vec = [Math.cos(a), Math.sin(a)];
  const p = d[0] * u[0] + d[1] * u[1];
  return [u[0] * p, u[1] * p];
}

const nz = (v?: Vec) => !!v && (Math.abs(v[0]) > 1e-9 || Math.abs(v[1]) > 1e-9);

/** Is this anchor treated as smooth (handles kept collinear)? */
export function isSmooth(a: Anchor): boolean {
  if (a.kind === 'corner') return false;
  if (a.kind === 'smooth') return true;
  return nz(a.in) && nz(a.out);
}

export function endpointIndex(s: Stroke, which: 'start' | 'end') {
  return which === 'start' ? 0 : s.anchors.length - 1;
}

/** 'start' | 'end' if anchor index is an endpoint of an open stroke. */
export function whichEnd(s: Stroke, index: number): 'start' | 'end' | null {
  if (s.closed) return null;
  if (index === 0) return 'start';
  if (index === s.anchors.length - 1) return 'end';
  return null;
}

// ---------- handles ----------

/**
 * Set one handle of an anchor to `rel` (relative offset). If the anchor is smooth and
 * `breakSmooth` is false, the opposite handle is rotated to stay collinear (keeping its length,
 * or mirroring if it had none). With breakSmooth the anchor becomes a corner.
 */
export function setHandle(a: Anchor, which: 'in' | 'out', rel: Vec, breakSmooth: boolean) {
  const other = which === 'in' ? 'out' : 'in';
  const smooth = isSmooth(a);
  a[which] = rel;
  if (breakSmooth) { a.kind = 'corner'; return; }
  if (smooth) {
    const ol = nz(a[other]) ? len(a[other]!) : 0;
    if (ol > 0) a[other] = scale(norm(rel), -ol);
  }
}

/** Alt-drag on an anchor: pull out symmetric handles toward `rel`. */
export function pullHandles(a: Anchor, rel: Vec) {
  a.out = rel;
  a.in = scale(rel, -1);
  a.kind = 'smooth';
}

// ---------- bending ----------

/**
 * Bend segment `seg` of stroke `s` (whose original state is `base`) so the point at local
 * parameter t passes through `target`. Smooth end anchors keep tangent continuity by
 * rotating the neighbouring handle.
 */
export function bendSegment(s: Stroke, base: Stroke, seg: number, t: number, target: Vec) {
  const n = s.anchors.length;
  const ia = seg, ib = (seg + 1) % n;
  const a0 = base.anchors[ia], b0 = base.anchors[ib];
  const [p1, p2] = bendCubic(anchorCubic(a0, b0), t, target);
  const a = s.anchors[ia], b = s.anchors[ib];
  const aSmooth = isSmooth(a0), bSmooth = isSmooth(b0);
  a.out = sub(p1, a.p);
  b.in = sub(p2, b.p);
  // Keep continuity across smooth anchors that continue into another segment.
  const hasPrev = s.closed || ia > 0;
  const hasNext = s.closed || ib < n - 1;
  if (aSmooth && hasPrev && nz(a0.in)) a.in = scale(norm(a.out), -len(a0.in!));
  if (bSmooth && hasNext && nz(b0.out)) b.out = scale(norm(b.in), -len(b0.out!));
}

// ---------- translating ----------

/** Translate a whole stroke; endpoint attachments slide to the nearest point on their host. */
export function translateStroke(doc: DesignDoc, s: Stroke, base: Stroke, d: Vec) {
  s.anchors.forEach((a, i) => { a.p = add(base.anchors[i].p, d); });
  if (s.start) reattach(doc, s, 'start');
  if (s.end) reattach(doc, s, 'end');
}

// ---------- soft (proportional) drag ----------

export const falloff = (d: number, r: number) => (d >= r ? 0 : (1 - (d / r) ** 2) ** 2);

/**
 * Move everything within `radius` of `center` by `delta`, with smooth falloff.
 * Reads positions from `base` strokes and writes into `doc` strokes (same ids/order).
 * Handles are moved as absolute points with their own weights, then made relative again.
 */
export function softDrag(doc: DesignDoc, base: Stroke[], center: Vec, delta: Vec, radius: number) {
  const byId = new Map(base.map((s) => [s.id, s]));
  for (const s of doc.strokes) {
    const b = byId.get(s.id);
    if (!b) continue;
    let moved = false;
    s.anchors.forEach((a, i) => {
      const ba = b.anchors[i];
      const w = falloff(dist(ba.p, center), radius);
      const np = add(ba.p, scale(delta, w));
      for (const h of ['in', 'out'] as const) {
        const rel = ba[h];
        if (!rel) continue;
        const abs = add(ba.p, rel);
        const wh = falloff(dist(abs, center), radius);
        a[h] = sub(add(abs, scale(delta, wh)), np);
      }
      if (w > 0) moved = true;
      a.p = np;
    });
    if (moved) {
      if (s.start && s.start.to !== FRAME_ID) reattach(doc, s, 'start');
      if (s.end && s.end.to !== FRAME_ID) reattach(doc, s, 'end');
    }
  }
}

// ---------- attachment bookkeeping ----------

/** After splitting segment `seg` of stroke `hostId` at local u, remap attachment params pointing at it. */
export function fixAttachmentsAfterInsert(doc: DesignDoc, hostId: string, seg: number, u: number) {
  for (const s of doc.strokes) for (const which of ['start', 'end'] as const) {
    const at = s[which];
    if (!at || at.to !== hostId || at.t === undefined) continue;
    const t = at.t;
    if (t < seg) continue;
    if (t >= seg + 1) at.t = t + 1;
    else if (t - seg < u) at.t = seg + (u > 0 ? (t - seg) / u : 0);
    else at.t = seg + 1 + (u < 1 ? (t - seg - u) / (1 - u) : 0);
  }
}

/** Insert an anchor into a stroke at global parameter T and fix attachments. Returns new anchor index. */
export function insertAnchorAt(doc: DesignDoc, s: Stroke, T: number): number {
  const nSeg = segmentCount(s);
  let seg = Math.min(nSeg - 1, Math.floor(T));
  let u = T - seg;
  u = Math.max(0.001, Math.min(0.999, u));
  insertAnchor(s, seg, u);
  fixAttachmentsAfterInsert(doc, s.id, seg, u);
  return seg + 1;
}

/** Remap attachment params after removing anchor k from host (which had `nBefore` anchors). */
export function fixAttachmentsAfterRemove(doc: DesignDoc, hostId: string, k: number, closed: boolean, nBefore: number) {
  for (const s of doc.strokes) for (const which of ['start', 'end'] as const) {
    const at = s[which];
    if (!at || at.to !== hostId || at.t === undefined) continue;
    at.t = remapRemove(at.t, k, closed, nBefore);
  }
}

/**
 * Global parameter remap when anchor k is removed. Removing an interior anchor merges the two
 * segments around it into one (each old half maps to half of the new segment).
 */
export function remapRemove(t: number, k: number, closed: boolean, n: number): number {
  if (!closed) {
    if (k === 0) return Math.max(0, t - 1);
    if (k === n - 1) return Math.min(n - 2, t);
  } else if (k === 0) {
    // Old segments n-1 (anchor n-1 → 0) and 0 (0 → 1) merge into new last segment n-2.
    if (t >= n - 1) return n - 2 + (t - (n - 1)) / 2;
    if (t < 1) return n - 2 + 0.5 + t / 2;
    return t - 1;
  }
  if (t >= k + 1) return t - 1;
  if (t >= k - 1) return k - 1 + (t - (k - 1)) / 2;
  return t;
}

/** Remove all attachments pointing at a stroke id. */
export function detachFrom(doc: DesignDoc, id: string) {
  for (const s of doc.strokes) {
    if (s.start?.to === id) delete s.start;
    if (s.end?.to === id) delete s.end;
  }
}

/** Delete strokes by id; anything attached to them is detached (stays where it is). */
export function deleteStrokes(doc: DesignDoc, ids: Iterable<string>) {
  const del = new Set(ids);
  doc.strokes = doc.strokes.filter((s) => !del.has(s.id));
  for (const id of del) detachFrom(doc, id);
}

/**
 * Delete anchors. Strokes left with fewer than 2 anchors are deleted. Returns ids of deleted strokes.
 */
export function deleteAnchors(doc: DesignDoc, refs: { stroke: string; index: number }[]): string[] {
  const byStroke = new Map<string, number[]>();
  for (const r of refs) byStroke.set(r.stroke, [...(byStroke.get(r.stroke) ?? []), r.index]);
  const removed: string[] = [];
  for (const [id, idxs] of byStroke) {
    const s = doc.strokes.find((x) => x.id === id);
    if (!s) continue;
    for (const k of [...new Set(idxs)].sort((a, b) => b - a)) {
      if (k < 0 || k >= s.anchors.length) continue;
      const nBefore = s.anchors.length;
      if (!s.closed && k === 0) delete s.start;
      if (!s.closed && k === nBefore - 1) delete s.end;
      s.anchors.splice(k, 1);
      fixAttachmentsAfterRemove(doc, s.id, k, !!s.closed, nBefore);
    }
    if (s.anchors.length < 2) removed.push(s.id);
  }
  if (removed.length) deleteStrokes(doc, removed);
  return removed;
}

// ---------- snapping ----------

export interface SnapTarget { to: string; t?: number; p: Vec; d: number }

/**
 * Nearest stroke (excluding `exclude` ids) or the frame boundary within `tol` inches of p.
 * The frame wins ties only when it is genuinely closer.
 */
export function findSnap(doc: DesignDoc, p: Vec, tol: number, exclude: Set<string>): SnapTarget | null {
  let best: SnapTarget | null = null;
  for (const s of doc.strokes) {
    if (exclude.has(s.id)) continue;
    const r = nearestOnStroke(s, p);
    if (r.d <= tol && (!best || r.d < best.d)) best = { to: s.id, t: r.T, p: r.pt, d: r.d };
  }
  const fp = projectToFrame(doc, p);
  const fd = dist(fp, p);
  const { width: W, height: H } = doc.frame;
  const inside = p[0] >= 0 && p[0] <= W && p[1] >= 0 && p[1] <= H;
  // Outside the frame, distance to the boundary is still meaningful when close.
  if ((inside || fd <= tol) && fd <= tol && (!best || fd < best.d)) best = { to: FRAME_ID, p: fp, d: fd };
  return best;
}

/** Strokes whose endpoints are attached to `id` (directly), to avoid attachment cycles. */
export function dependents(doc: DesignDoc, id: string): Set<string> {
  const out = new Set<string>();
  for (const s of doc.strokes) if (s.start?.to === id || s.end?.to === id) out.add(s.id);
  return out;
}

// ---------- shapes ----------

/** Ellipse inscribed in the box, as a closed 4-anchor stroke. */
export function makeEllipse(id: string, x0: number, y0: number, x1: number, y1: number): Stroke {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2;
  const kx = rx * KAPPA, ky = ry * KAPPA;
  return {
    id, closed: true, anchors: [
      { p: [cx, cy - ry], in: [-kx, 0], out: [kx, 0], kind: 'smooth' },
      { p: [cx + rx, cy], in: [0, -ky], out: [0, ky], kind: 'smooth' },
      { p: [cx, cy + ry], in: [kx, 0], out: [-kx, 0], kind: 'smooth' },
      { p: [cx - rx, cy], in: [0, ky], out: [0, -ky], kind: 'smooth' },
    ],
  };
}

/** Teardrop in the box: pointed tip at the top, round bulb at the bottom. */
export function makeTeardrop(id: string, x0: number, y0: number, x1: number, y1: number): Stroke {
  const left = Math.min(x0, x1), right = Math.max(x0, x1), top = Math.min(y0, y1), bottom = Math.max(y0, y1);
  const w = right - left, h = Math.max(bottom - top, 1e-6);
  const cx = (left + right) / 2;
  const r = Math.min(w / 2, h / 2);
  const cy = bottom - r;
  const k = r * KAPPA;
  const neck = (cy - top) * 0.55; // handle reaching up toward the tip
  return {
    id, closed: true, anchors: [
      { p: [cx, top], in: [-r * 0.08, neck * 0.35], out: [r * 0.08, neck * 0.35], kind: 'corner' },
      { p: [cx + r, cy], in: [0, -neck], out: [0, k], kind: 'smooth' },
      { p: [cx, bottom], in: [k, 0], out: [-k, 0], kind: 'smooth' },
      { p: [cx - r, cy], in: [0, k], out: [0, -neck], kind: 'smooth' },
    ],
  };
}

// ---------- lint ----------

export interface LintResult { small: number[]; thin: number[] }

export function perimeter(poly: Vec[]): number {
  let l = 0;
  for (let i = 0; i < poly.length; i++) l += dist(poly[i], poly[(i + 1) % poly.length]);
  return l;
}

/** Panes too small (< minArea sq in) or too thin (average width < minWidth in) to cut comfortably. */
export function lintPanes(panes: Pane[], minArea = 1, minWidth = 0.4): LintResult {
  const small: number[] = [], thin: number[] = [];
  panes.forEach((p, i) => {
    if (p.area < minArea) { small.push(i); return; }
    const per = perimeter(p.outer) + p.holes.reduce((s, h) => s + perimeter(h), 0);
    const avgWidth = (2 * p.area) / per;
    if (avgWidth < minWidth) thin.push(i);
  });
  return { small, thin };
}

export { polygonArea };
