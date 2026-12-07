// Hit testing in document space. Priority: handle > anchor > stroke > pane.
import type { Vec, Stroke } from '../model/types.ts';
import { add, dist, nearestOnStroke, bboxOf } from '../model/bezier.ts';
import { paneContains } from '../model/arrangement.ts';
import { store } from '../app/store.ts';

export type Hit =
  | { kind: 'handle'; stroke: string; index: number; which: 'in' | 'out' }
  | { kind: 'anchor'; stroke: string; index: number }
  | { kind: 'stroke'; stroke: string; T: number; pt: Vec }
  | { kind: 'pane'; pane: number }
  | { kind: 'none' };

export interface HitTol { handle: number; anchor: number; stroke: number }

/** Anchors whose handles are currently visible (and therefore grabbable). */
export function handleAnchors(): { stroke: Stroke; index: number }[] {
  const out: { stroke: Stroke; index: number }[] = [];
  const sel = store.selection;
  const seen = new Set<string>();
  const push = (s: Stroke | undefined, i: number) => {
    if (!s || !s.anchors[i]) return;
    const key = s.id + ':' + i;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ stroke: s, index: i });
  };
  for (const a of sel.anchors) {
    const s = store.doc.strokes.find((x) => x.id === a.stroke);
    push(s, a.index);
  }
  // A single selected stroke shows all its handles.
  if (sel.strokes.length === 1) {
    const s = store.doc.strokes.find((x) => x.id === sel.strokes[0]);
    s?.anchors.forEach((_, i) => push(s, i));
  }
  return out;
}

/** Visible handle tip positions (absolute). Endpoints of open strokes only show the inward handle. */
export function visibleHandles(): { stroke: string; index: number; which: 'in' | 'out'; tip: Vec; base: Vec }[] {
  const out: { stroke: string; index: number; which: 'in' | 'out'; tip: Vec; base: Vec }[] = [];
  for (const { stroke: s, index: i } of handleAnchors()) {
    const a = s.anchors[i];
    for (const which of ['in', 'out'] as const) {
      if (!s.closed && ((which === 'in' && i === 0) || (which === 'out' && i === s.anchors.length - 1))) continue;
      const h = a[which];
      if (!h || (Math.abs(h[0]) < 1e-9 && Math.abs(h[1]) < 1e-9)) continue;
      out.push({ stroke: s.id, index: i, which, tip: add(a.p, h), base: a.p });
    }
  }
  return out;
}

export function hitTest(p: Vec, tol: HitTol, opts: { strokesOnly?: boolean } = {}): Hit {
  // Handles.
  let bestH: Hit | null = null, bestHd = tol.handle;
  for (const h of visibleHandles()) {
    const d = dist(h.tip, p);
    if (d <= bestHd) { bestHd = d; bestH = { kind: 'handle', stroke: h.stroke, index: h.index, which: h.which }; }
  }
  if (bestH) return bestH;

  // Anchors (any stroke: direct selection).
  let bestA: Hit | null = null, bestAd = tol.anchor;
  for (const s of store.doc.strokes) {
    s.anchors.forEach((a, i) => {
      const d = dist(a.p, p);
      if (d <= bestAd) { bestAd = d; bestA = { kind: 'anchor', stroke: s.id, index: i }; }
    });
  }
  if (bestA) return bestA;

  // Strokes.
  let bestS: Hit | null = null, bestSd = Infinity;
  for (const s of store.doc.strokes) {
    const t = Math.max(tol.stroke, (s.width ?? store.doc.caming.width) / 2 + tol.stroke * 0.5);
    const bb = bboxOf(s.anchors.flatMap((a) => [a.p, add(a.p, a.in ?? [0, 0]), add(a.p, a.out ?? [0, 0])]));
    if (p[0] < bb.x0 - t || p[0] > bb.x1 + t || p[1] < bb.y0 - t || p[1] > bb.y1 + t) continue;
    const r = nearestOnStroke(s, p);
    if (r.d <= t && r.d < bestSd) { bestSd = r.d; bestS = { kind: 'stroke', stroke: s.id, T: r.T, pt: r.pt }; }
  }
  if (bestS) return bestS;
  if (opts.strokesOnly) return { kind: 'none' };

  const pi = paneAt(p);
  return pi >= 0 ? { kind: 'pane', pane: pi } : { kind: 'none' };
}

export function paneAt(p: Vec): number {
  return store.slotted.findIndex((sp) => paneContains(sp.pane, p));
}
