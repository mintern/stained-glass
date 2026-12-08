// Reference image ("underlay") for tracing: an image of the panel you want to adapt, stretched to
// fill the opening and drawn over the glass but under the lead lines, plus an inch grid.
// Use a straightened, cropped image (see tools/rectify.ts); a photo taken at an angle won't line up.
import { store, type Underlay } from '../app/store.ts';
import { isTyping } from '../view/canvas.ts';

const KEY = 'sg.underlay';

export function installReference(host: HTMLElement): void {
  const wrap = document.createElement('div');
  wrap.className = 'menu-wrap';
  wrap.innerHTML = `
    <button data-ref-menu aria-haspopup="true" title="Show a reference image under the lead lines, for tracing (R shows/hides)">Reference</button>
    <div class="popover ref-pop" hidden>
      <p class="ref-hint">An image of the panel you want to trace, stretched to fill the opening. Straighten
        and crop photos first (<code>tools/rectify.ts</code>). You can also drop an image on the window.</p>
      <div class="ref-row"><button data-act="choose" class="primary">Choose image…</button><span class="ref-name"></span></div>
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
  try {
    if (u) localStorage.setItem(KEY, JSON.stringify(u));
    else localStorage.removeItem(KEY);
  } catch {
    store.setStatus('Reference image shown, but it is too large to remember after a reload.');
  }
}

export async function setUnderlayFromFile(f: File): Promise<void> {
  const src = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(f);
  });
  setUnderlay({ src, name: f.name, opacity: store.ui.underlay?.opacity ?? 0.5, visible: true });
  store.setStatus(`Reference: ${f.name}. R shows/hides it; G toggles the inch grid.`);
}

function restore() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) store.setUI({ underlay: JSON.parse(raw) as Underlay });
  } catch { /* ignore */ }
}
