// Transient (non-document) tool state shared by tools and the overlay.
import type { Anchor, Attach, Stroke, Vec } from '../model/types.ts';
import type { Hit } from './hit.ts';
import type { Canvas } from '../view/canvas.ts';
import { store } from '../app/store.ts';
import { paneContains } from '../model/arrangement.ts';

export interface PenDraft {
  anchors: Anchor[];
  start?: Attach;
  /** Mouse button held after placing the last anchor (dragging out handles). */
  dragging: boolean;
  downAt: Vec | null;
}

export const tstate = {
  canvas: null as unknown as Canvas,
  pointer: null as Vec | null,
  mods: { shift: false, alt: false, meta: false },
  hover: { kind: 'none' } as Hit,
  /** Kind of drag in progress (for overlay/cursor), or null. */
  dragKind: null as string | null,
  marquee: null as { a: Vec; b: Vec } | null,
  snap: null as Vec | null,
  /** Center of the soft-drag circle while soft dragging. */
  softCenter: null as Vec | null,
  pen: null as PenDraft | null,
  shapePreview: null as Stroke | null,
  /** Interior points of selected panes, so selection survives re-arrangement. */
  selPanePts: [] as Vec[],
};

/** Tolerances in inches for the current zoom. */
export function tol() {
  const c = tstate.canvas;
  return { handle: c.px(7), anchor: c.px(7), stroke: c.px(6), snap: c.px(9), slide: c.px(18), drag: c.px(3) };
}

export function selectPanes(indices: number[]) {
  const uniq = [...new Set(indices)].filter((i) => store.slotted[i]);
  tstate.selPanePts = uniq.map((i) => store.slotted[i].pane.interior);
  store.select({ panes: uniq });
}

/** After the arrangement changes, map selected pane points back to pane indices. */
export function remapPaneSelection() {
  if (!tstate.selPanePts.length) return;
  if (!store.selection.panes.length) { tstate.selPanePts = []; return; }
  const idx = new Set<number>();
  for (const pt of tstate.selPanePts) {
    const i = store.slotted.findIndex((sp) => paneContains(sp.pane, pt));
    if (i >= 0) idx.add(i);
  }
  const panes = [...idx];
  const same = panes.length === store.selection.panes.length && panes.every((p, k) => p === store.selection.panes[k]);
  if (!same) store.select({ ...store.selection, panes });
}

let requestRedraw: () => void = () => {};
export function setRedraw(fn: () => void) { requestRedraw = fn; }
export function redraw() { requestRedraw(); }
