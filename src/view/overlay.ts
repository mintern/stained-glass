// Editing overlay: selection, anchors/handles, hover, marquee, snap and soft-drag feedback, pen
// preview, and lint markers. Drawn in canvas.layers.overlay at constant screen size.
import { store } from '../app/store.ts';
import { strokePathD, add } from '../model/bezier.ts';
import { panePathD } from '../model/arrangement.ts';
import type { Stroke, Vec } from '../model/types.ts';
import type { Canvas } from './canvas.ts';
import { tstate } from '../tools/state.ts';
import { visibleHandles } from '../tools/hit.ts';
import { lintPanes } from '../tools/ops.ts';
import { findHinges } from '../model/hinges.ts';

const f = (n: number) => n.toFixed(4);

export function drawOverlay(canvas: Canvas) {
  const px = (n: number) => canvas.px(n);
  const doc = store.doc;
  const sel = store.selection;
  let s = '';

  // ---- lint ----
  if (store.ui.showLint) {
    const lint = lintPanes(store.slotted.map((sp) => sp.pane));
    const hatch = px(6);
    s += `<pattern id="lint-hatch" patternUnits="userSpaceOnUse" width="${f(hatch)}" height="${f(hatch)}" patternTransform="rotate(45)">` +
      `<rect width="${f(hatch)}" height="${f(hatch)}" fill="rgba(220,40,30,0.15)"/>` +
      `<line x1="0" y1="0" x2="0" y2="${f(hatch)}" stroke="rgba(220,40,30,0.8)" stroke-width="${f(px(2))}"/></pattern>`;
    for (const i of [...lint.small, ...lint.thin]) {
      const p = store.slotted[i]?.pane;
      if (p) s += `<path class="ov-lint-pane" d="${panePathD(p)}" fill="url(#lint-hatch)" stroke="#d0281c" stroke-width="${f(px(1.5))}"/>`;
    }
    for (const j of store.arrangement.junctions) {
      if (j.degree === 1) s += `<circle class="ov-lint-end" cx="${f(j.p[0])}" cy="${f(j.p[1])}" r="${f(px(7))}" stroke-width="${f(px(2))}"/>`;
    }
    for (const h of findHinges(doc, store.arrangement)) {
      const xy = `x1="${f(h.a[0])}" y1="${f(h.a[1])}" x2="${f(h.b[0])}" y2="${f(h.b[1])}"`;
      s += `<line class="ov-lint-hinge-halo" ${xy} stroke-width="${f(px(8))}"/>`;
      s += `<line class="ov-lint-hinge" ${xy} stroke-width="${f(px(4))}" stroke-dasharray="${f(px(10))} ${f(px(6))}"/>`;
    }
  }

  // ---- selected panes ----
  for (const i of sel.panes) {
    const p = store.slotted[i]?.pane;
    if (p) s += `<path class="ov-pane-sel" d="${panePathD(p)}" stroke-width="${f(px(2.5))}"/>`;
  }

  // ---- hovered stroke ----
  const hover = tstate.hover;
  const strokeById = (id: string) => doc.strokes.find((x) => x.id === id);
  if (!tstate.dragKind && (hover.kind === 'stroke' || hover.kind === 'anchor')) {
    const hs = strokeById(hover.stroke);
    if (hs && !sel.strokes.includes(hs.id)) s += `<path class="ov-stroke-hover" d="${strokePathD(hs)}" stroke-width="${f(px(2))}"/>`;
  }

  // ---- selected strokes ----
  for (const id of sel.strokes) {
    const st = strokeById(id);
    if (st) s += `<path class="ov-stroke-sel" d="${strokePathD(st)}" stroke-width="${f(px(1.5))}"/>`;
  }

  // ---- handles ----
  for (const h of visibleHandles()) {
    s += `<line class="ov-handle-line" x1="${f(h.base[0])}" y1="${f(h.base[1])}" x2="${f(h.tip[0])}" y2="${f(h.tip[1])}" stroke-width="${f(px(1))}"/>`;
    s += `<circle class="ov-handle" cx="${f(h.tip[0])}" cy="${f(h.tip[1])}" r="${f(px(3.5))}" stroke-width="${f(px(1))}"/>`;
  }

  // ---- anchors ----
  const showAnchorsFor = new Set<string>([...sel.strokes, ...sel.anchors.map((a) => a.stroke)]);
  if (hover.kind === 'stroke' || hover.kind === 'anchor') showAnchorsFor.add(hover.stroke);
  const selAnchor = new Set(sel.anchors.map((a) => a.stroke + ':' + a.index));
  const size = px(7);
  for (const id of showAnchorsFor) {
    const st = strokeById(id);
    if (!st) continue;
    st.anchors.forEach((a, i) => {
      const on = selAnchor.has(id + ':' + i);
      const isHover = hover.kind === 'anchor' && hover.stroke === id && hover.index === i;
      const attached = (!st.closed && i === 0 && st.start) || (!st.closed && i === st.anchors.length - 1 && st.end);
      const cls = `ov-anchor${on ? ' sel' : ''}${isHover ? ' hover' : ''}`;
      if (attached) s += `<circle class="${cls}" cx="${f(a.p[0])}" cy="${f(a.p[1])}" r="${f(size * 0.6)}" stroke-width="${f(px(1.2))}"/>`;
      else s += `<rect class="${cls}" x="${f(a.p[0] - size / 2)}" y="${f(a.p[1] - size / 2)}" width="${f(size)}" height="${f(size)}" stroke-width="${f(px(1.2))}"/>`;
    });
  }

  // ---- pen draft ----
  const pen = tstate.pen;
  if (pen && pen.anchors.length) {
    const draft: Stroke = { id: '_draft', anchors: pen.anchors };
    if (pen.anchors.length > 1) s += `<path class="ov-pen" d="${strokePathD(draft)}" stroke-width="${f(px(2))}"/>`;
    const last = pen.anchors[pen.anchors.length - 1];
    if (tstate.pointer && !pen.dragging) {
      const rubber: Stroke = { id: '_rubber', anchors: [{ p: last.p, out: last.out }, { p: tstate.snap ?? tstate.pointer }] };
      s += `<path class="ov-pen-rubber" d="${strokePathD(rubber)}" stroke-width="${f(px(1.5))}"/>`;
    }
    pen.anchors.forEach((a, i) => {
      s += `<rect class="ov-anchor${i === 0 ? ' first' : ''}" x="${f(a.p[0] - size / 2)}" y="${f(a.p[1] - size / 2)}" width="${f(size)}" height="${f(size)}" stroke-width="${f(px(1.2))}"/>`;
    });
    if (last.out) {
      const tip = add(last.p, last.out), tail = add(last.p, last.in ?? [0, 0]);
      s += `<line class="ov-handle-line" x1="${f(tail[0])}" y1="${f(tail[1])}" x2="${f(tip[0])}" y2="${f(tip[1])}" stroke-width="${f(px(1))}"/>`;
      s += `<circle class="ov-handle" cx="${f(tip[0])}" cy="${f(tip[1])}" r="${f(px(3.5))}" stroke-width="${f(px(1))}"/>`;
    }
  }

  // ---- shape preview ----
  if (tstate.shapePreview) s += `<path class="ov-pen" d="${strokePathD(tstate.shapePreview)}" stroke-width="${f(px(2))}"/>`;

  // ---- marquee ----
  if (tstate.marquee) {
    const { a, b } = tstate.marquee;
    s += `<rect class="ov-marquee" x="${f(Math.min(a[0], b[0]))}" y="${f(Math.min(a[1], b[1]))}" width="${f(Math.abs(a[0] - b[0]))}" height="${f(Math.abs(a[1] - b[1]))}" stroke-width="${f(px(1))}" stroke-dasharray="${f(px(4))} ${f(px(3))}"/>`;
  }

  // ---- soft drag radius ----
  const softAt: Vec | null = tstate.softCenter ?? (tstate.mods.meta && store.ui.tool === 'select' && !tstate.dragKind ? tstate.pointer : null);
  if (softAt) {
    s += `<circle class="ov-soft" cx="${f(softAt[0])}" cy="${f(softAt[1])}" r="${f(store.ui.softRadius)}" stroke-width="${f(px(1.5))}" stroke-dasharray="${f(px(6))} ${f(px(4))}"/>`;
    s += `<circle class="ov-soft-center" cx="${f(softAt[0])}" cy="${f(softAt[1])}" r="${f(px(3))}"/>`;
  }

  // ---- snap indicator ----
  if (tstate.snap) s += `<circle class="ov-snap" cx="${f(tstate.snap[0])}" cy="${f(tstate.snap[1])}" r="${f(px(6))}" stroke-width="${f(px(2))}"/>`;

  canvas.layers.overlay.innerHTML = s;
}
