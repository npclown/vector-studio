# V-103 contract: zoom with pinch gestures

Status: implemented 2026-12-25, Full tier (user-visible behavior). Visualization-track item [V-103](d9-visualization-track.md#status-index), "pinch zoom" of the comparison with Figma of 2026-12-24, picked by the Primary under the user's request to keep starting new work. The questions in section 6 take the recommended option (추천안 자동 채택 2026-12-25).

The change is in `EditorCanvas`'s input mapping (`packages/react/src/canvas-input.ts`). No change to `editor-core`, the document, commands, the keymap, the renderer, `next-host`, or dependencies.

## 1. What was there

Checked at main `a8e4149a`:

- **Trackpad pinch works.** Chrome and Edge report a pinch on a trackpad as wheel events with `ctrlKey` set. M2 (section 3 and M2-I4 of the [M2 contract](mvp-m2-interaction-contract.md)) zooms about the pointer by `2^(−deltaY / 100)` for a wheel event with Ctrl or Meta and prevents its default, so the browser page does not zoom. V103-A05 and A06 pin this with the small fractional steps a trackpad sends. Nothing is changed here.
- **A touch screen did not.** The canvas has `touch-action: none`, so the browser hands every finger to the page as a pointer event. The first finger was a press, as a mouse button is; a second finger was ignored (V44-I4, one pointer owns a press). Two fingers therefore dragged or drew with the first finger and never zoomed.

## 2. Behavior

- **V103-I1 fingers.** `EditorCanvas` keeps every pointer with `pointerType` `touch` that is down on the canvas, by its pointer id, with its last client point. One finger alone is a press, as before: it selects, drags and draws as the primary mouse button does.
- **V103-I2 the second finger starts a pinch.** When a second finger comes down on the canvas while the first is the press or while no press is held, the press, if any, ends with `pointercancel` (the editor undoes a drag in progress and drops a shape being drawn, as for a `pointercancel` of the browser; `onPressChange(false)` follows), the second finger's pointer is captured, and the two fingers are a pinch. No pointer event of a pinch reaches the editor's tools.
- **V103-I3 a pinch zooms and pans.** At each move of one of its two fingers, with `c0` and `d0` the middle between the fingers (in the canvas's content box) and their distance at the last move applied, and `c1`, `d1` those now: the page point `p` that was under `c0` is found with the editor's camera at that time; when `d0` and `d1` are both at least 8 CSS px and differ, `zoomBy { factor: d1 / d0, about: p }` runs (the editor clamps the zoom to `ZOOM_MIN` and `ZOOM_MAX`); then `setViewport` puts `p` under `c1` at the zoom then current, unless the position it computes is the camera's. So the page under the fingers follows them: spreading zooms in about the middle, closing zooms out, and moving both pans. At a zoom bound the view still pans, and the zoom comes back as soon as the fingers turn round. No history step and no document change, as for every viewport command.
- **V103-I4 the end.** When one of the two fingers lifts or is cancelled, the pinch ends. The finger left on the canvas does nothing: it is no press and moves nothing. A new second finger beside it starts a pinch again. After every finger has lifted, the next one is a press.
- **V103-I5 other fingers and pointers.** A third and any further finger does nothing while a pinch runs; once only one finger is left, the next one that comes down pinches with it. While a mouse or pen holds a press, fingers start no pinch and the press goes on. A mouse or pen press that starts during a pinch ends the pinch. Mouse and pen pointers never pinch. A finger on anything but the canvas (a ruler, a panel) is not counted.
- **V103-I6 lost releases.** A touch pointer whose `isPrimary` is true is the first finger of a new contact, so every finger kept until then is forgotten first. A press ended as a missed release (V44-I3) forgets its finger, and an unmount forgets all. A window or canvas blur changes nothing for a pinch, as for a press (V44-I1); after one, a further finger (`isPrimary` false) beside a finger's press is not taken as a sign that the press was released (V44-I3 took any other pointer's press as one), so it still cancels that press and pinches.

`CanvasInput`'s event types gain the optional `pointerType` and `isPrimary`; events without them, as older test fakes send, behave as before. `CanvasInput` is not exported from the package.

## 3. Acceptance

| ID | Check | Kind |
| --- | --- | --- |
| V103-A01 | I3 with exact values: spreading and closing about the middle; each finger keeps its page point; both fingers the same way pan at the same zoom; a pinch that also moves, from a camera with an offset and a zoom, on a canvas with a border; both zoom bounds, the pan that still works at each and the way back from each; fingers closer than 8 px pan without zoom; no history step, the same document object, only `zoomBy` and `setViewport` commands | Unit, `tests/unit/v103-pinch-zoom.test.ts` |
| V103-A02 | I2: the second finger undoes a move drag (the frame is back, the undo depth unchanged, the editor got `pointerdown`, `pointermove`, `pointercancel` and nothing after, `onPressChange` true then false, both pointers captured); a shape being drawn is dropped | Unit |
| V103-A03 | I4 to I6: the finger left does nothing and a new second finger pinches again, also ended by a `pointercancel`; the next single finger is a press; a third finger does nothing during and after the pinch; a finger whose release was never seen does not make the next touch a pinch | Unit |
| V103-A04 | I5 and I1: fingers during a mouse press are ignored and the mouse drag goes on; a second pen pointer starts no pinch; one finger alone drags as a mouse does and sends no viewport command; an unmount during a pinch forgets it | Unit |
| V103-A05 | Section 1: Ctrl+wheel with fractional steps zooms by `2^(−ΣdeltaY / 100)` about the pointer and each event is prevented | Unit |
| V103-A06 | In the studio, with touch events of the DevTools protocol sent to the test's own page: two fingers spread to twice their distance give zoom 2 with the page point under their middle kept; both moved pan at that zoom; closed again they give zoom 0.5; the square, the node count and the undo depth are unchanged and the browser page neither zooms (`visualViewport.scale` 1) nor scrolls. One finger drags the square; a second finger puts it back and pinches; the finger left over moves nothing; a rectangle being drawn with one finger is dropped by a second, and one finger alone then draws one. Ctrl+wheel with fractional steps, and Playwright's own wheel with Ctrl, zoom about the pointer without zooming the browser page | Browser, `test:v103-pinch-zoom`; headed in Chrome and Edge |
| V103-A08 | I5 and I6 with the window's listener first, as in a browser: a second finger after a blur still cancels the drag and pinches; a new first finger after a blur ends the missed press and a further finger pinches with the new one; a blur during a pinch changes nothing; a finger lifted outside the canvas after a lost capture, and one whose press ended as a missed release, are forgotten; both releases of a pinch missed, then a one-finger drag; a mouse press ends a pinch; fingers during a pen press are ignored | Unit |
| V103-A07 | Nothing else changes: `pnpm check` (the V-44 and M2 input unit tests are in it), and `test:m2-next-host`, `test:v47-drag-modifiers`, `test:v93-select-inner` and `test:v95-drag-inside-selected` | Regression; the browser suites headed in Chrome and Edge |

## 4. Known limits

- A real touch screen and a real trackpad are NOT RUN: the browser tests send the DevTools protocol's touch events and synthetic wheel events. Both are hand checks for the user.
- **A pen path in progress is lost by a pinch.** The second finger cancels the first one's press, and a cancelled press resets the pen tool, so every anchor placed so far is gone, with no undo step to bring it back. Before V-103 a second finger was ignored, so this is a new way to lose work on a touch screen. Keeping the pending anchors through a pinch needs a change in `editor-core`'s `pointercancel` and is a follow-up.
- What else the first finger did at its press stays: a selection changed by the press, and in text edit mode a moved caret or the exit from edit mode. Only a drag is undone and a shape being drawn dropped.
- Two fingers that come down within one frame still give a first-finger press and its cancel; nothing is drawn in between that stays.
- The speed of a trackpad pinch is M2's, unchanged: the zoom doubles per 100 px of wheel delta. Chrome's own page pinch is `e` per 100, so the canvas zooms about 0.7 times as fast as a page does. A mouse wheel with Ctrl and a trackpad pinch cannot be told apart reliably, so one rule serves both.
- Safari reports a trackpad pinch through its own `gesturechange` events, not as Ctrl+wheel; they are not handled. Current desktop Chrome and Edge are the prototype's target (`docs/requirements.md`).
- No double tap, no rotation by two fingers, and no pan by one finger: one finger is the active tool's press. The hand tool and Space-drag are as before.
- Fingers on the rulers of V-38 or on a panel do not pinch the canvas, and a finger that comes down on a guide drags the guide.
- A finger that comes down while an older finger's press never saw its release, with no blur or lost capture in between, is ignored, as since V-44.
- On a real touch screen a long press or a two-finger tap may open the canvas menu; not checked.

## 5. Documents

`docs/requirements.md` (Zoom and pan), `docs/host-api.md` (the provider and the canvas), a pointer in the M2 contract's M2-I4, and the V-103 track row.

## 6. Decisions

- **V103-D1 where.** (a) In `CanvasInput`, with the existing `zoomBy` and `setViewport` commands (recommended): touch is a browser input detail, every host that renders `EditorCanvas` gets it, and no shared surface changes. (b) A new `pinch` input event in `editor-core`: a new public type for the same result.
- **V103-D2 one finger.** (a) Stays the tool's press (recommended): drawing and dragging by touch keep working. (b) One finger pans: nothing could be drawn or moved by touch.
- **V103-D3 the first finger's press.** (a) Cancelled when the second comes down (recommended): a pinch never leaves a stray shape or a moved layer. (b) Committed at that point: every pinch that starts on a layer would move it a little.
- **V103-D4 two-finger pan.** (a) The pinch also pans by the movement of the middle (recommended): the page stays under the fingers, as on every touch canvas. (b) Zoom only.
- **V103-D5 trackpad speed.** (a) Leave M2's rule (recommended): it is an accepted criterion (M2-A02) and no complaint is recorded. (b) Speed pinches up by guessing them from the size of the wheel steps.

## 7. Record

- Process: the contract, the implementation and the tests came in one commit and were reviewed together, as the project's coordinator runs items since 2026-12-24; there was no separate contract review before the implementation, which AGENTS.md asks of the Full tier.
- Review of the contract and the diff (`reviewer`), 2026-12-25: READY WITH FOLLOW-UPS on `fbbd7ae`, no blocking finding. It confirmed the arithmetic and that mouse and pen input is unchanged, and found one wrong sequence: a second finger after a blur committed the first finger's drag instead of cancelling it. Taken: that fix (I6), a mouse or pen press ends a pinch (I5), the tests of V103-A08 and of the pan at the zoom bounds, the plain statement that a pen path is lost, the limits on text edit mode, guides, the menu and the older press, and the corrected sentences on the third finger and on `CanvasInput`. Left: a zooming move raises two viewport changes (`zoomBy`, then `setViewport`), not measured; the browser test's `visualViewport` check may pass without `touch-action: none`, since DevTools touches may not start the browser's own gestures.
- Cloud container, 2026-12-25, Node 24.22.1, headless Chromium with SwiftShader, after the review's changes: `pnpm check` exit 0; `test:v103-pinch-zoom` 3/3; `test:m2-next-host` 6/6, `test:v47-drag-modifiers` 2/2, `test:v93-select-inner` 4/4, `test:v95-drag-inside-selected` 2/2.
- Headed run on the main PC at `df4c8829`, 2026-12-25 about 03:55 KST, made by the project's PC thread and not seen from this branch's session: that thread reports 34 of 34 passed in Chrome and Edge. As the coordinator passed it on, each browser ran `test:v103-pinch-zoom` 3/3, `test:m2-next-host` 6/6, `test:v47-drag-modifiers` 2/2, `test:v93-select-inner` 4/4 and `test:v95-drag-inside-selected` 2/2, in one round, with the kernel's WASM served (570,676 bytes).
- NOT RUN: a real touch screen and a real trackpad, hand checks for the user; Safari; a Mac.
