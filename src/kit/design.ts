// Design kit: build a design file from Paths, with glass looked up in the catalogue and panes
// coloured by *rules* ("the pieces between band b2 and band b3") instead of hand-placed points.
//
//   const d = new Design({ name: 'Sweep' });
//   const bands = family(turtle([4, -0.5], 85).turn(-30, 60).path().toEdges(d.frame), [2, 3.5, 1.2]);
//   bands.forEach((b, i) => d.add(`b${i}`, b));
//   d.glass('ruby', 'Ruby Red Artique');   d.slot(2, 'ruby');
//   d.paint(2, { between: ['b1', 'b2'] });
//   export default d;                        // or write d.toJSON()
import type { Caming, DesignDoc, GlassColor, PaneHint, Stroke, TextureId, Vec } from '../model/types.ts';
import { buildArrangement, type Pane } from '../model/arrangement.ts';
import { nearestOnStroke, pointInPolygon, flattenStroke } from '../model/bezier.ts';
import { FRAME_ID, normalizeDoc } from '../model/doc.ts';
import {
  STANDARD, OCEANSIDE_PRESETS, FAMILIES, TEXTURES, colorFromPreset, mixPreset, presetById, presetAvailability, type GlassPreset,
} from '../data/glass-catalog.ts';
import { KitError, Path, frameRect } from './geom.ts';

export const DEFAULT_FRAME = { width: 25.875, height: 55.938 };

/** A piece of glass, as seen by paint rules. */
export interface PaneInfo {
  index: number;
  /** A point well inside the piece. */
  center: Vec;
  area: number;
  /** Ids of the strokes that bound it ("frame" for the edge of the opening). */
  strokes: string[];
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/**
 * Which pieces a paint rule applies to:
 * - `[x, y]`: the piece containing this point;
 * - `{ between: ['a', 'b'] }`: pieces bounded by both stroke a and stroke b (a band between two lines);
 * - `{ touches: 'a' }` or `{ touches: ['a', 'b'] }`: pieces bounded by any of these strokes;
 * - `{ inside: 'drop' }`: pieces inside a closed stroke (circle, teardrop);
 * - a function `(pane) => boolean`, for anything else (e.g. `p => p.center[1] > 40`).
 * Combine with `{ and: [...] }` / `{ not: sel }`.
 */
export type PaneSelector =
  | Vec
  | { between: [string, string] }
  | { touches: string | string[] }
  | { inside: string }
  | { and: PaneSelector[] }
  | { not: PaneSelector }
  | ((p: PaneInfo) => boolean);

export type GlassQuery = string | { family: string; texture: TextureId; textureScale?: number } | (Partial<GlassColor> & { hex: string; name: string });

interface Rule { slots: number[]; sel: PaneSelector; along?: Path }

export class Design {
  name: string;
  notes: string;
  readonly frame: { width: number; height: number };
  caming: Caming;
  readonly strokes: Stroke[] = [];
  readonly colors: GlassColor[] = [];
  readonly slots: { id: number; color: string }[] = [];
  /** Slot for pieces no rule matches. */
  background: number;
  /** Glass that isn't in the standard selection (confirm with the fabricator). */
  readonly nonStandard: string[] = [];
  private rules: Rule[] = [];
  private paths = new Map<string, Path>();
  private cache: { panes: PaneInfo[]; raw: Pane[] } | null = null;

  constructor(opts: { name: string; notes?: string; frame?: { width: number; height: number }; caming?: Partial<Caming>; background?: number }) {
    this.name = opts.name;
    this.notes = opts.notes ?? '';
    this.frame = opts.frame ?? { ...DEFAULT_FRAME };
    this.caming = { width: 0.21875, profile: 'round', finish: 'black-patina', ...opts.caming };
    this.background = opts.background ?? 1;
  }

  /** The opening's outline as a closed path. */
  get rect(): Path { return frameRect(this.frame); }

  /**
   * Add a lead line. Open lines whose ends land on an earlier line (or on the frame edge) are
   * attached to it, so they stay glued when someone drags that line in the editor.
   * Returns the path, for chaining.
   */
  add(id: string, path: Path, opts: { width?: number } = {}): Path {
    if (this.paths.has(id) || id === FRAME_ID) throw new KitError(`duplicate stroke id "${id}"`);
    const s: Stroke = { id, anchors: path.toAnchors() };
    if (path.closed) s.closed = true;
    if (opts.width) s.width = opts.width;
    if (!path.closed) {
      const a = this.attachFor(path.start), b = this.attachFor(path.end);
      if (a) s.start = a;
      if (b) s.end = b;
    }
    this.strokes.push(s);
    this.paths.set(id, path);
    this.cache = null;
    return path;
  }

