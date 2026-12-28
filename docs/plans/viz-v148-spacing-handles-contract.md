# V-148 contract: gap and padding handles on the canvas

Status: PROPOSED 2026-12-28 (KST), waiting for its independent review (record in section 10). Full tier (a public query, a select-tool gesture, user-visible behaviour). Planning only: this file is the contract, and section 8's unit is implemented in its own thread from it. Visualization-track item [V-148](d9-visualization-track.md#status-index), item 5 of the ranked gap audit of 2026-12-28, taken by the coordinator under the user's standing instruction of 2026-12-25 to keep going with the next step. The questions of section 7 take the recommended option (추천안 자동 채택, recommended option auto-adopted, 2026-12-28).

The gap and the four paddings of an auto-layout frame can be set only in the panel's fields. This item puts handles on the canvas that change them by a drag, as Figma has. The document format, the commands, the layout rules, the scene contract, the renderer and every threshold stay as they are. This file owns the query `spacingHandles`, the select-tool state `spacing` and criteria V148-A01 to A07. [V-34](viz-v34-auto-layout-contract.md), [V-78](viz-v78-auto-layout-options-contract.md) and [V-125](viz-v125-layout-components-contract.md) keep the layout, [V-107](viz-v107-corner-handles-contract.md) the corner handles, and [V-147](viz-v147-variables-sizes-text-contract.md) the variables for gap and padding.

## 1. What a user can do

- Select one frame or component that has auto layout, with the select tool, and move the pointer over it. A short bar shows in the middle of each padding and in each space between two neighbouring children.
- **Drag a padding bar** into the frame to make that padding larger, and toward its side to make it smaller, down to 0. **Alt** changes the opposite side with it, and **Alt+Shift** all four sides.
- **Drag a gap bar** to change the gap, also below 0, so that the children overlap.
- **Shift** alone gives multiples of 10. Values are whole numbers. A label at the pointer shows the value during the drag, and the area that the value fills is tinted.
- Escape during the drag restores the values. One drag is one undo step. A click on a bar, with less than 4 pixels of movement, acts as if the bar were not there.

## 2. Terms

The **box** is the node's frame in its own axes, `width` by `height`, which the node's placement (rotation, parents) maps to the page. The **parts** are the frame's participants (`participantsOf`: visible children in the flow), each with the box the layout places (its axis-aligned bounds in the frame's axes), and the **lines** are `linesOf` (one line unless the frame wraps). The **main axis** is x for `horizontal` and y for `vertical`, and the counter axis the other. `i = 16 / zoom`. `MAX` is `MAX_LAYOUT_SPACING` (10,000).

## 3. The handles (`editor-core`)

