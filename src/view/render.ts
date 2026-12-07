// Renders the glass (panes), lead came, and slot labels into the canvas layers.
// Schematic mode is drawn here; realistic mode delegates pane/came styling to realistic.ts.
import { store } from '../app/store.ts';
import { panePathD } from '../model/arrangement.ts';
import { strokePathD } from '../model/bezier.ts';
import { frameStroke } from '../model/doc.ts';
import type { Canvas } from './canvas.ts';
import { realistic } from './realistic.ts';

export function installRenderer(canvas: Canvas) {
  const draw = () => render(canvas);
  store.subscribe((kind) => { if (kind !== 'selection') draw(); else drawPaneClasses(canvas); });
  draw();
}

export function render(canvas: Canvas) {
  const { layers } = canvas;
  const doc = store.doc;
  const mode = store.ui.mode;
  canvas.svg.dataset.mode = mode;

  if (mode === 'realistic') realistic.prepare(layers, doc);
  else { layers.backdrop.innerHTML = ''; }

  // ---- panes ----
  let html = '';
  store.slotted.forEach((sp, i) => {
    const color = store.colorForSlot(sp.slot);
    const fill = mode === 'realistic' ? realistic.fill(color, i) : color.hex;
    html += `<path data-pane="${i}" class="pane" fill="${fill}" d="${panePathD(sp.pane)}"/>`;
  });
  layers.panes.innerHTML = html;
  if (mode === 'realistic') realistic.decoratePanes(layers, doc);

  // ---- came ----
  const w = doc.caming.width;
  const frame = frameStroke(doc);
  // Lead lines are clipped to the opening; the frame's U-channel came is drawn on top.
  const clip = `<clipPath id="frame-clip"><rect x="0" y="0" width="${doc.frame.width}" height="${doc.frame.height}"/></clipPath>`;
  let came = clip + `<g clip-path="url(#frame-clip)">`;
  for (const s of doc.strokes) {
    const sw = s.width ?? w;
    came += `<path data-stroke="${s.id}" class="came" d="${strokePathD(s)}" stroke-width="${sw}"/>`;
  }
  came += `</g><path class="came frame-came" d="${strokePathD(frame)}" stroke-width="${w * 2}"/>`;
  if (mode === 'realistic') {
    layers.came.innerHTML = '';
    realistic.drawCame(layers, doc, came);
  } else {
    // Schematic: dark came with a thin coloured core, like a fabrication drawing.
    let core = '<g clip-path="url(#frame-clip)">';
    for (const s of doc.strokes) core += `<path class="came-core" d="${strokePathD(s)}" stroke-width="${(s.width ?? w) * 0.45}"/>`;
    layers.came.innerHTML = came + core + '</g>';
  }

  // ---- labels ----
  let labels = '';
  if (store.ui.showNumbers) {
    for (const sp of store.slotted) {
      const size = Math.max(0.35, Math.min(1.1, Math.sqrt(sp.pane.area) * 0.35));
      labels += `<text x="${sp.pane.interior[0]}" y="${sp.pane.interior[1]}" font-size="${size}">${sp.slot}</text>`;
    }
  }
  layers.labels.innerHTML = labels;

  drawPaneClasses(canvas);
}

/** Highlight/dim/selected classes on pane paths (cheap; no geometry rebuild). */
export function drawPaneClasses(canvas: Canvas) {
  const hl = store.highlightedPanes();
  const sel = new Set(store.selection.panes);
  canvas.layers.panes.classList.toggle('has-highlight', !!hl);
  for (const el of canvas.layers.panes.children) {
    const i = Number((el as SVGElement).dataset.pane);
    el.classList.toggle('hl', !!hl && hl.has(i));
    el.classList.toggle('selected', sel.has(i));
  }
}
