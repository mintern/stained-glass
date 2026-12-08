# Design file format — `stained-glass-design/1`

A design is one JSON file. It describes the **lead lines** (strokes) of a stained-glass panel and
which **palette slot** each piece of glass uses. The app derives the individual glass pieces
("panes") from wherever lines cross, so you never list pane outlines yourself.

This spec is written for both people and agents. Validate any file with:

```sh
node tools/validate.ts designs/my-design.json        # facts + warnings (tiny pieces, slivers, dangling lines…)
node tools/render.ts designs/my-design.json out/my.png --mode both --numbers   # look at it
```

## Coordinates

- Units are **inches**.
- Origin `(0, 0)` is the **top-left corner of the glass opening**; **x grows right, y grows down** (SVG convention).
- The default opening is **25.875 wide × 55.938 tall**. So the
  bottom-right corner is `(25.875, 55.938)`.
- The frame edge is itself a lead line (a U-channel came). Every piece touching the edge is bounded by it.

## Top level

```jsonc
{
  "format": "stained-glass-design/1",   // required for forward compatibility
  "name": "Blue sweep with amber drops", // shown in the app
  "notes": "Optional free text: intent, open questions, what changed.",
  "frame":  { "width": 25.875, "height": 55.938 },
  "caming": { "width": 0.21875, "profile": "round", "finish": "black-patina" },
  "strokes": [ /* lead lines, see below */ ],
  "colors":  [ /* the handful of chosen glasses */ ],
  "slots":   [ /* ~12 numbered palette squares, each pointing at a colour */ ],
  "panes":   [ /* which slot each piece uses, by a point inside it */ ]
}
```

Everything except `strokes` has a sensible default; a file with only `strokes` loads fine
(all pieces then use slot 1).

## Strokes (lead lines)

A stroke is a cubic Bézier path, like a path drawn with a pen tool.

```jsonc
{
  "id": "sweep1",              // unique; referenced by attachments. Use readable names.
  "anchors": [
    { "p": [6, -0.5], "out": [1, 9] },
    { "p": [12, 24], "in": [-3, -6], "out": [3, 6] },
    { "p": [26.5, 38], "in": [-6, -3] }
  ],
  "closed": false,             // true for loops (circles, teardrops); the last anchor connects back to the first
  "start": { "to": "frame" },  // optional attachments for open strokes, see below
  "end":   { "to": "sweep2", "t": 1.4 },
  "width": 0.21875             // optional: override came width for this stroke only
}
```

### Anchors

- `p`: the point `[x, y]` the line passes through.
- `in` / `out`: Bézier **handles, relative to `p`** (offsets, not absolute positions). `out` shapes the
  segment leaving this anchor; `in` shapes the segment arriving at it.
- Omit a handle for a sharp corner on that side.
- `kind`: `"smooth"` or `"corner"`. It only affects how the editor drags the handles; it doesn't change the geometry.
- **Shorthand**: an anchor can be just `[x, y]`, meaning a corner with no handles.
- A segment whose two facing handles are both missing is a **straight line**.

Example: a straight line across the panel, then a gentle arc:

```json
{ "id": "bar", "anchors": [[-0.5, 20], [26.5, 20]] }
{ "id": "arc", "anchors": [ { "p": [-0.5, 30], "out": [9, -6] }, { "p": [26.5, 30], "in": [-9, -6] } ] }
```

### Overshoot is fine (and recommended)

Strokes may extend **past the frame**; they're clipped to the opening. To make a line run cleanly into
the frame edge, start or end it about 0.5" outside the opening (e.g. `x = -0.5` or `y = 56.4`). This is
more robust than landing exactly on the edge.

### Crossings make pieces

Wherever two strokes cross, the app splits the glass. A line that ends **within 0.03"** of another line
joins it (a T-junction). A line that ends mid-glass, touching nothing, is a **dangling** lead. It's
decorative only, since a piece of glass can't be cut with a slit in it, so avoid these
(`validate` warns about them).

### Attachments: keeping lines connected while editing

