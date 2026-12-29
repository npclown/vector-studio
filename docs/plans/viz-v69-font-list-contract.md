# V-69 contract: choose a font from a list

Status: DONE 2026-12-24 (#630), with the hand check of V69-A4 open (section 6), Full tier (user-visible behavior). Visualization-track item [V-69](d9-visualization-track.md#status-index). The user asked for it on 2026-12-24 ("빠진 기능들도 … 동시에 작업해", to a list whose item 3 is "글꼴 목록(지금은 이름을 직접 입력)": a font list, because today the name is typed). The choices in section 5 are adopted as recommended under the user's standing instruction of 2026-10-24 (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

The Text section's Font family field takes a typed name. A person has to know the exact name, and a wrong one is accepted silently: the text is drawn in a fallback font.

## 2. Behavior

**V69-F1 field.** Font family stays a text field with its label, mixed value and disabled rules, and becomes a combobox. Its visible name is V-62's `Family`. A small arrow button (`Show fonts`, `font-list-button`) beside its right edge opens and closes the list; ArrowDown or ArrowUp in the field, and typing, open it too. Opening puts the focus in the field, with its text selected when the button or an arrow key opened it. While the list is open the focus stays in the field: a press anywhere in the list, its scrollbar included, does not move it.

**V69-F2 list.** Two groups: *In this document* (families of the text layers of every page, symbols included) and *All fonts* (sorted, one row per name, ASCII case ignored). The second holds:

- families of the page's web fonts that have loaded (`document.fonts`), which include those a host registers with text-dom's `registerFont`;
- a built-in list of common Windows, macOS, Linux and Korean families, each kept only if the browser can draw it;
- after F4, every installed family instead of the built-in list.

*Can draw* means: a loaded web font, a family F4 returned, or a name whose canvas text width of a fixed Latin sample, with `monospace` or with `serif` as the fallback, differs from that fallback's own. It is worked out again each time the list opens, and when a web font loads while it is open.

A row shows the name in the interface font and a sample, `Aa가`, in the font itself. The current family is marked and scrolled into view. A document family that the browser cannot draw is marked `Missing`. Rows outside the visible part are not drawn (`content-visibility`), so hundreds of fonts do not load at once.

**V69-F3 choosing.** Typing filters to one list without groups: families whose name, or Korean name for the common Korean ones (맑은 고딕 for Malgun Gothic, before and after F4), contains the text; names that start with it come first. The arrow keys move the highlight and wrap around. A click on a row, or Enter on the highlighted one, takes it: one `setTextStyle { family }` over the same range as before, one undo step, none when nothing changes. Then the list closes. After a click the focus goes to the arrow button, from where the studio gives it back to the canvas (V-57), so text editing goes on; after Enter it stays in the field. The arrow button belongs to the M8-R4 text edit focus target, as the field does.

The list closes without choosing on Escape (which also restores the field's value, with the list closed too), when the focus leaves the field, when the selection changes, when the panel scrolls the field away from it, and when the window is resized. While the *window* loses focus (Alt+Tab, the browser's permission prompt) nothing is committed, restored or closed. Keys that belong to an IME composition are ignored. Since 2026-12-30 ([V-164](viz-v164-field-keys-contract.md)) Escape with nothing to close or restore gives the focus to the canvas, and the undo keys run the editor's undo and redo while the field holds no typed text.

**V69-F4 all installed fonts.** Where the browser has `queryLocalFonts` (Chromium), the list ends with a row, `Show all installed fonts`, reached like any other. It calls the function, for which the browser may ask the user. The result is kept for the rest of the page's life. When the Permissions API says `local-fonts` is granted already, opening the list loads them without the row; when it cannot say, the row stays. After a refusal the list keeps its rows and says `Fonts are blocked for this site. Allow them in the site settings.`; after any other failure or an empty result, `The browser did not list the fonts.` The row stays for another try. Fonts that arrive while the list is open keep the highlight on the same row, whether the arrow keys or the typed text put it there, and Enter takes that row even if another match is now listed first. This goes before the rules of F5. When the row is gone, or a text that matched nothing is now a part of a new font's name, no row is highlighted and Enter commits nothing until an arrow key or typing highlights one. When the automatic load fails, nothing is said and the row stays. The names are kept in memory only and never stored or sent; a document stores only the family chosen.

**V69-F5 typed names.** The first rule that fits decides:

| Text in the field | Enter | Leaving the field |
| --- | --- | --- |
| A row was highlighted with the arrow keys | Takes that row | The rules below |
| Unchanged | Closes the list | Nothing |
| A listed name or a Korean name, ASCII case ignored (`Missing` ones too) | Commits the listed name, in the document's spelling first | The same |
| Another name the browser can draw | Commits it as typed | The same |
| Part of a listed name (a search) | Takes the first match, which is highlighted; opens the list if it is closed | Restores the old value, no command |
| Anything else | Commits it as typed, since the font may exist on another machine | The same |

While the text is a search, the list ends with a row, `Use "<text>"`, which commits it as typed. Empty text is refused as before.

No command, schema, port or stored format changes, and no public export changes. The code is in `packages/ui`. M8-R4's list of run controls gains the arrow button; the M8 contract carries a pointer here, and `docs/requirements.md` (Text) and `docs/host-api.md` are updated with the code.

## 3. Acceptance criteria

- **V69-A1** F2, F3, F5 (model): grouping, sort, duplicates, `Missing`, filter order, Korean names before and after F4, and what a typed text means in the F5 table. Unit tests; the table's Enter, leaving and highlight cases are in A3's spec.
- **V69-A2** F1 (markup): `combobox` with `aria-expanded`, `aria-controls` and its label, disabled at a caret and for several nodes, the list absent until opened. Unit tests; existing panel tests pass unchanged.
- **V69-A3** in the studio: open by button and choose by click, the run changes in one undo step and typing goes on in text edit mode over the same selection, also with a drawable draft typed first; choose by keyboard; filter; Escape; a partial name then a canvas press changes nothing; a window blur with a draft typed runs no command and keeps the list, the text edit mode and the selection; Enter during a composition does nothing; the list is inside the window at the bottom of a short one. `test:v69-font-list`, headless in the cloud and headed in Chrome and Edge on the main PC.
- **V69-A4** F4: with a stubbed `queryLocalFonts` returning 600 families, refusing, and returning nothing, by click and by keyboard, the list behaves as written, also when the fonts arrive after a row was highlighted; with the real one and the permission granted by the test, a headed run lists more families than before it. The browser's own prompt cannot be pressed by the test: a hand check presses it and looks for the list still open with all fonts, and leaves the window with Alt+Tab while the list is open.
- **V69-A5** a family chosen from the list (a test web font registered for it) changes the text's measured width. Same spec.
- **V69-A6** `pnpm check`, `test:v49-text-styles`, `test:v57-canvas-focus`, `test:v58-rename-pages`, `test:m6b-next-host` and `test:m8-next-host` pass.

## 4. Disclosures

- Firefox and Safari have no `queryLocalFonts`, so they list the document's, the page's and the common families only; any other name can still be typed.
- `Missing` and the built-in list rest on a width comparison; a family as wide as both generic fallbacks, or without Latin letters, is taken as absent.
- Families are listed, not faces: more weights are a later item. Chromium is expected to give English family names, so Korean names find only the families this item knows them for.
- A host page's own web fonts, icon fonts included, are listed.
- Text that only an instance override holds does not count for *In this document*.
- The sample falls back per character, as the canvas does, so a Latin font shows `가` in the fallback font.
- In text edit mode, a press on an empty part of the canvas ends the mode before the field is left, so an uncommitted name is dropped. The other run fields (size, colour) do the same today.
- At a caret, and for several selected nodes, the field stays disabled as before (M8-Q9).

## 5. Choices (adopted as recommended, 2026-12-24)

- **Source of names.** (a) A list that needs no permission, plus all installed fonts on request (recommended: the list is useful at once and in every browser). (b) Only `queryLocalFonts`: nothing to show before the prompt, or in Firefox and Safari. (c) A web font service: a network dependency and font licences. Adopted (a).
- **Control.** (a) A combobox (recommended: hundreds of names need a filter, and a name from elsewhere can still be typed). (b) A `<select>`: no filter by part, no sample. (c) `<datalist>`: it filters by the current value, so it first shows only the current font. Adopted (a).
- **Unlisted partial names.** (a) Treated as a search, with a row to use them as typed (recommended: otherwise searching `mal` and clicking away would set a font called "mal"). (b) Committed as typed. Adopted (a).

## 6. Record

- Contract review r1 (2026-12-24): NOT READY, two blocking findings (focus and window blur undefined; commit rules in conflict), ten should-fix and eight nits; all applied.
- V69-F3's closing rule changed while implementing: the list closes when a scroll moved the field, not on any scroll, because a scroll that ends just before the press reports itself after it.
- Container run (2026-12-24, Node 24.22.1, headless Chromium), all PASS: `test:v69-font-list` 13 (15 after the third review, 16 with V-62) with 1 skipped (the real installed fonts need a desktop browser), `test:v57-canvas-focus` 11, `test:v58-rename-pages` 6, `test:v49-text-styles` 6, `test:m8-next-host` 18. `test:m6b-next-host` 19. The format, lint, type and boundary checks pass (the parts of `pnpm check`). `test:unit`: 6925 of 6926; the one failure, the V34-A08 time limit (5.9 ms against 5 ms), came while other tests loaded the machine and passed when run alone. Screenshots, looked at: [the list](../evidence/v69/font-list.png), [filtered](../evidence/v69/font-list-filter.png).
- Contract and diff review (2026-12-24, on the first commit): both NOT READY, one blocking finding each: the highlight was kept by row number, so fonts that arrived late moved it and Enter took another font (fixed, with a test), and two rows of the F5 table stood in the wrong order. The seven should-fix are applied or disclosed in section 4; of the nits, all but one: the list does not follow a panel that moves without a scroll.
- Second review (2026-12-24, at `de79d46`): contract READY WITH FOLLOW-UPS, diff NOT READY: a highlighted row that the late fonts leave out still gave way to another font. Fixed with a test, as are the four should-fix. The counts above are of `9bde20e`, the revision after this fix, except the full `test:unit`, which ran on the first commit (CI runs it again).
- Third review (2026-12-24, at `03630d9`): both NOT READY on one point: a highlight that came from typing still moved when fonts arrived late. Fixed with two tests.
- Fourth review (2026-12-24, at `73819f1`): contract READY WITH FOLLOW-UPS, diff READY, nothing blocking. Applied: empty text is refused after late fonts too, and F4's wording. A click in the list also no longer activates a `<label>` around the field, for the V-62 captions.
- Merged with `4aa63840` (V-62): the field has its caption `Family`, its arrow button stands beside it instead of over it (V62-A6 allows no overlap), and the container runs above were repeated with `test:v62-panel-names`, all PASS.
- Review of the V-62 merge (2026-12-24, at `dfdd22b3`): READY.
- Headed on the main PC (2026-12-24, at `dfdd22b3`): 164 of 164, 82 each in Chrome and Edge, none skipped: `test:v69-font-list` 17, `test:v62-panel-names` 5, `test:v57-canvas-focus` 11, `test:v58-rename-pages` 6, `test:v49-text-styles` 6, `test:m6b-next-host` 19, `test:m8-next-host` 18. With the permission granted the list held 214 rows and opened in under 0.2 s.
- NOT RUN: the hand check of A4 (the browser's own prompt, Alt+Tab with the list open), asked of the user, and Safari.
