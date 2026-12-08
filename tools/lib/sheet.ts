// Contact sheets: many designs rendered small, side by side, with captions, so people can compare
// and choose (and agents can see a whole family of variants at once).
import { basename } from 'node:path';
import { validate } from '../validate.ts';
import { Renderer, dataUrl, gridHtml, pngDataUrl, type Mode } from './browser.ts';

export interface SheetItem { label: string; json: string }

export interface SheetOptions {
  mode?: Mode;
  cols?: number;
  /** Width of each design, pixels. */
  cellWidth?: number;
  title?: string;
  /** A reference image to show first. */
  reference?: string;
  numbers?: boolean;
}

export async function renderSheet(r: Renderer, items: SheetItem[], o: SheetOptions = {}): Promise<Buffer> {
  const cell = o.cellWidth ?? 240;
  const cols = o.cols ?? Math.min(6, items.length + (o.reference ? 1 : 0));
  const cells: { src: string; title: string; caption?: string }[] = [];
  if (o.reference) cells.push({ src: await dataUrl(o.reference), title: 'Reference', caption: basename(o.reference) });
  for (const it of items) {
    const { png } = await r.design(it.json, { mode: o.mode ?? 'realistic', width: cell, numbers: o.numbers });
    cells.push({ src: pngDataUrl(png), title: it.label, caption: caption(it.json) });
  }
  return r.html(gridHtml(cells, { cols, cellWidth: cell, heading: o.title }), cols * (cell + 14) + 32);
}

/** "62 pieces · median 18 sq in · Pale Blue 41%, Ruby 6%, …" */
export function caption(json: string): string {
  const rep = validate(json);
  const s = rep.stats as { pieces?: number; medianPieceSqIn?: number; colorShares?: string[] };
  const shares = (s.colorShares ?? []).slice(0, 4).map((x) => x.replace(/ \(\d+\)$/, '')).join(', ');
  const warn = rep.warnings.length ? ` · ${rep.warnings.length} warning${rep.warnings.length > 1 ? 's' : ''}` : '';
  return `${s.pieces ?? '?'} pieces · median ${s.medianPieceSqIn ?? '?'} sq in${warn}\n${shares}`;
}
