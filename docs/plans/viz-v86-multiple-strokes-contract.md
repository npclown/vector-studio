# V-86 contract: several strokes on one layer

Amended 2026-12-30 by [V-168](viz-v168-arrowheads-contract.md): a path that shows an arrowhead has one leaf for each stroke also when it has one stroke only (R1, R3), and every stroke draws the heads at its own width (V168-S3, K2).

Amended 2026-12-30 by [V-167](viz-v167-stroke-sides-contract.md): each stroke of a rectangle, frame, component or component set may have a width for each side; such a stroke is a filled path in its place of R1 and R2, also when it is the only one (R3), and the stroke patches of E1 and E2 take `sides`. Hits, bounds and outlines (E3, E5) follow V167-E4 to E6.

Amended 2026-12-30 by [V-169](viz-v169-layout-baseline-strokes-stacking-contract.md), unit U1: the children of a frame or component whose auto layout has `firstOnTop` are drawn in the order of V169-Z1, and every stroke of one with `strokesInLayout` counts for its layout (K1).

Status: ADOPTED 2026-12-24 (r3; reviews in section 10), Full tier (an optional document field, four commands, a panel list). Visualization-track item [V-86](d9-visualization-track.md#status-index). Requested by the user on 2026-12-24 (keep working through the missing features). The questions in section 7 take the recommended option under the user's standing rule of 2026-10-24 (추천안 자동 채택).

Today a layer has one stroke. This item lets it have up to 16, each with its own paint, width, position ([V-71](viz-v71-stroke-position-contract.md)), cap, join and dash, as [V-35](viz-v35-fills-blend-contract.md) did for fills. No renderer package changes: the projector draws several strokes with the scene nodes that stacked fills use.

## 1. What a user gets

- The Stroke section has a `+` button. With two or more strokes it lists them, the top one first, each with its own controls, buttons to move it up or down, and a button to remove it.
- It works on every layer that has a stroke today: rectangles, ellipses, lines, paths, custom shapes, frames, components, component sets, and the instances that draw a component's border.
- PNG, JPEG, SVG and PDF exports, copy and paste, copy style, flip, boolean operations and "Outline stroke" keep all of them.

## 2. Document (`model`, schema v8)

**V86-S1 field.** A v8 node with a `stroke` field may carry `moreStrokes`, a list of 1 to 15 `Stroke`s painted over `stroke`, bottom first. It is written directly after `stroke`. So `stroke` is the bottom stroke, and the layer's strokes are `[stroke, ...moreStrokes]`.

**V86-S2 rules.** An empty list is accepted and dropped. A non-empty list on a node whose `stroke` is null, more than 15 entries, or a value that is not a list is `document.invalid-field` at `moreStrokes`; an entry fails as a stroke does, at `moreStrokes/<index>/…`. Below v8 the key is unknown, in documents and fragments. There is no version bump ([v8 rule](viz-schema-v8.md)), and a document without the key keeps its bytes.

**V86-S3 instance overrides.** A `NodeOverride` (V-37) may carry `moreStrokes`, after `stroke`, on any layer with a `stroke` field. There an empty list is kept: it means "no strokes above the first". Each of `stroke` and `moreStrokes` replaces the source's own field when present, in any combination, a null `stroke` with a list included. The effective layer, which is what draws, is hit, is copied and is left by a detach, takes a field the override omits from the source, and has no `moreStrokes` when its effective `stroke` is null or its effective list is empty: the source's list must not remain on it then. The key applies to every layer with a `stroke` field, whether or not the source has a list. A flipped instance stores the list unmirrored and draws it mirrored (V67-E4). `setInstanceOverride` takes the key. Where an override is compared with its source (V37 section 4.2: an equal value is no override), an absent list equals `[]`.

**V86-S4 bindings.** The `stroke` and `strokeWidth` bindings (V-39) hold the bottom stroke, as before. Strokes above it take no binding. `removeStroke` and `moveStroke` remove both bindings when another stroke becomes the bottom one, even if its value matches, so a variable never passes to a stroke the user did not bind.

## 3. Drawing (`editor-core` projector)

**V86-R1 leaves.** A layer with one stroke or none projects exactly as today. A filled leaf with two or more strokes projects as the container of V35-P2, whatever its fills: one leaf per drawing fill, then one leaf per stroke, bottom first, with IDs `<id>\0stroke`, `<id>\0stroke1`, `<id>\0stroke2` and so on. A line with two or more strokes projects as the same container without fill leaves; each stroke draws the line with its own arrowheads, whose size follows that stroke's width. The layer's opacity, effects and blend mode stay on the container, so they apply to the result as a whole.

**V86-R2 frames.** A frame, component, component set or instance gets one border node per stroke: today's ID for the bottom one, and that ID followed by its index for the others, in order above the content.

**V86-R3 positions.** Each stroke takes its own position by V71-S3. If any of a layer's strokes lies inside or outside the edge, the fill leaves and backgrounds are drawn as the outline, as V71-R2 says for one stroke.

**V86-R4 counts.** The scene node count used by the instance budgets, and the rule that a leaf at opacity below 1 isolates when it expands (V35-P6), count the new leaves, lines included. The count equals the projected nodes without overrides (a mask source may count more, as with stacked fills), and is never less with them (V37-X1). A mask source ignores its strokes as today and stays one leaf.

## 4. Editing (`editor-core`)

**V86-E1 commands**, each one undo step, over the layers of `ids` that take a stroke; indices count from the bottom:

- `addStroke { ids }` adds the default stroke of the layer's type on top, or as the only stroke. At 16 strokes it fails with the new code `editor.stroke-limit`.
- `setStroke { ids, index, patch }` changes the stroke at `index` with the object patch `setStyle` takes for a stroke, `align: 'center'` included; `null` is invalid here.
- `removeStroke { ids, index }` and `moveStroke { ids, from, to }`. A layer without that index is skipped; if no listed layer has it, the command is invalid, as with fills.

**V86-E2 `setStyle` and `setNodeProps`.** `setStyle`'s `stroke` patch changes the bottom stroke and keeps the others; `stroke: null` removes all of them. A new `strokes` key, a list of 0 to 16 strokes, replaces the whole list; with `stroke` in one command it is invalid, and a bad entry fails at `strokes/<index>/…`. Create commands keep `stroke` only. `setNodeProps` takes `moreStrokes`, and its `stroke: null` removes all strokes unless the same command writes `moreStrokes`.

**V86-E3 hit testing and bounds.** A layer is hit where any of its strokes is hit. The eyedropper takes the topmost stroke at the point, and applies a stroke colour to the topmost stroke of each layer; a layer without one gets the default stroke in that colour, as today. `visualBounds` covers every stroke. Picking a segment in path editing uses the widest reach.

**V86-E4 other edits.** Flips mirror every stroke's gradient where they mirror the stroke's today (not on custom shapes), once per gesture however often it updates. Copy style replaces the whole list, on instances as an override: a style with one stroke removes the target's upper strokes, and stores `[]` on an instance whose component has some. A style without strokes leaves a line's strokes as they are (V54-S2); on an instance it stores a null `stroke`, and `[]` where the component has upper strokes. A boolean result takes all strokes of its base layer. Detaching an instance keeps what it drew.

**V86-E5 outline strokes.** `outlineStrokes` turns every stroke of a layer that has a width above 0 and covers something into a path. One outline without a drawing fill replaces the layer, as today; otherwise the result is a group of the shape, if it has a drawing fill, and the outlines in paint order, named `<name> stroke`, `<name> stroke 2` and so on, counted from the bottom over the outlines made. Only the outline of `stroke` takes the `stroke` binding. A group takes the layer's export settings, and nothing inside it has any ([V-165](viz-v165-export-settings-contract.md), C2). It takes the layer's ratio lock too; the shape in it keeps its own and the outlines have none (since 2026-12-30, [V-166](viz-v166-aspect-lock-contract.md), C2). An outline remembers the index of its stroke. For an instance that overrides `stroke` or `moreStrokes` of the layer, each outline whose stroke differs from the source's in the effective layer (S3) gets a `fills` override: the effective stroke's paint, remapped to that outline as in V75-O4, or `[]` when there is no stroke at that index or its width is 0. Strokes of the override at an index without an outline are lost, since nothing can hold them.

## 5. Panel (`ui`)

**V86-U1 list.** The Stroke section keeps today's checkbox and controls when every selected layer has at most one stroke, and gains `Add stroke` (`+`). When the selected layers have the same strokes and there are two or more, it shows one group per stroke, top first, labelled `Stroke`, `Stroke 2` and so on, with today's controls (the bottom stroke is therefore the highest number, as with fills) and `Move … up`, `Move … down` and `Remove …`. Style and variable buttons show on the bottom stroke only (S4). When the layers differ and one has two or more, it says "Mixed", and `+` replaces the strokes of all of them with one stroke, the default of shapes, as the Fill section does. Since V-146 U3 the checkbox and `+` stand on the heading's line ([V146-R5](viz-v146-panel-order-contract.md#4-rows)).

**V86-U2 instance layers.** "Layer overrides" shows "Multiple strokes" in place of the stroke colour field for a layer with two or more, as it does for fills.

## 6. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V86-A01 | S1 to S3: round trip, key order, empty and too long lists, a null `stroke`, entry paths, rejection below v8 in documents and fragments, overrides in every combination, on the source layer too; an override of `stroke` alone keeps the source's upper strokes | Unit |
| V86-A02 | R1 to R4: IDs, order and content for each layer type; single-stroke projections equal to before; mixed positions; mask source; counts as in R4; a live scene equal to a fresh one through random edits, with shapes, lines and frames going between one and more strokes | Unit |
| V86-A03 | E1, E2: every command, limits, invalid input, one undo step, no step without a change, bindings kept and dropped with equal and different values | Unit |
| V86-A04 | E3, E4: hits, the eyedropper and bounds with several strokes; flip (repeated updates in one gesture), copy style in both directions of E4, instances included, override set and reset by value, an override kept through later edits and a fragment paste when the source has no list, a flipped instance, a style without strokes on a line and on an instance, boolean, detach and detached paste with a null `stroke` override, clipboard, duplicate, the instance budget | Unit |
| V86-A05 | E5: outlines for filled, unfilled, line and custom layers, a bottom stroke of width 0, two strokes of one bound colour, and moved overrides: a null `stroke`, a shorter and an empty list, a gradient above the bottom stroke | Unit |
| V86-A06 | Pixels: a rectangle, an ellipse, a closed path, a line and a frame with three strokes of different width, colour and position match V-71's G1 regions composited in order, on the canvas and in exported PNG and SVG: at most 6/255 (exports) or 2/255 (canvas) more than 1 px from a region edge | SwiftShader in the cloud (canvas and `test:v30-export`), then headed Chrome and Edge on the main PC |
| V86-A07 | The PDF of a layer with three strokes matches its PNG in `tooling/compare-export-pdf.py` | Container |
| V86-A08 | U1, U2 in the studio: add two strokes, change the colour, width and position of each, reorder, remove, undo; the drawn pixels follow; mixed selections | Headed `test:v86-multiple-strokes`, Chrome and Edge; panel model in unit tests |
| V86-A09 | Existing suites pass: `test:v71-stroke-position`, `test:v75-outline-simplify`, `test:v35-next-host`, `test:v37-next-host`, `test:v39-styles`, `test:v53-flip`, `test:v54-copy-style`, `test:v62-panel-names`, `test:m4-next-host`, `test:m8-next-host` | Headed, main PC |

## 7. Questions (recommended option first)

- **V86-Q1 storage.** (a) Keep `stroke` and add an optional `moreStrokes`: existing documents, extensions and host code that read or write `stroke` stay valid. (b) Replace `stroke` by a `strokes` list, as V-35 did for `fill`: one field, but every document, host and test that uses `stroke` changes, for the same behaviour.
- **V86-Q2 which stroke is `stroke`.** (a) The bottom one, so adding a stroke changes nothing about the existing one, its bindings included. (b) The top one, which matches a `fill` binding but moves the binding with every added stroke.
- **V86-Q3 per-stroke opacity, visibility and blend mode.** (a) Not in this item: the paint's alpha gives a stroke its opacity. (b) All three, as fills have; Figma has them, and an optional field can add them later.
- **V86-Q4 new strokes.** (a) The same default as the first stroke of a layer. (b) One that differs from the stroke below, which would have to guess a colour.

## 8. Units

One PR: U1 this contract, U2 model and `editor-core`, U3 panel, exports' checks and documents (`requirements.md`, `host-api.md`). It touches no geometry, renderer or `contracts` package.

It changes the document format, so it merges after V-84 (#651, an optional clip switch on frames and components), V-81 (#652, text styles) and V-85 (gradient paints on text runs), which touch other fields of the same parser.

It amends V35-P2 and P6 (lines and strokes expand), V37-S3 and X1 (one more override field), V37-X4 (the key is kept), V39-E4 and E7 (bindings of a moved bottom stroke, the eyedropper's target), V54-S5 and V67-E4 (the list on instances), V71-R2 (any of the strokes), and V75-O1 and O4 to O7 (several outlines; a layer counts when any of its strokes has a width).

## 9. Known limits

- Each stroke is a separate scene node, so a layer with several strokes has V71's limits for stacked fills: in a PNG, SVG or PDF a faint line can show at a fractional pixel edge between a fill and a stroke beside it, and a lower stroke can show faintly at the edge it shares with a stroke over it.
- Arrowheads of a line with several strokes share their tip, so a wider stroke below does not outline the head evenly.
- Each stroke builds its own mesh, so a layer with 16 strokes costs 16 stroke meshes.
- Two strokes with a translucent paint add up where they overlap.
- The panel numbers strokes from the top, as fills, and "Outline stroke" names its outlines from the bottom.
- SVG import still makes one stroke per element.
- "Layer overrides" shows an empty stroke colour for an instance that hides the strokes of a layer with several; choosing a colour there shows all of them again (S3).

## 10. Record

- Contract review r1 (2026-12-24, commit 41e0357a): NOT READY, two blocking findings (overrides in "Outline stroke", and the effective layer of an override), nine should-fix and seven nits; all applied in r2.
- Contract review r2 (2026-12-24, commit 4446b303): READY WITH FOLLOW-UPS, no blocking finding, four should-fix and seven nits; applied in r3, except that an override which changes only a width still writes an equal fill to its outline, as V-75 does today. V86-Q1 to Q4 take option (a), 추천안 자동 채택 2026-12-24.
- Implementation review (2026-12-24, 2ec598ac): READY WITH FOLLOW-UPS, no blocking finding. Three should-fix findings (the revision of the container runs; unit tests of custom shapes and component sets, and of the instance budget) and the nits applied, except the accessible name `Stroke 1` of the top group, which follows the fill rows.
