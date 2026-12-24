# V-72 contract: several artboards at once, JPEG, PDF, and background blur in SVG

Status: DONE 2026-12-24, Full tier. Visualization-track item [V-72](d9-visualization-track.md#status-index). The user asked for the remaining missing features on 2026-12-24 (item 6 of the updated gap list: batch artboard export, JPEG and PDF, background blur in SVG). It builds on [V-30](viz-v30-export-contract.md) (export) and [V-45](viz-v45-export-effects-contract.md) (effects), whose rules hold unless this contract names a change. The questions in section 8 take the recommended option under the user's standing instruction of 2026-10-24 (추천안 자동 채택 2026-12-24).

It changes `editor-core` (the SVG writer, `exportSvgOmissions`, one SVG import rule), `react` (two functions) and `ui` (the Export section). It changes no scene contract, renderer, document schema, command or dependency.

## 1. What a user gets

- Two more formats: **JPEG** (at the PNG scales, on white) and **PDF** (one page, shapes as vectors).
- With several artboards on the page, or several layers selected, a checkbox exports each one by itself: PNG, JPEG and SVG as one ZIP file, PDF as one file with a page each.
- An SVG shows background blurs. The note that one was left out remains only for the rare case of section 5's limit.

## 2. JPEG (`react`)

**V72-J1.** `exportJpeg(editor, { ids?, scale?, quality? })` returns `Promise<Blob | null>`. It paints exactly as `exportPng` does (same scale range, limits, errors and null case), then puts opaque white under the image and encodes `image/jpeg` at `quality`, in (0, 1], default 0.92; a quality outside the range rejects with a `RangeError`. A browser that returns another type than asked rejects with an `Error`. The panel names the file `<name>.jpg` at 1x and `<name>@<scale>x.jpg` otherwise.

## 3. PDF (`react`)

**V72-P1 function.** `exportPdf(editor, { ids?, pages? })` returns `Promise<Blob | null>`. Without `pages` the file has one page with the export of `ids` (as `exportPng` takes them). `pages` is a list of ID lists, one per page in order; `ids` and `pages` together reject with a `TypeError`. A page whose `exportScene` is null is left out, and the result is null when none is left. An error from a page carries its index in `pages` as `page` (0 without `pages`). 1 page unit is 1 pt (Figma), so a page is its export bounds' size; a side over 14,400 (the PDF limit) scales that page down to fit. The panel names the file `<name>.pdf`.

**V72-P2 vectors.** The file is written by this repository's own code, without a library: PDF 1.4 objects, streams compressed with the browser's `CompressionStream('deflate')`, colours in `DeviceRGB`, and an isolated `DeviceRGB` transparency group on every page. An image that does not decode is left out, as in the PNG (V32-E4). In paint order:

| Export scene | PDF |
| --- | --- |
| path with a solid paint | path operators, `f`/`f*`, `S` with width, cap, join, miter limit and dash; alpha as `ca`/`CA` |
| stroke inside or outside the edge (V-71) | `S` at twice the width: inside, under the shape as a clip path; outside, in a transparency group under a luminosity soft mask that hides the shape |
| gradient paint | axial or radial shading pattern for fills and strokes, its matrix taken to the space of the page or group that holds it; stops at one offset are a jump without a zero-length interval; stops with alpha add a luminosity soft mask |
| `reflect` or `repeat` gradient of which the shape shows more than the first cycle | a picture of the node (P3): PDFium samples a shading at a fixed number of points, so many cycles in one would be off |
| image fill that shows each image pixel at most once inside the shape | the image under the shape's clip: JPEG data for a JPEG source (re-encoded at 0.95, upright), else lossless with its alpha as a soft mask |
| other image fills (repeating, edge pixels held) | a picture of the node (P3) |
| rect clip, mask | clip path (`W`, `W*`) |
| opacity below 1, blend mode, effect root | an isolated transparency group drawn once with `ca` and `BM`; PDF has all 16 blend modes. A picture inside the group is made at opacity 1 and normal blend, so neither applies twice |
| text | a picture of the node (P3) |
| drop and inner shadows | a picture of the drop shadows under the content and one of the inner shadows over it; the content stays as this table says, a container's in a group of its own so that a child's blend mode does not see the shadow |
| layer blur | a picture of the whole node |
| background blur | a picture of the blurred backdrop, cut to the glass, drawn before the node's group with normal blend and the node's opacity as `ca` |

**V72-P3 pictures.** A picture is painted by the PNG painter over a page-space box cut to the page, at 4 pixels per unit (288 dpi), or less where the box would pass 2^24 pixels or 8,192 px on a side. It is cropped to what it paints and stored lossless with its alpha as a soft mask. Images and pictures carry `/Interpolate true`, as the PNG painter smooths. The box is:

- for a path, its points grown by its stroke's reach; for text, V45-S3's cluster boxes;
- for shadows and a layer blur, the node's `contentBounds` grown by V45-S4's output reach;
- for a blurred backdrop, the read box, `contentBounds` grown by 3 σ and two units, and, going back over the earlier glasses, what each one that overlaps it reads in turn (the shared part grown by that one's 3 σ and two units). Everything painted before the node is painted over that box, so edge pixels repeat only at the page's edge, and the result is cut to the glass.

V45-P6's rejection for a browser without `filter` applies to every PDF with an effect of σ > 0.

**V72-P4 text.** Embedding text needs a font parser and subsetter, and the bytes of every font used, which a page does not have for the browser's own fonts. So text is a picture: sharp on screen and in print at normal sizes, but not selectable or searchable.

## 4. Several at once

**V72-B1 targets.** With nothing selected the targets are the active page's visible top-level frames; layers outside a frame are not among them. With a selection they are the selected nodes; a selected frame and a selected node inside it both count. The order is by position: rows from top to bottom, left to right in a row. Boxes are the targets' `exportScene` bounds, taken by top, then left, then paint order; a target starts a new row when its top is at or below the vertical middle of the row's first target. Each target exports as V-30 exports it alone. One whose `exportScene` is null is left out; with none left the panel says `Nothing to export`.

**V72-B2 files.** PNG, JPEG and SVG give one ZIP file named `<page name>.zip`, or `export.zip` for a selection, holding one file per target with V30-S1's name for it (`.jpg` for JPEG). A name already taken, ignoring case and the Unicode form of its letters, gets ` 2`, ` 3`, … before the scale suffix. The ZIP is written by this repository's own code: stored entries with the time of the export, CRC-32, UTF-8 names; above 65,535 entries or 4 GiB it fails with a `RangeError`. PDF gives one file, `<page name>.pdf` or `export.pdf`, with one page per target. A single file rather than many downloads keeps the browser from asking for permission.

**V72-B3 failure.** If one target fails, nothing downloads and the message ends with `: <target name>`. A `RangeError` reads `Image too large at <scale>x` for PNG and JPEG and `Too large for a PDF` for PDF; other errors read `Export failed: <message>`. The ZIP limit is not a target's failure and reads `Too much for one ZIP file`.

## 5. SVG background blur (`editor-core`)

**V72-G1 glass.** SVG has no backdrop filter, so the writer draws the backdrop again. For a node G whose background blur V45-S2 keeps, with σ > 0 and something painted below it, G's element becomes a `<g>` of two parts. The second draws what V-45 draws, with G's bare content (its own clip kept; no opacity, blend mode or filter) as a separate inner element with an `id`. The first, under it and marked `data-vector-studio="background-blur"`, is in page space (it carries the inverse of the product of the parent transforms as written, at 10 significant digits, so rounding cannot move it) and has G's opacity, and holds:

- a mask with G's hardened coverage (V45-P3's `h`, alpha times 127, in white), which reuses that bare content by `<use>`, so G's own shadows and blur do not widen it;
- in it, a group with a `feGaussianBlur` of G's page-space σ in sRGB, over the box of G's content grown by 3 σ (the read box);
- in that, every sibling painted before G and before each of its ancestors, by `<use>`, inside copies of those ancestors' transforms and clips. A sibling whose drawn box misses the read box is left out, and with no sibling left the whole first part is. Mask, filter and clip regions are in `userSpaceOnUse`.

**V72-G2 image edge.** Where the read box passes the image's edge, the backdrop is mirrored across that edge, and past a corner across both, so glass at an artboard's edge stays opaque; the image part and each mirrored part are clipped to the image, a mirrored part before its reflection. The PNG repeats the edge pixels instead (V45-Q4). Only one reflection per side is drawn, so glass whose 3 σ passes the image's size can turn translucent.

**V72-G3 limit.** A glass over another glass draws the first one's backdrop again, so the work can double with each overlap. The writer counts the leaves that all backdrops draw, copies through other glasses and mirrored parts included, mask copies not, in paint order; a glass that would take the total over 20,000 is written without its blur. `exportSvgOmissions` lists exactly those nodes, and stays empty otherwise. This replaces V45-G3's list.

**V72-G4 translucent backdrop.** The result is `B × k + P × (1 − k α_B)`, which over an opaque backdrop is the PNG's `B × k + P × (1 − k)` (V45-P5). Over a translucent one some of the sharp backdrop shows through. The PDF has the same rule.

**V72-G5 import.** `svgToFragment` drops an element marked `data-vector-studio="background-blur"` with its content, before reading its mask or filter, and reports `background-blur` (V33-M8 is amended), so an exported SVG pasted back has no second copy of the backdrop.

An export without a kept background blur gives the same SVG text as before.

## 6. UI (`ui`)

**V72-U1.** The format choice lists PNG, JPEG, SVG, PDF; the scale is disabled for SVG and PDF. With two or more targets a checkbox, off at first, reads `Each artboard separately` with nothing selected and `Each layer separately` with a selection. With fewer than two targets the box is gone and the export is a single one. Checked, the button reads `Export <n> artboards` or `Export <n> layers` (visible targets), and its title is the file name. V45-U1's note adds up the omissions and reads `Background blur is left out of SVG (<n> layers). Use PNG to keep it.` as before.

## 7. Acceptance criteria

| ID | Criterion | Validation |
| --- | --- | --- |
| V72-A01 | `exportJpeg`: size, type, white under transparent and translucent pixels, colours against the PNG over white by JPEG blocks of 16 × 16 pixels: every pixel within 6/255 in a block without an edge in it or 2 px around it, and every block's mean within 16/255 (amended, section 10), quality range, null | unit (fake canvas), browser |
| V72-A02 | The PDF is well formed (header, xref offsets, lengths, page count and sizes, the 14,400 rule), and its content has P2's operators for each row of the table | unit |
| V72-A03 | A PDF drawn by PDFium, the engine of Chrome and Edge, at 2 px per unit matches the PNG at 2x laid on white: solid and gradient fills (linear, radial, alpha stops, a hard stop, `repeat` over 10 cycles), a gradient stroke, a gradient inside a moved frame at opacity 0.5, strokes with dash, nested clips, a mask, a rotated node, two blend modes (one over an empty area), images (an upscaled 20 × 15 one, a JPEG, one with alpha, a repeating one), text at 14 and 120 units and, bold and struck through (V-70), at opacity 0.5, bullet lists with vertical alignment (V-70), each effect, blended children over their parent's drop shadows, a flipped image, turned image, text with a shadow and instance (V-67), a layer blur at opacity 0.5, glass in the middle and at the page's edge, at opacity 0.5, with a blend mode and with a drop shadow, a small glass of small σ over a large one of large σ, and strokes inside and outside the edge (V-71). Text and strokes are dark on light. Every channel lies within 8/255 of the range of its 3 × 3 neighbourhood in the PNG (16/255 for text and images, flipped ones drawn 8 times larger and reduced, a reach of 5 px for turned glass, and 64/255 for the fill's trace along an inside stroke), with no pixel left out, and the mean of every 16 × 16 block within 16/255, so missing text or strokes fail (amended, section 10) | the browser spec writes the PDFs and PNGs; `tooling/compare-export-pdf.py` (`pypdfium2` 5.16.0, a tool of the container, not a dependency) compares them and fails when a scene is missing |
| V72-A04 | Batch: targets, order and names (B1, B2), hidden and empty targets, a failing target; the ZIP passes `unzip -t`-style checks (CRC, sizes, UTF-8 names) and its entries equal the single exports | unit, browser |
| V72-A05 | SVG: G1's structure for a root glass, a nested one under clips, a rotated parent at x = 20,000, glass with a drop shadow (the mask names the bare content); culling; mirrored edges and corners; G3's limit and list; the text without a blur is unchanged | unit |
| V72-A06 | The exported SVG drawn by the browser matches the PNG for V-45's glass cases with an opaque backdrop (stripes, opacity 0.5, under a clip), a rotated glass, two overlapping ones, glass with a drop shadow, one with a layer blur, one with a blend mode and a flipped text: at most 6/255 per channel, with V45-A05's edge rule. Glass at the image's corner over a plain backdrop too | browser |
| V72-A07 | The panel: formats, scale state, checkbox, labels, file names, downloads, messages; V-30's and V-45's tests pass, except the assertions this contract changes (V45-A06's note and V45-A02's omission list) | unit, browser |
| V72-A08 | An exported SVG with glass pastes back without the copy and reports only `background-blur` | unit |
| V72-A09 | New exports carry TSDoc and enter the M8 export lists, `docs/host-api.md` and `docs/requirements.md`; the V-33 and V-45 contracts name the changed rules | M8 tests, review |

The browser criteria run in headed Chrome and Edge on the reference PC (`pnpm test:v30-export`), which is the evidence, and there the spec also checks each PDF's structure and page sizes. A03's comparison runs in the container on the files of the headless smoke project, and the evidence record says so.

## 8. Questions (recommended first; (a) adopted)

- **V72-Q1 PDF content.** (a) Vectors, with pictures only for what PDF cannot draw from here. (b) One picture per page: simple, but blurry when zoomed.
- **V72-Q2 PDF library.** (a) Own writer. (b) A runtime dependency such as `pdf-lib`, which would need the user's approval and does not solve text.
- **V72-Q3 JPEG background.** (a) White, as Figma. (b) The page's canvas colour.
- **V72-Q4 several files.** (a) One ZIP. (b) One download per file, which browsers interrupt with a question.
- **V72-Q5 which artboards.** (a) Every visible top-level frame. (b) A list to tick; selecting the frames on the canvas already does that.
- **V72-Q6 blur in SVG.** (a) Draw the backdrop again under a standard filter. (b) `foreignObject` with CSS `backdrop-filter`, which only browsers draw. (c) A picture of the blurred backdrop.

## 9. Known limits

- PDF text is a picture (P4). Embedding fonts would need the host to supply font files.
- SVG glass over a translucent backdrop (G4), and glass at an image edge over a detailed backdrop (G2), differ from the PNG.
- SVG viewers that ignore filters draw the backdrop's copy sharp, which looks as if there were no blur.
- A batch keeps every file in memory until the ZIP is written.
- A batch reads each target when its turn comes, so an edit made while it runs shows in the later ones.
- PDF colours are plain `DeviceRGB`; a print workflow may shift them.
- An image shown much larger than its size may look different from the PNG, as each viewer smooths in its own way.
- PDFium samples a gradient at 256 points, so a hard stop can sit up to a pixel off.
- PDFium cuts a nick into the inside of a corner when a dash goes on past it by less than half the stroke's width.
- Where a dash meets a closed outline's start, a round or square cap of the first dash can show beyond a bevel join, and a square one a little beyond the join of an obtuse corner; the PNG has the join only.
- Other PDF viewers than PDFium are not checked.
- A glass and the layers it copies carry an `id`, which SVG import takes as the layer's name.

## 10. Record

- Contract review 1 (2026-12-24, independent reviewer): NOT READY. Fixed: A03 could pass without text or thin strokes (block means); the mask must reuse G's bare content (G1); the picture boxes (P3). Also applied: many gradient cycles in PDFium, pattern space, double opacity, interpolation, rounded inverse matrices, corners, the null case, errors that name the page, messages, the reason in P4, the evidence environment, more A03 cases and the V-33 amendment.
- Contract review 2 (2026-12-24): NOT READY on one item, the backdrop box when an earlier glass lies in it; fixed as the reviewer proposed (P3, with a case in A03). Also applied: opacity and blend mode of a glass in the PDF, what G3 counts, the ZIP limit's message, the scope of V45-P6, and the wording nits.
- Amendments during implementation (2026-12-24), all to how A01 and A03 compare, after seeing the first results: PDFium moves edges and pictures by up to a pixel and a JPEG spreads an edge over its block, so the fixed per-pixel limits failed on files that look the same. A03 now allows one pixel of movement and leaves no pixel out. Its block mean still sees what is missing: a missing 1-unit black line makes 32/255, and the 14-unit text of the test makes 50 to 77/255. Turned glass gets a wider reach because the PNG gives a half-covered pixel at its edge the whole blur. A rotated glass in A06 takes V45-A05's rule of a turned node.
- Implementation review 1 (2026-12-24, independent reviewer): NOT READY. Blocking: in the PDF a blended child saw its parent's drop shadow; its content now has its own group (P2) and A03 has the scene. Also applied: the backdrop box added up the reach of every earlier glass, near or far, which made PDFs with many glasses slow and coarse (P3 amended); pictures are compressed one at a time, so a page does not hold them all; unit tests for the missing rows of P2's table; browser tests for the batch's left-out targets, messages and omission count; the comparison tool fails on a missing scene; and the nits on ties, file names, messages and A01's flat blocks.
- Implementation review 2 (2026-12-24, at `da7cf11`): ACCEPTED, with four nits, all applied (one as a limit in section 9).
- Flipped content (2026-12-24): V-67 (#634) mirrors images, text and instances by transforms and geometry, which the PDF, the JPEG and the SVG's glass draw without a change. A03 and A06 have a scene each. PDFium places a turned, mirrored image up to half a pixel of its drawing off, so A03 draws that scene finer and reduces it.
- Headed run (2026-12-24, `9c163bb1`): 133 of 134 in Chrome and Edge ([record](../evidence/v72/headed-2026-12-24.md)). The failure is a V-45 case that also fails on `main` from before V-72, because Chromium draws the same SVG file in two ways. V-45's and A06's comparison now draws the image again, up to five times, while it is over the limit by at most 4/255; the limit stays. This run is from before that change and before the merge of #639 (font weights and strikethrough), so `test:v30-export` ran headed again at `880b8c43`: 92 of 92, each SVG on its first draw.
- Strokes inside and outside the edge (2026-12-24, with V-71's U3): P2 has a row for them and A03 two scenes. 추천안 자동 채택: `inside-stroke-over-fill` may lie 64/255 outside, because the fill and the clip of the stroke are antialiased one after the other, which leaves at most a quarter of the fill (V-71 contract, section 11); `aligned-strokes` keeps the plain limit ([record](../evidence/v71/u3-swiftshader.md)).
- V-89 (2026-12-24): PDFium does not join the last dash of a closed outline to the first one, so a dashed stroke had a notch at the start corner; the canvas and the PNG join them (E24-K4). The PDF now lets the outline of a dashed stroke run on past its start, over the first dash and no further than the stroke's width. The exported SVG was right already. Acceptance: A03's new scene `dashed-corners`, which fails without the change, and its SVG against the PNG ([record](../evidence/v89/record.md)).
