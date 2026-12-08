# Stained Glass Designer

A small browser app for designing a stained-glass panel interactively, such as the glass in a
front door.

- **Drag the lead lines** (came). Lines are long Bézier strokes; glass pieces are worked out from
  wherever they cross, so pieces split and merge as you edit.
- **Palette:** ~12 numbered **slots**, each pointing at one of a handful of chosen **glass colours**.
  Hover a slot or colour to highlight its pieces, and swap a colour to recolour everything using it.
- **Two views:** a flat fabrication-style schematic, or a realistic stained-glass rendering.
- **Files:** designs are plain JSON (see [docs/FORMAT.md](docs/FORMAT.md)). Save, open, paste or drag
  them in. Hand them to an agent for design help, and keep named **Versions** of different ideas in
  the browser.
- **Exports:** PNG of the current view, a **true-scale SVG** drawing with a glass legend (to send to
  a fabricator), or the design JSON on the clipboard.

No framework and no runtime dependencies: TypeScript, HTML and CSS, bundled by esbuild.

## Running it

Requires Node 24+ (Node 26 recommended).

```sh
npm install
npm run dev          # builds, watches, and serves at http://localhost:8000
```

Open <http://localhost:8000>. Your work autosaves in the browser. Use **File → Save** to keep a file,
and **Versions** to keep several ideas side by side. `?design=designs/foo.json` in the URL opens a
specific file.

Other commands:

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests (geometry, pane identity, palette, exports, validator) |
| `npm run test:e2e` | Browser tests for files/versions/exports (headless Chromium) |
| `npm run typecheck` | Strict TypeScript check |
| `npm run build` | Bundle to `dist/app.js` |
| `node tools/validate.ts design.json [--limits l.json]` | Check a design: piece count and sizes, colour shares, tiny pieces, slivers, dangling lines, hinge lines, kinked or wobbly lines, crossings, design targets |
| `node tools/render.ts design.json out.png --mode both --numbers` | Render a design to PNG (schematic and/or realistic); `--underlay ref.png`, `--grid`, `--compare ref.png` for tracing |
| `node tools/build.ts designs/src/name.ts --sheet` | Build design files from a design-kit source (all variants), validate them, and render a contact sheet |
| `node tools/sheet.ts a.json b.json … --out sheet.png` | Contact sheet of several designs, captioned |
| `node tools/rectify.ts grid/warp …` | Straighten and crop a photo of a panel into a reference image to trace (in the app: Reference → Align corners) |

The first `npm install` downloads Playwright's headless Chromium (~150 MB). It's used only by the
render tool and the browser tests.

## Keyboard basics

Press **?** in the app for the full cheat sheet. Common keys:

- ⌘Z / ⇧⌘Z: undo / redo
- ⌘S: save; ⌘O: open; ⌘V: paste a design
- M: toggle schematic/realistic
- N: show slot numbers
- R / G: show the reference image / inch grid (Reference menu; or drop an image on the window). A new reference opens Align corners: drag the four handles onto the corners of the glass to straighten it and fit it to the opening
- Space-drag: pan
- ⌘/Ctrl + scroll or pinch: zoom
- ⌘0: fit

## Getting design help from an agent

Open a **new** Claude Code session in this folder and say:

> Read docs/DESIGN-AGENT.md and follow it.

The agent reads your brief, writes 3–5 candidate designs to
`designs/`, validates and renders them, and critiques its own output before showing you. Open the
candidates in the app, edit, save, and hand the saved file back to continue. See
[docs/DESIGN-AGENT.md](docs/DESIGN-AGENT.md).

## Deploying to GitHub Pages

The workflow in `.github/workflows/pages.yml` type-checks, tests, builds and publishes on every push to
`main`. One-time setup:

1. Push this repo to GitHub.
2. Go to **Settings → Pages → Source** and choose **GitHub Actions**.

The published site contains `index.html`, `styles.css`, `css/`, `dist/` and `designs/`. Remember that a public Pages site is public, including any designs you commit to `designs/`.

## Glass colours

`src/data/oceanside-glass.ts` lists every colour in Oceanside's sheet-glass line, the textures each is
made in, and a colour measured from Oceanside's backlit swatch photo. To refresh it, save
https://www.oceansideglass.com/collections/sheet-glass (scroll to load every product, then save as
"Web page, complete") and run:

```sh
node tools/import-oceanside.ts "path/to/Sheet Glass – Oceanside Glass™.html"
```

It needs ImageMagick (`magick`); on macOS, `sips` decodes the AVIF swatches if ImageMagick can't.
Designs that name a catalogue glass (`glass` in a colour) pick up refreshed colours when loaded.

## Layout

```
index.html, styles.css, css/   page and styles
src/model/                     document types, Bézier math, arrangement (lines → pieces), pane identity, quality metrics
src/kit/                       design kit: arcs, offsets, families, ties, drops; Design builder with paint rules
src/app/store.ts               state, undo/redo, autosave
src/view/                      SVG canvas, schematic + realistic rendering
src/tools/                     editing tools (select, bend, soft drag, pen, shapes)
src/ui/                        palette, glass picker, files, versions, exports
src/data/                      glass catalogue (Oceanside's full sheet-glass line) and caming options
tools/                         build, validate, render, sheet, rectify, import-oceanside (Node CLIs); tools/lib/ shared headless rendering
docs/                          FORMAT.md (file format), KIT.md (design kit), DESIGN-AGENT.md (agent instructions)
designs/                       design files (sample + fixtures + your ideas); designs/src/ design-kit sources
test/                          unit tests (*.test.ts) and browser tests (e2e-*.ts)
```
