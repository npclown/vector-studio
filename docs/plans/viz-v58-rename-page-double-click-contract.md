# V-58 contract: shortcuts after a rename, and double-clicks in the page list

Status: DONE 2026-12-23 (#622; record in section 6). Full tier (user-visible behaviour). Visualization-track item [V-58](d9-visualization-track.md#status-index). The user approved both fixes on 2026-12-23 ("진행해", to the coordinator's proposal). They close limits disclosed in [V-57, section 5](viz-v57-canvas-focus-contract.md#5-limits) and [V-55, section 4](viz-v55-duplicate-page-contract.md#4-disclosures).

## 1. Cause

Both were reproduced on `1cedac7` in the container's Chromium, in the studio layout.

- **Rename.** Enter or Escape in the layer or page rename field unmounts the field that has focus, so focus falls to the body. V-57 returns focus only after a pointer press, so the next shortcut does nothing.
- **Page list.** `add page`, `duplicate page` and `remove page` sit below the list, so a page added by the first click of a double-click moves them down one row, under a pointer that has not moved. The second click of `duplicate page` presses `add page`; the second click of `add page` lands on the new page's row, and the `dblclick` opens its rename field. `remove page` moves up instead: only one page goes, but the second press selects the heading that is now under the pointer, and selected text keeps focus off the canvas (V57-F1), so Ctrl+Z does not bring the page back. The browser still counts these as one series: the second click has `detail` 2, although its target differs.

## 2. Behaviour

**V58-R1 rename.** In next-host's studio, when Enter or Escape pressed in a text field removes that field and leaves focus nowhere, focus goes to the canvas as soon as the field is gone, under V-57's other conditions (no open menu, no selected page text). The rest of the same key press does nothing: until the key is released, its repeats are dropped, also when another key is pressed meanwhile, since a held Enter would otherwise enter the renamed frame, or open the renamed text and type over it, and a held Escape would clear the selection. A field that stays, such as one with an invalid name or a property field, keeps focus; since 2026-12-30 Escape in a property field without a typed text gives it to the canvas ([V-164](viz-v164-field-keys-contract.md), K5). If the host or a dialog moved focus elsewhere, it stays there. The rule is in V-57's hook, so it covers any `<input>` of the studio that closes this way; for the artboard name field, which already gives focus to the canvas itself, it adds the dropped repeats.

**V58-R2 composition.** The rename fields of `PageList`, `LayerTree` and the studio's artboard names ignore Enter and Escape while an input method is composing (`isComposing`). Some browsers send a composing Enter and then a plain one for Korean text; without this rule the first would close the field and the second would now reach the canvas, where Enter enters the selected container or text.

**V58-P1 page actions.** Only the first click of a series (`detail` 0 or 1) on `add page`, `duplicate page` or `remove page` acts, so a double-click adds, copies or removes one page, wherever the buttons are after it.

**V58-P2 page rows.** A later click of a series, and its `dblclick`, act on a page row only if the series began on that row. So a double-click on a row still renames it, and one that began on a page action neither changes the page nor opens a rename.

**V58-P3 no stray selection.** In the studio, a later mouse press of a series that began on a button selects no text when it lands outside a control, so shortcuts work after a double-click on `remove page`.

P1 and P2 are in `packages/ui`'s `PageList`, for every host; P3 is in V-57's hook. No export, prop, command or format changes.

Alternatives not taken: moving the page actions above the list or fixing their place (changes the studio's look and the M8 layout, and a double-click on `add page` would then add two pages); a time lock after a click (a second time limit beside the system's own double-click time).

## 3. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V58-A1 | Double-click a layer, type a name, Enter: the name changes, the canvas has focus and Ctrl+Z then restores the name. Escape: the name stays, and Delete then deletes the layer. The same focus after Enter and Escape in a page rename | `test:v58-rename-pages` |
| V58-A2 | An empty name with Enter keeps the field open and focused; Enter in a property field keeps focus there (Escape leaves it since [V-164](viz-v164-field-keys-contract.md)) | `test:v58-rename-pages` |
| V58-A3 | Enter and Escape with `isComposing` leave the rename field open with its text; the next plain Enter commits | `test:v58-rename-pages` |
| V58-A4 | A double-click on `duplicate page` gives one copy, on `add page` one page, on `remove page` (of three pages) removes one. None opens a rename field, the new page stays active, and Ctrl+Z right after undoes it. Two separate clicks act twice (`detail` 1 each, set by the driver) | `test:v58-rename-pages` |
| V58-A5 | A double-click on a page row still opens its rename; Enter on a focused page action still acts each time | `test:v58-rename-pages` |
| V58-A6 | Enter held after renaming a text layer, a frame and an artboard: the text, the scope and the selection stay as they were. Escape held in a rename keeps the selection | `test:v58-rename-pages` |
| V58-A7 | Still pass: `test:unit` and `test:` `v57-canvas-focus`, `v55-duplicate-page`, `v51-new-document`, `v50-webgpu-guide`, `v49-text-styles`, `v48-layer-drag`, `v46-topbar`, `m6b-next-host`, `m8-next-host` | Container, then headed on the main PC |

`test:v58-rename-pages` runs on `?test=1&layout=studio` in headed Chrome and Edge, with a headless smoke project. Without the change A1, A3, A4 (add, duplicate, and the undo after remove) and A6 fail.

## 4. Limits

- A run of quick clicks on a page action, each within the system's double-click time of the last, counts as one.
- A series that began on a control outside `PageList` and whose later click lands on the page row clicked last before it still counts as that row's. No current control moves the list that way.
- The classic M8 layout does not return focus to the canvas (as for V-57); P1, P2 and R2 apply there. Its page actions sit in a row, so the second click of a double-click on `remove page` still lands on the zoom buttons beside them.
- A3 dispatches composing key events; a real input method is not driven by the spec. A browser that ends the composition before its confirming Enter (Safari) is not covered by R2.

## 5. Amended documents

V-55 section 4 (limit lifted), V-57 F1, F4 and section 5 (limit lifted), M8 contract M8-L2, `docs/requirements.md` (Editing behavior) and `docs/host-api.md` (canvas focus, `PageList`).

## 6. Record

- Cause reproduced 2026-12-23 in the container, with the focused element and the click series logged for each case of section 1.
- Contract review r1 (2026-12-23): NOT READY, one blocking finding (a held Enter went on to the canvas and could replace a text layer's content), six should-fix and five nits. All are applied, or listed in section 4.
- Container run on `1cedac7` plus this change (2026-12-23, Node 22.24.0, headless Chromium), PASS: `test:v58-rename-pages` 6, v57 11, v55 1 (1 skipped), v51 6, v49 6, v48 11 (1 skipped), v46 17, m6b 19 and m8 18. On the unchanged build A1, A3, A4 and A6 of `test:v58-rename-pages` fail. `test:unit`: every test but `p3-b0r-identity`, the known Node 22 failure. `test:v50-webgpu-guide` is NOT RUN to a result there: it needs the geometry kernel's WASM, which the container has not built.
- Diff review (2026-12-23, at `d59311b`): READY WITH FOLLOW-UPS. Applied: another key pressed during the hold no longer ends the dropped repeats (A6 now presses Shift), and three text corrections.
- Headed record (main PC, 2026-12-23, at `c1c4da4`, geometry WASM confirmed), 208/208 PASS. Per browser: v58 6, v57 11, v55 2, v51 6, v50 7, v49 6, v48 12, v46 17, m6b 19 and m8 18. V58-A1 to A7 are met (the unit suite in CI). Most v57 and v58 tests end before the first canvas draw, so they prove focus and commands, not painted colour.
- An earlier headed v48 run at the same commit had 1 failure in Chrome: V48-A04, the drop line was not found after the `pointercancel` step. The cause is not proven; other test windows were opening then, and the real cursor was not recorded. With both left alone, v48 passed 12/12 and V48-A04 10/10 in each browser.
- The first headed run was discarded, passes included: its clone had no geometry WASM, so nothing drew (V-61 now stops such a run).
