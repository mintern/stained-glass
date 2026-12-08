// Glass picker: choose the glass for one palette colour. Every slot using the colour updates.
// Three ways to choose: standard-selection presets, any Oceanside colour in any texture (flagged when
// not in the standard selection, and more strongly when Oceanside doesn't make that texture), or a
// fully custom colour/texture.
import type { GlassColor, TextureId } from '../model/types.ts';
import { store } from '../app/store.ts';
import { swatchURL } from '../view/glass-textures.ts';
import {
  STANDARD, FAMILIES, TEXTURES, presetById, presetForColor, familyById, mixPreset, colorFromPreset, presetAvailability,
  productsOf, colorAvailability, AVAILABILITY_TEXT, textureInfo, type GlassPreset, type GlassFamily,
} from '../data/glass-catalog.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type Tab = 'standard' | 'mix' | 'custom';

let dialog: HTMLDialogElement | null = null;
let colorId = '';
let tab: Tab = 'standard';
let query = '';
let mixFamily = 'ruby-red';

const current = (): GlassColor | undefined => store.doc.colors.find((c) => c.id === colorId);

function presetLook(p: GlassPreset) {
  const f = familyById(p.family)!;
  return { hex: f.hex, texture: p.texture, opacity: f.opacity, textureScale: p.textureScale };
}

/** Lazily fill <img data-look> sources in small batches so opening the picker stays responsive. */
function fillSwatches(root: HTMLElement) {
  const imgs = [...root.querySelectorAll<HTMLImageElement>('img[data-look]')];
  let i = 0;
  const step = () => {
    const end = Math.min(imgs.length, i + 12);
    for (; i < end; i++) {
      const img = imgs[i];
      if (!img.isConnected) continue;
      img.src = swatchURL(JSON.parse(img.dataset.look!), 80, 2.5);
      img.removeAttribute('data-look');
    }
    if (i < imgs.length) requestAnimationFrame(step);
  };
  step();
}

const lookAttr = (look: object) => esc(JSON.stringify(look));

function ensureDialog(): HTMLDialogElement {
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.className = 'glass-picker';
  document.body.appendChild(dialog);
  dialog.addEventListener('click', onClick);
  dialog.addEventListener('input', onInput);
  dialog.addEventListener('change', onChange);
  dialog.addEventListener('close', () => { colorId = ''; });
  // Click on the backdrop closes.
  dialog.addEventListener('mousedown', (e) => { if (e.target === dialog) dialog!.close(); });
  store.subscribe((k) => { if (dialog?.open && (k === 'slots' || k === 'load')) { if (!current()) dialog.close(); else renderHeader(); } });
  return dialog;
}

export function openGlassPicker(id: string) {
  const d = ensureDialog();
  colorId = id;
  const c = current();
  if (!c) return;
  const p = presetForColor(c);
  if (p) mixFamily = p.family;
  query = '';
  d.innerHTML = `
    <form method="dialog" class="gp-shell">
      <header class="gp-head"></header>
      <nav class="gp-tabs" role="tablist">
        <button type="button" data-tab="standard" role="tab">Standard glass</button>
        <button type="button" data-tab="mix" role="tab">All Oceanside colours</button>
        <button type="button" data-tab="custom" role="tab">Custom</button>
        <input type="search" class="gp-search" placeholder="Search glass…" aria-label="Search glass">
      </nav>
      <div class="gp-body"></div>
      <footer class="gp-foot"><span class="gp-uses"></span><button value="done" class="gp-done">Done</button></footer>
    </form>`;
  renderHeader();
  renderBody();
  if (!d.open) d.showModal();
  d.querySelector<HTMLInputElement>('.gp-search')!.focus();
}

