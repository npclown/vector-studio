# V-97 contract: reorder pages in the page list

Status: DONE 2026-12-25 (#664), Full tier (user-visible behavior). Visualization-track item [V-97](d9-visualization-track.md#status-index), picked from the ranked gap list under the user's instruction of 2026-12-24 to keep starting new work. Questions V97-Q1 to V97-Q3 (section 5) are adopted as recommended under the user's standing instruction of 2026-10-24 (recommended option auto-adopted).

## 1. Need

`movePage { id, index }` has existed since M1 (one undo step, `index` into the list without the page), but nothing in `PageList` sends it. A user can add, duplicate, rename and remove pages and cannot change their order.

## 2. Behavior

No command, schema or stored format changes. `PageList` keeps its markup: one button per page in `pages`, the three actions outside it.

**V97-D1 drag.** A press of the primary mouse button without modifiers on a page's button, moved 4 CSS px or more, becomes a drag of that page; a shorter movement stays a click. The list's direction is read from its own layout (`flex-direction` of the `pages` element); left-to-right `row` (the default) and `column` (next-host's studio) are supported. An entry is a page's button or its open rename textbox. The target is the gap between two entries nearest to the pointer along that direction: gap `g` is before entry `g`, and the last gap is after the last entry. If that nearest gap is one of the two beside the dragged page, there is no target. There is none either while the pointer is more than 32 CSS px outside the visible part of the `pages` element, which is its box cut to every ancestor that clips or scrolls. The target is found again when the pointer moves, when the page list changes, when anything scrolls, and at the release. A drag selects no text, and the list carries no style for it outside a drag.

**V97-D2 marks.** While dragging, the dragged page's button carries `data-page-dragged` and is drawn at half opacity. The entry after the target gap carries `data-page-drop="before"`, or the last entry `data-page-drop="after"` for the last gap, and shows a 2 px line on that edge (top or bottom in a column, left or right in a row) in the host's `--vs-accent`, else the system highlight colour (as V48-D4). The line is an inset shadow, so the list's size does not change.

**V97-D3 drop.** Releasing over a target sends one `movePage`, one undo step. Releasing without a target sends nothing. Escape ends the drag without a command; so does a lost pointer (`pointercancel`, or a move without the button held), a page list that unmounts, and a document change that removes the dragged page. The click that the release would make is swallowed, so a drag does not change the active page, and neither does the move: the active page is the same page at its new place. A drag also ends the click series of V58-P2: no rename follows it, and the next click on a page's button counts as a first click and opens no rename, whatever the browser counts it as. A refused command shows its code in `pages-refusal`. While a drag runs, key presses do not reach the editor. `PageList` does not move the focus after a drag; in the studio V-57 returns it to the canvas as after any press.

**V97-D4 keyboard.** With the focus on a page's button and Alt the only modifier held, ArrowUp or ArrowLeft moves that page one place earlier, and ArrowDown or ArrowRight one place later, each one `movePage`; at the list's end the key does nothing. The key's default action is prevented either way, and the focus stays on the moved button. A held key repeats, one undo step per move. These are keys of the control, not editor shortcuts: they are not in the keymap and the shortcut list.

**V97-D5 limits kept.** Mouse only: touch and pen presses start no drag (as V-48). A press on the rename textbox starts no drag.

## 3. Acceptance criteria

- **V97-A1** D1, D3, D4 model: for lists of one to four entries, the gap under each pointer position, no target beside the dragged entry, and the command's `index` for each drop (moving later subtracts the dragged page's own place); the keyboard step for the first, a middle and the last page, and no step with a second modifier. Unit test `tests/unit/v97-page-reorder.test.ts`.
- **V97-A2** the `PageList` markup without a drag is unchanged: `tests/unit/m8-u4-ui-layers.test.ts` passes unedited.
- **V97-A3** browser, studio layout (column), three pages, the third active: dragging the third page's button above the first gives the order 3, 1, 2 with one undo step; the third page is still active; during the drag the dragged button is at half opacity, the first entry is marked `before` with a 2 px shadow on its top edge, the list's box is the size it was, and no text is selected; the marks are gone afterwards; undo restores 1, 2, 3. A screenshot of the drag is recorded. Playwright spec `tests/v97-page-reorder`.
- **V97-A4** browser, default layout (row): dragging the first page's button past the last gives 2, 3, 1, the last entry marked `after` during the drag with the shadow on its right edge. A screenshot of the drag is recorded.
- **V97-A5** browser: Escape during a drag, a release beside the dragged page, and a release far outside the list each leave the order and the undo depth unchanged, and the dragged, non-active page is not activated; a click on that page right afterwards activates it and opens no rename even as the second click of a series, a later double-click renames it, and a later double-click on `add page` adds one page (V58-P2).
- **V97-A6** browser, both layouts, the button focused without a pointer: Alt+ArrowUp on the second page's button makes it first and keeps the focus on it; a second Alt+ArrowUp does nothing; Alt+ArrowDown twice makes it last, each move one undo step. Alt+ArrowLeft and Alt+ArrowRight do the same, and their default action is prevented in the middle and at both ends. With Ctrl or Shift as well, or without Alt, nothing moves and the key is left alone.
- **V97-A7** browser, the cases that start or keep no drag: a movement under 4 px activates the page as a click does; a press with Shift, with the secondary button, as a touch pointer, or on the rename textbox moves nothing; `pointercancel` and a move without the button held end a drag without a command; removing the dragged page by a command during the drag ends it; adding a page, or removing one before the target, during it leaves a mark that fits the new list, and the drop lands there; Delete pressed during a drag keeps the selected layer; with the studio's list long enough to scroll, a release over the layer tree, below the visible list, moves nothing.
- **V97-A8** D3 refusal: the drop and the keys pass the command's result to the list's existing refusal output, as every page command does. No automated test: a `movePage` built from the live list is not refused, so the diff review checks the call.
- **V97-A9** `pnpm check` passes; `test:v97-page-reorder` passes headless in the cloud and headed in Chrome and Edge on the main PC; `test:m8-next-host`, `test:v55-duplicate-page`, `test:v58-rename-pages`, `test:v57-canvas-focus` and `test:v48-layer-drag` pass headed, since they use the page list, the focus rule or the shared click swallowing.

## 4. Disclosures

- A long page list in the studio scrolls only by the wheel during a drag.
- Touch and pen users reorder pages with the keys only, if they have a keyboard.
- Alt+ArrowLeft and Alt+ArrowRight are the browser's back and forward keys; on a focused page button they are taken by D4. In the studio a mouse press on a page's button returns the focus to the canvas (V-57), so D4 works there only on a button focused with the keyboard, and Alt+ArrowLeft after a click is still the browser's key.
- A click that slips 4 px or more on an inactive page no longer activates it.
- A host that loads a document without a remembered page opens its first page, so reordering changes which page that is. next-host restores the last open page and is not affected.
- Right-to-left and reversed lists are not supported.
- As in the layer tree (V-48): if the left button is released while the right one stays down over the dragged button, the browser may still click it; and Escape held past the release of a cancelled drag repeats into the canvas, where it clears the selection.
- Not tested: the list unmounting during a drag, the exact 32 px distance, a drag while an invalid page name keeps its textbox open (the only case in which a textbox carries a drop mark), and key repeat.

## 5. Questions (adopted as recommended, 2026-12-24)

- **V97-Q1 how to reorder.** (a) drag the page's button, plus Alt+arrow keys on a focused button (recommended: the same gesture as layers, no new buttons in a row whose width and height M8-N3 bounds, and a keyboard path). (b) "move up" and "move down" buttons. Adopted (a).
- **V97-Q2 dragging a page that is not active.** (a) it stays inactive (recommended: reordering is not navigation, and a page switch clears the selection). (b) the press activates it. Adopted (a).
- **V97-Q3 keys.** (a) Alt+arrows on the focused button, not in the keymap (recommended: no clash with the canvas's arrow keys, no new editor shortcut). (b) a keymap action for the active page. Adopted (a).

## 6. Documents and record

This item updates `docs/requirements.md` (Editing behavior), `docs/host-api.md` (`PageList`), the M8 contract (M8-L2) and the V-97 track row.

- Contract review r1 (2026-12-24): NOT READY for criteria missing for parts of section 2, with no design change asked. Applied: criteria A3 to A8 widened to every stated behavior, the visible part of the list for the 32 px rule, targets found again on list changes and scrolls, the end of the V-58 click series, Alt as the only modifier, the studio's focus limit, the track row, and the wider headed list.
- Container run (2026-12-24, Node 22.24.0, headless Chromium), all PASS: `test:v97-page-reorder` 9, `test:m8-next-host` 18 (1 skipped), `test:v55-duplicate-page` 1 (1 skipped), `test:v58-rename-pages` 6, `test:v48-layer-drag` 12, `test:v57-canvas-focus` 11. `pnpm check`: format, lint, typecheck and boundaries pass; `test:unit` passes but for `p3-b0r-identity`, the known Node 22 failure (the V34-A08 cost test failed once under load and passes alone). Screenshots of a running drag: [column](../evidence/v97/drag-column.png), [row](../evidence/v97/drag-row.png).
- Diff review (2026-12-24): READY WITH FOLLOW-UPS, no blocking finding. Applied: a press on a page action ends the "first click" state a drag leaves (with a test), a test in which the target moves under a resting pointer, the prevented default read directly, a positive control for the pointer guards, and the focus code React makes needless removed. Its remaining notes are the last two disclosures.
- Headed record (main PC, 2026-12-25 01:17 to 01:22 KST, at `592f32d7`), all PASS in one round, 118 of 118: in Chrome and in Edge each `test:v97-page-reorder` 9/9, `test:v55-duplicate-page` 2/2, `test:v58-rename-pages` 6/6, `test:v57-canvas-focus` 12/12, `test:v48-layer-drag` 12/12 and `test:m8-next-host` 18/18. The server answered the geometry kernel's WASM (570,676 bytes), and nobody used the PC during the run. V97-A1 to A9 are met.
- Since 2026-12-29 the list of a component's properties uses the same drag and key code ([V-159](viz-v159-reorder-component-properties-contract.md)): a change of `use-page-drag.ts` or `page-drag.ts` also runs `test:v159-reorder-properties`.
