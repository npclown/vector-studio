# V-67 contract: flips mirror images, text and instance content

Amended 2026-12-24 by [V-85](viz-v85-text-gradient-contract.md): a text's gradient is mirrored with its content, also when a style is pasted (V67-E6).

Status: ADOPTED 2026-12-24 (추천안 자동 채택), Full tier (document format, user-visible behaviour). Visualization-track item [V-67](d9-visualization-track.md#status-index). The user asked for it on 2026-12-24 ("빠진 기능들도 … 동시에 작업해", on the coordinator's list whose first missing feature is flipping the content of images, text and instances).

[V-53](viz-v53-flip-contract.md) flips layers in place but leaves images, text and instance content facing their old way, because the document had no field to say otherwise. This item adds that field and makes every consumer honour it. It replaces V53-E4 for these three, V32-M6's flip sentence ([V-32](viz-v32-image-contract.md)) and the same exclusion in V-24 ([M1 contract, section 4.4](mvp-m1-document-v2-contract.md)), so a resize handle dragged past the opposite side mirrors them too.

It also amends, by the rules named: V53-U2 (U1); the growth anchor of M6a section 6.2 and the point mapping of M6b sections 4.3 to 4.5 (E3); the expansion and source appearance of M7 sections 3, 4.1, 4.3 and 5.2, V37-X1 and the instance paints of V39-E6 (E4); the kept fields of V68-C3 (E2); V54-S5 and S6 (E6). [`requirements.md`](../requirements.md) and [`host-api.md`](../host-api.md) change with the code.

## 1. Document format

The fields are additions to the unreleased v8 under [viz-schema-v8](viz-schema-v8.md).

**V67-S1.** A `text` node, an `instance` node and an image paint take two optional fields, `flipX` and `flipY`, booleans. `flipX` mirrors the content left to right, `flipY` top to bottom, along the owner's own axes and inside its own box (the frame; for an image paint, the box of the node it fills). Absent and `false` mean not mirrored, and a validated value holds a key only when it is `true` (as `locked`, V31-S1).

**V67-S2.** On any other node type or paint the keys are unknown and fail as unknown keys do. They are read at v8 only: an older document or an older clipboard fragment that has one on a node fails with `document.invalid-field` at that key.

**V67-S3.** Written order: on a node after `locked` and before `bindings`; in an image paint after `scale`; `flipX` before `flipY`.

A build from before this change refuses a document that uses the fields. The rule in viz-schema-v8 accepts that: no released build exists.

## 2. What a flip does

**V67-E1.** Wherever V-24's `mirrorContent` runs (a `flipNodes` root, a child of a flipped container, a resize past the opposite side), it toggles the matching field of a text, an instance and each image fill (E5 names the exception, custom nodes). Two flips along one axis restore the document. Placement, angles, undo steps, auto layout and the "no change" rule stay as V-53 has them, so a flip of a lone image, text or instance is now a change and an undo step. An axis of size 0 keeps its image paints (V53-E3); a text or instance toggles regardless, since it can grow.

**V67-E2 images.** The image is mirrored in the node's box after its scale mode has placed it, in every mode: a tiled image starts from the opposite side. `setImagePaint` keeps the fields, and `setImageFill` keeps them when it replaces an image, so changing the picture of a flipped layer keeps it flipped. `setImageFill` keeps `adjust` the same way ([V-134](viz-v134-image-adjustments-contract.md), S2). Choosing another image for a layer of an instance (V68-C3) keeps them too. The first image chosen for a layer of a mirrored instance is stored without the fields and so shows mirrored with the instance; a pasted image style shows as it was drawn (E6).

**V67-E3 text.** Layout is computed as if unflipped and drawn mirrored in the frame, underline included. An auto-sized text grows away from its drawn anchor: the anchor side of `align` swaps under `flipX`, and the bottom edge stays under `flipY`. Text editing works on the mirrored glyphs: the caret, the selection, the composition underline and a click map through the mirror. Arrow keys keep their logical direction (Left goes to the previous character, which stands to the right in a mirrored text; Up goes to the previous line, which stands below under `flipY`). `align` names the text's own side.

**V67-E4 instances.** The instance's drawn content is its symbol's, scaled to the instance and then mirrored by V-24's rules in the instance's box: children move and mirror, and the symbol's own gradient and image fills and stroke mirror too. Property and text overrides are stored in the symbol's space, unmirrored, and are mirrored with the rest. An auto-layout frame inside the symbol keeps its children in their slots and only their content mirrors, as V53-E5 has it when the symbol itself is flipped, so detaching moves nothing when the symbol's layout is settled at the instance's size (a resized instance can still shift on detach, V-34 section 4.4). Everything that reads an instance's content follows: drawing, hit testing, layer corners, the eyedropper (which now also reads the instance's override of the symbol's own paints instead of the symbol's), both exports, and detaching (by command, by deleting the symbol, on paste), which writes the mirrored nodes into the new frame. Swapping the variant or symbol keeps the fields.

**V67-E5 what does not mirror.** Custom nodes, whose shape lives in an extension's `data`, keep their direction, also inside an instance. Shadow offsets, layout grids and padding keep their values (V53-E4): a shadow of a flipped text falls on the same side as before.

