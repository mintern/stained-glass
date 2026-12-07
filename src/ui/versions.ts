// Named design versions kept in the browser (localStorage), so you can keep several ideas
// and switch between them. Each version stores the full design JSON plus a small thumbnail.
import { store } from '../app/store.ts';
import { normalizeDoc } from '../model/doc.ts';
import { thumbnailSVG } from './export.ts';

export interface Version {
  id: string;
  name: string;
  savedAt: number;
  /** Serialized design JSON. */
  doc: string;
  /** Thumbnail SVG markup. */
  thumb: string;
  /** Created automatically (before switching / new). */
  auto?: boolean;
}

const KEY = 'sg.versions';
const MAX_AUTO = 10;

export function listVersions(): Version[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

function writeVersions(vs: Version[]) {
  // Keep only the newest MAX_AUTO automatic snapshots.
  let auto = 0;
  const kept = vs.filter((v) => !v.auto || ++auto <= MAX_AUTO);
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    store.setStatus('Browser storage is full — delete some versions or save designs to files.');
    throw new Error('Version storage full');
  }
}

const canonical = (json: string) => { try { return JSON.stringify(normalizeDoc(json)); } catch { return json; } };

/** Save the current design as a new version (newest first). */
export function saveVersion(name: string, opts: { auto?: boolean } = {}): Version {
  const json = store.serialize();
  const v: Version = {
    id: 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: name.trim() || store.doc.name || 'Untitled',
    savedAt: Date.now(),
    doc: json,
    thumb: thumbnailSVG(store.doc),
    auto: opts.auto || undefined,
  };
  writeVersions([v, ...listVersions()]);
  return v;
}

/** True if the current design is identical to some saved version. */
export function currentIsSaved(): boolean {
  const cur = canonical(store.serialize());
  return listVersions().some((v) => canonical(v.doc) === cur);
}

/** Snapshot the current design (if not already saved) before it gets replaced. */
export function snapshotBeforeReplace(reason = 'Autosave before switching'): void {
  if (!store.doc.strokes.length && store.doc.name === 'Untitled') return; // nothing worth keeping
  if (currentIsSaved()) return;
  try { saveVersion(`${store.doc.name} — ${reason}`, { auto: true }); } catch { /* storage full: proceed anyway */ }
}

export function openVersion(id: string) {
  const v = listVersions().find((x) => x.id === id);
  if (!v) return;
  snapshotBeforeReplace();
  store.load(v.doc, { keepHistory: true, label: `Open version "${v.name}"` });
  store.setStatus(`Opened version "${v.name}"`);
}

export function renameVersion(id: string, name: string) {
  writeVersions(listVersions().map((v) => (v.id === id ? { ...v, name: name.trim() || v.name, auto: undefined } : v)));
}

export function deleteVersion(id: string) {
  writeVersions(listVersions().filter((v) => v.id !== id));
}

export function duplicateVersion(id: string) {
  const vs = listVersions();
  const i = vs.findIndex((v) => v.id === id);
  if (i < 0) return;
  const copy: Version = { ...vs[i], id: 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: vs[i].name + ' copy', savedAt: Date.now(), auto: undefined };
  vs.splice(i, 0, copy);
  writeVersions(vs);
}

// ---------------- UI ----------------

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function when(t: number): string {
  const d = new Date(t);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** Build the versions popover panel; returns a function that re-renders it. */
export function createVersionsPanel(panel: HTMLElement, close: () => void): () => void {
  panel.classList.add('versions-panel');
  const render = () => {
    const vs = listVersions();
    panel.innerHTML = `
      <form class="vp-save">
        <input name="name" placeholder="Version name, e.g. “Blue sweep, amber circles”" aria-label="Version name">
        <button type="submit" class="primary">Save version</button>
      </form>
      <div class="vp-list">${vs.length ? '' : '<p class="vp-empty">No saved versions yet. Save one to keep this idea while you try another.</p>'}
      ${vs.map((v) => `
        <div class="vp-item${v.auto ? ' auto' : ''}" data-id="${v.id}">
          <button class="vp-thumb" data-act="open" title="Open this version">${v.thumb}</button>
          <div class="vp-meta">
            <div class="vp-name" title="${esc(v.name)}">${esc(v.name)}</div>
            <div class="vp-date">${v.auto ? 'Saved automatically ' : 'Saved '}${when(v.savedAt)}</div>
            <div class="vp-acts">
              <button data-act="open">Open</button>
              <button data-act="rename">Rename</button>
              <button data-act="dup">Duplicate</button>
              <button data-act="del" class="danger">Delete</button>
            </div>
          </div>
        </div>`).join('')}
      </div>`;
    const input = panel.querySelector<HTMLInputElement>('input[name=name]')!;
    input.value = '';
    input.placeholder = 'Name this version';
    input.title = `Leave blank to use “${store.doc.name}”`;
  };
  panel.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = panel.querySelector<HTMLInputElement>('input[name=name]')!;
    try {
      const v = saveVersion(input.value);
      store.setStatus(`Saved version "${v.name}"`);
    } catch { /* status already set */ }
    render();
  });
  panel.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    const item = btn?.closest<HTMLElement>('.vp-item');
    if (!btn || !item) return;
    const id = item.dataset.id!;
    const act = btn.dataset.act;
    if (act === 'open') { openVersion(id); close(); return; }
    if (act === 'rename') {
      const v = listVersions().find((x) => x.id === id);
      const name = prompt('Rename version', v?.name ?? '');
      if (name != null) renameVersion(id, name);
    }
    if (act === 'dup') duplicateVersion(id);
    if (act === 'del') {
      const v = listVersions().find((x) => x.id === id);
      if (confirm(`Delete version "${v?.name}"? This can't be undone.`)) deleteVersion(id);
    }
    render();
  });
  render();
  return render;
}
