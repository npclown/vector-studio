# V-96 contract: search in the layer list, and a right click menu on its rows

Status: ADOPTED 2026-12-24 (r2; review in section 8). Full tier (user-visible behaviour, two new optional props of a public component). Visualization-track item [V-96](d9-visualization-track.md#status-index), third in the comparison with Figma of 2026-12-24 (the list in the [V-93 contract](viz-v93-select-inner-contract.md) came from the same inventory), started under the user's request of that day to go on with recommended work ("특별한 일 없으면 계속 진행해"). The questions in section 6 take the recommended option (추천안 자동 채택 2026-12-24).

It builds on the layer tree (M8-L3, L4, V-20, V-48), the canvas's right click menu (V-25 slice 10) and the rename request (V94-U4). It changes `packages/ui` and next-host's studio only. No change to the document format, the editor's commands or events, the keymap, the renderer or dependencies.

## 1. What a user gets

- A **Search layers** field above the studio's layer list. Typing shows the layers of the page whose name contains the text, wherever they are in the tree; a click on one selects it. Clearing the field shows the tree again, opened at the selected layer.
- A **right click on a layer row** opens the menu the canvas has (copy, cut, duplicate, delete, arrange, group, hide, lock and the rest), and **Rename**.

## 2. Search (`LayerTree`, `ui`)

- **V96-S1 the field.** `LayerTree` takes an optional `search` (default off, so the 240 px tree of M8-N3 keeps its rows; the studio turns it on). Below the arrange buttons it adds a text field (`layer-search`, named "Search layers") and, while it holds text, a clear button (`layer-search-clear`); then come the count line of S3, the refusal line and the list.
- **V96-S2 the query** is the field's text without leading and trailing white space, compared in Unicode form NFC and lower case (`normalize('NFC').toLowerCase()`). An empty query shows the tree as before.
- **V96-S3 the results.** With a query the list shows every layer of the active page whose name contains it, at any depth and also inside collapsed containers, in the tree's order (front first, a container before its content). The content of an instance is not listed, as in the tree. Rows are flat: no indent and no expand button, also for a container whose tree row was shown just before (the row cache tells the two apart). A line under the field (`layer-search-count`, a status) reads "N found" or "No layers found". The list stays windowed (V-20).
- **V96-S4 the rows** work as in the tree: a click selects, Shift or Mod toggles, a double-click renames, the lock and eye buttons and the right click menu act on the row. The dimming of a row under a locked or hidden container stays. Dragging rows is off while a query is set, since a drop position among results names no place in the tree.
- **V96-S5 leaving the search.** Escape in the field with text in it, or the clear button, empties it; the focus stays in the field (the button gives it back). Escape that belongs to an input method (`isComposing`) is left alone. Whenever the query becomes empty, the containers above the selected layers open and the topmost selected row of the tree is scrolled into view when it is outside it. A change of the text cancels a name field that is still open (one left with an invalid name), which would otherwise take the focus when its row comes back. A new query shows its results from the first row.
- **V96-S6 state.** The text is React state of the tree, as the expansions are: it is not in the document or the history, and it stays when the page changes (the query then runs on the new page). The `rename` request (F2, V94-U4) empties it first, so its row and field show in the tree.

## 3. Row menu (`LayerTree`, `ui`)

- **V96-M1 opening.** `LayerTree` takes an optional `rowMenu` (default off; the studio turns it on). With it, the `contextmenu` event on a row that is not selected first selects it alone (`setSelection [id]`, as a plain click on its name); on a selected row the selection stays, so the menu acts on all of it. This holds for a right click and for the menu key or Shift+F10 on a focused control of the row alike. The menu (`layer-context-menu`, a `menu` named "layer") opens at the pointer, or below the row for a key; it is rendered inside the tree's `section`, outside the list, with a fixed position kept inside the window. In an open name field, and on the list below the last row, the browser's menu stays. While a row is pressed with the primary button or dragged, no menu opens, the browser's neither (a Mac's Ctrl+click opens it). A menu whose selection is emptied from elsewhere closes.
- **V96-M2 items.** The items of the canvas menu for a selection (`contextMenuItems`), with the same names, test IDs, shortcuts, enable rules and commands, without "Paste here" (a row names no place on the page); and after the first group **Rename** (`context-rename`), enabled for exactly one selected layer, with the chord of the keymap's `rename` action, which opens the row's name field as a double-click does. Copy and cut also write the system clipboard, as on the canvas.
- **V96-M3 the menu pattern** is the canvas menu's: the first enabled item takes the focus, the arrow keys, Home and End move, Escape, Tab, a pick or a wheel closes it, as does a press outside or a window blur; keys do not reach the canvas. Both menus share one implementation. Since V-117 ([contract](viz-v117-menu-submenus-contract.md)) some items stand in submenus, and Escape in a submenu closes that submenu only.
- **V96-M4 after it closes** by a pick, Escape, Tab or a wheel, and after a picked command has run, the focus goes to the row's name button when the row is still shown, else to the name button of the topmost selected row that is shown (a new group, the copies), without scrolling; a pick with the pointer then gives it to the canvas by the studio's rule (V-57), and Rename gives it to the name field. A refused command shows in the tree's `layers-refusal`, with the notice of a boolean or an outline where the canvas menu shows one.
- **V96-M5 hosts.** The menu carries the `vs-menu vs-context-menu` class names of the canvas menu and no colours, so a host that turns `rowMenu` on styles it as it does that menu. A host without the studio's focus rule (V-57) keeps the focus on the row after a pointer pick.

