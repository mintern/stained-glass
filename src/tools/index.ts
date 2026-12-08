// Editing tools entry point: toolbar, pointer dispatch, keyboard shortcuts, overlay, cursors.
import type { Canvas } from '../view/canvas.ts';
import { isTyping } from '../view/canvas.ts';
import { store } from '../app/store.ts';
import { drawOverlay } from '../view/overlay.ts';
import { add } from '../model/bezier.ts';
import { newId } from '../model/doc.ts';
import type { Vec } from '../model/types.ts';
import { tstate, setRedraw, redraw, remapPaneSelection, selectPanes } from './state.ts';
import { selectTool } from './select.ts';
import { penTool, finishPen } from './pen.ts';
import { shapeTool } from './shapes.ts';
import { installHelp, toggleHelp, helpOpen } from './help.ts';
import { deleteAnchors, deleteStrokes, lintPanes, translateStroke } from './ops.ts';
import { findHinges } from '../model/hinges.ts';

interface Tool {
  down(e: PointerEvent, p: Vec): void;
  move(e: PointerEvent, p: Vec): void;
  up(e: PointerEvent, p: Vec): void;
}

/** Shown in the status bar while each tool is active. */
const TOOL_HINTS: Record<string, string> = {
  select: 'Drag a point or line to reshape it, or drag a pane to move it. Alt-drag moves a whole line, ⌘-drag pulls the design softly. Press ? for every key.',
  pen: 'Click to add points, drag for curves. Start or end on a line to join it. Enter or Esc finishes.',
  circle: 'Drag to draw a circle (Alt draws from the centre), or click to drop a 2″ circle.',
  teardrop: 'Drag to draw a teardrop (Shift keeps proportions, Alt draws from the centre), or click to drop one.',
};

const TOOLS: { id: string; key: string; label: string; tip: string; icon: string }[] = [
  { id: 'select', key: 'V', label: 'Select', tip: 'Select and reshape', icon: '<path d="M5 3l12 8-5.5 1.2L14 18l-2.4 1-2.6-5.7L5 17z"/>' },
  { id: 'pen', key: 'P', label: 'Pen', tip: 'Pen: draw a new lead line', icon: '<path d="M4 20c4-1 6-3 8-6l4-8-3-1-5 7c-2 3-3 5-4 8z" fill="none"/><circle cx="14.5" cy="5.5" r="1.4"/>' },
  { id: 'circle', key: 'O', label: 'Circle', tip: 'Circle', icon: '<circle cx="12" cy="12" r="7" fill="none"/>' },
  { id: 'teardrop', key: 'T', label: 'Teardrop', tip: 'Teardrop', icon: '<path d="M12 3c2 5 6 8 6 12a6 6 0 0 1-12 0c0-4 4-7 6-12z" fill="none"/>' },
];

function toolFor(id: string): Tool {
  if (id === 'pen') return penTool;
  if (id === 'circle' || id === 'teardrop') return shapeTool;
  return selectTool;
}

