# V-82 contract: a dragged text box keeps its size

Status: ADOPTED 2026-12-24 (r1), Full tier (user-visible behavior, one public type). Visualization-track item [V-82](d9-visualization-track.md#status-index). Found on the main PC on 2026-12-24 while V-70 was checked: a box drawn with the text tool collapsed to one line, so its vertical alignment was disabled, and switching it to a fixed size kept the collapsed height. The user asked that day that new work go on with recommended options.

## 1. Behavior

**V82-R1.** This amends the text tool of the [M6b contract](mvp-m6b-text-editing-contract.md), section 3.2. A drag whose snapped box has a width above 0 makes a pending node at the box's top-left:

- `fixed`, with the box's width and height, when the box is at least as high as one empty line in the text tool's style;
- `autoHeight`, with the box's width, when it is lower, as before. Such a drag gives only a width, and one line would not fit it.

A click, and a box of width 0, still make an `autoWidth` node. The first text creates the node with the pending node's frame and sizing, so its vertical alignment can be set at once.

**V82-R2.** `TextEditPending.sizing` can be `'fixed'` as well, and is typed `TextNodeV8['sizing']`. The document format, `createText`, and existing texts do not change.

## 2. Limits (disclosed)

- As in every fixed text, text longer than the box runs past its bottom edge (V-70). The Sizing menu turns the box back to an automatic height.
- A dragged box in a hugging auto-layout frame makes the frame grow by the box's size at the first character, where it grew by one line before.
- The box is not drawn while it is dragged, as before.

## 3. Questions (adopted as recommended, 2026-12-24)

- **V82-Q1 the default of a drag.** (a) The dragged size, fixed (recommended: what the user drew stays, as in Figma). (b) `autoHeight` with a minimum height, which the document cannot hold. Adopted (a).
- **V82-Q2 a drag lower than one line.** (a) `autoHeight` (recommended). (b) `fixed` with text running out of it from the first line. Adopted (a).

## 4. Acceptance criteria

- **V82-A1** unit: boxes above, equal to and just below one line, in both drag directions and with a snapped corner; typing, a first composition and a paste create the node with the box's frame and sizing, one undo step, on the page, in a frame and in a hugging auto-layout frame; a click is unchanged.
- **V82-A2** unit: pressing in the lower part of the empty pending box keeps text edit mode; pressing outside ends it.
- **V82-A3** headed, main PC, Chrome and Edge: in the studio, drag a box with the text tool, type, and find the dragged size and an enabled Vertical align menu whose Bottom moves the text down.

## 5. Record

- 2026-12-24, one independent review covered this contract and its implementation together, after the code was written; the full tier asks for the contract review first, and that order was not kept. NOT READY: the product code was found correct, three unit tests were wrong and the frame cases and this record were missing. All findings were applied.
- V82-A1 and A2: `tests/unit/m6b-u3-text-tool.test.ts` passes.
- V82-A3: passes headless in the cloud (export only) and headed on the main PC in Chrome and Edge at 73db7a56, canvas and export.
- 2026-12-24, headed on the main PC at 73db7a56: 83 of 86. Per browser: v70-text-formatting 6/6, m8 18/18, m6b Chrome 19/19 and Edge 16/19. The three Edge failures (`tests/m6b-next-host/m6b-next-host.spec.ts`, M6b-A12 click, M6b-A12 Up and Down, M6b-A13 real keys) each had the caret one position to the right. In two of them the page log holds an ArrowRight key press that the test did not send, while the PC recorded real key input: someone was using the PC. The third keeps no log; the same cause is probable there, not proven. V-82's code does not run in any of the three.
- Repeat of the three tests with nobody using the PC, 5 rounds each in Chrome and Edge: 30 of 30 at 73db7a56 and 30 of 30 on main 95c53572. So every test of the three suites has passed at 73db7a56 in both browsers; the whole m6b suite was not rerun.

