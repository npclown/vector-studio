# V-161 contract: justified text, links, letter spacing for a part of a text, line height in px

Status: DRAFT 2026-12-29 (KST), waiting for the independent contract review (record in section 12); Full tier (document format, public commands, the text layout port of `packages/contracts`, product behaviour). Planning only: this file is the contract, and each unit of section 9 is implemented in its own thread from it. Visualization-track item [V-161](d9-visualization-track.md#status-index), item 18 of the ranked gap audit of 2026-12-28 ("text: justify, links, per-range spacing, px line height"); the coordinator's pick under the user's standing instruction to keep going, not typed by the user.

Owners: this file owns the `align` value `justify`, the run keys `link` and `letterSpacing`, the node and text style key `lineHeightPx`, the port fields `TextLayoutRun.letterSpacing` and `TextLayoutRequest.lineHeightPx`, criteria V161-A01 to A16 and the units. The M6a contract keeps every other rule of the text model, the layout port and the text commands, [V-49](viz-v49-text-styles-contract.md) and [V-70](viz-v70-text-formatting-contract.md) the run styles, [V-81](viz-v81-text-styles-contract.md) the text styles, [V-112](viz-v112-list-levels-contract.md) and [V-115](viz-v115-text-case-spacing-contract.md) lists, paragraph spacing and truncation, [V-121](viz-v121-newer-documents-contract.md) the format revision, [V-147](viz-v147-variables-sizes-text-contract.md) the bindings, [V-152](viz-v152-text-spacing-units-contract.md) the unit display of the two spacing fields, [V-160](viz-v160-copy-as-css-contract.md) the CSS text.

Terms. A run's **effective letter spacing** is its own `letterSpacing` when it holds one, else the node's. A line **ends by a wrap** when the character after its `end` is not an LF and its `end` is not the end of the text. The **scope** of a panel field of the Text section is the text selection in text edit mode, else the whole text of the selected text layer, as for the Size field today.

## 1. What a person sees

1. **Justify.** "Text align" has a fourth choice, Justify: every line of a paragraph but its last reaches from the left edge of the box to the right one, with the extra room shared among the spaces between words.
2. **Links.** A part of a text, or a whole text, can carry a web or email address, typed into a "Link" field of the Text section. The part is underlined when the link is added, an "Open" button beside the field opens the address in a new tab, and an exported SVG has the link.
3. **Letter spacing for a part.** With some characters selected in text edit mode, the Letter spacing field changes those characters only.
4. **Line height in px that stays.** When the Line height field is in px, the value is stored as such: a later change of the font size, by hand or by a variable, leaves the lines where they are, and a text with several sizes has lines of one height.

Out of scope (section 10): letter spacing stored in px, line height for a part of a text or "Auto", links on a whole layer, opening a link from the canvas, links in PDF, justifying a line without spaces, shortcuts.

## 2. Starting point and changes to earlier rules

### 2.1 Starting point (main at bdbb34e1, `FORMAT_REVISION` 15)

- **Model.** A text node has `runs` (`text`, `family`, `size`, `color`, and the optional `weight`, `italic`, `underline`, `strikethrough`, `case`), `align` (`left`, `center`, `right`), `letterSpacing` in em of each run's size in `[-1, 10]`, `lineHeight` as a multiple of each run's size in `[0.1, 10]`, and the optional `verticalAlign`, `paragraphs`, `paragraphSpacing`, `truncate`, `maxLines`. `packages/model/src/text-style.ts` has the one equality and the one copy of a run's style (`sameTextStyle`, `textStyleOf`, `textTraitsOf`), which `mapRuns` uses to merge runs. A text style (`Typography`) sets `family`, `size`, `weight`, `italic` on every run and the node's `letterSpacing` and `lineHeight`.
- **Layout.** `layoutRequest` (`editor-core/src/text.ts`) sends the runs, the wrapping width, `align`, the node's `letterSpacing` and `lineHeight` to the port. `text-dom` lays its block out start-aligned and applies the alignment itself (`assemble.ts`); letter spacing and line height are declarations of every run span (`style.ts` `runDeclarations`). The editor composes lists, paragraph spacing, the cut of a truncated text and the vertical alignment from port results (`placedLayout`, `text-lists.ts`); list markers and the ellipsis are measured by port requests of their own. The scene, the caret, the selection, the bars of underline and strikethrough, and the SVG export (one `<tspan>` per cluster at its `x` and `y`) read the placed layout's clusters, so they follow any change of it. PNG, JPEG and PDF paint the scene; a PDF holds text as a picture.
- **Commands.** `setTextStyle { id, start, end, style }` sets run style fields over a range; `setText` inserts text in the style of the character before `start`; `setTextProps` sets the node's fields; `createText` takes both. A change of a text's typography ends its `textStyle` binding in the detach pass (`table-commands.ts` `retypeset`).
- **Panel.** "Text align" is a choice of three; Letter spacing and Line height are V-152's fields, which show % or px, where px is computed from the first run's size and nothing but the em value or the multiple is stored.
- **CSS.** `export-css.ts` `writeText` writes one rule from the run that covers the most characters, with a note when the text has other styles.

### 2.2 Changes to earlier rules

- M6a-S1 (`align` is one of three): or `justify` (J1). M6a-S2 (letter spacing and line height are the node's): a run can hold a letter spacing of its own (R1) and the node a line height in page units (H1). M6a section 3 (the port's request): two optional fields (R3, H3); `portVersion` stays 0. M6a section 6.1 (`setText` takes the style of the character before `start`): but for the link (K4).
- V49-S2 (when two runs have one style): the link and the run's own letter spacing count (K2, R2). V81-S1 (what a text style sets): also `lineHeightPx` (H2); V81-S2, S3: R4 and H2.
- V152 (the unit of the Line height field is a view state kept per editor): for that field the unit is what the text stores (H5). The Letter spacing field keeps V-152's rule.
- V115-T1 (the order of the placed layout's steps): the stretch of J2 comes after the cut. V160-P9: `text-align: justify`, a px line height and a note for links (section 8).
- V121-F4: four revisions, one with each unit of section 9, numbered in merge order from 16 (16 to 19 if nothing else comes between).
- Nothing changes for a document that uses none of the four additions: its layouts, its scene and its exports are today's, from equal port requests (A01).

## 3. Justify (U1)

- **V161-J1 model.** `TextNode.align` gains `'justify'`, accepted by the reader, `createText` and `setTextProps`. The port is asked with `align: 'left'`; `TextLayoutAlign` does not change.
- **V161-J2 stretch.** For a node with `align: 'justify'` whose sizing is not `autoWidth`, the editor changes each line of the placed layout that ends by a wrap and is not the cut line of a truncated text. Let `room` be the layout's width less the line's `left` (the indent of a list item, else 0) and `extra = room - line.width`. The line's stretch points are its clusters whose text is U+0020 or U+00A0 and which start before the end of the line's last cluster that is neither (so hanging spaces at the line's end are none). When `extra > 0` and there are `n >= 1` stretch points, each one's `advance` grows by `extra / n`, every later cluster of the line moves right by the growth before it, and `line.width` becomes `room`. Otherwise the line is as for `left`. The breaks, `top`, `height`, `baseline`, the list markers and the layout's `width` and `height` are those of `left`.
- **V161-J3 where `left` rules apply.** The growth anchor of an auto dimension (M6a section 6.2, `anchoredFrame`) and the list composition treat `justify` as `left`. In text edit mode the whole layout is stretched by J2 too. The `textLayout` query answers the stretched layout.
- **V161-J4 other paths.** `copyStyle` and `pasteStyle` carry `align` as today. An instance draws its source's alignment. No command, binding or style gains a field.
- **V161-J5 panel.** The choice gains `Justify` after `Right`.
- **V161-J6 format.** The unit raises `FORMAT_REVISION` by one with `{ item: 'V-161 justified text', uses }`, true when a text node has `align: 'justify'`.

## 4. Links (U2)

- **V161-K1 model.** A run may hold `link`, a string of 1 to 2,048 UTF-16 units without a character at or below U+0020 or U+007F, that starts, ASCII letters compared without case, with `http://`, `https://` or `mailto:` and has at least one unit after it. Anything else is `document.invalid-field` at the key. It is written after `case`. The model exports `isTextLink(value)`.
- **V161-K2 one style.** `sameTextStyle`, `textStyleOf` and `textTraitsOf` include the link, so two runs with different links, or one with and one without, stay apart, and no path that copies a run's style drops it.
- **V161-K3 commands.** In `setTextStyle.style`, `setText.style` and the runs of `createText` and `setInstanceText`, `link` is a valid address; in the first two `null` removes it. An invalid one is `editor.invalid-command` at the field. `setTextToolStyle` and `toggleTextStyle` do not take it.
- **V161-K4 typing.** Text that `setText` inserts without a `style.link` holds a link only inside one: when the character before `start` and the character at `end` of the text before the command both hold the same link. So typing at either end of a link, or over the whole of it, gives text without one. `replaceText` (V-154) keeps its rule: a replacement has the style of the match's first character, its link included.
- **V161-K5 what keeps and what drops a link.** A text style, the `fontSize` binding, the case and the weight commands keep each run's link (`withRunTypography` and its like map the style and keep the rest). A text that takes its words from a string variable or a text property is whole in its first run's style (V147), the link included. `copyStyle` copies no link, and `pasteStyle` leaves each character's link as it was. "Select same font" ignores links. A link changes no layout and no scene.
- **V161-K6 panel.** The Text section gains a row "Link" after the row of the style buttons: a text field (placeholder `https://`), acting on the scope. It shows the link all characters of the scope share, "Mixed" when they differ, and is empty when none has one. On commit the panel reads the typed text without the spaces around it: with one of the three starts it is taken as typed; without one, text holding `@` and no `/` gets `mailto:` in front, any other text `https://`. A valid address is one `setTextStyle` over the scope with `{ link }`, and with `underline: true` too when no character of the scope held a link before. An invalid one changes nothing and shows "Enter a web address or an email address." under the field. An empty commit is one `setTextStyle` with `{ link: null }`; the underline stays. When the scope has one link, an "Open" button after the field is an `<a target="_blank" rel="noopener noreferrer">` to it. The row is disabled where the Size field is.
- **V161-K7 exports.** In an SVG, the `<text>` element of each piece of a linked run and its underline and strikethrough bars sit in one `<a href="…" target="_blank" rel="noopener noreferrer">`, the address XML-escaped. PNG, JPEG and PDF have no link. Copy as CSS writes the note `links` when a run has one (section 8).
- **V161-K8 format.** The unit raises `FORMAT_REVISION` by one with `{ item: 'V-161 text links', uses }`, true when a run of a text node or of an instance's `textOverrides` holds `link`.

## 5. Letter spacing for a part of a text (U3)

- **V161-R1 model.** A run may hold `letterSpacing`, in em of its size in `[-1, 10]`, written after `link`. Absent means the node's `letterSpacing`. A value equal to the node's is valid.
- **V161-R2 one style.** `sameTextStyle`, `textStyleOf` and `textTraitsOf` include the key: an absent key and any number differ.
- **V161-R3 port.** `TextLayoutRun` gains the optional `letterSpacing` (em of the run's size); a run without it takes the request's. The editor sets it only for a run that holds the key, so requests of today's documents are unchanged. `text-dom` declares it on that run's spans. The ellipsis of a truncated text is measured with the effective letter spacing of its run; list markers stay at 0. A port that ignores the field lays such a text out with the node's value; `docs/host-api.md` says so.
- **V161-R4 text styles.** A run that holds the key makes the text's typography differ from any style's: `typographyOf` answers null for it (as for runs of two sizes), `retypeset` counts a run that gains, loses or changes the key, so the detach pass ends a `textStyle` binding, and a valid document has no such run in a text with a `textStyle` binding (`document.invalid-field` at `/nodes/<id>/bindings/textStyle`, after V39-S6's checks). Applying a style, a resync and `pasteStyle` remove the key from every run of the text; the copied style holds the first run's effective letter spacing as the node's.
- **V161-R5 commands.** `setTextStyle.style` and `setText.style` take `letterSpacing`: a number in the range sets it, `null` removes it. After a `setTextStyle` that gave the field, when every run of the node holds the key with one value, that value becomes the node's `letterSpacing` and the keys are removed. `setTextProps { letterSpacing }` sets the node's value and removes the key from every run. Runs of `createText` and `setInstanceText` may hold it. `setTextToolStyle` does not take it. Text scaled with its sizes keeps the key (em).
- **V161-R6 panel.** The Letter spacing field acts on the scope: `setTextStyle` over a text selection in text edit mode, `setTextProps` otherwise. It shows the effective value the scope shares and "Mixed" otherwise. V-152's unit rule holds, px being offered when the scope has one size. The Local styles panel is unchanged.
- **V161-R7 other paths.** "Select same font" compares the first run's family, size, weight, italic and effective letter spacing, and the line height (H6). Copy as CSS writes the effective letter spacing of the run it chose. A text of string-variable words has its first run's key (V147).
- **V161-R8 format.** The unit raises `FORMAT_REVISION` by one with `{ item: 'V-161 letter spacing of a run', uses }`, true when a run of a text node or of an instance's `textOverrides` holds `letterSpacing`.

## 6. Line height in px (U4)

- **V161-H1 model.** A text node may hold `lineHeightPx`, page units in `[0.1, 40960]`, written after `lineHeight`. While it is present every line of the text has that height, whatever the sizes of its runs, and `lineHeight` (still required and valid) is not used. The model exports `MAX_LINE_HEIGHT_PX` and the range.
- **V161-H2 text styles.** `Typography` gains the optional `lineHeightPx` with the same meaning, written after `lineHeight` and listed in `TYPOGRAPHY_KEYS`. `typographyOf`, `sameTypography`, `typographyFields`, `withBoundValue` and `retypeset` carry it: a text bound to a style has the style's `lineHeightPx`, or none when the style has none. The text style commands take it as `setTextProps` does (H4).
- **V161-H3 port.** `TextLayoutRequest` gains the optional `lineHeightPx` (page units). With it, every line's `height` is that value and `lineHeight` is ignored; `text-dom` declares `line-height` in px on every run span, multiplied by its reference scale where it uses one. Every request the editor makes for the node carries it: the whole text, the segments and markers of lists, the ellipsis. A port that ignores the field lays the text out by `lineHeight`; `docs/host-api.md` says so.
- **V161-H4 commands.** `setTextProps` and `createText` take `lineHeightPx`: a number in the range sets it; in `setTextProps`, `null` removes it. A `setTextProps` that gives `lineHeight` and no `lineHeightPx` removes `lineHeightPx`, so a caller that knows only the multiple still gets it. Wherever a text's sizes are scaled (a resize that scales, the scale tool, `scaledSpacing`), `lineHeightPx` is multiplied by the factor and held in its range. No binding key is added.
- **V161-H5 panel.** The Line height field of the Text section and of a text style in Local styles shows the unit the text or style stores: px when it holds `lineHeightPx`, else %. The unit button, and a typed `24px` or `120%`, change what is stored, in one step: to px, `lineHeightPx` is the shown px value (the multiple times the first run's size, to two decimals, held in the range) and `lineHeight` stays; to %, `lineHeight` is `lineHeightPx` over the first run's size, held in its range, and `lineHeightPx` is removed. px is offered for a text with several sizes too. With texts of both kinds selected the field shows "Mixed".
- **V161-H6 other paths.** `copyStyle` and `pasteStyle` carry the key with `lineHeight`. "Select same font" compares both. Copy as CSS writes `line-height: <n>px` and counts the lines of a truncated `fixed` text with it. An instance draws its source's key.
- **V161-H7 format.** The unit raises `FORMAT_REVISION` by one with `{ item: 'V-161 line height in px', uses }`, true when a text node or a text style holds `lineHeightPx`.

## 7. Clipboard, instances and variables (all units)

- **Fragments.** A copied text carries the new values and keys in its node, so a paste in the same file or another one keeps them; the fragment's own version does not change. A tab on a build before the unit refuses such a fragment as it refuses every later addition. V-157 carries a text style with `lineHeightPx`, and two styles that differ only in it are two styles.
- **Instances.** A text override stores runs, so it can hold `link` and `letterSpacing`; the node's `align`, `letterSpacing` and `lineHeightPx` are the source's. An override's run without `letterSpacing` takes the source node's value.
- **Variables.** No new binding key. `fontSize` (V147) changes sizes and leaves `lineHeightPx`, links and run letter spacings.
- **SVG import** and pasted plain text make no link, no justified text and no new key.

## 8. Copy as CSS (V-160)

| Value | CSS | Unit |
| --- | --- | --- |
| `align: 'justify'` | `text-align: justify` | U1 |
| a run with `link` | the note `links` (`/* Not in CSS: links */`), once per rule | U2 |
| a run's `letterSpacing` | `letter-spacing` of the chosen run's effective value; the existing note for other styles | U3 |
| `lineHeightPx` | `line-height: <n>px` | U4 |

`tests/v160-copy-as-css/v160-drawn.spec.ts` needs no new property in its list.

## 9. Acceptance criteria and units

Each criterion names its check. Unit tests are `pnpm test:unit`; browser checks are a new suite `pnpm test:v161-text` (`tests/v161-text/`, headless Chromium in the cloud, headed Chrome and Edge on the main PC), with one spec file per unit.

- **V161-A01 nothing changes without the additions (every unit).** For the text fixtures of the m6a, v70, v112 and v115 unit tests, the port requests, placed layouts and SVG texts are deep-equal before and after the unit (a recorded snapshot from main, compared in a unit test).
- **V161-A02 format (every unit).** For the unit's addition: the stamp is written with it and not without it, a document with it reads back equal, a build constant one lower answers `document.newer-version`, and each invalid form of section 3 to 6 answers its code and path (unit).
- **V161-A03 stretch arithmetic (U1).** For 200 seeded random texts (Latin and Korean words, several spaces, LFs, lists, a fake port with fixed advances): the breaks equal those of `left`; on each line that ends by a wrap and has a stretch point, the last non-space cluster ends at `room` within 1e-6 and every non-stretch `advance` is unchanged; every other line equals `left` (unit).
- **V161-A04 justify drawn (U1).** In the studio, a `fixed` text of three paragraphs set to Justify: the `textLayout` query's wrapped lines have `width` equal to the box, the last line of each paragraph does not, the caret placed by a press on a stretched space lands on that space, and the canvas differs from the left-aligned one inside the box (browser, with a screenshot in the record).
- **V161-A05 justify with the other steps (U1).** Lists (the marker stays, the item's lines reach the right edge), paragraph spacing, vertical alignment, a truncated text (the cut line is not stretched, lines above it are), `autoWidth` (as `left`), an auto-height refit keeps its left edge (unit).
- **V161-A06 link model and typing (U2).** K1's valid and invalid addresses (among them `javascript:alert(1)`, `data:`, `HTTPS://A.B`, an address with a space, one of 2,049 units); K4's five cases (before, after, inside, over the whole, over a part to the end); find and replace; a text style applied and a `fontSize` variable followed keep links; `pasteStyle` keeps the target's links (unit).
- **V161-A07 link panel and export (U2).** In the studio: typing `example.com` on a selected text gives `https://example.com` and an underline in one undo step; a range in text edit mode gets a link of its own and the field shows "Mixed" for the whole text; an invalid entry shows the sentence and changes nothing; clearing removes the link; "Open" has the `href`, `target` and `rel`. The exported SVG parses, has one `<a>` per linked piece with the escaped address, and draws the same pixels as without links (browser).
- **V161-A08 run letter spacing in the layout (U3).** With the real port in the browser: a text whose middle word has a run letter spacing of 0.5 em lays that word's clusters out with advances larger by 0.5 em times its size within 0.05 page units, and the other clusters as without it; the m6c agreement check between the layout and the flowed DOM reference passes for a text with two run spacings (browser).
- **V161-A09 run letter spacing rules (U3).** R5's collapse to the node's value, `setTextProps` clearing the keys, `null`, R4 (binding ended by the detach pass, the document check, a style applied removes the keys), copy and paste of style, an instance override (unit).
- **V161-A10 letter spacing panel (U3).** A range in text edit mode changed alone; "Mixed" for the whole text; the whole text set clears the range's value; px shown for one size (browser).
- **V161-A11 px line height in the layout (U4).** With the real port: a text with runs of 12 and 48 with `lineHeightPx: 30` has every line 30 high within 0.05, also with a list, an ellipsis and at device pixel ratios 1 and 2; a change of the run size leaves line tops unchanged (browser).
- **V161-A12 px line height rules (U4).** H4's removal by a bare `lineHeight`, `null`, scaling by 2 and into the range end, text styles (bind, update, resync, detach on a change), copy and paste of style, a `fontSize` variable followed (unit).
- **V161-A13 line height panel (U4).** The unit button stores and converts both ways with the values of H5 in one undo step each, a typed `24px` stores px, the Local styles field does the same and a bound text follows (browser).
- **V161-A14 copy as CSS (each unit its row of section 8).** The rows of the table, and for U1 and U4 the V-160 comparison of the copied CSS with the editor's layout for a justified text and a px line height (existing `test:v160-copy-as-css` plus new cases).
- **V161-A15 clipboard and instances (U2, U3, U4).** A text copied to another document keeps link, run letter spacing and `lineHeightPx`; a text style with `lineHeightPx` arrives with it (V-157 helpers); an instance's text override with a link and a run spacing draws and exports them (unit).
- **V161-A16 no regressions (every unit).** `pnpm check`, `pnpm build`, `pnpm test:unit` and, headed on the main PC, `test:v161-text`, `test:m6b-next-host`, `test:m8-next-host`, `test:v70-text-formatting`, `test:v115-text-case-spacing`, `test:v152-spacing-units` and `test:v160-copy-as-css` pass; U3 and U4 also `test:m6a-next-host` and `test:m6c-next-host`. A new control in the Text section changes the Tab walk of `tests/m8-next-host`; the unit updates it.

| Unit | Content | Revision | Criteria | Packages |
| --- | --- | --- | --- | --- |
| U1 | Justify (section 3, section 8 row 1) | first | A01 to A05, A14, A16 | model, editor-core, ui |
| U2 | Links (section 4, row 2) | second | A01, A02, A06, A07, A14 to A16 | model, editor-core, ui |
| U3 | Run letter spacing (section 5, row 3) | third | A01, A02, A08 to A10, A14 to A16 | model, contracts, text-dom, editor-core, ui |
| U4 | Line height in px (section 6, row 4) | fourth | A01, A02, A11 to A16 | model, contracts, text-dom, editor-core, ui |

One unit at a time, in this order, each in a thread of its own with a code review and the headed run before its merge; every unit touches `parse.ts`, `serialize.ts` and `format-revision.ts`, and U3 and U4 share the port and the spacing field. Each unit updates `docs/host-api.md` (the keys, command fields and, for U3 and U4, the port fields), re-exports new model names through `react` and `ui` (M8-T2), writes its part of `docs/evidence/v161/record.md` and the track row, and gives the user a hand check of its own (steps from an empty canvas, with the words on screen) after the editor is relaunched. U3 and U4 change a shared surface (`packages/contracts`), which this contract's review covers.

## 10. Limits to tell the user, and backlog

- Justify shares room among spaces only: a line without a space (a long word, most Japanese or Chinese text) stays left. Copied CSS says `text-align: justify`, which a browser may draw with other gaps than the canvas.
- A link is data and an underline: the canvas does not open it (the panel's "Open" does), a PDF or PNG has none, and removing a link leaves the underline. A text filled from a variable or a component property is all link when its first part is.
- Letter spacing in px is still computed from the font size (V-152); only line height is stored in px. A run's letter spacing ends a text style on that text.
- A host with a layout port of its own must read the two new fields, or such texts lay out with the node's values.
- A build before a unit refuses documents and copied layers that use its addition (V-121), so the studio on the PC must not go back below a unit's merge once such documents are saved.
- Backlog: letter spacing stored in px; line height "Auto" and per paragraph; links on layers, opened from the canvas (with a host hook) and in PDF; `Ctrl+K`; justify between letters for text without spaces and "justify all lines"; links and letter spacing read by the SVG import; variables for line height and letter spacing; text style overrides in instances (gap audit item 26).

## 11. Questions (recommended option first; all (a) adopted, 추천안 자동 채택 2026-12-29)

- **V161-Q1 where justify is computed.** (a) In the editor, from the port's left layout, as lists and paragraph spacing are: no port change, one arithmetic the tests can state. (b) In the port by CSS `text-align: justify`: gaps the editor cannot predict, and a port change.
- **V161-Q2 what stretches.** (a) Spaces (U+0020, U+00A0) only. (b) Also between letters of text without spaces: needs script rules; backlog.
- **V161-Q3 where a link lives.** (a) On runs, with the other styles of a part of a text. (b) A list of ranges on the node: a second structure every text edit must keep in step.
- **V161-Q4 which addresses.** (a) `http`, `https`, `mailto` only, checked by the model. (b) Any string: an exported SVG could carry a `javascript:` address.
- **V161-Q5 how a link looks.** (a) The panel adds an underline with a new link, a plain style the person can remove. (b) A colour and underline drawn for every link: a look that cannot be turned off. (c) Nothing: links cannot be seen.
- **V161-Q6 typing at a link's end.** (a) Text is linked only inside a link (K4). (b) The link grows with typed text, as an underline does: no way to write on after a link at the end of a text.
- **V161-Q7 a run's letter spacing.** (a) An optional run key over the node's value. (b) Letter spacing moves to every run and leaves the node: every stored document and reader changes.
- **V161-Q8 px line height.** (a) A second key `lineHeightPx` beside `lineHeight`: the old key keeps its meaning and range. (b) A unit key that changes what `lineHeight` means: every reader of the old key would read px as a multiple without an error.
- **V161-Q9 letter spacing in px.** (a) Not stored now (backlog): a run's spacing in em times its size is the px value until the size changes. (b) Stored too: a third port field and a unit per run.
- **V161-Q10 revisions.** (a) One per unit, four in all, so each unit can merge and be used alone. (b) One for all: no unit could merge before the last.
- **V161-Q11 links in PDF.** (a) Not now: a PDF holds text as a picture, and a link needs annotation objects the writer does not have. (b) In U2.

Hard to undo once documents are saved: the key and value names, the address rule of K1, and the split into four revisions.

## 12. Record

- 2026-12-29 (KST): written from main bdbb34e1; no code and no run.
