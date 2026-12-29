# V-152 contract: letter spacing and line height in percent or px

Status: APPROVED 2026-12-29 (KST) under the standing rule (independent reviews r1 and r2 NOT READY with named fixes, all applied; section 8), Full tier (user-visible behaviour of the panels). Visualization-track item [V-152](d9-visualization-track.md#status-index), a defect listed by the gap audit of 2026-12-28, taken by the coordinator under the user's standing instruction to keep going. The questions of section 6 take option (a) (추천안 자동 채택, recommended option auto-adopted, 2026-12-29).

Amended 2026-12-30 by [V-161](viz-v161-text-justify-links-spacing-contract.md) U4: a line height is stored in the unit it shows, so its button and a typed unit change the document, in one undo step; it is in px for a text with several sizes too, does not follow the size, takes 0.1 to 40,960 px, and its button is disabled wherever its field is and says "Change to px" or "Change to percent" (B1 to B5, B7, B8, A02, A03, A05, A06; V161-H5). Letter spacing is as below.

The Text section and the text styles show letter spacing in em and line height as a multiple, and neither shows a unit. Typing `3` for letter spacing at font size 32 gives 96 px. Figma shows both with a unit and takes percent and px. This item does the same in the panels. The stored values (`letterSpacing` in em, `lineHeight` as a multiple), the document format, every command and every export stay as they are.

[V-92](viz-v92-number-fields-contract.md) keeps the reading and steps of numbers, [V-150](viz-v150-label-drag-contract.md) the drag of a name, [V-146](viz-v146-panel-order-contract.md) the panel's lines and heights. The code is finished on main after [#773](https://github.com/npclown/vector-studio/pull/773) (V-147 U4), which adds variable buttons to the same section; every comparison below is with that main.

## 1. What the user can do

- See `0` `%` and `120` `%` for a new text instead of `0` and `1.2`.
- Type `3` for 3 %, or `3px` for 3 px, whichever unit the field shows.
- Press the unit after the field to see and type the same spacing in the other unit.

## 2. Behaviour

**V152-B1 fields.** "Letter spacing" and "Line height" of the Text section, and the two fields of the same names of an opened text style in Local styles. Percent is of the font size: 100 % is 1 em, or a multiple of 1. A px value is in page units, as the font size is: the stored value times the font size. So 0.03 em at 32 is `3` % or `0.96` px. The field shows at most two decimals, as X and Y do.

**V152-B2 the unit.** After each of these fields stands a small button that shows its unit, `%` or `px`, and changes it for that field. It changes what is shown, never the document, and makes no undo step. Percent is the first unit of both fields. The Text section and Local styles share one unit for letter spacing and one for line height. Each editor keeps them until the page is closed, whatever is selected and whichever panel shows; nothing is saved. Where the values differ and the field shows "mixed", the button shows the unit all the same.

**V152-B3 px needs one size.** Px shows only where all characters of the selected texts have one font size. Otherwise the field shows percent, the button is greyed and disabled (`aria-disabled`, so that a press on it takes no focus either) and its tooltip says why, and a typed px value is refused; the chosen unit returns with the next text that has one size. A text style always has one size. With several texts selected the fields are disabled, as today, and the button still changes what they show.

**V152-B4 typed text.** The field takes what V-92 describes, in the unit it shows, and also:

- `px` directly after a number or a closing parenthesis (spaces and capitals are allowed): the whole text is then in px, so `20px+4` and `20+4px` are 24 px, and a percentage at its start is of the field's value in px, whichever unit shows: at 38.4 px `50%+4px` is 23.2 px;
- in a field that shows px, a text that is only a number, with or without a sign, and `%`, such as `120%` or `-5%`: it is that percentage of the font size, not of the shown value. In a longer calculation `%` means what V92-F3 says for a value field, so `24+10%` is 26.4;
- anywhere else, such as `px` alone or `2px3`, the text is refused.

An accepted text that contains `px` makes the field show px, and one that is only a signed number and `%` makes it show percent, as in Figma; any other text leaves the unit. A refused one changes neither value nor unit. A result equal to the stored value sends no command and makes no undo step, but its unit still counts: `3px` typed over 9.375 %.

**V152-B5 limits.** Those of the model: letter spacing from -100 % to 1000 %, line height from 10 % to 1000 %, and in px the same times the font size. A value outside them is refused, also when it was typed in the other unit. An old habit such as `1.5` for a line height is therefore refused, as below 10 %, and not taken as 1.5 %. The two decimals of a shown value can lie just past a limit (at size 13.33 the least line height is 1.333 px and shows `1.33`); a number outside the limits that is what the field shows for the nearer limit is that limit.

**V152-B6 arrow keys and dragging.** The steps are in the unit shown:

| Field | Percent | px |
| --- | --- | --- |
| Letter spacing | 1 a press and 1 a pixel of a drag (as today, 0.01 em) | 0.1 and 0.1 a pixel |
| Line height | 1 a press and 1 a pixel (today 0.1, which is 10 %, a press and for 4 pixels) | 1 a press and 1 for 4 pixels |

Shift makes ten steps. An arrow press on a typed text that names the other unit takes its value over into the unit shown and steps there.

**V152-B7 the unit button.** A mouse press on it takes no focus, so the selection in a text being edited stays and the studio's shortcuts go on. A text that was typed and not yet accepted stays in the field, with its mark if it was refused, and is then meant in the new unit: `24`, a press on `%`, Enter gives 24 px. Enter or leaving the field with the shown number typed again counts as accepted. A changed stored value, such as by an undo, or another selection still clears a typed text. Tab reaches the button after its field; the field commits when Tab leaves it, as always. Its accessible name says the field and the unit shown, "Letter spacing unit: percent" or "Letter spacing unit: px", and the tooltip what a press does; the sign alone would not say whose unit it is. It is no handle of V-150.

**V152-B8 what the number means later.** The stored value stays relative to the size (M6a-S1). When the font size changes, the percentage stays and the px value follows it. A line height that stays at 24 px whatever the size needs a new stored value, a later item with a format change (gap audit item 18).

**V152-B9 the panel.** The three fields "Letter spacing", "Line height" and "Paragraph" keep their one line at both inner widths of V-146, no caption is cut, and no section gets higher. Local styles keeps its lines.

## 3. Design

- A pure file `packages/ui/src/spacing-units.ts` holds the two directions between a stored value and a shown one, the reading of B4 and the rule of B6 for a unit and size. A value read from the field is divided and rounded to 12 significant digits, as V92-F2 rounds, so a limit such as 1000 % typed in px is not lost to binary noise.
- One component draws the field and its button, used by the Text section and by `StylesPanel`. It wraps `TextField`, which gains optional properties for it: the reading of a number, and the stored value: a change of that, and not of the shown text, then drops a typed text (B7). Without them, and so in every other field, `TextField` behaves as it does now.
- The units are kept per editor outside the components, because the Text section and `StylesPanel` are unmounted by a change of the selection. `data-number` shows the rule of the unit shown.
- No export of `@vector-studio/ui` is added or changed.

## 4. Out of scope

A stored px line height, "Auto" as a line height, spacing on a range of characters, a unit for paragraph spacing (it is in px already), saving the chosen unit, and the units of any other field.

## 5. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V152-A01 | B1, B4, B5: values shown and read in both units for several sizes, among them sizes whose division is not exact; each limit typed in each unit is accepted and the next value beyond it refused; each form of B4 and each refused text, with a leading percentage in either unit; a result equal to the stored value; typing the shown text gives a value that shows the same, at the limits too | Unit |
| V152-A02 | B1, B2: a new text shows `0` and `120` with `%`; `3` at size 32 stores 0.03, `3px` stores 0.09375 and the field then shows `3` and `px`; `120%` typed while px shows stores 1.2 and shows percent; a press on the unit changes no document and no history; a refused text leaves the unit; `3px` over the same stored value switches the unit without an undo step; the unit stays over the selection of a rectangle and of nothing; each committed text is one undo step | Browser |
| V152-A03 | B3: a text with two sizes, two texts of one size and two of different sizes; the disabled button and its tooltip; px comes back with the next text of one size; a font size that follows a variable changes by its mode while px shows | Browser |
| V152-A04 | B6: arrow keys with and without Shift, and a drag of the name, in both units and both fields; the drag is one undo step; ArrowUp on a typed `24px` at size 32 in percent gives 76; `3px` typed in percent and then a drag of the name goes on in px | Browser |
| V152-A05 | B7: the press in text edit mode keeps the mode and its selection; `24`, a press on the unit and Enter gives 24 px, also when the text was refused before; a refused text of a field without the focus keeps its mark over the press; the shown number typed again and committed is converted by a later press; an undo of the spacing clears a typed text; after a press a shortcut works on the canvas; Tab and Space use the button; the accessible names | Browser |
| V152-A06 | B1, B2 for a text style: both units, a bound text follows, and a changed size | Browser |
| V152-A07 | B9: one line, no cut caption, the unit and a number such as `-12.75` uncut, at both widths; the ratios of V146-A9 and A10 hold; the control list of V-146 gains the two buttons, and its line heights read `120` in place of `1.2`; nothing else | Browser; unit |
| V152-A08 | `pnpm check` and `pnpm build` pass; the browser suites of the fields' owners pass: `v39`, `v49`, `v57`, `v62`, `v85`, `v92`, `v115`, `v146-panel-layout`, `v150`, `m4-next-host`, `m8-next-host` | CI; browser, headed Chrome and Edge on the main PC |
| V152-A09 | [Requirements](../requirements.md), the [host API guide](../host-api.md), V-92's table, V150-D3 and the M8 contract's ranges name the change; hand checks for the user from an empty canvas with the words on screen | Diff; the PR |

Assertions that change because the behaviour does, and no others: the two rules in the V-92 unit and browser tests (`factor 0.01 -1 10`, `factor 0.1 0.1 10`); the value `1.2` in `m8-u5-ui-property` and V-146's list; the pixels to a line height step in the V-150 browser test; the name of the compared value in the source check `m9-u1-text-field`; the typed `0.1`, `2` and refused `99` in `v81-text-styles`, which become `10`, `200` and `9900`; the tests of the constants `NUMBERS.letterSpacing` and `NUMBERS.lineHeight` in the V-92 and V-150 unit tests, which the new rules replace.

No performance claim is made. No test sends real system-level keys. One unit, one pull request.

## 6. Questions (option (a) adopted 2026-12-29, 추천안 자동 채택)

- **V152-Q1 the first unit.** (a) Percent for both: it is what the document stores, so the number does not change with the font size. (b) Px for line height, as a bare number in Figma means.
- **V152-Q2 where the unit is chosen.** (a) A button after the field, and by typing the unit. (b) By typing only, as nothing on screen would say.
- **V152-Q3 how long the choice lasts.** (a) Until the page is closed. (b) Saved in the browser. (c) Per text, which needs a format change.
- **V152-Q4 a line height step.** (a) 1 %, and 10 % with Shift, as the shown unit suggests. (b) 10 % as before.
- **V152-Q5 a typed number when the unit is pressed.** (a) It stays and is meant in the new unit. (b) It is committed in the old unit first.

None is hard to undo: nothing new is stored and nothing public changes.

## 7. Limits

- A px value is not kept when the font size changes (B8).
- Px is not offered for a text with several sizes.
- A shown value has two decimals, so an arrow press or a drag starts from the rounded number, and at a very small font size a px value can show as 0.
- The old habit of typing `0.1` for a letter spacing is now 0.1 %, and is not refused.

## 8. Record

- 2026-12-29: written from main 899fc17d. No product code and no test ran.
- Review r1 (2026-12-29, independent reviewer): NOT READY, with the statement that the two named fixes and the disposition of the rest need no second full review. Blocking: a typed text would have been lost when the unit is pressed, and A07's list could not hold. Eight should-fix and six nits. All applied; for S-4 the unit is kept per editor and shared by both panels.
- Review r2 (2026-12-29, independent reviewer, of the fixes): NOT READY, one blocking finding, a text-only fix that needs no further review: the list of changed assertions left out the refused `99`. Five should-fix and three nits, all applied; for S3 a press on the unit now leaves the mark of a refusal alone, so none is lost.
- 2026-12-29, in the code: the list of changed assertions gained the source check `m9-u1-text-field`, which names the value that `TextField` compares.
- Code review (2026-12-29, independent reviewer, a840aa63): READY WITH FOLLOW-UPS, no blocking finding. Four should-fix, applied: a value typed in the other unit was dropped when it only looked like the shown one; the disabled button took the focus from a text being edited and did not look disabled; the line above. Of five nits N1, N2, N4 and N5 applied; N3 (a button inside the field's `label`) stays, as both controls have names of their own.
