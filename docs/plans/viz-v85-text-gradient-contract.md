# V-85 contract: gradient fills on text

Status: ADOPTED 2026-12-24 (r2; reviews in section 11). Full tier (one widened document field of schema v8, one widened `contracts` type, user-visible behaviour). Visualization-track item [V-85](d9-visualization-track.md#status-index); it touches the rendering track's glyph pipeline, so the review covers both tracks. The user asked on 2026-12-24 to keep starting new work and to go with the recommended options ("추천사항으로 진행하고 … 새로운 일을 계속 진행해"); the coordinator picked the item under that request. The questions in section 8 take the recommended option (추천안 자동 채택 2026-12-24).

A shape can be filled with a linear or radial gradient (E23, M4). A text takes only a solid colour per run. This item lets a text run take the same gradients.

## 1. What a user can do

- Choose Solid, Linear or Radial as the type of a text's colour in the Text section, for the whole text or for the letters selected in it, and edit the stops, the angle and the spread as for a shape.
- The gradient runs across the whole text box, not across each letter or line: two words with the same gradient show two parts of one gradient. It stretches with the box.
- Underline, strikethrough and list bullets take the gradient of their text.
- Colour styles that hold a gradient can be applied to text.
- It is saved, copied, undone, drawn on the canvas and kept by PNG, JPEG, PDF and SVG export and by SVG import.

## 2. Document (`model`, schema v8)

**V85-S1 field.** `TextRun.color` is a `Paint` (M4-S1): a colour as today, or a `Gradient` with every M4-S2 rule. An image paint is refused. A value with a `kind` key is judged by M4-S2 at its paths, any other as a colour at today's paths. The key keeps its name and place, as a stroke's `color` did when M4 widened it. A gradient is in the unit box of its *node's* frame, whichever run holds it.

**V85-S2 versions.** A gradient is read only at v8, wherever runs are (nodes, text overrides, fragments). Below v8 it is `document.invalid-field` at the run's `/color/r`, the first missing key, as a colour without `r` is today. (An older *fragment* with a gradient that is also malformed reports the v8 path, since fragments are judged at v8 first.) No existing document changes bytes.

**V85-S3 equality.** `sameTextStyle` compares the colour with `samePaint` (V39-S5), so adjacent runs with equal gradients merge as equal colours do.

**V85-S4 bindings.** The `text` binding key takes a colour style with any paint. V39-S4's limit to solid styles, its `binding-type` failure for `text` and `updateColorStyle`'s refusal to turn a style with text users into a gradient are lifted.

## 3. Scene (`contracts`, projector)

**V85-P1.** `SceneTextRun.color` is `SceneColor | SceneGradient`, E23's gradient in node-local space. An image paint there is `invalid-value`. A gradient's own checks, its equality and its support gate are E23-S2's and S3's: `invalid-value` for a malformed one, and `unsupported-feature` under `paints: 'solid'` or with more than 16 stops.

**V85-P2.** The projector composes a run's gradient into the node's frame with M4-P1's `composePaint` (an axis of size 0 counts as 1). The scene runs of one node run, and its list markers, share one composed object. A flipped text (V67-S1) mirrors its gradient with its glyphs, since the flip is the scene transform.

## 4. Drawing (`renderer-core`, `renderer-webgpu`)

**V85-R1 records.** Under `planTextFrame`, each distinct gradient of a drawn leaf becomes one record of 6 instance slots (24 `vec4f`, 384 bytes) in the text instance buffer, before the instances: header (kind, with the codes of [V133-K2](viz-v133-angular-diamond-gradients-contract.md), spread, stop count), the affine from target pixels to gradient space, 16 offsets, 16 premultiplied colours. Offsets, colours and the affine are built by E23-U2's `buildGradientRecord`, with the leaf's device map as the world. Distinct is by value within a leaf. A gradient of a run that draws nothing adds no record.

**V85-R2 instances.** An instance (glyph or bar) of a gradient run has 4 added to its mode, and its colour lanes are `(slot, opacity, 0, 0)`: the record's first instance slot and the node's opacity. Draw ranges never cover a record. A gradient whose affine is not finite in binary32 draws nothing, as E23-K8. Solid runs keep their bytes, and a frame without a gradient text has the same instance buffer as today.

**V85-R3 shader.** The text module (`e28-text-v2`; `e28-text-v3` since [V-133](viz-v133-angular-diamond-gradients-contract.md), which adds two kinds) takes, for such an instance, E23-K1 to K3's value at the pixel centre, times the opacity and the coverage. The pixel position is the module's `input.position.xy`, so the clip, layer and shifted variants need no change. The solid branch computes what it does today.

**V85-R4 no new pipeline.** No pipeline, bind group layout or binding is added, so V-71's slower reopening (its K3c) cannot return through the pipeline count. The four text modules grow by the gradient function.

## 5. Editor (`editor-core`)

**V85-E1.** Every command and option that takes a run colour (`setText`, `setTextStyle`, `setTextToolStyle`, `EditorOptions.textStyle`, `createText`, `setInstanceText`) takes a `Paint`, judged by the model at the paths it uses today. Text typed at a caret takes the gradient of the text before it.

**V85-E2 copy style (V-54).** Text to shape gives the shape the gradient. Shape to text gives the text the topmost visible fill when it is a colour or gradient, the fill's opacity multiplied into every stop's alpha; an image fill gives none, as today. Paints are copied as drawn (V67-E6), so the gradient of a flipped text is mirrored on copy, and mirrored back when pasted onto a flipped text. Bindings follow:

- a copy whose paint was mirrored carries no `text` binding, since the style holds the unmirrored paint;
- onto a flipped text, a copied binding stays only when the stored paint equals its style (V39-E4 decides);
- a flipped text that already draws the copied gradient in every run keeps its colours and its binding, so mirroring twice never rounds them.

**V85-E3 eyedropper.** Over a text, `sampleColor` returns the first run's paint at the point (V39-E6), mirrored point included for a flipped text. A pick writes a solid colour.

**V85-E4 SVG export.** A gradient run writes one `<linearGradient>` or `<radialGradient>` in `userSpaceOnUse`, as a shape's fill does, shared by the runs and bars that share a composed object. PNG and JPEG paint the gradient through the glyphs as a mask, consecutive runs of one gradient together. PDF text is already a picture (V-72).

**V85-E5 SVG import (amends V33-M6).** A `<text>` or `<tspan>` whose fill is a gradient keeps it instead of taking its first stop. `userSpaceOnUse` maps through the text's transform into the unit box of the imported frame; `objectBoundingBox` maps to that box itself. A gradient that a shape would turn into its last stop's colour (V33-M4) does so here. The conversion needs the measured frame, so it runs after the measure, and runs that become equal are merged again. The imported fragment names schema 8, since its runs may hold v8 fields; its shapes keep the one `fill` that v8 still reads (V35-S2). This also repairs a defect found while writing this contract: since V-70, pasting an SVG with bold, italic, underlined or struck-through text fails with `document.invalid-field`, because the fragment names schema 7.

## 6. Panel (`ui`)

**V85-U1.** The Text section has a `Text type` choice of Solid, Linear and Radial (since 2026-12-27 also Angular and Diamond, [V-133](viz-v133-angular-diamond-gradients-contract.md), P1) beside the weight, with the Style menu after it. Under them, Solid shows today's field, picker and swatches. A gradient shows the stop, angle and spread controls of the appearance panel, labelled `Text stop 1 colour` and so on, in place of them. Runs of different types show the choice as mixed and no colour field; choosing a type writes it to all. A change of type converts as the Fill row's does (`paintForKind`), starting from the first run's paint, so other runs of the range take that one. Gradients with different stop counts show no stop rows, as there. A text bound to a style shows the style's chip in place of the paint's controls, as today, and the choice detaches it as any edit does.

**V85-U2.** The new controls act on the text edit selection, else the whole text, keep that selection while focused (the Style button too, since Tab crosses it; opening its menu, which binds whole nodes, ends the text edit as today), and are disabled where the colour field is (M8-R4, M8-Q9). Several selected texts stay read-only here, as today. The solid colour picker commits to the range it was opened on, as today; the stop rows have text fields only.

**V85-U3.** The Style menu for text lists gradient styles too, and "Create style" there saves the text's gradient.

**V85-U4.** The studio's automatic black or white text colour (V-25) leaves a gradient tool style alone.

## 7. Acceptance criteria

- **V85-A1** S1 to S4: round trip and key order of a gradient run in a node and an override; image paint and each malformed gradient refused at its path; refusal below v8 in documents and fragments; merging of equal gradients; bind, resync, detach and `updateColorStyle` between solid and gradient with text users; unchanged bytes of solid documents.
- **V85-A2** P1, P2: validation, equality, the support gate; composed transform for auto and fixed boxes, a zero-size axis, markers and bars, a flipped text, an instance scaled and with a text override.
- **V85-A3** R1, R2 as unit tests: record bytes and slots, deduplication, two leaves, snapped and general instances, bars, a culled run, opacity, every gradient instance's slot pointing at a record, a non-finite affine, the repeated frame; a solid scene's instances equal to those of the base commit.
- **V85-A4** R3 on SwiftShader and in headed Chrome and Edge: for linear and radial with each spread, straight and rotated, zoomed, inside a clip and inside an opacity layer, every fully covered pixel (bars, and glyph interiors) is within 3/255 of a binary64 oracle of E23-K1 to K3.
- **V85-A5** E1 to E5: commands and error paths; typing after a gradient; every copy-style pair including flips, bound paints and a text pasted onto itself; sampling; SVG text; import of both units, `gradientTransform`, `tspan` fills and the export's own output; runs that become equal after conversion; pasting an SVG that holds bold text, gradient text and shapes together.
- **V85-A6** U1 to U4: panel states and commands for solid, linear, radial, mixed, a text selection, a caret, a bound text and several texts.
- **V85-A7** headed, main PC, Chrome and Edge, through the coordinator: in the studio, a gradient by panel on a whole text and on a selected word, reload, undo; canvas pixels against the oracle; PNG and SVG export against each other in the V-30 export comparison with its limits. The v39, v49, v54, v70, v77, m6b, m6c, m8, v30 and v33 specs and the E28 GPU spec still pass.
- **V85-A8** first drawing on the main PC (`tooling/measure-first-draw.mjs`, branch and base alternating, five runs per side and browser after one discarded warm-up): the number of pipelines is unchanged, and the median first draw is at most 100 ms slower than the base, both in a new profile and reopened. If it is slower, the gradient text gets its own variants, created on demand as V71-K3c, before the merge.

## 8. Questions (adopted as recommended, 2026-12-24)

- **V85-Q1 storage.** (a) `color` widens to a paint (recommended: per run, as Figma's text ranges and as a stroke's `color`). (b) A gradient for the whole node beside the run colours, which needs a rule for which one wins.
- **V85-Q2 extent.** (a) The node's box (recommended: as Figma, and one gradient flows over lines and runs). (b) Each run's or line's own box.
- **V85-Q3 pipeline.** (a) The gradient inside the text module, records in the instance buffer (recommended: no new pipeline, no exception to the rule that a frame creates none). (b) New `+paint` text variants, made on demand.
- **V85-Q4 styles.** (a) Gradient styles apply to text (recommended: the reason for the old limit is gone). (b) Keep the limit.
- **V85-Q5 scope.** (a) One paint per run, solid or gradient (recommended). (b) Images and several fills on text too. (a) leaves them to the backlog.

## 9. Limits and backlog

- An automatic text box grows while typing, so its gradient stretches with it.
- The box is the text's frame: glyphs that reach outside it (a tight line height, an italic overhang) take the colour the spread gives there.
- Emoji are drawn as silhouettes on the canvas (E28), in the gradient as in a colour; PNG export draws them in their own colours for a solid text and as gradient silhouettes for a gradient one.
- An imported `objectBoundingBox` gradient uses the imported frame, whose height is the line height, not the browser's glyph boxes; its colours can shift slightly.
- Overlapping translucent glyphs and bars blend twice on the canvas and once in PNG export.
- Gradient handles on the canvas, image fills and several fills on text are backlog.
- A build from before this change refuses a document that uses the field, which the v8 rule accepts.

## 10. Amended documents and units

One pull request holds this contract and the implementation, to save a merge turn. It amends M4-S1's note that text runs keep `Color`, M6a's solid text colour (M6a-S3, M6a-Q9), V39-S4, E3 and E6 (the `text` rows), V33-M6, V54's `text` rules, V67-E6, E28-S1 and its section 4; each contract gets a pointer here. `requirements.md` gains gradient text as a new requirement, and `host-api.md` changes with the code. V-81 (reusable text styles) holds no colour, so neither depends on the other; the second to merge syncs.

## 11. Record

- Contract review r1 (2026-12-24, independent reviewer): READY WITH FOLLOW-UPS, no blocking finding, six should-fix and six nits, all applied in r2. One was settled differently from the proposal: today's error paths of a malformed colour stay, and only a value with `kind` is judged as a gradient.
- Implementation review r1 (2026-12-24, independent reviewer): NOT READY. Its blocking finding is fixed: Tab from the type to the colour crossed the Style button, which ended the text edit (V85-U2). Also fixed: a solid colour pasted onto a flipped text of the same colour lost its binding (V85-E2 now says "gradient"), and tests that section 7 named but nobody had written, among them gradient text in the SVG against the PNG export. A7's "reload" is the document loaded again in the page; storage writes the same serialized document, whose round trip A1 covers.
- Implementation review r2 (2026-12-24, at 44fe7c5): READY WITH FOLLOW-UPS, applied: the SVG comparison now draws letters large enough to have an inside, the radial one included.
- Limit: removing a stop with the keyboard leaves the focus on no control, as for a shape's gradient. Fixed by [V-91](viz-v91-gradient-handles-contract.md), which also puts the gradient's handles on the canvas.
- Cloud and main PC results: [V-85 record](../evidence/v85/record.md).
- Syncs with V-81 (#652) and V-86 (#653), 2026-12-24: a text keeps its text style beside a gradient, through copy style and in instances (unit tests). Independent review of both merges at 4635b508: READY WITH FOLLOW-UPS, no code finding; the documents and the tests it asked for are added.
- Main PC, 2026-12-24 at 4467ca6d: A7 and A4 382 of 382 in Chrome and Edge; A8 within its limit (reopened about 50 ms slower), so no pipelines on demand.
