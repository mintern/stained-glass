// Select / direct-select tool: click to select, drag anchors/handles/segments, Alt-drag strokes,
// Cmd/Ctrl soft drag, marquee, and paint-bucket pane assignment.
import type { Stroke, Vec } from '../model/types.ts';
import { sub, add, dist, nearestOnStroke, segmentCount, splitParam } from '../model/bezier.ts';
import { FRAME_ID, projectToFrame } from '../model/doc.ts';
import { store, type AnchorRef } from '../app/store.ts';
import { hitTest, paneAt, type Hit } from './hit.ts';
import { tstate, tol, selectPanes, redraw } from './state.ts';
import {
  constrain45, setHandle, pullHandles, bendSegment, translateStroke, softDrag, findSnap, dependents, whichEnd,
} from './ops.ts';

type Drag =
  | { kind: 'pending'; hit: Hit; start: Vec; alt: boolean; meta: boolean; shift: boolean }
  | { kind: 'anchor'; refs: AnchorRef[]; start: Vec; detach: boolean }
  | { kind: 'pull'; ref: AnchorRef; start: Vec }
  | { kind: 'handle'; ref: AnchorRef; which: 'in' | 'out' }
  | { kind: 'bend'; stroke: string; seg: number; t: number }
  | { kind: 'translate'; strokes: string[]; start: Vec; pane?: boolean }
  | { kind: 'soft'; center: Vec }
  | { kind: 'marquee'; start: Vec; additive: boolean }
  | { kind: 'paint'; panes: Set<number>; prev: Map<number, number> };

let drag: Drag | null = null;
let base: Stroke[] = [];

const findStroke = (id: string) => store.doc.strokes.find((s) => s.id === id);
const baseStroke = (id: string) => base.find((s) => s.id === id)!;

function sameRef(a: AnchorRef, b: AnchorRef) { return a.stroke === b.stroke && a.index === b.index; }

export const selectTool = {
  down(e: PointerEvent, p: Vec) {
    const hit = hitTest(p, tol());
    // Selection reacts immediately on pointerdown for anchors (so a drag moves what you grabbed).
    if (hit.kind === 'anchor' && !e.metaKey && !e.ctrlKey) {
      const ref = { stroke: hit.stroke, index: hit.index };
      const cur = store.selection.anchors;
      const already = cur.some((r) => sameRef(r, ref));
      if (e.shiftKey) {
        store.select({ ...store.selection, panes: [], anchors: already ? cur.filter((r) => !sameRef(r, ref)) : [...cur, ref] });
      } else if (!already) {
        store.select({ anchors: [ref], strokes: store.selection.strokes.includes(hit.stroke) ? [hit.stroke] : [] });
      }
    }
    drag = { kind: 'pending', hit, start: p, alt: e.altKey, meta: e.metaKey || e.ctrlKey, shift: e.shiftKey };
  },

  move(e: PointerEvent, p: Vec) {
    if (!drag) {
      tstate.hover = hitTest(p, tol());
      return;
    }
    if (drag.kind === 'pending') {
      if (dist(p, drag.start) < tol().drag) return;
      startDrag(drag, e);
      if (!drag || drag.kind === 'pending') return;
    }
    continueDrag(drag, e, p);
  },

  up(e: PointerEvent, p: Vec) {
    const d = drag;
    drag = null;
    tstate.dragKind = null;
    tstate.snap = null;
    tstate.softCenter = null;
    if (!d) return;
    if (d.kind === 'pending') { click(d, e, p); return; }
    if (d.kind === 'marquee') { finishMarquee(d, p); tstate.marquee = null; redraw(); return; }
    if (d.kind === 'paint') { finishPaint(d); return; }
    const labels: Record<string, string> = {
      anchor: 'Move anchor', pull: 'Pull handles', handle: 'Adjust handle', bend: 'Bend line', translate: 'Move line', soft: 'Soft drag',
    };
    store.commit(d.kind === 'translate' && d.pane ? 'Move pane' : labels[d.kind] ?? 'Edit');
    redraw();
  },

  cancel(): boolean {
    if (!drag) return false;
    if (drag.kind === 'paint') {
      for (const [i, slot] of drag.prev) if (store.slotted[i]) store.slotted[i].slot = slot;
      store.emit('slots');
    } else if (drag.kind !== 'pending' && drag.kind !== 'marquee') store.cancelEdit();
    drag = null;
    tstate.dragKind = null; tstate.marquee = null; tstate.snap = null; tstate.softCenter = null;
    redraw();
    return true;
  },

  get dragging() { return drag !== null && drag.kind !== 'pending'; },
};