function renderHeader() {
  const d = dialog!;
  const c = current();
  if (!c) return;
  const av = colorAvailability(c);
  const p = presetForColor(c);
  d.querySelector('.gp-head')!.innerHTML = `
    <img class="gp-preview" src="${swatchURL(c, 160, 4)}" alt="">
    <div class="gp-title">
      <label class="gp-name-label">Colour name <input class="gp-name" value="${esc(c.name)}" aria-label="Colour name"></label>
      <div class="gp-desc">${esc(p ? `${c.glass ? '' : 'Closest match: '}${p.name}${p.code ? ` (${p.code})` : ''}` : `Custom glass, ${textureInfo(c.texture).name.toLowerCase()}`)}</div>
      <div class="gp-avail"><span class="avail avail-${av}"></span>${esc(AVAILABILITY_TEXT[av])}</div>
    </div>`;
  const slots = store.doc.slots.filter((s) => s.color === c.id);
  const slotIds = new Set(slots.map((s) => s.id));
  const panes = store.slotted.filter((sp) => slotIds.has(sp.slot)).length;
  d.querySelector('.gp-uses')!.textContent = slots.length
    ? `Changes apply to slot${slots.length > 1 ? 's' : ''} ${slots.map((s) => s.id).join(', ')} (${panes} pane${panes === 1 ? '' : 's'}).`
    : 'No slots use this colour yet. Drag it onto a slot.';
  d.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
}

function matches(text: string) {
  return !query || text.toLowerCase().includes(query.toLowerCase());
}

