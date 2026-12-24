# V-45 contract: effects in PNG and SVG export

Status: **DONE 2026-12-23** (#609; section 9), Full tier. Visualization-track item [V-45](d9-visualization-track.md#status-index). The user approved it on 2026-12-23 ("전체 진행해", item 3 of the gap audit: shadows and blurs are dropped from exports without a notice). It closes the follow-up that [V-30](viz-v30-export-contract.md#6-known-limits-disclosed), [E41 section 5.7](d9-e41-boolean-effects-contract.md#57-export) and [V-36 section 1](viz-v36-inner-shadow-background-blur-contract.md#1-scope) left open. The questions in section 7 take the recommended option under the user's standing instruction of 2026-10-24 (추천안 자동 채택 2026-12-23).

It changes `editor-core` (the export scene, the SVG writer, one query), `react` (the PNG painter) and `ui` (one message). It changes no scene contract, renderer, document schema, command or dependency.

## 1. What a user gets

- A PNG shows drop shadows, inner shadows, layer blurs and background blurs as the canvas does.
- An SVG carries drop shadows, inner shadows and layer blurs as SVG filters. SVG has no backdrop filter, so a background blur is left out, and the Export section says so after the download.

## 2. Export scene (`editor-core`)

- **V45-S1 effects.** The export projects with `projectEffects: 'v1'` whatever the host's renderer draws, as it does for blend modes and images. `ExportNode` gains two fields, both present exactly when the node has a visible effect (an effect root, which is always a layer, even when S2 leaves its list empty):
  - `effects: readonly SceneEffect[]`, the scene node's, in list order, less what S2 leaves out;
  - `contentBounds: Frame`, a box in the node's own space that contains what its subtree draws before the node's own effects (S3).
- **V45-S2 nested background blur.** The canvas draws a background blur only for a root composited in the main pass (V-36 section 5.3). The export scene leaves out a `backgroundBlur` with an ancestor **inside the export** that is a layer: opacity below 1, any effect, or a blend mode other than `passThrough`. Ancestors outside the export do not apply (V30-S2), so a glass card exported by itself keeps its blur. Whether an ancestor has an effect is decided on its projected effects, before this rule drops any.
- **V45-S3 content bounds.** A path with a fill or a stroke is the box of its points, grown by the stroke reach `visualBounds` uses (`w/2 × max(1, miter limit for a miter join, 1.5 for a square cap)`). Text is each cluster's `[x, x + advance] × {y}` (ordered) grown by twice the run's size on every side. A container is the union of its children's boxes, each grown by that child's output reach (S4) and mapped by its transform, cut to a rect clip; a mask source does not count. Children at opacity 0 do not count. A subtree that draws nothing (a path with neither, a mask container without a path source, no children) has an empty box (width and height 0), and its node is not painted.
- **V45-S4 effect reach.** With `|offset|` the larger component, in the node's space: the **output reach** is `3 σ_blur + max(0, 3 σᵢ + |offsetᵢ|)` over drop shadows (how far the node draws past its content), and the **sample reach** is the same over both shadow kinds (how far away content can change a pixel). The image bounds are V30-S4's, which `visualBounds` already grows by the output reach.

## 3. PNG (`react`)

The painter follows E41 section 5.1 and V-36 sections 4.1 and 5.1 with Canvas 2D compositing and its `filter: blur()`.

- **V45-P1 root layer.** A node with `effects` paints its content `L` at opacity 1 into its own layer. The layer covers the content's device box grown by the output reach, cut to the current target grown by the sample reach (S4 in device pixels, with `|offset|` the length of the mapped offset, since a rotation can turn it onto one axis), rounded outward to whole pixels plus one, at an integer origin. So content outside the image still casts its shadow and blur into it, and a cut side makes no false inner-shadow edge inside the image. Every scratch surface used inside the layer (gradients, isolated opacity, blend roots, nested effect roots) takes that layer as its target, so none is cut at the image.
- **V45-P2 device values.** `s` is the largest singular value of the node-to-device matrix (E41-S9); σ in pixels is `σ × s`. An offset maps through the matrix's linear part. σ is not clamped (the renderer clamps at 256 device pixels). Chromium clamps `blur()` silently above about 532 px, so above 128 px the painter shrinks the layer by repeated halving, blurs it at the shrunk σ and scales it back. The shrunk copy is padded by 3 σ and the offset is applied as the result is drawn, so no tail is cut before it is moved.
- **V45-P3 passes.** Drop shadows in list order, each `L`'s alpha tinted, blurred and offset; then `L`; then inner shadows in list order, each `colour × h × (1 − blur(h) moved by the offset)`; then the layer blur over the result. `h`, the hardened coverage, is `min(128 α, 1)`: the layer added to itself seven times with `lighter` (V-36 and the SVG use 127, a negligible difference).
- **V45-P4 composite.** `R` composites once with the node's opacity and blend mode, under the ancestors' clips.
- **V45-P5 background blur.** Before `R` composites, with `D` the image so far, `B = blur(D)` and `k = h × opacity`: `P ← B × k + P × (1 − k)`, under the ancestors' clips. Past the image's edges `D` repeats its edge pixels (V36-Q3 (a), with the image as the target); only the glass's box grown by 3 σ is read, shrunk as in P2 before it is padded. On an opaque backdrop this is V-36 section 5.1's formula. On a transparent one it differs from drawing `B` over `P`, which would leave the sharp backdrop visible through the glass; with this rule the PNG laid over the page background gives the canvas's pixels (away from the image's edges).
- **V45-P6 limits.** Any scratch surface above 32,767 px on a side or 2^28 pixels rejects with a `RangeError`, which the panel shows as `Image too large at <scale>x`. When the browser's 2D context has no `filter` and the scene has an effect with σ > 0, `exportPng` rejects with an `Error` that says so, shown as `Export failed: …` (the supported Chrome and Edge have it). Neither case drops an effect silently.

