# V-155 contract: an outline view and a pixel grid

Status: DRAFT 2026-12-29 (KST), waiting for its independent contract review (section 11). Full tier (two public commands, three public queries, two snapshot fields, two keymap actions, user-visible behaviour). Planning only: this file is the contract, and each unit of section 9 is implemented in its own thread from it. Visualization-track item [V-155](d9-visualization-track.md#status-index), item 10 of the ranked gap audit of 2026-12-28, taken by the coordinator under the user's standing instruction of 2026-12-25 to keep going with the next step. The questions of section 8 take the recommended option (추천안 자동 채택, recommended option auto-adopted, 2026-12-29).

Today a layer that lies under another, has no fill, or is cut off by a frame cannot be seen on the canvas, and at high zoom nothing shows where one page unit ends. This item adds two view settings: an **outline view** that draws every layer of the page as a thin line without fills, strokes and effects, and a **pixel grid** that shows the whole page units at 800 % zoom and above. Both are session state of the editor, as the rulers are. The document format, the clipboard fragment, the document commands, the scene contract (`packages/contracts`), both renderer packages, every shader and pipeline, every threshold and the export stay as they are, and no dependency is added. This file owns the commands `setOutlineView` and `setPixelGridVisible`, the queries `outlineView`, `pixelGridVisible` and `outlineScene`, the actions `toggleOutlineView` and `togglePixelGrid`, the studio's outline canvas and pixel grid, and criteria V155-A01 to A08. [V-38](viz-v38-rulers-guides-grids-contract.md) keeps the rulers, guides and layout grids, [V-41](viz-v41-canvas-background-grid-contract.md) the page background and the canvas grid, [V-30](viz-v30-export-contract.md) the export scene, [V-94](viz-v94-shortcuts-contract.md) and [V-98](viz-v98-command-search-contract.md) the rules for new actions.

## 1. What a user can do

- Press `Shift+O`, or pick **Outlines** in the zoom menu or "Show or hide outlines" in the command search: the canvas shows every layer of the page as a line one pixel wide in one colour, on the page's background colour. Fills, strokes, shadows, blurs, images and opacity are not drawn, and nothing is cut off by a frame or a mask, so a layer that was covered or clipped can be seen, pressed and edited. Text shows as its letters. Every tool, the selection box, the handles, guides, grids and rulers work as before. The same key, the menu, or the words **Outline view** in the status bar turn it off.
- Zoom to 800 % or more: thin lines mark every whole page unit. `Shift+'`, or **Pixel grid** in the zoom menu or the command search, turns them off and on.

## 2. Session state, commands and keys (`editor-core`)

**V155-C1 two flags.** The editor holds `outlineView` (false at creation) and `pixelGridVisible` (true at creation), beside `rulersVisible` and `layoutGridsVisible` and with their rules (V38-C3): session state, never history, not part of the document, the same on every page; a change raises one `session` event with the field's name and replaces the snapshot, and writing the value it already has raises nothing. `EditorSnapshot` gets both fields, and the queries `outlineView` and `pixelGridVisible` return them.

**V155-C2 commands.** `setOutlineView { enabled }` and `setPixelGridVisible { visible }`: a value that is not a boolean fails with `editor.invalid-command` at `/enabled` or `/visible`; else `{ ok: true, ids: [] }`. They change no document, revision or selection and are taken in every mode and during a gesture, as `setRulersVisible` is. No failure code is added.

**V155-C3 actions and keys.** The keymap actions `toggleOutlineView` and `togglePixelGrid` run the commands with the opposite of the present value. Default chords: `Shift+O` for the first, and for the second `Shift+"` (the character of Shift+' on US and Korean layouts) and `Shift+Quote` (the key, under an input method, as V-145 did for the text size keys). As V-94 and V-98 ask, `packages/ui/src/shortcut-model.ts` names them "Show or hide outlines" and "Show or hide the pixel grid" in the group that holds the rulers, both are entries of the command search (neither needs a selection), and `tests/m2-next-host` presses each new default chord. `runAction` takes both.

## 3. The outline scene (`editor-core`)

**V155-S1 the query `outlineScene`.** It returns `{ items }` for the active page, a list of `OutlineItem` in paint order (document pre-order, back to front), and changes nothing. An item is `{ id, transform, kind: 'path', geometry }` or `{ id, transform, kind: 'text', lang, runs }`: `transform` is a `SceneAffine` from the item's own space to page space, `geometry` a `ScenePathGeometry`, `lang` and `runs` what a text node of the export scene holds (V30-S3). The types `OutlineScene` and `OutlineItem` are exported where `ExportScene` is. An empty page gives an empty list.

**V155-S2 which items.** A node **shows** when it and every ancestor has `visible: true`; `locked`, opacity, fills, strokes, effects, blend modes, `clipContent` and masks play no part. For each node that shows:

| Node | Item |
| --- | --- |
| rectangle, ellipse, path, a custom type the host owns | One path: the outline its fills cover (`fillOutline`, V83-E4), whether or not it has a fill or a stroke. An arc or a polygon (V-131) is the path it is drawn as. |
| line | One path: the bare segment from its start to its end, without caps, dashes or ends. |
| frame, component, component set | One path: its box with its corner radii (clamped as the canvas clamps them), then its children's items. |
| group | None of its own; its children's items. |
| mask group | None of its own; its children's items, the mask source included, as any path. |
| boolean | One path: its result (V129-R4), under the boolean's ID. Its sources give none. A boolean whose result is empty or failed gives none. |
| text | One text item with the runs the canvas draws for it (the layout of M6c, with V-115's case and truncation). Without a text layouter the node gives none. |
| instance | The items of its expanded content by these rules, in the instance's place, each under `expandedId(instance, node)` and nested instances likewise (V-122). An instance whose expansion is invalid gives none. |

A path with no segment gives no item. An item's `id` is the document node's ID, or the expanded ID inside an instance; no ID occurs twice.

**V155-S3 the same shapes as the canvas.** The export scene of the page (`exportScene` without `ids`) is built by other code and holds, for a shape with a fill, a path with that fill. For every node that shows and has such a filled path there, the item's `geometry` equals that path's geometry number by number, and its `transform` equals the product of the export transforms from the root down to that path. A text's `runs` equal the export text's. So an outline lies exactly on the edge of the fill it replaces (A03). The outline scene holds more than the export scene: shapes without a fill, and the boxes of frames without one.

**V155-S4 kept results.** While the document, the active page and the text layouts are the same, the query returns the same object. Between two results, an item of the page's own nodes (not inside an instance) whose node and whose ancestors did not change keeps the same `geometry` object or the same `runs` object, so a host can keep one `Path2D` per geometry. Content inside instances may be built again.

`outlineScene` does not join `STRUCTURAL_QUERIES` (S4 gives it a stored value), and [host-api.md](../host-api.md) lists the two commands, three queries, two actions and two snapshot fields.

## 4. The outline canvas (`next-host`, studio layout only)

**V155-H1 the element.** While `outlineView` is true the studio puts one `<canvas data-testid="outline-view">` over the WebGPU canvas and under the grids, guides, selection overlay and every other overlay of `EditorCanvas`. Its CSS size is the canvas's, its backing store that size times `devicePixelRatio`, and the pointer goes through it. While the flag is false the element is absent. The M8 layout, the bench layout and `?test=1` pages do not get it.

**V155-H2 what it draws.** A 2D context. First the whole canvas in the page's background colour (`background`, else `DEFAULT_PAGE_BACKGROUND`), opaque, so nothing of the WebGPU canvas shows. The **line colour** is `#1e1e1e` when the background's luminance `0.2126 r + 0.7152 g + 0.0722 b` (stored channels) is 0.5 or more, else `#e6e6e6`. Then every item of `outlineScene` in order: a path stroked in the line colour, 1 CSS pixel wide at every zoom and under every transform of the item (the width is not scaled, sheared or flipped), not filled; a text item with its glyphs filled in the line colour at their place and size, without underline or strikethrough bars. No clip, opacity or blend mode is set. The element carries `data-items` (the number of items drawn) and `data-colour` (the line colour) for tests.

**V155-H3 when.** It is drawn again when the outline scene, the camera, the canvas size, `devicePixelRatio` or the page background changes, at most once per animation frame, and so follows every step of a gesture: a dragged layer's outline moves before the release, and a pen path shows as it is committed. Items wholly outside the canvas may be skipped.

**V155-H4 the rest stays.** The WebGPU renderer keeps drawing underneath as before. Hit testing, snapping, the eyedropper (`sampleColor` reads the document), text editing, the tools and all overlays are the editor's and the host's as they are; this item changes none of them. Exports and "Copy as PNG" draw the real layers.

**V155-H5 controls.** `ZoomMenu` (`packages/ui`) takes a property `view` (off by default, so other hosts keep today's menu); with it, the menu ends with a separator and two items of role `menuitemcheckbox`, **Outlines** (`data-testid="view-outlines"`) and **Pixel grid** (`view-pixel-grid`), each with `aria-checked`, its shortcut as the other items show theirs, and the arrow-key order of the menu; a pick runs the command and closes the menu. The studio passes `view`. While `outlineView` is true the studio's status bar shows a button **Outline view** (`data-testid="outline-view-status"`, title "Turn the outline view off (Shift+O)") that turns it off. The top bar gets no button, so its breakpoints stay.

## 5. The pixel grid (`next-host`, studio layout only)

**V155-P1.** While `pixelGridVisible` is true and the zoom is 8 or more (`PIXEL_GRID_MIN_ZOOM`), the studio's `GridsAndGuides` draws, under the canvas grid and the layout grids, one path `data-testid="pixel-grid"`: a full-height line at every whole page x and a full-width line at every whole page y that the canvas shows, each 1 CSS pixel wide at a half-pixel offset as the canvas grid's lines are (`canvasGridPath` with step 1). Its colour is black at 14 % alpha when the page background is light by H2's rule, else white at 14 %. Below zoom 8, or with the flag false, the path is absent.

**V155-P2.** The pixel grid does not depend on the Grids or Rulers toggles and shows over the outline canvas too. When the canvas grid shows with a step of exactly 1 page unit, the pixel grid is left out (the lines would coincide). It snaps nothing and stores nothing; a page has no setting for it.

## 6. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V155-A01 | C1 to C3: the defaults; each command with `true`, `false`, the present value (no event) and a non-boolean (the failure and its path); one `session` event per change with the field; revision, history and selection unchanged; taken during a gesture and in text edit mode; both actions by `runAction` and by their default chords on `windows` and `mac`; the names in `shortcut-model.ts`; both in the command search and enabled with nothing selected; the fixed lists of the existing keymap and session tests hold the new entries | Unit |
| V155-A02 | S1, S2: the items (ids, kinds, order, transforms) for: a rectangle with a fill, one with no fill and no stroke, one with opacity 0, one locked; a hidden rectangle and a visible child of a hidden frame (none); a rounded frame with `clipContent` and a child half outside it (box with radii, child whole); a rotated frame holding a flipped ellipse (transform); a group; a mask group (source and content); a boolean of two rectangles (one item, the result) and an empty intersection (none); a line with dashes; an ellipse arc and a polygon; a pen path with two subpaths; a text with two runs and a truncated text; a component, its instance, and an instance nested in another component (expanded IDs, no repeat); an instance with an invalid expansion (none); a custom node of an owned and of an unowned type; an empty page; without a text layouter | Unit |
| V155-A03 | S3 by random cases with a fixed seed, at least 300 documents of 2 to 60 layers from the generator of `tests/unit/v131-shape-random.test.ts` (frames, groups, booleans, mask groups, texts, instances, rotations, flips): every filled path of the page's export scene whose node shows has exactly one item with equal geometry and equal page transform, every text of the export scene one text item with equal runs, and no item names a node that does not show; each failure prints its case | Unit |
| V155-A04 | S4: two reads without a change give the same object; after a nudge of one rectangle among 1,000 the other 999 items hold the same `geometry` objects and the nudged one a new `transform`; after a page change the result is the other page's | Unit |
| V155-A05 | H1 to H4 in the studio (`test:v155-outline-view`; the 2D canvas is read with `getImageData`, so it also runs in the cloud): on a white page background a red rectangle with a blue 8 px stroke and a shadow, under a larger black rectangle: in the outline view the pixel at each one's centre is the background colour, a walk across each edge of both finds the line colour in 1 or 2 device pixels at zoom 0.5, 1 and 8 at `devicePixelRatio` 1, and `data-colour` is `#1e1e1e`; with the default black background it is `#e6e6e6` and the lines are light; a hidden layer has no line; a child outside its clipping frame has its whole outline; a text's box holds line-coloured pixels; a press on the covered red rectangle's edge region selects by the editor's usual hit test and the selection box shows over the outline canvas; a drag moves the dragged outline before the release (pixels at the old edge are background, at the new edge the line colour) and Escape puts it back; pan and zoom redraw; with the flag off the element is absent and the WebGPU canvas shows; `data-items` equals the query's count | Browser (Chromium in the cloud; Chrome and Edge headed on the main PC) |
| V155-A06 | H5, C3 in the studio: `Shift+O` and `Shift+'` typed on the canvas toggle the flags; the zoom menu shows both items with `aria-checked` following the flags and the shortcuts, a pick toggles and closes, the arrow keys reach them; the M8 layout's zoom menu has neither; the status button shows only in the outline view and turns it off; the command search runs both entries; the top bar's measured widths at its two breakpoints are those of main | Browser |
| V155-A07 | P1, P2 in the studio: at zoom 7.99 no `pixel-grid`; at 8 and at 64 the path's lines are exactly the whole page units inside the canvas (their screen positions computed from the camera, at half-pixel offsets) and none more; the colour by a light and a dark background; `Shift+'` and the menu remove and restore it; Grids off and Rulers off change nothing; a canvas grid of size 1 with Grids on leaves it out and size 2 does not; it shows in the outline view | Browser, and the path builder by Unit |
| V155-A08 | Nothing else moved: `git diff` of the units touches nothing under `packages/contracts`, `packages/model`, `packages/renderer-core`, `packages/renderer-webgpu`, `packages/webgpu-host` or `packages/geometry-*`; `tests/unit/v135-paint-sets.test.ts` passes unchanged; `test:v38-rulers`, `test:v94-shortcuts`, `test:v98-command-search`, the m2 and m8 next-host suites pass headed in Chrome and Edge on the main PC; the record gives, as an observation and not a claim, the time of `outlineScene` after a nudge and of one redraw of the outline canvas for 1,000 and 10,000 rectangles on the main PC; the user's hand check, written from an empty canvas with the words on screen | Headed, record |

## 7. What this item reuses

The session flags follow V-38's two (`editor.ts`, the snapshot, the `session` event). The shapes come from what the editor already has: `fillOutline`, `rectangleOutline`, the boolean results, the instance expansions, the text layouts and the page-space matrices that the export scene uses; the unit may build the items from the page projection or from the document, since only S1 to S4 are fixed. The pixel grid's path is `canvasGridPath`. The page background and its default are V-41's. The check of S3 is V-30's `buildExportScene`, which stays unchanged. Nothing is added to a renderer: the outline view costs no pipeline and no shader text, so V-135's budget of 5,200,000 bytes is not spent from.

## 8. Questions (recommended option first; all adopted as (a) on 2026-12-29, 추천안 자동 채택)

- **V155-Q1 where the outlines are drawn.** (a) By the host on a 2D canvas over the WebGPU canvas, from a new query. No renderer, scene or shader change, and it can be tested in the cloud. (b) By the projector as strokes in the WebGPU scene: the renderer has no stroke of a fixed screen width, so every stroke would be built again at each zoom step, or the engine would get a new kind of stroke, and engine work is paused (user, 2026-11-01). (c) A wireframe mode of the renderer: new shader text against V-135's budget.
- **V155-Q2 frames and masks.** (a) Nothing is clipped and a mask's source shows, since finding what is cut off is what the view is for. (b) Clipped as the canvas clips.
- **V155-Q3 text.** (a) Its letters, filled in the line colour: readable at any size and what the 2D canvas does exactly. (b) The outlines of the glyphs, which are unreadable at small sizes. (c) Its box.
- **V155-Q4 hidden layers.** (a) Not shown, as on the canvas. (b) Shown, which needs a second line style.
- **V155-Q5 strokes.** (a) A layer is its own shape; the stroke's width, position and dashes do not show. (b) The edges of the stroke, which doubles the lines.
- **V155-Q6 keys.** (a) `Shift+O` and `Shift+'`, which Figma uses as far as this session knows (not checked against Figma today); both chords are free in the default keymap. (b) No default keys.
- **V155-Q7 where the switches are.** (a) Two checked items in the zoom menu and a status bar button while the outline view is on; the top bar is already at 1,699 and 1,599 px breakpoints. (b) Two top bar buttons beside Rulers, Grids and Snap, which moves both breakpoints by about 120 px.
- **V155-Q8 the pixel grid's zoom.** (a) 800 % and above: lines 8 pixels apart, the canvas grid's own least distance (`CANVAS_GRID_MIN_PX`). (b) 400 %, which is denser than any other grid of the studio.
- **V155-Q9 defaults and storage.** (a) Outline view off and pixel grid on at every open, neither stored, as rulers and grids are not stored. The user chose on 2026-11-13 that the canvas grid starts hidden; the pixel grid starts shown because it appears only at 800 % and would otherwise not be found. This is the one choice here that differs from an earlier preference of the user, so the thread tells the user. (b) Pixel grid off at the start. (c) Both kept per browser.
- **V155-Q10 the line colour.** (a) Chosen from the page background, no setting. (b) A setting of the page, which is a format change.

None of these is hard to undo, and nothing is stored. No format revision is taken.

## 9. Units

One thread and one pull request each, in order.

- **U1 editor and menu** (`editor-core`, `react` exports, `ui`): the two flags, commands, queries, snapshot fields, `session` fields, actions and default chords; `outlineScene` with its types and kept results; the names in `shortcut-model.ts` and the command search entries; `ZoomMenu`'s `view` property and its two items; `host-api.md`; A01 to A04 and the menu part of A06 over rendered markup. After this unit no host shows anything new (the studio does not pass `view` yet), so the user-visible sentence comes with U2. One pointer line in V38-C3's list of session flags.
- **U2 studio** (`next-host`): the outline canvas (a new file), the pixel grid in `v38-rulers.tsx` and its model, `view` on the studio's zoom menu, the status bar button; A05 to A08 with `test:v155-outline-view` and the presses in `tests/m2-next-host`; the sentence on the outline view and the pixel grid under "Rulers, page guides" in [requirements.md](../requirements.md); the track row; then the relaunch of the studio and the hand check for the user.

## 10. Limits and backlog

- The outline view is the studio's. Another host gets the flag and the query and draws its own; `EditorCanvas` draws nothing new. Backlog: a ready component in `react`.
- The WebGPU canvas keeps drawing under the outline canvas, so the outline view saves no work and adds its own. No cost bound is claimed; every document change builds the changed items again and every change of view strokes all items. A08 records what the main PC shows for 1,000 and 10,000 rectangles. Backlog: pausing the renderer in the outline view, and a limit or a slower rate for very large pages if the record asks for one.
- Text is drawn by the browser's 2D text from the same clusters as the canvas's, as the PNG export draws it; a glyph can differ by a fraction of a pixel from the WebGPU text. While a text is edited, its item follows the document, so letters still in an input method's composition are not checked here.
- Strokes, dashes, line ends, shadows and images do not show (Q5). A line is its bare segment. A layer with opacity 0 or without any paint shows, which is intended.
- Hidden layers do not show (Q4). Layout grids, guides and the canvas grid show as before, over the outlines.
- The eyedropper picks the layers' real colours in the outline view, though they are not on screen. The pen and path-edit lines are V-74's blue on white, which stays.
- When WebGPU is unavailable the guide of V-50 covers the canvas as before; the outline view is not offered as a way to work without it.
- The line is 1 CSS pixel at every `devicePixelRatio`; on a ratio that is not whole its edges are antialiased. A05 measures ratio 1 only.
- Neither flag is stored; a reload gives the defaults (Q9). The pixel grid has no setting for its colour or its zoom, and nothing snaps to it. Backlog: snapping to whole pixels.
- Figma was not compared side by side: its keys, its clipping in the outline view, its text and its pixel grid zoom are not checked; the rules here are this project's own.

## 11. Record

- 2026-12-29 (KST): written from main 8e56179 (V-152). No product code and no test ran.
