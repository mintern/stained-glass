import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildArrangement } from '../src/model/arrangement.ts';
import { assignSlots, toHints } from '../src/model/panes.ts';
import { emptyDoc, normalizeDoc, resolveAttachments } from '../src/model/doc.ts';
import { bendCubic, evalCubic, type Cubic } from '../src/model/bezier.ts';
import type { DesignDoc, Stroke } from '../src/model/types.ts';

const doc = (strokes: Stroke[], w = 10, h = 20): DesignDoc => ({ ...emptyDoc(), frame: { width: w, height: h }, strokes });
const line = (id: string, a: [number, number], b: [number, number], extra: Partial<Stroke> = {}): Stroke => ({ id, anchors: [{ p: a }, { p: b }], ...extra });
const total = (d: DesignDoc) => buildArrangement(d).panes.reduce((s, p) => s + p.area, 0);
const near = (a: number, b: number, eps = 0.02) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('empty frame is one pane', () => {
  const a = buildArrangement(doc([]));
  assert.equal(a.panes.length, 1);
  near(a.panes[0].area, 200);
});

test('a line across the frame makes two panes', () => {
  const a = buildArrangement(doc([line('h', [0, 5], [10, 5])]));
  assert.equal(a.panes.length, 2);
  near(Math.min(...a.panes.map((p) => p.area)), 50);
});

test('overshooting lines are clipped by the frame', () => {
  const a = buildArrangement(doc([line('h', [-2, 5], [12, 5]), line('v', [5, -1], [5, 21])]));
  assert.equal(a.panes.length, 4);
  near(a.panes.reduce((s, p) => s + p.area, 0), 200);
});

test('crossing lines make four panes; area preserved', () => {
  const d = doc([line('h', [0, 10], [10, 10]), line('v', [5, 0], [5, 20])]);
  assert.equal(buildArrangement(d).panes.length, 4);
  near(total(d), 200);
});

test('loose endpoint near a line snaps (T junction)', () => {
  const d = doc([line('h', [0, 10], [10, 10]), line('v', [5, 0], [5, 10.02])]);
  assert.equal(buildArrangement(d).panes.length, 3);
});

test('dangling line does not split a pane', () => {
  const d = doc([line('d', [2, 2], [5, 5])]);
  const a = buildArrangement(d);
  assert.equal(a.panes.length, 1);
  assert.equal(a.junctions.filter((j) => j.degree === 1).length, 2);
});

test('floating circle makes a pane with a hole', () => {
  const k = 0.5523 * 2;
  const circle: Stroke = {
    id: 'c', closed: true, anchors: [
      { p: [5, 8], in: [-k, 0], out: [k, 0] }, { p: [7, 10], in: [0, -k], out: [0, k] },
      { p: [5, 12], in: [k, 0], out: [-k, 0] }, { p: [3, 10], in: [0, k], out: [0, -k] },
    ],
  };
  const a = buildArrangement(doc([circle]));
  assert.equal(a.panes.length, 2);
  const outer = a.panes.find((p) => p.holes.length === 1)!;
  assert.ok(outer, 'outer pane has hole');
  near(outer.area, 200 - Math.PI * 4, 0.1);
});

test('attachment follows the host stroke', () => {
  const d = normalizeDoc({
    frame: { width: 10, height: 20 },
    strokes: [line('h', [0, 10], [10, 10]), { id: 'v', anchors: [{ p: [5, 0] }, { p: [0, 0] }], end: { to: 'h', t: 0.25 } }],
  });
  const e0 = d.strokes[1].anchors[1].p; near(e0[0], 2.5, 1e-9); near(e0[1], 10, 1e-9);
  d.strokes[0].anchors[0].p = [0, 12];
  d.strokes[0].anchors[1].p = [10, 12];
  resolveAttachments(d);
  const e1 = d.strokes[1].anchors[1].p; near(e1[0], 2.5, 1e-9); near(e1[1], 12, 1e-9);
});

