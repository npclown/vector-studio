# V-92 contract: calculations and arrow keys in number fields

Status: ADOPTED 2026-12-24 (r3), Full tier (user-visible behaviour of the panels). Visualization-track item [V-92](d9-visualization-track.md#status-index), from the comparison with Figma made on 2026-12-24. The user asked that day to keep starting new work and to go with the recommended options ("추천사항으로 진행하고 … 새로운 일을 계속 진행해"), so the choices in section 4 take option (a) (추천안 자동 채택 2026-12-24).

Today a number field takes only a plain number: `100+20` in W is refused, and the arrow keys only move the caret. This item changes how `@vector-studio/ui`'s panels read and step a number. The document, the commands and the public API do not change. It amends the [M4 contract](mvp-m4-appearance-contract.md) (section 8) and the [M8 contract](mvp-m8-host-api-ui-contract.md) (section 7.3) for number fields; their other rules stay: Enter and blur commit, one committed edit is one command and one undo step, a text that cannot be a value marks the field `aria-invalid` and sends nothing, and a refused command shows its code.

## 1. What the user can do

- Type `100+20`, `50*2`, `(300-20)/2` or `50%` in a number field. The field works it out on Enter or when it loses focus, and then shows the result.
- Press ArrowUp or ArrowDown to raise or lower the value at once, and with Shift to take a ten times larger step.

## 2. Behaviour

**V92-F1 fields.** The rules hold for every field of the property, appearance, styles and canvas panels that holds one number. The table gives each one's percent kind (F3), step and limits (F4). A limit marked "above" is not itself allowed.

| Field | Percent | Step | Limits |
| --- | --- | --- | --- |
| X, Y, rotation, gradient angle, dash phase, a number variable's value | value | 1 | none |
| W, H | value | 1 | above 0 (typing 0 stays allowed) |
| Corner radii, stroke width | value | 1 | 0 and up |
| Miter limit | value | 1 | 1 and up |
| Font size, of a text or a text style | value | 1 | above 0, to 4096 |
| Letter spacing, of a text or a text style, in percent or px since [V-152](viz-v152-text-spacing-units-contract.md) (B6) | percent; value in px | 1; 0.1 in px | -100 to 1000; in px -1 to 10 times the font size |
| Line height, of a text or a text style, as above | percent; value in px | 1 | 10 to 1000; in px 0.1 to 40960 since [V-161](viz-v161-text-justify-links-spacing-contract.md) |
| Paragraph spacing ([V-115](viz-v115-text-case-spacing-contract.md)) | value | 1 | 0 to 4096 |
| Max lines ([V-115](viz-v115-text-case-spacing-contract.md), V115-U3; integers only, a blank text clears it) | value | 1 | 1 to 1000 |
| Fill, stroke, text colour and stop alpha | factor | 0.01 | 0 to 1 |
| Gradient stop offset | factor | 0.01 | the offsets of the stops before and after it in the first layer's gradient, else 0 and 1 |
| Fill, effect, layer override, layout grid and canvas grid opacity | percent | 1 | 0 to 100 |
| Alpha of a selection colour ([V-153](viz-v153-selection-colours-contract.md), P2) | percent | 1 | 0 to 100 |
| Tile scale | percent | 1 | 1 to 10,000 |
| Image zoom | percent | 1 | 100 to 10,000 |
| Image exposure, contrast, saturation, temperature, tint, highlights and shadows ([V-134](viz-v134-image-adjustments-contract.md), P1) | percent | 1 | -100 to 100 |
| Shadow offsets | value | 1 | -10,000 to 10,000 |
| Shadow and blur radius | value | 1 | 0 to 1000 |
| Auto layout gap and line gap | value | 1 | -10,000 to 10,000 |
| Spacing between layers ([V-151](viz-v151-tidy-up-spacing-contract.md), P2) | value | 1 | -10,000 to 10,000 |
| Auto layout padding | value | 1 | 0 to 10,000 |
| Min width and height | value | 1 | 0 to 100,000 |
| Max width and height | value | 1 | 1 to 100,000 |
| Layout grid size | value | 1 | above 0, to 10,000 (columns and rows: to 10,000,000) |
| Layout grid count | value | 1 | 1 to 1000, whole numbers |
| Layout grid gutter and margin | value | 1 | 0 to 10,000,000 |
| Canvas grid size | value | 1 | above 0, to 10,000 |

The dash pattern is a list, not a number, and stays as it is. So do the layer opacity slider and the polygon tool's side count, which already step. Since [V-99](viz-v99-opacity-percent-contract.md) the layer opacity also has a percent field, `Opacity value`, with the opacity rule.

**V92-F2 calculation.** A blank text and a plain number read as today; in a size limit and the line gap a blank text still clears the value. Any other text may be a calculation of decimal numbers (`5`, `.5`, `5.`, `1e3`) with `+`, `-`, `*`, `/`, parentheses, signs and spaces, with the usual precedence. The result is rounded to 12 significant digits, so `0.1+0.2` is `0.3`, and then goes through the field's own checks: a result outside the field's range is refused as the same plain number is. A malformed text, a division by zero and a calculation over 256 characters are refused.

**V92-F3 percent.** A `%` stands directly after a number (spaces between are allowed), outside parentheses; elsewhere it is refused. A sign before the number negates it and does not change its position. After `*` or `/`, `n%` is `n / 100` in every field. At the start of the text or after `+` or `-` it depends on the field's kind:

| Kind | At the start | After `+` or `-` |
| --- | --- | --- |
| percent | `n`, the field's own unit | `n` |
| factor | `n / 100` | `n / 100` |
| value | `n` percent of the field's shown value | `n` percent of the total so far |

So in a W field that shows 200, `50%` is 100, `50%+10` is 110, `200+10%` is 220, `200*50%` is 100, `200+10%*2` is 240, `-10%` is -20, `200*-50%` is -100 and `200+-10%` is 180. In an opacity field `50%` is 50 and `80*50%` is 40. In a line height `120%` is 120 % of the font size, stored as 1.2. The canvas grid opacity, which refuses `50%` today, now takes it as the other opacities do.

**V92-F4 arrow keys.** ArrowUp adds one step to the field's value and ArrowDown takes one away; Shift makes it ten steps. The start is the shown value, or the typed text when it has been changed. X, Y, W, H and rotation show two decimals, so a step from 33.3333 gives 34.33.

- A step that would pass a limit gives the limit, and with an "above" limit does nothing. A typed start beyond a limit is treated the same way: `150` typed in an opacity field, then ArrowDown, gives 100.
- A typed text that is neither a number nor a calculation (F2, F3) marks the field and changes nothing. In an empty field the keys do nothing and mark nothing.
- A press whose result is the shown value sends nothing, and a typed text gives way to the shown value again.
- A step the field or the editor refuses marks the field, as a typed value does; so `2.5` typed in a layout grid count, then ArrowUp, is refused as 3.5.
- The keys do not move the caret or scroll in any of these cases. With Ctrl, Alt or Meta, and while an IME composes, they keep their browser meaning. A disabled field takes no keys.

The rotation and the gradient angle are then shown as the document holds them, so a step can wrap from 180 to -179.

**V92-F5 undo.** Each press that changes the value is one command and one undo step, also a repeat while the key is held, as the arrow keys on the canvas do. A typed text that a press takes in is part of that press's step. The blur that follows sends nothing more.

**V92-F6 mixed values.** Several layers with different values show an empty field with the word "mixed". Where such a field takes a plain number for all of them today, it now also takes a calculation that needs no current value (`10+5`), in one step. One that needs a value (`50%` at the start, in a field of the value kind) is refused. The arrow keys do nothing until something has been typed, because there is no one value to start from. X, Y, W and H of several layers show their common box and are therefore not mixed. Fields that are disabled or refuse an edit for several layers today (text numbers, a padding whose other sides differ) still do. A field that is empty for another reason, such as a size limit that is not set, behaves like a mixed one.

**V92-F7 shown text.** After a successful edit the field shows the document's value. A calculation whose result is the shown value (`50*2` where 100 stands) sends nothing, and the field shows that value. Fields that hold names, colours or lists do so too since 2026-12-30 ([V-164](viz-v164-field-keys-contract.md), U2).

## 3. Design

`packages/ui/src/number-input.ts` holds two pure functions, one that reads a text (F2, F3) and one that steps a value (F4). `TextField` gains one optional property that names the field's percent kind, step and limits, which the input also carries as `data-number` for tests, except in the `?bench=1` Appearance aside, which keeps its M4 markup (V62-N3); with it the field turns the text into a plain number text before it calls `commit`, so the panels' parsers and commands stay as they are. No `eval`, no dependency.

## 4. Choices (option (a) adopted, 추천안 자동 채택 2026-12-24)

- **V92-Q1 percent in a size field.** (a) Of the current value, so `50%` halves it. (b) Of the parent's size; a page has none, and the result would depend on the nesting.
- **V92-Q2 a held arrow key.** (a) One undo step per repeat, as on the canvas. (b) One step for the whole hold, which needs a way to merge commands in the editor.
- **V92-Q3 mixed values.** (a) Only a value that is the same for all. (b) Step or scale each layer from its own value; most panel commands carry one value for all layers, so this would take one undo step per layer or new commands.
- **V92-Q4 a leading operator.** (a) `+10` and `-10` stay plain numbers, because X and Y can be negative. (b) They change the current value.

## 5. Out of scope

Dragging a field's name to change its value (added on 2026-12-29 by [V-150](viz-v150-label-drag-contract.md)), units such as `px` (since [V-152](viz-v152-text-spacing-units-contract.md) taken by letter spacing and line height, where a lone `120%` is also of the font size), functions, a decimal comma, and Escape to take back a typed text (added on 2026-12-30 by [V-164](viz-v164-field-keys-contract.md), K4).

## 6. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V92-A1 | F2, F3: a table of texts and results for the three percent kinds with every example above, precedence, signs, spaces, parentheses, rounding, blank and refused texts, and plain numbers read as before | Unit test |
| V92-A2 | F4: steps with and without Shift, at, over and beyond each sort of limit, no float noise after repeated steps | Unit test |
| V92-A3 | F1: the kind, step and limits of every number field, and no `data-number` on any other text field, against a fixed list of names over rendered panels that open every section; the three fields of an opened text style in the studio | Unit test; `pnpm test:v92-number-fields` |
| V92-A4 | In the studio: calculations in W, `50%`, an opacity, a refused text, `50*2` where 100 stands; arrows with and without Shift, a held key, a typed text before a press, Ctrl with an arrow, a stop at a limit; the undo depth of each, and no second command on blur | `pnpm test:v92-number-fields`, headed Chrome and Edge on the main PC |
| V92-A5 | F6 in the studio: two rectangles with different radii take `10+5` in one step; `50%` is refused; the arrows change nothing and mark nothing. Clearing a size limit and the line gap still works | The same spec |
| V92-A6 | Arrow keys in a font size field while text is edited keep the text selection, and the canvas does not move the layer | The same spec |
| V92-A7 | The existing unit tests pass, and `test:m4-next-host`, `test:m8-next-host`, `test:v34-next-host`, `test:v35-next-host`, `test:v38-rulers`, `test:v39-styles`, `test:e41-next-host`, `test:v78-auto-layout`, `test:v83-image-crop`, `test:v62-panel-names`, `test:v49-text-styles`, `test:v77-no-colour`, `test:v85-text-gradient` and `test:v86-multiple-strokes` pass | Unit tests; headed on the main PC |
| V92-A8 | [Requirements](../requirements.md), the [host API guide](../host-api.md), M4 and M8 name the change | Diff |

## 7. Record

- Contract review r1, 2026-12-24: NOT READY, three blocking findings (blank texts, limits and exclusive minimums, the letter spacing step), eight should-fix and five nits. All applied: the table in F1, the rules of F3 and F4 with examples, and the acceptance rows.
- Contract review r2, 2026-12-24: NOT READY, one blocking finding (the canvas grid size's upper limit), four should-fix and five nits. All applied as the reviewer described, who saw no need for a third full review.
- Diff review of d36b8209, 2026-12-24: READY WITH FOLLOW-UPS, no blocking finding. Applied: A2 no longer names the empty start, which A5 covers in the studio; A3's list of plain text fields is fixed names; A6 reads the text selection.
- Cloud, headless Chromium, 2026-12-24: `v92-number-fields` 5/5, `m8-next-host` 18/18, `v34-next-host` 1/1, `v35-next-host` 3/3, `v39-styles` 5/5, `e41-next-host` 8/8, `v49-text-styles` 6/6, `v62-panel-names` 5/5, `v77-no-colour` 3/3, `v78-auto-layout` 3/3, `v83-image-crop` 1/1, `v85-text-gradient` 3/3, `v86-multiple-strokes` 1/1, `v38-rulers` 6/7 (the Canvas background test needs a real GPU: `CaptureError: not-ready`). `m4-next-host` has no headless project and runs on the main PC only.
- Not tested: an arrow key while an IME composes or with Meta.
- Known limit: a step rounds to 12 significant digits, so numbers of 13 digits or more do not step exactly.
- Main PC, headed, at 69d816c7, 2026-12-24: 148 of 148. Chrome and Edge each: `v92-number-fields` 5/5, `m4-next-host` 5/5, `m8-next-host` 18/18, `v34-next-host` 1/1, `v35-next-host` 3/3, `v38-rulers` 7/7, `v39-styles` 5/5, `e41-next-host` 8/8, `v49-text-styles` 6/6, `v62-panel-names` 5/5, `v77-no-colour` 3/3, `v78-auto-layout` 3/3, `v83-image-crop` 1/1, `v85-text-gradient` 3/3, `v86-multiple-strokes` 1/1. A4 to A7 are met. The later sync with main was checked in the cloud and by CI only.