export function installTools(canvas: Canvas, toolbar: HTMLElement, helpHost: HTMLElement): void {
  tstate.canvas = canvas;
  const svg = canvas.svg;

  // ---------- overlay redraw (coalesced) ----------
  let raf = 0;
  const doRedraw = () => { raf = 0; drawOverlay(canvas); updateCursor(); };
  setRedraw(() => { if (!raf) raf = requestAnimationFrame(doRedraw); });
  canvas.onViewChange(redraw);
  // The lint result has its own slot in the status bar, so it stays visible while lint is on
  // instead of competing with (and being wiped by) transient status messages.
  const lintEl = document.getElementById('lint-report');
  let lastLint = '';
  store.subscribe((kind) => {
    if (kind === 'doc' || kind === 'load') remapPaneSelection();
    if (kind === 'load') { tstate.selPanePts = []; tstate.pen = null; }
    if (kind === 'ui') syncToolbar();
    if (!store.ui.showLint) {
      lastLint = '';
      if (lintEl) lintEl.hidden = true;
    } else if (kind !== 'selection' && lintEl) {
      const l = lintPanes(store.slotted.map((s) => s.pane));
      const dangling = store.arrangement.junctions.filter((j) => j.degree === 1).length;
      const hinges = findHinges(store.doc, store.arrangement).length;
      const html = lintReportHTML([
        [l.small.length, 'small piece', 'small pieces'],
        [l.thin.length, 'thin piece', 'thin pieces'],
        [dangling, 'dangling end', 'dangling ends'],
        [hinges, 'hinge line', 'hinge lines'],
      ]);
      if (html !== lastLint || lintEl.hidden) {
        lastLint = html;
        lintEl.innerHTML = html;
        lintEl.hidden = false;
        // Replay a brief highlight so a fresh or changed result catches the eye.
        lintEl.classList.remove('flash');
        void lintEl.offsetWidth;
        lintEl.classList.add('flash');
      }
    }
    redraw();
  });

  // ---------- toolbar ----------
  toolbar.innerHTML = TOOLS.map((t) =>
    `<button class="tool-btn" data-tool="${t.id}" title="${t.tip} (${t.key})" aria-label="${t.label}" aria-keyshortcuts="${t.key}">
      <svg viewBox="0 0 24 24" aria-hidden="true">${t.icon}</svg><span class="key">${t.key}</span></button>`).join('') +
    `<div class="tool-sep"></div>
     <button class="tool-btn" id="btn-lint" title="Check for pieces too small or thin to cut, loose line ends, and straight hinge lines the panel could fold along (L)" aria-label="Check buildability" aria-keyshortcuts="L">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 16H3z" fill="none"/><path d="M12 9v5M12 16.5v.5"/></svg><span class="key">L</span></button>`;
  toolbar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.tool) setTool(b.dataset.tool);
    if (b.id === 'btn-lint') toggleLint();
  });
  // Persistent hint for the active tool, beside transient status messages.
  const hintEl = document.createElement('span');
  hintEl.id = 'tool-hint';
  document.getElementById('status')?.after(hintEl);
  function syncToolbar() {
    hintEl.textContent = TOOL_HINTS[store.ui.tool] ?? '';
    toolbar.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === store.ui.tool));
    toolbar.querySelector('#btn-lint')?.classList.toggle('on', store.ui.showLint);
  }
  syncToolbar();
  installHelp(helpHost);

  // ---------- pointer ----------
  const docPt = (e: PointerEvent | MouseEvent): Vec => canvas.toDoc(e.clientX, e.clientY);
  let activeTool: Tool | null = null;
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    updateMods(e);
    svg.setPointerCapture(e.pointerId);
    activeTool = toolFor(store.ui.tool);
    const p = docPt(e);
    tstate.pointer = p;
    activeTool.down(e, p);
    redraw();
  });
  svg.addEventListener('pointermove', (e) => {
    updateMods(e);
    const p = docPt(e);
    tstate.pointer = p;
    (activeTool ?? toolFor(store.ui.tool)).move(e, p);
    redraw();
  });
  const up = (e: PointerEvent) => {
    if (!activeTool) return;
    const t = activeTool;
    activeTool = null;
    t.up(e, docPt(e));
    redraw();
  };
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', (e) => { if (activeTool === selectTool) selectTool.cancel(); activeTool = null; void e; });
  svg.addEventListener('pointerleave', () => { if (!activeTool) { tstate.pointer = null; tstate.hover = { kind: 'none' }; redraw(); } });
  svg.addEventListener('dblclick', () => { if (store.ui.tool === 'pen' && tstate.pen) finishPen(false); });

  // Soft-drag radius: wheel while soft-dragging, or Alt+wheel. Capture phase beats canvas pan/zoom.
  svg.addEventListener('wheel', (e) => {
    if (tstate.dragKind === 'soft' || (e.altKey && store.ui.tool === 'select')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      setSoftRadius(store.ui.softRadius * Math.exp(-e.deltaY * 0.004));
    }
  }, { capture: true, passive: false });

  // ---------- keyboard ----------
  window.addEventListener('keydown', (e) => {
    updateMods(e);
    if (isTyping(e)) return;
    if (helpOpen()) { if (e.key === '?') { e.preventDefault(); toggleHelp(); } return; }
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key;

    if (k === '?' || (k === '/' && e.shiftKey)) { e.preventDefault(); toggleHelp(); return; }
    if (k === 'Escape') {
      if (selectTool.cancel() || shapeTool.cancel()) return;
      if (tstate.pen) { finishPen(false); return; }
      if (store.ui.paintSlot !== null) { store.setUI({ paintSlot: null }); return; }
      tstate.selPanePts = [];
      store.select({});
      return;
    }
    if (k === 'Enter' && tstate.pen) { e.preventDefault(); finishPen(false); return; }
    if (k === 'Backspace' || k === 'Delete') {
      e.preventDefault();
      if (penTool.backspace()) return;
      deleteSelection();
      return;
    }
    if (mod && k.toLowerCase() === 'd') { e.preventDefault(); duplicateSelection(); return; }
    if (mod || e.altKey) return;

    const lower = k.toLowerCase();
    if (lower === 'v') setTool('select');
    else if (lower === 'p') setTool('pen');
    else if (lower === 'o') setTool('circle');
    else if (lower === 't') setTool('teardrop');
    else if (lower === 'l') toggleLint();
    else if (k === '[') setSoftRadius(store.ui.softRadius / 1.2);
    else if (k === ']') setSoftRadius(store.ui.softRadius * 1.2);
    else if (/^[0-9]$/.test(k)) assignDigit(k);
    else if (k.startsWith('Arrow')) { e.preventDefault(); nudge(k, e.shiftKey ? 0.5 : 1 / 16); }
  });
  window.addEventListener('keyup', (e) => updateMods(e));
  window.addEventListener('blur', () => { tstate.mods = { shift: false, alt: false, meta: false }; redraw(); });

  function updateMods(e: KeyboardEvent | PointerEvent) {
    const m = { shift: e.shiftKey, alt: e.altKey, meta: e.metaKey || e.ctrlKey };
    if (m.shift !== tstate.mods.shift || m.alt !== tstate.mods.alt || m.meta !== tstate.mods.meta) {
      tstate.mods = m;
      redraw();
    }
  }

  function updateCursor() {
    const tool = store.ui.tool;
    let c = 'default';
    if (tool === 'pen') c = tstate.snap ? 'pen-snap' : 'pen';
    else if (tool === 'circle' || tool === 'teardrop') c = 'shape';
    else if (tstate.dragKind) c = tstate.dragKind === 'marquee' ? 'default' : 'grabbing';
    else if (tstate.mods.meta) c = 'soft';
    else if (store.ui.paintSlot !== null && tstate.hover.kind !== 'anchor' && tstate.hover.kind !== 'handle') c = 'paint';
    else if (tstate.hover.kind === 'anchor' || tstate.hover.kind === 'handle') c = tstate.mods.alt ? 'convert' : 'anchor';
    else if (tstate.hover.kind === 'stroke') c = tstate.mods.alt ? 'move' : 'bend';
    else if (tstate.hover.kind === 'pane' && !tstate.mods.shift) c = 'move';
    svg.dataset.cursor = c;
  }
}

