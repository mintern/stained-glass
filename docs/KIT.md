# Design kit: designs as code

Writing Bézier handles into JSON by hand gives lumpy, kinked lines, and makes a family of parallel
bands nearly impossible to draw. The kit (`src/kit/`) lets you write a design as a short TypeScript
program instead. Its lines are built only from **straight segments and true circular arcs**, joined
tangentially, so:

- every line is smooth by construction (no kinks, no wobble);
- a parallel copy (`offset`) is exact, so a family of bands with varied widths is one call;
- colours are assigned by **rules** ("the pieces between band m1 and band m2"), not hand-placed points;
- variants (palette, amount of clear, band widths) are parameters, built and compared side by side.

The output is an ordinary design file (`docs/FORMAT.md`) that opens and edits in the app.

```sh
node tools/build.ts designs/src/<name>.ts --sheet          # build every variant + a contact sheet
node tools/build.ts designs/src/<name>.ts --variant warm --render   # one variant + PNGs
```

`designs/src/example-sweeps.ts` is a complete, commented example. Read it first.

## Conventions

- Inches; origin at the **top-left** of the opening; x right, **y down**.
- Angles are **degrees**. A **heading** of 0° points right, **90° points down**, 180° left, −90° up.
- A positive **turn** is **clockwise on screen**: a turn to your right as you travel.
- A positive **offset** is to the **right of the direction of travel**. For a line travelling down,
  right is screen-left, so step screen-right with negative offsets.
- Run lines **off the frame** at both ends (`.toEdges(d.frame)`), not exactly onto it.

## Drawing lines (`Path`)

All constructors return an immutable `Path`.

| Call | What it makes |
| --- | --- |
| `turtle(start, heading).forward(len).turn(deg, radius)…path()` | The most direct way to draw a graceful line: go straight, then bend by `deg` on a circle of `radius`. Also `.turnTo(heading, radius)` and `.to(point, arriveHeading?)`. |
| `biarc(p0, h0, p1, h1)` | Two tangent arcs from p0 (leaving at heading h0) to p1 (arriving at heading h1): the cleanest S-curve or sweep between two known points. |
| `through(points, { startHeading?, endHeading? })` | A smooth line through 2–5 points (tangent arcs; points on a circle give exactly that circle). Made for **tracing** a line off a reference. Fewer points, cleaner line. |
| `arc3(a, b, c)` | One circular arc from a through b to c. |
| `line(a, b)`, `ray(p, heading, len)` | Straight lines. |
| `circle(c, r)` | A full circle (closed). |
| `teardrop(tip, bulbCentre, radius)` / `teardropAt(tip, heading, length, radius)` | Round bulb, straight sides, sharp tip (closed). Keep the tip angle ≥ ~35° (tip not too far from the bulb). |
| `family(base, gaps, frame?)` | `[base, base offset by gaps[0], by gaps[0]+gaps[1], …]`: parallel bands. Vary the gaps. Pass the frame to run every band to the edges. |
| `tie(from, frac, to, angleDeg?)` | A short line from the point at `frac` along `from`, straight across (square, or tilted by `angleDeg`) until it meets `to`. Ties break long bands into cuttable pieces. **Stagger them.** |

Path methods: `.offset(d)`, `.reverse()`, `.extend(a, b)`, `.toEdges(frame)`, `.at(frac)` / `.atDist(d)`
(→ `{ p, t, n, heading }`), `.hits(other)` (crossings), `.until(other)`, `.after(other)`,
`.between(a, b)`, `.slice(from, to)` (fractions or paths), `.concat(next)`, `.length`, `.start`,
`.end`, `.startHeading`, `.endHeading`.

An offset larger than an arc's radius would fold the band over itself, so it throws. Use a gentler
curve or a smaller offset.

## Building the design (`Design`)

```ts
import { Design, turtle, family, tie, teardrop, line } from '../../src/kit/index.ts';

const d = new Design({ name: 'Sweep', notes: '…' });       // frame defaults to 25.875 × 55.938
const base = turtle([6, -0.5], 84).turn(20, 70).turn(-35, 50).path().toEdges(d.frame);
const bands = family(base, [-1.2, -3, -0.9, -4], d.frame);
d.addAll('m', bands);                                       // strokes m0…m4
d.add('t1', tie(bands[1], 0.35, bands[2], 10));             // ends auto-attach to m1 and m2
d.add('drop', teardrop([20, 12], [20, 16], 1.6));
d.add('stem', line([20, 12], [20, -0.5]));                  // hangs the drop from the frame

d.glass('field', 'Pale Blue Artique').glass('ruby', 'Ruby Red Artique').glass('steel', '538-4A');
d.slot(1, 'field').slot(2, 'ruby').slot(3, 'steel');       // slot 1 is the background
d.paint(3, { between: ['m1', 'm2'] });
d.paint(2, { inside: 'drop' });
export default d;
```

