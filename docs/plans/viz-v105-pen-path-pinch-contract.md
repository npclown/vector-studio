# V-105 contract: a pen path survives a pinch

Status: DONE 2026-12-25 (#678), Full tier (user-visible behavior). Visualization-track item [V-105](d9-visualization-track.md#status-index), the follow-up that [V-103](viz-v103-pinch-zoom-contract.md#4-known-limits) named, picked by the Primary under the user's request to keep starting new work. The question in section 5 takes the recommended option (추천안 자동 채택 2026-12-25).

The change is in `editor-core`'s pen tool and in how the editor handles `pointercancel` (`tools.ts`, `editor.ts`). No change to the document, commands, input events, the keymap, `ExtensionTool`, `EditorCanvas`, the renderer or dependencies.

## 1. Need

Since V-103 the second finger of a pinch cancels the first finger's press with `pointercancel`. M2-I2 resets the active tool on every `pointercancel`, and the pen tool's reset drops all pending anchors. So zooming with two fingers in the middle of a pen path lost the whole path, with no undo step to bring it back. The same happened whenever the browser cancelled a press during a pen path (a pen leaving range, a touch taken by the system).

## 2. Behavior

- **V105-I1 the cancelled press.** When a `pointercancel` arrives while a press that the pen tool saw is held, the tool takes back the anchor that this press placed, with its handles, and keeps every anchor placed before it. The pending path, its overlay and the tool stay as they were before the press. The pointer events that the cancelled press may still send do nothing. The next press places an anchor as usual, and Enter, Escape, a double-click and a press on the first anchor end the path as before.
- **V105-I2 a press that placed nothing.** A held press that placed no anchor (one on the last anchor, V-25) is cancelled the same way: the anchors stay.
- **V105-I3 no press.** A `pointercancel` without a held press resets the pen tool as M2-I2 has it: the pending anchors are dropped. This is the cancel that `EditorCanvas` sends when the focus leaves the canvas with no press (V44-I1).
- **V105-I4 inside the editor.** The built-in `Tool` interface gains an optional `cancelPress()`, which the editor calls on `pointercancel` after cancelling the gesture, instead of `reset()`; a tool without it is reset as before. Only the pen tool has it. `ExtensionTool` is unchanged, so an extension tool is reset on `pointercancel` as before. `consumed` is as before.

## 3. Acceptance

| ID | Check | Kind |
| --- | --- | --- |
| V105-A01 | I1 and I2: two anchors, a third press dragged to a handle, `pointercancel`: the overlay shows the first two anchors, no path exists, the later move and release change nothing, and a further anchor and Enter give one path of three anchors as one undo step; a cancelled press on the last anchor keeps the anchors; a cancelled first press leaves no pending path and the next press starts one; a second cancel straight after a cancelled press resets; after a cancelled press a later press is a press, and a cancel without one resets | Unit, `tests/unit/v105-pen-path-pinch.test.ts` |
| V105-A02 | What stays: a cancel without a press drops the pending anchors (`tests/unit/m2-input.test.ts`, M2-A01, unedited, and here); `setTool` during a press drops them; a press that closed the path is not taken back; a cancelled rectangle drag leaves nothing | Unit |
| V105-A03 | Through `CanvasInput` with touch pointers: three taps, then a first finger that places a fourth anchor and a second finger: three anchors pending, the pinch zooms, and Enter gives a path of three anchors | Unit |
| V105-A04 | In the studio with the DevTools protocol's touch events: three taps with the pen tool, a pinch that starts with a fourth press: the three anchors are pending after it at zoom 2, no node was made; one more tap and Enter make one path in one undo step | Browser, `test:v103-pinch-zoom` (its fourth test); headed in Chrome and Edge |
| V105-A05 | Nothing else changes: `pnpm check`, and `test:m2-next-host`, `test:m3-next-host` (path editing) and `test:v47-drag-modifiers` | Regression; the browser suites headed in Chrome and Edge |

## 4. Known limits

- A first finger that comes down on the path's first anchor closes the path at that press; the pinch does not take the finished path back. Undo does.
- A blur with no press still drops a pending pen path (I3), as V-44 lists for a separate decision.
- A `pointercancel` during a pan (Space-drag or the middle button) with pending anchors resets the pen tool as before: the tool did not see that press.
- Through the editor's API alone, a release that the pen tool never sees (a middle-button press during a pen press, whose release the pan takes) leaves the press held for the tool, so a later cancel without a press keeps the anchors. `EditorCanvas` forwards one pointer's press at a time and does not send this.
- The pencil, the shape tools and the text tool are reset on `pointercancel` as before; they keep nothing across presses.
- A real touch screen is NOT RUN, as for V-103: a hand check for the user.

## 5. Decision

- **V105-D1 how far the cancel reaches.** (a) Only the cancelled press is taken back, and a cancel without a press still resets (recommended): it repairs the loss V-103 brought and the browser's own cancels, and leaves M2's accepted rule for a blur (M2-A01) as it is. (b) No `pointercancel` drops pending anchors, a blur included: it would also settle V-44's open point, but changes an accepted criterion of M2 and what a click outside the canvas does to a path in progress.

## 6. Documents and record

This item corrects the pen path limit in the V-103 contract, adds a pointer to M2-I2 and adds the V-105 track row.
- Process: the contract, the implementation and the tests came in one commit and were reviewed together, as the project's coordinator runs items since 2026-12-24; there was no separate contract review before the implementation, which AGENTS.md asks of the Full tier.
- Review of the contract and the diff (`reviewer`), 2026-12-25: READY WITH FOLLOW-UPS on `88b635d`, no blocking finding. It ran 1,500 random sequences of press, move, release and cancel against a model of I1 to I3 without a miss, and four wrong variants of the tool were caught by the tests. Taken: the test of a cancel straight after a cancelled press (a variant that kept the press held had passed), this record, two stale comments, the limit on a release the tool never sees, and a softer A02.
- Cloud container, 2026-12-25, Node 24.22.1, headless Chromium with SwiftShader, after the review's changes: `pnpm check` exit 0; `test:v103-pinch-zoom` 4/4, `test:m2-next-host` 6/6, `test:m3-next-host` 1/1, `test:v47-drag-modifiers` 2/2.
- Headed run on the main PC at `bdac153f`, 2026-12-25 about 05:19 KST, made by the project's PC thread and not seen from this branch's session: that thread reports 26 of 26 passed in Chrome and Edge. As the coordinator passed it on, each browser ran `test:v103-pinch-zoom` 4/4, `test:m2-next-host` 6/6, `test:m3-next-host` 1/1 and `test:v47-drag-modifiers` 2/2, in one round, with the kernel's WASM served (570,676 bytes).
- NOT RUN: a real touch screen and a real pen leaving range.