function setTool(id: string) {
  if (store.ui.tool === id) return;
  if (tstate.pen) finishPen(false);
  tstate.hover = { kind: 'none' };
  store.setUI({ tool: id, status: '' });
}

function toggleLint() {
  store.setUI({ showLint: !store.ui.showLint });
}

/** The status-bar lint summary: each problem kind with its count, problems highlighted. */
function lintReportHTML(items: [count: number, one: string, many: string][]): string {
  const total = items.reduce((n, [c]) => n + c, 0);
  if (!total) return `<span class="lint-title">Buildability</span><span class="lint-ok">✓ No problems found</span>`;
  return `<span class="lint-title">Buildability</span>` + items.map(([c, one, many]) =>
    `<span class="lint-item${c ? ' bad' : ''}"><b>${c}</b> ${c === 1 ? one : many}</span>`).join('');
}

function setSoftRadius(r: number) {
  const radius = Math.max(0.5, Math.min(60, r));
  store.setUI({ softRadius: radius, status: `Soft-drag radius: ${radius.toFixed(1)}″ ([ and ] to change)` });
}

function assignDigit(k: string) {
  const slot = k === '0' ? 10 : Number(k);
  if (!store.selection.panes.length) { store.setStatus('Select panes first (click, Shift-click, or drag a box), then press a number'); return; }
  if (!store.doc.slots.some((s) => s.id === slot)) { store.setStatus(`There is no slot ${slot}`); return; }
  store.setPaneSlot(store.selection.panes, slot);
  store.setStatus(`Assigned ${store.selection.panes.length} pane${store.selection.panes.length > 1 ? 's' : ''} to slot ${slot}`);
}

function deleteSelection() {
  const sel = store.selection;
  if (sel.anchors.length) {
    store.apply('Delete anchors', (d) => { deleteAnchors(d, sel.anchors); });
    store.select({});
  } else if (sel.strokes.length) {
    store.apply(sel.strokes.length > 1 ? 'Delete lines' : 'Delete line', (d) => deleteStrokes(d, sel.strokes));
    store.select({});
  }
}

function duplicateSelection() {
  const ids = store.selection.strokes;
  if (!ids.length) return;
  const created: string[] = [];
  store.apply('Duplicate', (d) => {
    for (const id of ids) {
      const s = d.strokes.find((x) => x.id === id);
      if (!s) continue;
      const c = structuredClone(s);
      c.id = newId(d, 's');
      delete c.start; delete c.end;
      c.anchors.forEach((a) => { a.p = add(a.p, [0.5, 0.5]); });
      d.strokes.push(c);
      created.push(c.id);
    }
  });
  store.select({ strokes: created });
}

function nudge(key: string, step: number) {
  const dv: Vec = key === 'ArrowLeft' ? [-step, 0] : key === 'ArrowRight' ? [step, 0] : key === 'ArrowUp' ? [0, -step] : [0, step];
  const sel = store.selection;
  if (sel.anchors.length) {
    store.apply('Nudge', (d) => {
      for (const r of sel.anchors) {
        const a = d.strokes.find((s) => s.id === r.stroke)?.anchors[r.index];
        if (a) a.p = add(a.p, dv);
      }
    });
  } else if (sel.strokes.length) {
    store.apply('Nudge', (d) => {
      for (const id of sel.strokes) {
        const s = d.strokes.find((x) => x.id === id);
        if (s) translateStroke(d, s, structuredClone(s), dv);
      }
    });
  } else if (sel.panes.length) {
    // Panes can't move; keep the selection stable.
    selectPanes(sel.panes);
  }
}
