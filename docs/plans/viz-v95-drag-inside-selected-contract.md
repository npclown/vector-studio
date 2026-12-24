# V-95 contract: move a selected frame by a drag from inside it

Status: implemented 2026-12-24, Full tier. Visualization-track item [V-95](d9-visualization-track.md#status-index), the first of the ranked gap list of 2026-12-24, started under the user's request to keep starting new work. Figma's behaviour is the model, as the gap list describes it; it was not tried in Figma for this contract. The questions in section 4 take the recommended option (추천안 자동 채택 2026-12-24).

It amends the [M2 contract](mvp-m2-interaction-contract.md), sections 4.1 and 5: one press rule of the select tool in `editor-core`. `docs/requirements.md` says what is new. No change to the document, commands, keymap, renderer, other packages or dependencies.

## 1. What a user gets

A selected frame or component moves when it is dragged from anywhere inside it, also from one of its layers. Before, such a drag selected and moved the layer under the pointer, so a component that its child covers could be moved only from the layer list or with the arrow keys. A click on a layer inside it still selects that layer.

## 2. The press (`editor-core`, select tool)

- **V95-D1 which press.** A primary press without Shift on a node whose selection target is not selected, while one of the selected nodes is an ancestor of that target, acts on the selection. In practice this is a layer of a selected top-level frame, component or component set, whose children the page rule targets directly (a nested container is already the target of presses on its layers), and any layer inside a selected container that is, or lies above, the session scope. The depth does not matter, nor whether the point is inside the handle box (a child may hang out of an open frame). The resize handles, their edges and the rotate zones come first, as today; a selection with a locked node acts as an empty one, as today (V31-E2).
- **V95-D2 drag.** Nothing changes at the press, except that a press outside the session scope leaves the scope, as every press on a node does. Once the pointer has been 4 CSS px or more (at the current zoom) from the press, the selection moves by the whole distance from the press point, exactly as a drag of the selected node by its own background: the same snapping, one undo step, Escape and `pointercancel` cancel it, and a drop on another frame moves the selection into it (V-25). Coming back under 4 px does not stop the move. The release counts as a move first.
- **V95-D3 Alt.** An Alt-drag from such a layer duplicates the selection, after the same 4 px. An Alt-click cycles as today.
- **V95-D4 click.** A release before the 4 px selects the press's target, the layer that the press selected before, and changes nothing else. The selection now changes at the release and not at the press. A double-click still opens that layer.
- **V95-D5 unchanged.** A press with Shift toggles the target as today. A press with the deep key waits as V93-D2 says; its drag runs this rule (so a Ctrl-drag moves the selected frame without snapping), and its click selects the innermost layer. Path edit, text edit, crop and gradient edit mode keep their own presses.
- **V95-D6 small boxes.** The M1-U4 rule for a handle box narrower than `24 / zoom` on an axis applies to such a press too: inside the box it moves the selection and no handle takes it.

## 3. Acceptance

| ID | Check | Kind |
| --- | --- | --- |
| V95-A01 | D1, D2: a drag from a child of a selected frame, from the only child of a selected component, from two levels down and with another node selected beside; the document equals that of a drag by the frame's background; the child keeps its frame; one undo step; with no selected ancestor the child moves as before, and a selected nested frame moves as before; a locked selected frame does not move; a locked or hidden child is passed | Unit |
| V95-A02 | D2, D4: nothing changes at the press; under 4 CSS px at zoom 0.5, 1 and 2 nothing moves and the release selects the child, with no undo step; at 4 px it moves; coming back keeps moving; Escape restores; a double-click opens the child | Unit |
| V95-A03 | D3, D5: an Alt-drag copies the frame and makes no copy under 4 px; an Alt-click cycles; Shift gives today's result; a Ctrl-drag moves the frame unsnapped and a Ctrl+click selects the child | Unit |
| V95-A04 | D2, D6: a press outside the scope leaves it at the press; a scope that holds the layer stays, and the selected scope frame moves; on a small box the press moves; a drop on another frame adopts the selected frame and not its child | Unit |
| V95-A05 | In the studio with a real mouse: a frame and a component, each covered by its child, move by a drag from inside and stay selected; a click that slips by 2 px selects the child and moves nothing | Browser, `test:v95-drag-inside-selected`; headed in Chrome and Edge |
| V95-A06 | The suites that press on frames' layers still pass: the whole unit suite, and `m1`, `m2`, `m7`, `m8`, `p5`, `v34`, `v37`, `v47`, `v84`, `v93` in the browser | Unit and browser |

## 4. Decisions

- **V95-Q1 a click on a layer inside a selected frame.** (a) Selects that layer, as today, at the release (recommended). (b) Keeps the frame selected, so layers inside are reached only by a double-click or Ctrl+click.
- **V95-Q2 how far before it moves.** (a) 4 CSS px, the threshold of V-93's waiting press (recommended): a click with an unsteady hand still selects the layer, where otherwise it would move the whole frame by a pixel and select nothing. Other drags keep starting at the first movement. (b) At the first movement, as other drags.
- **V95-Q3 how deep.** (a) Any layer under a selected node (recommended). (b) Only direct children.

## 5. Known limits

- Nothing shows before the press that a drag would move the frame and not the layer.
- A layer of a selected frame can no longer be dragged in one go: a click selects it first, then it drags.
- The 4 px make such a drag start a little later than a drag of the frame by its own background.

## 6. Record

- Cloud container, 2026-12-24, Node 24.22.1, headless Chromium with SwiftShader: `pnpm check` passed with 8,223 unit tests (18 new in `tests/unit/v95-drag-inside-selected.test.ts`, of which 14 fail without the change); `test:v95-drag-inside-selected` 2/2; `m1` 1, `m2` 6, `m7` 2, `m8` 18, `p5` 2, `v34` 1, `v37` 1, `v47` 2, `v84` 5 and `v93` 4 passed.
- Main PC, headed Chrome and Edge: in the description of the pull request, which merges only if they pass.
- NOT RUN: a comparison with Figma itself; a touch screen or pen, whose hand movement may differ from the 4 px that suit a mouse.
