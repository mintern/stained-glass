// Keeping each pane's palette slot as lead lines move, split, and merge.
//
// Rules (from the brief):
//  - A pane split in two: both halves keep the original slot.
//  - Two panes merged: the result takes the slot of the larger contributor.
//  - Panes that just move/reshape keep their slot.
//
// Approach: each previous pane carries a set of sample points spread across its area.
// A new pane takes the slot of the previous pane whose samples it covers the most
// area of (samples × area-per-sample). If no samples hit (tiny new pane), fall back to
// the previous pane containing the new pane's interior point; finally, file hints.
import type { DesignDoc, PaneHint, Vec } from './types.ts';
import type { Arrangement, Pane } from './arrangement.ts';
import { paneContains } from './arrangement.ts';

export interface SlottedPane {
  pane: Pane;
  slot: number;
  samples: Vec[];
}

const SAMPLE_COUNT = 24;

/** Deterministic quasi-random samples inside a pane (Halton sequence + rejection). */
export function samplePane(p: Pane, n = SAMPLE_COUNT): Vec[] {
  const out: Vec[] = [p.interior];
  const { x0, y0, x1, y1 } = p.bbox;
  const halton = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  for (let i = 1; out.length < n && i < n * 30; i++) {
    const q: Vec = [x0 + (x1 - x0) * halton(i, 2), y0 + (y1 - y0) * halton(i, 3)];
    if (paneContains(p, q)) out.push(q);
  }
  return out;
}

/**
 * Assign slots to the panes of a new arrangement.
 * @param prev previous slotted panes (empty on first load)
 * @param hints point hints from the file (used when prev is empty or doesn't cover a pane)
 */
export function assignSlots(arr: Arrangement, prev: SlottedPane[], hints: PaneHint[], defaultSlot = 1): SlottedPane[] {
  // Panes bounded by exactly the same set of lines as before are the same pane, however far
  // they moved (e.g. dragging a circle). Only splits/merges change the bounding set.
  const byKey = new Map<string, SlottedPane[]>();
  for (const old of prev) {
    const k = strokeKey(old.pane);
    const arr2 = byKey.get(k);
    if (arr2) arr2.push(old); else byKey.set(k, [old]);
  }
  return arr.panes.map((pane) => {
    let slot: number | undefined;

    const same = byKey.get(strokeKey(pane));
    if (same?.length === 1) slot = same[0].slot;
    else if (same && same.length > 1) {
      // Several old panes share these lines: take the one it overlaps most, else the nearest.
      let best = -1;
      for (const old of same) {
        const hits = old.samples.filter((s) => paneContains(pane, s)).length;
        if (hits > best) { best = hits; slot = old.slot; }
      }
      if (best === 0) {
        const d = (o: SlottedPane) => Math.hypot(o.pane.interior[0] - pane.interior[0], o.pane.interior[1] - pane.interior[1]);
        slot = same.reduce((a, b) => (d(b) < d(a) ? b : a)).slot;
      }
    }

    if (slot === undefined && prev.length) {
      let bestScore = 0;
      for (const old of prev) {
        const ob = old.pane.bbox, nb = pane.bbox;
        if (ob.x0 > nb.x1 || nb.x0 > ob.x1 || ob.y0 > nb.y1 || nb.y0 > ob.y1) continue;
        let hits = 0;
        for (const s of old.samples) if (paneContains(pane, s)) hits++;
        if (!hits) continue;
        const score = (hits / old.samples.length) * old.pane.area;
        if (score > bestScore) { bestScore = score; slot = old.slot; }
      }
      if (slot === undefined) {
        const host = prev.find((o) => paneContains(o.pane, pane.interior));
        if (host) slot = host.slot;
      }
    }

    if (slot === undefined && hints.length) {
      // Hints inside this pane; if several (merged in the file), prefer the one with largest recorded area.
      const inside = hints.filter((h) => paneContains(pane, h.at));
      if (inside.length) slot = inside.reduce((a, b) => ((b.area ?? 0) > (a.area ?? 0) ? b : a)).slot;
    }

    return { pane, slot: slot ?? defaultSlot, samples: samplePane(pane) };
  });
}

const strokeKey = (p: Pane) => [...p.strokes].sort().join('|');

/** Serialise current slot assignments into file hints. */
export function toHints(slotted: SlottedPane[]): PaneHint[] {
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return slotted.map((s) => ({ at: [r(s.pane.interior[0]), r(s.pane.interior[1])], slot: s.slot, area: r(s.pane.area) }));
}

/** Convenience: hints for a doc from scratch (no previous state). */
export function slotsForDoc(doc: DesignDoc, arr: Arrangement): SlottedPane[] {
  return assignSlots(arr, [], doc.panes, doc.slots[0]?.id ?? 1);
}
