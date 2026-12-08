// Straighten a photo or rendering of a panel into a flat, cropped reference image whose shape
// matches the opening, ready to trace over (app: Reference menu; tools/render.ts --underlay).
//
// 1. Find the corners of the glass in the source image, in pixels:
//      node tools/rectify.ts grid <image> out/grid.png [--step 50]
//    writes a copy with a labelled pixel grid; look at it and read off the four corners of the glass
//    (inside the door frame or came border).
// 2. Warp:
//      node tools/rectify.ts warp <image> out/ref.png --corners "x,y x,y x,y x,y" [--frame 25.875x55.938] [--ppi 20]
//                                [--fit stretch|crop] [--crop-at 0.5]
//    corners in order: top-left, top-right, bottom-right, bottom-left. Writes out/ref.png
//    (frame.width × ppi by frame.height × ppi pixels) and out/ref-check.png (the source with the
//    chosen outline drawn on it, to confirm the corners).
//
// If the reference's proportions differ from the opening, `--fit stretch` (default) squeezes the
// whole composition in, distorting its curves; `--fit crop` keeps the true proportions and takes a
// window of it (`--crop-at` 0 = top/left, 0.5 = centre, 1 = bottom/right). The tool reports how
// different the proportions are, so you can decide.
import { writeFile } from 'node:fs/promises';
import { Renderer, dataUrl } from './lib/browser.ts';

type Pt = [number, number];
const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const usage = () => {
  console.error('usage:\n  node tools/rectify.ts grid <image> <out.png> [--step 50]\n  node tools/rectify.ts warp <image> <out.png> --corners "x,y x,y x,y x,y" [--frame 25.875x55.938] [--ppi 20]');
  process.exit(2);
};
const step = Number(flag('--step') ?? 50);
const cornersArg = flag('--corners');
const frameArg = flag('--frame') ?? '25.875x55.938';
const ppi = Number(flag('--ppi') ?? 20);
const fit = flag('--fit') ?? 'stretch';
const cropAt = Number(flag('--crop-at') ?? 0.5);
const [cmd, input, out] = args;
if (!cmd || !input || !out || !['grid', 'warp'].includes(cmd) || !['stretch', 'crop'].includes(fit)) usage();

const src = await dataUrl(input);
const b64 = (s: string) => Buffer.from(s.replace(/^data:image\/png;base64,/, ''), 'base64');
const r = await Renderer.open();
try {
  if (cmd === 'grid') {
    const res = await r.compute(gridInPage, { src, step });
    await writeFile(out, b64(res.png));
    console.log(`wrote ${out} — source is ${res.w} × ${res.h} px; grid every ${step} px`);
  } else {
    if (!cornersArg) usage();
    const corners = cornersArg!.trim().split(/\s+/).map((p) => p.split(',').map(Number) as Pt);
    if (corners.length !== 4 || corners.some((c) => c.length !== 2 || c.some((x) => !Number.isFinite(x)))) {
      console.error('--corners needs four "x,y" pairs: top-left top-right bottom-right bottom-left');
      process.exit(2);
    }
    const [fw, fh] = frameArg.split('x').map(Number);
    const W = Math.round(fw * ppi), H = Math.round(fh * ppi);
    // The reference's own proportions (average opposite side lengths; good enough for a near-frontal view).
    const d = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const qw = (d(corners[0], corners[1]) + d(corners[3], corners[2])) / 2, qh = (d(corners[0], corners[3]) + d(corners[1], corners[2])) / 2;
    const refAspect = qh / qw, frameAspect = fh / fw;
    // Destination rectangle for the whole reference, and its offset inside the output.
    let dw = W, dh = H, ox = 0, oy = 0;
    if (fit === 'crop') {
      if (refAspect > frameAspect) { dh = W * refAspect; oy = -(dh - H) * cropAt; }
      else { dw = H / refAspect; ox = -(dw - W) * cropAt; }
    }
    const res = await r.compute(warpInPage, { src, corners, W, H, dw, dh, ox, oy });
    await writeFile(out, b64(res.png));
    const check = out.replace(/\.png$/, '') + '-check.png';
    await writeFile(check, b64(res.check));
    console.log(`wrote ${out} (${W} × ${H} px = ${fw} × ${fh} in at ${ppi} px/in) and ${check}`);
    const ratio = refAspect / frameAspect;
    console.log(`reference is ${refAspect.toFixed(2)}:1 tall, the opening ${frameAspect.toFixed(2)}:1 — ` + (Math.abs(ratio - 1) < 0.05
      ? 'proportions match.'
      : fit === 'stretch'
        ? `stretched: the reference is squashed to ${(100 / ratio).toFixed(0)}% of its height relative to its width. Try --fit crop to keep its curves' true shape.`
        : `cropped: showing ${(100 * Math.min(ratio, 1 / ratio)).toFixed(0)}% of the reference's ${ratio > 1 ? 'height' : 'width'} (--crop-at ${cropAt}).`));
  }
} finally {
  await r.close();
}

