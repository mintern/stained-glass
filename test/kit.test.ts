import { test } from 'node:test';
import assert from 'node:assert/strict';
import { turtle, biarc, through, arc3, circle, teardrop, family, tie, line, v, Design, KitError } from '../src/kit/index.ts';
import { evalStroke, segmentCount } from '../src/model/bezier.ts';
import { validate } from '../tools/validate.ts';
import type { Vec } from '../src/model/types.ts';

const close = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≉ ${b}`);
const closeV = (a: Vec, b: Vec, tol = 1e-6) => { close(a[0], b[0], tol); close(a[1], b[1], tol); };
const angDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

test('turtle: headings, y-down, clockwise turns', () => {
  const p = turtle([0, 0], 0).forward(10).turn(90, 5).path();
  closeV(p.end, [15, 5]); // turned right = downwards on screen
  close(p.endHeading, 90);
  close(p.length, 10 + (Math.PI / 2) * 5);
});

test('offset is exact and stays tangent-continuous', () => {
  const base = turtle([0, 0], 90).forward(5).turn(-60, 20).turn(40, 15).path();
  const off = base.offset(2);
  for (const f of [0, 0.3, 0.7, 1]) {
    const q = off.at(f).p;
    let best = Infinity;
    for (const s of base.sample(0.01)) best = Math.min(best, v.dist(s, q));
    close(best, 2, 0.01);
  }
  // Anchors have smooth joins.
  const anchors = off.toAnchors();
  for (const a of anchors.slice(1, -1)) if (a.in && a.out) close(v.cross(v.norm(a.in), v.norm(a.out)), 0, 1e-4);
  assert.throws(() => turtle([0, 0], 0).turn(90, 1).path().offset(3), KitError);
});

test('biarc meets both points with the requested headings', () => {
  const p = biarc([0, 0], 90, [10, 30], 60);
  closeV(p.start, [0, 0]);
  closeV(p.end, [10, 30]);
  assert.ok(angDiff(p.startHeading, 90) < 1e-6);
  assert.ok(angDiff(p.endHeading, 60) < 1e-6);
});

test('through(): points on a circle give that circle', () => {
  const c: Vec = [10, 10], r = 8;
  const pts = [200, 240, 280, 320].map((deg) => v.add(c, v.mul(v.dir(deg), r)));
  const p = through(pts);
  for (const q of p.sample(0.2)) close(v.dist(q, c), r, 1e-6);
});

test('arc3 passes through all three points', () => {
  const a: Vec = [0, 0], b: Vec = [5, 3], c: Vec = [10, 0];
  const p = arc3(a, b, c);
  closeV(p.start, a); closeV(p.end, c);
  assert.ok(p.sample(0.05).some((q) => v.dist(q, b) < 0.03));
  const p2 = arc3(c, b, a);
  assert.ok(p2.sample(0.05).some((q) => v.dist(q, b) < 0.03));
});

test('toAnchors approximates arcs to well under the junction snap tolerance', () => {
  const p = turtle([0, 0], 0).turn(170, 120).path();
  const d = new Design({ name: 't' });
  d.add('a', p);
  const s = d.strokes[0];
  const n = segmentCount(s);
  for (let T = 0; T <= n; T += 0.05) {
    const q = evalStroke(s, T);
    close(v.dist(q, p.segs[0].kind === 'arc' ? (p.segs[0] as any).c : [0, 0]), 120, 0.005);
  }
});

test('teardrop: closed, tip is a corner, bulb is round', () => {
  const t = teardrop([5, 5], [5, 10], 2);
  assert.ok(t.closed);
  closeV(t.start, [5, 5]); closeV(t.end, [5, 5]);
  const a = t.toAnchors();
  assert.equal(a[0].kind, 'corner');
  for (const q of t.sample(0.05)) assert.ok(v.dist(q, [5, 10]) <= 2 + 1e-6 || q[1] < 10);
});

test('family and tie', () => {
  const base = line([0, -0.5], [0, 56.5]);
  const [a, b, c] = family(base, [2, 3]);
  close(a.start[0], 0); close(b.start[0], -2); close(c.start[0], -5); // right of "down" is screen-left
  const t = tie(a, 0.5, b);
  closeV(t.start, a.at(0.5).p, 1e-9);
  close(t.length, 2, 1e-9);
});

test('slicing at crossings', () => {
  const h = line([-1, 5], [11, 5]);
  const vline = line([5, 0], [5, 10]);
  closeV(h.until(vline).end, [5, 5]);
  closeV(h.after(vline).start, [5, 5]);
  const c = circle([5, 5], 3);
  assert.equal(h.hits(c).length, 2);
  const chord = h.slice({ at: c, nth: 0 }, { at: c, nth: 1 });
  close(chord.length, 6);
});

test('Design: auto-attach, paint rules, valid output', () => {
  const d = new Design({ name: 'Kit test', frame: { width: 20, height: 40 } });
  const [b0, b1] = family(line([5, -0.5], [5, 40.5]), [-6]);
  d.add('b0', b0);
  d.add('b1', b1);
  d.add('r', tie(b0, 0.5, b1));
  d.add('drop', teardrop([15, 10], [15, 14], 2));
  d.add('hang', line([15, -0.5], [15, 10]));
  d.glass('clear', 'Clear Artique').glass('ruby', 'Ruby Red Artique').glass('blue', '130-8A');
  d.slot(1, 'clear').slot(2, 'ruby').slot(3, 'blue');
  d.paint(3, { between: ['b0', 'b1'] }).paint(2, { inside: 'drop' });
  const doc = d.toDoc();
  const r = d.strokes.find((s) => s.id === 'r')!;
  assert.equal(r.start?.to, 'b0');
  assert.equal(r.end?.to, 'b1');
  const hang = d.strokes.find((s) => s.id === 'hang')!;
  assert.equal(hang.end?.to, 'drop');
  const counts = doc.panes.reduce<Record<number, number>>((m, p) => ((m[p.slot] = (m[p.slot] ?? 0) + 1), m), {});
  assert.equal(counts[3], 2); // band split by the tie
  assert.equal(counts[2], 1);
  const rep = validate(JSON.stringify(doc));
  assert.ok(rep.ok, rep.errors.join('\n'));
  assert.deepEqual(rep.warnings.filter((w) => /dangling|floating/.test(w)), []);
  assert.throws(() => d.glass('x', 'Ruby Red Smoth'), /Did you mean/);
  assert.throws(() => new Design({ name: 'n' }).paint(2, { between: ['a', 'b'] }).toDoc(), KitError);
});
