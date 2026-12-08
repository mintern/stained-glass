// App entry: wires the store, canvas, renderer and UI modules together.
import { store } from './app/store.ts';
import { Canvas, isTyping } from './view/canvas.ts';
import { installRenderer } from './view/render.ts';
import { installTools } from './tools/index.ts';
import { installPalette } from './ui/palette.ts';
import { installFiles } from './ui/files.ts';
import { installReference } from './ui/reference.ts';

const $ = (id: string) => document.getElementById(id)!;

async function main() {
  const canvas = new Canvas($('stage'));
  installRenderer(canvas);
  installTools(canvas, $('toolbar'), $('help-actions'));
  installPalette($('palette'));
  installFiles($('file-actions'), canvas);
  installViewActions(canvas);
  installReference($('view-actions'));
  installGlobalKeys(canvas);

  // Initial design: ?design=path.json, else autosave, else the sample.
  const param = new URLSearchParams(location.search).get('design');
  if (param) await loadUrl(param);
  else if (!store.restoreAutosave()) await loadUrl('designs/sample-flow.json');
  canvas.fit();

  store.subscribe((k) => {
    if (k === 'load' || k === 'doc') $('doc-name').textContent = store.doc.name;
    if (k === 'load') requestAnimationFrame(() => canvas.fit());
    if (k === 'ui') $('status').textContent = store.ui.status;
  });
  $('doc-name').textContent = store.doc.name;
  canvas.svg.addEventListener('pointermove', (e) => {
    const [x, y] = canvas.toDoc(e.clientX, e.clientY);
    $('coords').textContent = `${x.toFixed(2)}″, ${y.toFixed(2)}″`;
  });

  // Hooks for automated rendering/testing (tools/render.ts, Playwright).
  Object.assign(window as any, { sg: { store, canvas, ready: true } });
  document.body.dataset.ready = 'true';
}

async function loadUrl(url: string) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    store.load(await res.text());
  } catch (e) {
    store.load({});
    store.setStatus(`Could not load ${url}: ${(e as Error).message}`);
  }
}

function installViewActions(canvas: Canvas) {
  const host = $('view-actions');
  host.innerHTML = `
    <div class="seg" role="group" aria-label="View mode">
      <button data-mode="schematic" title="Flat colours, like a fabrication drawing (M switches)">Schematic</button>
      <button data-mode="realistic" title="Textured glass with daylight behind it (M switches)">Realistic</button>
    </div>
    <button id="btn-numbers" class="icon-toggle" title="Show slot numbers on the panes (N)" aria-label="Slot numbers">1 2 3</button>
    <button id="btn-fit" class="quiet" title="Fit the door in the window (⌘0)">Fit</button>`;
  const sync = () => {
    host.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === store.ui.mode));
    $('btn-numbers').classList.toggle('on', store.ui.showNumbers);
  };
  host.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.mode) store.setUI({ mode: b.dataset.mode as 'schematic' | 'realistic' });
    if (b.id === 'btn-numbers') store.setUI({ showNumbers: !store.ui.showNumbers });
    if (b.id === 'btn-fit') canvas.fit();
  });
  store.subscribe((k) => { if (k === 'ui') sync(); });
  sync();
}

function installGlobalKeys(canvas: Canvas) {
  window.addEventListener('keydown', (e) => {
    if (isTyping(e)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); store.redo(); }
    else if (mod && e.key === '0') { e.preventDefault(); canvas.fit(); }
    else if (!mod && !e.altKey && e.key.toLowerCase() === 'm') store.setUI({ mode: store.ui.mode === 'schematic' ? 'realistic' : 'schematic' });
    else if (!mod && !e.altKey && e.key.toLowerCase() === 'n') store.setUI({ showNumbers: !store.ui.showNumbers });
  });
}

main();
