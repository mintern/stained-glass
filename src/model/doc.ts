// Document creation, validation/normalisation, and attachment resolution.
import type { DesignDoc, Stroke, Vec, GlassColor, Slot } from './types.ts';
import { evalStroke, nearestOnStroke, segmentCount } from './bezier.ts';
import { refreshFromCatalog, colorFromPreset, presetById } from '../data/glass-catalog.ts';

export const FORMAT = 'stained-glass-design/1' as const;
export const FRAME_ID = 'frame';

/** Default glass opening in inches (a full-lite entry door). */
export const DEFAULT_FRAME = { width: 25.875, height: 55.938 };

const catalogColor = (id: string, glass: string, name: string) => ({ ...colorFromPreset(presetById(glass)!, id), name });
export const DEFAULT_COLORS: GlassColor[] = [
  catalogColor('c1', 'oc:152W', 'Ruby Red'),
  catalogColor('c2', 'steel-blue-waterglass', 'Steel Blue'),
  catalogColor('c3', 'pale-amber-smooth-transparent', 'Pale Amber'),
  catalogColor('c4', 'clear-waterglass', 'Clear'),
  catalogColor('c5', 'pale-gray-smooth', 'Pale Gray'),
  catalogColor('c6', 'sea-green-waterglass', 'Sea Green'),
];

export function defaultSlots(n = 12): Slot[] {
  const map = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6'];
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, color: map[i % map.length] }));
}

export function emptyDoc(): DesignDoc {
  return {
    format: FORMAT,
    name: 'Untitled',
    frame: { ...DEFAULT_FRAME },
    caming: { width: 7 / 32, profile: 'round', finish: 'black-patina' },
    strokes: [],
    colors: DEFAULT_COLORS.map((c) => ({ ...c })),
    slots: defaultSlots(),
    panes: [],
  };
}

export function cloneDoc(d: DesignDoc): DesignDoc {
  return structuredClone(d);
}

/** The frame as a closed rectangular stroke (not stored in doc.strokes). */
export function frameStroke(doc: DesignDoc): Stroke {
  const { width: w, height: h } = doc.frame;
  return { id: FRAME_ID, closed: true, anchors: [{ p: [0, 0] }, { p: [w, 0] }, { p: [w, h] }, { p: [0, h] }] };
}

export class DocError extends Error {}

const isVec = (v: unknown): v is Vec => Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && isFinite(x));

/**
 * Validate and normalise an untrusted document (file, paste, agent output).
 * Fills in defaults; throws DocError with a readable message on bad input.
 */