## 4. Acceptance

| ID | Check | Kind |
| --- | --- | --- |
| V96-A01 | S2, S3: matches at any depth and in collapsed containers, in tree order, flat; case, surrounding white space and decomposed Hangul; no instance content; a layer under a locked or hidden container keeps its mark; unchanged rows are reused by the row cache; with one cache, a collapsed top-level group goes tree, results, tree and has its expand button only in the tree; 2,000 matches mount a window of rows | Unit |
| V96-A02 | S1, M1: without the props the markup of `LayerTree` has no search field and no menu, and the M8-U4 markup tests pass unchanged; with `search` the field is there | Unit |
| V96-A03 | M2: the row menu's test IDs as a literal list for one rectangle; no "Paste here"; Rename is disabled for several layers and calls back with the ID for one; duplicate, hide and delete run their commands as one undo step each; nothing for an empty selection | Unit |
| V96-A04 | In the studio: typing finds a layer inside a collapsed group and shows the count; a click selects it; Escape empties the field, keeps the focus in it, and the group is open with the row in view; the clear button does the same; results start at their first row; a result's menu renames it; an empty name field closes when the text changes; the text stays over a page change; a drag that moves a row in the tree moves nothing while searching; F2 during a search opens the field in the tree | Browser, `test:v96-layer-search-menu`; headed in Chrome and Edge |
| V96-A05 | In the studio: a right click on an unselected row selects it and opens the menu; on one of two selected rows it keeps both; Shift+F10 on the focused name of an unselected row selects that row; Rename opens the field, and typing and Enter rename; Delete removes the layers in one undo step and the next canvas shortcut works; Group picked with Enter leaves the focus on the new group's row; Escape or Tab closes the menu and the focus is on the row; a refused pick shows in `layers-refusal`; the menu stays inside the window for the last row; a right click in an open name field opens no menu; the canvas menu still works | Browser, as A04 |
| V96-A06 | `pnpm check`, `pnpm build`; the m8, v20-count, v48, v53, v54, v57, v58, v83, v94 and e41 browser suites (v53, v54, v83 and e41 open the canvas menu, whose component M3 changes; e41 reads its refusal) | As named |

## 5. Known limits

