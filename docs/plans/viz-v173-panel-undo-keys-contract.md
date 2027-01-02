# V-173 contract: undo keys on every control of a panel, and in an extension's fields

Status: APPROVED 2026-12-31 (KST), 추천안 자동 채택. Full tier (user-visible behaviour and one public export). Visualization-track item [V-173](d9-visualization-track.md#status-index). It extends the [V-164 contract](viz-v164-field-keys-contract.md), whose rules U1 to U3 and K1 to K8 keep their meaning. One unit.

## 1. Cause

Both faults were reproduced on `fbeb0643` in the container's Chromium by the tests of section 4.

- **Controls without text.** V-164 gave the undo keys to `TextField`, `FontField` and the colour picker only. A menu, checkbox, slider or button of a panel keeps the focus after keyboard use ([V57-F4](viz-v57-canvas-focus-contract.md#2-behaviour)), and a menu also after a pointer closed it without a new choice. The editor reads its keys from the canvas, so Ctrl+Z on such a control does nothing. V-164 listed this as a limit.
- **The star panel.** `apps/next-host/src/m8-star-panel.tsx` has its own `<input>` with its own draft. Its "Points", "Inner ratio" and "Corner radius" never got V-164's keys, so Ctrl+Z after Enter is the browser's text undo, and the blur commits the old text as a new step. An extension's panel may import only `@vector-studio/ui` and `react` (M8-B3), which exports no part of V-164, and `EditorPanels` gives the fields below it no undo and redo to run.

A search of all `<input>`, `<select>` and `<textarea>` elements of `packages/ui` and `apps/next-host` found no other field that commits on Enter, keeps the focus and skips V-164's rules, except the toolbar's "polygon sides", which V164-Q1 left out.

## 2. Behaviour

**V173-K1 controls without text.** The keys of V164-K1 (`Mod+Z`, `Mod+Shift+Z`, `Mod+Y`, read by `historyKey`) run the editor's `undo` or `redo` when they are pressed on a control of a built-in panel that takes no text: a menu (`select`), checkbox, switch, slider, colour well, link or button. The key's default is prevented, also with nothing to undo. The control keeps the focus and shows the document's new value; selection, tool and text edit mode are left as V164-K1 leaves them. A control that shows no value of the document, such as the quick export's "Export format", keeps what it shows, and the key acts on the document as on the canvas. A held key repeats; a repeat runs only when this handler took the last key-down without `repeat` of the same key as an undo or redo key and the control has kept the focus since, and is left to the browser otherwise. No other key changes: Escape on these controls stays as it is. (Since [V-181](viz-v181-page-selection-rows-contract.md), 2027-01-02, next-host's studio takes `Ctrl+A` there too.)

While a pointer holds a slider, the keys do nothing on any of these controls, also when Tab has moved the focus off the slider, and their default is prevented, as during a drag of a field's name (V-150): an undo would move the thumb under the pointer, and the release would commit a new step over the redo.

**V173-K2 where.** The built-in panels are `PropertyPanel`, `PropertySections`, `CanvasSection`, `StylesPanel`, `AppearancePanel` (both layouts), `ExportPanel` and `ImportPanel`. The rule is one key handler on the root element of each, so a control added later has it too, and no element, attribute or style of the markup changes. `PropertySections` has a root only while a layer is selected; with nothing selected its one section, the style and list buttons of a text about to be typed, has the handler. `PropertyPanel` holds other panels' roots: the inner handler takes the key, and K3's first exception keeps it one step.

**V173-K3 what keeps its own rule.** The handler leaves alone: a key whose default something below it prevented; a key pressed in a text field or text area, which has V-164's rules or, for the instance's "Layer text", the browser's; a key inside a dialog, so the colour picker keeps V149-P5; a key inside an open menu (`role="menu"`) or on the button whose menu is open (`aria-haspopup="menu"` with `aria-expanded="true"`), since no shortcut runs under a menu (V57-F2); and a key of an input method's composition (V164-K7).

**V173-K4 the control goes away.** V164-K3 applies: when the undo or redo removes or disables the focused control, the focus goes to the nearest canvas, unless the host or the panel moved it to another control. A control that is drawn again as another element counts as removed.

**V173-E1 an extension's panel.** `EditorPanels` gives the fields in its panels the editor's undo and redo. `@vector-studio/ui` exports `useFieldKeys()`, V-164's hook, and the type `FieldKeysText` of what it reads: `{ unaccepted, droppable?, drop }`, where `droppable` is `unaccepted` when left out. It serves an `<input>`: `keyDown` takes React's `KeyboardEvent<HTMLInputElement>`. It returns `keyDown(event, text)`, which answers whether it took the key, and `blur()`, which the field calls when it loses the focus. A field above which there is no `EditorPanels` or built-in panel leaves the undo keys to the browser. The other controls of an extension's panel are not changed: they are the host's.

**V173-E2 the star's fields.** "Points", "Inner ratio" and "Corner radius" follow V164-U1 to U3 and K1 to K7, in the studio and in the M8 layout: after an accepted value the undo keys act on the document, with a typed or refused text they stay the browser's, and Escape drops such a text or gives the focus to the canvas. A refusal mark still goes with the next typing, as today. What each field reads, refuses, steps and commits does not change.

No command, document format, export output or `FORMAT_REVISION` changes, and no visible word.

## 3. Alternatives

- **One handler per panel, adopted.** A handler on each menu, checkbox, slider and button would be the same rule written dozens of times, and the next control would miss it.
- **Menus alone, rejected.** The cause is the same for all controls without text, and the narrow rule needs an extra condition to leave the others broken.
- **Keys read on the window, rejected.** V-57 rejected it: the editor would compete with the host page's keys.
- **Exporting `TextField`, rejected.** It would make its 20 props public. The hook is small and leaves the look of the field to the host.

## 4. Acceptance

New tests in the suite `test:v164-field-keys` (`tests/v164-field-keys/v173-panel-keys.spec.ts`), on `?test=1&layout=studio` in headed Chrome and Edge on the main PC, with the headless smoke project for the container; the plain `AppearancePanel` on `?bench=1`, A6 also on the M8 layout, and `PropertySections` and the hook alone in a page of their own. No test uses the clipboard, and keys go to the page alone.

| ID | Criterion | Evidence |
| --- | --- | --- |
| V173-A1 | The menu "Instance component" after a new choice by key: Ctrl+Z restores document and menu, Ctrl+Shift+Z and Ctrl+Y redo, the menu keeps the focus, and leaving it adds no step. A held key repeats; a Hangul `key` with `code` KeyZ, and Meta, work; a repeat begun elsewhere (also after a press that the menu took), a composing key and a plain Z do nothing | Browser |
| V173-A2 | The same undo and redo, one step a key, on a checkbox, the opacity slider, a flip button, the blend mode menu, a colour well, a menu of a saved export setting, the colour well of the Canvas section, a button of the local styles, the Import button, a menu of the plain `AppearancePanel` (`?bench=1`) and, of `PropertySections` mounted alone, a menu and the B button of a text about to be typed, for an earlier step that leaves nothing selected. With nothing to undo, the key changes nothing and its default is prevented. While the mouse holds the opacity slider the keys change nothing, their default is prevented, and the release commits one step; after Tab, which commits the value, the keys on another control change nothing either | Browser |
| V173-A3 | An undo that takes the focused menu away, and one that disables it (the scale of a saved export setting whose format goes back to SVG), leave the focus on the canvas, and the next Ctrl+Z there undoes one more step | Browser |
| V173-A4 | A typed text in a field, an open style menu, its button while an empty menu is open, and "Layer text" keep the key from the editor. Escape on a menu keeps focus, selection and document. A plain Z held on a menu that becomes the undo key when Ctrl goes down runs nothing. One press in the picker's colour model menu is one undo step | Browser |
| V173-A5 | While a text is edited, an undo from the "Font weight" menu keeps text edit mode and its range | Browser |
| V173-A6 | Each star field, in the studio and the M8 layout: a value, Enter, Ctrl+Z restores document and field with the focus kept, both redo keys work, and leaving the field adds no step. A step of the arrow keys is undone too | Browser |
| V173-A7 | In a star field, in both layouts, a typed or refused text keeps the undo keys with the browser; Escape drops it and its mark; the document's text typed again gives the keys back; Escape without such a text focuses the canvas; an undo that takes the star away does too. A field with the hook and no `EditorPanels` above it leaves the undo keys to the browser | Browser |
| V173-A8 | On the base commit A1, A2, A3, A5, A6 and A7 fail. A4 and A7's typed and refused texts pass there too and prove nothing alone; the field with the hook alone cannot run there, since the export is missing | Browser, on the base commit |
| V173-A9 | The export lists of `m8-u3-ui-api` and `m8-u6-host-api` name the function `useFieldKeys` and the type `FieldKeysText`, and nothing else new | Unit |
| V173-A10 | Still pass: `test:unit`, `pnpm check`, and `test:` `v164-field-keys` (its V-164 tests unchanged in content), `v146-panel-layout`, `v162-theme`, `v57-canvas-focus`, `v149-colour-picker`, `v150-label-drag`, `v165-export-settings`, `v39-styles`, `v110-star-tool`, `v170-corners`, `v62-panel-names`, `v122-component-properties`, `v151-tidy-up`, `v153-selection-colours`, `v159-reorder-properties`, `v161-text`, `v171-exposed-preferred`, `v30-export`, `v33-svg-import`, `v69-font-list`, `v92-number-fields`, `m4-next-host`, `m8-next-host` | Container, then headed on the main PC |

## 5. Limits

- The limits of V-164's section 5 stay, but for the one on menus, checkboxes and the font list's button, which this item lifts for the built-in panels. A host's own chord for undo still works on the canvas only.
- Other surfaces keep today's behaviour: the lists of layers, pages, artboards, components and files, the artboard presets, the toolbars, the status bar, the rulers, the find panel, the path data box of `?debug=1`, the command search, "polygon sides" (V164-Q1), the headings of `EditorPanels` and the buttons of an extension's panel.
- A control that its own key press removes (the "−" of an effect pressed with Enter) leaves the focus nowhere, as today, so the next Ctrl+Z is not heard until a press or Tab. Backlog.
- The code of a refused command under the star's fields (`star-refusal`) stays until the next command, as V-164 lists for the built-in panels.
- Escape on a menu, checkbox or button does not go to the canvas.
- A text field keeps V-164's rules while a pointer holds a slider: after Shift+Tab from the held opacity slider into its field, Ctrl+Z undoes.
- While the browser shows a menu's list, the keys belong to that list.

## 6. Questions (추천안 자동 채택, 2026-12-31)

| ID | Question | Adopted |
| --- | --- | --- |
| V173-Q1 | Only menus, or every control without text? | Every one; the cause is one (section 3) |
| V173-Q2 | How does an extension's field get the keys? | The hook `useFieldKeys` is exported, and `EditorPanels` provides undo and redo (E1) |
| V173-Q3 | Does Escape on these controls go to the canvas as well? | No; not asked for, and a menu's own Escape closes its list. Backlog |

## 7. Documents

Changed with the code: [V-164](viz-v164-field-keys-contract.md) section 5 (the lifted limit), [V-57](viz-v57-canvas-focus-contract.md) F4 (a note), [V-114](viz-v114-star-panel-contract.md) (the star's keys), [M8](mvp-m8-host-api-ui-contract.md) (the exports and `EditorPanels`), `docs/requirements.md` (Editing behavior), `docs/host-api.md` (canvas focus and panel fields, the new export) and the track's row.

## 8. Record

- 2026-12-31 (KST): faults noted by V-171 U2 and V-170 U3; causes reproduced as in section 1; the answers of section 6 adopted as the recommended options.
- 2026-12-31 (KST): contract review r1, NOT READY: two blocking findings (`PropertySections` without a root element, the button of an open menu), seven should-fix and seven nits. All are applied, two of them as limits (section 5: a control that its own key press removes, the surfaces left out).
- 2026-12-31 (KST): contract review r2, READY for this text: two should-fix (more suites, when a held key's memory ends) and seven nits, all applied. The contract is adopted as recommended (추천안 자동 채택).
- 2026-12-31 (KST): implemented as written. Results: [record](../evidence/v173/record.md).
- 2026-12-31 (KST): review of the code and evidence at d282301a, ACCEPTED WITH FOLLOW-UPS: nothing blocking, two should-fix (the record) and eight nits, all applied. K1's sentence on a held slider now names the other controls too.
- 2026-12-31 (KST): second review, of 0c22d6ce: nothing blocking, two should-fix and five nits in the documents, applied. Headed Chrome and Edge at 6628bbfa: 1,116 passed, 2 skipped, 0 failed.
