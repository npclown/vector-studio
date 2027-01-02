# V-181 contract: rows are dragged and Ctrl+A selects layers outside the canvas

Status: DONE 2027-01-02 (#866); approved the same day (KST), 추천안 자동 채택. Full tier (user-visible behaviour). Visualization-track item [V-181](d9-visualization-track.md#status-index), the follow-up of [V-180](viz-v44-drag-focus-loss-contract.md) (V44-I7). One unit.

## 1. Cause

Both faults were reproduced at `8dd6c186` in the container's Chromium.

- **Lost drags.** When the page's text is selected and the selection spans the pressed element, the browser starts its own drag of that text: the press gets `dragstart` and `pointercancel`, and the editor's drag ends. V-180 repaired this for the canvas only. Lost in the same way, each tried: a layer row, a page row, the grips of a colour style, a variable and a component property, and the area, hue and alpha bars of the colour picker. Not lost, also tried: a field's name (V-150), the opacity slider and the rulers.
- **Ctrl+A.** The editor reads its keys from the canvas. With the focus on a control of the studio that takes no text, or nowhere, `Ctrl+A` is therefore the browser's, which selects the text of the whole page. [V-57](viz-v57-canvas-focus-contract.md) gives the focus back after a pointer press, so this happens after Tab, and on a menu or slider that kept the focus. [V-173](viz-v173-panel-undo-keys-contract.md) gave such controls the undo keys only.

## 2. Behaviour

**V181-R1 presses that can drag.** In `packages/ui`, a press that arms a drag of a layer row, a page row or a grip (the lists of styles and variables and a component's properties), or that begins one in the colour picker's area or bars, clears the page's text selection, as V44-I7 does on the canvas. A press that arms none (another button, a modifier, a touch on a row or grip, a row's flag buttons, its expand button or its rename field, a layer row among search results) leaves the selection to the browser. The selection inside a text field is not the page's and is not touched.

**V181-K1 select all.** In next-host's studio layout, the key that the editor's keymap binds to `selectAll` (`Ctrl+A`, `Cmd+A` on a Mac, also on a Korean layout) does on a control that takes no text what it does on the canvas: the page's text selection is cleared, the focus goes to the canvas, the editor gets the key as an `input` command, and the key's default is prevented. So no page text is selected afterwards, also none that was before. Controls are all of the studio's: panels, lists, toolbars, top bar, status bar and the buttons of the find panel. The same holds when the focus is nowhere (the body). So the key selects the layers of the page, or of the entered container, without hidden and locked ones; in path edit mode all points; in text edit mode, from a control that keeps the mode such as Bold, all of the text. Cropping an image or editing a gradient ends when the selection changes, as on the canvas.

**V181-K2 the focus moves.** The focus stays on the canvas afterwards, so that Delete, an arrow key or `Ctrl+C` then acts on the selected layers. A value that the left control had not written yet is committed by its blur, to the layers selected before. This is one more exception to V57-F4, beside Escape (V-164).

**V181-K3 what keeps the key.** It is left alone, as today:

- in a text field or text area, on the canvas itself, and when something below has prevented it;
- while an input method composes (`isComposing` or key code 229), as in V173-K3;
- while the canvas is not shown yet or saved work is being opened, when the canvas must not take the focus (V144-O1);
- with the focus in a dialog or in the colour picker, and with the focus nowhere while a modal dialog is open (an open colour picker is not modal: with the focus nowhere the layers are selected);
- while a menu in the studio is open, since no shortcut runs under a menu (V57-F2);
- in V-50's guide, and with the focus nowhere while the guide is shown, so its text can be selected;
- outside the studio's root element.

While a pointer holds a slider, the key does nothing and its default is prevented, as V173-K1 has it.

No command, export, prop, document format or visible word changes.

## 3. Placement and alternatives

R1 is one small helper in `packages/ui`, called by `use-layer-drag.ts`, `use-page-drag.ts` and `colour-picker.tsx`. K1 to K3 are a hook of their own in `apps/next-host/src/v57-canvas-focus.ts`, beside V-57's, with a key listener on the window in the bubble phase, after React's handlers. It finds the key by `eventChord` and the snapshot's keymap, as `EditorCanvas` does, focuses the canvas, whose blur of the control commits first, and then runs `editor.execute({ type: 'input', event })`. A synthetic DOM event was rejected: it would pass every window listener again.

- **K1 in `useControlKeys` of `packages/ui` (V-173), rejected.** It is on the built-in panels only. The layer and page lists, the toolbars and "nowhere" would keep the fault, and the last one is not a package's to decide: in an embedding page, `Ctrl+A` outside the editor belongs to that page. `docs/host-api.md` tells a host how the studio does it.
- **The focus stays on the control, rejected.** As for undo it would keep a keyboard user's place, but the next Delete would do nothing, and the panel is drawn anew for the new selection, so the control often goes away.
- **`user-select: none` on the studio, rejected.** V57-F1 keeps page text selectable, so a message or a code can be copied.
- **Preventing `dragstart`, rejected.** The press would still not clear the selection, unlike a press elsewhere on a page and unlike V-180.

## 4. Acceptance

New tests in the suite `test:v57-canvas-focus`, on `?test=1&layout=studio`, in headed Chrome and Edge on the main PC, with the headless smoke project for the container. No test uses the clipboard, and keys go to the page alone.

| ID | Criterion | Evidence |
| --- | --- | --- |
| V181-A1 | With the page's text selected over it, a real mouse drag of a layer row, a page row and the grips of a colour style, a variable and a component property reorders, and a drag in the colour picker's area, hue bar and alpha bar changes the fill; each leaves no page text selected. Each case fails on the base commit | Browser, `v181-page-selection.spec.ts` |
| V181-A2 | A right `pointerdown`, dispatched on a page row, leaves the page's text selected, and a primary one clears it. The first half passes on the base commit too | the same file |
| V181-A3 | `Ctrl+A` with the focus, given by code or key, on a checkbox, the opacity slider, a menu and a button of the property panel, a layer row, a page row, a toolbar button, a status bar button and nowhere selects every layer but a hidden and a locked one, leaves no page text selected, also with a heading's text selected before, and puts the focus on the canvas; Delete then removes those layers. Each case fails on the base commit | the same file |
| V181-A4 | It selects the children of an entered group, all points in path edit mode, and in text edit mode from Bold the whole text, which typing then replaces; a key `ㅁ` with the code `KeyA` and Ctrl works, and from a button of the find panel the layers are selected. An arrow key held on the opacity slider of one layer, then `Ctrl+A`: only that layer has the new opacity, in one undo step | the same file |
| V181-A5 | In "Search layers" and a number field the key selects the field's text and no layer; with the focus in the shortcuts dialog, nowhere while that dialog is open, in the colour picker, or on the button of the open zoom menu, the selection of layers stays; while the mouse holds the opacity slider nothing is selected; `Ctrl+Shift+A` does nothing new | the same file |
| V181-A6 | The decision of K1 and K3 as a table, with the rows for the guide, the canvas and a composing key | `tests/unit/v57-canvas-focus.test.ts` |
| V181-A7 | Still pass: `pnpm check`, the other cases of `test:v57-canvas-focus` and `test:` `v43-autosave`, `v46-topbar`, `v48-layer-drag`, `v49-text-styles`, `v50-webgpu-guide`, `v58-rename-pages`, `v93-select-inner`, `v94-shortcuts`, `v96-layer-search-menu`, `v97-page-reorder`, `v98-command-search`, `v149-colour-picker`, `v150-label-drag`, `v151-tidy-up`, `v154-find-replace`, `v159-reorder-properties`, `v164-field-keys`, `v174-sections`, `v178-table-folders`, `m6b-next-host`, `m8-next-host` | Container, then headed on the main PC |

Three cases of V44-A7 press `Ctrl+A` on a checkbox, with the focus nowhere, and on Bold in text edit mode, which K1 now takes. They select the page's text through its `Selection` instead; what they check stays. A dated note in V-44 says so, and that its recorded headed result was for the old way.

## 5. Limits

- The M8, legacy and bench layouts, and other hosts, have R1 but not K1.
- In a dialog and under an open menu `Ctrl+A` still selects page text. The next drag is not lost (R1, V44-I7).
- After the key a keyboard user goes on from the canvas, as after Escape in a field.
- A held `Ctrl+A` goes on repeating on the canvas. When Ctrl is released first while a text is edited, the repeated `a` replaces the text, as it does when the key went down on the canvas.
- Text edit mode has `Ctrl+A` built in, so with a host's own chord for `selectAll` K1's sentence on text edit mode does not hold. The studio has none.
- While saved work is being opened `Ctrl+A` still selects page text.
- Other keys of the editor, such as Delete, still do nothing on a control outside the canvas.
- A list inside a shadow root, where the browser can report the selection as collapsed, is not covered, as in V-180.
- Touch and pen are NOT RUN on hardware.

## 6. Questions (추천안 자동 채택, 2027-01-02)

| ID | Question | Adopted |
| --- | --- | --- |
| V181-Q1 | Panels only, or every control of the studio and the empty focus? | Every one; the fault is the same |
| V181-Q2 | Does the focus stay or go to the canvas? | To the canvas (K2) |
| V181-Q3 | Are the colour picker's drags part of this item? | Yes; the same cause and the same one-line repair |

## 7. Documents

With the code: [V-44](viz-v44-drag-focus-loss-contract.md) (notes at I7, A7 and section 5), [V-57](viz-v57-canvas-focus-contract.md) F4 (a note), [V-173](viz-v173-panel-undo-keys-contract.md) K1 (a note), `docs/requirements.md` (Editing behavior), `docs/host-api.md` (canvas focus) and the track's row.

## 8. Record

- 2027-01-02 (KST): reproduced as in section 1, headless and not the headed evidence; the answers of section 6 adopted as the recommended options.
- 2027-01-02 (KST): contract review r1, READY WITH FOLLOW-UPS: nothing blocking, six should-fix and ten nits, all applied (the page's selection is cleared, the key is left alone while saved work opens and while an input method composes, the editor's route is named, a case for a value not written yet). The contract is adopted as recommended (추천안 자동 채택).
- 2027-01-02 (KST): implemented as written. In the container, headless and not the headed evidence: the 22 cases of `v181-page-selection.spec.ts` pass, and all 22 fail on `8dd6c186` at the step that needs the change (A5 at its last one, the held slider, since then a case of its own). `pnpm format:check`, `lint`, `typecheck`, `check:boundaries` pass and `test:unit` passes 14,553, 23 skipped. The suites of A7 pass, 2 cases skipped; four of them had failures without the geometry WASM, on `8dd6c186` too, and those cases pass with it built.
- 2027-01-02 (KST): independent review of 52758bbd, READY WITH FOLLOW-UPS: nothing blocking, one should-fix and six nits. Applied: tests for key code 229 and for the key while saved work is being opened (in `v144-focus-on-open.spec.ts`), the held slider apart, and the wording of comments and documents. Not applied: the key's `time` is not passed on, since only the opacity digits read it. With them `test:v57-canvas-focus` passes 49 of 49.
- V181-A1 to A5 and A7, headed Chrome and Edge on the main PC at f09a35d9, 2027-01-02 20:30 to 20:49 KST, as reported by the PC thread through the coordinator: PASS, 696 passed, 2 skipped (a screenshot-only case of V-149 in each browser), 0 failed, no repeat. Per browser: v57 49, v48 12, v97 9, v159 5, v178 17, v149 40, v150 27, v164 42, v58 6, v93 4, v94 6, v96 9, v98 11, v43 5, v46 23, v49 6, v50 5, v151 10, v154 18, v174 9, m6b 17, m8 18. NOT RUN there: the system clipboard tests (two of M6b-A13, V50-A03, V50-A04), and the new cases on a build without the fix, which failed headless only.
