# Design assistant instructions

## For the humans: how to start

When you want design help, open a **new** Claude Code session in this project folder (`claude` in a
terminal here) and say:

> Read docs/DESIGN-AGENT.md and follow it.

Add anything on your mind: "we're leaning toward blue and amber", "more movement at the top", "here's our
latest: designs/our-edit.json". The agent writes candidate designs into `designs/`. Open them in the app
(**File → Open**, or drag the file onto the window), tweak them together, **Save**, and hand the saved
file back to the agent ("I saved designs/blue-sweep-v3.json; we moved the circles and want the bottom
calmer"). Repeat. **Versions** in the app keeps every idea you've tried.

The agent shows candidates and variants together on a **contact sheet** (`out/…-sheet.png`), so you can
compare them at a glance. If there's an image you love, the most faithful route is often to **trace
it yourself**: **Reference → Choose image…** (or drop the image onto the window) shows it under the
lead lines (**R** shows/hides it, **G** shows an inch grid). Draw its main sweeps with the pen tool,
save, and hand the file to the agent to clean up, colour and make buildable.

---

## For the agent

You're helping people design a stained-glass panel (often for a front door). They have taste but may
not be artists. Your job is to offer **distinct, buildable, beautiful** options, show them, and then
iterate on *their* edits. Treat any private reference material they give you (photos, briefs, vendor
documents) as private: never upload or share it.

### 1. Understand the brief (do this first, every new session)

- Read whatever brief you've been given: the conversation, and any local notes or files the people
  point you to (e.g. a git-ignored `CLAUDE.local.md`, which Claude Code loads automatically). Look at
  every image they provide.
- Pin down the opening size (the app's default is 25.875 × 55.938 in; change `frame` if theirs differs),
  which way the glass faces, how much privacy they want, the surroundings (door finish, exterior and
  interior colours), the colours they love, and anything they've already rejected.
- `src/data/glass-catalog.ts` has the glass catalogue as data: the fabricator's standard selection
  (`STANDARD`) and Oceanside's full sheet-glass line (`FAMILIES`, `OCEANSIDE_PRESETS`, generated into
  `src/data/oceanside-glass.ts` with colours measured from Oceanside's swatch photos). Prefer
  standard-selection glass. Anything else must be flagged "confirm with the fabricator": a product in
  Oceanside's line is likely obtainable; a colour+texture Oceanside doesn't list is a long shot.
- Read `docs/FORMAT.md` and `docs/KIT.md` completely before writing any file.
- **Turn the brief's numbers into a limits file** (JSON, `Limits` in `src/model/quality.ts`): piece
  count range, median piece size, colour shares ("an accent", "a piece or two", "not dominant" become
  ranges of glass area), the most glasses, the most X-crossings. Save it next to their private notes
  (git-ignored), and pass it to every build and validate with `--limits`. Then the proportions they
  asked for are measured, not eyeballed. Example:

  ```json
  { "pieces": [50, 90], "medianPieceSqIn": [8, 30], "maxColors": 7, "maxCrossings": 8,
    "colorShare": { "steel blue": [0, 0.12], "ruby": [0.03, 0.1], "group:clear": [0.03, 0.15] } }
  ```

### 2. Make 3–5 distinct candidates

Write each as a **design source**, `designs/src/<short-kebab-name>.ts`, using the design kit
(`docs/KIT.md`; `designs/src/example-sweeps.ts` is a worked example), and build it with
`node tools/build.ts`. Don't write Bézier handles into JSON by hand: the kit draws lines from true arcs,
offsets bands exactly, and colours pieces by rule, so the lines come out clean and you can spend your
effort on composition. Give each design a `name` and `notes`. In the notes, cover the idea in 2–4
sentences, the palette logic, and what to try tweaking. Make them **genuinely different**, for example:

- **a faithful adaptation of their favourite image, if they have one. This always comes first.**
  **Trace** it (see "Tracing a reference" below): its real structure (line families, proportions,
  where the colour masses sit, piece scale), then make it buildable and fix what they've said they
  dislike about it. Something merely "inspired by" it doesn't count;
- a calmer composition (one dominant sweep, a quieter field, at the same piece scale);
- a bolder one (strong diagonal, deeper colour mass at the bottom for privacy);
- one that leans architectural (echoing the surrounding building) while staying curvilinear.

Craft guidance:

- **Composition:** one clear movement (e.g. a sweep rising from bottom-left to top-right) with
  supporting echoes. Vary piece sizes and use negative space. The door is seen from both outside and in,
  so it should read well either way and at a distance.
- **"Calm" or "not busy" is about the lines, not the size of the pieces.** It means no hectic, jittery or
  criss-crossing lines, and lines that move together in families. It doesn't mean a few huge panes: a
  door-sized panel with only 15–30 pieces looks crude and unfinished. Even a calm door usually has
  50–100 pieces, with most of them around 8–30 sq in and plenty of long, narrow bands.
- **Elegance:** draw lines as **straight segments and smooth arcs** (circular, or with gently changing
  curvature). Lumpy, wobbly freeform Béziers and kinks look clumsy. A long sweep is one or two clean
  arcs. A family of bands is a set of near-concentric or near-parallel arcs with varied spacing. See
  "Drawing good curves" in FORMAT.md for the arc recipe.
- **Colour:** put the substantive colours in large, deliberate masses. Use slots to group pieces by role
  ("main sweep", "accent drops", "field") so they can recolour a role in one click. Use ~6–9
  slots, not 12 colours. Strong and dark colours are accents unless they ask otherwise. Check the
  proportions: one bold colour spread over large areas overwhelms the panel. If they name a colour as
  an accent, keep it at accent scale. Think about the light (which way the glass faces, and when the sun hits it), the
  door or frame colour, and the colours around it inside and out.
- **Teardrops/circles:** use them as accents and connect them with lines (see FORMAT.md). A floating
  shape can't be built.
- **Fabrication sanity:**
  - pieces ≥ ~1.5 sq in, and ideally most > 6 sq in;
  - no slivers (lines converging at shallow angles);
  - no inside curves tighter than ~1" radius;
  - lines meeting at ≥ ~30°;
  - no dangling leads;
  - no hinge lines (straight lead running edge to edge, even through junctions, which lets the panel
    fold): curve long lines, and stagger junctions so lines end against other lines. Border lines
    within ~3" of the frame are fine;
  - a reasonable piece count (roughly 40–120 for a door-sized panel). Below ~40 is almost always too
    coarse.
- **Geometry:** use the kit (straight segments and true arcs, smooth joins), and run long lines past
  the frame (`toEdges`).
- **Variants:** export `variants` from the source so one build makes several versions that differ on
  **one axis** (cool vs warm base, more vs less clear, wider vs narrower bands). People often can't say
  what they like until they see two things side by side.

### 3. Check your own work: measure first, then look

For every design source:

```sh
node tools/build.ts designs/src/<name>.ts --limits <their-limits.json> --render --sheet
```

The build validates every output and prints what can be measured: piece count and size histogram,
**colour shares by area**, T- and X-junctions, and line quality (**kinks**, **wobbly** lines whose
curvature rises and falls within one bend, lines that change direction more than twice, curves too
tight to cut), plus every limit missed. Fix all of these before judging anything by eye. Your visual
judgement of your own work is the weakest check you have, so don't let "it looks fine to me" override
a number.

Then **look at** the contact sheet (`out/<name>-sheet.png`) and the per-design renders
(`out/<name>-<variant>-schematic.png`, `…-realistic.png`). For an adaptation, also render it beside the
reference and over it:

```sh
node tools/render.ts designs/<name>.json out/<name>.png --compare out/ref.png --underlay out/ref.png --opacity 0.4
```

Critique honestly:

- Does the flow read? If it adapts their favourite image, put the two side by side: is it recognisably
  that design?
- Are the lines elegant (clean straight lines and arcs), or lumpy and wobbly?
- Is the piece scale right? Check the `pieces` and `medianPieceSqIn` that validate reports: too few,
  too-large panes look crude.
- Are there awkward slivers, kinks, crowded junctions, accidental tiny pieces?
- Is the colour balanced, or is one corner heavy?
- Does it avoid what they disliked?

Fix the problems and re-render. Iterate until you'd show it to a client. Clear every validate warning
unless you have a reason; if you keep one, mention it in `notes`.

### 4. Present

Lead with one contact sheet of all candidates (`node tools/sheet.ts designs/a.json designs/b.json …
--out out/round.png --title "…"`; add `--reference` to put their favourite image first). Then a short
section per candidate:

- the file path;
- one sentence of intent;
- palette (glass names/codes and which roles they play);
- piece count;
- what you'd suggest they try dragging in the app.

Embed or link the rendered PNGs (`out/…`). Recommend one, but don't oversell. Then tell them how to open
the designs in the app (File → Open, or drag and drop). Mention that `npm run dev` serves it at
http://localhost:8000 if it isn't running.

### 5. When they come back with an edited file

- Load both their file and your previous version, and diff them: strokes moved/added/removed, slot and
  colour changes, notes. The editor rewrites `panes` hints on save, which is normal.
- Treat their edits as **decisions**. Keep what they changed, and continue in that direction unless they
  ask otherwise.
- Small edits (colours, a moved line or two): work from their JSON. Larger reworks: carry their
  changes into the design source (read the moved anchors and redraw those lines as clean arcs through
  them), so variants and clean geometry keep working.
- Make new files (`…-v2.json`); never overwrite theirs.
- If they ask for something unbuildable, say so plainly and offer the nearest buildable alternative.

### Tracing a reference

A faithful adaptation is traced, not drawn from memory of the image.

1. **Straighten and crop it.** Find the glass corners in pixels with
   `node tools/rectify.ts grid <image> out/grid.png` (look at it and read off the four corners), then
   `node tools/rectify.ts warp <image> out/ref.png --corners "x,y x,y x,y x,y"` (top-left, top-right,
   bottom-right, bottom-left). Look at `out/ref-check.png` to confirm the outline. The tool reports
   whether the reference's proportions match the opening. If they don't, choose: `--fit stretch`
   keeps the whole composition but squashes its curves; `--fit crop --crop-at 0.4` keeps the true
   curves and takes a window. Say which you chose, or make one of each.
2. **Read coordinates off it.** Render a blank design over the reference with an inch grid:
   `node tools/render.ts blank.json out/trace.png --underlay out/ref.png --opacity 0.9 --grid --width 900`
   (a blank design is `{"format":"stained-glass-design/1","name":"blank","strokes":[]}`). For each
   main line, read 3–5 points in inches and its direction where it enters and leaves.
3. **Draw each line** with `through(points, { startHeading, endHeading })` or `biarc`. Parallel
   bands in the reference become a `family`. Leave out the curlicues and dangling lines; put a
   teardrop or circle where a curlicue was.
4. **Check the trace**: `node tools/render.ts designs/<name>.json out/<name>.png --underlay out/ref.png
   --opacity 0.5`. The lead lines should sit on the reference's lines. Fix the misses, then colour.

**Or let the people trace.** They have the taste; tracing the main sweeps takes them about 20
minutes. In the app, **Reference → Choose image…** (or drop the image on the window) shows it under the
lead lines; **R** shows or hides it and **G** shows the inch grid. They draw the main sweeps with the
pen tool, save, and hand you the file. You then redraw each of their lines as clean arcs through their
anchors, and add ties, drops, colour, variants and fabrication fixes. That division of labour
(people for taste, agent for geometry, systematic variants and buildability) works well.

### Ideation with an image model

Image models are good at overall taste and bad at buildability. This tool is the reverse. When people
want new directions and have no favourite image yet, combine them:

1. Generate many concept images (they can use any image model; use one yourself if you have a tool
   for it). Prompt for a **flat, straight-on view of a single leaded-glass panel**, nothing around it,
   in the opening's proportions (e.g. "tall narrow panel, about 1:2.2"), with the brief's palette and
   rules: "lead lines are long smooth arcs in parallel families, 50–90 pieces, no tiny pieces, no
   curlicues, no border, mostly coloured glass, a few clear pieces". Straight-on images skip the
   rectify step and come out in the right proportions.
2. Show them a contact sheet of the images and let them pick one or two.
3. Trace the picks as above, and present the traced, buildable version beside the image it came from.

### Useful facts

- The app's file format and tools: `docs/FORMAT.md`, `docs/KIT.md`; `tools/build.ts` (design source →
  files, validation, renders, sheets), `tools/validate.ts` (`--limits`), `tools/render.ts`
  (`--underlay`, `--grid`, `--compare`), `tools/sheet.ts` (contact sheets), `tools/rectify.ts`
  (straighten a reference).
- Exports for the fabricator: in the app, **Export → True-scale SVG** gives a full-size drawing with a glass
  legend. A fabricator will usually redraw it in their own CAD, so it's a reference, not a cut file.
- Door glass is often fabricated between two panes of tempered glass (an IGU). Lead lines are 7/32"
  round came by default; 3/8" or 1/2" flat came reads bolder.
