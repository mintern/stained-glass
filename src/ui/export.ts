// Exports: true-scale SVG (for a fabricator), high-resolution PNG of the current view,
// and standalone SVG builders reused for version thumbnails.
import type { DesignDoc } from '../model/types.ts';
import { buildArrangement, panePathD } from '../model/arrangement.ts';
import { slotsForDoc, type SlottedPane } from '../model/panes.ts';
import { strokePathD } from '../model/bezier.ts';
import { frameStroke } from '../model/doc.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (x: number) => (Math.round(x * 1000) / 1000).toString();

/** Inches as a friendly fraction string (nearest 1/32), e.g. 25.875 → 25-7/8", 0.21875 → 7/32". */
export function inchesLabel(x: number): string {
  const whole = Math.floor(x + 1e-9);
  const parts = Math.round((x - whole) * 32);
  if (parts === 0) return `${whole}"`;
  if (parts === 32) return `${whole + 1}"`;
  let n = parts, d = 32;
  while (n % 2 === 0) { n /= 2; d /= 2; }
  return whole ? `${whole}-${n}/${d}"` : `${n}/${d}"`;
}

/** Slotted panes for an arbitrary doc (not the live one). */
export function slottedFor(doc: DesignDoc): SlottedPane[] {
  return slotsForDoc(doc, buildArrangement(doc));
}

function colorOf(doc: DesignDoc, slotId: number) {
  const slot = doc.slots.find((s) => s.id === slotId);
  return doc.colors.find((c) => c.id === slot?.color) ?? doc.colors[0];
}

/** Panes + came as SVG markup in inch coordinates (no outer <svg>). */
export function designBody(doc: DesignDoc, slotted: SlottedPane[], idPrefix = 'x'): string {
  const w = doc.caming.width;
  let s = '';
  for (const sp of slotted) s += `<path d="${panePathD(sp.pane)}" fill="${colorOf(doc, sp.slot).hex}" fill-rule="evenodd"/>`;
  s += `<clipPath id="${idPrefix}-clip"><rect x="0" y="0" width="${doc.frame.width}" height="${doc.frame.height}"/></clipPath>`;
  s += `<g clip-path="url(#${idPrefix}-clip)" fill="none" stroke="#151515" stroke-linecap="round" stroke-linejoin="round">`;
  for (const st of doc.strokes) s += `<path d="${strokePathD(st)}" stroke-width="${fmt(st.width ?? w)}"/>`;
  s += `</g><path d="${strokePathD(frameStroke(doc))}" fill="none" stroke="#151515" stroke-width="${fmt(w * 2)}"/>`;
  return s;
}

/** Small thumbnail SVG (for the versions list). */
export function thumbnailSVG(doc: DesignDoc, heightPx = 96): string {
  const { width: W, height: H } = doc.frame;
  const pad = doc.caming.width;
  const id = 't' + Math.random().toString(36).slice(2, 8);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${W + 2 * pad} ${H + 2 * pad}" height="${heightPx}" width="${Math.round((heightPx * (W + 2 * pad)) / (H + 2 * pad))}">${designBody(doc, slottedFor(doc), id)}</svg>`;
}

/**
 * True-scale fabrication-style SVG: the opening at real size in inches, plus a title block
 * with dimensions and a glass legend (slot → colour, texture, catalogue code, pane count).
 */
