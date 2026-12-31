# V-95 contract: move a selected frame by a drag from inside it

Status: done 2026-12-25, Full tier. Visualization-track item [V-95](d9-visualization-track.md#status-index), the first of the ranked gap list of 2026-12-24, started under the user's request to keep starting new work. Figma's behaviour is the model, as the gap list describes it; it was not tried in Figma for this contract. The questions in section 4 take the recommended option (추천안 자동 채택 2026-12-24).

Amended 2026-12-31 by [V-174](viz-v174-sections-contract.md), unit U1: the rule does not hold for a selected section, where a press on a layer selects and drags that layer (V174-E1).

It amends the [M2 contract](mvp-m2-interaction-contract.md), sections 4.1, 4.3 and 5, and V93-D3 of the [V-93 contract](viz-v93-select-inner-contract.md) (a Ctrl-drag from a layer inside a selected node moves that node, D5): one press rule of the select tool in `editor-core`. `docs/requirements.md` says what is new. No change to the document, commands, keymap, renderer, other packages or dependencies.

## 1. What a user gets

A selected frame or component moves when it is dragged from anywhere inside it, also from one of its layers. Before, such a drag selected and moved the layer under the pointer, so a component that its child covers could be moved only from the layer list or with the arrow keys. A click on a layer inside it still selects that layer.

## 2. The press (`editor-core`, select tool)

- **V95-D1 which press.** A primary press without Shift on a node whose selection target is not selected, while one of the selected nodes is an ancestor of that target, acts on the selection. In practice this is a layer of a selected top-level frame, component or component set, whose children the page rule targets directly (a nested container is already the target of presses on its layers), and any layer inside a selected container that is, or lies above, the session scope. The depth does not matter, nor whether the point is inside the handle box (a child may hang out of an open frame). The resize handles, their edges and the rotate zones come first, as today; a selection with a locked node acts as an empty one, as today (V31-E2).
- **V95-D2 drag.** Nothing changes at the press, except that a press outside the session scope leaves the scope, as every press on a node does. So a press that is then cancelled, by Escape or `pointercancel`, leaves the selection as it was, where it selected the layer before. Once the pointer has been 4 CSS px or more (at the current zoom) from the press, the selection moves by the whole distance from the press point, exactly as a drag of the selected node by its own background: the same snapping, one undo step, Escape and `pointercancel` cancel it, and a drop on another frame moves the selection into it (V-25). Coming back under 4 px does not stop the move. The release counts as a move first. When the session scope lies below a selected node (that node is an ancestor of the scope), the drag snaps and drops as from the page and the scope becomes null at the release, as after a drag by that node's background; a click keeps the scope.
- **V95-D3 Alt.** An Alt-drag from such a layer duplicates the selection, after the same 4 px, and D2's scope rule holds for it. An Alt-click cycles as today, in the scope. An Alt press outside the scope leaves it at the release, as today (M2-U5 note 1).
- **V95-D4 click.** A release before the 4 px selects the press's target, the layer that the press selected before, and changes nothing else. The selection now changes at the release and not at the press. A double-click still opens that layer.
- **V95-D5 unchanged.** A press with Shift acts as today: it moves nothing, and the selection keeps the frame, since a selection cannot hold a node and a layer inside it. A press with the deep key waits as V93-D2 says; its drag runs this rule (so a Ctrl-drag moves the selected frame without snapping), and its click selects the innermost layer. Path edit, text edit, crop and gradient edit mode keep their own presses; a press that ends such a mode then follows this rule, without handles and so without D6.
- **V95-D6 small boxes.** The M1-U4 rule for a handle box narrower than `24 / zoom` on an axis applies to such a press too: inside the box it moves the selection and no handle takes it.

## 3. Acceptance

| ID | Check | Kind |
| --- | --- | --- |
| V95-A01 | D1, D2: a drag from a child of a selected frame, from the only child of a selected component, from a layer of a variant in a selected component set, from a child that hangs out of an open frame, from two levels down and with another node selected beside; a resize handle over a child still resizes, and a click on a resize edge over a child selects the child; the document equals that of a drag by the frame's background, with snapping on and a node to snap to; the child keeps its frame; one undo step; with no selected ancestor the child moves as before, and a selected nested frame moves as before; a locked selected frame does not move; a locked or hidden child is passed | Unit |
| V95-A02 | D2, D4: nothing changes at the press; under 4 CSS px at zoom 0.5, 1 and 2 nothing moves and the release selects the child, with no undo step; at 4 px it moves; coming back keeps moving; Escape and `pointercancel` restore, before and after the 4 px, with the frame still selected; a double-click opens the child | Unit |
| V95-A03 | D3, D5: an Alt-drag copies the frame and makes no copy under 4 px; an Alt-click cycles; an Alt press outside the scope leaves it at the release; a press with Shift moves nothing and keeps the selection; a Ctrl-drag moves the frame unsnapped where a plain drag snaps, and a Ctrl+click selects the child | Unit |
| V95-A04 | D2, D6: a press outside the scope leaves it at the press; a scope that holds the layer stays, and the selected scope frame moves; with the scope below the selected frame a drag snaps as one by the background and ends with no scope, also with Alt, and is adopted by a frame it is dropped on; a click and an Alt-click keep the scope; a scope that is itself selected beside other nodes stays; on a small box the press moves; a drop on another frame adopts the selected frame and not its child | Unit |
| V95-A05 | In the studio with a real mouse: a frame and a component, each covered by its child, move by a drag from inside and stay selected; a click that slips by 2 px selects the child and moves nothing | Browser, `test:v95-drag-inside-selected`; headed in Chrome and Edge |
| V95-A06 | The suites that press on frames' layers still pass: the whole unit suite, and `m1`, `m2`, `m7`, `m8`, `p5`, `v34`, `v37`, `v47`, `v78`, `v83`, `v84`, `v91`, `v93` in the browser | Unit and browser |

## 4. Decisions

- **V95-Q1 a click on a layer inside a selected frame.** (a) Selects that layer, as today, at the release (recommended). (b) Keeps the frame selected, so layers inside are reached only by a double-click or Ctrl+click.
- **V95-Q2 how far before it moves.** (a) 4 CSS px, the threshold of V-93's waiting press (recommended): a click with an unsteady hand still selects the layer, where otherwise it would move the whole frame by a pixel and select nothing. Other drags keep starting at the first movement. (b) At the first movement, as other drags.
- **V95-Q3 how deep.** (a) Any layer under a selected node (recommended). (b) Only direct children.

## 5. Known limits

- Nothing shows before the press that a drag would move the frame and not the layer.
- A layer of a selected frame can no longer be dragged in one go: a click selects it first, then it drags.
- With Shift and Alt together, a drag from such a layer still copies the layer and not the frame, since a press with Shift is not this rule's.
- With a frame inside the selected frame as the scope, a drag from that inner frame's own background moves the selected frame but keeps the scope and is not adopted by a frame it is dropped on: V-27's rule for the scope's background, unchanged.
- The 4 px make such a drag start a little later than a drag of the frame by its own background.

## 6. Record

- Process: the contract and the implementation were written together and reviewed in one review, the way the items of 2026-12-24 run under the user's request to keep starting new work; the Full tier's review of the contract before the implementation did not take place.
- Review of the contract and the implementation (`reviewer`), 2026-12-24: READY WITH FOLLOW-UPS on 30294cf5. Taken: a drag with the scope below the selected node snapped to other nodes than a drag by the background and kept the scope (D2 now says what happens); the Alt-drag text of M2 section 4.3; tests that could not fail (Ctrl without snapping, Shift) and the missing ones (snapping, handles and edges, an open frame, a component set, `pointercancel`, Alt outside the scope); the wording of D2, D3 and D5, and the limit on Shift+Alt.
- Review of the follow-ups (`reviewer`), 2026-12-24: NOT READY on 987817b5. Blocking, both with the scope below the selected node: an Alt-click selected the scope's frame and not the layer, and a drop on another frame did not take the frame. Fixed, with tests; the scope rule now fires only when a selected node is an ancestor of the scope, as D2 says.
- Third review (`reviewer`), 2026-12-24: READY on 905153d5, no blocking or should-fix item; its note on the scope's own background is in section 5.
- Cloud container, 2026-12-24, Node 24.22.1, headless Chromium with SwiftShader, after both reviews' follow-ups: `pnpm check` passed with 8,231 unit tests (26 new in `tests/unit/v95-drag-inside-selected.test.ts`, of which 20 fail with main's `tools.ts`); `test:v95-drag-inside-selected` 2/2; `m1` 1, `m2` 6, `m7` 2, `m8` 18, `p5` 2, `v34` 1, `v37` 1, `v47` 2, `v78` 3, `v83` 1, `v84` 5, `v91` 4 and `v93` 4 passed.
- Main PC, 2026-12-25 02:02 to 02:08 KST, headed Chrome and Edge at d47a7f90: 104/104 in one round. Each browser: v95 2/2, m1 1/1, m2 6/6, m7 2/2, m8 18/18, p5 2/2, v34 1/1, v37 1/1, v47 2/2, v78 3/3, v83 1/1, v84 5/5, v91 4/4, v93 4/4. A script there also repeated the reported case in both browsers: a component and a frame, each covered by its child and selected in the layer list, moved by a 100 px drag that began on the child.
- NOT RUN: a comparison with Figma itself; a touch screen or pen, whose hand movement may differ from the 4 px that suit a mouse.