An open stroke's `start` / `end` can be **attached** to another stroke or to the frame. The app then
keeps that endpoint glued on as the host line is dragged, which is what you want for a connector between
two sweeps.

- `{ "to": "frame" }`: the endpoint is kept on the nearest frame edge.
- `{ "to": "<strokeId>", "t": T }`: the endpoint sits on stroke `<strokeId>` at **global parameter T** =
  *segment index + local t*. For a host with anchors A0, A1, A2: `T = 0` is A0, `T = 0.5` is halfway
  along segment A0→A1 (by curve parameter), `T = 1` is A1, `T = 1.25` is a quarter of the way from A1 to A2,
  `T = 2` is A2. On straight segments, local t is exactly the fraction of the length.
- The endpoint's own `p` is overwritten when the file loads, so just put an approximate value.
- Attachments can't form cycles. If A attaches to B and B attaches to A, the second one is ignored.

Attaching is optional. Unattached lines that cross or touch still make pieces; they just won't
*follow* each other when someone drags one in the editor.

### Closed strokes: circles, teardrops, ovals

`"closed": true` connects the last anchor back to the first. A circle of radius `r` centred at `(cx, cy)`
uses 4 anchors with handle length `k = 0.5523 × r` (the "circle kappa"):

```json
{ "id": "drop1", "closed": true, "anchors": [
  { "p": [20, 8],  "in": [-1.66, 0], "out": [1.66, 0] },
  { "p": [23, 11], "in": [0, -1.66], "out": [0, 1.66] },
  { "p": [20, 14], "in": [1.66, 0],  "out": [-1.66, 0] },
  { "p": [17, 11], "in": [0, 1.66],  "out": [0, -1.66] }
] }
```

