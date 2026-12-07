import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inchesLabel, exportScaleSVG, slottedFor, safeFilename } from '../src/ui/export.ts';
import { normalizeDoc } from '../src/model/doc.ts';
import { validate } from '../tools/validate.ts';

const sample = readFileSync(new URL('../designs/sample-flow.json', import.meta.url), 'utf8');

test('inch fractions', () => {
  assert.equal(inchesLabel(25.875), '25-7/8"');
  assert.equal(inchesLabel(55.938), '55-15/16"');
  assert.equal(inchesLabel(7 / 32), '7/32"');
  assert.equal(inchesLabel(26), '26"');
});

test('scale SVG is sized in inches and has a legend', () => {
  const d = normalizeDoc(sample);
  const svg = exportScaleSVG(d, slottedFor(d));
  assert.match(svg, /width="27.875in"/);
  assert.match(svg, /GLASS TYPES/);
  assert.match(svg, /7\/32(&quot;|") round came/);
});

test('safe filenames', () => {
  assert.equal(safeFilename('Blue sweep / v2!'), 'blue-sweep-v2');
  assert.equal(safeFilename(''), 'design');
});

test('validate reports stats and catches errors', () => {
  const ok = validate(sample);
  assert.equal(ok.ok, true);
  assert.equal(ok.stats.pieces, 13);
  const bad = validate('{"strokes":[{"anchors":[[1,2]]}]}');
  assert.equal(bad.ok, false);
  const missing = validate(JSON.stringify({ ...JSON.parse(sample), panes: [{ at: [1, 1], slot: 99 }] }));
  assert.equal(missing.ok, false);
});