**V67-E6 copied styles (V-54).** A copied style holds the paints as they are drawn, so a flipped image fill stays flipped where it is pasted. Pasting onto a flipped instance stores the override mirrored back, so it shows as copied; whether the instance needs an override at all is decided on the drawn paints, so rounding in the mirror leaves none behind, and an override that already shows the copied paints stays as it is. A gradient of a flipped instance is copied without the colour style it came from, since the mirrored paint is no longer that style's (V39-E4). A text's own `flipX` and `flipY` are not style.

## 3. Controls

**V67-U1.** The V53-U2 note appears only when the selection holds a custom node, at any depth, the symbol of an instance included, and reads "Custom shapes keep their direction.". Buttons, menu items and shortcuts are unchanged.

## 4. Drawing

**V67-R1.** The contracts scene and the renderer do not change. A mirrored image is a `SceneImagePaint.transform`, and a mirrored text a node `transform`, that mirrors; the projector negates `offsetX` of a text's drop and inner shadows under `flipX` and `offsetY` under `flipY`, because the renderer maps them through that transform (E41-S9). A mirrored text is not pixel-snapped (E28-K3 snaps only unrotated, unflipped text), so it can look slightly softer than upright text at 100 %, as rotated text does.

## 5. Out of scope

Mirroring custom nodes, a flip field on other node types, showing the flip state in the property panel or its image thumbnail, flipping only an image inside its shape, and reading the mirror of a text back from an SVG file (V-33 imports it upright).

## 6. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V67-A01 | S1 to S3: read, normalize, reject (type of value, other node types and paints, v7 input, a v7 fragment), round trip and key order, also for an image fill in an instance's `overrides` | Unit tests |
| V67-A02 | E1: each axis, both axes, twice, undo, in a group and a frame, a symbol's content, a resize past the opposite side over several updates and dragged back | Unit tests |
| V67-A03 | E2: the scene transform of each scale mode and axis maps the image's corners to the mirrored places; the fields survive `setImagePaint` and `setImageFill` | Unit tests |
| V67-A04 | E3: the scene transform, shadow offsets, growth anchor per `align` and axis (also rotated), caret, selection and click positions | Unit tests |
| V67-A05 | E4: the expansion at scale 1 and scaled, overrides, reuse and refresh of the cache, fills and stroke of the symbol, hit test, corners, eyedropper, detach equal to the drawn instance, also with an auto-layout frame of uneven padding in the symbol, paste, variant swap | Unit tests |
| V67-A06 | E6, with a gradient whose mirror rounds, and U1 | Unit tests |
| V67-A07 | On the studio page an asymmetric image, a text and an instance, flipped by the buttons, show mirrored pixels on the WebGPU canvas, and the PNG and SVG exports show the same mirror; the drop shadow of the flipped text stays on its side in all three | `pnpm test:v53-flip`, headed Chrome and Edge on the main PC |
| V67-A08 | Clicking into a flipped text and typing edits at the clicked character | The same headed run |
| V67-A09 | The next-host suites m2, m6b, m7, m8, `test:v30-export`, `test:v37-next-host` and `test:v54-copy-style` still pass | Headed on the main PC |
| V67-A10 | A document without the fields serializes byte for byte and projects as before, and a page-root text keeps its exact placement | The existing unit suites, unchanged except where V53-E4 was asserted |

## 7. Record

- Contract review r1, 2026-12-24: NOT READY (an auto-layout frame inside a flipped instance would have moved its children on detach; seven wording and coverage gaps). All findings applied; the auto-layout rule in E4 is 추천안 자동 채택.
- Code review r1, 2026-12-24: READY WITH FOLLOW-UPS, no defect found. All five should-fix items (three test gaps against A05, a doc comment, V39-E6) and the nits are applied.
- Cloud smoke, 2026-12-24 (headless Chromium, SwiftShader): `pnpm test:v53-flip` 5 of 5, pixels and both exports included. It is not the headed evidence of A07 to A09.
- Headed Chrome and Edge on the main PC, 2026-12-24, at 51dec69: 139 of 140. Both browsers passed m2 6/6, m6b 19/19, m7 2/2, m8 18/18, `test:v30-export` 18/18, `test:v37-next-host` 1/1 and `test:v54-copy-style` 1/1; `test:v53-flip` passed 5/5 in Edge and 4/5 in Chrome. The failing V67-A07 read the canvas before the inserted image was decoded; delaying the decode by 5 s reproduces it in the cloud. The test now waits until every layer is on the canvas and passes with the same delay.
- Main PC rerun, 2026-12-24, at cfad371c (synced with V-65): `test:v53-flip` 5/5 in Chrome and in Edge, and V67-A07 repeated 15/15 in each. The other suites were not repeated.
- Sync with V-68, 2026-12-24: review of the merged code READY WITH FOLLOW-UPS (a style pasted back onto its own mirrored instance rounded its gradient), applied. Cloud smoke of the merged revision: `test:v53-flip` 5/5 and `test:v68-instance-image` 1/1. No headed run covers an image override on a mirrored instance; unit tests do.