function renderBody() {
  const body = dialog!.querySelector<HTMLElement>('.gp-body')!;
  const c = current()!;
  const item = (p: GlassPreset) => {
    const on = c.glass === p.id;
    const av = presetAvailability(p);
    return `<button type="button" class="gp-item ${on ? 'on' : ''}" data-preset="${esc(p.id)}" title="${esc(p.name)}${p.note ? ` — ${p.note}` : ''}${p.backer ? ' · can be a tempered backer' : ''}">
      <img data-look="${lookAttr(presetLook(p))}" alt="">
      <span class="gp-item-name">${esc(p.name)}</span>
      <span class="gp-item-code">${p.code ? esc(p.code) : '&nbsp;'}${p.standard ? '' : ` <span class="avail avail-${av}"></span>`}</span>
    </button>`;
  };

  if (tab === 'standard') {
    const groups: [string, (p: GlassPreset) => boolean][] = [
      ['Colours', (p) => !['clear', 'pearl-white', 'white-opal', 'clear-white', 'white-lt-amber'].includes(p.family)],
      ['Whites & opalescents', (p) => ['pearl-white', 'white-opal', 'clear-white', 'white-lt-amber'].includes(p.family)],
      ['Clear textures', (p) => p.family === 'clear'],
    ];
    body.innerHTML = groups.map(([title, f]) => {
      const items = STANDARD.filter((p) => f(p) && matches(`${p.name} ${p.code ?? ''} ${p.texture}`));
      return items.length ? `<h4>${title}</h4><div class="gp-grid">${items.map(item).join('')}</div>` : '';
    }).join('') || '<p class="pal-note">No standard glass matches.</p>';
  } else if (tab === 'mix') {
    const fams = FAMILIES.filter((f) => matches(`${f.name} ${f.code ?? ''} ${f.group}`));
    const fam = familyById(mixFamily) ?? FAMILIES[0];
    const chip = (f: GlassFamily) => `<button type="button" class="gp-fam ${f.id === fam.id ? 'on' : ''}" data-family="${f.id}" title="${esc(f.name)}${f.code ? ` (${f.code})` : ''}">
        <img data-look="${lookAttr({ hex: f.hex, texture: 'smooth', opacity: f.opacity })}" alt=""><span>${esc(f.name)}${f.code ? `<small>${esc(f.code)}</small>` : ''}</span></button>`;
    const section = (title: string, list: GlassFamily[]) => list.length ? `<h4>${title}</h4><div class="gp-fams">${list.map(chip).join('')}</div>` : '';
    const made = productsOf(fam.id);
    const madeLooks = new Set(made.filter((p) => !p.textureScale).map((p) => p.texture));
    // Brochure glass in this colour at the same look as an Oceanside product replaces it (same glass).
    const shown = made.map((p) => (p.textureScale ? p : mixPreset(fam.id, p.texture)));
    for (const p of STANDARD) if (p.family === fam.id && !shown.includes(p) && !madeLooks.has(p.texture)) shown.push(p);
    // Opalescent and wispy are kinds of sheet, not textures you could ask for in another colour.
    const others = TEXTURES.filter((t) => t.id !== 'opalescent' && t.id !== 'wispy' && !shown.some((p) => p.texture === t.id))
      .map((t) => mixPreset(fam.id, t.id));
    body.innerHTML = `
      <p class="pal-note">Oceanside's full sheet-glass line, coloured from their backlit swatch photos (screens vary, so check real samples). Pick a colour, then a texture. Anything outside the standard selection needs confirming with your fabricator.</p>
      <div class="gp-oc">
        <div class="gp-oc-colours">
          ${section('Transparent', fams.filter((f) => f.opacity < 0.3))}
          ${section('Opalescent, streaky &amp; wispy', fams.filter((f) => f.opacity >= 0.3))}
          ${fams.length ? '' : '<p class="pal-note">No colour matches.</p>'}
        </div>
        <aside class="gp-oc-textures">
          <h4>${esc(fam.name)}${fam.code ? ` <small>${esc(fam.code)}</small>` : ''}</h4>
          ${shown.length ? `<div class="gp-grid">${shown.map(item).join('')}</div>` : ''}
          <h4 class="gp-other">Other textures <small>not in Oceanside's line</small></h4>
          <div class="gp-grid">${others.map(item).join('')}</div>
        </aside>
      </div>
      <p class="pal-legend"><span class="avail avail-standard"></span>Standard <span class="avail avail-manufacturer"></span>In Oceanside's line, ask your fabricator <span class="avail avail-ask"></span>Not listed by Oceanside</p>`;
  } else {
    body.innerHTML = `
      <p class="pal-note">Any colour and texture. Useful for exploring; you'll need to find a real glass that matches.</p>
      <div class="gp-custom">
        <label>Colour (as light through it) <input type="color" class="gp-hex" value="${c.hex}"></label>
        <label>Texture <select class="gp-texture">${TEXTURES.map((t) => `<option value="${t.id}" ${t.id === c.texture ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
        <label>Opacity <input type="range" class="gp-opacity" min="0" max="1" step="0.05" value="${c.opacity ?? 0}"></label>
        <label>Texture size <input type="range" class="gp-scale" min="0.3" max="2.5" step="0.05" value="${c.textureScale ?? 1}"></label>
      </div>
      <p class="pal-note gp-tex-note">${esc(textureInfo(c.texture).note)}</p>`;
  }
  fillSwatches(body);
}

function applyPreset(p: GlassPreset) {
  const c = current();
  if (!c) return;
  const next = colorFromPreset(p, c.id);
  store.applyMeta('Change glass', (d) => {
    const cc = d.colors.find((x) => x.id === c.id)!;
    Object.assign(cc, next);
    if (!p.textureScale) delete cc.textureScale;
  });
  renderHeader();
  dialog!.querySelectorAll('.gp-item').forEach((el) => el.classList.toggle('on', (el as HTMLElement).dataset.preset === p.id));
}

function applyCustom(patch: Partial<GlassColor>) {
  const c = current();
  if (!c) return;
  store.applyMeta('Change glass', (d) => {
    const cc = d.colors.find((x) => x.id === c.id)!;
    Object.assign(cc, patch);
    delete cc.glass; // no longer a catalogue glass
  });
  renderHeader();
}

function onClick(e: MouseEvent) {
  const t = e.target as HTMLElement;
  const tabEl = t.closest<HTMLElement>('[data-tab]');
  if (tabEl) { tab = tabEl.dataset.tab as Tab; renderHeader(); renderBody(); return; }
  const fam = t.closest<HTMLElement>('[data-family]');
  if (fam) { mixFamily = fam.dataset.family!; renderBody(); return; }
  const item = t.closest<HTMLElement>('[data-preset]');
  if (item) { const p = presetById(item.dataset.preset!); if (p) applyPreset(p); }
}

function onInput(e: Event) {
  const t = e.target as HTMLInputElement;
  if (t.classList.contains('gp-search')) { query = t.value; if (tab === 'custom') tab = 'standard'; renderHeader(); renderBody(); }
}

function onChange(e: Event) {
  const t = e.target as HTMLInputElement;
  const c = current();
  if (!c) return;
  if (t.classList.contains('gp-name')) {
    const name = t.value.trim() || c.name;
    store.applyMeta('Rename colour', (d) => { d.colors.find((x) => x.id === c.id)!.name = name; });
  } else if (t.classList.contains('gp-hex')) applyCustom({ hex: t.value });
  else if (t.classList.contains('gp-texture')) { applyCustom({ texture: t.value as TextureId }); renderBody(); }
  else if (t.classList.contains('gp-opacity')) applyCustom({ opacity: Number(t.value) });
  else if (t.classList.contains('gp-scale')) applyCustom({ textureScale: Number(t.value) });
}