(That's r = 3 at (20, 11), so k ≈ 1.66.) A **teardrop** is a circle whose top anchor is a corner with
no handles, pulled upward, with the side handles lengthened toward the tip. See
`designs/fixture-teardrop.json`, which also shows a drop hung from the frame by attached lines.

**Important:** a closed shape floating inside a piece, touching no other line, would need a hole
cut in the surrounding glass, and you can't cut glass that way. Connect it to something with at least one
line (`validate` warns). Two connecting lines that run to the frame or to other lines are typical.

## Colours, slots and panes

The palette is two-level, so you can swap one glass everywhere at once:

- **colors**: the handful (typically 4–8) of actual glasses chosen.
- **slots**: numbered squares (usually 12), each pointing at one colour. Several slots may share a
  colour. Slots let you group pieces ("the outer sweep", "the drops") and recolour a group later.
- **panes**: which slot each piece uses.

```jsonc
"colors": [
  { "id": "ruby",  "name": "Ruby Red",   "hex": "#9e1020", "texture": "waterglass", "glass": "152W" },
  { "id": "steel", "name": "Steel Blue", "hex": "#2f5f7a", "texture": "artique" },
  { "id": "amber", "name": "Pale Amber", "hex": "#e8c27a", "texture": "smooth", "opacity": 0 },
  { "id": "clear", "name": "Clear",      "hex": "#eef3f3", "texture": "waterglass" }
],
"slots": [ { "id": 1, "color": "clear" }, { "id": 2, "color": "ruby" }, { "id": 3, "color": "steel" } ],
"panes": [ { "at": [9, 12], "slot": 2 }, { "at": [20, 11], "slot": 3 } ]
```

Colour fields:

- `id`: unique string, referenced by slots.
- `name`: display name.
- `hex`: the glass's colour as seen with light through it, `#rrggbb`. Required.
- `texture`: one of `smooth`, `waterglass`, `artique`, `baroque`, `rough-rolled`, `hammered`, `seedy`,
  `granite`, `glue-chip`, `reeded`, `opalescent`, `wispy`, `krinkle`, `satin`, `rain`, `ice`.
- `opacity`: 0 (perfectly clear) to 1 (opaque opalescent). Optional.
- `textureScale`: texture feature size, 1 = normal, 0.5 = small/micro, 2 = wide/double. Optional.
- `glass`: catalogue id or Oceanside code (see `src/data/glass-catalog.ts`), if this is a specific catalogue glass:
  a standard-selection id (`ruby-red-artique`), an Oceanside product (`oc:110-8A`, or just `110-8A`), or
  `mix:<family>:<texture>` for a combination Oceanside doesn't list. Optional. When it names a catalogue
  glass, the app takes `hex`, `opacity`, `texture` and `textureScale` from the catalogue on load, so the
  catalogue's colours win over the file's.

Pane hints: `{ "at": [x, y], "slot": n }` assigns the piece **containing point `at`** to slot `n`.

- Put `at` well inside the piece, not near a line.
- Pieces with no hint get the first slot.
- If two hints fall in the same piece, the one with the larger optional `area` wins.
- When the app saves, it rewrites `panes` as one hint per piece (with `area`). So saved files always
  list every piece.

## Caming

```json
"caming": { "width": 0.21875, "profile": "round", "finish": "black-patina" }
```

- `width`: came face width in inches. Common sizes are 7/32 = `0.21875` (round), 3/8 = `0.375` and
  1/2 = `0.5` (flat).
- `profile`: `"round"` or `"flat"`.
- `finish`: `black-patina`, `black-polish`, `zinc`, `brass`, `oil-rubbed-bronze`, `satin-nickel`.

## Drawing good curves (tips for agents)

**Agents: prefer the design kit** (`docs/KIT.md`). It writes this format for you from true arcs, offsets
and paint rules, so you never tune handles by hand. The tips below are for small hand edits.

- **Handle length ≈ 1/3 of the segment's length**, pointing along the direction the line should travel.
  Much longer handles give loops and overshoots; much shorter ones give near-straight segments with kinks.
- **Smooth joins:** at an interior anchor, make `in` and `out` point in exactly opposite directions
  (`in = -s × out` for some positive s). Any angle between them shows up as a visible kink in the lead line.
- **Use few anchors.** A long sweeping S-curve needs only 3 anchors (start, inflection, end). Fewer anchors
  give more graceful lines and easier editing.
- **Prefer straight lines and true circular arcs** to freeform curves. They read as deliberate and
  elegant, while hand-tuned handles drift into lumps. To draw an arc of radius `r` that sweeps angle `θ`
  (at most 90° per segment; split larger arcs), place both anchors on the circle and give each a handle
  **tangent to the circle**, of length `h = (4/3) · tan(θ/4) · r` (for θ = 90°, h = 0.5523 r). An S-curve
  is two arcs that share a tangent at the inflection anchor. Nested bands are arcs with a shared centre
  (or slightly offset centres, for bands that taper).
- **Run long lines past the frame** (±0.5") instead of ending exactly on the edge.
- **Mind the pieces:** keep pieces larger than ~1.5 sq in. Avoid long thin slivers (two lines meeting at a
  very shallow angle) and deep inside curves (U shapes tighter than ~1" radius), which glass can't be
  cut into. Lines should meet at reasonably open angles (roughly ≥ 30°).
- Check your work with `tools/validate.ts`, and **look** at `tools/render.ts` output before presenting a design.

## Minimal complete example

```json
{
  "format": "stained-glass-design/1",
  "name": "Two sweeps",
  "strokes": [
    { "id": "a", "anchors": [ { "p": [-0.5, 10], "out": [10, 4] }, { "p": [26.4, 40], "in": [-6, -10] } ] },
    { "id": "b", "anchors": [ { "p": [5, -0.5], "out": [2, 18] }, { "p": [20, 56.4], "in": [-4, -18] } ] },
    { "id": "tie", "anchors": [[0, 45], [10, 46]], "start": { "to": "frame" }, "end": { "to": "b", "t": 0.7 } }
  ],
  "colors": [
    { "id": "clear", "name": "Clear", "hex": "#eef3f3", "texture": "waterglass" },
    { "id": "blue", "name": "Steel Blue", "hex": "#2f5f7a", "texture": "waterglass" }
  ],
  "slots": [ { "id": 1, "color": "clear" }, { "id": 2, "color": "blue" } ],
  "panes": [ { "at": [20, 10], "slot": 2 } ]
}
```
