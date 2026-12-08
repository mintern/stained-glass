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

  drawUnderlay(canvas);
  drawGrid(canvas);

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

/** The reference image, stretched to the opening. */
function drawUnderlay(canvas: Canvas) {
  const u = store.ui.underlay, { width: W, height: H } = store.doc.frame;
  const el = canvas.layers.underlay;
  if (!u || !u.visible) { el.innerHTML = ''; el.dataset.key = ''; return; }
  // Re-creating a large data: URL image on every edit is slow, so only rebuild when it changes.
  const key = `${u.name}:${u.src.length}:${u.src.slice(-24)}:${W}x${H}`;
  if (el.dataset.key !== key) {
    el.innerHTML = `<image href="${u.src}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>`;
    el.dataset.key = key;
  }
  el.setAttribute('opacity', String(u.opacity));
}

/** Inch grid: faint every inch, stronger and labelled every 5". */
function drawGrid(canvas: Canvas) {
  const el = canvas.layers.grid;
  if (!store.ui.showGrid) { el.innerHTML = ''; return; }
  const { width: W, height: H } = store.doc.frame;
  let minor = '', major = '', text = '';
  for (let x = 1; x < W; x++) { if (x % 5) minor += `M${x} 0V${H}`; else major += `M${x} 0V${H}`; }
  for (let y = 1; y < H; y++) { if (y % 5) minor += `M0 ${y}H${W}`; else major += `M0 ${y}H${W}`; }
  for (let x = 5; x < W; x += 5) text += `<text x="${x}" y="0.75">${x}</text><text x="${x}" y="${H - 0.6}">${x}</text>`;
  for (let y = 5; y < H; y += 5) text += `<text x="0.8" y="${y}">${y}</text><text x="${W - 0.9}" y="${y}">${y}</text>`;
  el.innerHTML = `<path class="grid-minor" d="${minor}"/><path class="grid-major" d="${major}"/>${text}`;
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
