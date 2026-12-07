// Palette: numbered slot squares → user-chosen glass colours, plus the caming selector.
//
// Interactions:
//  - Hover a slot or colour: highlights its panes (store.ui.hover). Click: pins (store.ui.pinned).
//  - With panes selected, clicking a slot assigns them to it.
//  - Drag a colour row onto a slot to assign the colour; or pick it in the slot detail.
//  - Click a colour's swatch (or Edit) to open the glass picker.
//  - "Paint" (or double-click a slot) sets store.ui.paintSlot; clicking panes then assigns that slot.
import type { GlassColor, Slot } from '../model/types.ts';
import { store, type Highlight } from '../app/store.ts';
import { swatchURL } from '../view/glass-textures.ts';
import { colorAvailability, textureInfo, presetById, presetForColor, colorFromPreset, AVAILABILITY_TEXT } from '../data/glass-catalog.ts';
import { CAMING_PRODUCTS, FINISHES, matchProduct } from '../data/caming.ts';
import { openGlassPicker } from './glass-picker.ts';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const sameHL = (a: Highlight, b: Highlight) => (a === null && b === null) || (!!a && !!b && a.kind === b.kind && a.id === b.id);

interface Stats { panes: number; area: number }

function stats() {
  const bySlot = new Map<number, Stats>();
  for (const sp of store.slotted) {
    const s = bySlot.get(sp.slot) ?? { panes: 0, area: 0 };
    s.panes++; s.area += sp.pane.area;
    bySlot.set(sp.slot, s);
  }
  const byColor = new Map<string, Stats & { slots: number }>();
  for (const slot of store.doc.slots) {
    const s = byColor.get(slot.color) ?? { panes: 0, area: 0, slots: 0 };
    const ss = bySlot.get(slot.id);
    s.slots++;
    if (ss) { s.panes += ss.panes; s.area += ss.area; }
    byColor.set(slot.color, s);
  }
  return { bySlot, byColor };
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

const fmtArea = (a: number) => (a >= 144 ? `${(a / 144).toFixed(1)} sq ft` : `${Math.round(a)} sq in`);

export const swatch = (c: GlassColor, px = 96) => swatchURL(c, px);

export function installPalette(host: HTMLElement): void {
  host.classList.add('palette');
  host.innerHTML = `
    <div class="pal-sec">
      <div class="pal-head"><h3>Palette</h3><button data-action="add-slot" title="Add another numbered slot">Add slot</button><span class="pal-hint" title="Each numbered square is a slot that panes belong to. Point at one to light up its panes; click to pin it. With panes selected, click a slot to move them into it. Drag a glass onto a slot to change its colour. Double-click a slot to paint panes with it.">?</span></div>
      <div class="slot-grid" role="list"></div>
      <div class="slot-detail"></div>
    </div>
    <div class="pal-sec">
      <div class="pal-head"><h3>Glass</h3><button class="pal-add-color" title="Add another glass to choose from">Add glass</button></div>
      <ul class="color-list"></ul>
    </div>
    <div class="pal-sec">
      <div class="pal-head"><h3>Lead came</h3></div>
      <div class="caming"></div>
    </div>`;
  const grid = host.querySelector<HTMLElement>('.slot-grid')!;
  const detail = host.querySelector<HTMLElement>('.slot-detail')!;
  const list = host.querySelector<HTMLElement>('.color-list')!;
  const caming = host.querySelector<HTMLElement>('.caming')!;

  // ---------- rendering ----------

  const render = () => {
    const { bySlot, byColor } = stats();
    const doc = store.doc;
    grid.innerHTML = doc.slots.map((slot) => {
      const c = store.colorForSlot(slot.id);
      const st = bySlot.get(slot.id);
      return `<button class="slot" role="listitem" data-slot="${slot.id}" title="Slot ${slot.id}: ${esc(c.name)}, ${st ? plural(st.panes, 'pane') : 'no panes yet'}"
        style="background-image:url(${swatch(c)})"><span class="slot-num">${slot.id}</span><span class="slot-count">${st?.panes ?? ''}</span></button>`;
    }).join('');

    list.innerHTML = doc.colors.map((c) => {
      const st = byColor.get(c.id);
      const av = colorAvailability(c);
      const preset = presetForColor(c);
      const glass = [preset?.code, textureInfo(c.texture).name].filter(Boolean).join(' ');
      const usage = st?.panes ? `${plural(st.panes, 'pane')}, ${fmtArea(st.area)}` : st?.slots ? 'Not used on the door yet' : 'Not in any slot';
      return `<li class="color-row" data-color="${esc(c.id)}" draggable="true" title="Drag onto a slot to use this glass there">
        <button class="color-swatch" data-action="edit-color" title="Choose a different glass" style="background-image:url(${swatch(c, 64)})"></button>
        <div class="color-info">
          <div class="color-name">${esc(c.name)}</div>
          <div class="color-glass"><span class="avail avail-${av}" title="${esc(AVAILABILITY_TEXT[av])}"></span>${esc(glass)}</div>
          <div class="color-meta" title="${plural(st?.slots ?? 0, 'slot')}">${usage}</div>
        </div>
        <div class="color-acts">
          <button class="icon-btn" data-action="edit-color" title="Choose a different glass">Edit</button>
          <button class="icon-btn" data-action="delete-color" title="Remove this glass (its slots move to another glass)" aria-label="Remove ${esc(c.name)}" ${doc.colors.length <= 1 ? 'disabled' : ''}>✕</button>
        </div>
      </li>`;
    }).join('');

    renderDetail(bySlot);
    renderCaming();
    syncClasses();
  };

  const activeSlot = (): Slot | undefined => {
    const h = store.ui.pinned;
    return h?.kind === 'slot' ? store.doc.slots.find((s) => s.id === h.id) : undefined;
  };

  const renderDetail = (bySlot: Map<number, Stats>) => {
    const slot = activeSlot();
    if (!slot) {
      detail.innerHTML = store.selection.panes.length
        ? `<p class="pal-note">${plural(store.selection.panes.length, 'pane')} selected. Click a slot to move them into it.</p>`
        : `<p class="pal-note">Click a slot to pin it, change its glass, or paint panes with it.</p>`;
      return;
    }
    const c = store.colorForSlot(slot.id);
    const st = bySlot.get(slot.id);
    const painting = store.ui.paintSlot === slot.id;
    detail.innerHTML = `
      <div class="detail-head"><strong>Slot ${slot.id}: ${esc(c.name)}</strong>
        <span class="pal-note">${st ? `${plural(st.panes, 'pane')}, ${fmtArea(st.area)}` : 'No panes yet'}</span></div>
      <div class="detail-actions">
        <button data-action="paint" class="${painting ? 'on' : ''}" title="Click panes on the canvas to assign them to this slot (Esc to stop)">${painting ? 'Stop painting' : 'Paint panes'}</button>
        <button data-action="remove-slot" ${st ? 'disabled title="Only empty slots can be removed"' : 'title="Remove this empty slot"'}>Remove</button>
      </div>
      <div class="detail-colors" aria-label="Colour for this slot">${store.doc.colors.map((cc) =>
        `<button class="mini-chip ${cc.id === slot.color ? 'on' : ''}" data-action="set-slot-color" data-color="${esc(cc.id)}" title="${esc(cc.name)}" style="background-image:url(${swatch(cc, 48)})"></button>`).join('')}</div>`;
  };

  const renderCaming = () => {
    const cm = store.doc.caming;
    const prod = matchProduct(cm);
    caming.innerHTML = `
      <select class="caming-select" aria-label="Caming">
        ${CAMING_PRODUCTS.map((p) => `<option value="${p.id}" ${prod?.id === p.id ? 'selected' : ''}>${esc(p.name)}${p.premium ? ' (premium)' : ''}</option>`).join('')}
        ${prod ? '' : '<option value="" selected>Custom</option>'}
      </select>
      <div class="caming-custom">
        <label>Width <input type="number" class="caming-width" min="0.1" max="1" step="0.03125" value="${cm.width.toFixed(4)}"> in</label>
        <select class="caming-profile" aria-label="Profile"><option value="round" ${cm.profile === 'round' ? 'selected' : ''}>Round</option><option value="flat" ${cm.profile === 'flat' ? 'selected' : ''}>Flat</option></select>
        <select class="caming-finish" aria-label="Finish">${FINISHES.map((f) => `<option value="${f.id}" ${cm.finish === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>
      </div>`;
  };

  /** Cheap state classes (hover/pin/paint/selection) without rebuilding DOM. */
  const syncClasses = () => {
    const { hover, pinned, paintSlot } = store.ui;
    grid.querySelectorAll<HTMLElement>('.slot[data-slot]').forEach((el) => {
      const id = Number(el.dataset.slot);
      const slot = store.doc.slots.find((s) => s.id === id);
      el.classList.toggle('pinned', pinned?.kind === 'slot' && pinned.id === id);
      el.classList.toggle('hovered', hover?.kind === 'slot' && hover.id === id);
      el.classList.toggle('painting', paintSlot === id);
      // A slot is "related" when its colour is hovered/pinned.
      const h = hover ?? pinned;
      el.classList.toggle('related', h?.kind === 'color' && slot?.color === h.id);
    });
    list.querySelectorAll<HTMLElement>('.color-row').forEach((el) => {
      const id = el.dataset.color!;
      el.classList.toggle('pinned', pinned?.kind === 'color' && pinned.id === id);
      el.classList.toggle('hovered', hover?.kind === 'color' && hover.id === id);
      const h = hover ?? pinned;
      const slotColor = h?.kind === 'slot' ? store.doc.slots.find((s) => s.id === h.id)?.color : undefined;
      el.classList.toggle('related', slotColor === id);
    });
    host.classList.toggle('assigning', store.selection.panes.length > 0);
  };

  let lastPinnedKey = '';
  store.subscribe((kind) => {
    if (kind === 'ui') {
      // Pinning a different slot changes the detail panel; otherwise just classes.
      const key = JSON.stringify([store.ui.pinned, store.ui.paintSlot]);
      if (key !== lastPinnedKey) { lastPinnedKey = key; renderDetail(stats().bySlot); }
      syncClasses();
    } else if (kind === 'selection') {
      renderDetail(stats().bySlot);
      syncClasses();
    } else if (kind === 'doc' && store.editing) {
      // Mid-drag: counts settle on commit.
    } else render();
  });

  // ---------- hover / pin ----------

  const hlFrom = (el: HTMLElement | null): Highlight => {
    const slotEl = el?.closest<HTMLElement>('.slot[data-slot]');
    if (slotEl) return { kind: 'slot', id: Number(slotEl.dataset.slot) };
    const colorEl = el?.closest<HTMLElement>('.color-row');
    if (colorEl) return { kind: 'color', id: colorEl.dataset.color! };
    return null;
  };
  const setHover = (h: Highlight) => { if (!sameHL(h, store.ui.hover)) store.setUI({ hover: h }); };
  host.addEventListener('mouseover', (e) => setHover(hlFrom(e.target as HTMLElement)));
  host.addEventListener('mouseleave', () => setHover(null));

  const togglePin = (h: Highlight) => store.setUI({ pinned: sameHL(h, store.ui.pinned) ? null : h });

  // ---------- clicks ----------

  host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const actionEl = t.closest<HTMLElement>('[data-action]');
    const action = actionEl?.dataset.action;
    const row = t.closest<HTMLElement>('.color-row');
    const colorId = actionEl?.dataset.color ?? row?.dataset.color;

    switch (action) {
      case 'add-slot': {
        const id = Math.max(0, ...store.doc.slots.map((s) => s.id)) + 1;
        store.applyMeta('Add slot', (d) => { d.slots.push({ id, color: d.colors[0].id }); });
        store.setUI({ pinned: { kind: 'slot', id } });
        return;
      }
      case 'remove-slot': {
        const slot = activeSlot();
        if (!slot || store.slotted.some((sp) => sp.slot === slot.id)) return;
        store.applyMeta('Remove slot', (d) => { d.slots = d.slots.filter((s) => s.id !== slot.id); });
        store.setUI({ pinned: null, paintSlot: store.ui.paintSlot === slot.id ? null : store.ui.paintSlot });
        return;
      }
      case 'paint': {
        const slot = activeSlot();
        if (slot) store.setUI({ paintSlot: store.ui.paintSlot === slot.id ? null : slot.id });
        return;
      }
      case 'set-slot-color': {
        const slot = activeSlot();
        if (slot && colorId) assignColor(slot.id, colorId);
        return;
      }
      case 'edit-color':
        if (colorId) openGlassPicker(colorId);
        return;
      case 'delete-color':
        if (colorId) deleteColor(colorId);
        return;
    }

    const slotEl = t.closest<HTMLElement>('.slot[data-slot]');
    if (slotEl) {
      const id = Number(slotEl.dataset.slot);
      if (store.selection.panes.length) {
        store.setPaneSlot(store.selection.panes, id);
        store.setStatus(`Moved ${plural(store.selection.panes.length, 'pane')} to slot ${id}`);
        return;
      }
      togglePin({ kind: 'slot', id });
      return;
    }
    if (row) togglePin({ kind: 'color', id: row.dataset.color! });
  });

  host.addEventListener('dblclick', (e) => {
    const slotEl = (e.target as HTMLElement).closest<HTMLElement>('.slot[data-slot]');
    if (!slotEl) return;
    const id = Number(slotEl.dataset.slot);
    store.setUI({ pinned: { kind: 'slot', id }, paintSlot: id });
    store.setStatus(`Painting with slot ${id}: click panes to assign. Esc to stop.`);
  });

  host.querySelector('.pal-add-color')!.addEventListener('click', () => {
    const used = new Set(store.doc.colors.map((c) => c.glass));
    const fallback = ['clear-waterglass', 'pale-amber-smooth-transparent', 'sea-green-waterglass', 'pale-gray-smooth', 'medium-amber-waterglass', 'grape-artique']
      .find((id) => !used.has(id)) ?? 'clear-waterglass';
    let n = store.doc.colors.length + 1;
    while (store.doc.colors.some((c) => c.id === `c${n}`)) n++;
    const color = colorFromPreset(presetById(fallback)!, `c${n}`);
    store.applyMeta('Add colour', (d) => { d.colors.push(color); });
    openGlassPicker(color.id);
  });

  // ---------- caming ----------

  caming.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.classList.contains('caming-select')) {
      const p = CAMING_PRODUCTS.find((x) => x.id === t.value);
      if (p) store.applyMeta('Change caming', (d) => { d.caming = { ...p.caming }; });
    } else if (t.classList.contains('caming-width')) {
      const w = Number(t.value);
      if (w > 0.05 && w < 2) store.applyMeta('Change caming width', (d) => { d.caming.width = w; });
    } else if (t.classList.contains('caming-profile')) {
      store.applyMeta('Change caming profile', (d) => { d.caming.profile = t.value as 'round' | 'flat'; });
    } else if (t.classList.contains('caming-finish')) {
      store.applyMeta('Change caming finish', (d) => { d.caming.finish = t.value; });
    }
  });

  // ---------- drag colour → slot ----------

  const DND = 'application/x-sg-color';
  list.addEventListener('dragstart', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.color-row');
    if (!row || !e.dataTransfer) return;
    e.dataTransfer.setData(DND, row.dataset.color!);
    e.dataTransfer.setData('text/plain', row.dataset.color!);
    e.dataTransfer.effectAllowed = 'copy';
    host.classList.add('dragging-color');
  });
  list.addEventListener('dragend', () => host.classList.remove('dragging-color'));
  grid.addEventListener('dragover', (e) => {
    const slotEl = (e.target as HTMLElement).closest('.slot[data-slot]');
    if (slotEl && e.dataTransfer?.types.includes(DND)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; slotEl.classList.add('drop-target'); }
  });
  grid.addEventListener('dragleave', (e) => (e.target as HTMLElement).closest('.slot')?.classList.remove('drop-target'));
  grid.addEventListener('drop', (e) => {
    const slotEl = (e.target as HTMLElement).closest<HTMLElement>('.slot[data-slot]');
    const colorId = e.dataTransfer?.getData(DND);
    host.classList.remove('dragging-color');
    if (!slotEl || !colorId) return;
    e.preventDefault();
    slotEl.classList.remove('drop-target');
    assignColor(Number(slotEl.dataset.slot), colorId);
  });

  render();
}

/** Point a slot at a colour (undoable). */
export function assignColor(slotId: number, colorId: string) {
  const slot = store.doc.slots.find((s) => s.id === slotId);
  if (!slot || slot.color === colorId) return;
  store.applyMeta('Assign colour to slot', (d) => { d.slots.find((s) => s.id === slotId)!.color = colorId; });
  const c = store.doc.colors.find((x) => x.id === colorId);
  store.setStatus(`Slot ${slotId} now uses ${c?.name ?? colorId}`);
}

/** Delete a colour; slots using it move to another colour (undoable). */
export function deleteColor(colorId: string) {
  const doc = store.doc;
  if (doc.colors.length <= 1) return;
  const other = doc.colors.find((c) => c.id !== colorId)!;
  const gone = doc.colors.find((c) => c.id === colorId);
  store.applyMeta('Delete colour', (d) => {
    d.colors = d.colors.filter((c) => c.id !== colorId);
    for (const s of d.slots) if (s.color === colorId) s.color = other.id;
  });
  const h = store.ui.pinned;
  if (h?.kind === 'color' && h.id === colorId) store.setUI({ pinned: null });
  store.setStatus(`Removed ${gone?.name ?? 'glass'}; its slots now use ${other.name}. Press ⌘Z to undo.`);
}
