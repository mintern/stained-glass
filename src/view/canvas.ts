// The SVG drawing surface: layers, zoom/pan, and client↔document coordinate conversion.
// Document units are inches; the SVG viewBox is in inches too.
import type { Vec } from '../model/types.ts';
import { store } from '../app/store.ts';

const NS = 'http://www.w3.org/2000/svg';

export interface Layers {
  defs: SVGDefsElement;
  /** Light/backdrop behind the glass (realistic mode, later: photo simulation). */
  backdrop: SVGGElement;
  panes: SVGGElement;
  /** Reference image for tracing (over the glass, under the lead). */
  underlay: SVGGElement;
  came: SVGGElement;
  /** Inch grid (for reading coordinates off a reference). */
  grid: SVGGElement;
  labels: SVGGElement;
  /** Selection, handles, hover feedback, lint markers (owned by tools). */
  overlay: SVGGElement;
}

export class Canvas {
  readonly svg: SVGSVGElement;
  readonly layers: Layers;
  /** View transform: document point at the top-left of the viewport and pixels per inch. */
  private origin: Vec = [0, 0];
  private ppi = 10;
  private listeners = new Set<() => void>();

  readonly host: HTMLElement;

  constructor(host: HTMLElement) {
    this.host = host;
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.classList.add('canvas');
    this.svg.setAttribute('xmlns', NS);
    const mk = <K extends keyof SVGElementTagNameMap>(tag: K, cls: string) => {
      const el = document.createElementNS(NS, tag);
      el.setAttribute('class', cls);
      this.svg.appendChild(el);
      return el;
    };
    this.layers = {
      defs: mk('defs', 'defs'),
      backdrop: mk('g', 'layer-backdrop'),
      panes: mk('g', 'layer-panes'),
      underlay: mk('g', 'layer-underlay'),
      came: mk('g', 'layer-came'),
      grid: mk('g', 'layer-grid'),
      labels: mk('g', 'layer-labels'),
      overlay: mk('g', 'layer-overlay'),
    };
    host.appendChild(this.svg);
    new ResizeObserver(() => this.applyView()).observe(host);
    this.installNavigation();
  }

  /** Called whenever zoom/pan changes. */
  onViewChange(fn: () => void) { this.listeners.add(fn); }

  get pixelsPerInch() { return this.ppi; }

  /** Convert a pointer event position to document inches. */
  toDoc(clientX: number, clientY: number): Vec {
    const r = this.svg.getBoundingClientRect();
    return [this.origin[0] + (clientX - r.left) / this.ppi, this.origin[1] + (clientY - r.top) / this.ppi];
  }

  /** Convert screen pixels to inches (for hit tolerances and handle sizes). */
  px(n: number) { return n / this.ppi; }

  /** Fit the whole frame in view with a margin. */
  fit() {
    const { width: w, height: h } = store.doc.frame;
    const r = this.host.getBoundingClientRect();
    const margin = 40;
    this.ppi = Math.max(1, Math.min((r.width - margin * 2) / w, (r.height - margin * 2) / h));
    this.origin = [w / 2 - r.width / 2 / this.ppi, h / 2 - r.height / 2 / this.ppi];
    this.applyView();
  }

  zoomAt(clientX: number, clientY: number, factor: number) {
    const before = this.toDoc(clientX, clientY);
    this.ppi = Math.max(2, Math.min(400, this.ppi * factor));
    const after = this.toDoc(clientX, clientY);
    this.origin = [this.origin[0] + before[0] - after[0], this.origin[1] + before[1] - after[1]];
    this.applyView();
  }

  panBy(dxPx: number, dyPx: number) {
    this.origin = [this.origin[0] - dxPx / this.ppi, this.origin[1] - dyPx / this.ppi];
    this.applyView();
  }

  private applyView() {
    const r = this.host.getBoundingClientRect();
    if (!r.width) return;
    this.svg.setAttribute('viewBox', `${this.origin[0]} ${this.origin[1]} ${r.width / this.ppi} ${r.height / this.ppi}`);
    this.svg.style.setProperty('--px', String(1 / this.ppi)); // 1 screen px in inches, for CSS stroke widths
    for (const fn of this.listeners) fn();
  }

  /** Space-drag / middle-drag to pan, wheel to pan, Ctrl/Cmd/pinch-wheel to zoom. */
  private installNavigation() {
    let spaceDown = false;
    let panning: { x: number; y: number; id: number } | null = null;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !isTyping(e)) { spaceDown = true; this.svg.classList.add('grab'); e.preventDefault(); }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') { spaceDown = false; this.svg.classList.remove('grab'); }
    });
    // Capture phase so tools never see pan gestures.
    this.svg.addEventListener('pointerdown', (e) => {
      if (e.button === 1 || (e.button === 0 && spaceDown)) {
        panning = { x: e.clientX, y: e.clientY, id: e.pointerId };
        this.svg.setPointerCapture(e.pointerId);
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    }, true);
    this.svg.addEventListener('pointermove', (e) => {
      if (!panning || e.pointerId !== panning.id) return;
      this.panBy(e.clientX - panning.x, e.clientY - panning.y);
      panning.x = e.clientX; panning.y = e.clientY;
      e.stopImmediatePropagation();
    }, true);
    const end = (e: PointerEvent) => {
      if (!panning || e.pointerId !== panning.id) return;
      panning = null;
      e.stopImmediatePropagation();
    };
    this.svg.addEventListener('pointerup', end, true);
    this.svg.addEventListener('pointercancel', end, true);
    this.svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01));
      else this.panBy(-e.deltaX, -e.deltaY);
    }, { passive: false });
  }
}

export function isTyping(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

export function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}
