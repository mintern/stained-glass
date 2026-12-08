import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placement, homography, type Pt } from '../src/ui/warp.ts';

const rect = (w: number, h: number): Pt[] => [[0, 0], [w, 0], [w, h], [0, h]];
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

test('contain: a squat selection fits the width and leaves room above and below', () => {
  const p = placement({ corners: rect(100, 100), W: 100, H: 200, fit: 'contain', position: 0.5 });
  near(p.dw, 100); near(p.dh, 100); near(p.ox, 0); near(p.oy, 50);
});

test('contain: a tall selection fits the height and leaves room left and right', () => {
  const p = placement({ corners: rect(100, 400), W: 100, H: 200, fit: 'contain', position: 0.5 });
  near(p.dh, 200); near(p.dw, 50); near(p.oy, 0); near(p.ox, 25);
});

test('contain: position 0 / 1 puts it at the start / end of the spare room, never outside the frame', () => {
  for (const corners of [rect(100, 100), rect(100, 400)]) {
    for (const position of [0, 1]) {
      const p = placement({ corners, W: 100, H: 200, fit: 'contain', position });
      assert.ok(p.ox >= -1e-9 && p.oy >= -1e-9 && p.ox + p.dw <= 100 + 1e-9 && p.oy + p.dh <= 200 + 1e-9);
    }
  }
});

test('stretch fills the frame', () => {
  const p = placement({ corners: rect(100, 100), W: 100, H: 200, fit: 'stretch', position: 0.5 });
  assert.deepEqual(p, { dw: 100, dh: 200, ox: 0, oy: 0 });
});

test('homography maps the corners', () => {
  const from: Pt[] = rect(10, 20), to: Pt[] = [[3, 1], [40, 7], [38, 60], [1, 55]];
  const h = homography(from, to);
  from.forEach(([x, y], i) => {
    const w = h[6] * x + h[7] * y + 1;
    near((h[0] * x + h[1] * y + h[2]) / w, to[i][0]);
    near((h[3] * x + h[4] * y + h[5]) / w, to[i][1]);
  });
});