- The search looks at names only, not at layer types, and on the active page only.
- A result does not show which container holds it.
- No shortcut opens the search. Figma's Ctrl+F is the browser's own find on a web page.
- In path edit mode the menu's delete removes the selected points, as on the canvas.
- After Delete or Cut picked with the keyboard the focus is nowhere until the next press, since the rows are gone; so it is after the window lost the focus under an open menu. After a wheel closed the menu the focus is on the row, not the canvas.
- Enter held on a pick repeats on the row that then has the focus.
- While a Hangul syllable is being composed, a lone consonant may match nothing for a moment.
- Touch and pen long presses are whatever the browser makes of them.

## 6. Decisions

- **V96-Q1 a search shortcut.** (a) None for now (recommended): the field is one click away, and taking Ctrl+F from the browser only while the canvas has the focus would surprise in the panels. (b) Ctrl+F on the canvas. Since 2026-12-29 `Ctrl+F` on the canvas opens find and replace for the document's words ([V154-Q1](viz-v154-find-replace-text-contract.md#6-questions-option-a-adopted-2026-12-29-추천안-자동-채택)); the layer search still has no key.
- **V96-Q2 the shape of the results.** (a) A flat list of matches (recommended): short, simple to scan, and the tree opens at the selection when the search ends. (b) The tree cut down to the matches and their containers, as Figma: more rows that match nothing, and expansion state of two kinds.
- **V96-Q3 search by default.** (a) Off, on in the studio (recommended): the 240 px tree of the M8 layout keeps its height budget (M8-N3). (b) On for every host.
- **V96-Q4 paste in the row menu.** (a) Left out (recommended). (b) Paste at the centre of the view.
- **V96-Q5 the row menu by default.** (a) Off, on in the studio (recommended, taken from the contract review): a host gets no unstyled menu it did not ask for. (b) On for every host.

## 7. Documents

`docs/requirements.md` (the layer panel), `docs/host-api.md` (`LayerTree`'s `search` and its menu), the track's status row.

## 8. Record

- Contract review r1 (2026-12-24, independent `reviewer`): READY WITH FOLLOW-UPS, no blocking finding; twelve should-fix items and the nits applied in r2 (the selection rule for the menu key, the drag rule, the focus after a pick, a rename open under a search, input methods, the row cache, the menu as an option, where the menu is rendered, sharper acceptance checks).
- Implementation review (2026-12-24, independent `reviewer`, at 34eb7e5): READY WITH FOLLOW-UPS, no blocking finding. Taken: a real Shift+F10 in the spec, the v83 and e41 suites in A06, results from the first row, a result's menu and an open empty name field in the spec, no menu under a held press, a menu whose selection is emptied closes. Left as they are: the first announcement of the count line, the cost of lower-casing every name per edit while a query is set (not measured), and the checks named NOT RUN below.
- Checks in a cloud container (Linux, Node 24.22.1, Chromium with SwiftShader, headless), 2026-12-24: `pnpm check` PASS at 34eb7e5, and format, lint, type check and the six unit files of the layer list and the menus again on the final code (81 tests); `pnpm build` PASS; `test:v96-layer-search-menu` 6/6; `test:m8-next-host` 18/18, `test:v48-layer-drag` 11/11 (1 skipped by the suite), `test:v53-flip` 5/5, `test:v54-copy-style` 1/1, `test:v57-canvas-focus` 12/12, `test:v58-rename-pages` 6/6, `test:v83-image-crop` 1/1, `test:v94-shortcuts` 6/6, `test:e41-next-host` 8/8. `test:v20-count` 4/5: V20-A04's Tab count (11 where 16 are expected) fails the same way on main 862050c in this container, so it is not from this change.
- Headed Chrome and Edge on the main PC at 559f5b08, 2026-12-25 01:52 to 01:59 KST, one round without repeats: 168/168. Per browser: v96 6/6, m8 18/18, v48 12/12, v57 12/12, v58 6/6, v94 6/6, v97 9/9, v53 5/5, v54 1/1, v83 1/1, e41 8/8.
- NOT RUN: the menu key and Shift+F10 on a physical keyboard, a real Korean input method in the search field, and a Mac's Ctrl+click, which need a person.