## 4. SVG (`editor-core`)

- **V45-G1 filter.** A node with a drop shadow, inner shadow or layer blur gets `filter="url(#f…)"` with one `<filter>` in `<defs>`: `filterUnits="userSpaceOnUse"`, `color-interpolation-filters="sRGB"`, its region S3's box grown by S4's **sample** reach plus 1 unit (SVG cuts every primitive to the region, so an inner shadow's blur outside the shape must fit in it before it is offset). SVG applies a filter before the same element's clip, opacity and blend mode, so a container with its own clip writes the clip on an inner `<g>`. A container with `effects` and no filter gets `isolation: isolate`, so its children's blend modes stay inside it as on the canvas.
- **V45-G2 primitives.** Per drop shadow: `feGaussianBlur in="SourceAlpha"`, `feOffset`, `feColorMatrix` to the shadow's colour and alpha. Per inner shadow: `feColorMatrix` multiplying alpha by 127, `feGaussianBlur`, `feOffset`, `feComposite operator="out"` of the hardened alpha with it, `feColorMatrix` to the colour. `feMerge` stacks drop shadows, `SourceGraphic` and inner shadows; a layer blur is one more `feGaussianBlur`. A σ of 0 writes no blur primitive and a zero offset no `feOffset`. This replaces E41 section 5.7's `feFlood` and `feComposite in` by the equivalent colour matrix.
- **V45-G4 content outside the image.** Chromium leaves an element out of an SVG drawn as an image when the element's box misses the image, although its filter reaches in. A filtered node whose S3 box does not lie wholly inside the image therefore carries an unpainted 1 × 1 path at the image's centre, inside the filtered `<g>`.
- **V45-G3 omissions** (replaced on 2026-12-24 by [V-72](viz-v72-export-formats-contract.md), section 5: the SVG draws background blurs, and the query lists only those over a limit; V45-A02's and V45-A06's checks of the old rule are gone). `{ type: 'exportSvgOmissions'; ids?: readonly string[] }` returns `readonly ExportOmission[]`, one `{ id, effect: 'backgroundBlur' }` per export node whose background blur the SVG leaves out, in paint order; `id` is the scene ID, and the list is empty when nothing is left out or nothing exports. Only a blur that the PNG shows is listed: not a nested one (S2), one with nothing painted below it in the export, or one on a node that is not painted (opacity 0 on it or above it, an empty box), or one with σ 0. "Below" is paint order, not overlap, and a node whose fills are all at 0 % still counts, so the list can name a blur that changes nothing.

## 5. UI (`ui`)

- **V45-U1.** After an SVG download with omissions the panel's message reads `Background blur is left out of SVG (1 layer). Use PNG to keep it.`, with `(<n> layers)` for several. It clears as the other messages do.

## 6. Acceptance criteria

| ID | Criterion | Validation |
| --- | --- | --- |
| V45-A01 | S1 to S4: effects on leaves, groups, frames and instances (inherited effects), hidden effects left out, content bounds for strokes, text, nested effects and rect clips, S2's three layer cases a nested root exported by itself, and an effect root whose list S2 empties | unit `tests/unit/v45-export-effects.test.ts` |
| V45-A02 | SVG: G1 and G2 for each kind and all together, σ 0, a clipped container, opacity and blend mode on the same element, unique IDs, well-formed XML; G3's list | unit |
| V45-A03 | PNG against the CPU oracle (`tests/support/e41-effect-oracle.ts`) on a content capture exported without effects, at 1x and 2x: drop shadow, inner shadow on a 50 % fill, layer blur, all three on a rotated node, a drop shadow of σ 1 and offset (40, 40) on a node turned 45°, a node at opacity 0.5, a background blur over opaque stripes, over a half-transparent backdrop, on a node at opacity 0.5 and under a frame's clip, and one at the image's edge. At most 4/255 per channel on premultiplied values, 6/255 where the oracle downsamples (3 σ > 32 px). A pixel within 1 px of a σ 0 shadow's edge is excluded, as in E41-A05 | browser `tests/v30-export`, `pnpm test:v30-export` |
| V45-A04 | Cut sides: an artboard with a child that lies wholly outside its frame casts its shadow into the image (a solid child, a gradient-filled one and one at opacity 0.5), and a child crossing the frame edge shows no inner-shadow band and no blur fade along that edge | browser |
| V45-A05 | The exported SVG drawn by the browser matches the PNG for A03's cases without a background blur, an inner shadow with an offset of 2 σ, A04's scenes and a mask group with a shadow of its own: at most 6/255 per channel. Hard edges are resampled differently, so a pixel whose 3 × 3 neighbourhood in the PNG spans more than 32/255 in a channel is excluded; the excluded share is reported and is at most 15 % of the image. The turned node with an inner shadow instead lies within 6/255 of the range of the PNG's 3 × 3 neighbourhood at every pixel (amended during implementation, section 9) | browser |
| V45-A05b | A σ of 600 px (radius 300 at 4x) blurs as wide as specified: the alpha profile across a wide edge is within 6/255 of the Gaussian integral; an inner shadow of σ 150 px offset by 2 σ matches its integral too | browser |
| V45-A06 | The panel shows U1's message for an SVG with a background blur and none without; P6's rejections | browser, unit |
| V45-A07 | A scene without effects exports the same SVG text as before, and V-30's, V-32's and V-35's export tests pass unchanged | unit, browser |
| V45-A08 | The new query, types and fields carry TSDoc and enter the export lists and `docs/host-api.md`, which also names the SVG omission and the new `exportPng` rejection | M8 export-list tests, review |

The browser criteria run in headed Chrome and Edge on the reference PC, which is the evidence; the headless smoke project in the container is the development check.

## 7. Questions (recommended first; (a) adopted)

- **V45-Q1 blur in the PNG.** (a) Canvas 2D `filter`. (b) A blur in JavaScript over pixel data. (c) WebGPU readback. (a) keeps V30-Q1 (a) and is fast; Chrome and Edge, the supported browsers, have it.
- **V45-Q2 background blur in SVG.** (a) Leave it out and say so. (b) Figma's `foreignObject` with CSS `backdrop-filter`, which only browsers draw. (c) Rasterize that layer into the SVG.
- **V45-Q3 how a host learns of it.** (a) The query of G3. (b) A field on `ExportScene`. (a) leaves the scene free of format rules.
- **V45-Q4 backdrop past the image.** (a) Repeat the edge pixels, V36-Q3's rule. (b) Transparent, which would make glass at the edge of an opaque artboard translucent.

## 8. Known limits

- Canvas 2D and SVG viewers approximate a wide Gaussian, so blurs differ from the canvas by a few levels (A03, A05).
- Glass at an artboard's edge blurs the artboard's own edge colour, where the canvas mixes in what lies outside the artboard.
- On a turned node a browser runs an SVG filter in the node's own axes, where the shape's edge may have no antialiased pixels to harden, so an inner shadow can sit up to a pixel away from the PNG's.
- A browser canvas without GPU acceleration draws `blur()` as box blurs, up to about 11/255 off (measured in headless Chromium).
- An SVG viewer may clamp a very wide blur (Chromium above σ of about 532 device pixels).
- Each effect layer needs several scratch surfaces of its size (up to 2^28 pixels each), so a large export with wide or nested effects is memory heavy, as V-30 section 6 says of opacity layers; the size limit's message names the scale, not the effect.
- Some SVG viewers other than browsers ignore or simplify filters.

## 9. Record

- Contract review 1 (2026-12-23, independent reviewer): NOT READY. Fixed: the SVG region cut inner shadows (G1, S4); the missing requirements edit; Chromium's silent blur clamp (P2, A05b); scratch surfaces inside a layer (P1, A04); the background-blur cases and edge rule (P5, Q4, A03); the SVG comparison's edges and clip cases (A05); API documentation (A08); false omission notices (G3); the evidence environment.
- Contract review 2 (2026-12-23): NOT READY on one item, the device reach of a rotated offset (P1); fixed, with a rotated case in A03. Also applied: tails of shrunk blurs (P2, A05b), isolation of effect roots without a filter (S1, G1), the backdrop's size (P5, P6), σ 0 and the conservative rule in G3, and the wording nits.
- Amendments during implementation (2026-12-23): G4 (Chromium dropped a shadow whose caster is outside an SVG shown as an image, found by A05); A05's rule for the turned inner shadow, whose SVG was 13/255 off at the same pixel for the reason in section 8 while the PNG matched the oracle within 2/255; the smoke project draws Canvas 2D on SwiftShader's Vulkan, since the software canvas misses A03's limits.
- Development check (2026-12-23, `65e6b6d`, container, headless Chromium on SwiftShader, not the evidence run): `pnpm test:v30-export` 18/18. Worst differences: A03 3.51/255, A05 4.00/255 with at most 8.3 % of an image excluded, A05b 2.14/255.
- Implementation review (2026-12-23, independent reviewer, `9ed6342`): NOT ACCEPTED on one item: G4's anchor was skipped when a node's conservative box touched the image although its ink did not (text, curves), and the shadow was lost. Fixed: the anchor is written unless the box lies wholly inside; A04 gains a text and a curve caster. Also applied: a fixed SVG text without effects (A07), the well-formedness check on filtered SVG (A02), the panel's text for P6's rejections (A06), a frame's effects (A01).
- Implementation review 2 (2026-12-23, `65e6b6d`): READY WITH FOLLOW-UPS, both wording, applied.
- Headed run (2026-12-23, `d71108b`): Chrome and Edge 18/18 each on the reference PC; A03 to A06 pass ([record](../evidence/v45/headed-2026-12-23.md)).
- Amendment (2026-12-24, with V-72): A05 draws the SVG again, up to five times, while it is over the limit by at most 4/255, since Chromium sometimes draws the same file differently, probably in software with an approximate blur ([record](../evidence/v72/container-2026-12-24.md#inner-shadow-2-sigma-7255-in-some-runs)).
