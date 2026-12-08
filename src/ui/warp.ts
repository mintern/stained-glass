// Perspective-correct a quadrilateral of an image into a rectangle (the browser half of
// tools/rectify.ts, used by the Reference → Align corners dialog).
export type Pt = [number, number];

export type Fit = 'stretch' | 'contain';

/** Homography taking the four `from` points to the four `to` points: returns [h0..h7] (h8 = 1). */
export function homography(from: Pt[], to: Pt[]): number[] {
  const A: number[][] = [], b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i], [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let i = 0; i < 8; i++) {
    let p = i;
    for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = 0; r < 8; r++) {
      if (r === i) continue;
      const f = A[r][i] / A[i][i];
      for (let c = i; c < 8; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  return b.map((x, i) => x / A[i][i]);
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Height/width of the quad (TL, TR, BR, BL), averaging opposite sides: fine for a near-frontal view. */
export function quadAspect(c: Pt[]): number {
  const w = (dist(c[0], c[1]) + dist(c[3], c[2])) / 2, h = (dist(c[0], c[3]) + dist(c[1], c[2])) / 2;
  return w > 0 ? h / w : 1;
}

/** Is the quad convex and in clockwise (TL, TR, BR, BL) order? Anything else warps into nonsense. */
export function quadOk(c: Pt[]): boolean {
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4], d = c[(i + 2) % 4];
    const cross = (b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]);
    if (cross <= 0) return false; // y points down, so clockwise turns are positive
  }
  return true;
}

export interface WarpOpts {
  corners: Pt[];
  /** Output size in pixels (the opening's proportions). */
  W: number; H: number;
  fit: Fit;
  /** For fit 'contain': where the reference sits in the spare room, 0 = top/left, 0.5 = centre, 1 = bottom/right. */
  position: number;
}

/**
 * Where the reference sits in the output: the full W×H for 'stretch'; for 'contain', the largest
 * rectangle with the quad's own proportions that fits inside it, placed by `position`.
 */
export function placement(o: WarpOpts, frameAspect = o.H / o.W) {
  let dw = o.W, dh = o.H, ox = 0, oy = 0;
  if (o.fit === 'contain') {
    const ref = quadAspect(o.corners);
    if (ref > frameAspect) { dw = o.H / ref; ox = (o.W - dw) * o.position; }
    else { dh = o.W * ref; oy = (o.H - dh) * o.position; }
  }
  return { dw, dh, ox, oy };
}

/** Warp `src` (the source's pixels) so the quad fills its placement in a W×H image (the rest is transparent); bilinear sampling. */
export function warp(src: ImageData, o: WarpOpts): ImageData {
  const { width: sw, height: sh, data: sd } = src;
  const { dw, dh, ox, oy } = placement(o);
  const h = homography([[ox, oy], [ox + dw, oy], [ox + dw, oy + dh], [ox, oy + dh]], o.corners);
  const out = new ImageData(o.W, o.H);
  const od = out.data;
  const x0r = Math.max(0, Math.floor(ox)), x1r = Math.min(o.W, Math.ceil(ox + dw));
  const y0r = Math.max(0, Math.floor(oy)), y1r = Math.min(o.H, Math.ceil(oy + dh));
  for (let y = y0r; y < y1r; y++) {
    const Y = y + 0.5;
    for (let x = x0r; x < x1r; x++) {
      const X = x + 0.5;
      const w = h[6] * X + h[7] * Y + 1;
      const u = (h[0] * X + h[1] * Y + h[2]) / w - 0.5, v = (h[3] * X + h[4] * Y + h[5]) / w - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(u))), y0 = Math.max(0, Math.min(sh - 1, Math.floor(v)));
      const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
      const fx = Math.max(0, Math.min(1, u - x0)), fy = Math.max(0, Math.min(1, v - y0));
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      const o4 = (y * o.W + x) * 4;
      for (let k = 0; k < 4; k++) {
        od[o4 + k] = (sd[i00 + k] * (1 - fx) + sd[i10 + k] * fx) * (1 - fy) + (sd[i01 + k] * (1 - fx) + sd[i11 + k] * fx) * fy;
      }
    }
  }
  return out;
}
