# V-57 contract: shortcuts work after a panel press

Status: DONE 2026-12-23 (#620; record in section 7). Full tier (user-visible behaviour). Visualization-track item [V-57](d9-visualization-track.md#status-index). It follows from the user's approval of 2026-12-23 of the gap-audit fixes ("전체 진행해") and closes a limit disclosed in [V-49, section 8](viz-v49-text-styles-contract.md#8-disclosures). [V-144](viz-v144-focus-on-open-contract.md) (2026-12-28) adds the focus when the studio opens.

## 1. Cause

`EditorCanvas` reads keys, copy, cut and paste only while its canvas or hidden text input has focus. A mouse press on a panel button moves focus to that button, so the next key goes to the button and Ctrl+Z does nothing until the canvas is pressed. The same happens after a press on a layer row, on an empty part of a panel (focus goes nowhere) and on a button that then becomes disabled. Reproduced on `6ad3b2a` in Chrome on the main PC and in the container's Chromium.

## 2. Behaviour

**V57-F1 return.** In next-host's studio layout, once a primary pointer press that began in the studio ends (a click, or a drag such as a layer row's) and its handlers have run synchronously, focus goes to the canvas when it is

- on a button, checkbox, radio or file control, or a `summary`; or
- nowhere (the body), unless text on the page is selected, so Ctrl+C still copies it.

**V57-F2 keep.** Nothing moves while a menu in the studio is open, wherever focus is, so no shortcut runs under it; nor for focus in a dialog, nor after a press in V-50's guide, which covers the canvas and has an address to copy. Focus also stays in a text or number field and on a host's own widget that is not one of F1's controls; a panel's field gives it to the canvas on Escape, or when an undo from it takes the field away ([V-164](viz-v164-field-keys-contract.md), K3 and K5). A field that was being typed in still commits first, because the pressed button takes focus before it is handed on. Swatches and the other buttons that never take focus leave it where it was, in a field too.

**V57-F3 pickers.** A select, colour well or slider gives focus back on its own `change`, when a pointer and not a key was used last. A `change` that arrives after another control took focus moves nothing.

**V57-F4 keyboard.** Enter or Space on a focused button, and arrow keys on a select or slider, never move focus, so keyboard users keep their place. Tab order is unchanged, but Tab on the canvas may select a sibling first ([V-93](viz-v93-select-inner-contract.md), V93-K3). Amended by [V-58](viz-v58-rename-page-double-click-contract.md) (2026-12-23): Enter or Escape that closes the text field it was pressed in gives focus to the canvas. Amended by [V-164](viz-v164-field-keys-contract.md) (2026-12-30): Escape in a panel's field without a typed text gives focus to the canvas. Since [V-173](viz-v173-panel-undo-keys-contract.md) (2026-12-31) the undo keys work on a panel's control that kept the focus, which goes to the canvas only when the undo takes the control away. Since [V-181](viz-v181-page-selection-rows-contract.md) (2027-01-02) `Ctrl+A` on a control without text selects the layers and gives the focus to the canvas. One exception since 2026-12-30: the Text section's link button puts the focus in the field it opens ([V161-K9](viz-v161-text-justify-links-spacing-contract.md#4-links-u2)).

**V57-F5 text edit mode.** When `EditorCanvas`'s canvas gets focus while text edit mode is set, it passes focus to its text input. So B, I or U pressed from a panel field commits the field, applies the style, keeps the text selection, and the next typed character goes to the text. This is a rule of `packages/react`, for any host; it adds no export or prop.

After F1, Space pans and Enter acts on the canvas rather than pressing the same button again; a second mouse press still does. As before, a press on a control outside the text run controls ends text edit mode.

## 3. Placement and alternatives

F1 to F4 are in `apps/next-host/src/v57-canvas-focus.ts`, on the studio's root element. Where focus belongs is the host's decision: only it knows its page. `docs/host-api.md` says that shortcuts need focus on the canvas, that a host gives it back with `focus()` on the `<canvas>` that `EditorCanvas` renders, and points to the studio's code. The M8 layout is unchanged.

