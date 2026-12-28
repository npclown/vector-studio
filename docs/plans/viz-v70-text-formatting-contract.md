# V-70 contract: strikethrough, font weights, vertical alignment and bullet lists

Status: APPROVED 2026-12-24 (r3; reviews in section 11), IMPLEMENTED 2026-12-24 (#639, #643), amended by [V-115](viz-v115-text-case-spacing-contract.md) (V115-L3: the space between paragraphs is a step between V70-L3 and L4; V115-T1 to T5: a truncated text has a cut and a whole layout, and its ellipsis is held beside the layout as markers are), Full tier (optional fields of schema v8 and one replaced field, optional fields of three `contracts` types, commands and key bindings, product behavior). Visualization-track item [V-70](d9-visualization-track.md#status-index); it touches the rendering track's glyph atlas, so the review covers both tracks. Requested by the user on 2026-12-24 ("빠진 기능들도 남은 불편들을 해결하고 동시에 가능하면 동시에 작업해", to a list whose feature 4 is "취소선, 다양한 굵기, 세로 정렬, 글머리 목록"). It follows [V-49](viz-v49-text-styles-contract.md) and lifts the deferrals of font weight, vertical alignment and lists in the [M6 text plan](mvp-m6-text-plan.md). Questions V70-Q1 to Q7 (section 8) take the recommended option under the user's standing rule of 2026-10-24 (추천안 자동 채택). [V-112](viz-v112-list-levels-contract.md) amends the lists (S4, L3, R3, E4, E5, E7, U1) with numbers and levels.

Amended 2026-12-28 by [V-147](viz-v147-variables-sizes-text-contract.md), unit U2: words that a variable writes carry the lists by S5, as a text override does, not by E6.

Parallel items of the same list, in their own threads: V-67 (flip image, text and instance content) changes the document first, then this item, then V-71 (stroke position). Implementation starts after V-67's change has merged. V-62 (property panel) and V-69 (font picker) change the same Text section, so section 6 names controls, not their place.

## 1. What a user can do

- Strike text through with a button or Ctrl/Cmd+Shift+X, exactly where bold, italic and underline work today.
- Choose one of nine weights, Thin (100) to Black (900). Ctrl/Cmd+B still switches between bold and regular.
- Place the text of a fixed-size box at its top, middle or bottom.
- Turn paragraphs into a bullet list and back with a button or Ctrl/Cmd+Shift+8. Wrapped lines hang under the text, Enter continues the list, Enter on an empty item and Backspace at the start of an item end it.
- All four are saved, copied, undone, drawn on the canvas and kept by PNG and SVG export.

## 2. Document (`model`, schema v8)

**V70-S1 strikethrough.** `TextFlags` gains `strikethrough`, after `underline` in key order, with every rule of V49-S1.

**V70-S2 weight.** `TextRun` gains optional `weight`, one of 100, 200, …, 900, in the key place of `bold` (after `color`); absent means 400, and an input 400 is dropped. It **replaces** `bold`, the exception the [v8 rule](viz-schema-v8.md) allows: until release an input run may still carry `bold`, `true` reading as `weight: 700` and `false` dropped. A run with both keys, whatever their values, is `document.invalid-field` at `/bold`; any other weight is invalid at `/weight`. Nothing writes `bold`. Only runs that were bold change bytes. V49-S2's `sameTextStyle` compares `weight` and the flags.

**V70-S3 vertical alignment.** A text node gains optional `verticalAlign`, `middle` or `bottom`, after `lineHeight` and any key V-67 adds. Absent means top; an input `top` is accepted and dropped.

**V70-S4 paragraphs.** The paragraphs of a node are its text split at LF, so there is always one more than there are LFs. A text node gains optional `paragraphs`, after `verticalAlign`: one object per paragraph, `{}` or `{ "list": "bullet" }`. It is stored only when some paragraph has a list. An input array without any is dropped after validation. A wrong length or non-array is `document.invalid-field` at `/paragraphs`, a wrong entry at `/paragraphs/<k>` and a wrong value at `/paragraphs/<k>/list`.

**V70-S5 overrides.** `TextOverride` does not change. The lists of an overridden text follow the source, as its alignment does: paragraph `k` of the override takes the source's paragraph `min(k, last)`.

**V70-S6 versions.** The keys are read only at v8 (documents, fragments, overrides), as V49-S3.

## 3. Layout

**V70-L1 weight.** In `contracts`, `TextLayoutRun`, `GlyphRasterRequest` and `SceneTextRun` replace `bold?: true` by `weight?: TextWeight`, one of the nine weights but 400, present only when it is not 400. A request with any other value, an explicit 400 included, is a `TypeError` in `text-dom`, and such a scene run is rejected as an invalid `bold` is today. `RunStyle` and `ReferenceStyle` in `text-dom` change the same way. `text-dom` declares `font-weight: <n>` only then; the canvas raster port and PNG export put the number before the size in `ctx.font`. The ascent, atlas, fallback and copy-style layout keys hold the number. `registerFont` replaces `bold` by `weight?: number | readonly [number, number]`, a face's weight or a variable font's range, each an integer from 1 to 1000 with the first not above the second (else `TypeError`), passed as the `FontFace` descriptor. A font that still carries `bold` is a `TypeError`, so a bold file is never registered as the regular face. `portVersion` stays 0. The browser picks the nearest face and synthesizes bold as CSS defines (V49-L2).

**V70-L2 placed layout.** The editor's layout cache returns, for a text node, a *placed* layout: the port's result after V70-L3 and then V70-L4. Every reader (the projector, refit, caret, selection, hit offsets, composition, symbol expansion, auto layout, export and the `textLayout` query) uses it, so none can disagree. The query returns a `TextLayoutResult` without the markers of V70-L3; `TextLayoutResult` does not change. A node with neither field gets the port's result object as today. For an equal node and an unchanged generation the placed object is the same object, so the caret cache holds. A stale check (`takeDropped`) covers every port request a node's layout was built from.

**V70-L3 lists.** The port has no notion of a list; the editor composes one from port layouts.

1. The paragraphs are split into *segments*: each bullet paragraph alone, and each maximal sequence of plain ones together. A segment's request holds its runs with the node's letter spacing, line height and `align: 'left'`. Every segment but the last includes its closing LF and drops the extra empty last line of its result, so each line keeps the height it has without lists, the LF's own run included. The last segment keeps all its lines, also when its text ends in an LF; when it has no character, its request is one empty run in the last run's style.
2. The *indent* of a bullet paragraph is `LIST_INDENT` = 1.5 × `s`, with `s` the size of the run holding the paragraph's first character, or its LF when it is empty, or the last run at the end of the text. A plain segment's indent is 0.
3. A segment's request width is `null` for `autoWidth`, else `max(0, W − indent)` with `W` the frame width. The result's `width` is `W`, or for `autoWidth` the greatest `indent + line width`, raised to the next double until subtracting the indent gives at least the line width, so an `autoWidth` node that becomes `autoHeight` keeps its lines.
4. The segments are stacked: `start` and `end` are shifted by the segment's text offset, `run` and `line` to the node's indexes, and y by the heights above. The result's `height` is the sum of the line heights, `lang` is the port's, and `fontLists` is indexed by the node's runs. Its `generation` is the greatest of its parts', markers included, since kept results may be older (V-21) and the atlas keys glyphs by it. Each line's `left` is `indent + max(0, (W − indent − width) · k)`, `k` by alignment, and its clusters shift with it.
5. Each bullet paragraph has a *marker*: the text `•` in the style of the run of rule 2 (family, size, weight, italic and colour; no underline or strikethrough), laid out through the same cache with letter spacing 0. Its pen is on the baseline of the paragraph's first line, and its advance is centred between that line's `left − indent` and `left`.

The markers are a separate list of the placed layout. They are not clusters and have no text offset, so no caret, selection or copied text holds one.

**V70-L4 vertical alignment.** For a `fixed` node, every y (line `top` and `baseline`, cluster and marker `y`) moves down by `max(0, (H − h) · k)`, with `H` the frame height, `h` the layout height and `k` 0.5 for `middle` and 1 for `bottom`. Text taller than its box starts at the top, as a line wider than its box starts at the left (M6a-L1). In the auto modes the box fits the text and nothing moves. The stored value is kept when the sizing changes, so it takes effect again when the box becomes `fixed`. A change of the frame's height alone therefore re-projects such a node.

## 4. Drawing (`contracts`, `renderer-*`)

**V70-R1 strikethrough.** `SceneTextRun` gains optional `strikethrough: { x, width }`, with V49-R1's validation, equality and bound and V49-R2's span. The bar's top is the baseline minus `SCENE_TEXT_STRIKETHROUGH_RISE` = 0.33 × `size`, its height 0.06 × `size`, so its centre is 0.3 em above the baseline, between the middle of lowercase Latin (about 0.26) and of Hangul (about 0.37).

**V70-R2 its drawing.** One V49-R4 solid instance per bar, *after* the run's glyphs (CSS paints a line-through over the text). When snapped, the top is the glyphs' snapped baseline minus `max(1, roundHalfUp(rise))` in device px; the rest is V49-R4's.

**V70-R3 markers.** The projector emits each marker as a scene run of one cluster before its paragraph's runs. A scene text node holds at most `SCENE_TEXT_MAX_CLUSTERS` clusters; a marker that would pass it is left out, the last ones first. The renderer needs no change for markers.

## 5. Editor (`editor-core`)

**V70-E1 styles.** Every command that takes a partial or whole run style takes `weight` and `strikethrough`, and `bold` no longer (`editor.invalid-command` at `/style/bold`; in `createText` runs, the model reads it as V70-S2). `weight: 400` and `strikethrough: false` clear. A value that is not one of the nine weights, or a flag that is not a boolean, is `editor.invalid-command` at `/style/weight` or `/style/strikethrough`, checked where `givenStyle` checks the flags, so no bad value is silently dropped. `checkTextStyle` makes the same check for `setTextToolStyle` and `EditorOptions.textStyle`. A bad value in `createText` runs is the model's `document.invalid-field` at the run's path.

**V70-E2 `toggleTextStyle`.** `key` also takes `strikethrough`. For `bold`, "has the flag" means a weight of 600 or more; turning it on sets 700 and off sets 400. The typing style holds `weight` in place of `bold`, with V49-E2's rules: it holds only what differs, so at a caret in lighter text a second press returns to that text's weight. The key is `Mod+Shift+X`, with V49-E3's rules.

**V70-E3 props.** `setTextProps` and `createText` take `verticalAlign` (`top`, `middle`, `bottom`); `createText` also takes `paragraphs`. The model judges both, at the node's paths (`document.invalid-field` at `/nodes/<id>/verticalAlign`), as it does `align`. Copy style (V-54) copies `weight`, `strikethrough` and `verticalAlign`, and does not copy lists, which are content. A copied top or regular weight clears the target's value.

**V70-E4 `setTextList { id, start, end, list }`.** `list` is `'bullet'` or `null` (else `editor.invalid-command` at `/list`); the other checks are `setText`'s. It sets every paragraph the range touches: from the one holding `start` to the one holding `end`, except the last when the range is not empty and `end` is its first offset. No change records no step.

**V70-E5 `toggleTextList { list: 'bullet' }`.** Sets the touched paragraphs to bullets when any is not one, else clears them:

1. in edit mode, over the selection or the caret's paragraph, keeping the selection; one step, and a merge break;
2. on a pending node, the pending state's `list?: 'bullet'` flips; its empty layout is V70-L3's, so the caret moves while the pending frame keeps its width and origin, and the node's first text (or composition) makes every paragraph it creates a bullet. Enter or Backspace while the list is on clears it, with no step, as V70-E7 does on an empty item;
3. outside edit mode, over the whole text of every selected text node not locked, as V49-E2 rule 5.

It is a built-in action with `args: { list: 'bullet' }`, checked with the keymap as `toggleTextStyle`'s are, bound to `Mod+Shift+*` (Shift+8 on US and Korean layouts) and to `Mod+Shift+8`, the token the keymap reads while composing, and routed in edit mode as `toggleTextStyle` is.

**V70-E6 paragraphs through edits.** A replacement of `[start, end)` by `text` with `n` LFs, where `start` is in paragraph `i` and `end` in `j`, keeps the paragraphs before `i` and after `j` and puts `n + 1` copies of paragraph `i`'s entry between them. One exception: when `text` is empty and `start` is the first offset of `i`, the entry is `j`'s, so deleting whole lines leaves the next line as it was.

**V70-E7 Enter and Backspace.** With a collapsed caret, outside a composition: Enter in an empty bullet paragraph, and a character-wise Backspace at the first offset of a bullet paragraph, clear that paragraph's list and change no text. Each is its own step with a caret entry. Everything else is M6b's behavior.

**V70-E8 export and import.** SVG export writes `font-weight="<n>"` when not 400, the strikethrough as a `<rect>` after its run's `<text>`, and a marker as its own `<text>`; PNG draws the same. SVG import (amends V49-E4) maps a numeric `font-weight` to the nearest hundred from 100 to 900 (halves up), `bold` and `bolder` to 700, and `line-through` to `strikethrough` by the propagation rule of `underline`. `skipped` no longer reports numeric weights or `line-through`; it still reports `lighter` and other decorations.

## 6. Panel (`ui`)

**V70-U1.** The Text section gains, next to B, I and U, a `Strikethrough` toggle (`text-strikethrough`) and a `Bullet list` toggle (`text-bullet-list`, `aria-pressed` from the paragraphs V70-E5 would touch), both with V49-U1's focus rules and both on the pending section too. The Bold button is pressed at 600 or more.

**V70-U2.** A `Font weight` choice lists `Thin 100`, `Extra light 200`, `Light 300`, `Regular 400`, `Medium 500`, `Semibold 600`, `Bold 700`, `Extra bold 800` and `Black 900`. It edits and is disabled as the family and size fields are (M8-Q9). A `Vertical align` choice lists top, middle and bottom, and is disabled unless one `fixed` text node is selected, since it has no effect elsewhere.

## 7. Acceptance criteria

- **V70-A1** S1 to S6: round trips and key order; each default dropped; each bad value's path; `bold` read as 700, `bold: false` dropped, both keys refused; v7 refusal; unchanged bytes for documents without bold; override paragraphs shorter and longer than the source's.
- **V70-A2** L1: request, declaration, raster font string and cache keys for each weight; 400, 450 and `"700"` refused by `text-dom` and by the scene validation; `registerFont` with a number, a range and bad values.
- **V70-A3** L3 with the fake port: segments, the closing LF's height, hanging wraps, the three alignments, mixed sizes, empty first, middle and last items, a last empty plain paragraph below a list (`a`, `abc`, empty: three lines), a box narrower than the indent; `autoWidth` to `autoHeight` keeps the line breaks over a set of fractional sizes; with no list the result is the port's object. A text whose paragraphs are all plain, split at any LF as rule 1 splits segments, gives the same lines as one request.
- **V70-A4** L2, L4: the three positions, overflow, auto modes unmoved; a height-only resize, live and committed, moves the drawn text, caret, selection and click offsets together; a font load re-projects a list node whose items use different fonts, and the scene node carries the new generation; an instance stretched on one axis places its text by V70-L4.
- **V70-A5** R1 to R3: validation, equality, bounds; records in snapped and general mode; bar after glyphs, underline before; markers' runs, style and cluster cap.
- **V70-A6** E1 to E7: every branch and error path, the bullet key while composing, undo steps and merges, E6 for insertion, deletion and replacement across list borders, Korean composition in a list and on a pending list, locked nodes, keys in and outside edit mode.
- **V70-A7** E8, U1, U2: SVG and import strings, `skipped`, panel states and commands.
- **V70-A8** headed, main PC, Chrome and Edge, through the coordinator: in the studio, apply each feature by button and key and check captured pixels (the bar's rows and ends over the glyphs; more ink at 900 than at 400 in a registered test font; text rows at the three positions; the marker's place and the hanging wrap), on the canvas and in the export. A real-port check that a text laid out in segments has the same breaks as one request, and tops, baselines and widths within 0.1 page units at sizes up to 100. The V-49, m6b, m6c and m8 specs and the E28 GPU spec still pass.

## 8. Questions (adopted as recommended, 2026-12-24)

- **V70-Q1 weight storage.** (a) `weight` replaces `bold` (recommended: one field, one truth; V49-Q1 foresaw it and nothing is released). (b) Keep `bold` and add `weight`, with a rule for their conflict. Adopted (a).
- **V70-Q2 list storage.** (a) An array per paragraph on the node (recommended: an empty last item has no character to carry a style, and numbering or levels can be added to the entries later). (b) A run field. (c) A flag for the whole node. Adopted (a).
- **V70-Q3 list layout.** (a) Composed in the editor from port layouts (recommended: no port change, testable without a browser). (b) A list-aware port. Adopted (a).
- **V70-Q4 marker.** (a) The `•` glyph of the text's font (recommended: it scales, exports and draws through the existing path). (b) A drawn disc. Adopted (a).
- **V70-Q5 overflow with middle or bottom.** (a) Start at the top (recommended: the first line stays in the box, and horizontal alignment does the same). (b) Overflow both ways or upward. Adopted (a).
- **V70-Q6 instance text.** (a) Lists follow the source (recommended: no new override field, as for alignment). (b) An override of their own. Adopted (a).
- **V70-Q7 scope of lists.** (a) Bullets of one level (recommended: what was asked). (b) Numbers and nested levels too. Adopted (a).

## 9. Disclosures

- A weight the font has no face for looks like its nearest face; the panel does not say which weights a font has.
- Numbered lists, nested levels, list spacing, Markdown-style `- ` shortcuts and per-item marker styles are not included.
- Text copied out of edit mode has no bullet characters, and pasting plain text that holds them does not make a list.
- An exported list imported from SVG comes back as plain text with separate `•` texts, and a strikethrough as a separate bar.
- An instance text with fewer or more paragraphs than its source can get bullets the author did not expect (V70-S5).
- Each bullet paragraph is a layout request of its own, so a text of many items costs more on its first layout; no performance claim is made.
- `Mod+Shift+*` follows the US and Korean layouts; others need a rebind.
- A build from before this change rejects documents that use the new keys. No build has been released.

- On a pending node (no text yet) the bullet button only moves the caret; the bullet shows with the first character.
- Ctrl/Cmd+B over text that is partly lighter than 600 sets all of it to 700, heavier parts included.
- With an opacity below 1, a strikethrough is blended over its glyphs, so the crossings are darker on the canvas. SVG and PNG export apply a node's opacity to the whole text, so they differ there; a translucent text colour overlaps in the exports too.
- An instance stretched on one axis draws an auto-sized source text in a `fixed` box, so a stored vertical alignment then shows (V70-L4).
- A paragraph of digits or punctuation alone that becomes its own segment can take the font's locale forms and change width slightly, since text-dom judges the bidi override per request.
- Toggling a list over a whole text that ends in an LF leaves its empty last paragraph plain (V70-E4's rule for a range that ends at a paragraph's first offset).
- V-49's page-less scene limit holds for a strikethrough too (a scene whose only text is struck-through no-break spaces).

## 10. Amended documents

This contract owns its changes to V-49 (S1, S2, L1, L2, R1, R3, E1, E2, E4, U1), M6a (S1, sections 5 and 6.1), M6b (sections 2, 3.2, 4.2, 4.3, 5.1 and 7.1), V-21 (section 4.2, the stale check), E28 (S1, the raster port), M7-T3's expansion, M8-Q9's fields, V-54 (S2) and V33-M6. `requirements.md` (Text) and `host-api.md` are updated with the code, and the amended contracts carry a pointer here.

## 11. Record

Units (2026-12-24): **U1** is the whole document part (S1 to S6, with E6 so that every edit keeps a valid document), weights (L1) and the strikethrough (R1, R2, their parts of E1, E2, E8, U1 and U2). It goes first because V-71 waits for the document change. **U2** is vertical alignment and lists (L2 to L4, R3, E3 to E5, E7 and the rest). With U1 alone, a document that holds `verticalAlign` or `paragraphs` keeps them, but nothing draws or sets them.

- Contract review r1 (2026-12-24): NOT READY, two blocking findings (a trailing empty plain paragraph lost its line; the composed layout's generation was undefined), nine should-fix and seven nits; all applied in r2, three of them as disclosures.
- Contract review r2 (2026-12-24): READY WITH FOLLOW-UPS, no blocking finding; one should-fix (the error codes of whole run styles) and six nits, all applied in r3.
- U1 implementation review (2026-12-24, commit 26207af): READY WITH FOLLOW-UPS, no blocking finding; two should-fix (clipboard fragments below v8 took the new run and node keys; no unit test of the scene equality and the PNG text) and eight nits, all applied.
- U1 headed run (2026-12-24, main PC, Chrome and Edge, 476a86d): 256 of 260; the one failing test (M8-A14, Tab from Font size to Text colour) did not know the new weight menu between them, was corrected and passed at d21ec2b.
- U2 implementation review (2026-12-24, commit b105d73): READY WITH FOLLOW-UPS, no blocking finding; three should-fix (the Bullet list button counted locked texts; the live resize, clicks, selection and font load of A4 and the held key outside edit mode had no unit test) and seven nits, all applied.
- U2 headed run (2026-12-24, main PC, Chrome and Edge, 86fb923, fresh clone): 250 of 250. Per browser: v70 5/5, v49 6/6, m2 6/6, m6b 19/19, m6c 54/54, m8 18/18, v57 11/11, v62 5/5, v54 1/1. With U1's run this completes V70-A8.
