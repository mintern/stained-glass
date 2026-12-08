// Example design source for the design kit (docs/KIT.md). Build it with:
//   node tools/build.ts designs/src/example-sweeps.ts --sheet
// It shows the main moves: a family of parallel S-sweeps, a crossing counter-sweep, staggered ties
// that break long bands into cuttable pieces, a hung teardrop and a circle, paint rules, and
// variants that differ on one axis (palette) so they can be compared side by side.
import { Design, turtle, family, tie, teardrop, circle, line, type Path } from '../../src/kit/index.ts';

interface Params { palette: 'cool' | 'warm' }

export const variants: Record<string, Params> = {
  cool: { palette: 'cool' },
  warm: { palette: 'warm' },
};

export default function build(p: Params): Design {
  const d = new Design({
    name: 'Example: sweeps',
    notes: 'Kit example: a family of S-sweeps with a crossing counter-sweep, staggered ties, a drop and a circle.',
  });
  const F = d.frame;

  // Main family: one S-sweep from the top to the bottom edge, copied at varied spacings.
  // Heading 90° is straight down; + turns are clockwise. Offsets to the right of "down" go screen-left,
  // so negative gaps step to the right.
  const main = turtle([6, -0.5], 82).forward(6).turn(24, 60).turn(-40, 45).forward(4).path().toEdges(F);
  const bands = family(main, [-1.4, -3.2, -1, -4.2, -1.8], F);
  d.addAll('m', bands);

  // Counter-sweep: a long arc from the left edge rising to the right edge, crossing the family.
  const counter = turtle([-0.5, 44], -18).turn(30, 70).path().toEdges(F);
  const counters = family(counter, [2.4, 1.8], F);
  d.addAll('c', counters);

  // Ties: short lines across each band, staggered so no two line up.
  const fr = [0.16, 0.3, 0.47, 0.62, 0.78];
  for (let i = 0; i < bands.length - 1; i++) {
    for (const [k, f] of fr.entries()) {
      if ((i + k) % 2) continue;
      d.add(`t${i}-${k}`, tie(bands[i], f + i * 0.025, bands[i + 1], 8));
    }
  }

  // A circle in the open field on the left, hung from the frame, and a drop hung from band m5.
  d.add('sun', circle([4.6, 18], 2.6));
  d.add('sunTie', line([4.6, 15.4], [4.6, -0.5]));
  const dropTip: [number, number] = [22.4, 14];
  d.add('drop', teardrop(dropTip, [22.4, 18.2], 1.7));
  const stem: Path = line(dropTip, [22.4, -0.5]);
  d.add('stem', stem);

  // Palette.
  const cool = p.palette === 'cool';
  d.glass('field', cool ? 'Pale Blue Artique' : 'Pale Amber Artique')
    .glass('mid', cool ? 'Pale Gray Artique' : 'White & Light Amber Opalescent')
    .glass('deep', cool ? 'Steel Blue Artique' : 'Medium Amber Waterglass')
    .glass('ruby', 'Ruby Red Artique')
    .glass('clear', 'Clear Artique')
    .glass('glow', cool ? 'Pale Amber Artique' : 'Pale Blue Artique');
  d.slot(1, 'field').slot(2, 'mid').slot(3, 'deep').slot(4, 'ruby').slot(5, 'clear').slot(6, 'glow');

  // Paint rules, applied in order (later wins). Unmatched pieces get slot 1.
  d.paintSeq([2, 5], { between: ['m0', 'm1'] }, bands[0]);
  d.paint(3, { between: ['m1', 'm2'] });
  d.paintSeq([2, 6], { between: ['m3', 'm4'] }, bands[3]);
  d.paint(5, { between: ['c0', 'c1'] });
  d.paint(4, { and: [{ between: ['c1', 'c2'] }, { between: ['m1', 'm2'] }] });
  d.paint(6, { inside: 'sun' });
  d.paint(4, { inside: 'drop' });
  return d;
}
