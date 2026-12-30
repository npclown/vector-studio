# V-71 contract: strokes inside or outside the edge

Amended 2026-12-30 by [V-167](viz-v167-stroke-sides-contract.md): a stroke may hold `sides`, a width for each side of a box, after `align` (V71-S1, S3). One whose sides differ is drawn, hit and measured by that contract: its position moves its band and is not trimmed in the stencil (G1, G2, R2, E1, E2).

Amended 2026-12-31 by [V-170](viz-v170-corner-smoothing-rounded-polygons-contract.md), unit U1: a rectangle, frame or component with smoothed corners is drawn as its outline whatever its strokes, with the outline `boxOutline`, and its background lies below the content container (V71-R2; V170-K1, K2).

Status: ADOPTED 2026-12-24 (r3; reviews in section 12), Full tier (an optional document field, an optional scene field, a renderer draw, a diagnostic code, a panel control and exports). Visualization-track item [V-71](d9-visualization-track.md#status-index). Its unit U2 changes the renderer packages, as V-49 and V-59 did from this track, so the review covers both tracks. Requested by the user on 2026-12-24 (missing feature 5 of the gap list, "선을 도형 안쪽이나 바깥쪽에 두기"). The questions in section 9 take the recommended option under the user's standing rule of 2026-10-24 (추천안 자동 채택).

Today every stroke is centred on the shape's edge. This item adds a position to a stroke: centre, inside or outside.

## 1. What a user gets

- The Stroke section has a "Stroke position" choice: center, inside, outside. An inside stroke of width 4 covers the 4 units within the edge, an outside stroke the 4 units beyond it. The shape's size and its selection box do not change.
- It works on rectangles, ellipses, closed paths, custom shapes such as the star, and the borders of frames, symbols, component sets and instances, with every paint, join and dash the stroke has today.
- A line, or a path with an open part, has no inside. It keeps a centred stroke.
- PNG, JPEG, PDF and SVG exports show the same position.

## 2. Document (`model`, schema v8)

**V71-S1 field.** A v8 `Stroke` may carry `align: 'inside' | 'outside'`, the last key, after `dash`. Absent means centred. `'center'` is accepted on input and dropped, so every existing document keeps its bytes. Any other value is `document.invalid-field` at `<stroke path>/align`.

**V71-S2 where.** The key is read wherever a v8 stroke is read: nodes, instance overrides (V-37) and fragments. A v6 or v7 stroke that carries it fails as an unknown key, as today. No version bump ([v8 rule](viz-schema-v8.md)); the field is optional, so older inputs need no default.

**V71-S3 effective position.** `align` is stored on any node with a stroke, lines included, and takes effect when the outline has at least one segment and every subpath with a segment ends in `close`. Otherwise the stroke draws centred and the value is kept, so closing a pen path applies it. One exported `editor-core` function decides this for the projector and hit testing, which have a custom shape's outline. Bounds and the panel do not have it (`visualBounds` takes no custom geometry), so there a custom shape counts as able to take a position: its bounds are G2's conservative ones, and the panel offers the control even when an extension's outline is open and draws centred.

## 3. Geometry

**V71-G1 region.** Let `F` be the shape's fill region under its fill rule and `D` the region of the same stroke at width `2w` with the same cap, join, miter limit, dash pattern and phase, centred on the edge. An inside stroke is `D ∩ F`, an outside stroke `D \ F`. So:

- holes count as outside: an outside stroke of a ring also grows into its hole;
- an inside stroke wider than the shape fills the shape and no more;
- a join shapes only the side it is on: a `round` join rounds the outer corners of an outside stroke with radius `w` and leaves an inside stroke's inner corners sharp;
- a dash keeps its length along the edge. A round or square cap extends a dash by `w`, not `w / 2`, since the cap belongs to the doubled stroke.

**V71-G2 bounds.** An inside stroke adds nothing to a shape's bounds. An outside stroke adds what a centred stroke of width `2w` adds today. A custom shape's `visualBounds` keeps the centred growth for an inside stroke, since its outline may be open (S3), and takes `2w` for an outside one. This rule holds for `visualBounds`, the export's content bounds (V45-S3), the renderer's culling and layer bounds, and frame, symbol and instance borders.

## 4. Scene contract (`contracts`)

**V71-R1.** `PathStroke` gains optional `align?: 'inside' | 'outside'`; `width` stays `w`. Scene validation accepts the two values, rejects others, and rejects a `2w` that is not finite (`invalid-value`). An aligned stroke of width above 0 needs both a fill port and a stroke port, whatever the fill, else it is `unsupported-feature`. The renderer applies G1 to any path, with open subpaths closed for `F` as the fill rule closes them; S3 is the projector's rule. `SceneStroke` (primitives) does not change.

**V71-R2 projection.** With an effective `align` and a width above 0:

- a rectangle, an ellipse or a border projects as its M4-P4 outline path, as a mitred or dashed one does today;
- a rectangle's or ellipse's separate fill leaves (V35-P2: stacked, blended or translucent image fills) project as the same outline, so they take the same samples as the stroke leaf;
- a frame's, symbol's, component set's or instance's background leaves project as the outline too, and become children of the outer container, below the content container, instead of children of the content container. They keep their IDs and paint order. The content container's rect clip is analytic, and under it the background would fade at a fractional pixel edge where the border cuts by sample.

An empty box keeps today's projection, primitives and parents included, and draws nothing. Everything else projects as today, so a document without `align` gives the same scene.

## 5. Drawing (`renderer-core`, `renderer-webgpu`)

E39-R6 already draws a fill and a stroke of one path together: the stroke marks bit 7 of the stencil and the fill counts its winding in the low 7 bits. An aligned stroke uses that pair at every opacity, with one more step that trims the stroke's mark.

**V71-K1 meshes.** The stroke mesh is requested at width `2w` (its cache key holds `2w`). The fill mesh is requested even when the path has no fill paint; it is then drawn with a transparent colour. When the stroke is drawable, the fill is drawable with it, even if the fill alone would be culled. Changing inside to outside, or the reverse, calls no port.

**V71-K2 steps.** On the fill's and the stroke's draws, in order:

1. the joint stroke stencil pass (bit 7), then the joint fill stencil pass (low 7 bits), as in R6;
2. **trim**, over the stroke's cover quad, no colour: where the low 7 bits say "not in the fill" (inside) or "in the fill" (outside), bit 7 becomes 0; nothing else changes;
3. for an inside stroke at opacity below 1, R6's `joint-both` cover;
4. R6's `joint-fill` cover;
5. R6's `joint-stroke` cover.

After the trim, bit 7 is exactly G1's region per sample, so R6's covers composite the stroke over the fill once at the path's opacity, and every sample they touch ends at 0. Step 3 is left out at opacity 1, where its formula divides by zero under an opaque stroke and step 4 paints the same samples; for an outside stroke it would paint nothing.

**V71-K3 trim states.** Compare against reference 0 with read mask `0x7f` (nonzero) or `0x01` (even-odd): `equal` for inside, `not-equal` for outside. Pass writes `zero` under write mask `0x80`; fail keeps. The pipeline is the stencil pass's (group 0 only, colour write mask 0), so it serves the main, layer and count passes, clipped or not: four more pipelines per stencil pipeline set (K3c).

**V71-K3c trims on demand** (amended 2026-12-24, 추천안 자동 채택). The trims are created when a frame first needs them, not with the renderer. Creating them up front made the main PC's browsers draw 0.3 to 0.4 s later on a reopened page, probably because older pipelines then left the browser's shader cache ([record](../evidence/v71/first-draw.md)); most documents have no such stroke. In a staged creation ([V-64](viz-v64-staged-first-draw-contract.md)):

- The first packet with a `strokeAlign` draw, once no other group it needs is pending (a set of [V135-K2](viz-v135-paint-pipelines-on-demand-contract.md) does not count), asks for the four plain trims, and for the four shifted ones when an effect layer and a layer with such a draw are both in the packet and the effect group exists. A later packet that needs the other set asks for that one. All are requested at once.
- Until they exist, V64-K2 and K3 hold: a packet that needs them is not submitted, the canvas keeps what it shows, and the renderer redraws when they are done. Other packets are drawn. They are asked for once per set and generation, and stay.
- If one fails, that set is unavailable for the generation: paths with an aligned stroke are left out where the set is used, without a diagnostic, as V-64 leaves a missing layer group. Nothing of the set stays cached or tracked.
- Without staging (V64-K6) all trims come with the scene, after the other groups, and the E10 count pass keeps its own four.

**V71-K3b packet.** `MeshFillDraw` gains `strokeAlign?: 'inside' | 'outside'` and `jointBoth?: true`, set by `renderer-core` (`jointBoth` for an inside stroke at opacity below 1) and copied through the source's draws to the main, layer and count passes. Both are valid only on a `joint-fill` draw with `winding` coverage, `jointBoth` with `strokeAlign` only when it is `inside`; anything else fails the packet check as an invalid mesh draw. A joint draw without `strokeAlign` runs R6's steps as today. No buffer record changes, so `MESH_PACKET_LAYOUT_KEY` stays. `align` takes part in scene equality and in the bounds cache's stroke comparison, and is not part of the mesh key.

**V71-K4 edges.** On one path node both regions come from the same samples of the same fill mesh. Where no clip or mask edge crosses, an outside stroke meets the fill with no gap and no overlap, and no fill colour shows around an inside stroke. The same holds for separate nodes (R2) with straight edges, whose meshes do not depend on the tolerance; for curved ones it holds when both nodes serve the same tolerance (section 11). The edges are 4x MSAA, as every path edge (E39-R10).

**V71-K5 special meshes.**

- The fill mesh is empty: an inside stroke draws nothing, an outside stroke is a plain draw of the doubled stroke.
- The stroke mesh is empty: the fill draws alone, or nothing without a fill paint.
- A fill that fell back to a partition mesh (E39-K5, winding bound of 120 or more), or a stroke mesh that is not a union mesh: the fill draws, the stroke does not, and one `render.path-mesh-failure` with the new code `stroke-align-unsupported` (renderer scope, paint `stroke`) says so, on the transition into that state. In `requirements.md` this is a new outcome, O4, "drawn without its positioned stroke".
- A failed fill mesh of a path without a fill paint hides the path, as any failed paint does (O1).

**V71-K6 unchanged.** A mask source ignores its stroke. A scene without `align` encodes the same passes, draws and packet bytes as before; in a staged scene no pipeline is added either (K3c).

## 6. Editor (`editor-core`)

**V71-E1 commands.** Stroke values in create commands, `updateNodes` and overrides take `align`. `setStyle`'s stroke patch gains `align: 'center' | 'inside' | 'outside'`; `'center'` removes the key. New strokes stay centred. Copy style, duplicate, clipboard, flip and boolean results carry it with the rest of the stroke; a stroke width variable sets `w`.

**V71-E2 hit testing.** With an effective `align`, the stroke is hit within `max(w, 4 px)` of the edge on its own side and within 4 px on the other side. In paint mode (the eyedropper) it is hit within `w` on its own side only. The same applies to frame and instance borders. Picking a segment in path editing uses the same side-aware distances.

**V71-E3 export scene.** `ExportNode`'s path stroke keeps `align` and `w`. A format writer that does not know the field would draw a centred stroke, so every writer must handle it. V-72's JPEG draws through the PNG painter, and its PDF writer has a rule of its own (V72-P2).

**V71-E4 SVG.** SVG 1.1 has no stroke position. An aligned path is a `<g>` that holds the fill and then the stroke at `2w`: inside, under a `clipPath` of the shape with its `clip-rule`; outside, under a `mask` that is white over the stroke's bounds and black in the shape under its `fill-rule`. The mask has `maskUnits="userSpaceOnUse"` and G2's bounds plus 1 unit as its region, since the default region ignores the stroke width and would cut a wide stroke. The node's opacity, blend mode and filter stay on the `<g>`. A path without `align` writes the same text as before.

**V71-E5 PNG (`react`).** The painter draws every aligned stroke in a layer of its own, with the fill of the same node if it has one, so opacity applies once and cutting the doubled stroke never erases what lies below. On a node with both paints: an outside stroke is added to the fill's edge pixels by coverage, without a light seam, and around an inside stroke no fill colour shows at the edge. Fills and strokes on separate nodes (R2) are painted one after the other, with the limit of section 11.

## 7. Panel (`ui`)

**V71-U1.** The Stroke section gains a `Stroke position` select with `center`, `inside` and `outside`, in the row with width, cap and join (since V-146 U3 beside the width alone, [V146-R5](viz-v146-panel-order-contract.md#4-rows)); layers that differ show the mixed state the other selects show. It shows when at least one selected stroked layer takes a position by S3 (custom shapes always do), and it writes to those layers only. V-62 is tidying this panel in parallel; the control follows the labels and layout that are on `main` when U3 is built.

## 8. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V71-A01 | S1, S2: round trip, key order, `'center'` dropped, bad values, v7 rejection, overrides and fragments, unchanged bytes of existing fixtures | Unit |
| V71-A02 | S3, R2: closed, open, mixed and segment-free paths, lines, custom shapes with a closed and an open outline, borders, stacked fills, the moved backgrounds with their IDs and paint order, empty boxes, width 0; a scene without `align` is equal to today's | Unit |
| V71-A03 | R1: accepted and rejected values, missing ports, equality, change sets | Unit |
| V71-A04 | K2, K3: a per-sample stencil simulation over both fill rules, both positions, fill windings −119 to 119, stroke crossings 0 to 5 and opacities 0.25, 0.5 and 1, with and without a fill paint, equals `o · (stroke over fill)` on G1's regions and ends at stencil 0 | Unit |
| V71-A05 | K1, K5, K6: port calls (none between inside and outside, none on pan), drawing when only the stroke is in view, each K5 case with its notice, malformed packets of K3b, the new `pipelinesCreated` totals, K3c's requests, held frame, redraw, failure, disposal and recovery, and unchanged encoding without `align` in the main, layer and count passes | Unit, fake device |
| V71-A06 | Pixels against G1, on the canvas at 4x: rectangle, rounded and rotated rectangle, ellipse, ring with a hole (both fill rules), self-crossing star, dashes, a stroke wider than the shape, no fill, gradient stroke, opacity 0.5, inside a clipping frame, inside a mask, with a drop shadow, a rectangle with two fills, and a frame's and an instance's border, the last three with edges at fractional pixels. The seam limits below are checked away from clip and mask edges. Pixels more than 1 px from a region edge are within 2/255; on the shared edge of an opaque outside stroke and an opaque fill alpha is at least 254/255, and no fill colour shows outside an opaque inside stroke. A curved path with two fills is also drawn after zooming in and back out, and its seam is recorded | SwiftShader in the cloud, then headed Chrome and Edge on the main PC |
| V71-A07 | G2: `visualBounds`, export bounds and culling for the three positions, a custom shape included | Unit |
| V71-A08 | E1, E2: patch and removal, one undo step, copy style, flip, overrides; hits on both sides of the edge in both modes, borders and path segments included | Unit |
| V71-A09 | E4, E5: SVG strings, a 20-unit square with a 10-unit outside stroke that the mask must not cut, and the exported PNG and the drawn SVG against G1 for A06's shapes: at most 6/255 more than 1 px from a region edge; in the PNG, the seam limit of A06 for single-node shapes with section 11's allowances (corners, image fills); frames and stacked fills are drawn and their seam is recorded | Unit, browser `test:v30-export` |
| V71-A10 | U1 in the studio: change the position of a rectangle, undo, a mixed selection, no control for a line or an open path, and the drawn pixels move to the right side | Headed `test:v71-stroke-position`, Chrome and Edge |
| V71-A11 | Existing suites pass: `test:m4-next-host`, `test:m8-next-host`, `test:v30-export`, and the GPU specs of E39 and P4; `tooling/measure-first-draw.mjs` on the main PC before and after U2, recorded with the difference: with K3c no slower than a `main` that has V-64, on a new profile or a reopened page, in `firstDrawn` and in `pipelineEnd` | Headed, main PC |

## 9. Questions (recommended option first)

- **V71-Q1 how it is drawn.** (a) Trim the stroke in the stencil: exact on every shape, no seams, no extra memory, four small pipelines. (b) Mask groups in the projector: no renderer change, but each stroke takes a mask texture from the 64 MiB budget and there is no inverse mask for outside. (c) Moved outlines: exact only for rectangles and circles.
- **V71-Q2 new strokes.** (a) Centred, as today. (b) Inside, Figma's default for shapes, which would change what adding a stroke does now.
- **V71-Q3 open paths.** (a) Centred, value kept. (b) Close them for the test, which puts a stroke on one side of an open line.
- **V71-Q4 name and storage.** (a) Optional `align`, absent when centred. (b) A required field, which rewrites every document.
- **V71-Q5 SVG.** (a) Clip and mask on a doubled stroke, which stays an editable stroke in other tools. (b) A filled outline.

## 10. Units

| Unit | Scope | Gate |
| --- | --- | --- |
| U1 | This contract and the track row | Review READY |
| U2 | Sections 4 and 5 without R2: the scene field, validation, bounds, meshes, trim, notice; the architecture and `Path rendering failures` texts. No document change, so it does not depend on V-70 | A03 to A05, A06 on SwiftShader with hand-built scenes in R2's shape, A07's renderer part |
| U3 | Sections 2, 3, 6 and 7 and R2: schema, projector, hit testing, exports, panel; `requirements.md`, `host-api.md`; A06's cases again through the projector. Starts after the format changes of V-67 (flipped content) and then V-70 (text formatting) merge, since all three edit `model`'s types, parser and serializer; those items' own threads add their track rows | The rest |

## 11. Known limits

- A rectangle or ellipse with an inside or outside stroke draws with path edges (4x MSAA), which are slightly coarser than the analytic edges of a centred round-join stroke.
- An outside stroke on a new shape has rounded corners, because a new shape stroke has a `round` join; `miter` makes them sharp.
- In a PNG or SVG, a frame, an instance or a shape with stacked fills shows a faint line at a fractional pixel edge: its fill and stroke are separate elements, antialiased one after the other. The same holds on the canvas for a fill that needs a layer of its own (a blend mode).
- On the canvas, content that reaches a frame's edge is clipped analytically and can show faintly outside an inside border, or leave a faint line against an outside one, at a fractional pixel edge.
- Where a clip or mask edge at a fractional pixel runs along a shape's edge, a trace of the fill shows through an inside stroke, as it does through a centred stroke today.
- A curved shape with stacked fills can show a hairline between a fill and the stroke after zooming, while the two nodes hold meshes of different tolerance (a cached mesh up to two buckets finer is reused).
- In a PNG, the browser can miss one of a pixel's four samples of a stroke where two of its sides join, as it does for a plain stroke, and there a quarter of the fill shows under an inside stroke, or of what lies below beside an outside one. A09 allows this at the corners of its rotated rectangle.
- In a PNG, an image fill that ends at the shape's edge can let what lies below show faintly where it meets an outside stroke, because the browser antialiases the image and its extended edge texels separately. In A09's two such fixtures it is at most 15/255, which A09 allows. It can be more: software raster gave 144/255 for one ellipse with an image rotated by 0.2 degrees, the only case in the review's sweeps.
- An SVG with aligned strokes read back by SVG import does not become an aligned stroke: an inside one comes back as a mask group, and an outside one as a centred stroke of double width with `mask` reported as skipped.
- SVG and PDF viewers antialias the clip or mask and the fill separately, so a faint line can show between an outside stroke and its fill, and up to a quarter of the fill around an inside stroke. In PDFium, a dash that crosses the start of a closed path is drawn as two.
- A path whose winding bound reaches 120 draws without its aligned stroke (K5).
- A gradient too large for its record (E23-K8) hides both paints of a path with an aligned stroke, as it does for a path at opacity below 1; with a centred stroke at opacity 1 it hides only its own paint.
- The E10 count image counts the transparent fill of a path without a fill paint (K1).
- The first aligned stroke of a session holds the canvas until its trims exist (K3c). A document with one can also open more slowly on later visits, for the same probable reason; that was not measured.

## 12. Record

- Contract review r1 (2026-12-24, commit 3a7a478): NOT READY, one blocking finding (seams at frame borders and stacked fills, whose fill and stroke are separate nodes), six should-fix and five nits; all applied in r2 (R2, K3b, S3 and G2 for custom shapes, E2, E4, A02 to A11, sections 10 and 11). The reviewer's own simulation of K2 and K3 passed all 77,436 cases.
- Contract review r2 (2026-12-24, commit a504ce4): READY WITH FOLLOW-UPS, no blocking finding. Applied in r3: K4 limited to where it holds, with the clip-edge and cached-tolerance cases in section 11; E5 for stroke-only nodes; U2's hand-built scenes; four nits. V71-Q1 to Q5 take option (a), 추천안 자동 채택 2026-12-24.
- U2 (2026-12-24): implemented. A03, A04, A05 and the renderer part of A07: `tests/unit/v71-stroke-align.test.ts` and `tests/unit/v71-stroke-trim.test.ts`. A06 on SwiftShader with hand-built scenes: [evidence](../evidence/v71/u2-swiftshader.md). A full editor generation now creates 164 pipelines instead of 156 (four trims for the canvas format and four for E41's shifted layer passes), and the E10 count pass 17 instead of 13. Still open for U2: the headed runs of A06 and A11 on the main PC, with the first-draw measurement before and after.
- U2 review r1 (2026-12-24, commit 1570702e): NOT READY. One blocking defect (a failed mesh on a path with an aligned stroke and no fill paint made every later frame throw) and a K5 notice lost when the path lost its stroke in between; both fixed with tests that failed before. The record now says that the frame border fixture stands for an instance's, O4 names both meshes, and section 11 has the gradient limit.
- U2 review r2 (2026-12-24, commit 72b5e205): NOT READY. The r1 fixes hold; the reviewer's randomized comparison against a pipeline without reuse found that a path entering the K5 state by an edit lost its fill for one frame. Fixed, with that comparison kept in `tests/unit/v71-stroke-align-reuse.test.ts`; the reviewer's larger version then passed 1,500 of 1,500 runs.
- U2 review r3 (2026-12-24, commit 624344e7): READY WITH FOLLOW-UPS, no blocking finding. Applied: a test for a path that was a mask source, `jointBoth` on the 32-bit opacity, the E11-U4 table row, the evidence's commit. Not changed: the playground's V-1 and V-2 pages, which cannot make such a stroke; and the cost of an unsupported path, which turns whole-frame reuse off while it is in view.
- Main PC (2026-12-24, commit 32efe729): GPU specs 30/30 in Chrome and Edge (V-71 2/2, E39 4/4, P4 9/9 each). The first draw of a reopened page was 330 to 420 ms later than on `main`, so U2 was not merged; K3c is the fix ([record](../evidence/v71/first-draw.md)). The 164 pipelines of the U2 entry above are now created only without staging.
- K3c (2026-12-24, commit 9ae6d53e): implemented; tests in `tests/unit/v64-staged-pipelines.test.ts`. Review: READY WITH FOLLOW-UPS, no blocking finding, four should-fix and five nits. Applied: a browser check without test hooks (`V71-K3c` in `tests/gpu/v71-stroke-position.spec.ts`), where trims created on demand draw the same screenshots as trims created with the scene, for a plain path and one with a drop shadow; the A11 baseline; the cause worded as probable; the container's raw data; a malformed draw left to the packet check; one more test. Not changed: the repeated preparation of a held frame, a listed V-64 limit.
- Main PC (2026-12-24, commit 11766aa3): the slower first draw is gone ([record](../evidence/v71/first-draw.md)), and `v71-stroke-position` passed 3/3 in Chrome and in Edge. The E39 and P4 GPU specs last ran at 32efe729; at 12688ddd, synced with V-64's merge, they passed again (E39 4/4 and P4 9/9 per browser).
- U3 (2026-12-24): implemented on V-70's format change (#639). A01, A02, A07, A08 and the strings of A09: `tests/unit/v71-stroke-position.test.ts`. A06 through the projector, A09's pixels and A10 on SwiftShader: [evidence](../evidence/v71/u3-swiftshader.md). Two amendments, 추천안 자동 채택 2026-12-24: A09's seam limit has the corner exception listed in section 11, since a plain Canvas 2D stroke misses the same sample; and the V62-A3 fixtures of the Appearance aside gain the new menu.  V-72's JPEG draws through the PNG painter; its PDF writer must handle `align` in whichever of the two merges second.
- U3 review (2026-12-24, commit a31f20d5): READY WITH FOLLOW-UPS, no blocking finding, three should-fix and several nits. Applied: in a PNG, an image fill no longer leaves a light seam against an outside stroke (every cut uses one bitmap of the shape), with image fills added to A09's PNG and SVG fixtures; the evidence names its commit; tests for the eyedropper, a boolean operation, a width variable and an image fill in an SVG; a seeded comparison of a live scene with a fresh one (`tests/unit/v71-stroke-position-live.test.ts`). A third amendment, 추천안 자동 채택 2026-12-24: the seam limit of A09's two stretched image fixtures is 240, not 254, for the image limit in section 11. Not changed: the panel's own copy of the S3 rule.
- U3 review of the changes since (2026-12-24, commit db2c6b0a): READY WITH FOLLOW-UPS, no blocking finding, three should-fix and six nits. Applied: the image and corner limits of section 11 state what was found, the corner allowance covers outside strokes, and A09 has a gradient fill. Not changed: `fit` and translucent images have no fixture (the review compared them by hand), and an aligned path uses up to three layers of the export's size.
- U3 with V-72 and V-75 (2026-12-24): V-72's PDF writer clips a doubled stroke to the shape, or masks the shape out of it with a soft mask (`tests/unit/v72-export-formats.test.ts`; the scenes `aligned-strokes` and `inside-stroke-over-fill` of `tooling/compare-export-pdf.py`). V-75's `outlineStrokes` outlines the stroke where it draws (`tests/unit/v75-outline-command.test.ts`). Review (commit e7ffcf34): READY WITH FOLLOW-UPS, no blocking finding; 480 generated PDF pairs of an aligned stroke and its outline agreed but for dashes. The three should-fix items, all in documents, are applied.
- Main PC (2026-12-24, commit b58a4800): 98 of 98 in Chrome and Edge ([record](../evidence/v71/u3-main-pc.md)); one pixel of A09 lies exactly at its limit of 6/255, a clip edge of the browser as far as its place and colour show.
