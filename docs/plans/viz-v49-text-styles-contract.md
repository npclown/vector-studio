# V-49 contract: bold, italic and underline text

Status: APPROVED 2026-12-23 (r3; reviews in section 10), Full tier (optional run fields of schema v8, optional fields of three `contracts` types, an editor command and key bindings, product behavior). Visualization-track item [V-49](d9-visualization-track.md#status-index); it touches the rendering track's glyph atlas, so the review covers both tracks. Requested by the user on 2026-12-23 ("전체 진행해", to a list that names "글자 굵게·기울임·밑줄" and says it needs a document format change). It lifts the deferral recorded as M6-Q11 (a) in the [M6 text plan](mvp-m6-text-plan.md#12-open-questions). Questions V49-Q1 to Q6 (section 7) take the recommended option under the user's standing rule of 2026-10-24 (추천안 자동 채택).

Amended 2026-12-24 by [V-70](viz-v70-text-formatting-contract.md): `weight` replaces `bold` in the document, the layout, the scene and the commands (S1, S2, L1, L2, R1, R3, E1, E2), a run may be struck through, and SVG keeps numeric weights (E4).

## 1. What a user can do

- Select text (or whole text nodes) and press Ctrl/Cmd+B, I or U, or the B, I and U buttons in the Text section, to turn the style on or off. When the selection is mixed, the first press turns the style on everywhere.
- With only a caret, the same keys and buttons set the style of the next typed text.
- The styles are saved, copied, undone, used by symbol overrides, drawn on the canvas and kept by PNG and SVG export. SVG import reads them.

## 2. Document (`model`, schema v8)

**V49-S1 fields.** A v8 `TextRun` may carry `bold`, `italic` and `underline`, each a boolean, in that order after `color`. Absent means false. A `false` value is accepted on input and dropped, so a stored or serialized run holds a key only when it is `true`; every existing document keeps its bytes. Any other value is `document.invalid-field` at `/nodes/<id>/runs/<k>/<field>`.

**V49-S2 run equality.** Two runs have the same style when `family`, `size`, `color` and the three flags are equal (absent equals false). M6a-S2's canonical form, the edit helpers, the binding recolour, SVG import and the override comparison all use one exported model function, `sameTextStyle`.

**V49-S3 versions.** The keys are read only at v8 (nodes, `textOverrides`, V-37 overrides and fragments). A v4 to v7 input that carries one fails at the run's unknown key, as before. This follows the [v8 rule](viz-schema-v8.md); no version bump.

## 3. Layout and drawing (`contracts`, `text-dom`, `renderer-*`)

**V49-L1 layout request.** `TextLayoutRun` gains optional `bold` and `italic`, present only when true. Underline does not affect layout and is not in the request. `text-dom` sets `font-weight: 700` and `font-style: italic` on the run spans only when the flag is set, so the declarations of plain text do not change; the ascent key includes both flags. `ReferenceStyle` takes the same two flags. `portVersion` stays 0: a port that ignores the fields lays bold text out as regular, which is a valid degraded result. text-dom rejects a non-boolean flag in a request or a `registerFont` call with `TypeError`, as its other checks do.

**V49-L2 faces.** The browser matches the face: the family's bold or italic face if there is one, else a synthesized one (`font-synthesis` at its initial value, in both the DOM and the canvas). `registerFont` gains optional `bold` and `italic`, passed as the `FontFace` descriptors `weight: '700'` and `style: 'italic'`, so a host can register a family's real faces.

**V49-R1 scene run.** `SceneTextRun` gains optional `bold: true`, `italic: true` and `underline: { x, width }`. `x` and `width` (finite, `width > 0`) are node-local; the bar's top is the run's baseline (`clusters[0].y`) plus `SCENE_TEXT_UNDERLINE_OFFSET` = 0.08 × `size`, and its height is `SCENE_TEXT_UNDERLINE_THICKNESS` = 0.06 × `size`. An underline on a run with no cluster is invalid. Scene equality compares all three, and the text bound (E28-K9) includes the bar.

**V49-R2 projector.** A scene run is already one style run on one line. Its underline spans from the least to the greatest of `x` and `x + advance` over its clusters (so a cut long grapheme and negative letter spacing are covered, as M6b section 4.3 does for selections), cut at the line's content end (`left + width`), so trailing spaces are not underlined and the bar never leaves the box of an auto-width node. An empty span gives no underline.

**V49-R3 raster.** `GlyphRasterRequest` gains optional `bold` and `italic`, present only when true. The canvas port puts `italic` and `bold` before the size in `ctx.font`. The atlas key and fallback base key include both flags, so a regular bitmap never stands in for a bold one.

**V49-R4 underline drawing.** The atlas plan emits one extra instance per visible underline, before the run's glyphs (CSS paints an underline under the text), in the run's premultiplied colour, through the existing text pipeline as a third mode, "solid" (mode lane 2), which reads no texel. With `o` the device image of the bar's top-left corner, `X` and `Y` the device images of its width and height vectors:

- *Snapped* (E28-K3's uniform map at a size within the raster cap): the left and right ends are `roundHalfUp` of the device ends, the top is the glyphs' snapped baseline plus `max(1, roundHalfUp(offset))` and the height `max(1, roundHalfUp(thickness))`, all in device px. Ends that round to the same pixel draw nothing, so adjacent runs never overlap.
- *General*: `o`, `X` and `Y` as mapped.
- *Record*: the quad is outset by 1 device px along each axis. Lanes 0 to 5 hold the outset origin and axes, 6 and 7 are 0, 8 and 9 the outset lengths `|X| + 2` and `|Y| + 2`, 10 the page, 11 the mode 2, 12 to 15 the colour.
- *Coverage*: with `p` the interpolated position in the outset quad (0 to lanes 8 and 9), `cov(p.x, 1, |X| + 1) · cov(p.y, 1, |Y| + 1)`, where `cov(p, lo, hi) = clamp(min(p + 0.5, hi) − max(p − 0.5, lo), 0, 1)`. This is the exact box filter for an axis-aligned bar, thinner than a pixel included, and an approximation under rotation and shear. The outset makes every pixel with coverage lie inside the quad, so 1x and 4x targets agree (E28-K8).

A bar whose run is below 0.5 device px, or outside the target, is not emitted (as glyphs are). Solid instances use page 0 of the frame, cost no raster call or atlas space, and are skipped when the frame holds no page. Clips, layers, opacity and effects apply as for glyphs, since they share the draw.

## 4. Editor (`editor-core`)

**V49-E1 style commands.** `setTextStyle`, `setTextToolStyle`, `EditorOptions.textStyle` and `createText` runs accept the three optional flags; `false` clears one. `setText` gains an optional `style`, a partial style with exactly `setTextStyle`'s checks (`{}` is `editor.invalid-command` at `/style`, and the 0.5 size floor applies), applied over the inserted text only; with an empty `text` it is checked and otherwise ignored. Every place that builds a run from a style carries the flags: the pending layout request, the first text and first composition on a pending node, a plain-text paste, and `checkTextStyle`.

**V49-E2 `toggleTextStyle { key }`.** `key` is `bold`, `italic` or `underline` (else `editor.invalid-command` at `/key`).
1. In text edit mode with a non-empty selection: the flag is set over the selection when any character lacks it, else cleared. One undo step; the selection stays.
2. With a caret: the flag of the *typing style* flips against the style the next character would have. The typing style is session state, `textEdit.typing?: { bold?: boolean; italic?: boolean; underline?: boolean }`, holding only the flags that differ from the style before the caret (an explicit `false` clears an inherited flag) and absent when none does; no step. The next insertion, and every replace of the next composition, passes it as `setText`'s `style`. It is dropped when the caret or selection changes, text is inserted or edit mode ends; a document change at an unmoved caret removes the flags that no longer differ; a composition cancelled with nothing inserted gives it back. Setting it breaks the undo merge (M6b section 8.2).
3. On a pending node: the pending style's flag flips. The text tool style does not change. The frame keeps its height, which depends only on size and line height.
4. During a composition: the composition commits first, as for every command (M6b section 7.3), then 1 or 2 applies.
5. Outside edit mode: over the whole text of every selected text node that is not locked by itself or an ancestor, set when any run lacks the flag, else cleared, as one undo step. Without one, a no-op.

**V49-E3 keys.** `toggleTextStyle` is a built-in action with `args: { key }`, bound to `Mod+B`, `Mod+I` and `Mod+U`. In edit mode M6b section 5.1 gains a rule before rule 1: a chord bound to this action runs it and is consumed, also while composing, so Ctrl+U never reaches the browser. A chord that types a character (a bare or Shift key, or AltGr) stays with rules 1 and 2, so a letter bound to the action still types in edit mode. In and outside edit mode, a key repeat is consumed and does nothing. Hosts can rebind it.

**V49-E4 export and import.** SVG export writes `font-weight="bold"` and `font-style="italic"` on the run's `<text>`, and the underline as a `<rect>` of V49-R1's geometry before it; PNG export draws the same. SVG import (amends V33-M6) maps `font-weight` `bold`, `bolder` or a number of 600 and above to bold, and `font-style` `italic` or `oblique` to italic, from the nearest declaration. `text-decoration` propagates: `underline` on the element or any ancestor underlines, and a descendant's `none` does not remove it (CSS). `skipped` still reports a numeric weight other than 400 and 700, `lighter`, and any other decoration, also next to `underline`. `text-decoration-line`, when declared, stands for the same element's `text-decoration`; the shorthand's initial values change nothing. `SvgTextRun` carries `bold` and `italic`, so the imported box is measured in the right face.

## 5. Panel (`ui`)

**V49-U1.** The Text section gains three toggle buttons, `Bold`, `Italic` and `Underline` (`aria-pressed` `true`, `false` or `mixed`; test IDs `text-bold`, `text-italic`, `text-underline`), each running `toggleTextStyle`. They show the style of the selected text, at a caret the typing style, and on a pending node the pending style, and stay enabled there. A pending node is not selected, so the panel then shows a Text section with these three buttons alone. Pressing one keeps focus and the text selection on the canvas; from a focused panel field it takes the focus, so the field commits first.

## 6. Acceptance criteria

- **V49-A1** S1 to S3: round trip, key order, omission of `false`, bad values, v7 rejection, unchanged bytes for existing fixtures, canonical merge and split by each flag, overrides and clipboard.
- **V49-A2** L1, L2: request flags and cache keys, span declarations with plain text unchanged, distinct ascents, `registerFont` descriptors.
- **V49-A3** R1 to R3: scene validation, equality and bounds; projected underline spans (two lines, trailing space, mixed runs); a cut long grapheme, negative letter spacing; atlas keys separate the four faces (the E28 test oracle's request keys include the flags); canvas `font` strings.
- **V49-A4** R4: instance records in snapped and general mode against the section 3 formula, its coverage at expected values (drawn through the real shader at 1x and 4x in the V49-A7 spec), order before glyphs, no port call, page rule, frame repeat; the WGSL compiles in all four variants.
- **V49-A5** E1 to E3: every E2 branch, undo steps, merge break, Korean composition with a typing style, locked nodes, keys inside and outside edit mode.
- **V49-A6** E4 and U1: SVG strings, import mapping and `skipped`, the panel's states and commands.
- **V49-A7** headed, main PC (Chrome and Edge, through the coordinator): in the studio, type text, apply each style by key and button, and check captured canvas pixels (bold adds ink, italic changes it, the underline is a full-coverage bar at the expected rows and ends, on the canvas and in the export); existing `test:m6c-next-host`, `test:m6b-next-host`, `test:m8-next-host` and the E28 GPU spec still pass.

## 7. Questions (adopted as recommended, 2026-12-23)

- **V49-Q1 weight.** (a) A `bold` flag (recommended: it is what was asked). (b) A numeric weight 100 to 900. Adopted (a); a later `weight` field could replace the flag by a migration.
- **V49-Q2 storage.** (a) Optional keys kept only when true (recommended: no existing document changes). (b) Three required booleans. Adopted (a).
- **V49-Q3 missing faces.** (a) Browser synthesis (recommended: Korean fonts have no italic face). (b) Refuse the style. Adopted (a).
- **V49-Q4 underline metrics.** (a) Fixed fractions of the size (recommended: the DOM, GPU, SVG and PNG agree, and layout exposes no font metrics). (b) The font's own metrics. Adopted (a).
- **V49-Q5 caret.** (a) A typing style (recommended: the usual behavior of text editors). (b) Disabled at a caret, as the family and size fields are (M8-Q9). Adopted (a) for the three flags only.
- **V49-Q6 SVG underline.** (a) A `<rect>` (recommended: per-cluster `x` positions break `text-decoration` into gaps under letter spacing). (b) `text-decoration`. Adopted (a).

## 8. Disclosures

- An underline does not skip descenders, and trailing spaces are not underlined.
- An underlined text exported to SVG and imported again comes back as a text node and separate bars.
- Underlines of adjacent runs of different sizes sit at different heights.
- A build from before this change rejects a document that uses a flag. No build has been released.
- Strikethrough, other weights and underline styles are not included.
- After a button pressed from a panel field, the focus is on that button until the canvas is pressed, so keys do not reach the text. Lifted in the studio by [V-57](viz-v57-canvas-focus-contract.md) (2026-12-23).
- A host gesture that restyles the text at the caret and is then cancelled can drop the typing style.
- A scene whose only text is underlined no-break spaces has no atlas page, so its bar is missing on the canvas but present in exports.
- With an opacity below 1, a descender that crosses the bar is blended twice on the canvas.
- Style keys during a real Korean IME composition are covered by scripted events only (M6c-Q8 (c)).

## 9. Amended documents

This contract owns the changes it makes to: M6a (S2, L1, section 6.1), M6b (S1, S2, 5.1, 7.3), E28 (S1, K9, K10, the raster port and the text shader), M8-Q9, V30-S5 and V33-M6. `requirements.md` (Text) and `host-api.md` are updated with the code, and E28, M6a, M6b and M8 carry a pointer here.

## 10. Record

- Contract review r1 (2026-12-23): NOT READY, two blocking findings (underline span; general-mode geometry undefined), eight should-fix and five nits; all applied in r2.
- Contract and implementation review r2 (2026-12-23, commit 5cb7b0f): NOT READY, one blocking finding (no buttons on a pending node), four should-fix (missing named tests, key repeat outside edit mode, stale typing flags, a loose underline check in the headed spec) and five nits; all applied in r3.
- Review r3 (2026-12-23, commit 62a3b79): READY WITH FOLLOW-UPS, no blocking finding; the missing field-commit test and the key, import and status nits are applied, and the two focus and gesture cases are disclosed in section 8.
- V49-A7 headed run (2026-12-23, main PC, Chrome and Edge, no product failure). Per browser: `test:v49-text-styles` 5/5 at 62a3b79 and 6/6 at 44982e6; `test:m6b-next-host` 19/19 at both; at 62a3b79 `test:m6c-next-host` 54/54, `test:m8-next-host` 18/18 and the E28 GPU spec 14/14. The commits between differ only in SVG import, the routing of a rebound style key, tests and this contract. A first `m6b` run at 44982e6 failed because `M8_N3_BASELINE` was not set and passed with it.
- Ink of "HHHH" at 60 px (canvas / export, the same in both browsers): plain 2379.2 / 2379.2, bold 3439.6 / 3439.6, italic 2407.1 / 2402.8, underline 3071.2 / 3003.3. The bar starts at 62, runs from 0 to 173, and is 4 full rows on the canvas and 3 in the export, which does not snap to pixels.
