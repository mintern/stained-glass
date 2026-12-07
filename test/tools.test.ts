import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  constrain45, setHandle, bendSegment, softDrag, insertAnchorAt, deleteAnchors, deleteStrokes, findSnap,
  makeEllipse, makeTeardrop, lintPanes, remapRemove, falloff, translateStroke,
} from '../src/tools/ops.ts';
import { emptyDoc, resolveAttachments } from '../src/model/doc.ts';
import { evalStroke, anchorCubic, evalCubic, norm, cross } from '../src/model/bezier.ts';
import { buildArrangement } from '../src/model/arrangement.ts';
import type { Anchor, DesignDoc, Stroke } from '../src/model/types.ts';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const doc = (strokes: Stroke[]): DesignDoc => ({ ...emptyDoc(), frame: { width: 10, height: 20 }, strokes });
const line = (id: string, a: [number, number], b: [number, number]): Stroke => ({ id, anchors: [{ p: a }, { p: b }] });

test('constrain45 snaps direction and keeps projected length', () => {
  const c = constrain45([10, 1]);
  near(c[1], 0); near(c[0], 10);
  const d = constrain45([5, 5.3]);
  near(d[0], d[1]);
});

test('setHandle keeps smooth anchors collinear, Alt breaks', () => {
  const a: Anchor = { p: [0, 0], in: [-2, 0], out: [1, 0] };
  setHandle(a, 'out', [0, 3], false);
  near(a.in![0], 0); near(a.in![1], -2);
  setHandle(a, 'out', [3, 0], true);
  assert.equal(a.kind, 'corner');
  near(a.in![1], -2); // untouched
});

test('bendSegment passes through target and keeps continuity at smooth anchors', () => {
  const s: Stroke = { id: 's', anchors: [
    { p: [0, 0], out: [1, 0] }, { p: [3, 0], in: [-1, 0], out: [1, 0] }, { p: [6, 0], in: [-1, 0] },
  ] };
  const base = structuredClone(s);
  bendSegment(s, base, 0, 0.5, [1.5, 2]);
  const pt = evalCubic(anchorCubic(s.anchors[0], s.anchors[1]), 0.5);
  near(pt[0], 1.5); near(pt[1], 2);
  // Anchor 1 is smooth: in and out stay opposite.
  const a1 = s.anchors[1];
  near(cross(norm(a1.in!), norm(a1.out!)), 0, 1e-9);
});

test('softDrag moves near anchors fully, far ones not at all', () => {
  const d = doc([line('a', [5, 5], [5, 15])]);
  const base = structuredClone(d.strokes);
  softDrag(d, base, [5, 5], [1, 0], 4);
  near(d.strokes[0].anchors[0].p[0], 6);
  near(d.strokes[0].anchors[1].p[0], 5);
  assert.equal(falloff(4, 4), 0);
  assert.equal(falloff(0, 4), 1);
});

test('insertAnchorAt keeps attached endpoints in place', () => {
  const d = doc([
    { id: 'h', anchors: [{ p: [0, 10] }, { p: [10, 10] }] },
    { id: 'v', anchors: [{ p: [7, 0] }, { p: [7, 10] }], end: { to: 'h', t: 0.7 } },
  ]);
  resolveAttachments(d);
  const before = d.strokes[1].anchors[1].p;
  insertAnchorAt(d, d.strokes[0], 0.4);
  resolveAttachments(d);
  const after = d.strokes[1].anchors[1].p;
  near(before[0], after[0], 1e-6); near(before[1], after[1], 1e-6);
  assert.equal(d.strokes[0].anchors.length, 3);
});

test('remapRemove keeps params on surviving segments', () => {
  assert.equal(remapRemove(2.5, 1, false, 4), 1.5);
  assert.equal(remapRemove(0.5, 0, false, 3), 0);
  near(remapRemove(0.5, 1, false, 3), 0.25);
});

test('deleteAnchors deletes strokes that drop below 2 anchors and detaches dependents', () => {
  const d = doc([
    line('h', [0, 10], [10, 10]),
    { id: 'v', anchors: [{ p: [5, 0] }, { p: [5, 10] }], end: { to: 'h', t: 0.5 } },
  ]);
  const removed = deleteAnchors(d, [{ stroke: 'h', index: 0 }]);
  assert.deepEqual(removed, ['h']);
  assert.equal(d.strokes.length, 1);
  assert.equal(d.strokes[0].end, undefined);
});

test('deleteStrokes detaches attached lines', () => {
  const d = doc([line('h', [0, 10], [10, 10]), { id: 'v', anchors: [{ p: [5, 0] }, { p: [5, 10] }], start: { to: 'frame' }, end: { to: 'h', t: 0.5 } }]);
  deleteStrokes(d, ['h']);
  assert.equal(d.strokes[0].end, undefined);
  assert.deepEqual(d.strokes[0].start, { to: 'frame' });
});

test('findSnap finds strokes and the frame', () => {
  const d = doc([line('h', [0, 10], [10, 10])]);
  const s = findSnap(d, [4, 10.1], 0.3, new Set());
  assert.equal(s?.to, 'h');
  const f = findSnap(d, [9.9, 4], 0.3, new Set());
  assert.equal(f?.to, 'frame');
  near(f!.p[0], 10);
  assert.equal(findSnap(d, [5, 5], 0.3, new Set()), null);
});

test('translateStroke slides attached ends along host', () => {
  const d = doc([line('h', [0, 10], [10, 10]), { id: 'v', anchors: [{ p: [5, 2] }, { p: [5, 10] }], end: { to: 'h', t: 0.5 } }]);
  const base = structuredClone(d.strokes[1]);
  translateStroke(d, d.strokes[1], base, [2, 0]);
  resolveAttachments(d);
  near(d.strokes[1].anchors[1].p[0], 7, 1e-3);
  near(d.strokes[1].anchors[1].p[1], 10, 1e-6);
});

test('shapes make closed panes of the expected size', () => {
  const d = doc([makeEllipse('c', 3, 3, 7, 7), makeTeardrop('t', 2, 10, 6, 16)]);
  const a = buildArrangement(d);
  assert.equal(a.panes.length, 3);
  const circle = a.panes.find((p) => Math.abs(p.area - Math.PI * 4) < 0.1);
  assert.ok(circle, 'circle pane ~ πr²');
  const tip = evalStroke(d.strokes[1], 0);
  near(tip[1], 10);
});

test('lint flags small and thin panes', () => {
  const d = doc([line('a', [0, 5], [10, 5]), line('b', [0, 5.2], [10, 5.2]), makeEllipse('c', 4, 12, 4.8, 12.8)]);
  const a = buildArrangement(d);
  const l = lintPanes(a.panes);
  assert.equal(l.thin.length, 1);
  assert.equal(l.small.length, 1);
});