test('split keeps slot, merge takes larger pane slot', () => {
  const d0 = doc([line('h', [0, 6], [10, 6])]);
  const a0 = buildArrangement(d0);
  // top pane (60) slot 3, bottom (140) slot 7
  let s0 = assignSlots(a0, [], [{ at: [5, 1], slot: 3 }, { at: [5, 15], slot: 7 }]);
  assert.deepEqual(s0.map((s) => s.slot).sort(), [3, 7]);

  // Split the bottom pane with a vertical line: both halves keep 7.
  const d1 = doc([line('h', [0, 6], [10, 6]), line('v', [5, 6], [5, 20])]);
  const s1 = assignSlots(buildArrangement(d1), s0, []);
  assert.deepEqual(s1.map((s) => s.slot).sort(), [3, 7, 7]);

  // Remove the horizontal: merged pane takes 7 (bottom was larger).
  const d2 = doc([]);
  const s2 = assignSlots(buildArrangement(d2), s0, []);
  assert.deepEqual(s2.map((s) => s.slot), [7]);

  // Hints round-trip.
  const hints = toHints(s1);
  const s3 = assignSlots(buildArrangement(d1), [], hints);
  assert.deepEqual(s3.map((s) => s.slot).sort(), [3, 7, 7]);
  s0 = s3;
});

test('moving a line keeps slots', () => {
  const d0 = doc([line('h', [0, 6], [10, 6])]);
  const s0 = assignSlots(buildArrangement(d0), [], [{ at: [5, 1], slot: 3 }, { at: [5, 15], slot: 7 }]);
  const d1 = doc([line('h', [0, 12], [10, 9])]);
  const s1 = assignSlots(buildArrangement(d1), s0, []);
  const top = s1.find((s) => s.pane.interior[1] < 9)!;
  assert.equal(top.slot, 3);
});

test('bend moves the curve point to the target', () => {
  const c: Cubic = [[0, 0], [1, 0], [2, 0], [3, 0]];
  const [p1, p2] = bendCubic(c, 0.4, [1.2, 2]);
  const b = evalCubic([c[0], p1, p2, c[3]], 0.4);
  near(b[0], 1.2, 1e-9); near(b[1], 2, 1e-9);
});

test('many crossing curves stay consistent (area preserved)', () => {
  const strokes: Stroke[] = [];
  for (let i = 0; i < 25; i++) {
    const y = 1 + i * 0.75;
    strokes.push({ id: 'w' + i, anchors: [{ p: [-0.5, y], out: [4, 6] }, { p: [10.5, y + 3], in: [-4, -6] }] });
  }
  for (let i = 0; i < 10; i++) strokes.push({ id: 'v' + i, anchors: [{ p: [0.5 + i, -1], out: [2, 8] }, { p: [i, 21], in: [-2, -8] }] });
  const d = doc(strokes);
  const t0 = performance.now();
  const a = buildArrangement(d);
  const ms = performance.now() - t0;
  near(a.panes.reduce((s, p) => s + p.area, 0), 200, 0.05);
  assert.ok(a.panes.length > 100, `${a.panes.length} panes`);
  assert.ok(ms < 200, `took ${ms}ms`);
});

test('a circle moved far (mostly over another pane) keeps its slot', () => {
  const k = 0.5523;
  const circ = (cx: number, cy: number): Stroke => ({ id: 'c', closed: true, anchors: [
    { p: [cx, cy - 1], in: [-k, 0], out: [k, 0] }, { p: [cx + 1, cy], in: [0, -k], out: [0, k] },
    { p: [cx, cy + 1], in: [k, 0], out: [-k, 0] }, { p: [cx - 1, cy], in: [0, k], out: [0, -k] },
  ] });
  const d0 = doc([line('h', [0, 10], [10, 10]), circ(3, 4)]);
  const s0 = assignSlots(buildArrangement(d0), [], [{ at: [3, 4], slot: 9 }, { at: [7, 7], slot: 2 }, { at: [5, 15], slot: 5 }]);
  // Move it 1.6" right: most of its new area used to be the big top pane.
  const d1 = doc([line('h', [0, 10], [10, 10]), circ(4.6, 4.5)]);
  const s1 = assignSlots(buildArrangement(d1), s0, []);
  const moved = s1.find((s) => s.pane.strokes.join() === 'c')!;
  assert.equal(moved.slot, 9);
  assert.deepEqual(s1.map((s) => s.slot).sort(), [2, 5, 9]);
});
