// File actions in the top bar: New, Open, Paste, Save / Save as, drag-and-drop,
// rename, Versions panel, and Export menu.
import { store } from '../app/store.ts';
import { DocError, emptyDoc, normalizeDoc } from '../model/doc.ts';
import { isTyping, type Canvas } from '../view/canvas.ts';
import { createVersionsPanel, snapshotBeforeReplace } from './versions.ts';
import { downloadBlob, exportPNG, exportScaleSVG, safeFilename } from './export.ts';
import { setUnderlayFromFile } from './reference.ts';

// Minimal typing for the File System Access API (Chromium only).
interface FileHandle { name: string; createWritable(): Promise<{ write(d: Blob | string): Promise<void>; close(): Promise<void> }> }
type SavePicker = (o: unknown) => Promise<FileHandle>;

let fileHandle: FileHandle | null = null;

export function installFiles(host: HTMLElement, canvas: Canvas): void {
  host.innerHTML = `
    <div class="menu-wrap">
      <button data-menu="file" aria-haspopup="true" title="New, open, paste or save a design">File</button>
      <div class="popover menu" data-pop="file" hidden>
        <button data-cmd="new">New blank design</button>
        <button data-cmd="open">Open file… <kbd>⌘O</kbd></button>
        <button data-cmd="paste">Paste design… <kbd>⌘V</kbd></button>
        <hr>
        <button data-cmd="save">Save <kbd>⌘S</kbd></button>
        <button data-cmd="saveas">Save as… <kbd>⇧⌘S</kbd></button>
      </div>
    </div>
    <button data-cmd="save" title="Save design file (⌘S)">Save</button>
    <div class="menu-wrap">
      <button data-menu="versions" aria-haspopup="true" title="Keep versions of ideas and switch between them">Versions</button>
      <div class="popover" data-pop="versions" hidden></div>
    </div>
    <div class="menu-wrap">
      <button data-menu="export" aria-haspopup="true" title="Export a picture, a true-scale drawing, or the design file">Export</button>
      <div class="popover menu" data-pop="export" hidden>
        <button data-cmd="png">Picture of the current view (PNG)</button>
        <button data-cmd="svg">True-scale drawing for your fabricator (SVG)</button>
        <button data-cmd="copy">Copy design file for an agent</button>
      </div>
    </div>
    <input type="file" accept=".json,application/json" hidden data-file>`;

  const fileInput = host.querySelector<HTMLInputElement>('[data-file]')!;
  const pops = new Map<string, HTMLElement>();
  host.querySelectorAll<HTMLElement>('[data-pop]').forEach((p) => pops.set(p.dataset.pop!, p));
  const closeAll = () => pops.forEach((p) => (p.hidden = true));
  const rerenderVersions = createVersionsPanel(pops.get('versions')!, closeAll);

  host.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    const menuBtn = t.closest<HTMLElement>('[data-menu]');
    if (menuBtn) {
      const pop = pops.get(menuBtn.dataset.menu!)!;
      const wasHidden = pop.hidden;
      closeAll();
      pop.hidden = !wasHidden;
      if (!pop.hidden && menuBtn.dataset.menu === 'versions') { rerenderVersions(); pop.querySelector('input')?.focus(); }
      return;
    }
    const cmd = t.closest<HTMLElement>('[data-cmd]')?.dataset.cmd;
    if (!cmd) return;
    closeAll();
    await run(cmd);
  });
  document.addEventListener('pointerdown', (e) => { if (!host.contains(e.target as Node)) closeAll(); });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && [...pops.values()].some((p) => !p.hidden)) { closeAll(); e.stopPropagation(); }
  }, true);

  const run = async (cmd: string) => {
    try {
      switch (cmd) {
        case 'new':
          snapshotBeforeReplace('Autosave before New');
          fileHandle = null;
          store.load(emptyDoc(), { keepHistory: true, label: 'New design' });
          store.setStatus('New blank design (your previous design was kept in Versions).');
          break;
        case 'open': fileInput.click(); break;
        case 'paste': showPasteDialog(); break;
        case 'save': await save(false); break;
        case 'saveas': await save(true); break;
        case 'png': {
          store.setStatus('Rendering PNG…');
          const blob = await exportPNG(canvas.svg, store.doc);
          downloadBlob(blob, `${safeFilename(store.doc.name)}-${store.ui.mode}.png`);
          store.setStatus('PNG exported.');
          break;
        }
        case 'svg': {
          const svg = exportScaleSVG(store.doc, store.slotted);
          downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${safeFilename(store.doc.name)}-full-size.svg`);
          store.setStatus('True-scale SVG exported (prints at actual size in inches).');
          break;
        }
        case 'copy':
          await navigator.clipboard.writeText(store.serialize());
          store.setStatus('Design JSON copied — paste it to an agent, or back here with ⌘V.');
          break;
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') return; // user cancelled a picker
      showError(`${cmd} failed`, (err as Error).message);
    }
  };

  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (f) await loadFile(f);
  });

  // Keyboard: Cmd-S / Shift-Cmd-S / Cmd-O.
  window.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (!mod || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); run(e.shiftKey ? 'saveas' : 'save'); }
    else if (k === 'o' && !isTyping(e)) { e.preventDefault(); run('open'); }
  });

  // Paste a design anywhere (outside text fields).
  window.addEventListener('paste', (e) => {
    if (isTyping(e)) return;
    const text = e.clipboardData?.getData('text/plain')?.trim();
    if (!text || !text.startsWith('{')) return;
    e.preventDefault();
    loadText(text, 'Pasted design');
  });

  // Drag and drop a .json file (a design) or an image (a reference to trace) onto the window.
  window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    document.body.classList.add('drop-target');
  });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop-target'); });
  window.addEventListener('drop', async (e) => {
    document.body.classList.remove('drop-target');
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault();
    if (f.type.startsWith('image/')) await setUnderlayFromFile(f);
    else await loadFile(f);
  });

  installRename();
}

async function loadFile(f: File) {
  loadText(await f.text(), f.name);
  fileHandle = null;
}

/** Load design text; on failure show the error and leave the current design untouched. */
export function loadText(text: string, source: string): boolean {
  try {
    normalizeDoc(text); // validate first, so a bad file never replaces anything
  } catch (err) {
    showError(`Couldn't load ${source}`, err instanceof DocError ? err.message : String((err as Error).message));
    return false;
  }
  snapshotBeforeReplace('Autosave before loading');
  store.load(text, { keepHistory: true, label: `Load ${source}` });
  store.setStatus(`Loaded ${source}. (⌘Z undoes the load.)`);
  return true;
}

async function save(saveAs: boolean) {
  const json = store.serialize();
  const name = `${safeFilename(store.doc.name)}.json`;
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (picker) {
    if (!fileHandle || saveAs) {
      fileHandle = await picker({ suggestedName: name, types: [{ description: 'Stained glass design', accept: { 'application/json': ['.json'] } }] });
    }
    const w = await fileHandle.createWritable();
    await w.write(json);
    await w.close();
    store.setStatus(`Saved to ${fileHandle.name}`);
  } else {
    downloadBlob(new Blob([json], { type: 'application/json' }), name);
    store.setStatus(`Downloaded ${name}`);
  }
}

// ---------------- dialogs ----------------

function dialog(html: string, cls = ''): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.className = 'sg-dialog ' + cls;
  d.innerHTML = html;
  document.body.appendChild(d);
  d.addEventListener('close', () => d.remove());
  d.showModal();
  return d;
}

export function showError(title: string, message: string) {
  store.setStatus(`${title}: ${message}`);
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
  const d = dialog(`<form method="dialog"><h2>${esc(title)}</h2><pre class="err">${esc(message)}</pre><div class="row"><button class="primary" value="ok">OK</button></div></form>`, 'error');
  d.querySelector('button')?.focus();
}

function showPasteDialog() {
  const d = dialog(`
    <form method="dialog">
      <h2>Paste a design</h2>
      <p>Paste design JSON (from a saved file or an agent). Your current design is kept in Versions.</p>
      <textarea rows="14" spellcheck="false" placeholder='{ "format": "stained-glass-design/1", ... }'></textarea>
      <div class="row"><button value="cancel">Cancel</button><button class="primary" value="load">Load</button></div>
    </form>`, 'paste');
  const ta = d.querySelector('textarea')!;
  ta.focus();
  d.querySelector('form')!.addEventListener('submit', (e) => {
    const submitter = (e as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.value !== 'load') return;
    if (!loadText(ta.value, 'pasted design')) e.preventDefault();
  });
}

function installRename() {
  const el = document.getElementById('doc-name');
  if (!el) return;
  el.title = 'Click to rename';
  el.classList.add('renamable');
  el.addEventListener('click', () => {
    if (el.querySelector('input')) return;
    const input = document.createElement('input');
    input.value = store.doc.name;
    input.className = 'rename';
    input.setAttribute('aria-label', 'Design name');
    el.textContent = '';
    el.appendChild(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      if (commit && name && name !== store.doc.name) store.applyMeta('Rename design', (d) => { d.name = name; });
      el.textContent = store.doc.name;
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
      e.stopPropagation();
    });
    input.addEventListener('blur', () => finish(true));
  });
  // applyMeta emits 'slots'; keep the name in sync on undo/redo too.
  store.subscribe((k) => { if ((k === 'slots' || k === 'load') && !el.querySelector('input')) el.textContent = store.doc.name; });
}