export function exportScaleSVG(doc: DesignDoc, slotted: SlottedPane[]): string {
  const { width: W, height: H } = doc.frame;
  const m = 1; // margin, inches
  const fs = 0.32; // legend font size, inches
  const line = fs * 1.5;

  // Legend rows: slots that are actually used.
  const counts = new Map<number, { n: number; area: number }>();
  for (const sp of slotted) {
    const c = counts.get(sp.slot) ?? { n: 0, area: 0 };
    c.n++; c.area += sp.pane.area;
    counts.set(sp.slot, c);
  }
  const used = doc.slots.filter((s) => counts.has(s.id));
  // Group by colour (fabricators order by glass, not by slot).
  const byColor = new Map<string, { slots: number[]; n: number; area: number }>();
  for (const s of used) {
    const g = byColor.get(s.color) ?? { slots: [], n: 0, area: 0 };
    const c = counts.get(s.id)!;
    g.slots.push(s.id); g.n += c.n; g.area += c.area;
    byColor.set(s.color, g);
  }
  const rows = [...byColor.entries()].map(([cid, g]) => {
    const c = doc.colors.find((x) => x.id === cid)!;
    return { c, ...g };
  });

  const legendH = line * (rows.length + 6);
  const totalW = W + 2 * m;
  const totalH = H + 2 * m + legendH;
  const camingLabel = `${inchesLabel(doc.caming.width)} ${doc.caming.profile} came, ${doc.caming.finish}`;

  let legend = `<g font-family="Helvetica, Arial, sans-serif" font-size="${fs}" fill="#111">`;
  let y = H + m + line * 1.8;
  legend += `<text x="0" y="${y}" font-weight="bold" font-size="${fs * 1.2}">${esc(doc.name)}</text>`;
  y += line;
  legend += `<text x="0" y="${y}">Opening: ${inchesLabel(W)} × ${inchesLabel(H)} (${fmt(W)} in × ${fmt(H)} in) — ${slotted.length} pieces — ${esc(camingLabel)}</text>`;
  y += line * 1.4;
  legend += `<text x="0" y="${y}" font-weight="bold">GLASS TYPES</text>`;
  for (const r of rows) {
    y += line;
    const code = r.c.glass ? ` [${esc(r.c.glass)}]` : '';
    legend += `<rect x="0" y="${y - fs * 0.85}" width="${fs * 1.6}" height="${fs}" fill="${r.c.hex}" stroke="#111" stroke-width="0.02"/>`;
    legend += `<text x="${fs * 2.1}" y="${y}">${esc(r.c.name)} — ${esc(r.c.texture)}${code} — slots ${r.slots.join(', ')} — ${r.n} piece${r.n === 1 ? '' : 's'}, ${fmt(Math.round(r.area * 10) / 10)} sq in</text>`;
  }
  legend += '</g>';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(totalW)}in" height="${fmt(totalH)}in" viewBox="${-m} ${-m} ${fmt(totalW)} ${fmt(totalH)}">
<title>${esc(doc.name)}</title>
<rect x="${-m}" y="${-m}" width="${fmt(totalW)}" height="${fmt(totalH)}" fill="#fff"/>
${designBody(doc, slotted, 'fab')}
${legend}
</svg>
`;
}

/**
 * Standalone SVG of the live canvas in its current view mode, framed to the opening.
 * Inlines the page's stylesheets so classes (came, realistic effects) render outside the page.
 */
export function liveCanvasSVG(svg: SVGSVGElement, doc: DesignDoc, pxPerInch: number): { markup: string; width: number; height: number } {
  const pad = doc.caming.width * 2;
  const vb = [-pad, -pad, doc.frame.width + 2 * pad, doc.frame.height + 2 * pad];
  const width = Math.round(vb[2] * pxPerInch), height = Math.round(vb[3] * pxPerInch);
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('viewBox', vb.join(' '));
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.style.setProperty('--px', String(1 / pxPerInch));
  // Drop transient UI: overlay, highlight dimming, selection.
  clone.querySelector('.layer-overlay')?.replaceChildren();
  clone.querySelector('.layer-panes')?.classList.remove('has-highlight');
  clone.querySelectorAll('.selected,.hl').forEach((el) => el.classList.remove('selected', 'hl'));
  // Background as a rect (CSS backgrounds don't survive rasterisation reliably).
  const bg = getComputedStyle(svg).backgroundColor;
  const NS = 'http://www.w3.org/2000/svg';
  const rect = document.createElementNS(NS, 'rect');
  rect.setAttribute('x', String(vb[0])); rect.setAttribute('y', String(vb[1]));
  rect.setAttribute('width', String(vb[2])); rect.setAttribute('height', String(vb[3]));
  rect.setAttribute('fill', bg && bg !== 'rgba(0, 0, 0, 0)' ? bg : '#ffffff');
  clone.insertBefore(rect, clone.firstChild);
  // Inline CSS rules from same-origin stylesheets.
  let css = '';
  for (const sheet of Array.from(document.styleSheets)) {
    try { for (const r of Array.from(sheet.cssRules)) css += r.cssText + '\n'; } catch { /* cross-origin */ }
  }
  const style = document.createElementNS(NS, 'style');
  style.textContent = css;
  clone.insertBefore(style, clone.firstChild);
  return { markup: new XMLSerializer().serializeToString(clone), width, height };
}

/** Rasterise an SVG string to a PNG blob. */
export async function svgToPng(markup: string, width: number, height: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('SVG failed to rasterise')); img.src = url; });
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG encoding failed'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** PNG of the live canvas (current mode). Default ~60 px per inch → ~1600 × 3400 px. */
export async function exportPNG(svg: SVGSVGElement, doc: DesignDoc, pxPerInch = 60): Promise<Blob> {
  const { markup, width, height } = liveCanvasSVG(svg, doc, pxPerInch);
  return svgToPng(markup, width, height);
}

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function safeFilename(name: string): string {
  return (name || 'design').replace(/[^\w\- .]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'design';
}
