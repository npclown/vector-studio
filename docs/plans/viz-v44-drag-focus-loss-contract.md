# V-44 contract: a drag survives a focus loss

Status: contract r2, 2026-12-23 (r1 review NOT READY; its findings are applied here). Full tier (user-visible input behaviour of `EditorCanvas`). Visualization-track item [V-44](d9-visualization-track.md#status-index). The user approved the fix on 2026-12-23 ("전체 진행해", go ahead with all listed fixes); the behaviour in section 2 is the recommended option, adopted automatically under the project's standing rule (2026-12-23, 추천안 자동 채택).

It changes `packages/react` (`canvas-input.ts`, and the `onPressChange` comment in `canvas.tsx`). It amends M2-I4 of the [M2 contract](mvp-m2-interaction-contract.md), with its E26-U6a amendment, M6b-H2 of the [M6b contract](mvp-m6b-text-editing-contract.md) and the press state of the [E26 contract](d9-e26-pointer-priority-contract.md), section 5, and with it the loss window of M5-S1 and M5-Q6 in the [M5 contract](mvp-m5-persistence-contract.md). Each of them gets a note that links here. `editor-core`, the `InputEvent` kinds and the document do not change.

## 1. Diagnosis

`EditorCanvas` cancels a held press in two cases where the button may still be down:

- **Blur.** `CanvasInput.reset()` runs on a window blur and on a blur that leaves the focus target, and always sends `pointercancel`. The gesture returns to its base document, and the moves and the release that follow are dropped because the press is over. M2-I4 chose this so that a lost release could not leave a drag running.
- **Lost pointer capture.** `lostpointercapture` during a press is forwarded as `pointercancel` (E26-U6a).

**The older intermittent drag defect.** The [pre-alpha exit record](../evidence/pre-alpha-exit-2026-11-05.md) names two runs in which a drag stopped, an autosave write ran during the press and the release was not applied. Their records establish:

- The press ended inside `CanvasInput` while the button was down. The autosave is held during a press, and a write started 24.5 ms (PA-U5) and 53.6 ms (V21-U3) after the input of the last applied move, before any `pointerup`, so the press state was already false.
- A window blur did not end it. Both records count `blurs: 0` and `visibilityChanges: 0` for the whole run ([PA-U5](../evidence/pa-u5/6eb90f2-01/), [V21-U3 attempt 1](../evidence/viz-v21/u3-b6e9343/attempt1/runs/)).
- What remains is a lost pointer capture, a blur of the canvas element alone, or a `pointercancel` from the browser. An unmount sends no editor event and is unlikely, since the scene revision rises by one after the last applied move, as a cancelled gesture does (an inference). The records do not tell the three apart.

**A cause that gives the same signature** (added 2026-12-23, after the implementation). In headless Chromium at 81891be, one `mouseMoved` with `buttons: 0` during a Playwright drag makes the browser release the capture. The canvas gets `lostpointercapture`, the editor raises `gesture-cancel`, later moves and the release do nothing, and no window blur occurs. Both failed runs drove the mouse the same way on a PC with a real mouse, whose movement reports no button. A real mouse movement during those runs is therefore the likely cause. This is an inference: the records hold no `lostpointercapture` or button state, and the original event was not reproduced on that PC. With V-44 the same stray event applies the drag at that point instead of dropping it, so an automated run can still end early if someone moves the mouse.

## 2. What a user gets

- A drag goes on when the window or the canvas loses focus while the button is held, and is applied at the release.
- When the button is released where the page cannot see it (another window, after Alt+Tab), the drag is applied where the pointer last was over the page, as soon as the pointer is seen again. One undo step reverts it.
- Escape and a `pointercancel` from the browser still cancel.

Rejected alternatives: committing at the blur would drop the object halfway while the user still holds it; keeping the cancel loses work.

## 3. Rules

A press belongs to the pointer (`pointerId`) and the button that started it. It is **in doubt** from a blur or a lost capture until the next event of its pointer that shows its button held.

**V44-I1 blur.** While a press is forwarded, the blur reset sends only the Space `keyup` and puts the press in doubt; the press, the gesture and the press state go on. Input counts as reset, so the second blur of a pair sends nothing; the next forwarded event arms it again. Without a press the reset is unchanged (`pointercancel`, then the Space `keyup`). M6b-H2's order (composition end, reset, edit-mode exit) is unchanged.

**V44-I2 lost capture.** `lostpointercapture` during a press sends nothing and puts the press in doubt. At the next `pointermove` of the pointer anywhere in the window with the button held, `EditorCanvas` captures the pointer on the canvas again; the move itself is forwarded only if it is over the canvas, as before. If the browser refuses, the next move tries again, and moves outside the canvas are not seen meanwhile. A `pointerup` or `pointercancel` that arrives outside the canvas while capture is lost ends the press as the same event on the canvas would, its point mapped with the canvas.

**V44-I3 missed release.** These show that the release was missed: a `pointermove` of the pointer with `buttons` 0, or in doubt without the pressed button's bit (1 for the primary button, 4 for the middle one); a new `pointerdown` of the pointer; and, in doubt, a `pointerdown` of any pointer (a touch or pen that returns can have a new ID). The press then ends with a `pointerup` before the canvas's own handlers see the event. Its point is the canvas-relative position of the last forwarded `pointerdown` or `pointermove`, mapped with the current camera, and its modifiers are that event's, so the result is that of a release at that place.

**V44-I4 other pointers.** During a press the canvas ignores every pointer event of another pointer, except as I3 says; the paste point (M6b section 9.3) does not follow it either. Before, a second finger's moves drove the first finger's drag and its release ended it.

**V44-I5 listeners.** `attachCanvasListeners` adds capture-phase `pointermove`, `pointerdown`, `pointerup` and `pointercancel` listeners on the window and removes them at cleanup. They only act during a press.

**V44-I6 press state.** `onPressChange(false)` follows the `pointerup` of I2 or I3 as it follows any release, also when the editor throws, so a due autosave write stays held until then.

**V44-I7 selected page text** (V-180, 2027-01-02). A primary or middle press on the canvas clears the page's text selection, as a press elsewhere on a page does. Without this, a press inside selected text that spans the canvas (`Ctrl+A` while a control outside the canvas has the focus, or a text selection drawn across the canvas) starts the browser's own drag of that text, whose `pointercancel` cancels the press, and no press clears the selection. A selection inside a text field, the canvas's text input included, is not the page's and stays. Since [V-181](viz-v181-page-selection-rows-contract.md) (2027-01-02) `Ctrl+A` outside the canvas selects the layers in the studio, so what leads here is a text selection drawn by mouse, another layout, or one of the places where that contract leaves the key to the browser.

## 4. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V44-A1 | I1: with a real editor, a move drag, a box draw, a Space pan, a middle-button pan and a text selection drag (window blur) with a window blur, a canvas blur or both in the middle end at the release point; a move is one undo step; Space is released; without a press the reset is as before | `tests/unit/v44-drag-focus-loss.test.ts` |
| V44-A2 | I2: a lost capture keeps the drag, recaptures once at the next held move, retries after a throwing `setPointerCapture`, and ends on a `pointerup` or `pointercancel` outside the canvas | the same file |
| V44-A3 | I3: each sign of a missed release applies the drag once, at its last point with its modifiers (a Shift drag stays constrained), also when the canvas has moved on the page, and before a new press; a throwing editor still ends the press; Escape and `pointercancel` still cancel | the same file |
| V44-A4 | I4 to I6: another pointer neither moves nor ends a drag; listeners are removed at cleanup; the press ends once, after the editor handled the release | the same file |
| V44-A5 | In a browser, on the next-host page with real mouse input: a drag with a dispatched window blur, a real canvas blur (`canvas.blur()`) and a released capture (`releasePointerCapture`) in the middle is applied at the release point; after a blur, a CDP `mouseMoved` with `buttons: 0` applies it at its last point | `tests/m2-next-host`, headed Chrome and Edge on the main PC |
| V44-A6 | On the main PC in Chrome, a real focus change: another window takes focus from a held drag, which goes on; and a release over that window, after which the drag is applied on return. Recorded with the commit and the node's position before, during and after | a run on the main PC, recorded in section 6 |
| V44-A7 | I7: with the page's text selected by `Ctrl+A` on a panel's checkbox, by `Ctrl+A` with the focus nowhere, or by a text selection drawn from the left panel over the canvas, the next drag moves the layer and the next draws one; a text edited on the canvas is still selected by a drag. A collapsed selection and a right press are left alone. Since [V-181](viz-v181-page-selection-rows-contract.md) the cases select the page's text through its `Selection`, because `Ctrl+A` there is the editor's; the headed result of section 6 is for the keys | `test:v57-canvas-focus` (`v180-page-selection.spec.ts`), headed Chrome and Edge on the main PC; `tests/unit/v44-drag-focus-loss.test.ts` |

I3 lives in the window listeners, so a second `pointerdown` sent to the canvas handler alone does not end a press. An event without a `pointerId` (older test fakes) counts as the press's own.

Tests in `tests/unit/m2-input.test.ts` that assert the replaced rules change with them: the Space-pan blur reset, the lost capture that ends a press, the blur reset that ends a press, and the exact list of window listeners.

## 5. Limits

- After a missed release the drag stays open until the pointer is seen. Until then keys go to the drag, and a command from the host, a paste included, cancels it, as during any drag. The autosave also waits, so an earlier edit is unsaved for as long as the user stays away with the page visible; a hidden page flushes the committed document, without the open drag.
- When focus moves to a control in the page during a drag, Escape goes to that control and does not cancel the drag. A text selection drag ends there, because M6b-H2 leaves edit mode; its selection is not document data.
- A right click during a held left drag opens the studio's context menu, whose focus used to cancel the drag; now the drag goes on until its release.
- A touch or pen that returns with a new ID ends the old press only with its `pointerdown`, not by hovering.
- V-38's guide drag has its own blur rule (a blur ends it unwritten) and is unchanged.
- A blur without a press still drops a pen path that has pending anchors, as M2 specifies. It is listed for a separate decision.
- I7 covers presses on the canvas. The drags of rows, grips and the colour picker, and `Ctrl+A` on a control outside the canvas, were repaired by [V-181](viz-v181-page-selection-rows-contract.md).
- Touch and pen are covered by unit tests only. NOT RUN on hardware.

## 6. Record

- r1 contract review, 2026-12-23: NOT READY (no end for a press whose pointer never returns; several rules ambiguous). r2 applies its findings.
- r2 contract review, 2026-12-23: READY WITH FOLLOW-UPS; its follow-ups are applied here before the implementation review.
- Implementation review, 2026-12-23: READY WITH FOLLOW-UPS, no code blocker. Applied: tests for five rules that no test held, the paste point under another pointer's leave, the doubt on a second blur, and a middle-button pan in the browser test.
- Browser smoke, 2026-12-23, headless Chromium without a renderer (`M2_NEXT_HOST_CHROMIUM`): the V44-A5 test fails with `packages/react` at 81891be and passes with the change. This is not A5's headed evidence.
- V44-A5, 2026-12-23: PASS, headed Chrome and Edge on the main PC (DESKTOP-DKVUSAV) at 60e811e, `pnpm test:m2-next-host`. The same run had two failures in each browser, which main at d7aaa51 has too: the chord test did not press the V-34 and V-39 chords, and the clipboard test expected the `fill` that V-35 replaced with `fills`. Both tests are corrected in this change; the product behaves as those contracts say.
- Headed re-run, 2026-12-23, main PC at 91d6d0e with both tests corrected: PASS, Chrome 6/6 and Edge 6/6.
- V44-A6: NOT RUN. The main-PC session cannot send keys to a browser window, so only a person can do it. What Chrome sends on Windows when Alt+Tab interrupts a held drag is therefore unverified; if it sends `pointercancel`, that drag still cancels.
- V44-A6, 2026-12-24: the user tried a drag through a real Alt+Tab on the main PC at c9133e2 and reported that it works ("둘다 정상 동작", both work). The report does not say which browser, or whether the button was released over the other window, and A6's positions were not recorded, so A6 is met in part.
- V-180, 2027-01-02 (light tier, as the track's earlier fault fixes V-118, V-120 and V-128: a lost drag is repaired, and no export, prop, format or threshold changes): reported by V-177 U2 and reproduced in the container's Chromium at `0e77d2ce`, where the canvas got `pointerdown`, `dragstart`, `pointercancel`, `dragend` and a click did not clear the selection. I7 and A7 added.
- V-180, same container, headless and not A7's headed evidence: on the base commit the three cases with selected page text fail, and the text editing case passes, so it guards only against a side effect; with the change all four pass, with the rest of `test:v57-canvas-focus` (25/25).
- V-180, independent review of c680a769, 2027-01-02: READY WITH FOLLOW-UPS, nothing blocking; two should-fix on this record and the limits and the wording of the host guide are applied. A canvas inside a shadow root, where the browser can report the selection as collapsed, is not covered; no host does that today.
- V44-A7, headed Chrome and Edge on the main PC at 0e91fef7, 2027-01-02 16:29 to 16:33 KST, as reported by the PC thread through the coordinator: PASS, 126 of 126 (per browser `test:v57-canvas-focus` 25 with the four cases of `v180-page-selection.spec.ts`, `test:v48-layer-drag` 12, `test:v103-pinch-zoom` 4, `test:m2-next-host` 5, `test:m6b-next-host` 17). NOT RUN there: the system clipboard tests of m2 (one) and m6b (two), and a build without the fix.
