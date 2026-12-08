// Reference image ("underlay") for tracing: an image of the panel you want to adapt, stretched to
// fill the opening and drawn over the glass but under the lead lines, plus an inch grid.
// A photo taken at an angle is straightened in the app: Reference → Align corners (align-reference.ts).
import { store, type Underlay } from '../app/store.ts';
import { isTyping } from '../view/canvas.ts';
import { alignReference } from './align-reference.ts';

/** Longest side kept of a new image: plenty to place corners on, small enough to remember. */
const MAX_SOURCE = 2400;

const KEY = 'sg.underlay';

export function installReference(host: HTMLElement): void {
  const wrap = document.createElement('div');
  wrap.className = 'menu-wrap';
  wrap.innerHTML = `
    <button data-ref-menu aria-haspopup="true" title="Show a reference image under the lead lines, for tracing (R shows/hides)">Reference</button>
    <div class="popover ref-pop" hidden>
      <p class="ref-hint">An image of the panel you want to trace, fitted to the opening. After choosing it,
        drag its corners onto the corners of the glass. You can also drop an image on the window.</p>
      <div class="ref-row"><button data-act="choose" class="primary">Choose image…</button><span class="ref-name"></span></div>
      <div class="ref-row"><button data-act="align">Align corners…</button></div>
      <label class="ref-row">Opacity <input type="range" min="5" max="100" step="5" data-opacity></label>
      <label class="ref-row"><input type="checkbox" data-visible> Show reference <kbd>R</kbd></label>
      <label class="ref-row"><input type="checkbox" data-grid> Inch grid <kbd>G</kbd></label>
      <div class="ref-row"><button data-act="remove" class="danger">Remove reference</button></div>
    </div>
    <input type="file" accept="image/*" hidden data-ref-file>`;
  host.prepend(wrap);
  const pop = wrap.querySelector<HTMLElement>('.ref-pop')!;
  const file = wrap.querySelector<HTMLInputElement>('[data-ref-file]')!;
  const opacity = wrap.querySelector<HTMLInputElement>('[data-opacity]')!;
  const visible = wrap.querySelector<HTMLInputElement>('[data-visible]')!;
  const grid = wrap.querySelector<HTMLInputElement>('[data-grid]')!;
  const btn = wrap.querySelector<HTMLButtonElement>('[data-ref-menu]')!;

  const sync = () => {
    const u = store.ui.underlay;
    wrap.querySelector('.ref-name')!.textContent = u ? u.name : 'none';
    opacity.value = String(Math.round((u?.opacity ?? 0.5) * 100));
    opacity.disabled = visible.disabled = !u;
    wrap.querySelector<HTMLButtonElement>('[data-act="remove"]')!.disabled = !u;
    wrap.querySelector<HTMLButtonElement>('[data-act="align"]')!.disabled = !u;
    visible.checked = !!u?.visible;
    grid.checked = store.ui.showGrid;
    btn.classList.toggle('on', !!u?.visible || store.ui.showGrid);
  };
  store.subscribe((k) => { if (k === 'ui') sync(); });

  btn.addEventListener('click', () => { pop.hidden = !pop.hidden; });
  document.addEventListener('pointerdown', (e) => { if (!wrap.contains(e.target as Node)) pop.hidden = true; });
  wrap.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'choose') file.click();
    if (act === 'remove') setUnderlay(null);
    if (act === 'align') { pop.hidden = true; void openAligner(); }
  });
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (f) await setUnderlayFromFile(f);
    file.value = '';
  });
  opacity.addEventListener('input', () => patch({ opacity: Number(opacity.value) / 100 }));
  visible.addEventListener('change', () => patch({ visible: visible.checked }));
  grid.addEventListener('change', () => store.setUI({ showGrid: grid.checked }));

  window.addEventListener('keydown', (e) => {
    if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'r') {
      if (!store.ui.underlay) { store.setStatus('No reference image yet: Reference → Choose image…, or drop one on the window.'); return; }
      patch({ visible: !store.ui.underlay.visible });
    } else if (k === 'g') store.setUI({ showGrid: !store.ui.showGrid });
  });

  restore();
  sync();
}

function patch(p: Partial<Underlay>) {
  const u = store.ui.underlay;
  if (!u) return;
  setUnderlay({ ...u, ...p });
}

export function setUnderlay(u: Underlay | null): void {
  store.setUI({ underlay: u });
  if (!u) { localStorage.removeItem(KEY); return; }
  try {
    localStorage.setItem(KEY, JSON.stringify(u));
  } catch {
    // Too big with the original kept for re-aligning: remember just the straightened image.
    try {
      const { source: _s, corners: _c, ...slim } = u;
      localStorage.setItem(KEY, JSON.stringify(slim));
      store.setStatus('Reference image shown. After a reload, Align corners will start from the straightened image.');
    } catch {
      localStorage.removeItem(KEY);
      store.setStatus('Reference image shown, but it is too large to remember after a reload.');
    }
  }
}

/** Open the corner aligner on the current reference. */
export async function openAligner(): Promise<void> {
  await alignReference((u) => {
    setUnderlay(u);
    store.setStatus(`Reference aligned: ${u.name}. R shows/hides it; G toggles the inch grid.`);
  });
}

export async function setUnderlayFromFile(f: File): Promise<void> {
  const src = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(f);
  });
  const source = await shrink(src);
  setUnderlay({ src: source, source, name: f.name, opacity: store.ui.underlay?.opacity ?? 0.5, visible: true });
  store.setStatus(`Reference: ${f.name}. Drag the corners onto the glass (or Use whole image if it's already straight), then Apply.`);
  await openAligner();
}

/** Re-encode a large image at most MAX_SOURCE px on its long side (small ones are kept as they are). */
async function shrink(src: string): Promise<string> {
  const img = new Image();
  img.src = src;
  try { await img.decode(); } catch { return src; }
  const w = img.naturalWidth, h = img.naturalHeight, k = MAX_SOURCE / Math.max(w, h);
  if (k >= 1 && src.length < 1.5e6) return src;
  const c = document.createElement('canvas');
  c.width = Math.round(w * Math.min(1, k)); c.height = Math.round(h * Math.min(1, k));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.9);
}

function restore() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) store.setUI({ underlay: JSON.parse(raw) as Underlay });
  } catch { /* ignore */ }
}
