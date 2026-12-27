# V-83 contract: crop an image inside its shape

Status: ADOPTED 2026-12-24 (r3; reviews in section 11). Full tier (an optional document field, commands and a session mode, user-visible behaviour). Visualization-track item [V-83](d9-visualization-track.md#status-index). The user asked on 2026-12-24 to keep starting new work and to go with the recommended options ("추천사항으로 진행하고 … 새로운 일을 계속 진행해"); the coordinator picked the item under that request. It takes "crop mode" from the backlog of the [V-32 contract](viz-v32-image-contract.md#10-disclosed-limits-and-backlog) (V32-Q5) and lifts its deferral in [requirements](../requirements.md#mvp-node-types). The questions in section 8 take the recommended option (추천안 자동 채택 2026-12-24).

A "Fill" image is scaled to cover its shape and centred, so the middle of the picture shows and the rest is cut off. This item lets the user choose which part shows. The scene contract, the renderer, the fragment format and every threshold stay as they are.

## 1. What a user can do

- **Double-click** a shape filled with an image, press Enter on it, or press "Crop image" in the Fill section. The whole picture appears, faint outside the shape, with an outline and four corner handles.
- **Drag** the picture to move it behind the shape. Drag a corner to make it larger or smaller; its proportions never change. Arrow keys nudge it.
- The picture always covers the shape: it stops at its own edges, and it gets no smaller than the size at which it just covers.
- **Escape**, Enter, "Done" or a click outside ends the mode. Each drag is one undo step.
- The Fill section shows the zoom in percent, and "Reset crop" returns to the centred picture.
- Resizing the shape later never distorts the picture: the point at the centre and the zoom stay, as far as the picture still covers.

## 2. Document (`model`, schema v8)

**V83-S1 field.** An image paint may carry `crop?: { x, y, zoom }`, with exactly these keys in this order. `x` and `y`, finite in `[0, 1]`, are the point of the unflipped image, as fractions of its width and height, that lies at the centre of the box. `zoom`, finite in `[1, 100]`, multiplies the scale at which the image just covers the box. `−0` reads as `0`.

**V83-S2 default and order.** `{ x: 0.5, y: 0.5, zoom: 1 }` is accepted and dropped, so an absent field means today's drawing and no existing document changes bytes. The key is written last in the paint, after `flipY`. A wrong value, type or key is `document.invalid-field` at its path. The field is optional under the [v8 rule](viz-schema-v8.md) and is read wherever an image paint is: nodes, instance overrides and fragments.

**V83-S3 where it acts.** `crop` takes effect only with `scaleMode: 'fill'`. In the other modes it stays stored and does nothing, as `scale` does outside `tile`.

## 3. Placement

**V83-P1.** For a box `w × h` and an image `iw × ih` with an effective crop, `s = max(w/iw, h/ih) · zoom`, `W = iw · s` and `H = ih · s`. The *shown centre* is `cx = clamp(x, p, 1 − p)` with `p = w / (2W)`, and `cy` likewise from `y`, `h` and `H`. A side with `1 − w/W < 1e−9` just fits, and its shown centre is exactly 0.5. The image's unit square maps to the box by `[W, 0, 0, H, w/2 − cx·W, h/2 − cy·H]`, with `extend` on both axes. V67-E2's mirror follows it, so a flipped shape shows the same part, mirrored. Without `crop` today's arithmetic runs unchanged.

**V83-P2.** `x` and `y` are stored as given and clamped only for drawing. A crop near an edge therefore comes back when a shape that was made wider is made narrow again.

**V83-P2a.** An edit on the canvas (T2, T3, T5) has an intended zoom and shown centre. A zoom within a factor of `1 ± 1e−9` of the one at the press is that one. A coordinate is written only when P1, at the intended zoom, would not draw the intended value to within 1e−9 from the one stored at the press; an unwritten coordinate has that stored value. So an edit that moves nothing stores nothing, rounding included, and a vertical drag does not touch `x`; but a scale writes `x` when the new zoom would let an old stored value show.

**V83-P3.** One `editor-core` function computes P1 for the projector, the select tool and the overlay query. Canvas, instances and the PNG, JPEG, SVG and PDF exports follow from the scene paint's `transform`.

## 4. Commands (`editor-core`)

**V83-E1 `setImagePaint`** takes `crop?: { x?, y?, zoom? } | null` beside `scaleMode` and `scale`. An object is merged into each target's own crop, or into the default when it has none; `null` removes the crop. An empty object or an unknown key is `editor.invalid-command` at `/crop`; a value out of range fails the model's check at the paint, as `scale` does. A member that is `undefined` counts as absent. At least one of the three members of the command is needed. Since 2026-12-27 a fourth member, `adjust`, works alike ([V-134](viz-v134-image-adjustments-contract.md), C1).

**V83-E2 what keeps a crop.** Changing the scale mode, flips, copy style, duplicate, clipboard, boolean results and detaching keep it. `setImageFill` and choosing an image for an instance layer drop it, also when the new image is the same, since a crop belongs to its picture.

**V83-E3 crop mode.** Session state, never history: `imageCrop: { id } | null` in the snapshot, a query of the same name, and a `session` event with that field.

- `enterImageCrop { id }` needs a node of the active page that is drawn (it and its ancestors visible) and not locked (nor in a locked layer), and whose topmost fill is visible and an image with an entry in the table, in mode `fill`, in a box with no zero side. Otherwise the mode does not start: `editor.invalid-command` at `/id` for no string, `editor.unknown-node` for no node of the page, `editor.image-no-target` for the rest. It joins the commands that commit an active text composition first (M6b 7.3), also when it is then refused. It cancels any other gesture as `enterPathEdit` does, clears path and text edit mode itself (the selection may not change), sets the tool to `select` and the selection to `[id]`. Entering the current node again changes nothing.
- `exitImageCrop` ends the mode and keeps the selection.
- The mode ends by itself when one of the conditions above no longer holds, the selection is not `[id]`, the tool or the scope changes, a document is loaded, or path or text edit mode starts, on the same path too, or gradient edit mode ([V-91](viz-v91-gradient-handles-contract.md)).
- However the mode ends, a crop drag in progress is cancelled, so it leaves no change to the document; what ended the mode wins, so a new selection or scope stays and the cancel does not bring the old one back.
- Undo and redo keep it while the conditions hold. Cancelling a gesture keeps it.
- Instances do not qualify (section 9).

**V83-E4 `imageCropOverlay` query.** Null outside the mode, else `{ id, image, corners, box, outline, fillRule }`: `image` the table key, `corners` the page points of the image's own top-left, top-right, bottom-right and bottom-left corners (so a flip or rotation shows in their order), `box` those of the node's frame, `outline` the verbs and page points of the shape's fill outline, a custom shape's and a rounded frame's ([V-87](viz-v87-frame-corners-contract.md)) included.

**V83-E5 other queries.** `handles` is null in the mode, as in path edit mode, so the property panel's fields read the frame as they do there. A right click selects nothing in the mode and opens the layer menu for the cropped shape; a command from it ends the mode when E3 says so.

## 5. Select tool in crop mode

**V83-T1 press.** In this order: within 6 screen px of a corner of the image, but at most a quarter of the picture's shorter side, a scale drag; inside the image's rectangle, a move drag; otherwise the mode ends and the press acts by the usual rules, without the selection's handles for this press. The shape's own resize and rotate handles do not act in the mode. A double-click inside the image is consumed and does nothing.

**V83-T2 move.** The pointer's page delta since the press maps back through the node's placement and the paint's mirror to image fractions, which are subtracted from the shown centre at the press. The result is clamped as P1 clamps and stored by P2a. It depends only on the pointer's position, not on the way there: after a drag past the image's edge, the picture moves again when the pointer is back at the place where it stopped.

**V83-T3 scale.** The opposite corner stays; with Alt the centre of the box stays instead. The factor is the pointer's position (with the grab offset removed), projected on the diagonal from the fixed point to the dragged corner, over that diagonal's length. `zoom` times the factor is clamped to `[1, 100]`, then the centre that keeps the fixed point is clamped as in P1, so the picture still covers the box when the fixed corner has to move. Pressing or releasing Alt re-applies at the last pointer position.

**V83-T4 undo.** A drag is one gesture and one undo step, however many updates it has; Escape during it restores the crop from before. A click, or a drag that ends with the stored paint it began with, records no step.

**V83-T5 keys.** `nudge` moves the picture by its page delta (T2), one step per key press and none when it cannot move. `enterScope` and `exitScope` (Enter, Escape) end the mode. Every other binding acts as usual.

**V83-T6 entering.** A double-click whose target is a rectangle, ellipse or custom node, and `enterScope` with one selected, enter the mode when E3's conditions hold; until now they did nothing there. Paths keep path editing and frames keep entering the frame, so those use the button. The double-click that enters may be the first press on the shape.

## 6. Host and panel

**V83-U1 overlay (`next-host`).** In the mode, the selection outline and handles give way to: the picture at 40 % opacity outside the shape's outline only (E4, so also in the corners around an ellipse), an outline around the picture and four square handles, blue on white as V-65's, and a thin outline of the box. The picture has the fill's adjustments ([V-134](viz-v134-image-adjustments-contract.md), P3) and is an SVG `<image>` of the asset's bytes behind an object URL, revoked when the mode ends or the image changes. Over a corner the pointer is the resize cursor for its direction; inside the picture it is `move`. Ruler guides (V-38) take no press and set no cursor in the mode, as in path edit mode, so a guide across the picture does not catch a drag.

**V83-U2 panel (`ui`).** When all selected topmost fills are images in mode Fill, the image controls show:

- "Zoom" in percent, 100 to 10000, mixed when the layers differ; an edit is one `setImagePaint` for all;
- "Crop image", a toggle that reads "Done" in the mode, for one selected node that E3 accepts;
- "Reset crop", shown when a selected fill has a crop.

The adjustments of [V-134](viz-v134-image-adjustments-contract.md) (P1) follow them, in every mode.

"Layer overrides" of an instance (V68-C3) shows the zoom and the reset, each written as one override that merges or removes the crop as E1 does; it has no "Crop image". Names follow V-62. The Fill section stays usable in the mode, and choosing another image, mode or paint ends the mode when E3 says so.

`ImageCrop`, the state, the overlay type and the commands are exported where `ImagePaint` and the path-edit ones are, and [host-api.md](../host-api.md) lists them. No menu entry and no key binding is added.

## 7. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V83-A01 | S1, S2: round trip, key order, dropped default, each bound, missing and unknown keys, in a node, an override and a fragment; existing fixtures keep their bytes | Unit |
| V83-A02 | P1 to P3: a wide and a tall image in wide, tall and square boxes at zoom 1, 2.5 and 100, centres at 0, 0.3 and 1: the transform equals the value the test computes, the box always lies inside the image to within 1e-9 of its size, both flips; the crop is inert in the other modes; a paint without crop gives today's transform exactly; a side that just fits whose width rounds (box 7, image 333) shows centre 0.5 | Unit |
| V83-A03 | E1, E2: merge, removal, refusals with codes and paths, several nodes in one step, each keeping and dropping edit | Unit |
| V83-A04 | E3, E4, T6: entering each way, every refusal, every way the mode ends, also during a drag, where a `setSelection` of another layer keeps that selection and a `setScope` that scope; crop mode from path edit and path edit from crop mode on one path; entering during a text composition; undo and redo inside it, the `handles` value, corners under rotation, a parent's rotation and flips | Unit |
| V83-A05 | T1 to T5: moves and scales on every corner, unrotated, rotated and flipped: while no clamp acts a move keeps the grabbed image point under the pointer, and a scale keeps the dragged corner at the pointer's projection on the diagonal; past each limit and back; a drag and a nudge along a side that just fits, with a stored `x` of 0, with the 7 by 333 pair and with a 333 × 500 image in a 101 × 151.65165165165166 box, store nothing, and a vertical drag there keeps `x`; a corner dragged inwards at zoom 1 from centre 0.3, and one dragged out and back, store nothing; a 200 × 100 image in a 100 × 100 box with stored `x` 0, scaled to zoom 2 with Alt, shows centre 0.25, and dragged on back to zoom 1 stores nothing; Alt pressed and released; Escape; one step per drag and none for a click or a drag that cannot move; nudge; a press outside selects the layer there | Unit |
| V83-A06 | SVG, PDF and PNG of a cropped rectangle and a cropped ellipse contain the cropped placement | Unit; browser `test:v30-export` with one cropped scene, by that suite's limits |
| V83-A07 | U2's models and markup: shown and hidden controls, mixed zoom, one command per edit; the paint an instance layer has after a zoom and a reset; V-62's name test | Unit (ui) |
| V83-A08 | In the studio with a four-colour picture: double-click, drag until another colour fills the shape, scale by a corner, see the faint picture outside the shape, drag across a ruler guide, right-click, Escape, undo each, set the zoom in the panel, reset, resize the shape; canvas pixels show the expected colours, and a reload keeps the crop | Headed `test:v83-image-crop`, Chrome and Edge |
| V83-A09 | `pnpm check` and `pnpm build` pass; `test:m8-next-host`, `test:m3-next-host`, `test:v68-instance-image`, `test:v53-flip`, `test:v38-rulers` and the V-32 flow of `test:e41-next-host` pass | CI; headed |

## 8. Questions (recommended option first)

- **V83-Q1 what is stored.** (a) The image point at the centre and a zoom over "covers": the picture is never distorted and never leaves a gap, in any box size, also in instances and auto layout. (b) Figma's free image matrix: it also allows gaps and stretching, but resizing the shape distorts the picture. (c) A rectangle of the image: its proportions disagree with the shape's after a resize.
- **V83-Q2 where it lives.** (a) A property of the Fill mode. (b) A fifth scale mode "Crop", as Figma, which at rest looks the same as Fill.
- **V83-Q3 double-click.** (a) Starts cropping on rectangles, ellipses and custom shapes, where it did nothing. (b) The button only.
- **V83-Q4 a new picture in a cropped shape.** (a) Starts centred. (b) Keeps the old crop, which was chosen for another picture.

## 9. Limits and backlog

- An image smaller than its shape is the Fit mode's case; crop does not make gaps.
- Moving the picture of an instance's layer on the canvas is not offered; the zoom is, and pasting a cropped style carries the position. Backlog: crop mode on a layer of an instance.
- Only the topmost fill can be cropped, as only it has the image controls that address commands today.
- Dragging the shape's edges over a still picture is backlog, as are snapping and rotating the picture inside its shape.
- A picture zoomed far in looks soft: textures hold at most 4096 pixels per side (V32-P2).
- The faint picture is drawn by the browser, so its colours may differ slightly from the canvas for images with colour profiles.
- A build from before this change refuses a document that uses the field, which the v8 rule accepts.

## 10. Units

| Unit | Scope | Gate |
| --- | --- | --- |
| U1 | This contract, `requirements.md`, the track row | Independent review READY |
| U2 | Everything else, in the pull request of U1 ([#649](https://github.com/npclown/vector-studio/pull/649)) | A01 to A09; the document change comes after those of [V-71](viz-v71-stroke-position-contract.md) and the wrapping part of [V-78](viz-v78-auto-layout-options-contract.md), when the coordinator gives the turn |

U2 also amends V32-M3, M5, S4 and E2, V68-C3's panel text, `docs/host-api.md`, and the "crop" entries of V-32's backlog.

## 11. Record

- Contract review r1 (2026-12-24, independent reviewer): NOT READY, two blocking findings (an edit that moves nothing stored a crop; crop and path edit mode could both be on), nine should-fix and seven nits, all applied in r2.
- Contract review r2 (2026-12-24): NOT READY, two blocking findings (P2a kept a stored centre that a new zoom draws elsewhere; rounding could still store a crop), one should-fix and three nits, all applied in r3 with the proposed fixes and test cases.
- Contract review r3 (2026-12-24): READY WITH FOLLOW-UPS, one should-fix and three nits, applied.
- Implementation review (2026-12-24, independent reviewer): READY WITH FOLLOW-UPS, three should-fix (crop mode outlived a scope lost to a document change; missing cases in A03 and A04) and six nits, applied; the panel keeps its own copy of E3's conditions, held to the command by a test.
- Headed run on the main PC (2026-12-24, 5f615376, Chrome and Edge): 178 of 180. Only A06's SVG comparison failed, in both browsers: 64 for 70 in blue at (160, 81), at the limit of 6. Not the crop: the same picture drawn whole gave the same reading as the cropped one in the cloud browser. The picture was a JPEG with colour at half resolution (4:2:0), which Chromium on a GPU enlarges while drawing an SVG's `<image>`, while `createImageBitmap`, which the PNG export uses, enlarges it before; a calculation of both from the file gives 64.3 and 69.4 at that pixel. The SVG comparison now uses the same picture as a PNG, with the same crops and limit; the PDF scene keeps the JPEG. A JPEG in an exported SVG can differ this much from the PNG export, with or without a crop. By hand in both browsers, small JPEGs with EXIF orientations 1, 2, 3, 6 and 8 showed the faint picture turned as the one inside; 4, 5 and 7 were not tried.
- U1 and U2 share one pull request to save a merge turn, and U2 goes before V-81 (coordinator, 2026-12-24).