// ---- these run inside the browser page ----

async function gridInPage(a: { src: string; step: number }) {
  const img = new Image();
  img.src = a.src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  const font = Math.max(10, Math.round(a.step * 0.28));
  g.font = `bold ${font}px sans-serif`;
  for (let x = 0; x <= c.width; x += a.step) {
    const major = x % (a.step * 2) === 0;
    g.strokeStyle = major ? 'rgba(255,0,140,0.85)' : 'rgba(255,0,140,0.4)';
    g.lineWidth = major ? 1.5 : 1;
    g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, c.height); g.stroke();
    if (major) for (let y = a.step; y < c.height; y += a.step * 4) label(g, String(x), x + 3, y);
  }
  for (let y = 0; y <= c.height; y += a.step) {
    const major = y % (a.step * 2) === 0;
    g.strokeStyle = major ? 'rgba(0,200,255,0.85)' : 'rgba(0,200,255,0.4)';
    g.lineWidth = major ? 1.5 : 1;
    g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(c.width, y + 0.5); g.stroke();
    if (major) for (let x = a.step * 2; x < c.width; x += a.step * 4) label(g, String(y), x + 3, y - 3);
  }
  function label(g: CanvasRenderingContext2D, t: string, x: number, y: number) {
    g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.strokeText(t, x, y);
    g.fillStyle = '#fff'; g.fillText(t, x, y);
  }
  return { png: c.toDataURL('image/png'), w: c.width, h: c.height };
}

async function warpInPage(a: { src: string; corners: [number, number][]; W: number; H: number; dw: number; dh: number; ox: number; oy: number }) {
  const img = new Image();
  img.src = a.src;
  await img.decode();
  const sw = img.naturalWidth, sh = img.naturalHeight;
  const sc = document.createElement('canvas');
  sc.width = sw; sc.height = sh;
  const sg = sc.getContext('2d')!;
  sg.drawImage(img, 0, 0);
  const sd = sg.getImageData(0, 0, sw, sh).data;

  // Homography from the destination rectangle to the source quad (solve the 8×8 system).
  const dst = [[a.ox, a.oy], [a.ox + a.dw, a.oy], [a.ox + a.dw, a.oy + a.dh], [a.ox, a.oy + a.dh]];
  const A: number[][] = [], bb: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [u, v] = a.corners[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); bb.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); bb.push(v);
  }
  const n = 8;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [bb[i], bb[p]] = [bb[p], bb[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      bb[r] -= f * bb[i];
    }
  }
  const h = bb.map((x, i) => x / A[i][i]);

  const oc = document.createElement('canvas');
  oc.width = a.W; oc.height = a.H;
  const og = oc.getContext('2d')!;
  const out = og.createImageData(a.W, a.H);
  const od = out.data;
  for (let y = 0; y < a.H; y++) {
    for (let x = 0; x < a.W; x++) {
      const X = x + 0.5, Y = y + 0.5;
      const w = h[6] * X + h[7] * Y + 1;
      const u = (h[0] * X + h[1] * Y + h[2]) / w - 0.5, v = (h[3] * X + h[4] * Y + h[5]) / w - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(u))), y0 = Math.max(0, Math.min(sh - 1, Math.floor(v)));
      const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
      const fx = Math.max(0, Math.min(1, u - x0)), fy = Math.max(0, Math.min(1, v - y0));
      const o = (y * a.W + x) * 4;
      for (let k = 0; k < 4; k++) {
        const p00 = sd[(y0 * sw + x0) * 4 + k], p10 = sd[(y0 * sw + x1) * 4 + k];
        const p01 = sd[(y1 * sw + x0) * 4 + k], p11 = sd[(y1 * sw + x1) * 4 + k];
        od[o + k] = (p00 * (1 - fx) + p10 * fx) * (1 - fy) + (p01 * (1 - fx) + p11 * fx) * fy;
      }
    }
  }
  og.putImageData(out, 0, 0);

  // Check image: the source with the chosen outline.
  sg.strokeStyle = '#ff008c';
  sg.lineWidth = Math.max(2, Math.round(Math.max(sw, sh) / 400));
  sg.beginPath();
  a.corners.forEach(([x, y], i) => (i ? sg.lineTo(x, y) : sg.moveTo(x, y)));
  sg.closePath();
  sg.stroke();
  sg.fillStyle = '#ff008c';
  sg.font = `bold ${Math.max(12, Math.round(Math.max(sw, sh) / 60))}px sans-serif`;
  ['TL', 'TR', 'BR', 'BL'].forEach((t, i) => sg.fillText(t, a.corners[i][0] + 6, a.corners[i][1] - 6));
  return { png: oc.toDataURL('image/png'), check: sc.toDataURL('image/png') };
}
