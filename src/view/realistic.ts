// Realistic ("looks like actual stained glass") rendering.
//
// Light model: the backdrop layer is the daylight behind the door; the panes layer is
// composited with `mix-blend-mode: multiply` (see css/palette.css), so each pane filters the
// light behind it the way transmitted light through coloured glass does. Pane fills are cached
// procedural texture tiles (glass-textures.ts) used as SVG <pattern>s.
//
// The backdrop is the hook for the future photo simulation: replace the sky gradient with a
// photo of the view behind the door (and adjust brightness for time of day).
import type { DesignDoc, GlassColor } from '../model/types.ts';
import type { Layers } from './canvas.ts';
import { store } from '../app/store.ts';
import { strokePathD } from '../model/bezier.ts';
import { frameStroke } from '../model/doc.ts';
import { finishById } from '../data/caming.ts';
import { lookKey, tileURL, TILE_INCHES, woodURL } from './glass-textures.ts';

export interface RealisticRenderer {
  /** Called once per render before panes are drawn: build/refresh <defs>, backdrop. */
  prepare(layers: Layers, doc: DesignDoc): void;
  /** SVG fill value for a pane of this colour (e.g. "url(#glass-c1)"). paneIndex lets textures vary per pane. */
  fill(color: GlassColor, paneIndex: number): string;
  /** After panes are drawn: optional extra effects (inner shadows, etc.). */
  decoratePanes(layers: Layers, doc: DesignDoc): void;
  /** Draw the came. `basePaths` is SVG markup of one <path class="came"> per stroke (+ frame). */
  drawCame(layers: Layers, doc: DesignDoc, basePaths: string): void;
}

const NS = 'http://www.w3.org/2000/svg';
const VARIANTS = 4;
/** Pattern ids by look key. */
const patternIds = new Map<string, string>();
let patternGroup: SVGGElement | null = null;
let backdropKey = '';

/** Door around the glass opening (36"×80" door, opening 5" from the left, 5 15/16" from the top). */
const DOOR = { left: 5, top: 5 + 15 / 16, width: 36, height: 80 };

function ensurePatterns(layers: Layers, doc: DesignDoc) {
  if (!patternGroup || !patternGroup.isConnected) {
    patternGroup = document.createElementNS(NS, 'g');
    patternGroup.setAttribute('class', 'glass-patterns');
    layers.defs.appendChild(patternGroup);
    patternIds.clear();
  }
  for (const c of doc.colors) {
    const key = lookKey(c);
    if (patternIds.has(key)) continue;
    const id = `glass-${patternIds.size}`;
    const url = tileURL(c);
    let html = '';
    for (let v = 0; v < VARIANTS; v++) {
      // Shift each variant so neighbouring panes of the same glass don't line up.
      const ox = (v * 2.37) % TILE_INCHES, oy = (v * 3.91) % TILE_INCHES;
      html += `<pattern id="${id}-${v}" patternUnits="userSpaceOnUse" width="${TILE_INCHES}" height="${TILE_INCHES}" patternTransform="translate(${ox} ${oy})">` +
        `<image href="${url}" width="${TILE_INCHES}" height="${TILE_INCHES}" preserveAspectRatio="none"/></pattern>`;
    }
    patternGroup.insertAdjacentHTML('beforeend', html);
    patternIds.set(key, id);
  }
}

function drawBackdrop(layers: Layers, doc: DesignDoc) {
  const { width: W, height: H } = doc.frame;
  const key = `${W}x${H}`;
  if (backdropKey === key && layers.backdrop.childElementCount) return;
  backdropKey = key;
  const d = { x: -DOOR.left, y: -DOOR.top, w: DOOR.width, h: DOOR.height };
  const stop = 0.75; // glass stop moulding width
  layers.backdrop.innerHTML = `
    <defs>
      <linearGradient id="rl-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fbfdff"/>
        <stop offset="0.45" stop-color="#eef4f8"/>
        <stop offset="0.75" stop-color="#e4eae6"/>
        <stop offset="1" stop-color="#d3d9cd"/>
      </linearGradient>
      <radialGradient id="rl-sun" cx="0.78" cy="0.18" r="0.7">
        <stop offset="0" stop-color="#fff9ea" stop-opacity="0.95"/>
        <stop offset="1" stop-color="#fff9ea" stop-opacity="0"/>
      </radialGradient>
      <pattern id="rl-wood" patternUnits="userSpaceOnUse" width="12" height="24">
        <image href="${woodURL()}" width="12" height="24" preserveAspectRatio="none"/>
      </pattern>
      <linearGradient id="rl-door-shade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#000" stop-opacity="0.25"/>
        <stop offset="0.5" stop-color="#000" stop-opacity="0"/>
        <stop offset="1" stop-color="#000" stop-opacity="0.3"/>
      </linearGradient>
    </defs>
    <rect class="rl-door" x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}" fill="url(#rl-wood)"/>
    <rect x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}" fill="url(#rl-door-shade)"/>
    <rect x="${-stop}" y="${-stop}" width="${W + 2 * stop}" height="${H + 2 * stop}" fill="none" stroke="#2c140b" stroke-opacity="0.55" stroke-width="${stop}"/>
    <rect x="${-stop / 2}" y="${-stop / 2}" width="${W + stop}" height="${H + stop}" fill="none" stroke="#8a4a2e" stroke-opacity="0.5" stroke-width="0.12"/>
    <rect class="rl-light" x="0" y="0" width="${W}" height="${H}" fill="url(#rl-sky)"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#rl-sun)"/>`;
}

