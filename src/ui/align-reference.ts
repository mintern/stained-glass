// Reference → Align corners: drag four handles onto the corners of the glass in a photo (or any
// image) and the app straightens it and fits it to the opening. Replaces the tools/rectify.ts round trip.
import { store, type Underlay } from '../app/store.ts';
import { warp, quadAspect, quadOk, type Pt, type Fit } from './warp.ts';

const SVGNS = 'http://www.w3.org/2000/svg';
/** Output resolution of the straightened reference, pixels per inch of the opening. */
const PPI = 20;
const PREVIEW_H = 340;
const LOUPE = 168, ZOOM = 4;
const NAMES = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];

let dialog: HTMLDialogElement | null = null;

/** Open the aligner for the current reference; calls onApply with the straightened one. Resolves when closed. */
export async function alignReference(onApply: (u: Underlay) => void): Promise<void> {
  const u = store.ui.underlay;
  if (!u) return;
  const source = u.source ?? u.src;
  const img = new Image();
  img.src = source;
  await img.decode();
  const sw = img.naturalWidth, sh = img.naturalHeight;
  const whole: Pt[] = [[0, 0], [sw, 0], [sw, sh], [0, sh]];
  let corners: Pt[] = (u.corners?.length === 4 ? u.corners : whole).map((c) => [c[0], c[1]] as Pt);
  let fit: Fit = u.fit === 'stretch' || !u.fit ? 'stretch' : 'contain';
  let position = u.position ?? 0.5;
  let sel = 0;

  const scratch = document.createElement('canvas');
  scratch.width = sw; scratch.height = sh;
  const sg = scratch.getContext('2d', { willReadFrequently: true })!;
  sg.drawImage(img, 0, 0);
  const pixels = sg.getImageData(0, 0, sw, sh);

  // A margin round the image so handles on its edges and corners are whole and easy to grab.
  const pad = Math.round(Math.max(sw, sh) * 0.04);
  const { width: FW, height: FH } = store.doc.frame;
  const frameAspect = FH / FW;

  const d = ensureDialog();
  d.innerHTML = `
    <h2>Align reference</h2>
    <p>Drag the four handles onto the corners of the glass (inside the frame or border came). Drag inside
      the outline to move it all; arrow keys nudge the selected corner (Shift: 10 px). Already straight and cropped? Use whole image.</p>
    <div class="align-body">
      <div class="align-stage">
        <svg viewBox="${-pad} ${-pad} ${sw + 2 * pad} ${sh + 2 * pad}" preserveAspectRatio="xMidYMid meet">
          <image href="${source}" width="${sw}" height="${sh}"/>
          <path class="align-shade" fill-rule="evenodd"/>
          <polygon class="align-quad"/>
          <g class="align-handles"></g>
        </svg>
        <canvas class="align-loupe" width="${LOUPE}" height="${LOUPE}" hidden></canvas>
      </div>
      <aside class="align-side">
        <canvas class="align-preview" width="${Math.round(PREVIEW_H / frameAspect)}" height="${PREVIEW_H}"></canvas>
        <p class="align-readout"></p>
        <label class="ref-row"><input type="radio" name="align-fit" value="stretch"> Stretch to the opening</label>
        <label class="ref-row"><input type="radio" name="align-fit" value="contain"> Keep proportions (fit inside)</label>
        <label class="ref-row align-position">Position <input type="range" min="0" max="1" step="0.01" data-position></label>
        <button data-act="reset">Use whole image</button>
      </aside>
    </div>
    <div class="row"><button data-act="cancel">Cancel</button><button data-act="apply" class="primary">Apply</button></div>`;

  const svg = d.querySelector('svg')!;
  const shade = d.querySelector<SVGPathElement>('.align-shade')!;
  const quad = d.querySelector<SVGPolygonElement>('.align-quad')!;
  const handles = d.querySelector<SVGGElement>('.align-handles')!;
  const loupe = d.querySelector<HTMLCanvasElement>('.align-loupe')!;
  const preview = d.querySelector<HTMLCanvasElement>('.align-preview')!;
  const readout = d.querySelector<HTMLElement>('.align-readout')!;
  const positionEl = d.querySelector<HTMLInputElement>('[data-position]')!;
  const applyBtn = d.querySelector<HTMLButtonElement>('[data-act="apply"]')!;
  const stage = d.querySelector<HTMLElement>('.align-stage')!;
  const hs = NAMES.map((n, i) => {
    const c = document.createElementNS(SVGNS, 'circle');
    c.dataset.corner = String(i);
    c.setAttribute('class', 'align-handle');
    c.setAttribute('aria-label', n);
    handles.appendChild(c);
    return c;
  });
  positionEl.value = String(position);
  d.querySelector<HTMLInputElement>(`input[value="${fit}"]`)!.checked = true;

  // Source pixels per screen pixel.
  const scale = () => { const r = svg.getBoundingClientRect(); return Math.max((sw + 2 * pad) / r.width, (sh + 2 * pad) / r.height) || 1; };
  const toSource = (e: PointerEvent): Pt => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
    return [p.x, p.y];
  };
  const clamp = (p: Pt): Pt => [Math.max(0, Math.min(sw, p[0])), Math.max(0, Math.min(sh, p[1]))];

  let previewQueued = false;
  const drawPreview = () => {
    previewQueued = false;
    const g = preview.getContext('2d')!;
    if (!quadOk(corners)) { g.fillStyle = '#eceeed'; g.fillRect(0, 0, preview.width, preview.height); return; }
    g.putImageData(warp(pixels, { corners, W: preview.width, H: preview.height, fit, position }), 0, 0);
  };

  const draw = () => {
    const s = scale();
    const pts = corners.map((c) => c.join(',')).join(' ');
    quad.setAttribute('points', pts);
    shade.setAttribute('d', `M${-pad} ${-pad}H${sw + pad}V${sh + pad}H${-pad}Z M${corners.map((c) => c.join(' ')).join(' L')}Z`);
    hs.forEach((h, i) => {
      h.setAttribute('cx', String(corners[i][0]));
      h.setAttribute('cy', String(corners[i][1]));
      h.setAttribute('r', String(8 * s));
      h.classList.toggle('sel', i === sel);
    });
    const ok = quadOk(corners);
    applyBtn.disabled = !ok;
    quad.classList.toggle('bad', !ok);
    d.querySelector<HTMLElement>('.align-position')!.hidden = fit !== 'contain';
    readout.textContent = ok ? describe(quadAspect(corners), frameAspect, fit) : 'The corners cross over: keep them in order, top-left, top-right, bottom-right, bottom-left.';
    if (!previewQueued) { previewQueued = true; requestAnimationFrame(drawPreview); }
  };

  const drawLoupe = (i: number) => {
    const s = scale(), c = corners[i];
    const span = (LOUPE * s) / ZOOM; // source pixels shown across the loupe
    const g = loupe.getContext('2d')!;
    g.fillStyle = '#24282c';
    g.fillRect(0, 0, LOUPE, LOUPE);
    g.imageSmoothingEnabled = span > LOUPE; // show real pixels when zoomed past 1:1
    g.drawImage(img, c[0] - span / 2, c[1] - span / 2, span, span, 0, 0, LOUPE, LOUPE);
    const k = LOUPE / span, at = (p: Pt): Pt => [(p[0] - c[0]) * k + LOUPE / 2, (p[1] - c[1]) * k + LOUPE / 2];
    g.strokeStyle = '#ff2d95';
    g.lineWidth = 1.5;
    g.beginPath();
    const [a, b] = [at(corners[(i + 3) % 4]), at(corners[(i + 1) % 4])];
    g.moveTo(...a); g.lineTo(LOUPE / 2, LOUPE / 2); g.lineTo(...b);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(LOUPE / 2, LOUPE / 2 - 14); g.lineTo(LOUPE / 2, LOUPE / 2 + 14);
    g.moveTo(LOUPE / 2 - 14, LOUPE / 2); g.lineTo(LOUPE / 2 + 14, LOUPE / 2);
    g.stroke();
    // Keep the loupe away from the corner it magnifies: put it in the opposite quadrant of the stage.
    const sr = stage.getBoundingClientRect(), hr = hs[i].getBoundingClientRect();
    const left = hr.left + hr.width / 2 - sr.left < sr.width / 2;
    const top = hr.top + hr.height / 2 - sr.top < sr.height / 2;
    loupe.style.left = left ? '' : '12px';
    loupe.style.right = left ? '12px' : '';
    loupe.style.top = top ? '' : '12px';
    loupe.style.bottom = top ? '12px' : '';
    loupe.hidden = false;
  };

  let drag: { kind: 'corner'; i: number } | { kind: 'all'; start: Pt; orig: Pt[] } | null = null;
  svg.addEventListener('pointerdown', (e) => {
    const t = e.target as Element;
    if (t.classList.contains('align-handle')) {
      sel = Number((t as SVGElement).dataset.corner);
      drag = { kind: 'corner', i: sel };
      drawLoupe(sel);
    } else if (t === quad) {
      drag = { kind: 'all', start: toSource(e), orig: corners.map((c) => [...c] as Pt) };
    } else {
      // Click elsewhere: bring the nearest corner there (quick for a rough first placement).
      const p = toSource(e);
      let best = 0;
      corners.forEach((c, i) => { if (Math.hypot(c[0] - p[0], c[1] - p[1]) < Math.hypot(corners[best][0] - p[0], corners[best][1] - p[1])) best = i; });
      sel = best;
      corners[sel] = clamp(p);
      drag = { kind: 'corner', i: sel };
      drawLoupe(sel);
    }
    svg.setPointerCapture(e.pointerId);
    e.preventDefault();
    draw();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = toSource(e);
    if (drag.kind === 'corner') {
      corners[drag.i] = clamp(p);
      drawLoupe(drag.i);
    } else {
      // Move the whole outline, but never off the image.
      let dx = p[0] - drag.start[0], dy = p[1] - drag.start[1];
      for (const c of drag.orig) { dx = Math.max(-c[0], Math.min(sw - c[0], dx)); dy = Math.max(-c[1], Math.min(sh - c[1], dy)); }
      corners = drag.orig.map((c) => [c[0] + dx, c[1] + dy] as Pt);
    }
    draw();
  });
  const endDrag = () => { drag = null; loupe.hidden = true; };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  let loupeTimer = 0;
  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation(); // the editor's shortcuts listen on window
    if (!e.key.startsWith('Arrow') || (e.target as HTMLElement).tagName === 'INPUT') return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const [dx, dy] = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : [0, step];
    corners[sel] = clamp([corners[sel][0] + dx, corners[sel][1] + dy]);
    draw();
    drawLoupe(sel);
    clearTimeout(loupeTimer);
    loupeTimer = window.setTimeout(() => { if (!drag) loupe.hidden = true; }, 1200);
  };
  d.addEventListener('keydown', onKey);

  d.querySelectorAll<HTMLInputElement>('input[name="align-fit"]').forEach((r) => r.addEventListener('change', () => { fit = r.value as Fit; draw(); }));
  positionEl.addEventListener('input', () => { position = Number(positionEl.value); draw(); });
  const ro = new ResizeObserver(() => draw());
  ro.observe(svg);

  const done = new Promise<void>((resolve) => {
    const onClick = async (e: MouseEvent) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'reset') { corners = whole.map((c) => [...c] as Pt); draw(); }
      if (act === 'cancel') d.close();
      if (act === 'apply' && quadOk(corners)) {
        const W = Math.round(FW * PPI), H = Math.round(FH * PPI);
        const out = document.createElement('canvas');
        out.width = W; out.height = H;
        out.getContext('2d')!.putImageData(warp(pixels, { corners, W, H, fit, position }), 0, 0);
        // WebP keeps the transparent margins and stays small (browsers without it fall back to PNG).
        const { cropAt: _old, ...rest } = u as Underlay & { cropAt?: number };
        onApply({ ...rest, src: out.toDataURL('image/webp', 0.92), source, corners, fit, position, visible: true });
        d.close();
      }
    };
    d.addEventListener('click', onClick);
    d.addEventListener('close', () => {
      d.removeEventListener('click', onClick);
      d.removeEventListener('keydown', onKey);
      clearTimeout(loupeTimer);
      ro.disconnect();
      resolve();
    }, { once: true });
  });
  d.showModal();
  draw();
  return done;
}

function describe(ref: number, frame: number, fit: Fit): string {
  const ratio = ref / frame;
  const head = `Your outline is ${ref.toFixed(2)}:1 tall; the opening is ${frame.toFixed(2)}:1. `;
  if (Math.abs(ratio - 1) < 0.03) return head + 'The proportions match.';
  if (fit === 'stretch') {
    return head + (ratio > 1
      ? `Stretching squashes it to ${(100 / ratio).toFixed(0)}% of its height, distorting its curves. Keep proportions to fit it inside instead.`
      : `Stretching stretches it to ${(100 / ratio).toFixed(0)}% of its height, distorting its curves. Keep proportions to fit it inside instead.`);
  }
  return head + `All of it fits inside, leaving ${(100 * (1 - Math.min(ratio, 1 / ratio))).toFixed(0)}% of the opening's ${ratio > 1 ? 'width' : 'height'} empty.`;
}

function ensureDialog(): HTMLDialogElement {
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.className = 'sg-dialog align-dialog';
  document.body.appendChild(dialog);
  return dialog;
}
