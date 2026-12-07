// Procedural, seamlessly tiling stained-glass textures.
//
// Each texture is a height field of the glass surface. Backlit glass mostly shows its surface
// through refraction: convex areas focus light (brighter), concave areas spread it (darker),
// and slopes catch a little specular sheen. We approximate that with:
//   brightness = 1 + caustic·(−∇²h) + directional·(∇h·light) + specular highlights
// applied to the glass's transmitted colour in linear light. Opalescent glass mixes in milky
// diffusion; wispy glass adds white opal streaks.
//
// generateTile() is pure (no DOM) so it can be tested in Node; tileURL()/swatchURL() wrap it
// with a canvas in the browser and cache the results.
import type { TextureId } from '../model/types.ts';

export interface GlassLook {
  hex: string;
  texture: TextureId;
  opacity?: number;
  textureScale?: number;
}

/** Physical size of one texture tile, inches. */
export const TILE_INCHES = 6;
/** Tile resolution in pixels (≈85 px per inch). */
export const TILE_PX = 512;

export const lookKey = (l: GlassLook) =>
  `${l.hex.toLowerCase()}|${l.texture}|${(l.opacity ?? 0).toFixed(2)}|${(l.textureScale ?? 1).toFixed(2)}`;

// ---------------- noise (all periodic over the tile) ----------------

function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Periodic gradient (Perlin) noise mapped to ~[0,1]; u,v in tile units; px,py = lattice cells across the tile. */
function vnoise(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px, y = v * py;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const g = (cx: number, cy: number, dx: number, dy: number) => {
    const a = hash2(mod(cx, px), mod(cy, py), seed) * 6.283185307;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };
  const n00 = g(ix, iy, fx, fy), n10 = g(ix + 1, iy, fx - 1, fy);
  const n01 = g(ix, iy + 1, fx, fy - 1), n11 = g(ix + 1, iy + 1, fx - 1, fy - 1);
  const sx = fade(fx), sy = fade(fy);
  const nx0 = n00 + (n10 - n00) * sx, nx1 = n01 + (n11 - n01) * sx;
  return 0.5 + (nx0 + (nx1 - nx0) * sy) * 0.95;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Fractal noise, periodic. Returns roughly [0,1]. */
function fbm(u: number, v: number, px: number, py: number, octaves: number, seed: number, gain = 0.5): number {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(u, v, px, py, seed + o * 17);
    norm += amp;
    amp *= gain;
    px *= 2; py *= 2;
  }
  return sum / norm;
}

/** Periodic Voronoi: distances to nearest (f1) and second (f2) feature points, in cell units, plus cell id. */
function voronoi(u: number, v: number, n: number, seed: number, jitter = 0.9): { f1: number; f2: number; id: number; dx: number; dy: number } {
  const x = u * n, y = v * n;
  const ix = Math.floor(x), iy = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0, dx = 0, dy = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = ix + i, cy = iy + j;
      const wx = mod(cx, n), wy = mod(cy, n);
      const px = cx + 0.5 + (hash2(wx, wy, seed) - 0.5) * jitter;
      const py = cy + 0.5 + (hash2(wx, wy, seed + 1) - 0.5) * jitter;
      const ddx = x - px, ddy = y - py;
      const d = Math.sqrt(ddx * ddx + ddy * ddy);
      if (d < f1) { f2 = f1; f1 = d; id = wx + wy * n; dx = ddx; dy = ddy; } else if (d < f2) f2 = d;
    }
  }
  return { f1, f2, id, dx, dy };
}

/** Inches covered by the tile currently being generated (set by generateTile). */
let curInches = TILE_INCHES;
/** Lattice cells across the tile for features of the given size (inches) and scale. */
const per = (inches: number, scale: number) => Math.max(1, Math.round(curInches / Math.max(0.05, inches * scale)));

// ---------------- height fields ----------------

interface Style {
  /** Refraction caustic strength (std of brightness change). */
  caustic: number;
  /** Directional shading strength. */
  dir: number;
  /** Specular highlight strength. */
  spec: number;
  /** Extra frosting (diffusion toward light). */
  frost?: number;
}

