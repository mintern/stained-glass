// Central application state. One document + derived arrangement, an undo stack,
// and UI state. Components subscribe and re-render from it.
//
// Editing protocol for tools:
//   store.beginEdit()            // at pointerdown: snapshot for undo + pane identity
//   store.updateLive(d => {...}) // each pointermove: mutate doc, panes recomputed live
//   store.commit('Move anchor')  // at pointerup: push undo step, autosave
//   store.cancelEdit()           // on Escape mid-drag: restore snapshot
// Or for one-shot changes: store.apply('Delete stroke', d => {...}).
import type { DesignDoc } from '../model/types.ts';
import { buildArrangement, type Arrangement } from '../model/arrangement.ts';
import { assignSlots, toHints, type SlottedPane } from '../model/panes.ts';
import { cloneDoc, emptyDoc, normalizeDoc, resolveAttachments } from '../model/doc.ts';

export type ViewMode = 'schematic' | 'realistic';

/** What the palette is pointing at (hover or pinned). */
export type Highlight = { kind: 'slot'; id: number } | { kind: 'color'; id: string } | null;

export interface AnchorRef { stroke: string; index: number }

export interface Selection {
  strokes: string[];
  anchors: AnchorRef[];
  /** Pane indices into state.slotted (valid until the next arrangement change). */
  panes: number[];
}

/** A reference image shown under the lead lines, stretched to fill the opening (for tracing). */
export interface Underlay {
  /** Image URL (usually a data: URL). */
  src: string;
  name: string;
  /** 0..1 */
  opacity: number;
  visible: boolean;
  /** The original image, when the reference was straightened in the app (Reference → Align corners). */
  source?: string;
  /** Corners of the glass in `source`, in its pixels: top-left, top-right, bottom-right, bottom-left. */
  corners?: [number, number][];
  /** 'stretch' squeezes the outline into the opening; 'contain' keeps its proportions and fits all of it inside. */
  fit?: 'stretch' | 'contain';
  /** For fit 'contain': where it sits in the spare room, 0 = top/left, 0.5 = centre, 1 = bottom/right. */
  position?: number;
}

export interface UIState {
  mode: ViewMode;
  tool: string; // 'select' | 'pen' | 'circle' | 'teardrop' | ...
  hover: Highlight;
  pinned: Highlight;
  /** Slot used by the paint-bucket interaction (click panes to assign), or null. */
  paintSlot: number | null;
  showNumbers: boolean;
  showLint: boolean;
  /** Soft-drag radius in inches. */
  softRadius: number;
  /** Status bar message. */
  status: string;
  /** Reference image for tracing, or null. */
  underlay: Underlay | null;
  /** Inch grid with labels every 5". */
  showGrid: boolean;
}

export type ChangeKind = 'doc' | 'slots' | 'selection' | 'ui' | 'load';
type Listener = (kind: ChangeKind) => void;

interface Snapshot { doc: DesignDoc; label: string }

const AUTOSAVE_KEY = 'sg.autosave';
const MAX_UNDO = 200;

export class Store {
  doc: DesignDoc = emptyDoc();
  arrangement: Arrangement = { panes: [], junctions: [] };
  slotted: SlottedPane[] = [];
  selection: Selection = { strokes: [], anchors: [], panes: [] };
  ui: UIState = {
    mode: 'schematic', tool: 'select', hover: null, pinned: null, paintSlot: null,
    showNumbers: false, showLint: false, softRadius: 4, status: '',
    underlay: null, showGrid: false,
  };

  private listeners = new Set<Listener>();
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private editBase: { doc: DesignDoc; slotted: SlottedPane[] } | null = null;
  private emitQueued = new Set<ChangeKind>();
  private rafId = 0;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Coalesce notifications to one per animation frame (immediately in non-browser contexts). */
  emit(kind: ChangeKind) {
    this.emitQueued.add(kind);
    if (typeof requestAnimationFrame === 'undefined') return this.flush();
    if (!this.rafId) this.rafId = requestAnimationFrame(() => this.flush());
  }

  flush() {
    this.rafId = 0;
    const kinds = [...this.emitQueued];
    this.emitQueued.clear();
    for (const k of kinds) for (const fn of this.listeners) fn(k);
  }

  // ---------- loading ----------

  /** Replace the whole document (validated). Clears undo history unless keepHistory. */
  load(input: unknown, opts: { keepHistory?: boolean; label?: string } = {}) {
    const doc = normalizeDoc(input);
    if (opts.keepHistory) this.pushUndo(opts.label ?? 'Load design');
    else { this.undoStack = []; this.redoStack = []; }
    this.doc = doc;
    this.rebuild(null);
    this.selection = { strokes: [], anchors: [], panes: [] };
    this.autosave();
    this.emit('load');
  }

  // ---------- editing ----------

