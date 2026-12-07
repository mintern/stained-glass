// Core document types. All coordinates are in inches, origin at the top-left
// of the glass opening, y pointing down (SVG convention).

export type Vec = [number, number];

/** A Bézier anchor. Handles are offsets relative to `p` (omitted = no handle). */
export interface Anchor {
  p: Vec;
  in?: Vec;
  out?: Vec;
  /** smooth: in/out handles stay collinear when one is dragged. Default: smooth if both handles exist. */
  kind?: 'smooth' | 'corner';
}

/**
 * Where a stroke endpoint is attached. `to` is another stroke id, or "frame".
 * For strokes, `t` is a global path parameter: segment index + local t (e.g. 2.35).
 * For the frame, the endpoint is simply kept on the frame boundary (t unused).
 */
export interface Attach {
  to: string;
  t?: number;
}

/** A lead line (came) drawn as a cubic Bézier path. */
export interface Stroke {
  id: string;
  anchors: Anchor[];
  closed?: boolean;
  /** Endpoint attachments (open strokes only). */
  start?: Attach;
  end?: Attach;
  /** Optional per-stroke came width override, inches. */
  width?: number;
}

export type TextureId =
  | 'smooth' | 'waterglass' | 'artique' | 'baroque' | 'rough-rolled' | 'hammered'
  | 'seedy' | 'granite' | 'glue-chip' | 'reeded' | 'opalescent' | 'wispy' | 'krinkle'
  | 'satin' | 'rain' | 'ice';

/** A user-chosen glass colour. */
export interface GlassColor {
  id: string;
  name: string;
  /** Catalogue glass id (see src/data/glass-catalog.ts), if chosen from the catalogue. */
  glass?: string;
  /** Display colour (transmitted light), #rrggbb. */
  hex: string;
  texture: TextureId;
  /** 0 = perfectly clear, 1 = fully opaque (opalescent). */
  opacity?: number;
  /** Texture feature size multiplier (1 = normal; 0.5 = "small"/"micro"; 2 = "double"/"wide"). */
  textureScale?: number;
}

/** A palette slot: a numbered square that panes are assigned to. */
export interface Slot {
  id: number;
  color: string; // GlassColor id
}

/** Pane assignment hint: the pane containing point `at` uses `slot`. */
export interface PaneHint {
  at: Vec;
  slot: number;
  /** Optional: area (sq in) when saved; used to break ties on merge. */
  area?: number;
}

export interface Caming {
  /** Came face width in inches, e.g. 0.21875 (7/32"). */
  width: number;
  profile: 'round' | 'flat';
  finish: string; // see src/data/caming.ts
}

export interface DesignDoc {
  format: 'stained-glass-design/1';
  name: string;
  notes?: string;
  frame: { width: number; height: number };
  caming: Caming;
  strokes: Stroke[];
  colors: GlassColor[];
  slots: Slot[];
  panes: PaneHint[];
}