const STYLES: Record<TextureId, Style> = {
  smooth: { caustic: 0.012, dir: 0.02, spec: 0.05 },
  waterglass: { caustic: 0.2, dir: 0.11, spec: 0.2 },
  artique: { caustic: 0.09, dir: 0.06, spec: 0.1 },
  baroque: { caustic: 0.2, dir: 0.12, spec: 0.3 },
  'rough-rolled': { caustic: 0.14, dir: 0.08, spec: 0.2, frost: 0.06 },
  hammered: { caustic: 0.14, dir: 0.16, spec: 0.3 },
  seedy: { caustic: 0.06, dir: 0.05, spec: 0.25 },
  granite: { caustic: 0.12, dir: 0.1, spec: 0.15, frost: 0.1 },
  'glue-chip': { caustic: 0.13, dir: 0.08, spec: 0.25, frost: 0.18 },
  reeded: { caustic: 0.18, dir: 0.12, spec: 0.3 },
  krinkle: { caustic: 0.2, dir: 0.12, spec: 0.3, frost: 0.05 },
  ice: { caustic: 0.1, dir: 0.16, spec: 0.3, frost: 0.05 },
  rain: { caustic: 0.16, dir: 0.08, spec: 0.25, frost: 0.05 },
  satin: { caustic: 0.02, dir: 0.02, spec: 0.0, frost: 0.35 },
  opalescent: { caustic: 0.02, dir: 0.02, spec: 0.04 },
  wispy: { caustic: 0.02, dir: 0.02, spec: 0.06 },
};

function heightField(tex: TextureId, N: number, s: number, seed: number): Float32Array {
  const h = new Float32Array(N * N);
  // Seedy bubbles are stamped afterwards.
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      let z = 0;
      switch (tex) {
        case 'smooth':
        case 'opalescent':
        case 'wispy':
        case 'seedy':
          z = fbm(u, v, per(2, s), per(2.6, s), 3, seed);
          break;
        case 'satin':
          z = fbm(u, v, per(4, s), per(4, s), 2, seed) * 0.5 + vnoise(u, v, per(0.04, s), per(0.04, s), seed + 9) * 0.5;
          break;
        case 'waterglass': {
          const P = per(2.4, s);
          const wx = fbm(u, v, P, P, 2, seed + 3) - 0.5, wy = fbm(u, v, P, P, 2, seed + 5) - 0.5;
          z = fbm(u + wx * 0.3, v + wy * 0.3, per(1.3, s), per(1.1, s), 3, seed, 0.38);
          break;
        }
        case 'artique': {
          const P = per(3, s);
          const wx = fbm(u, v, P, P, 2, seed + 3) - 0.5;
          const streak = fbm(u + wx * 0.1, v, per(0.25, s), per(5, s), 3, seed);
          z = 0.7 * streak + 0.3 * fbm(u, v, per(2, s), per(2, s), 2, seed + 2);
          break;
        }
        case 'baroque': {
          const P = per(3, s);
          const wx = fbm(u, v, P, P, 2, seed + 3) - 0.5, wy = fbm(u, v, P, P, 2, seed + 5) - 0.5;
          const n = fbm(u + wx * 0.5, v + wy * 0.5, per(4, s), per(4, s), 2, seed);
          z = 0.5 + 0.5 * Math.sin(n * 2 * Math.PI * 7);
          break;
        }
        case 'rough-rolled': {
          const n = fbm(u, v, per(0.9, s), per(0.9, s), 4, seed, 0.55);
          z = n + 0.3 * (1 - Math.abs(2 * fbm(u, v, per(0.5, s), per(0.5, s), 2, seed + 7) - 1));
          break;
        }
        case 'hammered': {
          const vo = voronoi(u, v, per(0.55, s), seed);
          z = Math.sqrt(Math.max(0, 1 - vo.f1 * vo.f1)) + 0.15 * fbm(u, v, per(1, s), per(1, s), 2, seed + 4);
          break;
        }
        case 'granite': {
          const vo = voronoi(u, v, per(0.13, s), seed);
          z = 0.6 * Math.sqrt(Math.max(0, 1 - vo.f1 * vo.f1)) + 0.4 * fbm(u, v, per(0.25, s), per(0.25, s), 3, seed + 4);
          break;
        }
        case 'glue-chip': {
          const P = per(1.5, s);
          const wx = fbm(u, v, P, P, 2, seed + 3) - 0.5, wy = fbm(u, v, P, P, 2, seed + 5) - 0.5;
          const a = voronoi(u + wx * 0.08, v + wy * 0.08, per(0.9, s), seed);
          const b = voronoi(u + wy * 0.05, v + wx * 0.05, per(0.35, s), seed + 11);
          const ea = Math.min(1, (a.f2 - a.f1) * 6), eb = Math.min(1, (b.f2 - b.f1) * 5);
          z = 0.6 * ea + 0.4 * eb + 0.25 * vnoise(u, v, per(0.05, s), per(0.05, s), seed + 2);
          break;
        }
        case 'reeded': {
          const P = per(0.45, s);
          z = Math.sqrt(Math.abs(Math.sin(Math.PI * (u * P + 0.37)))) + 0.05 * fbm(u, v, per(3, s), per(3, s), 2, seed);
          break;
        }
        case 'krinkle': {
          const P = per(1.2, s);
          const wx = fbm(u, v, P, P, 2, seed + 3) - 0.5, wy = fbm(u, v, P, P, 2, seed + 5) - 0.5;
          const n = fbm(u + wx * 0.15, v + wy * 0.15, per(0.3, s), per(0.3, s), 3, seed);
          z = 1 - Math.abs(2 * n - 1);
          break;
        }
        case 'ice': {
          const vo = voronoi(u, v, per(0.45, s), seed, 1);
          const ax = hash2(vo.id, 1, seed + 21) - 0.5, ay = hash2(vo.id, 2, seed + 21) - 0.5;
          z = (ax * vo.dx + ay * vo.dy) * 1.6 - vo.f1 * 0.3;
          break;
        }
        case 'rain': {
          const n = fbm(u, v, per(0.18, s), per(2.2, s), 3, seed);
          z = 1 - Math.abs(2 * n - 1);
          break;
        }
      }
      h[y * N + x] = z;
    }
  }
  if (tex === 'seedy') stampBubbles(h, N, s, seed, 0.022, 0.07, 26);
  if (tex === 'artique') stampBubbles(h, N, s, seed + 1, 0.008, 0.02, 0.6);
  return h;
}

