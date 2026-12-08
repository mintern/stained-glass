// Headless rendering shared by tools/render.ts, tools/sheet.ts, tools/build.ts and tools/rectify.ts:
// one Chromium + one local server for the app, reused for every image.
import { chromium, type Browser, type Page } from 'playwright';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { normalizeDoc } from '../../src/model/doc.ts';

export type Mode = 'schematic' | 'realistic';

export interface RenderOptions {
  mode: Mode;
  numbers?: boolean;
  /** Output width in pixels (opening plus a small margin). */
  width?: number;
  /** Reference image to draw over the glass, under the lead (a data: URL). */
  underlay?: { src: string; opacity?: number };
  /** Inch grid with labels every 5". */
  grid?: boolean;
}

export interface RenderInfo { panes: number; strokes: number; dangling: number }

const root = resolve(import.meta.dirname, '../..');
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
};

/** Read an image file as a data: URL. */
export async function dataUrl(file: string): Promise<string> {
  const type = TYPES[extname(file).toLowerCase()];
  if (!type?.startsWith('image/')) throw new Error(`${file}: not a PNG/JPEG/WebP/GIF image`);
  return `data:${type};base64,${(await readFile(file)).toString('base64')}`;
}

export class Renderer {
  private browser: Browser;
  private server: Server;
  private port: number;
  private app: Page;
  private constructor(browser: Browser, server: Server, port: number, app: Page) {
    this.browser = browser; this.server = server; this.port = port; this.app = app;
  }

  static async open(): Promise<Renderer> {
    execFileSync('node', [join(root, 'scripts/build.ts')], { stdio: 'ignore' });
    const server = createServer(async (req, res) => {
      const p = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
      try {
        const body = await readFile(join(root, p === '/' ? 'index.html' : p));
        res.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream' }).end(body);
      } catch { res.writeHead(404).end(); }
    }).listen(0);
    await new Promise((r) => server.once('listening', r));
    const port = (server.address() as { port: number }).port;
    const browser = await chromium.launch();
    const app = await browser.newPage({ deviceScaleFactor: 1 });
    const r = new Renderer(browser, server, port, app);
    app.on('pageerror', (e) => r.errors.push(String(e)));
    app.on('console', (m) => { if (m.type() === 'error') r.errors.push(m.text()); });
    await app.goto(`http://localhost:${port}/index.html`);
    await app.waitForFunction(() => (window as any).sg?.ready);
    // Hide the app chrome so the stage is the whole viewport.
    await app.addStyleTag({ content: '#topbar,#toolbar,#sidebar,#statusbar{display:none!important} body{display:block} #workspace{display:block;height:100vh} #stage{height:100vh}' });
    return r;
  }

  /** Page errors seen so far (render failures). */
  errors: string[] = [];

  /** Render a design (JSON text) to PNG bytes, cropped to the opening. */
  async design(json: string, o: RenderOptions): Promise<{ png: Buffer; info: RenderInfo }> {
    const doc = normalizeDoc(json); // fail fast with a readable error
    const width = Math.max(120, o.width ?? 700);
    const margin = 40;
    const vw = width + 2 * margin - 2 * 12;
    const vh = Math.round((vw - 2 * margin) * (doc.frame.height / doc.frame.width)) + 2 * margin;
    await this.app.setViewportSize({ width: vw, height: vh });
    await this.app.evaluate(([d, o]) => {
      const { store, canvas } = (window as any).sg;
      store.load(d);
      store.setUI({
        showNumbers: !!o.numbers, mode: o.mode, hover: null, pinned: null, showGrid: !!o.grid,
        underlay: o.underlay ? { src: o.underlay.src, name: 'reference', opacity: o.underlay.opacity ?? 0.5, visible: true } : null,
      });
      store.select({});
      store.flush();
      canvas.fit();
      store.flush();
    }, [json, o] as const);
    await this.app.waitForTimeout(o.mode === 'realistic' ? 400 : 150);
    const box = await this.app.evaluate(() => {
      const r = (document.querySelector('.frame-came') ?? document.querySelector('.layer-panes'))!.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    });
    const pad = 12;
    const clip = { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: Math.min(vw, box.width + 2 * pad), height: Math.min(vh, box.height + 2 * pad) };
    const png = await this.app.screenshot({ clip });
    const info = await this.app.evaluate(() => {
      const { store } = (window as any).sg;
      return { panes: store.slotted.length, strokes: store.doc.strokes.length, dangling: store.arrangement.junctions.filter((j: any) => j.degree === 1).length };
    });
    return { png, info };
  }

  /** Screenshot an arbitrary HTML page (full page) at a viewport width. */
  async html(html: string, width: number): Promise<Buffer> {
    const page = await this.browser.newPage({ viewport: { width, height: 200 }, deviceScaleFactor: 1 });
    try {
      await page.setContent(html, { waitUntil: 'load' });
      return await page.screenshot({ fullPage: true });
    } finally { await page.close(); }
  }

  /** Run a function in a blank page (for canvas image processing). */
  async compute<A, R>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R> {
    const page = await this.browser.newPage();
    try {
      await page.goto(`http://localhost:${this.port}/index.html`); // same-origin, so canvases aren't tainted
      return await page.evaluate(fn as any, arg) as R;
    } finally { await page.close(); }
  }

  async close() {
    await this.browser.close();
    this.server.close();
  }
}

/** Lay out images in a grid with captions; returns the HTML for Renderer.html(). */
export function gridHtml(items: { src: string; title: string; caption?: string }[], opts: { cols: number; cellWidth: number; heading?: string; bg?: string }): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  return `<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; padding: 16px; background: ${opts.bg ?? '#f3f1ec'}; font: 13px/1.35 -apple-system, system-ui, sans-serif; color: #222; }
    h1 { font-size: 16px; margin: 0 0 12px; }
    .g { display: grid; grid-template-columns: repeat(${opts.cols}, ${opts.cellWidth}px); gap: 14px; align-items: start; }
    figure { margin: 0; } img { width: 100%; display: block; }
    figcaption { margin-top: 4px; } .t { font-weight: 650; } .c { color: #555; font-size: 12px; white-space: pre-line; }
  </style>${opts.heading ? `<h1>${esc(opts.heading)}</h1>` : ''}<div class="g">${items.map((i) =>
    `<figure><img src="${i.src}"><figcaption><div class="t">${esc(i.title)}</div>${i.caption ? `<div class="c">${esc(i.caption)}</div>` : ''}</figcaption></figure>`).join('')}</div>`;
}

export const pngDataUrl = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
