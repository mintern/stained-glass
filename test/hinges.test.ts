import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc } from '../src/model/doc.ts';
import { findHinges } from '../src/model/hinges.ts';
import type { DesignDoc, Stroke } from '../src/model/types.ts';

// A 20 × 40 panel.
const doc = (strokes: Stroke[]): DesignDoc => ({ ...emptyDoc(), frame: { width: 20, height: 40 }, strokes });
const line = (id: string, a: [number, number], b: [number, number]): Stroke => ({ id, anchors: [{ p: a }, { p: b }] });

test('a straight line from frame to frame is a hinge', () => {
  const h = findHinges(doc([line('h', [-0.5, 20], [20.5, 20])]));
  assert.equal(h.length, 1);
  assert.equal(h[0].orientation, 'horizontal');
  assert.ok(Math.abs(h[0].length - 20) < 0.01);
});

test('collinear lines meeting at a junction add up to one hinge', () => {
  const h = findHinges(doc([
    line('v', [10, 0], [10, 40]),
    line('left', [0, 20], [10, 20]),
    line('right', [10, 20], [20, 20]),
  ]));
  // The vertical line is a hinge too; the two halves together are the second.
  assert.equal(h.length, 2);
  const horiz = h.find((x) => x.orientation === 'horizontal')!;
  assert.deepEqual(horiz.strokes.filter((s) => s !== 'v').sort(), ['left', 'right']);
});

test('staggered T-junctions are not a hinge', () => {
  const h = findHinges(doc([
    line('v', [10, 0], [10, 40]),
    line('left', [0, 18], [10, 18]),
    line('right', [10, 22], [20, 22]),
  ]));
  assert.deepEqual(h.map((x) => x.orientation), ['vertical']);
});

test('a line that stops mid-panel is not a hinge', () => {
  assert.equal(findHinges(doc([line('h', [0, 20], [15, 20])])).length, 0);
});

test('a curved sweep across the panel is not a hinge', () => {
  const sweep: Stroke = { id: 's', anchors: [{ p: [0, 30], out: [8, -2] }, { p: [20, 10], in: [-2, 8] }] };
  assert.equal(findHinges(doc([sweep])).length, 0);
});

test('a short cut across a corner is not flagged', () => {
  assert.equal(findHinges(doc([line('c', [0, 3], [3, 0])])).length, 0);
});
