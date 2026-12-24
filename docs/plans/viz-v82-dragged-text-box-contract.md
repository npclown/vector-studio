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
- V82-A3: the spec (in `tests/v70-text-formatting`) passes headless in the cloud, export only; NOT RUN yet in headed Chrome and Edge (main PC).

