# V-115 contract: letter case, paragraph spacing and truncation of text

Status: stage 1 (letter case, paragraph spacing) DONE 2026-12-25 (#687); stage 2 (truncation) IN REVIEW 2026-12-25. Full tier (two optional keys of schema v8's text runs and text nodes, document commands, product behavior). Visualization-track item [V-115](d9-visualization-track.md#status-index), the coordinator's pick from the ranked gap list under the user's instruction of 2026-12-25 to keep going overnight. It uses the room [V-112](viz-v112-list-levels-contract.md) left in V112-S3. Questions V115-Q1 to Q7 (section 8) take the recommended option under the user's standing rule of 2026-10-24 (추천안 자동 채택).

The item ships in two pull requests. Stage 1 is sections 1 to 6 as written. Stage 2 adds truncation with an ellipsis and a maximum number of lines; its rules are section 7, added and reviewed after stage 1 merged.

A document without the new keys reads, lays out, draws and exports exactly as before (V115-A1, A4).

## 1. What a user can do

- Show a text, or a selected part of it, in upper case, lower case or title case (the first letter of each word in upper case) without retyping it. The typed characters stay in the document, so "As typed" brings them back.
- Put a space between the paragraphs of a text, in page units.
- Both are saved, copied, undone, drawn on the canvas and kept by every export (PNG, JPEG, SVG, PDF).

## 2. Document (`model`, schema v8)

**V115-S1 run key `case`.** A text run may hold `case`: `upper`, `lower` or `title`, after `strikethrough`. Absent means as typed; an input `none` is accepted and dropped. Any other value is `document.invalid-field` at the run's `/case`. It is part of a run's style: adjacent runs that differ only in `case` are two runs (M6a-S1), and `sameTextStyle` compares it with `none` equal to absent, as a weight of 400 is. The runs of a `TextOverride` hold it by the same rules, so `setInstanceText` takes it.

**V115-S2 node key `paragraphSpacing`.** A text node may hold `paragraphSpacing`, a finite number of page units in `[0, 4096]`, after `paragraphs`. Absent means 0; an input `0` is accepted and dropped. Any other value is `document.invalid-field` at `/paragraphSpacing`.

**V115-S3 versions.** Both keys are read only at v8, as V70-S6: a document below v8 that holds one is refused as it is today (an unknown key), and so is a clipboard fragment below v8 (`textStyleKeyIn`). They are additions under the [v8 rule](viz-schema-v8.md): a v8 document written before them holds neither and reads unchanged, byte for byte.

**V115-S4 text styles.** The `textStyles` table and `Typography` do not change (V115-Q4): a text style sets neither key, and a text's binding to a style does not depend on them.

## 3. Layout and drawing (`editor-core`)

**V115-L1 display text.** The *display text* of a text node has the node text's UTF-16 length. Each code point `c` of a run with `case` is replaced as follows, and a run without `case` is unchanged:

- `upper`: `u(c)`, where `u(c)` is `c.toUpperCase()` when that has as many UTF-16 units as `c`, else `c`.
- `lower`: `l(c)`, defined the same way with `toLowerCase()`.
- `title`: `t(c)` when `c` starts a word, else `c`. `t(c)` is `c` for a Georgian letter (`\p{Script=Georgian}`) and for a letter that is already in title case (`\p{Lt}`), the title-case digraph for `ǆ`, `ǉ`, `ǌ` and `ǳ` (`ǅ`, `ǈ`, `ǋ`, `ǲ`), and `u(c)` otherwise. A code point starts a word when it is a letter (`\p{L}`) and the *code point before it* is not a letter, a mark (`\p{M}`), a number (`\p{N}`), or an apostrophe (U+0027 or U+2019) that itself follows a letter, a mark or a number. The code point before it is the nearest earlier one in the node text, whatever run it is in, that is not a format character (`\p{Cf}`, such as a soft hyphen or a zero-width joiner); the first has none, and so starts a word.

In every case a mark (`\p{M}`) keeps its character, so that the grapheme boundaries of the display text are those of the node text (U+0345 would otherwise become a letter). The mappings are JavaScript's locale-independent ones. Every offset of the display text is the same offset of the node text, so lines, clusters, selections and hit tests need no mapping; the caret model reads its stops from the layout request, that is from the display text, and they equal the node text's.

**V115-L2 where it is used.** The layout request of a node (`layoutRequest`, and so the list segments of V70-L3 cut from it) holds the display text, and the projector's scene clusters hold the display text's characters. A list marker is not changed by `case`. The exports follow the scene as they do today, so an exported SVG or PDF holds the display text. Everything else reads the node text: the document, the text commands' offsets, the text being edited and its composition, copied text, `nodeText`, and searches by name. A node none of whose runs has `case` takes the same code path's result as before: its request and scene content are those of the node text.

**V115-L3 paragraph spacing.** With `p = paragraphSpacing > 0`, after the lists are composed (V70-L3) and before the vertical alignment (V70-L4): a line is the last of a paragraph when the node text has an LF at the line's `end`. Each line, its clusters and its list marker move down by `p × k`, `k` the number of such lines before it, and the layout's height grows by `p ×` (the number of paragraphs − 1). Lines keep their own `top`-to-`top + height` extent, so the space is a gap between lines: a caret and a selection rectangle are as high as their line, and a point in a gap belongs to the line below it (the caret model's rule for a point between lines). An empty paragraph is a paragraph. The vertical alignment and the automatic sizes (`autoWidth`, `autoHeight`) use the new height. The port is not asked anything new. A text with `p > 0` always has a plan key of its own that holds `p`, also without lists and vertical alignment, so texts that differ only in `p` never share a placed layout (a text of one paragraph may still be given the port's own result); with `p` absent the plan is today's.

**V115-L4 instances.** An instance's text draws with its source node's `paragraphSpacing`, scaled as its run sizes are where the expansion scales them (V115-E3), and with its override runs' own `case`.

## 4. Editor (`editor-core`)

**V115-E1 `setTextStyle`, `setText`.** A `style` may hold `case`: `none`, `upper`, `lower` or `title`, `none` clearing it; any other value is `editor.invalid-command` at `/style/case`. Text typed or inserted takes the `case` of the character before it, as it takes the other style fields (M6a section 6.1). `toggleTextStyle`, the typing style and the text tool style do not take `case`, so a pending text (no character yet) has none.

**V115-E2 `setTextProps`, `createText`.** Both take `paragraphSpacing`; the model's rule judges it, at the path each command reports its other props. A text in an automatic mode is refit.

**V115-E3 scaling.** Wherever M6a section 6.3 or V-108 multiplies a text's run sizes by a factor (the resize of a group or a selection, uniform or not, the `scale` constraint, instance expansion, the scale tool), `paragraphSpacing` is multiplied by the same factor, held at 4096, and dropped when it becomes 0. A resize of a single text by its own handles changes neither, as today.

**V115-E4 copy style.** A copied text style holds the run's `case` with its other run fields and the node's `paragraphSpacing` with its other text props; pasting onto a text sets both, an as-typed or zero source clearing the target's. A copy from a text bound to a text style keeps the run's `case`, and a paste that changes either key refits a text in an automatic mode (both are part of what `pasteStyle` compares).

**V115-E5 text styles.** Applying a text style or following a changed one keeps each run's `case` and the node's `paragraphSpacing`.

## 5. Panel (`ui`)

**V115-U1.** The Text section gains a `Letter case` menu (caption `Case`; `As typed`, `UPPERCASE`, `lowercase`, `Title Case`) after `Font weight` in its row, with the run fields' rules (M8-R4): the text edit selection or the whole text, or the range of gradient edit mode (V91-U2); disabled at a collapsed caret, empty when the covered runs differ. The section of a pending text does not show it.

**V115-U2.** It gains a `Paragraph spacing` number field (caption `Paragraph`) after `Line height`, with the number rules of [V-92](viz-v92-number-fields-contract.md): values from 0 to 4096, a step of 1.

No shortcut and no command search entry is added (V115-Q7).

## 6. Acceptance criteria (stage 1)

- **V115-A1** S1 to S3: round trips and key order; `none` and `0` dropped; each bad value's path; v7 refusal of both keys in a document and in a fragment; runs that differ only in `case` stay apart and equal ones are refused as non-canonical; an override's runs with `case`; the bytes of a set of text documents written by `main` at d4c5d834 unchanged after a read and a write.
- **V115-A2** L1: each mapping; code points whose mapping changes length stay (`ß`, `ŉ`, `ﬁ`, `İ` in lower case); surrogate pairs (Deseret letters); marks kept (U+0345); title case at the text's start, after spaces, LF, punctuation, digits and combining marks, around apostrophes (`don't`, `o'neil`, `'hello world'`), past a soft hyphen, across a run boundary, for Georgian and for the four digraphs; over every code point in several contexts and over random strings, the display text has the node text's length and the same grapheme stops (`Intl.Segmenter`).
- **V115-A3** L2 to L4 with the fake port: the request and the scene clusters hold the display text and the same offsets; a run in upper case next to an as-typed one; list markers unchanged; spacing with one, two and empty paragraphs, wrapped lines, the three alignments, each vertical alignment, bullet and numbered lists with levels (markers move with their lines); `autoHeight` and `autoWidth` frames; the caret rectangle and the hit test in a gap; an instance text, with an override in another case and under a scaling expansion.
- **V115-A4** For a set of text documents (plain, wrapped, aligned, styled, lists with numbers and levels, vertical alignment, Hangul) the placed layout, its markers, the refit frame and the scene content equal those `main` at d4c5d834 gives (a committed fixture made there before any source change).
- **V115-A5** E1 to E5: every branch and error path; undo; "as typed" over half of a cased text (the runs merge); typing after a cased character; `setInstanceText` with `case`; a group resize, uniform and not, the `scale` constraint and the scale tool on a spaced text, with the cap, and a single text's handle resize leaving the spacing; copy and paste of style in both directions, from a text bound to a text style, and the refit of an `autoHeight` target; a text style applied to a cased, spaced text.
- **V115-A6** U1, U2: panel values for one text, several texts, a range in edit mode and a caret; the commands each control sends; the number field's rules in `tests/unit/v92-number-fields.test.ts`.
- **V115-A7** headed, main PC, Chrome and Edge, through the coordinator, with input sent by Playwright to its own page only: in the studio set a text to upper case and give a three-paragraph text a spacing by the panel, and check the document, captured canvas pixels (the ink rows of the paragraphs move apart by the spacing; the upper-case text's ink differs from the as-typed one and equals that of the same text typed in capitals) and that the SVG export holds the display text and the PNG export shows the gap. The v112, v70, v49, m2, m6b, m6c, m8, v39-styles (V-81), v30-export (with V-72's formats), v54-copy-style, v108-scale-tool, v92-number-fields and v62-panel-names specs still pass.
- **V115-A8** cloud, software GPU: one text document saved by `main` at d4c5d834, drawn by a build of that commit and by this branch in the same browser, gives the same canvas pixels (recorded in section 11).

## 7. Stage 2: truncation

A user can cut a text that does not fit: the text ends in `…` at the last line that fits its box, or at a maximum number of lines. The typed text stays whole in the document.

### 7.1 Document

**V115-S5.** A text node may hold `truncate: true` after `paragraphSpacing` (absent means off; an input `false` is dropped), and with it `maxLines`, an integer from 1 to 1000 (absent means no limit). `maxLines` without `truncate: true` is `document.invalid-field` at `/maxLines`; any other value of either key is refused at its path. Both keys are read at v8 only, in nodes and in fragments, as S3 says for `paragraphSpacing`. An override holds neither (an instance text follows its source, V70-Q6). A document without them keeps its bytes.

### 7.2 Layout

**V115-T1 kept lines.** The cut works on the placed layout after the paragraph spacing (L3) and before the vertical alignment (V70-L4), which then uses the cut height. With `truncate`, the number of kept lines is the least of: the line count; `maxLines` when held; and, for a `fixed` text, the number of leading lines whose bottom (`top + height`) is at most the frame's height plus `1e-6` of it, but at least one. `autoHeight` and `autoWidth` texts are cut by `maxLines` only. When every line is kept the layout is the one stage 1 gives, with no ellipsis.

**V115-T2 the cut line.** Otherwise the lines after the last kept one go, with their clusters and list markers. Clusters are in text order from left to right (the port lays every direction out so). On the last kept line, trailing clusters whose display text matches `^\s+$` are dropped, then clusters from the end (with any such white space this uncovers) until the content and the ellipsis fit the room, or none is left. The content's width `c` is the greatest `x + advance` of the kept clusters of the line less the line's `left`, at least 0, and 0 without a cluster; so the zero-advance pieces of a long grapheme never end the content before its first piece, and dropping them alone never makes it fit. The ellipsis is U+2026 measured by the port alone (`width: null`, left aligned, the node's letter spacing and line height) in the family, size, weight and italic of the run of the last kept cluster, or without one of the run that holds the line's start offset; its width `e` is the sum of its clusters' advances, at least 0. The room is the layout's width less the line's indent (V112-L1; 0 outside a list), also for `autoWidth`, whose width stays the whole text's (Q11).

**V115-T3 result.** The cut line's width becomes `c + e` and its `left` the indent plus `max(0, (width − indent − (c + e)) · a)` with `a` = 0, 0.5, 1 by alignment; its kept clusters and its marker move with `left`. The ellipsis's clusters start at `left + c` on the line's baseline. The layout's width is unchanged and its height is the last kept line's bottom. The generation is the greater of the layout's and the ellipsis's. Line offsets are unchanged, so the cut line's `end` can lie past its last cluster and the dropped characters have no cluster. The ellipsis is held beside the layout, as list markers are (V70-L2), and is not part of the `textLayout` query's value; the cut line's `width` includes it.

**V115-T3a cache.** The placed layout's key (V70-L2, L3) also holds `truncate`, `maxLines`, the frame's height of a `fixed` truncated text, and whether it is the cut or the whole layout. The ellipsis request goes through the same result cache and joins the identity check of the placed layout's parts. It is not one of the plan's static parts: after a font load it is stale exactly when the main request is, since its run's family is in that request.

**V115-T4 scene and exports.** The ellipsis is one more scene run after the runs of its line, with the font list of its own measurement and the size, face and paint of the run T2 names, without underline or strikethrough; the bars of the line end at its last kept cluster. It counts toward the scene's cluster bound after the list markers (V112-R1), so it is the first to be left out. PNG, JPEG, SVG and PDF follow the scene: an exported SVG holds the kept characters and `…`.

**V115-T5 whole and cut.** The editor keeps two layouts of a truncated text: the cut one and the whole one (T1 to T3 not applied, as stage 1). The cut one is the node's layout for the refit of an automatic frame (so an `autoHeight` or `autoWidth` box is as high as its kept lines, also while it is edited), the `textLayout` query, the exports and every press outside text edit mode. For the text in text edit mode (not a pending one, which cannot be truncated), the whole layout is used by the canvas scene and by everything the mode reads: caret, selection, composition, hit tests. Instances that show the edited text unchanged draw it whole as well for that time. Whenever the edited truncated text changes (entering, leaving, an undo or a document change that ends the mode, a page switch, the node gaining or losing `truncate`), the editor re-projects the texts concerned through the projector's relayout, with no document change and no event of its own. The press that enters the mode is resolved by the rules of M6b as they are, on the layout in force at each of its steps.

**V115-T6 hit area.** In text edit mode on a truncated text, a press counts as inside the edited box (M6b section 4.4) when it is inside the box extended downward to the whole layout's height, so the lines drawn below a lower box can be pressed. The box's width is unchanged.

### 7.3 Editor and panel

**V115-E6.** `setTextProps` takes `truncate` (boolean) and `maxLines` (an integer 1 to 1000, or `null`, which removes the limit). The command's keys are applied to the node first: `truncate: false` removes `truncate` and a held `maxLines`, then a given `maxLines` is set or removed. The result is judged by the model, so `maxLines` without `truncate` in the result, as in `{ truncate: false, maxLines: 3 }`, is `document.invalid-field` at the node's `/maxLines`, and nothing changes. `createText` takes `truncate` and a numeric `maxLines` with the same rules, reported at the paths E2 uses for `createText`. A change refits an automatic frame as any text property does. The keys are refused in a fragment below v8 with `paragraphSpacing`'s rule (S3). Scaling and resizing leave both keys (a resize that makes an automatic text `fixed` then cuts it by its height); copy and paste of style (V-54), text styles (V-81) and "select same" (V-102) ignore them.

**V115-U3.** The Text section gains, after `Paragraph spacing`, a checkbox `Truncate text` (caption `Truncate`) and a number field `Max lines` (caption `Max lines`; integers 1 to 1000 with V-92's rules, step 1; a value that is not an integer, typed or calculated, is refused; empty means no limit and clears it, and the arrow keys do nothing in the empty field, V92-F4), for one selected text, as the other text properties. `Max lines` is disabled while `Truncate text` is off. Several texts show them read-only, as today.

### 7.4 Acceptance (stage 2)

- **V115-A9** S5, E6, T3a: round trips and key order; `false` dropped; each bad value's path; `maxLines` alone; v7 refusal in a document and a fragment; every command branch and error path; undo; an `autoHeight` frame refit on each change; resize, scale, copy style and a text style leave the keys; an automatic truncated text made `fixed` by a group resize is cut by its height; texts that differ only in height, in `maxLines` or in `truncate` get their own layouts; a font load re-lays a cut text; the stage 1 fixture of `main` at d4c5d834 still equal (A1, A4).
- **V115-A10** T1 to T3 with the fake port: cut by `maxLines` in each sizing; cut by a `fixed` height, with a box lower than one line and a height equal to a line's bottom; nothing cut; clusters dropped until the ellipsis fits, a box narrower than the ellipsis, white space before the ellipsis; the three alignments; mixed run styles at the cut and an empty last line; paragraph spacing and each vertical alignment with a cut; bullet and numbered lists with levels (indent, markers of cut lines gone); `autoWidth` keeping the whole width; negative letter spacing; a long grapheme at the cut; a cased run.
- **V115-A11** T4, T5: scene runs, the ellipsis's style and order; the cluster bound; an SVG export; an instance text; in text edit the caret model and the canvas scene are whole while the query, an export and the frame are cut; the cut scene is back after leaving the mode by exit, by undo of the node's creation, by locking the node and by a page switch and return; a composition, undo and redo inside the mode; an instance of the edited text; T6's hit area (a press on a line below the box keeps the mode and places the caret); entering by double-click.
- **V115-A12** U3: panel values and the commands sent; the number field in `tests/unit/v92-number-fields.test.ts`.
- **V115-A13** headed, main PC, Chrome and Edge, through the coordinator, Playwright input to its own page only: in the studio, truncate a wrapped text in a fixed box and by `Max lines`, and check the document, the layout, canvas pixels (no ink below the last kept line; ink there again while editing), the PNG export and the SVG export's text. The stage 1 list of specs still passes. As for A8, the stage 1 canvas capture of a document without the keys gives the same pixels on `main` at 3e0e1e50 and on this branch (cloud, software GPU).

### 7.5 Questions (adopted as recommended, 2026-12-25)

- **V115-Q8 what cuts.** (a) The box height of a `fixed` text and an optional line limit (recommended: Figma's "truncate text" with "max lines"). (b) The line limit only. Adopted (a).
- **V115-Q9 the edited text.** (a) Drawn whole while in text edit (recommended: as Figma, the caret never sits in hidden text). (b) Drawn cut, with the caret limited to the kept part. Adopted (a).
- **V115-Q10 where the cut is stored.** (a) Nowhere: the document keeps the whole text and two keys (recommended). (b) The cut text stored. Adopted (a).
- **V115-Q11 automatic width.** (a) The box keeps the whole text's width and the kept lines' height (recommended after contract review r1: the edited, whole text then stays where the cut one was). (b) The box follows the kept lines and the ellipsis. Adopted (a).

### 7.6 Disclosures (stage 2)

- The cut is by cluster, not by word. The ellipsis sits at the right end of the kept text in every script, since the port lays all text out left to right.
- The ellipsis has no underline or strikethrough, and the bars end at the last kept character.
- A `fixed` text always shows at least one line, even in a lower box. Without `Max lines`, an automatic box is never cut.
- While a truncated text is edited it can draw outside its box; its box does not grow. Lines below the box can be pressed (T6), text beside it cannot. With centre or right alignment the cut line, and with middle or bottom alignment the whole text, moves when the mode starts, so the caret of the entering press can land beside the pressed character. Instances of the edited text show it whole meanwhile, and an export or the `textLayout` query made meanwhile gives the cut text.
- A text cut only by a trailing line break or by blank lines still ends in `…`. A numbered list keeps the slot width of its hidden numbers.
- An automatic truncated text without `Max lines` is cut once a group resize or a stretched instance makes it `fixed`, as V-70 says for the vertical alignment.
- If the scene's cluster bound is reached, the ellipsis is left out before any list marker.
- Copying a truncated text copies the whole text. An SVG export, and so an import of it, holds only the kept characters and `…`.
- A build from before stage 2 rejects documents that use `truncate` or `maxLines`.

## 8. Questions (adopted as recommended, 2026-12-25)

- **V115-Q1 where the case is stored.** (a) A run key, the typed text kept (recommended: as Figma, part of a text can differ, and "As typed" loses nothing). (b) A node key. (c) Rewriting the characters. Adopted (a).
- **V115-Q2 who changes the characters.** (a) The editor, by a rule that keeps every offset (recommended: one result on the canvas and in every export, and no change to the port, the caret or the renderer). (b) CSS `text-transform` in the port, which the scene and the exports would each have to repeat. Adopted (a); its cost is the first disclosure.
- **V115-Q3 title case.** (a) The first letter of each word in upper case, the rest as typed (recommended: Figma's and CSS `capitalize`'s reading). (b) Also lower-casing the rest. Adopted (a).
- **V115-Q4 text styles.** (a) Text styles set neither key (recommended: the styles table and every binding stay as they are, the smallest format change; underline and strikethrough are already left to the text). (b) Both become part of a typography, as in Figma. Adopted (a); (b) can be added later as two optional typography keys.
- **V115-Q5 unit of the spacing.** (a) Page units, scaled with the text (recommended: as Figma, and independent of mixed run sizes). (b) A multiple of a run's size. Adopted (a).
- **V115-Q6 where the space goes.** (a) Between paragraphs only, none after the last (recommended). (b) After every paragraph. Adopted (a).
- **V115-Q7 shortcuts.** (a) None (recommended: Figma has none, and the panel order changes by two controls only). (b) Command search entries. Adopted (a).

## 9. Disclosures

- A character whose upper or lower case form has another length stays as typed (about a hundred in upper case): `ß` is not shown as `SS`, `ŉ`, `ǰ`, the ligatures `ﬁ` and `ﬂ`, the Armenian ligatures and some Greek letters with marks stay in upper case, and `İ` stays in lower case. Mappings are not language-specific (Turkish `i` becomes `I`), `σ` at a word's end is not `ς`, the micro sign `µ` becomes the Greek `Μ` in upper case, and upper-case Georgian needs a font with Mtavruli letters.
- Title case is the simple rule of V115-L1, not a dictionary: `iPhone` stays, and a letter after a hyphen or a bracket starts a word.
- The case cannot be chosen before a text has its first character, and "Select same text properties" (V-102) looks at neither key.
- The M6c pixel reference of the next-host test app (`m6c-text-reference.ts`) compares scene clusters with the node text, so it cannot be used on a cased text.
- An exported SVG or PDF holds the shown characters, so a cased text imported from such an SVG comes back as typed in that case. SVG import does not read `text-transform`.
- Copied text and the text being edited are as typed; only the drawn text changes case. While a composition is open its characters are drawn in the run's case as well.
- A text style neither stores nor changes the case and the paragraph spacing (V115-Q4).
- A list marker keeps its characters (`a.`, `i.`) inside an upper-case text.
- The space between paragraphs is not selectable area of its own: a selection over two paragraphs shows a gap between its rectangles.
- The paragraph spacing is one value for the text, not per paragraph, and cannot be negative.
- A build from before this change rejects documents that use `case` or `paragraphSpacing`. No build has been released.
- Truncation is not part of stage 1.

## 10. Amended documents

This contract owns its changes to M6a (section 5: the request holds the display text; section 6.1: `case` in a style; section 6.3: the spacing scales with the sizes), V-70 (V70-L2 to L4: the spacing step between the lists and the vertical alignment), V-54 (the copied text style), V-108 (V108-E3, E5: the scale tool's fields), V-92 (V92-F1: one more number field) and M8 (the Text section's fields). `requirements.md` (Text) and `host-api.md` are updated with the code. Stage 2 also owns its changes to M6a-L1 and the line type's notes in `contracts` (a cut line), V70-L2 (two layouts of one text; the ellipsis beside the layout), M6b section 4.4 (T6), M6c-P4 (the re-projection of T5), V112-R1 (the cluster bound), V92-F1 and F2 (one more number field, where a blank clears) and M8 (the Text section's fields).

## 11. Record

- Contract review r1 (2026-12-25): NOT READY, one blocking finding (the scaling rule named the wrong resizes and contradicted the instance rule), ten should-fix and nine nits; all applied in r2 except the suggestion to show `ß` as `ẞ`. The title-case rule changed most: marks keep their character, an apostrophe blocks a capital only inside a word, format characters are skipped, Georgian is left alone and four digraphs take their title form.
- Fixture (2026-12-25, cloud container, Node 24.22.1): `docs/evidence/v115/main-d4c5d834-texts.json` was written by `tests/unit/v115-main-texts.test.ts` with `V115_WRITE_FIXTURE=1` on `main` at d4c5d834, before any source change (A1, A4).
- Implementation (2026-12-25, cloud container, Node 24.22.1): `pnpm check` passes (397 files, 8,741 unit tests after the review fixes). A1 to A3, A5 and A6 are in `tests/unit/v115-text-case-spacing.test.ts` (37 tests), A4 in `tests/unit/v115-main-texts.test.ts`. Two older assertions follow the new values: the run style of `tests/unit/m8-u5-ui-property.test.ts` holds `case`, and the field list of `tests/unit/v92-number-fields.test.ts` holds Paragraph spacing.
- Headless Chromium in the cloud (`M8_NEXT_HOST_CHROMIUM`, `M2_…`, `M6B_…` set to `/opt/pw-browsers/chromium`; document, layout, PNG and SVG export, no canvas pixels): `test:v115-text-case-spacing` 2/2, `test:m8-next-host` 18/18, `test:m2-next-host` 6/6, `test:m6b-next-host` 19/19, `test:v70-text-formatting` 6/6, `test:v49-text-styles` 6/6, `test:v112-list-levels` 3/3, `test:v62-panel-names` 5/5, `test:v92-number-fields` 5/5, `test:v54-copy-style` 1/1, `test:v108-scale-tool` 2/2. The M8 spec's walk through the run fields with Tab gained the case menu's stop after the weight menu. Only the V-115 spec was repeated after the review fixes.
- A8 (2026-12-25, cloud, Chromium with SwiftShader, 760 × 812 canvas, the same kernel WASM of 570,676 bytes): `node tooling/v112-canvas-capture.mjs <origin> <output>` on a `next start` of a build of d4c5d834 and of this branch gives the same SHA-256 of the canvas's bytes, `6938d7667067d34fd01edbdbe433198180427d693de43212ee340c6fee73876c` (4,709 dark pixels; also the value V-112 recorded), and with the third argument `1` (numbered and nested lists) `b77049a4c8efeeac470cc9ae5bafab797b442710c69ad1abfeff9987d51097e0` on both (12,727 dark pixels). With `2` the tool adds texts in each case and a spaced text; [canvas-cloud.png](../evidence/v115/canvas-cloud.png) is that picture on this branch.
- Implementation review (2026-12-25, commit 86ee5ab): READY WITH FOLLOW-UPS, no blocking finding; six should-fix and six nits, applied except as listed under "not tested". The reviewer's own checks: 1,200 random documents without the new keys under 7,200 commands gave identical parse results, bytes, command results, layouts and SVG exports on a build of d4c5d834 and of this branch; word boundaries of the display text equal the node text's for every code point with a case form; 16 single-line mutations, of which the six survivors led to the added tests (the spacing in the layout cache key, lists under a vertical alignment, a paste that changes one key). Changes from the review: `TextStyle` (the tool, typing and pending style) excludes `case` in its type, a letter typed in title case (`ǅ`) keeps its form, and V-92 and M8 carry a pointer.
- Not tested: a flipped spaced text through the editor's page-space hit test; real font layout and a real IME composition on a cased run (fake port only in unit tests; the headed run covers real fonts).
- Gradient edit range (2026-12-25, after the review): the V-115 spec gained a third test, the case menu on the letters of gradient edit mode (V115-U1): only those letters change, the gradient and the mode stay, the SVG holds the display text and undo restores the runs. Headless in the cloud 3/3.
- Sync with `main` c8960ec (V-116, #686, the node table in `editor-core`; 2026-12-25, cloud): `pnpm check` passes (400 files, 8,785 unit tests), and headless `test:v115-text-case-spacing` 3/3, `test:m8-next-host` 18/18, `test:m6b-next-host` 19/19, `test:v112-list-levels` 3/3, `test:v70-text-formatting` 6/6, `test:v54-copy-style` 1/1, `test:v108-scale-tool` 2/2.
- Delta review (2026-12-25, a903e37 to a1d007c: the gradient range test and the two merges of `main`): READY WITH FOLLOW-UPS, no blocking finding. Two nits on the new test stay open: its range equals the last text selection, and after undo it checks only that no run holds `case`.
- A7 (2026-12-25, main PC, headed Chrome and Edge, run through the coordinator at a1d007c6, 11:17 to 11:52 KST): 400 run, 400 passed, no repeats. Per browser: v115-text-case-spacing 3/3, v112-list-levels 3/3, v70-text-formatting 6/6, v49-text-styles 6/6, v39-styles 8/8, v54-copy-style 1/1, v108-scale-tool 2/2, v92-number-fields 5/5, v62-panel-names 5/5, m8 18/18, v30-export 64/64, m6c 54/54, m6b 19/19, m2 6/6. A document saved by 718c8e7a (bullet lists, bold and plain text) opened in this build with the same canvas picture and the same stored document in both browsers. CI was green at a1d007c6. A real IME on a cased run stays a hand check for the user.
- Stage 2 contract review r1 (2026-12-25): NOT READY, two blocking findings, both about the edited text (a press on a line drawn below a lower box ended the mode; the whole layout of an `autoWidth` text moved against the cut frame), eleven should-fix and ten nits. Applied in r2: T6, Q11 turned to the whole text's width, T3a, the clamps of T2, the command order of E6, the transitions and readers of T5, the amended documents, added criteria and disclosures. Settled differently: instances of the edited text draw whole for that time (disclosed) instead of staying cut, and the ellipsis stays behind the list markers at the cluster bound.