function startDrag(pd: Extract<Drag, { kind: 'pending' }>, _e: PointerEvent) {
  const { hit, start } = pd;
  base = structuredClone(store.doc.strokes);

  if (pd.meta && store.ui.tool === 'select') {
    drag = { kind: 'soft', center: start };
    tstate.softCenter = start;
  } else if (store.ui.paintSlot !== null && (hit.kind === 'pane' || hit.kind === 'none')) {
    drag = { kind: 'paint', panes: new Set(), prev: new Map() };
  } else if (hit.kind === 'handle') {
    drag = { kind: 'handle', ref: { stroke: hit.stroke, index: hit.index }, which: hit.which };
  } else if (hit.kind === 'anchor') {
    const ref = { stroke: hit.stroke, index: hit.index };
    const s = findStroke(hit.stroke)!;
    const end = whichEnd(s, hit.index);
    if (pd.alt && !(end && s[end])) {
      drag = { kind: 'pull', ref, start };
    } else {
      const sel = store.selection.anchors;
      const refs = sel.some((r) => sameRef(r, ref)) ? sel : [ref];
      drag = { kind: 'anchor', refs, start, detach: pd.alt };
    }
  } else if (hit.kind === 'stroke') {
    if (pd.alt) {
      const ids = store.selection.strokes.includes(hit.stroke) ? store.selection.strokes : [hit.stroke];
      drag = { kind: 'translate', strokes: ids, start };
    } else {
      const s = findStroke(hit.stroke)!;
      const { seg, t } = splitParam(nearestOnStroke(s, start).T, segmentCount(s));
      drag = { kind: 'bend', stroke: hit.stroke, seg, t };
      if (!store.selection.strokes.includes(hit.stroke)) store.select({ strokes: [hit.stroke] });
    }
  } else if (hit.kind === 'pane' && !pd.shift && paneStrokes(hit.pane).length) {
    // Drag a pane: move the lines that bound it (and, via attachments, whatever hangs off them).
    // If the grabbed pane is part of a multi-pane selection, move all of their lines together.
    const sel = store.selection.panes;
    const panes = sel.includes(hit.pane) ? sel : [hit.pane];
    if (!sel.includes(hit.pane)) selectPanes([hit.pane]);
    const ids = [...new Set(panes.flatMap(paneStrokes))];
    drag = { kind: 'translate', strokes: ids, start, pane: true };
    store.setStatus(`Moving ${ids.length} line${ids.length === 1 ? '' : 's'} around the pane (Shift: constrain; Esc: cancel)`);
  } else {
    drag = { kind: 'marquee', start, additive: pd.shift };
  }
  tstate.dragKind = drag.kind;
  if (drag.kind !== 'marquee' && drag.kind !== 'paint') store.beginEdit();
  if (drag.kind === 'paint') paintAt(drag, start);
}

/** Non-frame strokes bounding a pane (the frame itself never moves). */
function paneStrokes(i: number): string[] {
  const sp = store.slotted[i];
  if (!sp) return [];
  const ids = new Set(store.doc.strokes.map((s) => s.id));
  return sp.pane.strokes.filter((id) => ids.has(id));
}

function continueDrag(d: Drag, e: PointerEvent, p: Vec) {
  const t = tol();
  switch (d.kind) {
    case 'marquee':
      tstate.marquee = { a: d.start, b: p };
      redraw();
      return;
    case 'paint':
      paintAt(d, p);
      return;
    case 'soft': {
      const delta = sub(p, d.center);
      store.updateLive((doc) => {
        doc.strokes = structuredClone(base);
        softDrag(doc, base, d.center, delta, store.ui.softRadius);
      });
      tstate.softCenter = p;
      return;
    }
    case 'translate': {
      const delta = e.shiftKey ? constrain45(sub(p, d.start)) : sub(p, d.start);
      store.updateLive((doc) => {
        doc.strokes = structuredClone(base);
        for (const id of d.strokes) {
          const s = doc.strokes.find((x) => x.id === id);
          if (s) translateStroke(doc, s, baseStroke(id), delta);
        }
      });
      return;
    }
    case 'bend':
      store.updateLive((doc) => {
        doc.strokes = structuredClone(base);
        const s = doc.strokes.find((x) => x.id === d.stroke);
        if (s) bendSegment(s, baseStroke(d.stroke), d.seg, d.t, p);
      });
      return;
    case 'handle':
      store.updateLive((doc) => {
        doc.strokes = structuredClone(base);
        const s = doc.strokes.find((x) => x.id === d.ref.stroke);
        if (!s) return;
        const a = s.anchors[d.ref.index];
        let rel = sub(p, a.p);
        if (e.shiftKey) rel = constrain45(rel);
        setHandle(a, d.which, rel, e.altKey);
      });
      return;
    case 'pull':
      store.updateLive((doc) => {
        doc.strokes = structuredClone(base);
        const s = doc.strokes.find((x) => x.id === d.ref.stroke);
        if (!s) return;
        const a = s.anchors[d.ref.index];
        let rel = sub(p, a.p);
        if (e.shiftKey) rel = constrain45(rel);
        pullHandles(a, rel);
      });
      return;
    case 'anchor': {
      const delta = e.shiftKey ? constrain45(sub(p, d.start)) : sub(p, d.start);
      let snapPt: Vec | null = null;
      store.updateLive((doc) => {
        doc.strokes = structuredClone(base);
        for (const ref of d.refs) {
          const s = doc.strokes.find((x) => x.id === ref.stroke);
          const b = baseStroke(ref.stroke);
          if (!s || !b?.anchors[ref.index]) continue;
          s.anchors[ref.index].p = add(b.anchors[ref.index].p, delta);
        }
        if (d.refs.length !== 1) return;
        const ref = d.refs[0];
        const s = doc.strokes.find((x) => x.id === ref.stroke);
        if (!s) return;
        const end = whichEnd(s, ref.index);
        if (!end) return;
        const a = s.anchors[ref.index];
        const target = a.p;
        const at = s[end];
        // Attached endpoints slide along their host until pulled well away (or Alt-detached).
        if (at && !d.detach) {
          if (at.to === FRAME_ID) {
            const fp = projectToFrame(doc, target);
            if (dist(fp, target) <= t.slide) { a.p = fp; snapPt = fp; return; }
          } else {
            const host = doc.strokes.find((x) => x.id === at.to);
            if (host) {
              const r = nearestOnStroke(host, target);
              if (r.d <= t.slide) { at.t = r.T; a.p = r.pt; snapPt = r.pt; return; }
            }
          }
        }
        delete s[end];
        if (e.altKey) return; // Alt held: free placement, no snapping
        const exclude = dependents(doc, s.id);
        exclude.add(s.id);
        const snap = findSnap(doc, target, t.snap, exclude);
        if (snap) {
          a.p = snap.p;
          s[end] = snap.to === FRAME_ID ? { to: FRAME_ID } : { to: snap.to, t: snap.t };
          snapPt = snap.p;
        }
      });
      tstate.snap = snapPt;
      return;
    }
  }
}

