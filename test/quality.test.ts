import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strokeQuality, sizeHistogram, checkLimits, colorShares } from '../src/model/quality.ts';
import { validate } from '../tools/validate.ts';
import { Design, turtle, line } from '../src/kit/index.ts';
import { normalizeDoc } from '../src/model/doc.ts';
import { buildArrangement } from '../src/model/arrangement.ts';
import { slotsForDoc } from '../src/model/panes.ts';
import type { Stroke } from '../src/model/types.ts';

const frame = { width: 25.875, height: 55.938 };

test('clean kit arcs have no kinks or wobble', () => {
  const d = new Design({ name: 'q' });
  d.add('s', turtle([5, -0.5], 85).turn(25, 50).turn(-40, 40).path().toEdges(frame));
  const q = strokeQuality(d.strokes[0], frame);
  assert.equal(q.kinks.length, 0);
  assert.equal(q.wobbles.length, 0);
  assert.equal(q.inflections, 1);
});

test('misaligned handles are a kink; a handle-less point is not', () => {
  const kinked: Stroke = { id: 'k', anchors: [
    { p: [5, -0.5], out: [0, 8] }, { p: [8, 25], in: [-3, -7], out: [2, 7] }, { p: [10, 56.5], in: [0, -8] }] };
  const q = strokeQuality(kinked, frame);
  assert.equal(q.kinks.length, 1);
  assert.ok(q.kinks[0].deg >= 5);
  const point: Stroke = { id: 'p', anchors: [
    { p: [5, -0.5], out: [0, 8] }, { p: [8, 25] }, { p: [10, 56.5], in: [0, -8] }] };
  assert.equal(strokeQuality(point, frame).kinks.length, 0);
});

test('a lumpy many-anchor line is wobbly or wiggly', () => {
  const lumpy: Stroke = { id: 'w', anchors: [
    { p: [5, -0.5], out: [0, 5] },
    { p: [7, 12], in: [-1, -4], out: [1, 4] },
    { p: [8, 24], in: [-2, -3], out: [2, 3] },
    { p: [9, 36], in: [0.5, -4], out: [-0.5, 4] },
    { p: [12, 56.5], in: [-1, -5] }] };
  const q = strokeQuality(lumpy, frame);
  assert.ok(q.wobbles.length > 0 || q.inflections > 2, JSON.stringify(q));
});

test('size histogram buckets', () => {
  assert.deepEqual(sizeHistogram([1, 5, 9, 20, 40, 100, 3]), { '<4': 2, '4-8': 1, '8-15': 1, '15-30': 1, '30-60': 1, '60+': 1 });
});

test('colour shares and limits', () => {
  const d = new Design({ name: 'l', frame: { width: 10, height: 20 } });
  d.add('a', line([-0.5, 5], [10.5, 5]));
  d.glass('blue', 'Steel Blue Artique').glass('clear', 'Clear Artique');
  d.slot(1, 'clear').slot(2, 'blue');
  d.paint(2, [5, 2]);
  const doc = normalizeDoc(d.toDoc());
  const shares = colorShares(doc, slotsForDoc(doc, buildArrangement(doc)));
  assert.equal(shares[0].name, 'Clear Artique');
  assert.ok(Math.abs(shares[1].share - 0.25) < 0.01);
  assert.equal(shares[0].group, 'clear');
  const miss = checkLimits({ colorShare: { 'steel blue': [0, 0.12], 'group:clear': [0, 0.5] }, pieces: [50, 90] },
    { pieces: 2, median: 100, max: 150, shares, crossings: 0, quality: [] });
  assert.equal(miss.length, 3, miss.join('\n'));
  const rep = validate(d.toJSON(), { colorShare: { 'steel blue': [0, 0.12] } });
  assert.ok(rep.warnings.some((w) => w.startsWith('limit: "steel blue"')));
});
