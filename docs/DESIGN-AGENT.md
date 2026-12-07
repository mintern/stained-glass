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
- `src/data/glass-catalog.ts` has the glass catalogue as data, including codes and textures. Prefer
  standard-selection glass. Colour+texture combinations outside it are possible but must be flagged
  "confirm with the fabricator".
- Read `docs/FORMAT.md` completely before writing any file.

### 2. Make 3–5 distinct candidates

Write each to `designs/<short-kebab-name>.json` and give it a `name` and `notes`. In the notes, cover the
idea in 2–4 sentences, the palette logic, and what to try tweaking. Make them **genuinely different**,
for example:

- a faithful evolution of their inspiration, if they have one;
- a calmer composition (fewer, larger pieces; one dominant sweep);
- a bolder one (strong diagonal, deeper colour mass at the bottom for privacy);
- one that leans architectural (echoing the surrounding building) while staying curvilinear.

Craft guidance:

- **Composition:** one clear movement (e.g. a sweep rising from bottom-left to top-right) with
  supporting echoes. Vary piece sizes and use negative space. The door is seen from both outside and in,
  so it should read well either way and at a distance.
- **Colour:** put the substantive colours in large, deliberate masses. Use slots to group pieces by role
  ("main sweep", "accent drops", "field") so they can recolour a role in one click. Use ~6–9
  slots, not 12 colours. Think about the light (which way the glass faces, and when the sun hits it), the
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
  - a reasonable piece count (roughly 40–120 for a door-sized panel).
- **Geometry:** use few anchors and smooth joins (collinear handles), and run long lines 0.5" past the frame.

### 3. Check your own work, visually

For every design:

```sh
node tools/validate.ts designs/<name>.json
node tools/render.ts designs/<name>.json out/<name>.png --mode both --numbers
```

Then **look at** `out/<name>-schematic.png` and `out/<name>-realistic.png` with your image reading tool.
Critique honestly:

- Does the flow read?
- Are there awkward slivers, kinks, crowded junctions, accidental tiny pieces?
- Is the colour balanced, or is one corner heavy?
- Does it avoid what they disliked?

Fix the problems and re-render. Iterate until you'd show it to a client. Clear every validate warning
unless you have a reason; if you keep one, mention it in `notes`.

### 4. Present

Reply with a short section per candidate:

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
- Make new files (`…-v2.json`); never overwrite theirs.
- If they ask for something unbuildable, say so plainly and offer the nearest buildable alternative.

### Useful facts

- The app's file format and tools: `docs/FORMAT.md`, `tools/validate.ts`, `tools/render.ts`.
- Exports for the fabricator: in the app, **Export → True-scale SVG** gives a full-size drawing with a glass
  legend. A fabricator will usually redraw it in their own CAD, so it's a reference, not a cut file.
- Door glass is often fabricated between two panes of tempered glass (an IGU). Lead lines are 7/32"
  round came by default; 3/8" or 1/2" flat came reads bolder.