export function normalizeDoc(input: unknown): DesignDoc {
  if (typeof input === 'string') {
    try { input = JSON.parse(input); } catch (e) { throw new DocError(`Not valid JSON: ${(e as Error).message}`); }
  }
  if (!input || typeof input !== 'object') throw new DocError('Design must be a JSON object');
  const raw = input as Record<string, any>;
  const base = emptyDoc();
  const doc: DesignDoc = {
    format: FORMAT,
    name: typeof raw.name === 'string' ? raw.name : base.name,
    notes: typeof raw.notes === 'string' ? raw.notes : undefined,
    frame: {
      width: Number(raw.frame?.width) > 0 ? Number(raw.frame.width) : base.frame.width,
      height: Number(raw.frame?.height) > 0 ? Number(raw.frame.height) : base.frame.height,
    },
    caming: { ...base.caming, ...(raw.caming ?? {}) },
    strokes: [],
    colors: Array.isArray(raw.colors) && raw.colors.length ? raw.colors : base.colors,
    slots: Array.isArray(raw.slots) && raw.slots.length ? raw.slots : base.slots,
    panes: Array.isArray(raw.panes) ? raw.panes.filter((p: any) => isVec(p?.at) && Number.isFinite(p?.slot)) : [],
  };
  const ids = new Set<string>();
  (Array.isArray(raw.strokes) ? raw.strokes : []).forEach((s: any, i: number) => {
    if (!s || !Array.isArray(s.anchors)) throw new DocError(`strokes[${i}] has no anchors array`);
    const anchors = s.anchors.map((a: any, k: number) => {
      // Accept shorthand [x, y] for a corner anchor with no handles.
      if (isVec(a)) return { p: [a[0], a[1]] as Vec };
      if (!isVec(a?.p)) throw new DocError(`strokes[${i}].anchors[${k}].p must be [x, y]`);
      const out: any = { p: [a.p[0], a.p[1]] };
      if (isVec(a.in)) out.in = [a.in[0], a.in[1]];
      if (isVec(a.out)) out.out = [a.out[0], a.out[1]];
      if (a.kind === 'smooth' || a.kind === 'corner') out.kind = a.kind;
      return out;
    });
    if (anchors.length < 2) throw new DocError(`strokes[${i}] needs at least 2 anchors`);
    let id = typeof s.id === 'string' && s.id ? s.id : `s${i + 1}`;
    while (ids.has(id) || id === FRAME_ID) id = id + "'";
    ids.add(id);
    const st: Stroke = { id, anchors };
    if (s.closed) st.closed = true;
    if (!st.closed) {
      if (s.start?.to) st.start = { to: String(s.start.to), t: Number(s.start.t) || 0 };
      if (s.end?.to) st.end = { to: String(s.end.to), t: Number(s.end.t) || 0 };
    }
    if (Number(s.width) > 0) st.width = Number(s.width);
    doc.strokes.push(st);
  });
  for (const c of doc.colors) {
    if (typeof c.id !== 'string' || !/^#[0-9a-f]{6}$/i.test(c.hex ?? '')) throw new DocError(`Bad colour entry: ${JSON.stringify(c)}`);
    c.texture ??= 'smooth';
    c.name ??= c.id;
    // A named catalogue glass looks like the catalogue says (its hex is a fallback for other tools).
    refreshFromCatalog(c);
  }
  const colorIds = new Set(doc.colors.map((c) => c.id));
  for (const s of doc.slots) if (!colorIds.has(s.color)) s.color = doc.colors[0].id;
  // Drop attachments to unknown strokes.
  const strokeIds = new Set([...doc.strokes.map((s) => s.id), FRAME_ID]);
  for (const s of doc.strokes) {
    if (s.start && !strokeIds.has(s.start.to)) delete s.start;
    if (s.end && !strokeIds.has(s.end.to)) delete s.end;
  }
  resolveAttachments(doc);
  return doc;
}

/** Project a point onto the frame boundary. */
export function projectToFrame(doc: DesignDoc, p: Vec): Vec {
  const { width: w, height: h } = doc.frame;
  const x = Math.max(0, Math.min(w, p[0])), y = Math.max(0, Math.min(h, p[1]));
  const dl = x, dr = w - x, dt = y, db = h - y;
  const m = Math.min(dl, dr, dt, db);
  if (m === dl) return [0, y];
  if (m === dr) return [w, y];
  if (m === dt) return [x, 0];
  return [x, h];
}

/**
 * Move attached stroke endpoints onto their hosts. Processes hosts before dependents;
 * attachment cycles are broken (the later one is left where it is).
 * Mutates doc.
 */
export function resolveAttachments(doc: DesignDoc): void {
  const byId = new Map(doc.strokes.map((s) => [s.id, s]));
  const state = new Map<string, 0 | 1 | 2>(); // 0 = unvisited, 1 = visiting, 2 = done
  const visit = (s: Stroke) => {
    const st = state.get(s.id) ?? 0;
    if (st !== 0) return;
    state.set(s.id, 1);
    for (const which of ['start', 'end'] as const) {
      const at = s[which];
      if (!at) continue;
      const anchor = which === 'start' ? s.anchors[0] : s.anchors[s.anchors.length - 1];
      if (at.to === FRAME_ID) {
        anchor.p = projectToFrame(doc, anchor.p);
        continue;
      }
      const host = byId.get(at.to);
      if (!host || host === s) continue;
      if ((state.get(host.id) ?? 0) === 1) continue; // cycle
      visit(host);
      const T = Math.max(0, Math.min(segmentCount(host), at.t ?? 0));
      anchor.p = evalStroke(host, T);
    }
    state.set(s.id, 2);
  };
  doc.strokes.forEach(visit);
}

/** Re-derive the attachment parameter after the user drags an attached endpoint (slides along host). */
export function reattach(doc: DesignDoc, s: Stroke, which: 'start' | 'end'): void {
  const at = s[which];
  if (!at || at.to === FRAME_ID) return;
  const host = doc.strokes.find((h) => h.id === at.to);
  if (!host) return;
  const anchor = which === 'start' ? s.anchors[0] : s.anchors[s.anchors.length - 1];
  at.t = nearestOnStroke(host, anchor.p).T;
}

let idCounter = 0;
export function newId(doc: DesignDoc, prefix = 's'): string {
  const used = new Set(doc.strokes.map((s) => s.id));
  let id: string;
  do { id = `${prefix}${Date.now().toString(36).slice(-4)}${(idCounter++).toString(36)}`; } while (used.has(id));
  return id;
}