**V148-H1 when.** The handles exist when the tool is `select`, the selection is exactly one node of type `frame` or `symbol` with `autoLayout`, neither that node nor a layer around it is locked (a hidden one has them, as V107-H1), both sides of its box are at least 64 screen pixels (`side × zoom`), and none of path edit, text edit, crop and gradient edit mode is on. Otherwise there are none. An instance has none (its layout is its component's), and the scale tool has none (V108-T4).

**V148-H2 padding handles.** Always four, in the order of `padding` (top, right, bottom, left). With `p` the stored padding of a side and `a` the box's size across that side (the height for top and bottom, the width for left and right), the handle lies on the line through the middle of the side, `d = min(max(p / 2, i), a / 2)` inside the box. So it is in the middle of its padding, at least 16 screen pixels from its side, and never beyond the middle of the box. Its **band** is the part of the box within `p` of the side, over the side's whole length, and is empty for a padding of 0.

**V148-H3 gap handles.** One for each two neighbouring parts of a line on which the layout uses the stored `gap` (V-34 section 3.4): a line that `spaceBetween` spreads has none, since its spaces are not the gap. That is a line of two or more parts under `primaryAlign: 'spaceBetween'` of which none fills the main axis, in a frame that does not hug the main axis (a frame that hugs is as long as its content, so its spaces are the gap). On the main axis the handle is midway between the facing edges of the two boxes; on the counter axis it is in the middle of the line's extent, which reaches from the least near edge to the greatest far edge of the line's parts. Its **band** is the rectangle between the two facing edges over that extent (the overlap when the gap is negative). The handles are numbered along the lines, from 0. The space between two lines of a wrapping frame has no handle (section 9).

**V148-H4 `spacingHandles` query.** Null without handles, else `{ id, direction, gap, padding, gaps }`: `direction` and `gap` as stored; `padding` four entries `{ value, point, band }`; `gaps` the entries `{ point, band }` of H3 in their order. A `point` is in page space, and a `band` is its four corners in page space, in the order top-left, top-right, bottom-right, bottom-left of the box's axes. It changes nothing and raises no event, and its cost is linear in the number of children. The `handles` and `cornerHandles` queries are unchanged.

## 4. Select tool

**V148-T1 press.** After the resize handles and the corner radius handles (V107-T1), and before the rotate zones, the deep key (V-93) and everything inside the box (V-27, V-95), a press within 8 screen pixels of a spacing handle starts a spacing drag of the nearest one. Of handles at one distance, a padding handle is taken before a gap handle, a padding handle earlier in H2's order before a later one, and a gap handle with the lower number first. A resize or corner radius handle within its own reach keeps the press, also where a spacing handle lies there (section 9).

**V148-T2 the value.** Nothing changes before the pointer is 4 screen pixels from the press, as in V107-T2; from then on the movement since the press counts, mapped into the box's axes. `v₀` is the stored value at the press.

- **Padding.** `t` is the movement along the side's inward normal. The new value is `round(v₀ + t)`, limited to `[0, MAX]`, so the inner edge of the padding moves as far as the pointer. With Alt the opposite side is written with the same new value, and with Alt and Shift all four sides are.
- **Gap.** `t` is the movement along the main axis, and the new value is `round(v₀ + s · t)`, limited to `[−MAX, MAX]`. `s` is −1 or 1, fixed at the press, and says which way this handle moves when the gap grows: with `n` the number of parts of the handle's line and `j` the handle's place in that line from 0, `k = (j + 0.5) − c · (n − 1)`, where `c` is 0.5 for `primaryAlign: 'center'`, 1 for `'end'` and 0 otherwise, and also 0 when a part of the line fills the main axis or the frame hugs it; `s = −1` when `k < 0`, else 1. So in a frame aligned to the end a drag toward the start widens the gap. Alt does nothing.
- **Shift without Alt** (padding), and Shift (gap): the value is `10 × round((v₀ + s · t) / 10)`, with `s = 1` for a padding, then limited.
- Pressing or releasing Alt or Shift re-applies at the last pointer position. Nothing snaps.

**V148-T3 write.** Each update replaces the gesture's content with one `setLayout { ids: [id], autoLayout: { gap } }` or `{ padding }`, the command of the panel's fields, where `padding` holds the press values of the sides the drag does not write. So the layout, the hug sizes, the instances of a component and every refusal are that command's. While `|t| < 0.5`, or every written value equals its value at the press, the document of the press is restored, so a drag out and back records no step.

**V148-T4 release.** A release before the pointer has been 4 screen pixels away cancels the gesture and replays the press without spacing handles, with a release at the same point, as V107-T4: it selects, enters or clears as before. Otherwise the drag is one undo step, or none when nothing changed. Escape cancels it.

**V148-T5 a value bound to a variable.** The drag is a direct edit of the property, and [V147-E4](viz-v147-variables-sizes-text-contract.md#4-commands-and-passes-on-layers) names these handles: a binding of `gap` or of a padding ends when the command leaves the property with another value than the variable's, in the same undo step, and the value stays. Since every update starts from the document of the press (T3), the bindings are those of the press until an update's own result ends one: a drag that passes other values and comes back to the bound value keeps the binding and records no step, and with Alt a side that is written with the value it had keeps its binding. Undo brings a binding back with the value. No handle shows that a value is bound, and no drag stops at a variable's value (section 9). A frame that hugs an axis has no bound size on it (V147-S3), so a drag never changes a bound width or height of the frame itself.

## 5. Host (`next-host`)

**V148-U1 overlay.** The handles are drawn while the host's last pointer position is inside the selection's handle box grown by 8 screen pixels and no button is held, and during a spacing drag; the pick of T1 does not depend on it. Each handle is a bar 14 by 4 screen pixels with rounded ends, turned with the frame, lying along its side (padding) or across the main axis (gap), magenta `#c2188f` on a white edge of 1.5 pixels, so it reads on any colour (V-65) and is not taken for the blue selection or V-100's red distances. It is above the selection outline and below the corner radius handles. Each has `data-testid="spacing-handle"`, `data-kind` (`padding` or `gap`), `data-index` (0 to 3 in H2's order, or the gap's number) and `data-value`.

**V148-U2 band and label.** For the handle within 8 pixels of the pointer, and for the dragged one, its band is filled with the same magenta at 20 % opacity (`data-testid="spacing-band"`); during a drag with Alt the bands of every written side are, and during a gap drag the bands of every gap. During a drag a label 12 pixels from the pointer shows the value being written, white on the magenta (`data-testid="spacing-label"`).

**V148-U3 cursor.** While no button is held, the pointer within 8 pixels of a spacing handle, where no resize or corner radius handle is hit, has the resize cursor of the handle's drag axis, turned with the frame as V-28's (`data-cursor="spacing"` on the canvas host).

The query's type is exported where `CornerHandles` is, and [host-api.md](../host-api.md) lists the query. No command, menu entry, key binding or panel control is added.

## 6. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V148-A01 | H1 to H4: the query's values for a row and a column frame, a component, paddings of 0, of 10 and above half the box, a negative gap, three alignments, a wrapping frame of two lines, a hidden and an absolute child (neither is a part), one child and no child, a rotated frame in a rotated parent, and two zooms; no gap handles on a line that `spaceBetween` spreads, and gap handles when a child fills that line or the frame hugs; a side of exactly 64 pixels; null for a frame without auto layout, two nodes, an instance, a locked frame, a side under 64 pixels, another tool, the scale tool, and gradient edit, crop and text edit mode | Unit |
| V148-A02 | T1: a press on a handle starts no move, also over a child (V-95) and with the deep key; a resize handle, a corner radius handle and the rotate zone keep working; the reach of 8 pixels; the nearer of two handles; the order at one distance | Unit |
| V148-A03 | T2, T3 for a padding: each side follows the drag, in a rotated frame in a rotated parent too; the 4 pixels; rounding from a value that is not whole; the limits 0 and `MAX`; Alt and Alt+Shift, pressed and released during the drag; Shift; a frame that hugs grows, and a fixed one moves its children; an instance of a dragged component follows; a drag out and back and a click record no step; one step per drag; Escape | Unit |
| V148-A04 | T2, T3 for a gap: the sign `s` for start, centre and end with two and three parts, with a child that fills, in a frame that hugs, and on the second line of a wrapping frame; a gap below 0 and the limits; Shift; the same no-step, one-step and Escape cases | Unit |
| V148-A05 | T4: a click on a handle over a child selects the child, also when the pointer slips 3 pixels and with Shift or the deep key as beside the handle | Unit |
| V148-A06 | T5: a drag of a bound gap ends its binding in the drag's undo step and undo brings it back; a drag out and back to the bound value keeps it and records no step; an Alt drag keeps the binding of a side whose value it leaves; a drag on a component whose instance sits in a frame of another mode leaves the instance with the stored value | Unit |
| V148-A07 | In the studio: the bars show on a selected auto-layout frame under the pointer and not with the pointer away, on a plain frame or on a small frame; a mouse drag of a padding and of a gap moves the children on the canvas (pixels read) and the panel's field shows the value; the label and the band during the drag; Alt drag; undo; the cursor; a drag from the frame's child away from the bars still moves the frame (V-95); the corner radius handles of the same frame still work; a screenshot that was looked at. `pnpm check` and `pnpm build` pass, and `test:v107-corner-handles`, `test:v95-drag-inside-selected`, `test:v34-next-host`, `test:v100-distances`, `test:m2-next-host` and `test:m8-next-host` pass | Browser `test:v148-spacing-handles`, headed Chrome and Edge; CI |

## 7. Questions (recommended option first; all adopted as (a) on 2026-12-28, 추천안 자동 채택)

- **V148-Q1 when the bars are drawn.** (a) Only with the pointer over the frame, as Figma, since a frame with many children would be covered by them. (b) Whenever the frame is selected, as the corner radius handles.
- **V148-Q2 how far a value moves.** (a) One page unit per page unit of pointer movement, for every handle; a gap bar itself then moves less or more than the pointer. (b) So that the bar stays under the pointer, which changes the gap twice as fast at the first space and a tenth as fast at the tenth.
- **V148-Q3 a gap that `spaceBetween` overrides.** (a) No gap bar there. (b) A drag that also switches the alignment to `start`.
- **V148-Q4 a click on a bar.** (a) Acts on what lies under it, as V107-Q4. (b) Opens a field on the canvas to type the value, as Figma; backlog.
- **V148-Q5 the keys.** (a) Alt for the opposite side, Alt+Shift for all sides, Shift for steps of 10 (the ten-times step of V92-F4), as Figma. (b) No keys.
- **V148-Q6 a bound value.** (a) The drag ends the binding where the value changes, as the panel's field does (V147-E4). (b) A bound value has no bar or cannot be dragged.
- **V148-Q7 the line gap of a wrapping frame.** (a) No bar; the panel's field stays the only way. (b) A bar between the lines that sets `counterGap`.

None of these is hard to undo: nothing is stored in a document, and the one public addition is the read-only query.

## 8. Unit

**U1**, one thread and one pull request, from a main that holds V-147's U1 ([#757](https://github.com/npclown/vector-studio/pull/757)), since A06 needs the `gap` and padding keys: `packages/editor-core/src/spacing-handles.ts` (target, query, hit, drag) beside `corner-handles.ts`; the state `spacing` in `tools.ts`; the overlay, band, label and cursor in `next-host`; the exports and the `host-api.md` entry; the tests of section 6 with `test:v148-spacing-handles`; one sentence in the auto layout entry of [requirements.md](../requirements.md); the track row. If #757 has not merged when the unit could start, the unit reports that and waits. The property panel is not touched, so the unit does not wait for [V-146](viz-v146-panel-order-contract.md).

## 9. Limits and backlog

- On a frame that hugs, a larger right or bottom padding moves the frame's outer edge outward while the pointer moves inward, since the frame keeps its top left corner.
- A gap bar does not stay under the pointer (Q2), and where a child fills the line the bar can move against the drag.
- In a hugging `spaceBetween` frame that a least size holds longer than its content, the bars show although the spaces are larger than the gap.
- No bar for a gap that `spaceBetween` overrides, for the line gap of a wrapping frame, for an instance, or for several selected frames.
- A click on a bar opens no field; no bar marks a bound value, and no drag stops at the values of variables.
- Where a spacing handle lies within the reach of a resize or corner radius handle (a fully rounded frame whose padding is as large as its radius, or a gap beside a side), that handle is taken; the value stays editable from the panel.
- With a touch or a pen that does not hover, the bars are drawn only from the press on.
- The first 4 pixels of a drag change nothing; a padding above the box's size is accepted, as the field accepts it.
- A frame with very many children draws one bar per space; no cap, and no cost bound is claimed.
- Figma was not compared side by side; "as Figma" above is from its documentation of the handles and their keys.

## 10. Record

- 2026-12-28: written from main 5c6a898 (V-145), with #757 (V-147 U1) open. No product code and no test ran.
