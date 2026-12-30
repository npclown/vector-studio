# V-87: rounded corners for frames

Amended 2026-12-30 by [V-167](viz-v167-stroke-sides-contract.md): a border whose sides differ in width does not grow the content clip (V87-R6; V167-K5).

Amended 2026-12-31 by [V-170](viz-v170-corner-smoothing-rounded-polygons-contract.md), unit U1: a frame or component may hold `cornerSmoothing` beside its radii (V87-S1, S2, E4; V170-S1, S3). Its background and borders are then the smooth outline and are hit by it (V87-R1, R2, E1; V170-K2, R1), and its content clip stays the round one at the edge, without the growth of V87-R6 (V170-K3).

Status: done 2026-12-24 (#655). Full tier: it changes the document format, the shared scene contract (`SceneClip`), two public commands and what the user sees. Picked under the user's request of 2026-12-24 to go on with recommended work; the questions of section 8 take their recommended option (추천안 자동 채택 2026-12-24).

## 1. Goal and scope

Only a rectangle has corner radii. A card made as a frame has square corners, and a rounded rectangle laid behind its content does not cut the content. As in Figma, a frame gets four corner radii. They round its background and border, and a frame that clips cuts its content along them.

In scope: the document field, the rounded clip in the renderer, drawing, hit testing, exports, components and their instances, flips, copied styles, radius variables, the panel.

Out of scope: component sets, a radius override on one instance, corner smoothing, canvas handles for radii (since added by [V-107](viz-v107-corner-handles-contract.md)), a radius that scales with a resize.

"A **rounded** frame" below is a frame or symbol whose drawn radii (S3) are not all 0, or an instance of such a symbol.

## 2. Document

- **V87-S1.** A v8 `frame` or `symbol` may carry `cornerRadii?: [tl, tr, br, bl]`, each finite and at least 0, with the rectangle's checks, codes and paths. Four zeros are accepted and dropped, so absent means square; no edit, binding or detach stores four zeros on a frame or symbol either. It is written after `clipContent`. On any other node type but the rectangle the key is unknown, as before. No migration; documents without the key serialize byte for byte as before. Clipboard data that says a schema below 8 and carries it on a frame or symbol is refused, as `clipContent` is.
- **V87-S2.** An instance has no field of its own. It draws its source's radii, unscaled (a rectangle inside a scaled instance keeps its radii too, M7-X1), with the corners swapped by the instance's flips (V67-E4). A component set stays square.
- **V87-S3 drawn radii.** The stored radii are what the user typed. What is drawn is `clampedRadii` in the drawn box (the instance's own for an instance): all four scaled by one factor until neighbours fit, as for a rectangle. "Rounded" in this contract always means these.
- **V87-S4 variables.** The binding key `cornerRadius` is allowed on frames and symbols, with the rectangle's rules. A frame without the field has the bound value 0, so a binding to a variable of value 0 holds.

## 3. Renderer: a rounded rect clip

- **V87-K1 scene.** `SceneClip`'s `rect` takes an optional `cornerRadii: readonly [number, number, number, number]`, in the order of S1, each finite and at least 0, else `invalid-value`. The clip region is the rounded rectangle after `normalizeRectangleRadii`. Absent and four zeros mean the same region and compare equal, in the renderer's comparison and in the projector's own (`clipEquals`, `sameClip`). The clip depth, the culling bound (the box) and `clips: 'rect'` support do not change.
- **V87-K2 coverage.** Amends P4-K1. Each corner with a radius `r > 0` and centre `c` adds, for a point in its corner region (nearer the corner than `c` on both axes, unbounded outwards), the distance `|q − c| − r`. The clip distance is the largest of P4-K1's box distance and these. It is the signed distance to the rounded rectangle everywhere inside and on the edge ramp. Coverage is P4-K1's rule applied to it. With no radii the distance is P4-K1's own; since the amendment of 2026-12-24 (section 10) the shader computes it in closed form, `length(max(b, 0)) + min(max(b.x, b.y), 0)` with `b = max(−q, q − size)`, the same function as the nearest of four edges.
- **V87-K3 state record.** The clip state record keeps its header and its rect array where they are. A header word that is padding today becomes a bit per rect level, set when the level is rounded, and an array of 32 `vec4f` radii follows the rects. So an unrounded level costs one bit test. The record grows from 1,056 to 1,568 bytes (with an offset alignment of 256, its stride from 1,280 to 1,792).
- **V87-K4 one path.** The clip block is shared by every clipped variant (primitive, mesh, paint, text, layer, effect and blend composites, mask passes), so all get K2 at once. No pipeline, bind group, shader key or draw call is added. Shader modules without a clip do not change.
- **V87-K5 invalidation.** A changed radius rewrites the clip state records of that frame's level, and re-renders a mask texture whose chain holds it. It costs no geometry build for the content.

## 4. Drawing and exports

- **V87-R1 clipping frame.** The content container's rect clip carries the drawn radii (grown under an outside border: R6). The background leaves in it stay square primitives, so a corner's edge is antialiased once, by the clip.
- **V87-R2 open frame** (`clipContent: false`). The clip stays `null`, and the background leaves are rounded primitives.
- **V87-R3 border.** The border is drawn as the stroke of a rectangle with the same size, radii and stroke would be, as a primitive or as an outline. A border inside or outside the edge keeps V71-R2's arrangement, with the background a rounded outline.
- **V87-R4 rest.** A square frame projects exactly today's nodes. IDs, order and counts of nodes never change. Opacity, blend modes and effects act on what is drawn, so a drop shadow, an inner shadow and a background blur follow the round corners. `visualBounds` and export sizes stay those of the box.
- **V87-R5 exports.** SVG, PNG, JPEG and PDF cut with a path of the rounded rectangle instead of a rectangle. A square clip writes the bytes it writes today.
- **V87-R6 under an outside border** (added 2026-12-24). When a rounded frame has a stroke outside the edge that is solid, opaque and not dashed, the content's clip reaches to the middle of the widest such stroke: the box and all four radii grow by half its width. The borders are drawn over the content, so the visible edge is the border's inner edge (but see section 9 for a very thin border), and nothing behind the frame shows between the two. Hits do not change. A square frame, and any other border, keep the clip of R1.

## 5. Editing

- **V87-E1 hit testing.** In every walk of `visitHits`: the background is hit inside the rounded outline, the border along it (which side of an inside or outside border a point is on also goes by the outline), and the content of a clipping frame only inside it. A point in a cut-off corner reaches what lies behind.
- **V87-E2 the box** still decides the selection box, handles, snapping, marquee, auto layout, layout grids, and which frame takes a new or dropped node (V84-E3).
- **V87-E3 kept by edits.** The radii stay with the frame through every edit that V84-E4 lists. Detaching gives the frame the radii as the instance drew them, before clamping. A flip swaps corners as on a rectangle, also for a frame inside what is flipped. A resize keeps the numbers.
- **V87-E4 copied style** (amends V-54's table). Frames, components and instances give their radii, an instance as it draws them before clamping, and a square one gives four zeros, so its style squares a rounded rectangle; rectangles, frames and components take them. An instance takes none. A radius binding goes along as from a rectangle, an instance's from its source.
- **V87-E5 studio text colour** (V-25 slice 7) reads a rounded frame, and a rounded rectangle, only inside its outline.
- **V87-E6 image crop** (V83-E4): the overlay of a frame or component with an image fill uses the rounded outline.

## 6. Commands and panel

- **V87-C1.** `cornerRadii` of `setNodeProps` and of `setStyle`'s `style` also applies to frames and symbols; four zeros remove the key. Refusals, undo steps and no step without a change are as for a rectangle.
- **V87-C2 panel.** The "Corner radii" fields show when the selection has a rectangle, a frame or a component (not a set or an instance), with their link button and variable row; since V-146 U2 they stand as [V146-R2](viz-v146-panel-order-contract.md#4-rows) says. Mixed values show as today, and an edit applies to all of them. A linked edit takes one value for all corners; an unlinked one changes a single corner of the first such node's radii, as today.

## 7. Acceptance criteria

| ID | Criterion | Method |
| --- | --- | --- |
| V87-A01 | S1: round trip, zeros dropped, invalid values with their path, unknown on every other type, below schema 8 refused in the clipboard, a document without the key byte-identical; S4: bind, change the variable to 0 and back, unbind, and binding a square frame to a 0 variable twice records one step. A rectangle with radii from an older clipboard still pastes | Unit |
| V87-A02 | K1, K3, K5: validation, equality of absent and zeros, a radius edit in the editor sends one container update through the renderer's own mirror, for a clipping frame without a border and for an instance, and changes the state record and the mask key; the record's old lanes unchanged; an unrounded record has no bit set; no geometry build | Unit |
| V87-A03 | K2: against the CPU oracle, interior probes within 2/255 and edge probes within 4/255, for equal, unequal, one-corner, full-round and oversized radii; axis-aligned, rotated, scaled, sheared; nested rounded clips; a rounded clip inside a mask and over one; primitive, path, text, gradient, image, a layer with opacity and an effect as content; 1x and 4x | `tests/gpu/v87-rounded-clip.spec.ts`, software GPU in the cloud and headed Chrome and Edge |
| V87-A04 | Square clips are unchanged: the P4 rect, nesting and mask scenes give the same bytes before and after on the software GPU, and `p4-clip-mask.spec.ts` passes on the main PC | Capture comparison, headed |
| V87-A05 | Opening is not slower: the median first draw, new profile and reopened, is within 100 ms of main's (V-71's lesson) | `tooling/measure-first-draw.mjs`, main PC, alternating with main |
| V87-A06 | R1 to R4 and R6: projection of a clipping, open and outlined-border frame, a symbol, a scaled, flipped and clamped instance, and a rounded frame inside a flipped instance; a square frame's projection is deep-equal to today's | Unit |
| V87-A07 | E1, E5, E6: corner points at a frame's background, border and content, nested frames, an instance, an open frame, a rotated one, an inside and an outside border; the crop overlay's outline | Unit |
| V87-A08 | E2 to E4, C1: adoption in a cut corner, every edit of V84-E4 with all three ways to detach, flips, copied styles both ways, undo, no step without a change, refusals | Unit |
| V87-A09 | C2: when the fields show, linked, unlinked and mixed edits, variable row, V-62's name test | Unit (ui) |
| V87-A10 | R5: PNG, JPEG, PDF and SVG cut an image and a coloured child at the corners and match the canvas, also with a drop shadow and with an outside border. A frame with no fill, an image over its whole box and an opaque outside border shows nothing behind it between image and border (R6), as a rounded rectangle does; a square clip's SVG and PDF text is unchanged | Browser, `test:v87-frame-corners`; unit |
| V87-A11 | In the studio: a card with a child over its corner, the radius typed, the corner cut, a click there reaching the page, undo | Headed `test:v87-frame-corners`, Chrome and Edge |

Existing unit tests pass unchanged, but for tables that list the types or keys taking radii, the size of the clip state record, the pinned hashes of the clipped shaders, the list of the model's files, a refusal case of `m7-u4-commands.test.ts` that used the key on a component, and two assertions of `v54-copy-style.test.ts` that E4 changes on purpose: a frame now takes a rectangle's radii, and a square frame's style now squares a rectangle. No claim is made about frame time with many rounded clips.

## 8. Questions (recommended option first)

- **V87-Q1 how to cut.** (a) Radii on the scene's rect clip, evaluated in the shader. (b) A mask group with a rounded rectangle as source: no renderer change, but each visible rounded frame then takes a texture and a pass on every pan and zoom, and counts toward the 64 MiB of P4-Q5.
- **V87-Q2 an open frame with radii.** (a) Background and border are rounded, content is free, as Figma. (b) Radii only while the frame clips.
- **V87-Q3 instances.** (a) Follow their component. (b) An override per instance; backlog.
- **V87-Q4 dropping into a cut corner.** (a) The box decides, so a card takes a node at its corner. (b) The outline decides.
- **V87-Q5 copied style.** (a) Radii go with it between frames and rectangles, as Figma. (b) Rectangles only.

## 9. Risks

- The clip code of every clipped shader changes (K2 and its amendment); A05 watches the start.
- The larger state record costs memory (about 0.7 MB more at 1,300 clipping frames) and a larger write where many records change at once.
- An image or child that ends on the frame's edge is antialiased over the background there, so a thin rim of the background, or of what lies behind a frame without a fill, can show along a round corner, as along any clip edge today. With a border outside the edge that is dashed, a gradient or not opaque, the content is cut by the shader and the border by 4x samples (V71-R2), so a thin seam between them can show at the corners; R6 avoids it for the others. In return, where such a border is thinner than about 2 device pixels, its outer edge and the content under it can share a pixel, and up to 32 of 255 of the content's colour shows along the border by calculation (16 at 1 pixel, none at 1 pixel on the pixel grid).
- A layout grid is drawn over the box, so its cells show in the cut corners.
- SVG viewers antialias a clip path in their own way; A10 leaves out the edge pixels.

## 10. Units and record

One pull request: this contract; `requirements.md`, `host-api.md`, the Clipping section of `graphics-engine-architecture.md` and P4-K1 (K1's and K2's amendments of P4-S1 and P4-K1), M1 section 5, V-54's table, V-39's key table and V83-E4; the track row; code, tests and evidence.

- 2026-12-24 r1 (`reviewer`): READY WITH FOLLOW-UPS, 5 should-fix and 8 smaller findings, all taken into the text above. The questions of section 8 take option (a), 추천안 자동 채택 2026-12-24.
- 2026-12-24 implementation review (`reviewer`): READY WITH FOLLOW-UPS, no code defect; the missing tests of A02, A07, A08 and A10, a stale type comment and the record's gaps are taken in.
- 2026-12-24 amendment of K2 (추천안 자동 채택): the first timing (A05) showed 40 to 60 ms more on a reopened page, inside the limit but close to it together with V-85. The code in every clipped shader was shortened instead of adding pipelines: the box distance in closed form, and the corners as one vector expression. The captured P4 scenes draw the same bytes (A04). Reviewed separately (`reviewer`, READY WITH FOLLOW-UPS): the same function; where 32-bit results differ, at large sizes or coordinates, the new ones are closer to the exact value on average. A point more than about 1.8e19 units outside a clip overflows; accepted.
- 2026-12-24 amendment R6 (추천안 자동 채택): the main PC run at 256e13ef showed white through the seam between an image and an outside border at a round corner, up to 82 of 255 on the canvas, where a rounded rectangle with the same image and border shows none. Reviewed (`reviewer`): READY WITH FOLLOW-UPS, no blocking finding; the thin border's fringe is accepted and stated in section 9.
