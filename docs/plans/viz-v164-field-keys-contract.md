# V-164 contract: undo keys and Escape in a panel field after Enter

Status: DONE 2026-12-30 (KST), [#810](https://github.com/npclown/vector-studio/pull/810) ([record](../evidence/v164/record.md)). Full tier (user-visible behaviour). Visualization-track item [V-164](d9-visualization-track.md#status-index). The design (option A of section 3) and the answers of section 6 were adopted as the recommended options on 2026-12-30 under the user's standing rule of 2026-10-24; the user is told of them when the item is done. One unit.

## 1. Cause

Probed on the build of [#808](https://github.com/npclown/vector-studio/pull/808) (`6ae7eeee`) in the container's Chromium with the field "Size" of the Text section, in and out of text edit mode, and seen by hand on the main PC in Chrome and Edge with "Size" and "Letter spacing".

- After Enter a property field keeps the focus on purpose ([V58-R1](viz-v58-rename-page-double-click-contract.md#2-behaviour), V58-A2), so that a person can type the next value. The editor reads its undo keys and Escape from the canvas, so the field gets them instead.
- **Undo.** Ctrl+Z in the field is the browser's own text undo. With a size of 60: type 30, Enter, Ctrl+Z. The field shows "60", the document stays at 30 and the undo depth does not change. Further presses do nothing. When the field then loses the focus, it commits the "60" as a new undo step, so the person's undo has become a second edit.
- **Escape.** Escape does nothing in a field. While a text is edited the focus therefore never returns to the text, and text edit mode does not end by Escape.

[V149-P5](viz-v149-colour-picker-contract.md) already runs the editor's undo from the colour picker, outside its text fields.

## 2. Behaviour

The rules are for `TextField` (`fields.tsx`) and `FontField` (`font-field.tsx`) of `packages/ui`, so every host and every built-in panel gets them: the property panel and its sections, the styles and variables panels, the canvas panel, the plain Appearance aside (`PlainFields`) and the colour picker's fields. No export, prop, command, document format or export output changes, and `FORMAT_REVISION` stays. Code that needs an effect or a window listener (K3, K6) goes in a module of its own: `tests/unit/m9-u1-text-field.test.ts`, which forbids effects in `fields.tsx`, keeps passing unchanged.

**V164-U1 unaccepted text.** A field holds unaccepted text in three cases: its text differs from the value the document gives it (also a search text of the font field, which a blur drops and does not commit); it is a mixed field that was typed in and is empty again, which a blur commits as an empty value ([V161-K6](viz-v161-text-justify-links-spacing-contract.md)); or it carries the refusal mark (`aria-invalid`).

**V164-U2 an accepted text shows the document's value.** When Enter, a blur, an arrow key step ([V92-F4](viz-v92-number-fields-contract.md)) or a drag of the name ([V-150](viz-v150-label-drag-contract.md)) is accepted, the field shows the document's value at once, also when the document did not change (a hex typed as `FF0000` over `#ff0000`, a dash pattern typed as `4, 2` over `4 2`). Number fields do so today (V92-F7), and the font field shows the listed spelling of a name; this extends it to every `TextField`, which amends V92-F7's last sentence. Such a field holds no unaccepted text.

**V164-U3 the mark leaves with the text.** When typing or the browser's undo brings a marked field's text back to the document's value, the refusal mark and its sentence are removed, so the field holds no unaccepted text again. Other typing leaves the mark as it is today. A mixed field that was typed in and is empty is not back: it may lose the mark, but it stays unaccepted by U1 until Escape (K4), a commit or another selection, also when the browser's undo emptied it.

**V164-K1 undo and redo.** The chords of the default keymap for `undo` and `redo` (`Mod+Z`, `Mod+Shift+Z`, `Mod+Y`), pressed in a field that holds no unaccepted text, run the editor's `undo` or `redo` as the same key on the canvas does, also in text edit mode. The browser's own undo does not run (the key's default is prevented). The field keeps the focus and shows the document's new value, which may be the value of another selection. When there is nothing to undo or redo, the key still does nothing else. A held key repeats. With the font field's list open the list stays open, as for any change of the value. The key's letter is read by the rule of editor-core's `eventToken` (`key`, and `code` for a single non-ASCII character, `Process` or `Unidentified`), restated in `packages/ui`, which may not import editor-core; Ctrl or Meta counts as `Mod` on every platform and Alt never does, as in V149-P5. The picker's `historyKey` becomes this one reader, so the picker and the fields agree on a Korean layout. A field without an editor above it (a unit test, the exported `ColourPicker` without `onUndo` and `onRedo`) leaves the keys alone.

**V164-K2 typed text first.** While the field holds unaccepted text these keys stay the browser's and change the text only. Who takes a key is settled when it goes down without `repeat`: the repeats of a held key that began as the browser's stay the browser's, also when they bring the text back to the document's value. A later key-down without `repeat` is a new press and, with the text back (U3), K1's. A repeat whose first key-down was not in this field is left to the browser.

**V164-K3 the field goes away.** When K1's command removes or disables the field that has the focus (the stroke, effect, dash or link it belonged to is gone), the focus goes to the nearest canvas, so the next undo key works; the repeats of a held undo key go on there, which is intended. The canvas is looked up from the field's place before the command, since a removed field has no parent, and a field that became disabled counts as gone although the browser may still name it as the active element. If the host moved the focus to another control, it stays there.

**V164-K4 Escape drops typed text.** Escape in a field with unaccepted text puts the document's value back, removes the refusal mark and its sentence, commits nothing and keeps the focus. The key's default is prevented and it is not passed on. `FontField` follows the same rule and still closes its open list by the same press; its present condition (`open` or a text that differs) gains the case of a mark alone.

**V164-K5 Escape leaves the field.** Escape in a field without unaccepted text (and, for `FontField`, with its list closed) gives the focus to the nearest canvas, found as `focusCanvas` of `text-edit-focus.ts` finds it. Nothing is committed and the selection, the tool and text edit mode stay as they are: the canvas does not get this key. In text edit mode the canvas passes the focus to its text input ([V57-F5](viz-v57-canvas-focus-contract.md#2-behaviour)), the field's `onLeaveTextEdit` is not called, and the next separate Escape ends text edit mode as it does today. Without a canvas near the field, Escape is left alone and the field keeps the focus.

**V164-K6 a held Escape counts once.** A repeat of a held Escape does nothing in the field. After K5 moved the focus, the repeats of that key are dropped until a key-down without `repeat` or the key's release, also when another key is pressed meanwhile, as [V58-R1](viz-v58-rename-page-double-click-contract.md#2-behaviour) does for a rename. So a held Escape neither clears the selection, nor ends text edit mode, nor clears the focus on an instance's inner layer (the window listener of `instance-focus.ts` is registered earlier than any listener K6 adds, so it asks whether such a hold runs, as it asks `nameDragRuns` for V-150). The rule is in `packages/ui`, for hosts without the studio's hook.

**V164-K7 composition.** A key that arrives while an input method composes (`isComposing`, or key code 229) is left alone by K1 to K6.

**V164-K8 dialogs and the picker.** Inside a dialog (`dialog`, `[role="dialog"]`), which includes the colour picker, Escape is unchanged: K4 to K6 do not apply, and the picker still closes, drops a typed text and returns the focus to its well (V149-P4, P5). U2, U3, K1 and K2 apply there, so the picker's Hex, RGB, HSL, HSB and Alpha fields run the picker's `onUndo` and `onRedo` (the editor's undo and redo in the built-in panels) when they hold no unaccepted text, and the picker shows the new value. This amends V149-P5's "outside a text field". The exported `ColourPicker` without `onUndo` and `onRedo` leaves the keys alone, as it does today. K3 does not apply in a dialog, whose own rules place the focus.

Enter still commits and the field keeps the focus (V58-A2); what it shows afterwards is U2's.

## 3. Alternatives

- **A, adopted:** the rules above.
- **B, rejected:** Enter moves the focus to the canvas. Delete or a letter typed right after Enter would then act on the layer or pick a tool, a second value could not be typed without a press, and V58-A2 would be reversed.
- **Not taken:** reading the undo keys from the editor's effective keymap (`snapshot.keymap`), so that a host's own chord for undo works in a field. The picker has the default chords too, and both should change together (section 5).

## 4. Acceptance

A new suite `test:v164-field-keys` runs on `?test=1&layout=studio` in headed Chrome and Edge on the main PC, with a headless smoke project for the container. Each criterion reads the node's value, the undo depth, the focused element and its text after each key. Keys are sent to the page, never as system-level keys.

| ID | Criterion | Evidence |
| --- | --- | --- |
| V164-A1 | "Size" 60: type 30, Enter, Ctrl+Z gives a size of 60, the field shows "60" and has the focus, the undo depth is one less; Ctrl+Shift+Z and, after another undo, Ctrl+Y give 30. A blur afterwards adds no undo step. The same for a field without a number rule and for the font field. With nothing to undo, Ctrl+Z changes neither the text nor the document. Ctrl+Z sent with `code` KeyZ and a Hangul `key` undoes too | Browser |
| V164-A2 | With "45" typed and not accepted, with a refused text, and in a mixed "Link" field that was typed in and emptied (also after a refusal), Ctrl+Z changes neither the document nor the undo depth. Repeats of that held key do not run the editor's undo. After a refused "abc", a text typed back to the document's value has no mark, and a new press of Ctrl+Z then runs the editor's undo | Browser |
| V164-A3 | Escape with a typed text, with a refused text, and in the emptied mixed "Link" field: the field shows the document's value (or "mixed"), `aria-invalid` is false, the refusal sentence is gone, the focus stays, and a blur afterwards commits nothing (the links stay) | Browser |
| V164-A4 | Escape after an accepted value: the canvas has the focus, the selection is kept, and Delete then deletes the layer. Repeats of the held Escape keep the selection, also with Shift pressed meanwhile, and keep the focus on an instance's inner layer; after the release, Escape acts on the canvas as it does today | Browser |
| V164-A5 | While a text is edited: Enter in "Size" and Ctrl+Z after it keep text edit mode and undo the size; Escape moves the focus to the canvas's text input with edit mode and the text selection kept, a typed letter goes into the text, repeats of that Escape keep edit mode, and the next press ends it | Browser |
| V164-A6 | An undo from a field that removes that field, and one that disables it ("Dash phase" when the undo takes the dash away), leave the focus on the canvas, and the next Ctrl+Z there undoes one more step | Browser |
| V164-A7 | Font field: with the list open, Escape closes it and keeps the focus, and the next Escape focuses the canvas; a typed search text is dropped by Escape; an accepted font is undone by Ctrl+Z from the field | Browser |
| V164-A8 | Ctrl+Z and Escape sent with `isComposing`, and with key code 229, change nothing: text, document, undo depth and focus stay | Browser |
| V164-A9 | Picker: a hex typed and accepted, then Ctrl+Z in the Hex field, restores the colour and the picker stays open with the old value; Escape in the Hex field still closes the picker with the focus on the well. The exported picker alone: with `onUndo` the key calls it, without it the key is left to the browser | Browser |
| V164-A10 | With the canvas's `data-text-edit-focus` removed by the test, Escape in a field without unaccepted text keeps the focus in the field | Browser |
| V164-A11 | Without the change these fail: A1, A2 (the new press), A3 (number field and "Link"), A4, A5, A6, A7 (the second Escape and the undo of a font), A9 (the undo) and A13. A8 and A10 pass there too and prove nothing alone | Browser, on the base commit |
| V164-A12 | Still pass: `test:unit` (with `m9-u1-text-field` and `m8-u7-text-run-focus` unchanged), `pnpm check`, and `test:` `m4-next-host`, `v39-styles`, `v57-canvas-focus`, `v58-rename-pages`, `v62-panel-names`, `v69-font-list`, `v92-number-fields`, `v99-opacity-percent`, `v122-component-properties`, `v131-shapes`, `v134-image-adjust`, `v149-colour-picker`, `v150-label-drag`, `v151-tidy-up`, `v152-spacing-units`, `v153-selection-colours`, `v154-find-replace`, `v161-text`, `m6b-next-host`, `m8-next-host` | Container, then headed on the main PC |
| V164-A13 | U2: a hex typed as `FF0000` over the same colour (in the picker's Hex field, the only one that takes three digits, also as `0F0`) and Enter: the field shows the document's text, the undo depth is unchanged, Ctrl+Z then runs the editor's undo and Escape focuses the canvas without a commit. The same when Tab and not Enter accepted the text and the field is focused again, and for a dash pattern | Browser |

The suite names of A12 are those of `package.json` at the time of the work; one that is named otherwise there is run under its real name.

## 5. Limits

- The undo keys are the default keymap's chords. A host that binds undo to another chord gets that chord on the canvas only. Backlog: the fields and the picker read the effective keymap.
- K4 and U3 remove the field's mark and sentence. An error code that a panel shows for a refused command (`appearance-error`, `property-refusal`) stays until the next command, as it does today after a refused text.
- Ctrl or Meta counts as `Mod` in a field on every platform, while the canvas takes one of them by platform. So Ctrl+Z on macOS and Meta+Z elsewhere undo in a field and not on the canvas, as in the picker today.
- Other controls that keep the focus after keyboard use (menus, checkboxes, the font list's button) leave the undo keys to the browser, as today. Lifted by [V-173](viz-v173-panel-undo-keys-contract.md) (2026-12-31) for the built-in panels.
- What the browser's own undo restores in a field with unaccepted text is the browser's, and it can bring back an older text.
- Left as they are: the rename fields of layers, pages, artboards and files (they close on Enter and Escape, V-58), the find panel and the command search (Escape closes them), the "Layer text" area of an instance (Enter is a line break there, and it commits when it loses the focus), and the toolbar's "polygon sides" number input. In these the undo keys stay the browser's.
- K5 needs a canvas that carries `data-text-edit-focus`, which `EditorCanvas` sets. Fields in a host's own dialog keep today's Escape.
- A8 sends composing key events; a real input method is not driven by the suite.
- A test cannot hold a real key down; held keys are sent as key events with `repeat`.

## 6. Questions (recommended option adopted, 2026-12-30)

| ID | Question | Adopted |
| --- | --- | --- |
| V164-Q1 | Do rename fields, the instance text area, the find panel and the command search join? | No. They either close on these keys or have their own Escape; section 5 lists them |
| V164-Q2 | Do the picker's text fields join? | The undo keys yes (the same fault is there), Escape no (K8) |
| V164-Q3 | Where does the focus go when an undo removes the field? | To the canvas (K3) |
| V164-Q4 | What does Escape do without a canvas near the field? | Nothing; the field keeps the focus (K5) |
| V164-Q5 | Fixed undo keys or the keymap? | The default chords, matched as the canvas matches them; a host's own chord is backlog |
| V164-Q6 | Does a text that was accepted without a change of the document count as typed? | No; the field shows the document's value at once (U2) |
| V164-Q7 | Does a refusal mark keep the undo keys with the browser for good? | No; the mark leaves when the text is back at the document's value (U3) |

## 7. Documents

Changed with the code: [V-58](viz-v58-rename-page-double-click-contract.md) (R1 and A2: a property field still keeps the focus after Enter, and Escape now leaves it), [V-57](viz-v57-canvas-focus-contract.md) F2 and F4, [V-149](viz-v149-colour-picker-contract.md) P5, [V-92](viz-v92-number-fields-contract.md) (F7's last sentence, and Escape for a typed text, which was out of scope there), [V-69](viz-v69-font-list-contract.md) (the font field's Escape and undo keys), `docs/requirements.md` (Editing behavior), `docs/host-api.md` (canvas focus and panel fields) and the track's row.

## 8. Record

- 2026-12-30 (KST): cause probed as in section 1; option A adopted by the coordinator as the recommended option.
- 2026-12-30 (KST): contract review r1, NOT READY: three blocking findings on the definition of unaccepted text (the emptied mixed field, a mark that stayed after the text was back, a text accepted without a change), ten should-fix and six nits. All are applied (U1 to U3, K1, K3, K4, K6, A1 to A4, A6, A9, A11 to A13, sections 5 to 7); the panel's error code is a limit.
- 2026-12-30 (KST): contract review r2, READY WITH FOLLOW-UPS: six should-fix (the emptied mixed field in U3, how `Mod` and the key's letter are read without an import of editor-core, V92-F7, a text accepted by a blur, the font field's search text in U1, more suites in A12) and six nits. All are applied.
- 2026-12-30 (KST): implemented as written. One correction of an example, no change of a rule: U2 and A13 named the hex `F00`, which the panels' colour fields refuse as before (six digits); only the picker's Hex field takes three. The rules of the mixed field (U1, U3) are applied to every mixed field, also where a blur would commit nothing. Results: [record](../evidence/v164/record.md).
- 2026-12-30 (KST): evidence review at aa9e8f2e, ACCEPTED WITH FOLLOW-UPS: two should-fix (a letter held after an undo, which became the undo key when Ctrl went down, ran the editor's undo over the typed text, against K2; three suites of A12 still to be run on the main PC) and seven nits. Applied in code, tests and `host-api.md`. Kept: without a canvas near the field the first Escape is left alone and its repeats do nothing, as K6 says.
