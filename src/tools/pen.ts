// Pen tool: click for corner anchors, click-drag for smooth anchors. Starting or ending on a
// line (or the frame) attaches to it; clicking the first anchor closes the shape; clicking the
// last anchor again, double-clicking, Enter or Escape finishes. Clicking a selected line
// (when not drawing) inserts an anchor into it.
import type { Vec, Stroke, Anchor } from '../model/types.ts';
import { sub, dist, scale } from '../model/bezier.ts';
import { FRAME_ID, newId } from '../model/doc.ts';
import { store } from '../app/store.ts';
import { hitTest } from './hit.ts';
import { tstate, tol, redraw } from './state.ts';
import { constrain45, findSnap, insertAnchorAt } from './ops.ts';

export const penTool = {
  down(e: PointerEvent, p: Vec) {
    const t = tol();
    const pen = tstate.pen;
    if (!pen) {
      const hit = hitTest(p, t, { strokesOnly: true });
      if (hit.kind === 'stroke' && store.selection.strokes.includes(hit.stroke) && !e.altKey) {
        let idx = -1;
        store.apply('Add anchor', (d) => {
          const s = d.strokes.find((x) => x.id === hit.stroke);
          if (s) idx = insertAnchorAt(d, s, hit.T);
        });
        if (idx >= 0) store.select({ strokes: [hit.stroke], anchors: [{ stroke: hit.stroke, index: idx }] });
        return;
      }
      const snap = e.altKey ? null : findSnap(store.doc, p, t.snap, new Set());
      tstate.pen = {
        anchors: [{ p: snap?.p ?? p }],
        start: snap ? (snap.to === FRAME_ID ? { to: FRAME_ID } : { to: snap.to, t: snap.t }) : undefined,
        dragging: true, downAt: p,
      };
      store.setStatus('Pen: click to add points, drag for curves; click a line or the frame to end attached; Enter/Esc to finish');
      redraw();
      return;
    }
    const first = pen.anchors[0], last = pen.anchors[pen.anchors.length - 1];
    // Click the first anchor: close the shape.
    if (pen.anchors.length >= 2 && !pen.start && dist(p, first.p) <= t.anchor) { finishPen(true); return; }
    // Click the last anchor again (or double-click): finish.
    if (dist(p, last.p) <= t.anchor) { finishPen(false); return; }
    const snap = e.altKey ? null : findSnap(store.doc, p, t.snap, new Set());
    if (snap) {
      pen.anchors.push({ p: snap.p });
      finishPen(false, snap.to === FRAME_ID ? { to: FRAME_ID } : { to: snap.to, t: snap.t });
      return;
    }
    pen.anchors.push({ p });
    pen.dragging = true;
    pen.downAt = p;
    redraw();
  },

  move(e: PointerEvent, p: Vec) {
    const pen = tstate.pen;
    tstate.snap = null;
    if (pen?.dragging && pen.downAt) {
      const last = pen.anchors[pen.anchors.length - 1];
      if (dist(p, pen.downAt) > tol().drag) {
        let out = sub(p, last.p);
        if (e.shiftKey) out = constrain45(out);
        last.out = out;
        last.in = scale(out, -1);
        last.kind = 'smooth';
      }
    } else if (!e.altKey) {
      const snap = findSnap(store.doc, p, tol().snap, new Set());
      tstate.snap = snap?.p ?? null;
      if (!pen) tstate.hover = hitTest(p, tol(), { strokesOnly: true });
    }
    redraw();
  },

  up() {
    if (tstate.pen) { tstate.pen.dragging = false; tstate.pen.downAt = null; }
    redraw();
  },

  /** Remove the last placed anchor (Backspace while drawing). */
  backspace(): boolean {
    const pen = tstate.pen;
    if (!pen) return false;
    pen.anchors.pop();
    if (!pen.anchors.length) tstate.pen = null;
    redraw();
    return true;
  },

  get active() { return tstate.pen !== null; },
};

export function finishPen(closed = false, end?: { to: string; t?: number }) {
  const pen = tstate.pen;
  tstate.pen = null;
  tstate.snap = null;
  if (!pen) return;
  // Drop a trailing duplicate (from double-click).
  const anchors: Anchor[] = pen.anchors.filter((a, i, arr) => i === 0 || dist(a.p, arr[i - 1].p) > 1e-6);
  if (anchors.length < 2 || (closed && anchors.length < 2)) { redraw(); store.setStatus(''); return; }
  const id = newId(store.doc, 's');
  const stroke: Stroke = { id, anchors };
  if (closed) stroke.closed = true;
  else {
    if (pen.start) stroke.start = pen.start;
    if (end) stroke.end = end;
  }
  // The first anchor of an open stroke has no incoming segment; drop its unused 'in' handle.
  if (!closed && anchors[0].in) delete anchors[0].in;
  store.apply(closed ? 'Draw shape' : 'Draw line', (d) => { d.strokes.push(stroke); });
  store.select({ strokes: [id] });
  store.setStatus(`Drew ${closed ? 'a closed shape' : 'a line'} with ${anchors.length} points`);
  redraw();
}
