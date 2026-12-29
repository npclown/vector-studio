# V-150 contract: change a number by dragging its name

Status: APPROVED 2026-12-29 (KST) under the standing rule (independent review r1 NOT READY, r2 READY WITH FOLLOW-UPS, all applied; section 8), Full tier (user-visible behaviour of the panels; public additions in section 3). Visualization-track item [V-150](d9-visualization-track.md#status-index), item 8 of the gap audit of 2026-12-28, taken by the coordinator under the user's standing instruction to keep going with the recommended order. The questions of section 6 take option (a) (추천안 자동 채택, recommended option auto-adopted, 2026-12-29).

In Figma a number is changed by dragging the name beside its field left or right. Here the name only gives the field the focus. [V-92](viz-v92-number-fields-contract.md) left this out of scope (its section 5). This item adds it to every number field of the panels that shows a name. The document format, every command and every accessible name stay as they are.

It needs `Editor.beginGesture()` of [V-149](viz-v149-colour-picker-contract.md) U2 ([#769](https://github.com/npclown/vector-studio/pull/769), V149-L0), so the code starts after that has merged. V-92 keeps the reading, steps and limits of a number; V-149 keeps the colour picker; [V-146](viz-v146-panel-order-contract.md) keeps the order and lines of the panel, none of which changes.

## 1. What the user can do

- Point at the name of a number field, such as `X`, `W`, "Gap", "Width" of a stroke or the corner mark of a radius: the pointer becomes a left-right arrow.
- Press and drag: to the right the number grows, to the left it shrinks. The canvas follows. With Shift it goes ten times as fast.
- Release: the whole drag is one undo step. Escape during the drag puts the value back.
- Click the name without dragging: the field gets the focus, as today.

## 2. Behaviour

**V150-D1 where.** The handle is the visible name of a field that has a V-92 number rule: the caption above or beside it, or the short mark in front of it (a word, a letter, a corner icon, or the `°` of the rotation). The unit after a field (`%`) and anything else in the row, such as a button, is no handle. A field is dragged only while it is enabled and shows one number; the name of a disabled, mixed or empty field keeps the ordinary pointer and does nothing new, as the arrow keys do nothing there (V92-F6). X, Y, W and H of several layers show their common box and are dragged. These have no handle: fields without a visible name (a number variable's value in Local styles), the colour picker's own fields (it has bars), and every field of the plain `AppearancePanel` (`PlainFields`), whose behaviour stays that of M4.

**V150-D2 the start.** A press with the primary button of a mouse or pen, without Ctrl or Meta, begins a possible drag, and a pointer move that takes it more than 3 CSS pixels to the side begins the drag; a release alone never begins one. Until then nothing happens, and a release is today's click. The press itself moves no focus and selects no text, on every handle: the names above a field do so today, and the marks in front of one (`X`, "Gap", the corner marks) now do too, where today the press ends text edit mode; the click that follows still gives the field the focus and does what that does today. A touch never drags a name, so a finger still scrolls the panel. When the drag begins and the focus is in a text field or menu of a panel, the focus goes to the editor's canvas, or where there is none the field loses it; so a typed text is committed first, as its own step, by the rules of a blur, and text edit mode with its selection stays (M8-R4). A typed text that this refuses gives way to the document's value in the dragged field; another field keeps it and its mark, as after any blur. The drag's start value, its rule and what it edits (the layers, the style, the text range) are those that the field has once that commit has been drawn, and they stay fixed to the end of the drag; without a number then (D1) the drag does not begin. It does not begin when `beginGesture()` gives null: a gesture, a composition or a press on the canvas is on. The rest of a press whose drag could not begin does nothing.

**V150-D3 the value.** Zero is the point 3 pixels from the press on the side to which the drag began, and it stays there. Each move adds its sideways pixels since the last one to a running sum, multiplied while Shift is held by the rule's steps with Shift (ten, or its `shiftSteps`), so pressing or letting go of Shift changes the speed from there on and not the value. The number of steps is the sum divided by the pixels to a step, cut to a whole number toward zero: 1 pixel to a step, and 4 for line height (since [V-152](viz-v152-text-spacing-units-contract.md) only while it shows px), max lines, polygon sides and layout grid count. The value is the start plus those steps of the rule, up to the right and down to the left, rounded as V92-F2 rounds, and kept within the rule's limits:

- beyond a limit it is the limit; where the limit itself is not allowed ("above 0"), it is the last value above it that the steps from the start reach;
- a start that is itself outside the limits never moves against the drag;
- the way goes on counting beyond a limit, so coming back to zero without a change of Shift gives the start value again.

**V150-D4 the canvas follows.** At most once a frame the drag shows the value by the command that typing it into the field would send, applied to the document from before the drag; so nothing adds up, and a field that edits several layers keeps their proportions. The field, and every other view of the document, shows the value meanwhile. A value that the field or the editor refuses leaves the last accepted one on the canvas, marks the field `aria-invalid` (section 7 names an exception) and shows its code, as a typed value does; the next accepted value clears both, and so do Escape and a release at the start. The start value counts as accepted. An edit that has nothing to change shows the document from before the drag. At the start value the document is exactly the one from before the drag.

**V150-D5 the release.** It first applies the position that still waits for its frame, its own included, so a quick flick within one frame counts. Then it puts the document back and runs the field's edit once with the last accepted value (where the gesture took none, with the last value, which is then accepted or refused as a typed one): one command and one undo step, whose result is the same document as typing that value at the start and pressing Enter. A release at the start value records nothing. The focus: a drag that began with it elsewhere leaves it alone, and `next-host` then gives it to the canvas by V-57, so `Ctrl+Z` takes the drag back; focus on a slider stays there, as after any press on a name. No click follows a drag: the field does not get the focus.

**V150-D6 ends without a step.** Escape and `pointercancel` put the document back and record nothing; the rest of that press does nothing. Every key pressed during a drag is the drag's and goes to nothing else, in text edit mode too: Escape ends it, Shift changes its speed, and no other does anything. A document command from elsewhere, or an undo, redo, tool switch or page switch, that takes effect ends the drag by itself (V149-L4); nothing is then written on release. That holds for a command of the same panel too, such as an image that was chosen before and has now been read: it is carried out as always. If the panel is unmounted, its drag is cancelled. A lost window focus does not end the drag (V-44); a release that the page never saw counts at the next move, which has no button down. Autosave keeps the document from before the drag until the release (M5-S3).

**V150-D7 pointer.** From the start to the end the pointer is the left-right arrow everywhere, and no text is selected, no other control is hovered and the panel does not scroll. The pointer is captured, so the drag goes on outside the window. It stops at the edge of the screen; another drag, or Shift, goes further (Q2).

**V150-D8 bound values.** A drag does to a variable or a style what typing into the same field does. Where a typed value ends the binding (V39-E4, V147-E4), so does the drag, in the same step: undo brings value and binding back, and Escape or a release at the start leaves them. Where a chip stands in place of the field, there is no field and no handle. V-147 U4 adds bind buttons to number fields; a button beside or inside a field's label is no handle (D1), so nothing here has to change for it.

**V150-D9 keyboard and assistive technology.** Nothing changes: the names stay hidden from assistive technology, whose field name is the `aria-label`, and V-92's arrow keys do the same with the keyboard.

## 3. Design

- `number-input.ts` gains a pure function that gives D3's value of a start, a number of steps and a rule. `NumberRule`, which `@vector-studio/ui` exports since V-114, gains the optional `dragPixels` (1 without it). `ruleText`, and so `data-number`, does not show it.
- A field with a number rule finds its name by itself: the first `aria-hidden` element of the `label` around its input, which is how both `Captioned` and the rows with a mark of their own (transform, gap, padding, corners, effects, grids) are written today. It sets the handle's pointer and listeners there, so the rows need no code of their own and their markup, names and test IDs stay. A03's list keeps a later row from losing its handle unseen.
- One controller for each panel, given through a context, holds the running drag; a panel inside another uses the outer one, as `PickerHost` does. `PropertyPanel`, `PropertySections`, `CanvasSection`, `StylesPanel` and `AppearancePanel` with `layout="section"` have one. Without it a field has no handle; the colour picker, which is drawn inside these panels, takes the context away from its own fields.
- The controller outlives the field, which a write can make the panel draw by another component (V149-P6: two fills that become equal by a drag of "Alpha"). An element of its own over the page holds the pointer capture and the arrow pointer during the drag, so losing the field loses nothing.
- The panels run their commands through the controller. Only a command sent while the controller itself runs the dragged field's edit for a frame of the drag goes to the gesture; every other one, and that edit's own on release after the cancel, goes to `execute`.
- **`EditorGesture.replace(commands)`** is new on the public type that V-149 U2 adds: `GestureControl.replace` ([M2 contract](mvp-m2-interaction-contract.md), section 4, S1) for a host's own gesture. It is needed because `update` refuses the relative `nudgeNodes` that X and Y of several layers send, and because D4 applies every value to the document from before the drag. Like the other members it does nothing once its gesture has ended.
- The release cancels the gesture and executes the command, instead of `commit()`: a commit compares nodes and pages only and would put back a text style that no shown layer uses (V149-L2), and D5's equality with typing then holds by construction.

M4-Q13 (a), "no live preview" (adopted for the user on 2026-10-29), was amended by V-149 for the colour picker; this item amends it for a drag of a name. Typed values and the opacity slider keep it.

## 4. Out of scope

Changing mixed values each from its own (V92-Q3), a drag by touch, a pointer that jumps to the other side of the screen, a finer step than V-92's, a name for the variable values in Local styles, the polygon side count of the toolbar, and a host's own fields.

## 5. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V150-A01 | D3: values for each sort of limit, an exclusive limit reached by one far move and by many small ones alike, a start outside the limits, 1 and 4 pixels a step, no float noise; fractional pixels, whole steps with Shift at 4 pixels; Shift pressed and let go on the way; back to zero without Shift gives the start | Unit |
| V150-A02 | `EditorGesture.replace`: a relative command, an empty list, a refused command that leaves the live document, and no effect once the gesture has ended or while another runs; `data-number` unchanged | Unit |
| V150-A03 | D1: a fixed list of the names that are handles, over selections and panels that open every section of V-92's list, the Canvas section and an opened text, effect and grid style, and of the number fields that are none, with the reason (`tests/fixtures/v150-names.json`; [V-153](viz-v153-selection-colours-contract.md) added its alpha fields); a disabled, mixed and empty field, an open colour picker's fields and the plain aside have none | Browser |
| V150-A04 | D4, D5: for every handle of A03 a drag of some pixels shows the new value before the release, and afterwards gives the same document as typing that value (IDs aside) with one undo step, whose undo gives the first document; press, moves and release within one frame give the last position's value; "Alpha" over two layers with different colours, whose row is drawn anew by the first step, drags on to the release | Browser |
| V150-A05 | X, W and rotation of one layer, X and W of several, and W in an auto-layout row: the canvas pixels or the scene change before the release; a layer in a group has the group's box right after it | Browser |
| V150-A06 | D2: a press and a move of 3 pixels focuses the field and writes nothing; a move of 4 begins; a secondary button, Ctrl and a touch do not; a text typed in the same field, in another field and in the font size field during text edit is committed first as a step of its own, and the drag goes on from the value it gave (X of two layers included); a refused text gives way; the text selection stays, also for a drag of W during text edit | Browser |
| V150-A07 | D6: Escape, `pointercancel`, an undo, a document command, a command of the same panel and a page switch, sent as commands during a drag, leave no half value and no step of the drag on release, and the other command's result stays; Escape does not clear the selection; a letter, Delete and `Ctrl+Z` pressed during a drag do nothing, on the canvas and in text edit mode; a release outside the window; an autosave during a held drag stores the document from before it, and the release still writes | Browser |
| V150-A08 | D8: a stroke width, a corner radius and a gap that follow a variable, and a text that follows a text style: the drag ends the binding in its one step, undo restores it, Escape and a release at the start keep it; a text style that no layer uses keeps the dragged size | Browser |
| V150-A09 | D5, D7: after a drag `Ctrl+Z` on the canvas takes it back without another press; the field has no focus; no text is selected; the pointer over a handle and during the drag | Browser |
| V150-A10 | `pnpm check` and `pnpm build` pass; the panel heights and the control list of V-146 are unchanged; the suites of the fields' owners pass: `v34`, `v35`, `v38`, `v39`, `v49`, `v57`, `v62`, `v77`, `v78`, `v83`, `v85`, `v86`, `v87`, `v92`, `v99`, `v109`, `v115`, `v131`, `v134`, `v146-panel-layout`, `v148`, `v149`, `e41-next-host`, `m4-next-host`, `m8-next-host`, as far as each has a browser suite | CI; browser, headed Chrome and Edge on the main PC |
| V150-A11 | [Requirements](../requirements.md), the [host API guide](../host-api.md) (the drag, `EditorGesture.replace`, `dragPixels`), V-92's section 5 and M4 name the change; hand checks written for the user from an empty canvas with the words on screen | Diff; the PR |

No performance claim is made. No test sends real system-level keys on the user's PC.

One unit, one pull request, after #769.

## 6. Questions (option (a) adopted 2026-12-29, 추천안 자동 채택)

- **V150-Q1 speed.** (a) One V-92 step a pixel, 4 pixels where a whole step is large (D3). (b) One step a pixel everywhere: a polygon would go from 3 to 60 sides in 57 pixels.
- **V150-Q2 the edge of the screen.** (a) The drag stops there. (b) Lock the pointer, which moves without an end; browsers then show a notice about Escape at each drag, and Escape is taken by the browser.
- **V150-Q3 mixed values.** (a) No drag, as V92-Q3. (b) Each layer from its own value.
- **V150-Q4 the canvas during the drag.** (a) It follows (amends M4-Q13 for this drag). (b) Only the field shows the value until the release.
- **V150-Q5 a typed text not yet committed.** (a) It is committed first, a step of its own, as a click elsewhere does today. (b) It is dropped.

None is hard to undo: nothing new is stored, and the public additions are one method and one optional member of a type.

## 7. Limits

- A drag that needs more room than the screen has to the side takes several drags, or Shift.
- A group's box follows its children only on release, as in a drag on the canvas.
- Where a step makes the panel draw the field by another component, a refusal later in that drag shows its code but no mark on the new field.
- A host that runs document commands on a timer ends a drag (V149-L4).

## 8. Record

- 2026-12-29: written from main f637b37d and the open head of #769. No product code and no test ran.
- Review r1 (2026-12-29, independent reviewer): NOT READY, with the statement that the named fixes make it READY WITH FOLLOW-UPS without a full second review. Three blocking findings: D3's counting was ambiguous (zero, whole steps, Shift), a release before the next frame lost its value, and every panel command would have gone into the gesture. Eight should-fix and seven nits. All applied; r2 checks the three fixes.
- Review r2 (2026-12-29, independent reviewer): READY WITH FOLLOW-UPS, no blocking finding. Four should-fix (keys in text edit mode, the release's own routing, `v87`, a refused text in another field) and five nits, all applied; of N5, a mark belongs to the field that is shown when the refusal happens.
- 2026-12-29, in the code: a refusal during a drag marks the field that the drag began on; one that the panel has drawn anew since then shows the code alone (section 7).
- Code review (2026-12-29, independent reviewer): READY WITH FOLLOW-UPS, no blocking finding. Five should-fix (Escape also cleared an instance's layer focus; a held Escape went on to the canvas; "Layer text" was not committed first; the list of names was not fixed; no test of a refusal, and one branch of it was wrong) and nine nits, applied. Left as it is: no test unmounts the panel during a drag, because the studio always shows it.
- Second code review (2026-12-29, independent reviewer): READY WITH FOLLOW-UPS, no blocking finding; one should-fix (sections missing from A03's list) and four nits, all applied. Cloud results: [record](../evidence/v150/record.md).
