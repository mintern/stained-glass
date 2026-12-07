// Circle and teardrop tools: drag a box (Shift = proportional, Alt = from centre); a click
// drops a default-size shape. After drawing, the select tool is restored.
import type { Vec } from '../model/types.ts';
import { dist } from '../model/bezier.ts';
import { newId } from '../model/doc.ts';
import { store } from '../app/store.ts';
import { tstate, tol, redraw } from './state.ts';
import { makeEllipse, makeTeardrop } from './ops.ts';

let start: Vec | null = null;

function box(a: Vec, b: Vec, shift: boolean, alt: boolean, kind: string): [number, number, number, number] {
  let dx = b[0] - a[0], dy = b[1] - a[1];
  if (shift) {
    // Proportional: circles are round; teardrops keep a 2:3 width:height ratio.
    const ratio = kind === 'teardrop' ? 1.5 : 1;
    const m = Math.max(Math.abs(dx), Math.abs(dy) / ratio);
    dx = Math.sign(dx || 1) * m;
    dy = Math.sign(dy || 1) * m * ratio;
  }
  if (alt) return [a[0] - dx, a[1] - dy, a[0] + dx, a[1] + dy];
  return [a[0], a[1], a[0] + dx, a[1] + dy];
}

function make(kind: string, id: string, b: [number, number, number, number]) {
  const [x0, y0, x1, y1] = [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])];
  return kind === 'teardrop' ? makeTeardrop(id, x0, y0, x1, y1) : makeEllipse(id, x0, y0, x1, y1);
}

export const shapeTool = {
  down(_e: PointerEvent, p: Vec) { start = p; },
  move(e: PointerEvent, p: Vec) {
    if (!start) return;
    if (dist(p, start) < tol().drag) { tstate.shapePreview = null; redraw(); return; }
    tstate.shapePreview = make(store.ui.tool, '_preview', box(start, p, e.shiftKey, e.altKey, store.ui.tool));
    redraw();
  },
  up(e: PointerEvent, p: Vec) {
    if (!start) return;
    const kind = store.ui.tool;
    let b: [number, number, number, number];
    if (dist(p, start) < tol().drag) {
      // Click: default size centred on the click.
      const [w, h] = kind === 'teardrop' ? [1.6, 2.6] : [2, 2];
      b = [start[0] - w / 2, start[1] - h / 2, start[0] + w / 2, start[1] + h / 2];
    } else b = box(start, p, e.shiftKey, e.altKey, kind);
    start = null;
    tstate.shapePreview = null;
    if (Math.abs(b[2] - b[0]) < 0.05 || Math.abs(b[3] - b[1]) < 0.05) { redraw(); return; }
    const id = newId(store.doc, kind === 'teardrop' ? 't' : 'o');
    store.apply(kind === 'teardrop' ? 'Add teardrop' : 'Add circle', (d) => { d.strokes.push(make(kind, id, b)); });
    store.select({ strokes: [id] });
    store.setUI({ tool: 'select' });
    redraw();
  },
  cancel(): boolean {
    if (!start) return false;
    start = null;
    tstate.shapePreview = null;
    redraw();
    return true;
  },
};
