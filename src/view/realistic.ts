// Realistic ("looks like actual stained glass") rendering.
// STUB: to be replaced with procedural glass textures, transmitted-light shading and
// came profiles. Keep this interface; render.ts calls it.
import type { DesignDoc, GlassColor } from '../model/types.ts';
import type { Layers } from './canvas.ts';

export interface RealisticRenderer {
  /** Called once per render before panes are drawn: build/refresh <defs>, backdrop. */
  prepare(layers: Layers, doc: DesignDoc): void;
  /** SVG fill value for a pane of this colour (e.g. "url(#glass-c1)"). paneIndex lets textures vary per pane. */
  fill(color: GlassColor, paneIndex: number): string;
  /** After panes are drawn: optional extra effects (inner shadows, etc.). */
  decoratePanes(layers: Layers, doc: DesignDoc): void;
  /** Draw the came. `basePaths` is SVG markup of one <path class="came"> per stroke (+ frame). */
  drawCame(layers: Layers, doc: DesignDoc, basePaths: string): void;
}

export const realistic: RealisticRenderer = {
  prepare(layers) { layers.backdrop.innerHTML = ''; },
  fill(color) { return color.hex; },
  decoratePanes() {},
  drawCame(layers, _doc, basePaths) { layers.came.innerHTML = basePaths; },
};
