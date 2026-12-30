# V-173 contract: undo keys on every control of a panel, and in an extension's fields

Status: DRAFT 2026-12-31 (KST). Full tier (user-visible behaviour and one public export). Visualization-track item [V-173](d9-visualization-track.md#status-index). It extends the [V-164 contract](viz-v164-field-keys-contract.md), whose rules U1 to U3 and K1 to K8 keep their meaning. One unit.

## 1. Cause

Both faults were reproduced on `fbeb0643` in the container's Chromium by the tests of section 4.

- **Controls without text.** V-164 gave the undo keys to `TextField`, `FontField` and the colour picker only. A menu, checkbox, slider or button of a panel keeps the focus after keyboard use ([V57-F4](viz-v57-canvas-focus-contract.md#2-behaviour)), and a menu also after a pointer closed it without a new choice. The editor reads its keys from the canvas, so Ctrl+Z on such a control does nothing. V-164 listed this as a limit.
- **The star panel.** `apps/next-host/src/m8-star-panel.tsx` has its own `<input>` with its own draft. Its "Points", "Inner ratio" and "Corner radius" never got V-164's keys, so Ctrl+Z after Enter is the browser's text undo, and the blur commits the old text as a new step. An extension's panel may import only `@vector-studio/ui` and `react` (M8-B3), which exports no part of V-164, and `EditorPanels` gives the fields below it no undo and redo to run.

A search of all `<input>`, `<select>` and `<textarea>` elements of `packages/ui` and `apps/next-host` found no other field that commits on Enter, keeps the focus and skips V-164's rules, except the toolbar's "polygon sides", which V164-Q1 left out.

## 2. Behaviour

**V173-K1 controls without text.** The keys of V164-K1 (`Mod+Z`, `Mod+Shift+Z`, `Mod+Y`, read by `historyKey`) run the editor's `undo` or `redo` when they are pressed on a control of a built-in panel that takes no text: a menu (`select`), checkbox, switch, slider, colour well or button. The key's default is prevented, also with nothing to undo. The control keeps the focus and shows the document's new value; selection, tool and text edit mode are left as V164-K1 leaves them. A held key repeats, and a repeat whose first key-down was not in this panel is left to the browser. No other key changes: Escape on these controls stays as it is.

**V173-K2 where.** The built-in panels are `PropertyPanel`, `PropertySections`, `CanvasSection`, `StylesPanel`, `AppearancePanel` (both layouts), `ExportPanel` and `ImportPanel`. The rule is one key handler on the root element of each, so a control added later has it too, and no element, attribute or style of the markup changes.

**V173-K3 what keeps its own rule.** The handler leaves alone: a key whose default something below it prevented; a key pressed in a text field or text area, which has V-164's rules or, for the instance's "Layer text", the browser's; a key inside a dialog, so the colour picker keeps V149-P5; a key inside an open menu (`role="menu"`), where no shortcut runs (V57-F2); and a key of an input method's composition (V164-K7).

**V173-K4 the control goes away.** V164-K3 applies: when the undo or redo removes or disables the focused control, the focus goes to the nearest canvas, unless the host moved it to another control.

**V173-E1 an extension's panel.** `EditorPanels` gives the fields in its panels the editor's undo and redo. `@vector-studio/ui` exports `useFieldKeys()`, V-164's hook, and the type `FieldKeysText` of what it reads: `{ unaccepted, droppable?, drop }`, where `droppable` is `unaccepted` when left out. It returns `keyDown(event, text)`, which answers whether it took the key, and `blur()`, which the field calls when it loses the focus. A field above which there is no `EditorPanels` or built-in panel leaves the undo keys to the browser. The other controls of an extension's panel are not changed: they are the host's.

**V173-E2 the star's fields.** "Points", "Inner ratio" and "Corner radius" follow V164-U1 to U3 and K1 to K7, in the studio and in the M8 layout: after an accepted value the undo keys act on the document, with a typed or refused text they stay the browser's, and Escape drops such a text or gives the focus to the canvas. A refusal mark still goes with the next typing, as today. What each field reads, refuses, steps and commits does not change.

No command, document format, export output or `FORMAT_REVISION` changes, and no visible word.

## 3. Alternatives

- **One handler per panel, adopted.** A handler on each menu, checkbox, slider and button would be the same rule written dozens of times, and the next control would miss it.
- **Menus alone, rejected.** The cause is the same for all controls without text, and the narrow rule needs an extra condition to leave the others broken.
- **Keys read on the window, rejected.** V-57 rejected it: the editor would compete with the host page's keys.
- **Exporting `TextField`, rejected.** It would make its 20 props public. The hook is small and leaves the look of the field to the host.

## 4. Acceptance

New tests in the suite `test:v164-field-keys` (`tests/v164-field-keys/v173-panel-keys.spec.ts`), on `?test=1&layout=studio` in headed Chrome and Edge on the main PC, with the headless smoke project for the container. No test uses the clipboard, and keys go to the page alone.

| ID | Criterion | Evidence |
| --- | --- | --- |
| V173-A1 | The menu "Instance component" after a new choice by key: Ctrl+Z restores document and menu, Ctrl+Shift+Z and Ctrl+Y redo, the menu keeps the focus, and leaving it adds no step. A held key repeats; a Hangul `key` with `code` KeyZ, and Meta, work; a repeat begun elsewhere, a composing key and a plain Z do nothing | Browser |
| V173-A2 | The same undo and redo on a checkbox, the opacity slider, a flip button, the blend mode menu, a colour well, an Export menu, a Canvas button and a button of the local styles. With nothing to undo, the key changes nothing and its default is prevented | Browser |
| V173-A3 | An undo that takes the focused menu away leaves the focus on the canvas, and the next Ctrl+Z there undoes one more step | Browser |
| V173-A4 | A typed text in a field, an open style menu and "Layer text" keep the key from the editor. One press in the picker's colour model menu is one undo step | Browser |
| V173-A5 | While a text is edited, an undo from the "Font weight" menu keeps text edit mode and its range | Browser |
| V173-A6 | Each star field, in the studio and the M8 layout: a value, Enter, Ctrl+Z restores document and field with the focus kept, both redo keys work, and leaving the field adds no step. A step of the arrow keys is undone too | Browser |
| V173-A7 | In a star field a typed or refused text keeps the undo keys with the browser; Escape drops it and its mark; the document's text typed again gives the keys back; Escape without such a text focuses the canvas; an undo that takes the star away does too | Browser |
| V173-A8 | On the base commit A1, A2, A3, A5, A6 and A7 fail. The first three cases of A4 pass there too and prove nothing alone | Browser, on the base commit |
| V173-A9 | The export lists of `m8-u3-ui-api` and `m8-u6-host-api` name `useFieldKeys` and nothing else new | Unit |
| V173-A10 | Still pass: `test:unit`, `pnpm check`, and `test:` `v164-field-keys` (its V-164 tests unchanged in content), `v146-panel-layout`, `v162-theme`, `v57-canvas-focus`, `v149-colour-picker`, `v150-label-drag`, `v165-export-settings`, `v39-styles`, `v110-star-tool`, `v170-corners`, `v62-panel-names`, `m8-next-host` | Container, then headed on the main PC |

## 5. Limits

- The limits of V-164's section 5 stay, but for the one on menus, checkboxes and the font list's button, which this item lifts for the built-in panels. A host's own chord for undo still works on the canvas only.
- The layer list, page list, toolbars, rulers and command search are not panels of fields and keep today's behaviour, and so do "polygon sides" (V164-Q1) and the buttons of an extension's panel.
- Escape on a menu, checkbox or button does not go to the canvas.
- While the browser shows a menu's list, the keys belong to that list.

## 6. Questions (추천안 자동 채택, 2026-12-31)

| ID | Question | Adopted |
| --- | --- | --- |
| V173-Q1 | Only menus, or every control without text? | Every one; the cause is one (section 3) |
| V173-Q2 | How does an extension's field get the keys? | The hook `useFieldKeys` is exported, and `EditorPanels` provides undo and redo (E1) |
| V173-Q3 | Does Escape on these controls go to the canvas as well? | No; not asked for, and a menu's own Escape closes its list. Backlog |

## 7. Documents

Changed with the code: [V-164](viz-v164-field-keys-contract.md) section 5 (the lifted limit), [V-57](viz-v57-canvas-focus-contract.md) F4 (a note), [V-114](viz-v114-star-panel-contract.md) (the star's keys), `docs/requirements.md` (Editing behavior), `docs/host-api.md` (canvas focus and panel fields, the new export) and the track's row.

## 8. Record

- 2026-12-31 (KST): faults noted by V-171 U2 and V-170 U3; causes reproduced as in section 1; the answers of section 6 adopted as the recommended options.