  /** Add several lines as `${prefix}0`, `${prefix}1`, …; returns their ids. */
  addAll(prefix: string, paths: Path[]): string[] {
    return paths.map((p, i) => { this.add(`${prefix}${i}`, p); return `${prefix}${i}`; });
  }

  /** The Path added under an id. */
  path(id: string): Path {
    const p = this.paths.get(id);
    if (!p) throw new KitError(`no stroke "${id}"`);
    return p;
  }

  private attachFor(p: Vec): Stroke['start'] {
    const { width: W, height: H } = this.frame, tol = 0.02;
    if (p[0] < -tol || p[1] < -tol || p[0] > W + tol || p[1] > H + tol) return undefined; // overshoots: clipped by the frame
    if (Math.min(Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[0] - W), Math.abs(p[1] - H)) < tol) return { to: FRAME_ID };
    let best: { id: string; T: number; d: number } | null = null;
    for (const s of this.strokes) {
      const n = nearestOnStroke(s, p);
      if (n.d < tol && (!best || n.d < best.d)) best = { id: s.id, T: n.T, d: n.d };
    }
    return best ? { to: best.id, t: Math.round(best.T * 1e5) / 1e5 } : undefined;
  }

  /**
   * Add a glass to the palette. `query` is a catalogue name ("Ruby Red Artique"), an Oceanside code
   * ("152A"), a catalogue id ("mix:pale-blue:artique"), `{ family, texture }`, or a custom colour
   * `{ name, hex, texture }`. Unknown names throw with suggestions.
   */
  glass(id: string, query: GlassQuery): this {
    if (this.colors.some((c) => c.id === id)) throw new KitError(`duplicate colour id "${id}"`);
    const c = resolveGlass(id, query);
    const preset = c.glass ? presetById(c.glass) : undefined;
    if (!preset || presetAvailability(preset) !== 'standard') this.nonStandard.push(c.name);
    this.colors.push(c);
    return this;
  }

  /** Point palette slot `n` at colour `colorId`. */
  slot(n: number, colorId: string): this {
    if (!this.colors.some((c) => c.id === colorId)) throw new KitError(`slot ${n}: unknown colour "${colorId}" (add it with glass() first)`);
    const i = this.slots.findIndex((s) => s.id === n);
    if (i >= 0) this.slots[i] = { id: n, color: colorId };
    else this.slots.push({ id: n, color: colorId });
    return this;
  }

  /** Paint the selected pieces with `slot`. Later rules win over earlier ones. */
  paint(slot: number, ...sels: PaneSelector[]): this {
    for (const sel of sels) this.rules.push({ slots: [slot], sel });
    return this;
  }

  /**
   * Paint the selected pieces with a repeating sequence of slots, in order along `along`
   * (e.g. alternate two blues down a long band). Pieces are ordered by where their centre
   * projects onto `along`.
   */
  paintSeq(slots: number[], sel: PaneSelector, along: Path): this {
    this.rules.push({ slots, sel, along });
    return this;
  }

  /** The pieces the current lines make. */
  panes(): PaneInfo[] { return this.arrange().panes; }

  private arrange() {
    if (this.cache) return this.cache;
    const doc = this.baseDoc();
    const arr = buildArrangement(normalizeDoc(doc));
    const panes = arr.panes.map((p) => ({ index: p.index, center: p.interior, area: p.area, strokes: p.strokes, bbox: p.bbox }));
    this.cache = { panes, raw: arr.panes };
    return this.cache;
  }

  private matches(sel: PaneSelector, p: PaneInfo): boolean {
    if (typeof sel === 'function') return sel(p);
    if (Array.isArray(sel)) return pointInPolygon(sel, this.arrange().raw[p.index].outer);
    if ('between' in sel) return sel.between.every((id) => this.known(id) && p.strokes.includes(id));
    if ('touches' in sel) return [sel.touches].flat().some((id) => this.known(id) && p.strokes.includes(id));
    if ('inside' in sel) {
      const s = this.strokes.find((x) => x.id === sel.inside);
      if (!s?.closed) throw new KitError(`inside: "${sel.inside}" is not a closed stroke`);
      return pointInPolygon(p.center, flattenStroke(s).pts);
    }
    if ('and' in sel) return sel.and.every((x) => this.matches(x, p));
    if ('not' in sel) return !this.matches(sel.not, p);
    throw new KitError(`unknown selector ${JSON.stringify(sel)}`);
  }

