# V-112 contract: numbered lists and list levels

Status: DONE 2026-12-25 (reviews and results in section 10), amended by [V-115](viz-v115-text-case-spacing-contract.md) (V115-T4: a cut text's ellipsis counts toward V112-R1's cluster bound after the markers), Full tier (two optional keys of schema v8's paragraph entries, document and editor commands, key bindings, product behavior). Visualization-track item [V-112](d9-visualization-track.md#status-index), the coordinator's pick from the ranked gap list under the user's instruction of 2026-12-25 to keep going overnight. It extends the bullet lists of [V-70](viz-v70-text-formatting-contract.md) and lifts that contract's disclosure "numbered lists, nested levels … are not included". Questions V112-Q1 to Q7 (section 7) take the recommended option under the user's standing rule of 2026-10-24 (추천안 자동 채택).

Everything V-70 states about lists holds unless a rule here names what it changes. A document without the new keys reads, lays out, draws and exports exactly as before (V112-A1, A3).

## 1. What a user can do

- Turn paragraphs into a numbered list and back with a button or Ctrl/Cmd+Shift+7, beside the bullet list of V-70. A numbered item becomes a bullet item, and the reverse, with one press.
- Move list items one level in with Tab and one level out with Shift+Tab while editing the text, up to five levels. Each level is indented further than the item it stands under and has its own marker: `•`, `◦`, `▪` for bullets and `1.`, `a.`, `i.` for numbers.
- Enter continues the list at the same level. Enter on an empty item moves it one level out, and at the first level ends the list.
- Numbers are worked out from the paragraphs, never stored, so inserting, deleting and moving items renumbers the rest.
- Both are saved, copied, undone, drawn on the canvas and kept by every export.

## 2. Document (`model`, schema v8)

**V112-S1 entries.** A paragraph entry (V70-S4) is `{}`, `{ "list": <kind> }` or `{ "list": <kind>, "level": <n> }`, keys in that order. `<kind>` is `bullet` or `number`. `level` is an integer from 2 to 5; absent means the first level, and an input `1` is accepted and dropped. Any other `list` is `document.invalid-field` at `/paragraphs/<k>/list`, checked first; any other `level` value, and a `level` on an entry without `list`, at `/paragraphs/<k>/level`. `paragraphs` is still stored only when some paragraph has a list. `TextOverride` and V70-S5 do not change: an overridden text takes the source's entries by index, levels and kinds included.

**V112-S2 versions.** The keys are read only at v8, as V70-S6. They are additions under the [v8 rule](viz-schema-v8.md): a v8 document written before them holds neither and reads unchanged, byte for byte.

**V112-S3 room for the next items.** Letter case will be a run key, paragraph spacing and truncation node keys, as Figma scopes them; none needs the paragraph entry. The entry stays an object so that a later per-paragraph value has a place.

## 3. Layout and drawing (`editor-core`)

**V112-L0 list paragraphs.** Throughout V70-L3, "bullet paragraph" reads as "list paragraph": a `number` paragraph is a segment of its own (rule 1) with an indent and a marker.

**V112-L2 numbers.** The *run* of a `number` paragraph at level `L` is the maximal sequence of paragraphs around it that holds no plain paragraph, no list paragraph at a level below `L` and no `bullet` paragraph at level `L`; the start and the end of the text end it too. Its number is 1 plus the count of `number` paragraphs at level `L` before it in its run. Deeper paragraphs in a run do not count and do not restart it. So an outer list goes on after a nested one, and a nested list starts at 1 under each outer item.

**V112-L1 indent.** V70-L3 rule 2 becomes: the indent of a list paragraph is `e × s`, with `s` as there and `e`, in ems, the sum of its own *slot* and one slot for each level above it. A bullet's slot is `LIST_INDENT`. A number's slot is `LIST_INDENT + LIST_NUMBER_STEP × max(0, c − 2)`, with `LIST_NUMBER_STEP` = 0.7 and `c` the greatest count of characters among the marker texts (L3) of the `number` paragraphs at its level in its run. The slot of a level above is that of the nearest list paragraph before it at that level, when no plain paragraph and no paragraph at a lower level stands between them; a level without one counts `LIST_INDENT`. So the items of one numbered list that start at one size share one indent, which grows when the list reaches a longer number; an item is always further right than the item it stands under; and a bullet at the first level has the indent it has today. The marker's slot is the last `slot × s` of the indent.

**V112-L3 marker text.** A bullet's marker is `•` at levels 1 and 4, `◦` (U+25E6) at 2 and 5 and `▪` (U+25AA) at 3. A number `n` is written in decimal at levels 1 and 4, as lower-case letters at 2 and 5 (`a` to `z`, then `aa`, `ab`, …) and as lower-case Roman numerals at 3 (decimal from 4,000 on), followed by `.`.

**V112-L4 marker place.** V70-L3 rule 5 holds for every marker (style, cache, letter spacing 0, baseline of the paragraph's first line), with the marker's text of L3. A bullet is centred in its slot by its first cluster's advance, as today. A number of width `w`, the sum of its clusters' advances, starts at `max(left − slot, left − LIST_NUMBER_GAP × s − w)` with `LIST_NUMBER_GAP` = 0.4: it ends a gap before the text, and the gap shrinks before the number leaves its slot. A marker of the placed layout holds its clusters (`text`, `x`, `advance`) in place of one glyph.

**V112-R1 scene.** V70-R3 becomes: the projector emits each marker as one scene run of the marker's clusters before its paragraph's runs. The markers kept are the longest prefix, in text order, whose clusters fit in `SCENE_TEXT_MAX_CLUSTERS` with the text's; no marker is cut. The renderer and `contracts` do not change, and the exports follow the scene as they do for bullets.

## 4. Editor (`editor-core`)

**V112-E1 `setTextList`.** `list` also takes `'number'` (V70-E4). A touched paragraph that is already a list keeps its level; `null` clears list and level.

**V112-E2 `indentTextList { id, start, end, by }`**, a document command. `by` is `1` or `-1` (else `editor.invalid-command` at `/by`); the other checks are `setText`'s. Each list paragraph the range touches (V70-E4's rule) moves `by` levels, kept within 1 to 5. Plain paragraphs do not change. No change records no step.

**V112-E3 `toggleTextList { list }`.** `list` is `'bullet'` or `'number'`. V70-E5 holds with "is a bullet" read as "is a list of kind `list`": the touched paragraphs become `list` when any is not, else plain. On a pending node the pending state's `list` becomes `list`, or is removed when it already is `list`; the node's first text makes every paragraph it creates a list of the pending kind. The action's `args` take both kinds; `Mod+Shift+&` (Shift+7 on US and Korean layouts) and `Mod+Shift+7` are bound to `number`, as V70-E5 binds the bullet keys.

**V112-E4 `shiftTextListLevel { by }`**, an editor command and a built-in action with `args: { by: 1 | -1 }`, without a default chord. It runs V112-E2 as one step: in edit mode over the selection or the caret's paragraph, keeping the selection, and a merge break when a paragraph changed; outside edit mode over the whole text of every selected text node that is not locked. On a pending node it does nothing. It ends a composition first, as `toggleTextList` does. A chord a host binds to it runs in edit mode too, through the route of V49-E3, and a held key repeats (it is not one of the once-per-press actions).

**V112-E5 Tab.** In text edit mode, rule 5 of M6b section 5.1 changes: Tab runs `shiftTextListLevel { by: 1 }` and Shift+Tab `{ by: -1 }`, a held key repeating. A Tab that reaches rule 5 is consumed whether or not a paragraph changed, as it is today; Escape leaves edit mode as before. A chord that a host binds itself, Tab included, goes by V49-E3's route before every rule, as today. Otherwise rule 1 still comes first: a Tab keydown that the browser reports as part of a composition (`Process`, `isComposing`, keyCode 229) is left to text input and changes no level, as today; a plain Tab keydown after it acts. The canvas's Tab rules outside edit mode ([V-93](viz-v93-select-inner-contract.md) K2, K3) do not change, and the keymap has no new Tab binding.

**V112-E6 Enter and Backspace.** V70-E7 holds for both kinds, with one change: Enter in an empty list paragraph above the first level moves it one level out (its own step, caret kept); at the first level it clears the list. Backspace at the first offset of a list paragraph clears its list and level.

**V112-E7 through edits.** V70-E6 copies whole entries, so a new paragraph takes kind and level. `createText` takes the entries of V112-S1 through the model. Copy style still leaves lists alone.

## 5. Panel and lists of commands (`ui`)

**V112-U1.** The Text section gains a `Numbered list` toggle (`text-numbered-list`) after `Bullet list`, with the same focus rules, on the pending section too. Each of the two is pressed when every touched paragraph is a list of its kind, and mixed when only some are.

**V112-U2.** The shortcut list and the command search name `Numbered list`, `Increase list level` and `Decrease list level` in the Text group; the two level entries need a selection. The shortcut list shows `Tab` for `Increase list level` and `Shift+Tab` for `Decrease list level` in its Text group, as fixed keys beside any chord a host binds (they work unless the host binds Tab itself to a text action); the command search shows only keymap chords, so none by default.

## 6. Acceptance criteria

- **V112-A1** S1, S2: round trips and key order; `level: 1` dropped; each bad value's path, a level on a plain entry; v7 refusal; the bytes of documents with bullets alone, written by `main` at f03f5c8a, unchanged after a read and write; an override shorter and one longer than a numbered source; copy and paste of a text with numbers and levels, and their refusal in a fragment below v8.
- **V112-A2** L1 to L4 with the fake port: indents at each level; numbering across nested, mixed and broken lists; marker texts at every level, past `z` and at 4,000; the shared slot of a run that reaches 10 and 100 items; with a port whose marker characters advance 0.7 × `s`, every number of such a list starts at or right of the box's left edge, and with wider ones at its slot's start; a nested item under a widened list, and under long Roman numerals, is further right than its parent; the number's place with the three alignments and a vertical alignment; hanging wraps at level 3; `autoWidth` width with levels.
- **V112-A3** For a set of bullet documents the placed layout, its markers' positions and the scene content equal those `main` at f03f5c8a gives (a committed fixture made there).
- **V112-A4** R1: a number's scene run and style; the cluster cap leaves whole markers out.
- **V112-A5** E1 to E7: every branch and error path; levels kept through kind changes; Tab and Shift+Tab in edit mode with a caret, a selection over mixed paragraphs, no list, a pending node, at both ends of the range, and held; Tab outside edit mode still selects siblings and still passes on by V-93's rules; Enter and Backspace at each level; undo steps; Korean composition in a numbered item; a 229 Tab changes neither level nor composition, and a plain Tab after `compositionend` moves one level; a host-bound chord in edit mode, held; no merge break from a Tab that changes nothing; locked nodes. The route assertion of rule 5 in `tests/unit/m6b-u4-text-input.test.ts` changes with E5.
- **V112-A6** U1, U2: panel states and commands, names of the new actions, greyed entries.
- **V112-A7** headed, main PC, Chrome and Edge, through the coordinator, with input sent by Playwright to its own page only: in the studio, make a numbered list by button and by key, nest it with Tab, and check captured pixels (ink in the marker slot of each level, the text's left edge per level) on the canvas and in the SVG and PNG exports, with a list of ten items so that `10.` is checked inside the text's box. The v70, v49, m2, m6b, m6c, m8, v93, v94 and v98 specs still pass.
- **V112-A8** cloud, software GPU: one bullet document saved by `main` at f03f5c8a, drawn by a build of that commit and by this branch in the same browser, gives the same canvas pixels (recorded in section 10).

## 7. Questions (adopted as recommended, 2026-12-25)

- **V112-Q1 where levels are stored.** (a) A `level` key on the paragraph entry (recommended: V70-Q2 foresaw it, and an empty item can hold it). (b) Tab characters in the text. Adopted (a).
- **V112-Q2 which paragraphs have a level.** (a) List paragraphs only (recommended: Figma's Tab does the same, and a plain indent can be added later without breaking this). (b) Every paragraph. Adopted (a).
- **V112-Q3 numbers.** (a) Computed from the paragraphs (recommended: nothing to keep in step). (b) Stored, or a stored start value. Adopted (a); a start value can be added to the entry later.
- **V112-Q4 markers per level.** (a) Figma's cycle of three bullets and of decimal, letters and Roman numerals (recommended). (b) One bullet and decimals at every level. Adopted (a).
- **V112-Q5 depth.** (a) Five levels, as Figma (recommended). (b) No limit. Adopted (a).
- **V112-Q6 Tab in a text without lists.** (a) Still a consumed no-op (recommended: no surprise for existing texts, and tab characters are not part of the text model). (b) Indent the paragraph. Adopted (a).
- **V112-Q7 controls for levels.** (a) Tab, Shift+Tab and two commands in the command search (recommended: as Figma, and no change to the panel's Tab order beyond one button). (b) Two more panel buttons. Adopted (a).

## 8. Disclosures

- When a numbered list reaches a longer number (10, 100, or a long Roman numeral), the text of all its items moves right by 0.7 × size a character. A font whose digits are wider than that lets the number reach left of its slot.
- Each distinct number is a layout request of its own, where all bullets of one style share one; a text of thousands of numbered items fills the layout cache sooner. No performance claim is made.
- `◦` and `▪` come from a fallback font when the text's font lacks them, so their size can differ from `•`.
- Typing `1. ` or `- ` does not start a list, a list cannot start at another number, and there are no other numbering styles.
- A level has no key outside edit mode, where Tab selects siblings; the command search runs it there. In the studio, opening the command search ends text edit mode, so its level entries move every list item of the selected texts.
- A Tab keydown that is part of a composition changes no level and is left to the browser, as before this change. Whether a Korean IME then sends a plain Tab (which would move the level) depends on the IME; not checked with a physical keyboard (a hand check for the user).
- On a pending node (no text yet) Tab does nothing, and its first item starts at the first level.
- Text copied out of edit mode has no numbers, and an exported list imported from SVG comes back as separate texts (as V-70's bullets).
- A build from before this change rejects documents that use `number` or `level`. No build has been released.

## 9. Amended documents

This contract owns its changes to V-70 (S4, L3 rules 1, 2 and 5, R3, E4, E5, E7, U1 and the second disclosure of its section 9, which no longer holds for numbers and levels), M6b (section 5.1 rule 5; the M6 plan's summary of that rule keeps its wording), V-94 (the shortcut list's names and fixed keys) and V-98 (the searched names). `requirements.md` (Text) and `host-api.md` are updated with the code, and the amended contracts carry a pointer here.

## 10. Record

- Contract review r1 (2026-12-25): NOT READY, one blocking finding (numbers of two digits left the text box and were cut by exports), seven should-fix and nine nits; all applied in r2. The blocking one changed L1 and L4: a numbered list shares a slot that grows with its longest number.
- Implementation (2026-12-25, cloud container, Node 24.22.1): `pnpm check` passes (391 files, 8,590 unit tests after the review fixes). A1 to A6 are in `tests/unit/v112-list-levels.test.ts` (35 tests) and `tests/unit/v112-main-bullets.test.ts`, whose fixture `docs/evidence/v112/main-f03f5c8a-bullets.json` was written by `main` at f03f5c8a before any source change (A3). The V-70 unit tests read a marker's first cluster where they read the marker, and one V-70 and one M6b assertion follow the new values (`number` is a kind; rule 5 is `level`).
- Headless Chromium in the cloud (`M8_NEXT_HOST_CHROMIUM`, `M2_…`, `M6B_…` set to `/opt/pw-browsers/chromium`): `test:v112-list-levels` 3/3 (document, layout, PNG and SVG export; no canvas pixels), `test:m8-next-host` 18/18, `test:m2-next-host` 6/6, `test:m6b-next-host` 19/19, `test:v70-text-formatting` 6/6, `test:v49-text-styles` 6/6, `test:v93-select-inner` 4/4, `test:v94-shortcuts` 6/6, `test:v98-command-search` 10/10. The M6b spec pressed F2 as its unbound key, which V-94 bound; it failed on `main` too and now presses F9.
- A8 (2026-12-25, cloud, Chromium with SwiftShader, 760 × 812 canvas): `node tooling/v112-canvas-capture.mjs <origin> <output>` draws one text of a plain and three bullet paragraphs in three run styles and prints the SHA-256 of the canvas's bytes. A `next start` of a build of f03f5c8a and one of this branch, with the same kernel WASM, both give `6938d7667067d34fd01edbdbe433198180427d693de43212ee340c6fee73876c` (4,709 dark pixels). With a third argument of `1` the tool adds numbered and nested lists; [canvas-cloud.png](../evidence/v112/canvas-cloud.png) is that picture on this branch (the canvas from (100, 100), 640 × 620).
- A7 (headed, main PC, 2026-12-25 09:01:22 to 09:25:23 KST, commit f834ab0a, run by the PC thread and reported through the coordinator): 280/280 with no repeats, kernel WASM 570,676 bytes, input by Playwright to its own page only. Chrome and Edge each: `test:v112-list-levels` 3/3 (with canvas pixels), `test:v70-text-formatting` 6/6, `test:v49-text-styles` 6/6, `test:v93-select-inner` 4/4, `test:v94-shortcuts` 6/6, `test:v98-command-search` 10/10, `test:m8-next-host` 18/18, `test:m6c-next-host` 54/54, `test:m6b-next-host` 19/19, `test:m2-next-host` 6/6, `test:v39-styles` (with the V-81 tests) 8/8. The run was before the sync with #682; `pnpm check` passes on the synced commit (395 files, 8,703 tests).
- Older document (same run, both browsers): a page made in a build of 8247ea63 with a three-item bullet list (one item Korean), a wrapping fixed-width bullet list, a bold text and a plain text opens as restored, with a byte-identical canvas picture and the same stored document; the numbered list button then turns the three items to `number`.
- Limit, read from the older parser and not run: a build before this change refuses a document that holds a numbered list or a level.
- Not checked: Tab during a physical Korean IME composition (a hand check for the user).
- Implementation review (2026-12-25, commit 80f4302), also the contract's r2: READY WITH FOLLOW-UPS, no blocking finding; four should-fix and eight nits, all applied. The first changed L1: a level above now counts the slot of the list it belongs to, since a nested item could stand left of its parent under a list of ten items or long Roman numerals. The others: pointers in V-94 and V-98, the A8 procedure as a committed tool, and layout tests with characters 0.7 em and 1 em wide. The reviewer's own checks: 20,000 random bullet texts with no difference from `main`'s source, and 50,000 paragraph sequences against a second version of L2.