function click(d: Extract<Drag, { kind: 'pending' }>, e: PointerEvent, p: Vec) {
  const { hit } = d;
  // Paint-bucket: clicking any pane assigns the active slot.
  if (store.ui.paintSlot !== null && hit.kind !== 'anchor' && hit.kind !== 'handle') {
    const i = paneAt(p);
    if (i >= 0) store.setPaneSlot([i], store.ui.paintSlot);
    return;
  }
  switch (hit.kind) {
    case 'anchor':
    case 'handle':
      return; // selection handled on pointerdown
    case 'stroke': {
      const cur = store.selection.strokes;
      if (e.shiftKey) store.select({ ...store.selection, panes: [], strokes: cur.includes(hit.stroke) ? cur.filter((x) => x !== hit.stroke) : [...cur, hit.stroke] });
      else store.select({ strokes: [hit.stroke] });
      return;
    }
    case 'pane': {
      const cur = store.selection.panes;
      if (e.shiftKey) selectPanes(cur.includes(hit.pane) ? cur.filter((x) => x !== hit.pane) : [...cur, hit.pane]);
      else selectPanes([hit.pane]);
      const sp = store.slotted[hit.pane];
      if (sp) store.setStatus(`Pane: slot ${sp.slot} · ${sp.pane.area.toFixed(1)} sq in — press 1–9/0 to assign a slot`);
      return;
    }
    default:
      if (!e.shiftKey) { tstate.selPanePts = []; store.select({}); }
  }
}

function finishMarquee(d: Extract<Drag, { kind: 'marquee' }>, p: Vec) {
  const x0 = Math.min(d.start[0], p[0]), x1 = Math.max(d.start[0], p[0]);
  const y0 = Math.min(d.start[1], p[1]), y1 = Math.max(d.start[1], p[1]);
  const inside = (q: Vec) => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1;
  const anchors: AnchorRef[] = [];
  for (const s of store.doc.strokes) s.anchors.forEach((a, i) => { if (inside(a.p)) anchors.push({ stroke: s.id, index: i }); });
  if (anchors.length) {
    const prev = d.additive ? store.selection.anchors.filter((r) => !anchors.some((a) => sameRef(a, r))) : [];
    store.select({ anchors: [...prev, ...anchors] });
    store.setStatus(`${anchors.length} anchor${anchors.length > 1 ? 's' : ''} selected — drag one to move them together`);
  } else {
    // No anchors: select panes whose centre is inside (handy for bulk slot assignment).
    const panes: number[] = [];
    store.slotted.forEach((sp, i) => { if (inside(sp.pane.interior)) panes.push(i); });
    selectPanes(d.additive ? [...store.selection.panes, ...panes] : panes);
    if (panes.length) store.setStatus(`${panes.length} pane${panes.length > 1 ? 's' : ''} selected — press 1–9/0 to assign a slot`);
  }
}

function paintAt(d: Extract<Drag, { kind: 'paint' }>, p: Vec) {
  const i = paneAt(p);
  if (i < 0 || d.panes.has(i) || store.ui.paintSlot === null) return;
  d.panes.add(i);
  d.prev.set(i, store.slotted[i].slot);
  store.slotted[i].slot = store.ui.paintSlot;
  store.emit('slots');
}

function finishPaint(d: Extract<Drag, { kind: 'paint' }>) {
  if (!d.panes.size || store.ui.paintSlot === null) return;
  // Restore originals first so the undo snapshot (doc.panes) reflects the pre-paint state.
  for (const [i, slot] of d.prev) store.slotted[i].slot = slot;
  store.setPaneSlot([...d.panes], store.ui.paintSlot);
}