- `d.add(id, path)` adds a lead line. Open lines whose ends land on an earlier line (or the frame
  edge) are **attached** to it, so they stay glued when someone drags that line in the app. Add the
  lines that others hang from first.
- `d.glass(id, query)` takes a catalogue name (`'Ruby Red Artique'`, or any product in Oceanside's
  line such as `'Medium Amber Artique'`), an Oceanside code (`'152A'`, `'110-8A'`), a catalogue id
  (`'oc:110-8A'`), `{ family, texture }` for a combination Oceanside doesn't list, or a custom
  `{ name, hex, texture }`. Typos throw with suggestions. Non-standard glass is listed by the build
  ("confirm with your fabricator").
- `d.paint(slot, selector…)` colours pieces; later rules win; unmatched pieces get `background`
  (slot 1 unless you pass `background` to the constructor). A rule that matches nothing throws, so
  mistakes surface. Selectors:
  - `{ between: ['a', 'b'] }`: pieces bounded by both lines (a band);
  - `{ touches: 'a' }` or `{ touches: ['a', 'b'] }`: pieces bounded by any of them;
  - `{ inside: 'drop' }`: pieces inside a closed line;
  - `[x, y]`: the piece containing a point;
  - `{ and: [...] }`, `{ not: … }`, or a function `(pane) => boolean` (`pane.center`, `.area`,
    `.strokes`, `.bbox`).
- `d.paintSeq([2, 5], selector, along)` alternates slots over the matched pieces in order along a
  path (e.g. two blues alternating down a band).
- `d.panes()` lists the pieces (for writing function selectors or checking counts).

## Variants

Export a function and a `variants` object; `tools/build.ts` builds each to
`designs/<name>-<variant>.json` and, with `--sheet`, puts them on one contact sheet:

```ts
export const variants = { cool: { warm: false, clear: 0.1 }, warm: { warm: true, clear: 0.1 }, airy: { warm: false, clear: 0.25 } };
export default function (p: { warm: boolean; clear: number }) { const d = new Design({ … }); …; return d; }
```

Make variants differ on **one axis at a time** (palette, amount of clear, band widths, where the
sweeps cross) so people can tell what they're reacting to.

## Recipes

**A family of sweeps with varied widths.** Draw one good line with `turtle` or `biarc`, then
`family(base, [gaps…], d.frame)`. Mix narrow (0.8–1.5") and broad (3–5") gaps. Break each band with
2–4 staggered `tie`s so no piece runs much over ~30 sq in.

**Crossing families.** A second family at a different angle (e.g. a long low arc across the lower
third) gives the "crossing arcs" look. Each crossing is a four-way junction; a few read as
deliberate, dozens read as a crazy quilt. `validate` reports the X-junction count.

**Bands that converge.** Families are parallel. For bands that taper or gather (a trunk splaying
into branches), draw each line separately with `biarc` from a shared region to its own end, or offset
from different bases.

**A drop at the end of a branch.** `teardrop(tip, bulb, r)` with its tip on the branch line (the tip
lands on the line, so it joins), or hang it from a line with a short stem to the tip.

**A circle behind branches.** Add the circle, then the branch lines over it. Crossing lines split it,
which is what "behind" looks like in glass. Paint the circle's pieces with
`{ and: [{ inside: 'sun' }, …] }` and the branches' pieces after (later rules win).

**Tracing a reference.** See "Tracing" in `docs/DESIGN-AGENT.md`. In short: straighten the image
with `tools/rectify.ts`, render it with an inch grid (`tools/render.ts blank.json out/trace.png
--underlay out/ref.png --grid`), read 3–5 points along each main line, and draw it with
`through(points)`. Compare with `tools/render.ts <design> out/x.png --compare out/ref.png`.

## Pitfalls

- Equal gaps and evenly spaced ties look mechanical. Vary them.
- `through()` with many points reintroduces lumps. Use 3–5 points, or fix the end headings.
- Ties that line up across several bands make a straight "hinge" line. Stagger them.
- Crossings at shallow angles make slivers. Cross at ≥ 30°.
- Lines that end short of the frame dangle. End them on the frame (`toEdges`), on another line
  (`until`, `tie`), or on a drop.
