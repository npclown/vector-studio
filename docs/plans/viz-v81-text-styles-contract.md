# V-81 contract: reusable text styles

Status: ADOPTED 2026-12-24 (r3), Full tier (an optional document field, a binding key, commands, product behavior). Visualization-track item [V-81](d9-visualization-track.md#status-index). It takes text styles from the known limits of the [V-39 contract](viz-v39-styles-variables-contract.md#8-known-limits-disclosed) ("V-39" below). The user asked on 2026-12-24 that new work keep starting that day with recommended options and no approval step ("사용자 승인을 기다리지 말고, 추천사항으로 진행하고 추천사항으로 진행한건 따로 정리해줘. 오늘 25일 되기 전까지는 일을 하다면 새로운 일을 계속 진행해."); the item itself was picked from the list of missing features. Questions V81-Q1 to Q7 (section 7) take the recommended option.

Amended 2026-12-24 by [V-88](viz-v88-effect-styles-contract.md): `updateTextStyle` takes `ids`, and the `Text style` menu gets `Update a style` (E1, U1, Q7, section 6).

Amended 2026-12-28 by [V-147](viz-v147-variables-sizes-text-contract.md), unit U1: a text has a `textStyle` or a `fontSize` binding, not both; whatever binds a text style removes the other (S3, E1, E3).

Amended 2026-12-30 by [V-161](viz-v161-text-justify-links-spacing-contract.md) U4: a text style may hold `lineHeightPx`, after `lineHeight`; equality, following, detaching, the commands and the panel carry it, and such a line height does not follow the style's size (S1, S2, S4, E4, section on limits; V161-H2).

Amended 2026-12-30 by [V-161](viz-v161-text-justify-links-spacing-contract.md) U3: a text with a run that has a letter spacing of its own equals no text style, and applying or following a style removes such values (S2, E1, E3; V161-R4).

Amended 2026-12-31 by [V-172](viz-v172-instance-text-style-overrides-contract.md), unit U1: a `typography` in an instance's overrides may name a text style and then holds its values (S2; V172-S2); `updateTextStyle` rewrites and `removeTextStyle` frees it on every instance (E3; V172-K2). E5 is unchanged: it is about the runs of text overrides.

A text style is a third table beside colour styles and variables, and applying one is a V-39 binding. Every V-39 rule holds for it unless this contract says otherwise. As there, a styled text keeps its concrete values, so the projector, layout, renderer and exports do not change.

## 1. What a user can do

- Save a text's look (font, size, weight, italic, letter spacing, line height) as a named style.
- Apply it to other texts from a menu in the Text section. The section shows which style a text uses.
- Edit the style once in the Local styles panel: every text that uses it changes, on every page, and so do texts in component instances whose words were changed but whose look was not.
- Change one of these properties on a text directly, and that text leaves the style and keeps its look, as with a colour style. Colour, underline, strikethrough, alignment, sizing and lists are not part of the style, so they can differ from text to text.
- Delete a style: its texts keep their look.

## 2. Document (`model`, schema v8)

**V81-S1 the table.** `DocumentV8.textStyles?`, 1 to 1,000 entries when present, in panel order, removed with its last entry:

```ts
type Typography = {
  family: string; size: number; weight?: TextWeight; italic?: true;
  letterSpacing: number; lineHeight: number;
};
type NamedTextStyle = { id: string; name: string } & Typography;
```

Each field has the rules, range and default dropping of the text field it names: `family`, `size`, `weight` and `italic` of a run (M6a-S1, V49-S1, V70-S2), `letterSpacing` and `lineHeight` of a node. There is no `bold` key. `id` and `name` follow V39-S3, and the IDs join its uniqueness set and the ID sources.

**V81-S2 the binding.** `BindingKey` gains `textStyle`, last in the order, allowed on text nodes. Its reference is `{ style }` naming a text style. The property it binds is the text's typography: `family`, `size`, weight and italic of **every** run, and the node's `letterSpacing` and `lineHeight`. It is equal when all six are (an absent weight is 400, an absent italic false). `text` (the colour) and `textStyle` are independent and a text can have both.

**V81-S3 validation.** V39-S6 with the new table: its shape is checked after `colorStyles`; IDs are claimed in the order colour styles, text styles, variables, modes; the node rule stays V39-S6's, `{ style }` or `{ variable }` under any key. In the document check, a `{ style }` that names neither a colour style nor a text style, or a `{ variable }` that names no variable, is `document.dangling-reference`. An existing target of a kind the key does not take (only `textStyle` takes a text style, and it takes nothing else), or a value that differs, is `document.invalid-field` at the binding.

**V81-S4 serialization.** `textStyles` follows `colorStyles` and precedes `variables`. An entry's keys are `id`, `name`, `family`, `size`, `weight`, `italic`, `letterSpacing`, `lineHeight`. Documents without the field do not change bytes. It is read only at v8, and clipboard fragments carry no `textStyles` key of their own (V39-S8); since [V-157](viz-v157-paste-styles-across-files-contract.md) the used styles are in their `tables` key.

## 3. Editor (`editor-core`)

**V81-E1 commands.** Each is one undo step, and none when nothing changes. `T` is `Typography` with `italic?: boolean`; both commands accept `weight: 400` and `italic: false`, which store nothing. An `undefined` field counts as absent.

| Command | Effect | Returns |
| --- | --- | --- |
| `createTextStyle { name, style: T }` | appends a style | `[id]` |
| `updateTextStyle { id, name?, style?: Partial<T> }` | renames or changes the given fields, then resyncs (V39-E1) | `[]` |
| `removeTextStyle { id }` | removes it; its bindings are dropped and the texts keep their look | `[]` |
| `bindProperty { ids, key: 'textStyle', ref }` | V39-E2 with the new key: applies the style, or with `null` detaches | the listed nodes it changed (instances changed by E5 are not returned, nor by `pasteStyle`) |

**V81-E2 failures.** In V39-E3's order: a bad `name`, `editor.invalid-command` at `/name`; then `editor.invalid-command` for a `style` that is not an object or is empty (`/style`), for its first unknown key, for its first bad or, on create, missing field in V81-S4's key order (`/style/<key>`), and for a given `size` below the authored floor of 0.5 (`/style/size`, M6a-Q19); then an unknown `id` (`editor.unknown-style`); then, on create, `editor.table-limit`; then the draft's checks. A `style` whose fields are all `undefined` is empty. The floor applies only to a size that is given: a loaded style with a smaller size can be renamed, changed in other fields and applied, and its size is written as it is. An ID that names no text style is `editor.unknown-style` for update and remove (a colour style's ID included, and a text style's ID in the colour style commands). In `bindProperty` an ID in neither table is `editor.unknown-style`, and one in the table the key does not take is `editor.binding-type`; a `{ variable }` with `textStyle` is `editor.unknown-variable` when it names none, else `editor.binding-type`. The 1,001st style is over the limit.

**V81-E3 applying.** Setting the typography rewrites every run, keeps each run's text, colour, underline and strikethrough, merges runs that became equal (M6a-S1), and sets the two node fields. Text, lists, alignment and sizing stay. When one of the six values changed on any run or on the node, an `autoWidth` or `autoHeight` text is then refit as after `setTextStyle` (M6a 6.3), with its growth anchor kept, and auto layout around it follows. Without a layout port, such a refit fails the whole command with `editor.no-text-layout`; binding a text that already looks like the style needs no port and moves nothing.

**V81-E4 detaching.** V39-E4 with S2's equality. So `setTextStyle`, `toggleTextStyle` or typed text that changes family, size, weight or italic on any part of a text, a `setTextProps` of letter spacing or line height, and a scale that changes the font size detach the text from its style and keep its look. A colour, an underline, a strikethrough, plain typing, a list or an alignment does not. Undo restores the binding.

**V81-E5 instance texts.** An instance's text override holds its own runs (M7-T3) and no binding. When `updateTextStyle`, `bindProperty` or a `pasteStyle` that binds `textStyle` rewrites a text node whose runs all shared one family, size, weight and italic, every override of that node, in any instance of the document, whose runs all have those same four values takes the new ones, by E3's run rule. An override with another look keeps it. This is in the same undo step. In a `pasteStyle` it holds whatever the order of `ids`, also when an instance is itself a target: it gets both the paste and the new override runs. `removeTextStyle`, `ref: null` and direct edits such as `setTextStyle` change no override, so M6a section 9's rule that overriding freezes the style still holds for them.

**V81-E6 copies.** Duplicate, detach instance and paste carry the binding and keep it only where it holds (V39-E4, E5). Copy style (V-54) carries `textStyle` from a text to a text as it does `text`: with the style's current values when it still exists, else with the copied look and no binding; a copied unbound text clears the target's.

**V81-E7 cost.** A command makes one pass over the nodes to find the texts to rewrite, one pass over the instances for E5, and one synchronous layout per automatic text whose typography changed.

## 4. UI (`ui`)

**V81-U1 the Text section.** For selected texts (not a text still being created) its first row is `Text style` (test ID `text-style`): V-39's chip with the style's name when every selected text shares one, `Mixed` when they differ, and V-39's menu with the text styles (name, then for example `Inter 16`), `Create style` and `Detach`. The menu works on one or several selected texts. Opening it in text edit mode ends that mode, as the text colour's style menu does, and it then works on the whole text. `Create style` takes the first selected text's typography, from its first run, names the style `Text <n>`, and binds the selected texts to it; as in V-39 these are two undo steps. It is left out when that run's size is below 0.5.

**V81-U2 the Local styles panel.** A `Text styles` group follows `Colour styles`: a row per style with its name (editable), a summary such as `Inter 16 Bold`, an `Edit` toggle and a delete button. `Edit` opens the fields Family (V-69's font list), Size, Weight, Italic, Letter spacing and Line height, with the limits of the Text section, each a single `updateTextStyle`. `+` adds a style named `Text <n>` with the text tool's current family, size, weight and italic, letter spacing 0 and line height 1.2.

Labels and captions follow V-62, and test IDs follow the colour style rows: `text-style-<n>-…` for `style-<n>-…`, and `add-text-style`.

## 5. Acceptance criteria

- **V81-A1** S1 to S4: round trips and key order; each bad value's path; defaults dropped; IDs shared with every other table, page and node refused; each S3 code; a v7 document and a fragment with the field refused; unchanged bytes without it.
- **V81-A2** E1, E2: every command, every failure in order, a loaded style below 0.5 that is renamed, edited in another field and applied, one undo step, none without a change; `validateDocument` passes after each command.
- **V81-A3** E1, E3 with the fake port: a style edit restyles texts on two pages, refits both automatic sizings with each alignment's anchor, moves auto-layout siblings, keeps colour, underline, strikethrough, lists and text, and merges runs; without a port it fails and changes nothing, but binding a text of equal look succeeds; one layout per automatic text whose typography changed and none for others (E7); fresh IDs avoid the table's.
- **V81-A4** E4: each detaching edit (`setTextStyle`, `toggleTextStyle`, typed text with another style, `setTextProps`, a scale) and each non-detaching edit of the list, in and outside text edit mode and inside a gesture; undo and redo.
- **V81-A5** E5: overrides that follow and that do not, on several instances and pages, for a style edit, a first apply and a pasted style, also when the instance is pasted onto in the same command; an override that comes to match; an override carried by a variant switch; `removeTextStyle`, `ref: null` and `setTextStyle` leave overrides alone; undo.
- **V81-A6** E6: duplicate, paste in the document and into another one, detach instance (plain and scaled), copy style in its three cases and across a `loadDocument`.
- **V81-A7** U1, U2: models and markup, for one, several and mixed texts, for a text being created (no row), and each field's command; `Create style` in two undo steps and absent below 0.5; opening the menu ends text edit mode (browser).
- **V81-A8** the new types and commands are exported with TSDoc and are in the API list tests; `host-api.md` and `requirements.md` describe them.
- **V81-A9** headed, main PC, Chrome and Edge, through the coordinator: in the studio, create a style from one text, apply it to a second, change its size and family in the panel, and check that both texts change on the canvas and in a PNG export; detach by a direct edit; delete. The V-39, V-49, V-70, V-69, V-62, V-54 and m8 specs still pass.

## 6. Disclosures

- A style covers a whole text node, not a part of it. Making one word bold detaches the text from its style (Q2, Q3).
- To change a style from a text, edit it in the Local styles panel; there is no "update style from this text".
- An instance text that already looks different from its source before the first apply does not follow (E5). The match is by value: if a style passes through 20 px while it is edited from 16 to 24, an override that was already 20 px follows from then on.
- An instance text with its own words follows the text style of its source but not its colour style, which V-39 leaves out.
- After a variant switch, a carried text follows the new variant's style only if it already looks like it.
- A host that applies a style in text edit mode leaves an armed typing style (V49-E2) as it is, so the next typed character can detach the text.
- Pasting into another document detached (V39-Q6) until 2026-12-29; since then the text style comes along ([V-157](viz-v157-paste-styles-across-files-contract.md)).
- Line height and letter spacing are relative to the font size here, so a style's values scale with it.
- Styles cannot be reordered or grouped, and a style's field cannot be bound to a variable.
- The font list's `In this document` group names the fonts of texts, as V69-F2 says; a font only a text style uses is not in it until a text follows the style.
- Effect styles are not included (Q7).
- A build from before this change rejects documents with the new keys. No build has been released.

## 7. Questions (adopted as recommended, 2026-12-24)

- **V81-Q1 storage.** (a) A V-39 binding beside concrete values (recommended: nothing that reads documents changes). (b) A reference resolved by readers. Adopted (a).
- **V81-Q2 extent.** (a) The whole text node (recommended: letter spacing and line height are node fields here, and V-39's text colour binds the whole node). (b) Per run, as Figma does, which would need those fields on runs. Adopted (a).
- **V81-Q3 direct edits.** (a) Detach the text (recommended: V39-Q2). (b) Keep the binding and remember the differences. Adopted (a).
- **V81-Q4 what a style holds.** (a) Font, size, weight, italic, letter spacing, line height (recommended: underlining or striking a word must not detach its text). (b) Underline and strikethrough too. (c) Colour too. Adopted (a).
- **V81-Q5 instance texts.** (a) Overrides that still look like the source follow (recommended: a button label with its own words is the main use of a shared style). (b) Overrides never change. Adopted (a).
- **V81-Q6 names of the commands.** (a) `createTextStyle` and so on, as the colour style commands (recommended). (b) New words, since `setTextStyle` already sets a run's style. Adopted (a); `host-api.md` tells them apart.
- **V81-Q7 effect styles.** (a) Leave them out (recommended: they need their own binding value, equality and row controls). (b) Add them here. Adopted (a).

## 8. Amended documents and units

This contract owns its changes to V-39 (S3 to S7, E1 to E4, U2, U4 and the limits in section 8), V-54 (S6, E2) and section 9 of the M6a contract (overriding freezes style, lifted only by E5). They get a pointer here, and `requirements.md` and `host-api.md` are updated with the code.

- **U1** the document and editor parts (sections 2 and 3). It starts when the last document change of V-71 (U3) and of V-78 has merged.
- **U2** the UI, the browser spec and the headed run.

## 9. Record

- 2026-12-24, independent review of r1: NOT READY, one must-fix (S3 and E2 contradicted themselves about variables), eleven should-fix, five nits. All applied in r2 except a change to the armed typing style, which section 6 discloses instead, and a note on name clashes in the parser, left to U1.
- 2026-12-24, second review (r2): READY WITH FOLLOW-UPS, five should-fix and seven nits, all applied: V39-E3's failure order, returned IDs, a paste onto a text and its instance, amended rules and missing criteria.
- 2026-12-24, independent review of the U1 implementation: READY WITH FOLLOW-UPS, no blocking item. Applied: an instance text keyed `__proto__` made the E5 pass fail; tests for a refit by spacing or line height alone, every alignment, committed gestures, scale undo and overrides on another page; exact error paths and range bounds; comments. Left to U2: the panel model does not read the table yet. The changes made after the review were not reviewed again.
- V81-A1 to A6 and the API lists of A8: `tests/unit/v81-text-styles.test.ts` and `tests/unit/m8-u6-host-api.test.ts` pass. A7 and A9 are below.
- 2026-12-24, independent review of the U2 implementation: READY WITH FOLLOW-UPS, no blocking item. Applied: leaving the style's font field ends the edit mode of a text still being created; the family change is measured in the export and on the canvas; one undo step per field, the menu on two texts and the size floor are tested in the browser; the group of the Bold to Bullet list buttons is now named `Text formatting` for assistive technology, since the menu is `Text style`; the font list limit is in section 6. The changes made after the review were not reviewed again.
- V81-A7: `tests/unit/v81-text-styles-ui.test.ts` and `tests/v39-styles/v81-text-styles.spec.ts` pass (headless Chromium). They also ran headed, see the next entry.
- V81-A9, 2026-12-24, main PC at fd1c24817aadce640ae02deb2e9e411f561c012a, fresh clone after install and build: 154 of 154 passed. Chrome and Edge each: v39-styles 5/5 (four V-81 tests), v49-text-styles 6/6, v54-copy-style 1/1, v62-panel-names 5/5, v69-font-list 17/17, v70-text-formatting 6/6, m6b 19/19, m8 18/18. The PC had some real key input during the run.
