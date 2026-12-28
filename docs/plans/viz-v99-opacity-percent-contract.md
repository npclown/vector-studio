# V-99 contract: layer opacity in percent

Status: DONE 2026-12-25 (#667), Full tier (user-visible behavior). Visualization-track item [V-99](d9-visualization-track.md#status-index), picked from the ranked gap list under the user's instruction of 2026-12-24 to keep starting new work. Questions V99-Q1 to V99-Q5 (section 5) are adopted as recommended under the user's standing instruction of 2026-10-24 (recommended option auto-adopted).

## 1. Need

At main `9e5a71c0` the Layer section of `AppearancePanel` shows the opacity as a slider from 0 to 1 and, beside it, a read-only text of the stored number (`0.45`). The opacity cannot be typed, and it reads as a fraction while every other opacity in the panel (a fill's, an effect's, a layout grid's, an instance layer's) is a percent field, the number keys of V-73 speak in percent, and Figma shows `45%`.

## 2. Behavior

No command, schema or stored format changes: a node's `opacity` stays a number in [0, 1], written by one `setStyle { opacity }`, one undo step.

**V99-D1 field.** The read-only text is replaced by a text field with the accessible name `Opacity value`, the visible name "Opacity" beside it (above it before V-146 U2) and a `%` after it. It shows the stored opacity times 100 with at most four decimals and no trailing zeros: 1 is `100`, 0.45 is `45`, 0.333 is `33.3`. When the selected layers differ it is empty with the placeholder `mixed`. A text that was typed and not stored, and its invalid mark, go when the selection changes. The Appearance aside (`layout="aside"`, which `?bench=1` measures) keeps the slider and the read-only number it had (V62-N3).

**V99-D2 typing.** The field commits on Enter and on blur, as every text field of the panel. Its text is a percentage from 0 to 100, with an optional trailing `%`; the stored value is the percentage divided by 100. It is a number field of V-92 with the rule `opacity` (`percent 1 0 100`): it takes calculations (`25*2`, `50%`, `40+5`), ArrowUp and ArrowDown step by 1, with Shift by 10, kept within 0 and 100. A text that is no percentage from 0 to 100 marks the field `aria-invalid` and sends nothing. A committed value is written to every selected layer, mixed or not.

**V99-D3 the stored value is kept.** Showing a value changes nothing. Focusing and leaving the field without changing its text sends no command, also when the shown text is a rounded form of the stored number.

**V99-D4 slider.** Outside the aside the slider stays, with its name `Opacity`, its range 0 to 1 in steps of 0.01 and its commit on `change`. Its `aria-valuetext` is the field's text with `%` (`45%`), or `mixed`. The field and the slider follow each other, the number keys (V-73) and undo; the slider's thumb moves in its steps of 0.01.

## 3. Acceptance criteria

- **V99-A1** the field is in the fixed list of number fields with the rule `percent 1 0 100` (`tests/unit/v92-number-fields.test.ts`), and the Appearance aside's markup is unchanged: `tests/unit/v62-panel-aside.test.ts` passes unedited, and `tests/unit/m8-u5-ui-property.test.ts` allows the section this one control more than the aside (V99-Q5).
- **V99-A2** browser, studio, one selected square: the field shows `100`; `50` and Enter stores 0.5 with one undo step, and the slider's value is 0.5 and its value text `50%`; `25%` stores 0.25; `25*2` stores 0.5; ArrowUp stores 0.51, Shift+ArrowDown 0.41; `12.5` stores 0.125 and shows `12.5`; undo restores the earlier value in the field; a typed `70` is stored on blur. A screenshot of the Layer section is recorded.
- **V99-A3** browser: `150`, `-1` and `abc` each mark the field invalid and leave the opacity and the undo depth unchanged; ArrowUp at `100` sends nothing. A refused text typed on one layer is gone, with its mark, when another layer of the same opacity and then the first again is selected.
- **V99-A4** browser, D3 and D4: with a stored opacity of 0.123456789 the field shows `12.3457`; a focus and a blur, and Enter on the unchanged text, leave the stored number and the undo depth unchanged. A slider key press changes the field. With two squares of different opacity the field is empty with the placeholder `mixed`, and `30` stores 0.3 on both in one undo step.
- **V99-A5** `pnpm check` passes; `test:v99-opacity-percent` passes headless in the cloud and headed in Chrome and Edge on the main PC; `test:v73-opacity-keys` (edited: it read the old text), `test:m4-next-host` (PC only), `test:v62-panel-names`, `test:v92-number-fields`, `test:v39-styles` and `test:m8-next-host` pass headed, since they use this row, its names or the panel's size.

## 4. Disclosures

- The `%` stands after the field, as on the other percent fields, not inside its text.
- A typed percentage with more than four decimals is stored as typed and shown rounded.
- A value stepped with the arrows from a rounded text starts from the shown number, so a stored 0.123456789 stepped up becomes 0.133457.
- With a number variable bound to the opacity, the field shows the variable's value, and a new value typed or stepped in the field removes the binding, as the slider did (V-39, detach on edit). So one arrow press detaches a variable. Not tested here.
- A stored value that only rounds to the shown text cannot be replaced by typing that text: with 0.9999999 stored the field shows `100`, and typing `100` sends nothing (V99-D3). Another value and then `100` does it.
- The opacity fields of fills, effects, layout grids and instance layers are unchanged.

## 5. Questions (adopted as recommended, 2026-12-25)

- **V99-Q1 the slider.** (a) keep it beside the field (recommended: dragging stays possible, and M4's tests and users of the slider are not broken). (b) the field only, as Figma. Adopted (a).
- **V99-Q2 decimals.** (a) up to four decimals of a percent, as the fill opacity field (recommended: a typed value such as `12.5` reads back as typed, and the panel has one percent format). (b) whole percent as Figma shows. Adopted (a).
- **V99-Q3 the sign.** (a) `%` after the field, typed `%` accepted (recommended: the same as the panel's other percent fields, and V-92's stepping reads the field's text as a number). (b) `%` inside the text. Adopted (a).
- **V99-Q4 the name.** (a) keep the accessible name `Opacity value` that the read-only text had (recommended: tests and assistive technology find the value where it was; it contains the visible name, V62-N1). (b) `Layer opacity`, which the instance layer's field already has. Adopted (a).
- **V99-Q5 the Appearance aside.** M8-R1 gives the section the aside's controls in order, and V62-A3 keeps the aside's markup, which `?bench=1` measures (M8-N5). (a) the field in the section only; M8-R1's unit test then allows this one added control (recommended: the measured page stays exactly as it was). (b) the field in both, with new aside snapshots. Adopted (a).

## 6. Record

This item updates `docs/requirements.md` (Appearance), `docs/host-api.md` (`AppearancePanel`) and the V-99 track row.

- Container run (2026-12-25, Node 22.24.0, headless Chromium), all PASS: `test:v99-opacity-percent` 3, `test:v73-opacity-keys` 1 (1 skipped, no renderer), `test:v62-panel-names` 5, `test:v92-number-fields` 5, `test:m8-next-host` 18; after the review's changes `test:v99-opacity-percent` 3 and `test:v39-styles` 8 again. `pnpm check`: format, lint, typecheck and boundaries pass; `test:unit` passes but for `p3-b0r-identity`, the known Node 22 failure. `test:m4-next-host` NOT RUN in the container (no headless project). Screenshot: [the Layer section at 50%](../evidence/v99/layer-section.png).
- Process: the contract, the implementation and the tests came in one commit and were reviewed together, as the project's coordinator runs items since 2026-12-24; there was no separate contract review before the implementation.
- Review of the contract and the diff (2026-12-25): READY WITH FOLLOW-UPS, no blocking finding. Applied: the field's draft and invalid mark reset with the selection (with a test), a test of the commit on blur, the plain statement that an edit detaches a bound variable, the near-round value disclosure, `test:v39-styles` in the headed list, a corrected reason in V99-Q2, and notes in the V-92 and M8 contracts. Left: the fill opacity field keeps a refused text across selections in the same way (older than V-99), and the variable chip clips a long name.
- Headed record (main PC, 2026-12-25 02:12 to 02:17 KST, at `5ce59526`), all PASS in one round, 92 of 92: in Chrome and in Edge each `test:v99-opacity-percent` 3/3, `test:v73-opacity-keys` 2/2, `test:v62-panel-names` 5/5, `test:v92-number-fields` 5/5, `test:v39-styles` 8/8, `test:m4-next-host` 5/5 and `test:m8-next-host` 18/18. The server answered the geometry kernel's WASM (570,676 bytes), and nobody used the PC during the run. V99-A1 to A5 are met.
