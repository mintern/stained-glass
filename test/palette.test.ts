import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateTile, TILE_PX } from '../src/view/glass-textures.ts';
import { STANDARD, FAMILIES, TEXTURES, availability, presetById, mixPreset, colorFromPreset, colorAvailability, familyById } from '../src/data/glass-catalog.ts';
import { CAMING_PRODUCTS, matchProduct } from '../src/data/caming.ts';
import type { TextureId } from '../src/model/types.ts';

test('catalogue: every standard preset has a valid family and texture', () => {
  assert.ok(STANDARD.length >= 70, `${STANDARD.length} presets`);
  for (const p of STANDARD) {
    assert.ok(FAMILIES.some((f) => f.id === p.family), p.name);
    assert.ok(TEXTURES.some((t) => t.id === p.texture), p.name);
  }
  assert.equal(new Set(STANDARD.map((p) => p.id)).size, STANDARD.length, 'unique ids');
});

test('availability: standard vs manufacturer vs ask', () => {
  assert.equal(availability('ruby-red', 'artique'), 'standard');
  assert.equal(availability('ruby-red', 'waterglass'), 'manufacturer');
  assert.equal(availability('ruby-red', 'krinkle'), 'ask');
  const mix = mixPreset('ruby-red', 'waterglass');
  assert.equal(mix.standard, false);
  assert.equal(mix.code, '152W');
  assert.deepEqual(presetById(mix.id), mix);
  assert.equal(colorAvailability(colorFromPreset(mix, 'x')), 'manufacturer');
  assert.equal(colorAvailability(colorFromPreset(presetById('ruby-red-artique')!, 'x')), 'standard');
});

test('caming: standard products round-trip', () => {
  assert.equal(CAMING_PRODUCTS.length, 10);
  for (const p of CAMING_PRODUCTS) assert.equal(matchProduct(p.caming)?.id, p.id);
});

test('textures: every texture generates, tiles seamlessly, and varies', () => {
  const N = 96;
  for (const t of TEXTURES) {
    const px = generateTile({ hex: '#3b6c86', texture: t.id as TextureId, opacity: 0.2 }, N);
    assert.equal(px.length, N * N * 4);
    // Seam: the wrap-around column difference should be no worse than the worst interior one.
    const colDiff = (x0: number, x1: number) => {
      let s = 0;
      for (let y = 0; y < N; y++) { const a = (y * N + x0) * 4, b = (y * N + x1) * 4; s += Math.abs(px[a] - px[b]) + Math.abs(px[a + 1] - px[b + 1]); }
      return s;
    };
    const seam = colDiff(N - 1, 0);
    let inner = 0;
    for (let x = 0; x + 1 < N; x++) inner = Math.max(inner, colDiff(x, x + 1));
    assert.ok(seam <= inner * 1.25 + N, `${t.id}: seam ${seam} vs inner ${inner}`);
  }
});

test('textures: full tile generation is fast enough', () => {
  const t0 = performance.now();
  generateTile({ hex: '#9e0c20', texture: 'waterglass' }, TILE_PX);
  const ms = performance.now() - t0;
  assert.ok(ms < 1500, `${ms}ms`);
});

test('colours without a catalogue id are matched by name', async () => {
  const { presetForColor, colorAvailability } = await import('../src/data/glass-catalog.ts');
  const c = { id: 'c2', name: 'Steel Blue', hex: '#2f5f7a', texture: 'waterglass' as const };
  assert.equal(presetForColor(c)?.code, '538-4W');
  assert.equal(colorAvailability(c), 'standard');
  assert.equal(colorAvailability({ id: 'x', name: 'Mystery', hex: '#123456', texture: 'smooth' }), 'ask');
});

test('oceanside: families keep their pre-import ids, and products resolve by id and code', async () => {
  const { OCEANSIDE_PRESETS, productsOf } = await import('../src/data/glass-catalog.ts');
  const legacy = ['clear', 'pearl-white', 'white-opal', 'clear-white', 'white-lt-amber', 'white-med-amber', 'pale-gray', 'pale-amber',
    'medium-amber', 'yellow', 'bronze', 'cherry-red', 'ruby-red', 'pale-purple', 'light-purple', 'grape', 'pale-blue', 'light-blue',
    'deep-aqua', 'medium-blue', 'dark-blue', 'steel-blue', 'steel-blue-white', 'sea-green', 'moss-green', 'medium-green',
    'deep-olive', 'amber-green-white', 'black'];
  for (const id of legacy) assert.ok(familyById(id), id);
  assert.ok(FAMILIES.length > 150, `${FAMILIES.length} families`);
  assert.equal(new Set(FAMILIES.map((f) => f.id)).size, FAMILIES.length, 'unique family ids');
  assert.equal(new Set(OCEANSIDE_PRESETS.map((p) => p.id)).size, OCEANSIDE_PRESETS.length, 'unique product ids');
  for (const f of FAMILIES) assert.match(f.hex, /^#[0-9a-f]{6}$/, f.name);
  assert.equal(presetById('oc:110-8A')?.name, 'Medium Amber Artique');
  assert.equal(presetById('110-8A')?.id, 'oc:110-8A');
  assert.equal(presetById('152A')?.id, 'ruby-red-artique', 'a code in the standard selection resolves to it');
  assert.equal(availability('medium-amber', 'artique'), 'manufacturer');
  assert.equal(availability('steel-blue', 'artique'), 'standard');
  assert.equal(mixPreset('ruby-red', 'krinkle').code, undefined, 'no made-up codes');
  assert.ok(productsOf('clear').some((p) => p.code === '100HS' && p.textureScale));
});

test('a colour naming a catalogue glass takes the catalogue look on load', async () => {
  const { normalizeDoc } = await import('../src/model/doc.ts');
  const doc = normalizeDoc({ colors: [
    { id: 'a', name: 'Ruby', glass: 'ruby-red-artique', hex: '#000000', texture: 'smooth' },
    { id: 'b', name: 'Mine', hex: '#123456', texture: 'smooth' },
  ] });
  assert.equal(doc.colors[0].hex, familyById('ruby-red')!.hex);
  assert.equal(doc.colors[0].texture, 'artique');
  assert.equal(doc.colors[1].hex, '#123456');
});
