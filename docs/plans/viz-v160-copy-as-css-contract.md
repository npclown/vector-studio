# V-160 contract: copy layers as CSS

Amended 2026-12-30 by [V-168](viz-v168-arrowheads-contract.md): the note "the arrowheads" also stands on a path that shows one (V168-X2).

Amended 2026-12-30 by [V-167](viz-v167-stroke-sides-contract.md): a stroke whose sides differ in width is written as a border, which lies inside the box and gives a `box-shadow` no reach (V160-P6, P7; V167-X2).

Amended 2026-12-30 by [V-169](viz-v169-layout-baseline-strokes-stacking-contract.md), unit U1: a baseline row, the room of the strokes and the first layer on top are written by V169-C2 to C4 (V160-P3).

Amended 2026-12-31 by [V-169](viz-v169-layout-baseline-strokes-stacking-contract.md), unit U3: only a flipped instance in a baseline row has a note for its baseline (V169-C2).

Amended 2026-12-31 by [V-170](viz-v170-corner-smoothing-rounded-polygons-contract.md), unit U1: a layer with smoothed corners is written with its `border-radius` and a note that the smoothing is not (V160-P4; V170-X2).

Status: implemented 2026-12-29 (KST), [#795](https://github.com/npclown/vector-studio/pull/795); the clipboard tests on the main PC (V160-A6, `test:v104-copy-as`) and the user's hand check are owed. The contract was approved the same day under the standing rule (independent reviews r1 and r2, all findings applied; record in section 7). Full tier (a public query, a new value of a public type and user-visible behavior). Visualization-track item [V-160](d9-visualization-track.md#status-index), item 16 of the ranked gap audit of 2026-12-28, picked by the coordinator under the user's standing instruction of 2026-12-25 to keep going with the next step. The questions of section 6 take the recommended option (추천안 자동 채택, recommended option auto-adopted, 2026-12-29).

## 1. Need

A person who builds a page from a drawing needs sizes, colours, type and spacing as CSS. Today they read each value off the property panel, or copy the layer as a picture or as SVG ([V-104](viz-v104-copy-as-contract.md)), which holds no layout and no text styles. Figma has "Copy as CSS".

Nothing here changes a document, a command or the stored format; `FORMAT_REVISION` stays.

## 2. Behavior

**V160-Q query.** `exportCss { ids }` answers `CssExport | null`: `text`, a style sheet, and `notes`, how many of its comments name something the rules leave out or only come near ("notes" below). `ids` are nodes of the active page; unknown IDs and those of other pages are left out, and null is returned when none is left or `ids` is no array. It reads the document and raises no event.

**V160-C copy.** `copyAs(editor, 'css', { ids })` writes `text` to the system clipboard as plain text, under V104-C3 and C4: `empty` when the query is null, `failed` with the reason, and `CopyAsNotice` carries `notes` when above 0. Unlike PNG and SVG, a layer that draws nothing is copied, since its sizes and layout are still of use.

**V160-U places.** "Copy as CSS" (`context-copy-as-css`) follows "Copy as SVG" in the "Copy/Paste as" submenu of the canvas and of a layer row, and in the Edit group of the command search (`copyAsCss`), greyed there without a selection. It has no key. The toolbar's notice says `Copied as CSS`, or `Copied as CSS. 1 note in the text says what CSS cannot show` (`2 notes in the text say …`), or `Nothing to copy as CSS`, or `Not copied as CSS: <reason>`.

### 2.1 The text

**V160-T1 one rule per layer.** Each layer gives one rule, `.name { … }`, with one declaration a line, two spaces in, and an empty line between rules, the bottom layer first and a container before its content, as elements stand in a page. Only the given layers are written, not what is in them. The class is the layer's name in lower case, with every run of characters other than letters, marks and digits of any script, `_` and `-` turned into one `-`, trimmed of `-`; `layer` when nothing is left, and `layer-` before one that starts with a digit. A class that is already used gets the first free one of `-2`, `-3` and so on.

**V160-T2 numbers and colours.** Lengths are in `px`, numbers have at most 4 decimals, as in the SVG export. An opaque colour is `#rrggbb`, another `rgba(r, g, b, a)` with `a` at 4 decimals.

**V160-T3 comments.** A rule begins with its comments, one a line: `/* Hidden layer */` for a layer that is itself hidden, whose rule ends in `display: none`, the names of styles (`/* Fill style: Brand/Primary */`, also `Stroke`, `Text`, `Effect`), and the notes, `/* Not in CSS: … */`. The first two are not counted in `notes`. `*/` inside a name is written `* /`, and line breaks are spaces, so a name never ends a comment.

**V160-T4 variables.** Where a declaration's value is exactly that of a variable bound to it, it is written `var(--name, value)`: the name made as a class is, but without the prefix rules, and `variable` when nothing is left; variables whose written names are equal are told apart by `-2`, `-3` in panel order. The value is the one the layer has now, so the text works with or without the variables defined. It is used for the colour of a solid fill, of a stroke and of a text with one colour, the stroke's width, opacity, corner radius, gap, paddings, width, height and font size. A fill with an opacity of its own, and the text, visibility and style keys, are not written by variable. An opacity bound to a variable is written also at 1.

### 2.2 What each property gives

**V160-P1 size.** `width` and `height` from the frame, as drawn. An axis that hugs in effect (an auto-layout frame, component or instance with a participant, or an automatic text) is `width: fit-content`, and no `height`; without a participant, and for the width of a wrapping row, whose lines `fit-content` breaks otherwise, it is the present size. An axis that fills in effect is P3's. Size limits that hold give `min-width`, `max-width`, `min-height` and `max-height`. `box-sizing: border-box` stands with a padding.

**V160-P2 place.** A layer directly on a page has no position: the page is an endless canvas. A layer inside a container that does not lay it out has `position: absolute; left; top` of its frame in that container. A participant of an auto layout, a hidden child of one, and any other container with children has `position: relative`, so that later layers are drawn over earlier ones as on the canvas. A rotation is `transform: rotate(…deg)`, about the centre as on the canvas.

**V160-P3 auto layout.** A frame or component with auto layout, and an instance of one, gives `display: flex`, `flex-direction: column` when vertical, `flex-wrap: wrap` with `align-content`, `justify-content` and `align-items` (always written, since CSS would stretch), `gap` (row then column gap where the two differ) and `padding`. With "space between" in one line the gap is left out unless a child fills that axis or the frame hugs it, as the canvas does, and beside a child that fills it is written as a start alignment; a wrapping row keeps it, since it decides where lines break.
- A participant that fills the main axis has `flex: 1 1 <basis>` and a minimum of 1 px, the canvas's smallest share, or its own. The basis is 0 in a wrapping row, and in one line the largest sum of main-axis paddings among those that fill, since CSS would add each one's paddings to its share. One that fills the other axis has `align-self: stretch`, or `100%` of the size where it has a minimum or a maximum in a layout of one line, so that it stays aligned. Any other has `flex-shrink: 0`. A fill that is without effect on the canvas, and a height fill in a wrapped line where every child fills, is the present size.
- Notes: a negative gap that has an effect, written as 0; "space between" whose children are longer than the room, which the canvas overlaps, or nearer than the gap because of a maximum; "space between" in a wrapping row beside a child that its maximum width holds; a child that fills the height of a wrapped line and whose content is higher than the line; and a participant turned by other than a half turn, whose rotated box CSS does not lay out.

**V160-P4 corners and clipping.** `border-radius` from the stored radii (CSS shrinks radii that do not fit by the canvas's rule), one value or four; `50%` for an ellipse. A frame, component, set or instance with children that clips has `overflow: hidden`.

**V160-P5 fills.** The fills that draw, the top one first, are one `background`. A lone colour is `background: <colour>`; a colour over another fill is a one-colour gradient. A fill's opacity goes into its colours. Blend modes are `background-blend-mode`; a blended fill whose fills below it are not opaque together, the bottom one always, is a note, since the canvas blends it with the page too.
- Linear gradient: the angle and the stop positions that give the same colour at every point of the box, also for a turned and squashed gradient. `repeat` is `repeating-linear-gradient` with a period from offset 0 to 1, whatever the first and last stops are; `reflect` the same with the stops there and back, a period of 2.
- Radial: `radial-gradient(<rx> <ry> at <x> <y>, …)`, with `repeat` and `reflect` as for linear; exact unless its ellipse is tilted, which is a note.
- Angular: `conic-gradient(from <angle> at <x> <y>, …)`, its stops reversed when the gradient is mirrored; exact when it is neither squashed nor skewed, else a note.
- Diamond: the radial gradient that reaches as far, with a note.
- Image: `url("image-1.png")`, numbered by picture over the whole text (`.jpg`, `.webp`, `.gif` by its type; the picture itself is not in the text), placed as its mode and crop say. That the picture is to be saved beside the page is a note; so are its opacity, its mirror and its adjustments.

**V160-P6 strokes.** The visible top stroke of a box is `outline: <width> solid|dashed <colour>` with `outline-offset` of minus the width inside, minus half of it centred and 0 outside, which draws it where the canvas does and moves nothing. Notes: a dashed stroke's own pattern; a gradient (the first stop's colour is used); further strokes; round or bevelled joins that reach more than 1 px out of a box with a square corner, which `outline` keeps square; and a child that lies on the stroke's inner part, since the canvas draws the stroke over the content and a page draws a positioned child over the outline.

**V160-P7 effects.** Visible shadows of a box whose fills are opaque are `box-shadow`, with `inset` for an inner one and blur equal to the radius. The list is written in reverse, since the last shadow is on top on the canvas and the first in CSS. An opaque fill is a colour or a gradient of alpha 1 at opacity 1, or a JPEG at opacity 1 that covers the box.
- The spread is the effect's own on a layer that shows spread (V109-R1), and 0 with no note on one that does not. The outer reach of the strokes is added to it for a drop shadow in both cases, as the canvas's shadow is that of box and stroke, and taken off for an inner one, except on a frame, component or instance that shows spread.
- Without an opaque fill, and on a group or a text, a drop shadow is `filter: drop-shadow(…)` with half the radius (its number is the deviation), in reverse too. An inner shadow there, and a spread that shows there, are notes.
- Notes also: an inner shadow of a box with a stroke or with a child near its edge, which the canvas shades and a page does not; a child that leaves a frame that does not clip, whose shadow a `box-shadow` leaves out.
- A layer blur is `filter: blur(<radius / 2>)`, last. A background blur is `backdrop-filter: blur(<radius / 2>)` on a layer with a fill that draws; on any other, a note. An instance without effects has those of its component.

**V160-P8 opacity and blending.** `opacity` below 1; `mix-blend-mode` for a mode other than normal; `isolation: isolate` for a container set to Normal.

**V160-P9 text.** `font-family` (a quoted family, a generic one bare), `font-size`, `font-weight`, `font-style: italic`, `line-height` as a plain number (since V-161 in px where the text has such a line height), `letter-spacing` in `em` when not 0 (since V-161 that of the chosen style, which can differ from the node's), `text-align` when not left, `text-decoration`, `text-transform`, `color`. `white-space` is `pre` for a text that sizes its width and `pre-wrap` otherwise, so that its lines and spaces stay, the latter with `word-break: keep-all` and `overflow-wrap: anywhere`, as the canvas breaks lines. Vertical alignment in a fixed box is a column flex box with `justify-content`. A truncated text has `display: -webkit-box`, `-webkit-box-orient: vertical`, `overflow: hidden` and a `-webkit-line-clamp` of its most lines, or of the lines its fixed box holds. A gradient colour is a `background` clipped to the text. When runs differ, each property is that of the style that covers the most characters, the first of equals, and a note says that some of the text has another style. Notes: lists, paragraph spacing, links (since V-161), a mirrored text, and vertical alignment together with truncation. The words themselves are not in the text.

**V160-P10 shapes.** A path, boolean, polygon, star, arc or custom shape is a box with its fills and `clip-path: path("…")` in px (`path(evenodd, "…")` by its rule), exact for the fills. Notes, each once: its strokes, and its shadows and layer blur, which the clip would cut; each says that "Copy as SVG" keeps them. A shape without a visible fill has no `clip-path`. A boolean without a result is a box with a note.

**V160-P11 lines.** A line is a box as long as the line and as high as its stroke, in the stroke's colour, turned by the line's angle and the layer's rotation about its middle; round ends are a `border-radius`, round and square ends make it longer by the width. `left` and `top` are those of that box before it is turned. In an auto layout, margins (negative ones too) give it the room of the layer's frame, and its length is the present one also where it fills. Notes: arrowheads, dashes, a gradient, further strokes, shadows and blurs. A line without a stroke is a box with no background.

**V160-P12 instances.** An instance gives what its component's own box gives, with the instance's overrides, mirror and variable mode as drawn, its own frame, blend mode and place, and the product of its opacity and the component's. A mirrored content is a note.

**V160-P13 groups.** A group gives size, place, opacity, blend mode and effects; a mask group has a note.

Layout grids, guides, locks, constraints and extension data are not written and have no note: nothing of them is drawn at the present size.

## 3. Acceptance criteria

| ID | Criterion | Evidence |
| -- | -- | -- |
| V160-A1 | Q and T1 to T4: the exact text for a rectangle, two layers, a nested pair, names with a digit first, Korean, Hindi, symbols only, `*/`, a line break and doubles; order; unknown IDs and those of another page; null; bound variables of every key of T4, a changed mode, two variables of one name and of names that are written alike, a fill with an opacity; the document, history and revision unchanged | Unit |
| V160-A2 | P1 to P13: for each sentence of 2.2 a layer that shows it, with the declarations and notes expected, `notes` equal to the number of `Not in CSS` comments | Unit |
| V160-A3 | A browser's own CSS parser keeps every declaration of a style sheet made from one layer of each kind and option: none is dropped as invalid | Browser |
| V160-A4 | Drawn alike: in Chromium an element with the copied rule and the layer's `exportPng` image, both at 1x over white, differ by at most 3/255 in every channel of every pixel, leaving out pixels within 2 px of the picture's border, of an edge of the shape, its stroke or a jump of a gradient, for: solid and half-transparent fill; two fills; linear gradients at an angle in a wide box with `pad`, `repeat` and `reflect`; radial; a repeating and a reflected radial with first and last stops inside 0 to 1; angular in a square, also mirrored; an image without fine detail in each mode and cropped; a multiply fill over an opaque one; opacity; a frame with a stroke and content that keeps clear of it; a star and an even-odd path; ellipse; four radii; strokes inside, centred and outside; a turned line with round ends. A drop and an inner shadow with and without spread, a drop shadow of a half-transparent fill and of a stroked box, two shadows that overlap, and a spread together with an outside stroke, and a layer blur differ by at most 8/255 | Browser |
| V160-A5 | Laid out alike: elements built from the rules of an auto-layout frame and its children (row, column, wrap, space between, fills on both axes, hug, padding, limits, a maximum on a centred fill, fills with different paddings, a wrapping row that hugs, "space between" that hugs, more filling children than room, a line as divider, an absolute child) have boxes within 0.5 px of the layers' frames; an absolute child below a text in the layer order does not cover it | Browser |
| V160-A6 | Studio: "Copy as CSS" from the canvas menu, a layer row and the command search puts the query's `text` on the system clipboard and shows its notice, with and without notes; a hidden layer is copied; the document, undo depth and the editor's own clipboard are unchanged and a canvas key works afterwards. The tests keep the clipboard by `tests/support/clipboard-keeper.ts` (V104-T1) | Browser |
| V160-A7 | `copyAs`: writes once, `empty`, a refused write, a missing clipboard, `notes`; the menu item, the search entry and the notice texts | Unit |
| V160-A8 | `pnpm check` passes. Headless in the cloud and headed in Chrome and Edge on the main PC: `test:v160-copy-as-css`, `test:v104-copy-as`, `test:v96-layer-search-menu`, `test:v98-command-search`. A6 and `test:v104-copy-as` need the PC unlocked | Runs |

## 4. Limits

- Each rule describes one layer; the HTML is the reader's work. Classes come from layer names, so two copies can use one class for different layers.
- The selection never holds a layer together with its container, so a frame and its content take two copies in the studio (siblings go in one); a class can then appear in both. `exportCss` and `copyAs` take any IDs.
- Positions are those of the present size: constraints (right, centre, stretch) are not turned into `right` or percentages.
- `outline` is used where a developer may expect `border`: a border would take room and move the background. A focus style of the page that sets `outline` replaces it.
- Several `drop-shadow` filters each also shadow the one before. The outline of a thin ellipse with a thick stroke is an ellipse, not the even band of the canvas. Chromium rounds an outline's width down to whole pixels, at least 1.
- A note can stand where the picture is the same after all: a negative gap in a wrapping "space between" row whose lines do not change, and a held child that leaves no room. Inside an instance, content nested deeper than its children is not looked at for the note on a raised line.
- Without any room left, a child that fills the cross axis is 1 px on the canvas and 0 on a page. A child that fills an axis, and a frame of a fixed size, does not get smaller than its own padding, as it does on the canvas, and in a wrapping row children that fill with different paddings share the line unequally; in a wrapping row, a maximum height below the line's puts it at the line's start.
- A turned or filtered element keeps the blend modes of its content to itself in CSS, also where the canvas lets them pass.
- A number variable has to be defined with its unit (`--gap: 8px`).
- Colours between stops are mixed premultiplied, as on the canvas; the PNG and SVG exports mix them otherwise (V-30 section 6), so A4's gradients are opaque.
- CSS draws text with the page's fonts, which must be loaded there; A4 does not compare text.
- `text-transform: capitalize` stands for the title case and may differ after punctuation.
- Not checked: browsers other than Chromium, and pasting into other applications.

## 5. Documents

This item updates `docs/requirements.md` (export), `docs/host-api.md` (the query, `copyAs`, the UI list), V-104 with a pointer here, and the V-160 track row. The user's hand check, in Korean, goes to the project files.

## 6. Questions (recommended option adopted, 2026-12-29)

- **V160-Q1 rules or bare declarations.** (a) a rule with a class per layer (recommended: the text can be pasted into a style sheet as it is, and several layers stay apart). (b) Figma's comment with bare declarations. Adopted (a).
- **V160-Q2 variables and styles.** (a) a variable as `var(--name, value)` and a style as a comment beside its value (recommended: both the name and the value are there, and the text works without either defined). (b) values only. (c) names only. Adopted (a).
- **V160-Q3 what CSS cannot say.** (a) the nearest declaration, or none, with a comment, and their number in the notice (recommended: nothing is lost silently). (b) refuse such layers. (c) leave it out silently. Adopted (a).
- **V160-Q4 strokes.** (a) `outline` (recommended: the place of every side is exact, no change of layout). (b) `border`. Adopted (a).
- **V160-Q5 the content of a frame.** (a) only the selected layers (recommended: as Figma's "Copy as CSS", and a text of a few lines; the content takes a second copy). (b) the whole subtree. Adopted (a).
- **V160-Q6 pictures.** (a) a file name as a placeholder with a note (recommended: a picture can be 10 MB of text). (b) the picture as a data URL. Adopted (a).

## 7. Record

- Contract review r1 (2026-12-29, at `35bcdbe3`): NOT READY, 4 blocking findings (a frame and its content cannot be selected together; a page draws children over the outline; the order of shadows; the gap of a wrapping row), 17 should-fix, 8 nits. All applied or stated in section 4.
- Contract review r2 (2026-12-29): NOT READY, 2 blocking findings (paddings in shared space; an absolute child over later ones), 5 should-fix, 5 nits, with the note that a check of the changes is enough. All applied; the code review checks them. The contract is approved with that under the standing rule.
- Implementation (2026-12-29): `packages/editor-core/src/export-css.ts`; the tests are `tests/unit/v160-copy-as-css.test.ts` (A1, A2, A7) and `tests/v160-copy-as-css` (A3 to A6). A4's criterion now names the picture's border among the edges, since a layer's own edge lies there; the first run found two differences, both there.
- Code review r1 (2026-12-29, at `7506f005`): NOT READY, 1 blocking finding (a frame that hugs with "space between" lost its gap), 4 should-fix (line breaking of text; an instance's variable mode in the basis; the smallest share of 1 px; missing tests for JPEG and instance modes), 3 nits. All applied, with 2.2 P3 and P9 and section 4 corrected.
- Code review r2 (2026-12-29, at `6ac30073`): r1's findings confirmed as fixed; NOT READY for 1 blocking finding ("space between" beside a filling child that its maximum holds), 3 should-fix (the height of a wrapped line; a minimum above the room; a wrong commit ID here), 3 nits, with the note that a check of the changes is enough. All applied, with P3 and section 4 corrected.
- Code review r3 (2026-12-29, at `2ef99975`, the changes of r2): READY WITH FOLLOW-UPS, 1 should-fix (nested content that raises a wrapped line) and 3 nits. The first two are applied, the other two stated in section 4.
- Headless record (cloud, Chromium): `test:v160-copy-as-css` 4 of 4 at `2ef99975` (A3, A5 and A6 again after the last change), `test:v104-copy-as` 3 of 3 at `6ac30073`, `test:v96-layer-search-menu` 9 of 9 and `test:v98-command-search` 10 of 10 at `7506f005`.
- Headed record (main PC, 2026-12-29 21:53 to 21:58 KST, at `f49fa99d`, port 4196, traces off), all PASS, 44 of 44: in Chrome and in Edge each `test:v160-copy-as-css` 3 (A3, A4, A5), `test:v96-layer-search-menu` 9 and `test:v98-command-search` 10. NOT RUN: V160-A6 and all of `test:v104-copy-as`, since the PC was on the Windows lock screen, where the clipboard cannot be used; owed until it is unlocked.