  private known(id: string) {
    if (id !== FRAME_ID && !this.paths.has(id)) throw new KitError(`paint rule names unknown stroke "${id}"`);
    return true;
  }

  /** Slot per pane after applying the rules (later rules win). Rules that match nothing throw. */
  assignments(): number[] {
    const panes = this.panes();
    const out = panes.map(() => this.background);
    this.rules.forEach((r, ri) => {
      let hit = panes.filter((p) => this.matches(r.sel, p));
      if (!hit.length) throw new KitError(`paint rule #${ri + 1} (${describe(r.sel)}) matches no piece`);
      if (r.along) {
        const along = r.along;
        const key = (p: PaneInfo) => nearestDist(along, p.center);
        hit = [...hit].sort((a, b) => key(a) - key(b));
      }
      hit.forEach((p, i) => { out[p.index] = r.slots[i % r.slots.length]; });
    });
    return out;
  }

  private baseDoc(): DesignDoc {
    return {
      format: 'stained-glass-design/1', name: this.name, notes: this.notes || undefined,
      frame: this.frame, caming: this.caming, strokes: this.strokes,
      colors: this.colors, slots: [...this.slots].sort((a, b) => a.id - b.id), panes: [],
    };
  }

  /** The finished design document: one pane hint per piece. */
  toDoc(): DesignDoc {
    for (const s of new Set([this.background, ...this.rules.flatMap((r) => r.slots)])) {
      if (!this.slots.some((x) => x.id === s)) throw new KitError(`slot ${s} is used but not defined (call slot(${s}, colourId))`);
    }
    const slots = this.assignments();
    const panes: PaneHint[] = this.panes().map((p, i) => ({ at: [r3(p.center[0]), r3(p.center[1])], slot: slots[i], area: r3(p.area) }));
    return { ...this.baseDoc(), panes };
  }

  toJSON(): string { return JSON.stringify(this.toDoc(), null, 1); }
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

function nearestDist(path: Path, p: Vec): number {
  let best = Infinity, bestD = 0;
  const n = Math.max(20, Math.ceil(path.length / 0.25));
  for (let i = 0; i <= n; i++) {
    const q = path.at(i / n).p, d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < best) { best = d; bestD = i / n; }
  }
  return bestD;
}

function describe(sel: PaneSelector): string {
  return typeof sel === 'function' ? 'function' : JSON.stringify(sel);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Resolve a glass query against the catalogue. */
export function resolveGlass(id: string, q: GlassQuery): GlassColor {
  if (typeof q === 'object' && 'hex' in q) {
    return { id, name: q.name, hex: q.hex, texture: q.texture ?? 'smooth', ...(q.opacity !== undefined ? { opacity: q.opacity } : {}), ...(q.glass ? { glass: q.glass } : {}) };
  }
  let preset: GlassPreset | undefined;
  if (typeof q === 'object') {
    if (!FAMILIES.some((f) => f.id === q.family)) throw new KitError(`unknown glass family "${q.family}". Families: ${FAMILIES.map((f) => f.id).join(', ')}`);
    if (!TEXTURES.some((t) => t.id === q.texture)) throw new KitError(`unknown texture "${q.texture}". Textures: ${TEXTURES.map((t) => t.id).join(', ')}`);
    preset = mixPreset(q.family, q.texture);
    if (q.textureScale) preset = { ...preset, textureScale: q.textureScale };
  } else {
    const n = norm(q);
    // Standard selection first, then Oceanside's line (e.g. "Medium Amber Artique", "110-8A").
    const named = [...STANDARD, ...OCEANSIDE_PRESETS];
    preset = named.find((p) => norm(p.name) === n)
      ?? presetById(q)
      ?? named.find((p) => p.code && norm(p.code) === n);
    if (!preset) {
      const words = n.split(' ');
      const close = [...new Set(named.filter((p) => words.some((w) => w.length > 2 && norm(p.name).includes(w))).map((p) => p.name))];
      throw new KitError(`no glass named "${q}".${close.length ? ` Did you mean: ${close.slice(0, 8).join('; ')}?` : ''} Or use { family, texture } for a non-standard combination.`);
    }
  }
  return colorFromPreset(preset, id);
}