export const realistic: RealisticRenderer = {
  prepare(layers, doc) {
    ensurePatterns(layers, doc);
    drawBackdrop(layers, doc);
  },

  fill(color, paneIndex) {
    const id = patternIds.get(lookKey(color));
    return id ? `url(#${id}-${paneIndex % VARIANTS})` : color.hex;
  },

  decoratePanes(layers, doc) {
    // Soft shading where glass meets came: light is partially blocked/refracted at the edges.
    const w = doc.caming.width;
    const paths = [frameStroke(doc), ...doc.strokes].map((s) => strokePathD(s)).join(' ');
    layers.panes.insertAdjacentHTML('beforeend',
      `<g class="glass-shade" clip-path="url(#rl-clip)" fill="none" stroke="#000" stroke-linejoin="round" stroke-linecap="round" pointer-events="none">` +
      `<clipPath id="rl-clip"><rect x="0" y="0" width="${doc.frame.width}" height="${doc.frame.height}"/></clipPath>` +
      `<path d="${paths}" stroke-width="${w * 5}" stroke-opacity="0.06"/>` +
      `<path d="${paths}" stroke-width="${w * 2.8}" stroke-opacity="0.08"/>` +
      `<path d="${paths}" stroke-width="${w * 1.6}" stroke-opacity="0.12"/></g>`);
  },

  drawCame(layers, doc) {
    const f = finishById(doc.caming.finish);
    const round = doc.caming.profile === 'round';
    const W = doc.frame.width, H = doc.frame.height;
    // Group stroke paths by width so each pass is one <path>.
    const byWidth = new Map<number, string[]>();
    for (const s of doc.strokes) {
      const w = s.width ?? doc.caming.width;
      const arr = byWidth.get(w) ?? [];
      arr.push(strokePathD(s));
      byWidth.set(w, arr);
    }
    let html = `<clipPath id="rl-came-clip"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath>` +
      `<radialGradient id="rl-solder" cx="0.38" cy="0.35" r="0.7"><stop offset="0" stop-color="${f.highlight}"/>` +
      `<stop offset="0.45" stop-color="${f.solder}"/><stop offset="1" stop-color="${f.shade}"/></radialGradient>` +
      `<g clip-path="url(#rl-came-clip)" fill="none" stroke-linecap="round" stroke-linejoin="round">`;
    const passes = (d: string, w: number) => {
      let p = `<path d="${d}" stroke="${f.shade}" stroke-width="${w}"/>` +
        `<path d="${d}" stroke="${f.base}" stroke-width="${w * 0.78}"/>`;
      if (round) {
        p += `<path d="${d}" stroke="${f.highlight}" stroke-opacity="0.55" stroke-width="${w * 0.3}"/>` +
          `<path d="${d}" stroke="#fff" stroke-opacity="0.35" stroke-width="${w * 0.08}"/>`;
      } else {
        p += `<path d="${d}" stroke="${f.highlight}" stroke-opacity="0.22" stroke-width="${w * 0.62}"/>` +
          `<path d="${d}" stroke="${f.shade}" stroke-opacity="0.5" stroke-width="${w * 0.05}"/>`;
      }
      return p;
    };
    for (const [w, ds] of byWidth) html += passes(ds.join(' '), w);
    // Solder joints where three or more leads meet.
    const r = doc.caming.width * 0.62;
    for (const j of store.arrangement.junctions) {
      if (j.degree < 3) continue;
      html += `<circle cx="${j.p[0]}" cy="${j.p[1]}" r="${r}" fill="url(#rl-solder)"/>`;
    }
    html += '</g>';
    // Perimeter U-channel: twice the came width, flat.
    const fd = strokePathD(frameStroke(doc));
    const fw = doc.caming.width * 2;
    html += `<path d="${fd}" fill="none" stroke="${f.shade}" stroke-width="${fw}"/>` +
      `<path d="${fd}" fill="none" stroke="${f.base}" stroke-width="${fw * 0.8}"/>` +
      `<path d="${fd}" fill="none" stroke="${f.highlight}" stroke-opacity="0.25" stroke-width="${fw * 0.35}"/>`;
    layers.came.innerHTML = html;
  },
};