/** Add small lens-shaped bumps (trapped bubbles). Density per square inch. */
function stampBubbles(h: Float32Array, N: number, s: number, seed: number, rMin: number, rMax: number, perSqIn: number) {
  const ppi = N / curInches;
  const count = Math.max(1, Math.round(perSqIn * curInches * curInches / Math.max(0.3, s)));
  let amp = 0;
  for (let i = 0; i < h.length; i += 97) amp = Math.max(amp, Math.abs(h[i]));
  amp = Math.max(amp, 0.2);
  for (let i = 0; i < count; i++) {
    const cx = hash2(i, 3, seed) * N, cy = hash2(i, 4, seed) * N;
    const elong = 1 + hash2(i, 6, seed) * 1.5; // bubbles stretch along the draw direction
    const r = (rMin + (rMax - rMin) * Math.pow(hash2(i, 5, seed), 2)) * ppi * Math.max(0.5, s);
    const ry = r * elong;
    for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        const q = (dx / r) ** 2 + (dy / ry) ** 2;
        if (q >= 1) continue;
        const x = mod(Math.round(cx + dx), N), y = mod(Math.round(cy + dy), N);
        h[y * N + x] -= amp * 0.9 * Math.sqrt(1 - q);
      }
    }
  }
}

// ---------------- colour ----------------

const toLin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toSrgb = (c: number) => {
  c = Math.max(0, Math.min(1, c));
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
};

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Generate an RGBA tile. Pure function (no DOM).
 * @param N pixel size (square). The tile always covers TILE_INCHES×TILE_INCHES unless `inches` given.
 */
export function generateTile(look: GlassLook, N = TILE_PX, seed = 7, inches = TILE_INCHES): Uint8ClampedArray {
  const tex = look.texture in STYLES ? look.texture : 'smooth';
  const st = STYLES[tex];
  curInches = inches;
  const s = look.textureScale ?? 1;
  const h = heightField(tex, N, s, seed);

  // Derivatives (wrapping) and their spread, for normalisation.
  const lap = new Float32Array(N * N), dirv = new Float32Array(N * N);
  let lapSq = 0, dirSq = 0;
  const L = [-0.55, -0.83]; // light leaning from the top-left
  for (let y = 0; y < N; y++) {
    const yu = mod(y - 1, N) * N, yd = mod(y + 1, N) * N, yc = y * N;
    for (let x = 0; x < N; x++) {
      const xl = mod(x - 1, N), xr = mod(x + 1, N);
      const c = h[yc + x];
      const l = h[yc + xl] + h[yc + xr] + h[yu + x] + h[yd + x] - 4 * c;
      const gx = (h[yc + xr] - h[yc + xl]) / 2, gy = (h[yd + x] - h[yu + x]) / 2;
      lap[yc + x] = l;
      dirv[yc + x] = gx * L[0] + gy * L[1];
      lapSq += l * l; dirSq += dirv[yc + x] ** 2;
    }
  }
  const lapStd = Math.sqrt(lapSq / (N * N)) || 1, dirStd = Math.sqrt(dirSq / (N * N)) || 1;

  const base = hexToRgb(look.hex).map(toLin) as [number, number, number];
  const opacity = Math.max(0, Math.min(1, look.opacity ?? 0));
  const lum = 0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2];
  // Milky colour for opal: a lighter, softer version of the base.
  const milk = base.map((c) => 0.55 * c + 0.45 * Math.max(lum, 0.6)) as [number, number, number];
  const surfaceDamp = 1 - 0.75 * opacity;

  const out = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const u = x / N;
      const caustic = Math.max(-2.5, Math.min(2.5, -lap[i] / lapStd));
      const d = Math.max(-2.5, Math.min(2.5, dirv[i] / dirStd));
      let m = 1 + (st.caustic * caustic + st.dir * d) * surfaceDamp;
      // Specular glints where the surface tilts toward the viewer's light.
      const spec = st.spec * surfaceDamp * Math.max(0, d - 1.3) ** 2;

      let r = base[0], g = base[1], b = base[2];
      if (tex === 'opalescent' || opacity > 0.4) {
        const density = fbm(u, v, per(2.5, 1), per(4, 1), 3, seed + 31);
        const k = opacity * (0.75 + 0.5 * (density - 0.5));
        r = r + (milk[0] - r) * k; g = g + (milk[1] - g) * k; b = b + (milk[2] - b) * k;
      }
      if (tex === 'wispy') {
        const P = per(2.5, 1);
        const wx = fbm(u, v, P, P, 2, seed + 41) - 0.5;
        const w = fbm(u + wx * 0.4, v, per(0.6, 1), per(5, 1), 3, seed + 43);
        const k = Math.max(0, Math.min(1, (w - 0.48) * 4)) * Math.max(0.5, opacity + 0.3);
        const white = 0.92;
        r = r + (white - r) * k; g = g + (white - g) * k; b = b + (white - b) * k;
      }
      if (st.frost) m = m * (1 - st.frost) + st.frost * 1.1;

      out[i * 4] = toSrgb(r * m + spec);
      out[i * 4 + 1] = toSrgb(g * m + spec);
      out[i * 4 + 2] = toSrgb(b * m + spec);
      out[i * 4 + 3] = 255;
    }
  }
  return out;
}

