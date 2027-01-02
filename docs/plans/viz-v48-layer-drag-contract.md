# V-48 contract: reorder layers by dragging

Status: APPROVED 2026-12-23 (independent review r1 READY WITH FOLLOW-UPS, applied), Full tier. Visualization-track item [V-48](d9-visualization-track.md#status-index). The user approved the whole gap list on 2026-12-23 ("전체 진행해"), which includes this item. Questions V48-Q1 to V48-Q4 (section 6) are adopted as recommended under the user's standing instruction of 2026-10-24 (추천안 자동 채택, recommended option auto-adopted).

Today the layer tree reorders only through its four buttons, within one parent (M8-Q7 (a)). This contract adds drag and drop, which M8-Q7 left in the backlog. It changes `ui` (the layer tree) and adds one optional field to `moveNodes` in `editor-core`. It changes no schema, scene contract, renderer or persistence format.

It amends [M8-L4](mvp-m8-host-api-ui-contract.md#72-layer-panel) (row edits), the `moveNodes` command of [M1 section 4.3](mvp-m1-document-v2-contract.md) and the drop order of [V-34 section 4.1](viz-v34-auto-layout-contract.md#41-order-by-drop-v34-q3).

## 1. What a user can do

- Drag a layer row up or down. A line shows where it will land; releasing puts it there, and the canvas stacking follows.
- Drop on the middle of a frame, group or other container to put the layer inside it, on top. Drag a layer out of its container the same way.
- Drag several selected layers together.
- At the bottom end of an open container, move the pointer left or right to choose whether the layer lands inside or outside it.
- Hold over a closed container to open it; hold near the top or bottom edge of the list to scroll.
- Press Escape, or release well outside the list, to leave the document unchanged. One undo reverts a drop.

A layer keeps its place on the page when it changes container, except in an auto-layout frame, which places it in the slot shown.

Existing document rules apply to a drop, as they do to `moveNodes` today: a group, mask group or component set whose last child leaves is deleted; the lowest row of a mask group is its mask, so a path dropped there becomes the mask (another type is refused); the lowest row of a component set is its default variant; a variant dragged out of its set loses its variant values.

## 2. Drag (`ui`)

**V48-D1 start.** A primary-button mouse press without Shift, Mod or Alt on a row, outside its caret, lock and visibility buttons and rename textbox, becomes a drag after 4 CSS px of movement. Under that it stays a click or double-click as today. Touch and pen start no drag: the list is a native scroller for them.

**V48-D2 what moves.** Dragging a selected row moves the whole selection, selected nodes inside closed containers included. Dragging an unselected row first selects it alone (`setSelection`) and moves it. A selected node inside another selected node moves with it. Locked and hidden layers can be dragged, and dropped into (V31-E4: commands never refuse a locked node). The moved nodes keep their relative document order.

**V48-D3 target.** The pointer's y is clamped to the visible part of the list; below the last row it counts as that row's lower edge. *Moved rows* are the rows of moved nodes and of everything inside them.

- Middle half of the row of a container that is not moved: *inside*, on top of its children.
- Otherwise the nearer gap, above or below the row (upper or lower half). `A` is the nearest row above the gap and `B` the nearest below it that are not moved rows. The allowed depths run from `B`'s depth (0 without `B`) to `A`'s depth, plus one when `A` is an open container; without `A` the depth is 0. The wished depth is the pressed row's depth plus the pointer's horizontal movement in 12 px indents, rounded, clamped to the allowed depths.
- One deeper than `A` means on top of `A`'s children, and no `A` means on top of the page. Otherwise the drop goes directly behind the ancestor-or-self of `A` at the chosen depth, in that node's parent. `index` counts the parent's children that do not move and lie behind the drop.

There is no target, and no mark, when: a moved node is a component set's new child and not a symbol; the drop would leave every parent and child order as it is; or the pointer is more than 32 px outside the list.

**V48-D4 marks.** A gap target shows a line at the gap, indented to its depth (`layer-drop-line`); an inside target outlines the container's row (`data-drop="inside"`). Moved rows carry `data-dragging` and are drawn at half their usual opacity. A pointer move that leaves the target unchanged renders nothing, and a changed target renders again only the rows whose mark changed.

**V48-D5 drop.** The release sends one `moveNodes { ids, parent, index, order: 'index' }`, so it is one undo step. A refusal (for example `editor.nested-symbol`, `editor.invalid-mask-source`) changes nothing and shows its code in `layers-refusal`. The selection stays; when a moved node leaves the entered container, the session scope ends, as after a canvas drop. A closed container that received a drop opens. The click the release may make is swallowed, and only that one.

**V48-D6 while dragging.** 600 ms over the middle of a closed container that is not a moved row opens it, whether or not it is a valid target. From 24 px inside the list's top or bottom edge to 32 px outside it the list scrolls, and the target follows. A document change recomputes the target; if a moved node no longer exists, the drag ends. Escape, `pointercancel`, a page switch, or a move without the primary button held (a release the page missed, or one while another button is down) also ends it, without a drop. A drag that ends without a drop leaves the document unchanged; the selection of D2 and opened containers stay. Losing window focus does not end it. Pointer moves and key presses of the drag reach nothing else, except that Escape also clears a focused instance layer (V-37), whose listener comes first. A dragged row that scrolls out of the mounted window (V-20) does not end the drag.

## 3. Command (`editor-core`)

**V48-E1.** `moveNodes` gains `order?: 'drop' | 'index'`, default `'drop'`, today's behavior. It matters only when a node enters an auto-layout frame from another parent: V34 section 4.1 then reorders it by its position on the page, which ignores `index`. (Since 2026-12-26 `index` counts among the hidden and absolute children where it fits that order, [V127-E1](viz-v127-drop-keeps-hidden-contract.md#2-the-rule).) With `'index'` the node is no drop-order candidate and keeps the given index, and the frame lays out around it. Any other value fails `editor.invalid-command` at `/order`. A gesture carries the flag to its commit. A later `moveNodes` of the node without `'index'`, or a later command that places it (V34 section 4.1 targets), clears it, and `replace` keeps only the flags of its own commands.

## 4. Unchanged

The four reorder buttons, their shortcuts and the context menu stay, and are the keyboard path. The rows stay front first, also in auto-layout frames, so the first item of a frame is its lowest row. Dragging rows to another page, to the canvas, or between tabs is not included, and neither is dragging by touch or pen.

## 5. Acceptance criteria

| ID | Check | Method |
| --- | --- | --- |
| V48-A01 | Targets of D3 on literal trees: gaps, inside, depth choice at the end of nested containers, the last and the only child dragged, an empty open frame, first and last row, no-op, own subtree, component set, a multi-selection with a nested selected node and with moved rows beside the gap | `ui` unit tests |
| V48-A02 | Every target's command, run on a real editor, gives the literal child orders, keeps page placement within M1-A05's tolerance (auto-layout frames excepted), is one undo step, and undo is byte-identical; an emptied group is deleted; a path dropped under a mask becomes the mask | `ui` unit tests |
| V48-A03 | `moveNodes` `order: 'index'` keeps the index in an auto-layout frame, in a command and through a gesture commit; the E1 clearing rules (`update` and `replace`); the default is unchanged; a bad value is refused | `editor-core` unit tests |
| V48-A04 | In a browser: reorder, drop inside (and the closed container opens), drag out by moving left, multi-drag, unselected row, locked and hidden rows, hover open, edge scroll in a long list with the pressed row out of the window, a refusal code, one undo; no change by Escape, `pointercancel`, page switch, release outside, a missed release; the scope rule of D5; window blur keeps the drag; keys reach nothing; no drag from the caret, lock and eye buttons or by touch; click and double-click unchanged; the `layer-row` render count of a move with an unchanged target is 0 | Playwright `test:v48-layer-drag`: headless smoke in the container, headed Chrome and Edge on the reference PC |
| V48-A05 | On the reference PC the canvas stacking follows a drop | headed run with a screenshot; the item stays unverified until it exists |
| V48-A06 | The V-20 window rules and M8 layer-tree checks still pass | existing unit tests; headed m8 on the reference PC |

## 6. Questions (adopted as recommended, 2026-12-23)

- **V48-Q1** May a drag change the container? (a) yes (Figma), recommended; (b) reorder within one parent only.
- **V48-Q2** How is the level chosen at the end of a container? (a) by horizontal movement relative to the press, recommended; (b) always the deepest level.
- **V48-Q3** Which index wins in an auto-layout frame? (a) the slot shown in the tree, recommended; (b) V-34's position on the page, which would ignore the drop line.
- **V48-Q4** Pointer events or HTML drag and drop? (a) pointer events, recommended: the windowed list may unmount the dragged row, and the canvas already uses HTML drops for files; (b) HTML drag and drop.

## 7. Record

- 2026-12-23: contract review r1 READY WITH FOLLOW-UPS (no blocking finding, 11 should-fix, 7 nits), applied: moved rows no longer limit the depths, document changes during the drag, the clearing rules of `order`, mouse only, stated consequences and a wider A04.
- 2026-12-23: implementation review READY WITH FOLLOW-UPS (no blocking finding, 5 should-fix, 7 nits), applied: the swallowed click after a cancelled drag, a release with another button down, the scope rule, page placement checked on every unit-test drop, an exact row render count, and flag clearing by ungroup and by a failed `replace`. Container smoke (headless Chromium, no WebGPU): V48-A04 PASS. The spec's touch and `pointercancel` checks use synthetic events, so native touch scrolling is not shown.
- 2026-12-23 headed, reference PC, Chrome and Edge: `test:v48-layer-drag` 12/12 each at `09d285a` (V48-A04 and A05, [Chrome screenshot](../evidence/v48/stacking-chrome.png): the dragged red rectangle drawn over the green one), and `test:m8-next-host` 18/18 each at `a5a6f6a` (V48-A06; only a V-48 test and merged dependency patches changed after it). The first A05 run at `a5a6f6a` failed in both browsers because the test read the canvas before the renderer was ready; the test now waits for the shapes' own colours.
- 2027-01-02, V-176, the flaky V48-A04 "ends the scope only when a moved node leaves it" ([V-174 headed run](../evidence/v174/record.md)): in every reproduced failure the test was at fault and its click arrived. Its drag stopped on the closed group `G` on the way to `d`. When the pointer stayed there for 600 ms, probably because the page was busy starting, the group opened (V48-D6), and the click on its arrow after the drop closed it. Seen once in 129 runs in headless Chromium with software WebGPU, 56 of them with a slowed CPU (the 600 ms timer, the arrow to open, the drop, the click, the arrow to closed), never in 25 more runs with a delayed WebGPU start, and 3 of 3 times with a 700 ms pause put there. That the failures on the main PC had this cause is inferred from the same symptom. The `drag` helper of the spec now moves to its target in one step; the product is unchanged. With a 700 ms wait after every pointer step, the old helper failed 2 of 2 times with the symptom of the main PC and the new one passed 2 of 2. The review reproduced the same fault in the row drag of `tests/v122-nested-instances`, which crosses a closed component; that helper is repaired the same way. Left alone: if a release makes no click (outside the window, or its pressed row unmounted), `swallowClick` listens until its 0 ms timer, so on a busy page it could take a real click; read from the code, not reproduced. On the main PC at `26280f8d`, headed Chrome and Edge: the test passed 150 of 150 (75 each) and the whole suite 24 of 24, without a retry. V122-A16 has had no headed run: it uses the system clipboard and waits for the user.
- 2027-01-02, [V-174](viz-v174-sections-contract.md) U3: a section row takes rows as a frame's row does, and is itself dropped only on a page or in a section.