  beginEdit() {
    this.editBase = { doc: cloneDoc(this.doc), slotted: this.slotted };
  }

  updateLive(mutate: (doc: DesignDoc) => void) {
    if (!this.editBase) this.beginEdit();
    mutate(this.doc);
    resolveAttachments(this.doc);
    this.rebuild(this.editBase!.slotted);
    this.emit('doc');
  }

  commit(label: string) {
    if (!this.editBase) return;
    const base = this.editBase.doc;
    this.editBase = null;
    this.doc.panes = toHints(this.slotted);
    if (JSON.stringify(base) === JSON.stringify(this.doc)) return; // no-op drag
    this.undoStack.push({ doc: base, label });
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
    this.autosave();
    this.emit('doc');
  }

  cancelEdit() {
    if (!this.editBase) return;
    const { doc, slotted } = this.editBase;
    this.editBase = null;
    this.doc = doc;
    this.rebuild(slotted);
    this.emit('doc');
  }

  get editing() { return this.editBase !== null; }

  apply(label: string, mutate: (doc: DesignDoc) => void) {
    this.beginEdit();
    this.updateLive(mutate);
    this.commit(label);
  }

  /** Change document properties that don't affect geometry (colours, slots, caming, name). */
  applyMeta(label: string, mutate: (doc: DesignDoc) => void) {
    this.pushUndo(label);
    mutate(this.doc);
    this.autosave();
    this.emit('slots');
  }

  /** Assign panes (by index into slotted) to a slot. */
  setPaneSlot(paneIndices: number[], slot: number) {
    if (!paneIndices.length) return;
    this.pushUndo('Assign pane');
    for (const i of paneIndices) if (this.slotted[i]) this.slotted[i].slot = slot;
    this.doc.panes = toHints(this.slotted);
    this.autosave();
    this.emit('slots');
  }

  // ---------- undo ----------

  private pushUndo(label: string) {
    this.undoStack.push({ doc: cloneDoc(this.doc), label });
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    const s = this.undoStack.pop();
    if (!s) return;
    this.redoStack.push({ doc: cloneDoc(this.doc), label: s.label });
    this.restore(s.doc);
    this.setStatus(`Undid: ${s.label}`);
  }

  redo() {
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push({ doc: cloneDoc(this.doc), label: s.label });
    this.restore(s.doc);
    this.setStatus(`Redid: ${s.label}`);
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  private restore(doc: DesignDoc) {
    this.doc = doc;
    this.rebuild(null);
    this.selection = {
      strokes: this.selection.strokes.filter((id) => doc.strokes.some((s) => s.id === id)),
      anchors: this.selection.anchors.filter((a) => doc.strokes.find((s) => s.id === a.stroke)?.anchors[a.index]),
      panes: [],
    };
    this.autosave();
    this.emit('load');
  }

  // ---------- derived ----------

  /** Recompute panes; prev = slotted panes to inherit identity from (null = use file hints). */
  private rebuild(prev: SlottedPane[] | null) {
    this.arrangement = buildArrangement(this.doc);
    this.slotted = assignSlots(this.arrangement, prev ?? [], this.doc.panes, this.doc.slots[0]?.id ?? 1);
    if (!prev) this.doc.panes = toHints(this.slotted);
  }

  /** Pane indices currently highlighted by palette hover/pin. */
  highlightedPanes(): Set<number> | null {
    const h = this.ui.hover ?? this.ui.pinned;
    if (!h) return null;
    const slots = h.kind === 'slot' ? new Set([h.id]) : new Set(this.doc.slots.filter((s) => s.color === h.id).map((s) => s.id));
    const out = new Set<number>();
    this.slotted.forEach((s, i) => { if (slots.has(s.slot)) out.add(i); });
    return out;
  }

  colorForSlot(slotId: number) {
    const slot = this.doc.slots.find((s) => s.id === slotId);
    return this.doc.colors.find((c) => c.id === slot?.color) ?? this.doc.colors[0];
  }

  // ---------- selection / ui ----------

  select(sel: Partial<Selection>) {
    this.selection = { strokes: [], anchors: [], panes: [], ...sel };
    this.emit('selection');
  }

  setUI(patch: Partial<UIState>) {
    Object.assign(this.ui, patch);
    this.emit('ui');
  }

  setStatus(msg: string) { this.setUI({ status: msg }); }

  // ---------- persistence ----------

  autosave() {
    if (typeof localStorage === 'undefined') return;
    try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(this.doc)); } catch { /* quota */ }
  }

  restoreAutosave(): boolean {
    if (typeof localStorage === 'undefined') return false;
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return false;
    try { this.load(raw); return true; } catch { return false; }
  }

  /** Document ready to save (pane hints current). */
  serialize(): string {
    this.doc.panes = toHints(this.slotted);
    return JSON.stringify(this.doc, null, 2);
  }
}

export const store = new Store();