// ---------------- browser wrappers (cached) ----------------

const tileCache = new Map<string, string>();
const swatchCache = new Map<string, string>();

function toDataURL(px: Uint8ClampedArray, N: number, backlight = false): string {
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext('2d')!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(px), N, N), 0, 0);
  if (backlight) {
    // Composite over a daylight gradient, as if held up to a window.
    const tmp = document.createElement('canvas');
    tmp.width = tmp.height = N;
    const t = tmp.getContext('2d')!;
    const g = t.createLinearGradient(0, 0, N * 0.4, N);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#dfe7ec');
    t.fillStyle = g;
    t.fillRect(0, 0, N, N);
    t.globalCompositeOperation = 'multiply';
    t.drawImage(cv, 0, 0);
    return tmp.toDataURL('image/png');
  }
  return cv.toDataURL('image/png');
}

/** Data URL of a full-resolution tiling texture (TILE_INCHES square). */
export function tileURL(look: GlassLook): string {
  const key = lookKey(look);
  let url = tileCache.get(key);
  if (!url) {
    url = toDataURL(generateTile(look, TILE_PX), TILE_PX);
    tileCache.set(key, url);
  }
  return url;
}

/** Small backlit swatch image for palette UI. `inches` = how much glass the swatch shows. */
export function swatchURL(look: GlassLook, px = 96, inches = 2.5): string {
  const key = lookKey(look) + `|${px}|${inches}`;
  let url = swatchCache.get(key);
  if (!url) {
    url = toDataURL(generateTile(look, px, 7, inches), px, true);
    swatchCache.set(key, url);
  }
  return url;
}

// ---------------- door wood (mahogany), for the realistic backdrop ----------------

/** RGBA pixels of a tiling vertical-grain mahogany texture (w×h px covering 12"×24"). */
export function generateWood(w = 192, h = 384, seed = 3): Uint8ClampedArray {
  curInches = 12;
  const out = new Uint8ClampedArray(w * h * 4);
  const dark = [84, 34, 18], light = [128, 58, 32];
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const warp = fbm(u, v, 3, 2, 2, seed + 5) - 0.5;
      // Long vertical streaks + a ribbon figure.
      const grain = fbm(u + warp * 0.08, v, 40, 2, 3, seed);
      const ribbon = 0.5 + 0.5 * Math.sin((u + warp * 0.05) * Math.PI * 2 * 6);
      const t = Math.max(0, Math.min(1, 0.55 * grain + 0.3 * ribbon + 0.15 * fbm(u, v, 8, 4, 2, seed + 9)));
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) out[i + c] = dark[c] + (light[c] - dark[c]) * t;
      out[i + 3] = 255;
    }
  }
  return out;
}

let woodCache = '';
export function woodURL(): string {
  if (!woodCache) {
    const w = 192, h = 384;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    cv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(generateWood(w, h)), w, h), 0, 0);
    woodCache = cv.toDataURL('image/png');
  }
  return woodCache;
}