- Listening for keys on the window: the editor would compete with a host page's own keys, and Space and Enter would still press the focused button.
- Preventing focus on each button's mouse press: a field being typed in would not commit, and every panel control would need it.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V57-A1 | Undo and redo work right after Align left; Delete after a layer row; undo after an empty part of a panel; Delete after a disabled button; redo after the Undo button disabled itself; undo after a layer row drag | `test:v57-canvas-focus` |
| V57-A2 | The zoom menu keeps focus while open, a press on its edge then Delete deletes nothing, and the canvas has focus after a pick; the same after a pick in a style menu, a pointer Cancel of the New file dialog, a slider drag (then undo), and a select's change by pointer but not by key. A colour well's late `change` leaves focus on a select or button pressed since | `test:v57-canvas-focus` |
| V57-A3 | A button pressed with Enter and Space, and a slider moved by an arrow key, keep focus; a pressed field keeps focus, Delete there deletes no layer and a swatch leaves focus in it; a layer can be renamed by double-click; page text selected right after editing a field keeps focus off the canvas | `test:v57-canvas-focus` |
| V57-A4 | In text edit mode, a size typed in the panel, then B, then typing: the size commits, the text is bold and the typed text replaces the selection | `test:v57-canvas-focus` |
| V57-A5 | The decision table of F1 to F3. F5: canvas focus goes to the text input in text edit mode, without leaving it, and stays on the canvas otherwise (the canvas's `onFocus` itself is covered by A4) | `tests/unit/v57-canvas-focus.test.ts` |
| V57-A6 | With the guide shown, a layer selected and the clipboard refused, Ctrl+C copies the address | `test:v50-webgpu-guide` |
| V57-A7 | Still pass: `test:m6b-next-host`, `test:m8-next-host`, `test:v38-rulers`, `test:v39-styles`, `test:v42-align`, `test:v43-autosave`, `test:v46-topbar`, `test:v48-layer-drag`, `test:v49-text-styles`, `test:v50-webgpu-guide`, `test:v51-new-document`, `test:v54-copy-style`, `test:v55-duplicate-page` | Headed on the main PC |

`test:v57-canvas-focus` runs on `?test=1&layout=studio` in headed Chrome and Edge, with a headless smoke project.

## 5. Limits

- Assistive technology that activates a button without a mouse click (a click whose `detail` is 0) counts as keyboard use, so focus stays on the button.
- After a pointer press, Tab goes on from the canvas instead of from the pressed control. Since V-93, with a layer selected that has siblings, that takes `Ctrl+M` first (V93-K3).
- A select closed without a new choice, a colour well closed without a pick, or a slider pressed at its present value sends no `change`, so it keeps focus until the next press.
- B, I and U take focus only from a field. Pressed while another control, such as a select, has focus, they leave it there.
- A rename confirmed with Enter in the layer tree still leaves focus nowhere, since no pointer was pressed. Lifted by [V-58](viz-v58-rename-page-double-click-contract.md) (2026-12-23).
- The operating system's select popup and colour picker are not driven by the specs: the select case dispatches its events, and the colour well's `change` is dispatched. Section 7 has a separate check of both.

## 6. Amended documents

- [V-51](viz-v51-new-document-contract.md) H3 and A4: a pointer press on Cancel or Start new gives focus to the canvas; Escape and the keyboard still return it to New file.
- [V-49](viz-v49-text-styles-contract.md) section 8: the limit about a button pressed from a panel field is lifted in the studio.
- [M6b](mvp-m6b-text-editing-contract.md) M6b-H1: the text input also takes focus when the canvas is focused in text edit mode (F5).
- `docs/requirements.md` (Editing behavior) and `docs/host-api.md` (The provider and the canvas).

## 7. Record

- Cause reproduced 2026-12-23 in the container: without the change the A1, A2 and undo cases of `test:v57-canvas-focus` fail.
- Contract review r1 (2026-12-23): NOT READY, three blocking findings (V-51's focus rule, V-50's refused copy, keys reaching the canvas under an open menu), eight should-fix and five nits. All are applied in r2, or listed in section 5.
- Review r2 of the contract and the code (2026-12-23, `6c031f7`): NOT READY, one blocking finding (a picker's late `change` took focus from another picker pressed since), four should-fix and seven nits; all applied, or listed in section 5.
- Review r3 (2026-12-23, `bc981fb`): NOT READY, one blocking finding (a `change` of any field could move focus while the next press was held); applied with two regression cases that fail without the fix.
- Container run at `bc981fb` (2026-12-23, headless Chromium with V-52 and V-55 merged; not the headed evidence): v39 1, v42 2, v43 5, v46 17, v48 11 (1 skipped), v49 6, v50 7, v51 6, v55 1 (1 skipped), m6b 19 and m8 18 pass. `test:v38-rulers` passes 6 of 7: its canvas capture case finds no GPU backend in the container.
- Review r4 (2026-12-23, `2ef71c5`): READY, three nits, two applied. The third, a picker that its own `change` removes, does not occur today.
- Container run at `2ef71c5` (V-54 merged): `test:v57-canvas-focus` 11, v49 6, v50 7, v51 6 and `test:v54-copy-style` pass.
- Headed run on the main PC (2026-12-23, `e1754605`): 114/114 in Chrome and 114/114 in Edge. Per browser: v57 11, m6b 19, m8 18, v38 7, v39 1, v42 2, v43 5, v46 17, v48 12, v49 6, v50 7, v51 6, v54 1 and v55 2.
- System popups, same machine and revision, both browsers: after Multiply was chosen in Blend mode, focus was on the canvas and Ctrl+Z undid it; after a colour was changed in the colour well, a press on the Blend mode dropdown applied the colour and the dropdown was still open 1.5 s later. Items inside the popups were chosen through Windows accessibility; choosing them with the mouse by hand is NOT RUN.
- Correction, 2026-12-24 (light tier; acceptance check: the new case of `test:v57-canvas-focus` fails without it). `v39-styles.spec.ts` was reported to fail now and then where Escape closes the fill menu: focus was not on the menu's button. F1's settle after a pointer-up runs in a timer, and a busy page can deliver the Escape first; the settle then finds a focused button and no menu, and moves focus to the canvas, against F4. Settles that are still due, F3's after a `change` too (not covered by the new case), now run before the next key is handled; that key itself still goes to the control that had focus. With timers held back the case fails without the change and passes with it. The reported failure itself did not occur in 36 runs here, 16 of them under CPU load, so that it had this cause is inferred from the symptom. Independent review: READY, three nits, applied here and in the test's delay. Headed on the main PC at `5c7a53c8` (2026-12-24): 34 of 34; Chrome and Edge each `v57-canvas-focus` 12/12 and `v39-styles` 5/5, with some real key input during the run.
- Correction, 2026-12-25, item V-120 (light tier; acceptance check: the new case "focus given after a press ended stays" of `test:v57-canvas-focus` fails without it). V96-A05 "a right click selects the row" failed now and then: on the main PC at `main` 15536d5, alone with 20 repeats per browser, Chrome failed 1 of 20 and Edge 4 of 20, and the cloud's headless Chromium 8 of 15. Each time Shift+F10 opened the canvas menu and not the row's. The test closes a menu by a press on the top bar and then gives the focus to a layer row by code. F1's settle after a pointer-up runs in a timer. When that settle ran after the row had the focus, by the timer itself or by the key press that runs a pending settle first (the correction of 2026-12-24), it took the focus to the canvas, because a row's name is a button; F1 itself speaks only of the focus as the press's own handlers left it. Now the settle remembers what had the focus when the handlers of the release and of the click were done, and moves nothing when another control has it by the time the settle runs; focus that has fallen to nowhere since (a control that went away) still goes to the canvas, as F1 says. Focus that a key gives was never taken, since the key settles the press first; this took focus given by code, as a host's own code can give it. The release of another button while a press is pending does not replace what that press remembers. Not covered, and without a test: a click made by code, or a primary release outside the studio, while a press is pending does replace it, so focus that code gave to a button just before can still go to the canvas. With the first form of the change (e96b3d4), the cloud run of V96-A05 passed 30 of 30. Independent review at e96b3d4 (2026-12-25): READY WITH FOLLOW-UPS, no blocking finding; with zero-delay timers held back 60 ms V96-A05 failed 5 of 6 without the change and passed 6 of 6 with it. Its follow-ups are applied: the nowhere case above with a regression case (in the review's emulated touch tap on a disabled button the first form of the change never reached the canvas, 0 of 8, against 3 of 8 before the change), and this record names both paths. Cloud checks at the final code (2026-12-25, headless Chromium, not headed evidence): `test:v57-canvas-focus` 14/14, V96-A05 20 of 20 repeats, `test:v96-layer-search-menu` 9/9, `test:v58-rename-pages` 6/6, `test:v48-layer-drag` 11 passed and 1 skipped, `test:v51-new-document` 6/6, `test:v46-topbar` 20/20. Second review, of the follow-up commit f1d8dd6 (2026-12-25): READY WITH FOLLOW-UPS, no blocking finding; the nowhere case fails with the first form's conditions (5 of 5) and passes with the final ones, and a right-button release no longer disturbs a pending press (5 of 5). Its correction of this record is applied. Headed run on the main PC at f1d8dd6 (2026-12-25 16:07 to 16:17 KST, Chrome and Edge, as reported by the PC thread through the coordinator): 170 of 170 in one round, per browser `test:v57-canvas-focus` 14/14, `test:v96-layer-search-menu` 9/9, `test:v58-rename-pages` 6/6, `test:v48-layer-drag` 12/12, `test:v51-new-document` 6/6, `test:v46-topbar` 20/20, `test:m8-next-host` 18/18; then V96-A05 alone with 20 repeats per browser, the same command as before the fix: 40 of 40, against 35 of 40.
