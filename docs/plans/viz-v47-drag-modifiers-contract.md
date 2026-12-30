# V-47 contract: Shift and Alt while drawing and resizing

Status: DONE 2026-12-23 (#605; record in section 7). Full tier (user-visible behavior). Visualization-track item [V-47](d9-visualization-track.md#status-index). The user approved it on 2026-12-23 ("전체 진행해") as the second missing feature of the gap audit: Shift draws squares and keeps proportions while resizing, Alt works from the centre (Figma). The choices in section 5 are adopted as recommended under the user's standing instruction of 2026-10-24 (추천안 자동 채택, recommended option auto-adopted).

It changes only the tools and the input dispatch of `editor-core`. No public type, command, operation id, document schema, renderer or host code changes: hosts already forward `modifiers` with every pointer and key event. Documents amended with the code: `docs/requirements.md` (editing behavior), M1 section 4.4, M2 section 4.2, P5 section 4.4 and V-40 section 4 (V40-G1).

## 1. What a user can do

- **Draw** with the rectangle, ellipse, frame or polygon tool: Shift makes the box square; Alt makes the press point the box's centre; both together draw a square around the press point.
- **Resize** with any handle or edge of the selection box: Shift keeps the box's proportions; Alt resizes about the box's centre, so the opposite side moves the other way; both together scale proportionally about the centre.
- Press or release either key in the middle of the drag: the shape changes at once, without moving the pointer.

## 2. Drawing

**V47-D1 box.** With `a` the press point and `b` the dragged corner, `d = b − a`. Shift replaces `d` by `(±m, ±m)`, `m = max(|dx|, |dy|)`, each sign that of its component (positive for 0). Then the box runs from `a` to `a + d`, or with Alt from `a − d` to `a + d`. It is computed in the axes the tool already draws in: the page's, or those of the frame that adopts the shape (V-25 slice 4), so a square in a turned frame is square there; when that frame refuses the shape, the page's. The polygon tool draws in page axes, as before, and a side-count change during the drag keeps the current Shift and Alt.

**V47-D2 snapping.** With Shift the corner does not snap and no guide shows (as the line tool, and the polygon tool since V-40). With Alt alone the dragged corner `b` snaps as usual.

**V47-D3 rest.** The adopting frame is still the one under the press point. A click still creates nothing, Escape cancels, a drag is one undo step.

## 3. Resizing

**V47-R1 Alt.** The fixed point of the scale is the handle box's centre instead of the opposite handle, on each axis the handle moves; the dragged handle still follows the pointer. Past the centre the box flips, as V-24 flips it past the opposite handle.

**V47-R2 Shift.** Let `sx`, `sy` be the scales the pointer gives on the axes the handle moves (R1 applied). Both axes scale by the magnitude `m`, the larger of `|sx|` and `|sy|` for a corner and the single one for an edge handle. Each moved axis keeps its own sign (positive for 0), so a corner can flip on one axis. An edge handle's other axis scales by `+m` about its centre. An axis on which the box has size 0 gives no scale and stays at size 0.

**V47-R3 modes.** R1 and R2 hold in every handle mode: page-root boxes, one nested or rotated node (in its own axes), and a multi-selection. Content follows the box by the existing rules ([M1 section 4.4](mvp-m1-document-v2-contract.md#44-resize-rules)): constraints, group scaling, text sizing, mirroring. Those rules have the last word, so an auto-layout child or a refitted text may end up not centred or not in proportion. Shift on an edge handle also changes the other axis, so there it makes a hug or fill axis, or an auto-sized text, `fixed`, as a corner drag does.

**V47-R4 snapping.** With Shift a resize does not snap and shows no guide. With Alt alone the dragged edges snap as usual, and guides are drawn against the box whose opposite edges moved the other way.

**Layers locked in ratio.** Since 2026-12-30 a resize of a selection that holds a layer with `aspectLock` runs as R2 to R4 say for Shift, whether the key is held or not ([V-166](viz-v166-aspect-lock-contract.md), G1).

**V47-R5 press.** A press that starts a resize without modifiers also starts one with Shift, Alt or both held, as today. The small-box rule (a press inside a box under 24 CSS px acts on the node), the V-29 edge click and the rotate zone are unchanged.

## 4. Keys during a drag

**V47-K1.** During a drag of sections 2 or 3, a key-down or key-up of Shift or Alt applies the last pointer point (in page space) again with the event's modifiers. The key is recognised by `key`, or by `code` (`ShiftLeft`, `AltRight` and so on) where the platform reports `Meta`, `Process` or `Unidentified` instead; any other `key` wins, so a remapped key keeps its meaning. It is consumed, so the host prevents the browser default (Alt alone moves focus to the browser menu on Windows). Before the first pointer move, or when Shift and Alt are as they were (a key repeat), it changes nothing. In a resize, a change of Shift or Alt by any event starts again from the pre-gesture document, so sizing that the old modifiers made `fixed` comes back; the result is that of one move to that point with the new modifiers. Other gestures (move, rotate, line, pen, text) treat these keys as before.

**V47-K2.** When the release of the pointer ends an editor gesture (draw, resize, move, duplicate, rotate, a path-edit drag) with Alt held, Alt's key-downs (repeats) and its key-up are consumed until that key-up, the next press or a `pointercancel`, so releasing the pointer before the key does not hand Alt to the browser either. The pen and the text tool are left as they were (the pen holds no gesture, and text edit mode consumes no key-up, M6b section 5.1), and so is a drag that Escape cancelled.

## 5. Choices adopted (2026-12-23, 추천안 자동 채택)

- **V47-Q1 proportional size.** The larger of the two axes, so the box always reaches the pointer on one axis, as drawing does. Not taken: projecting the pointer on the diagonal.
- **V47-Q2 snapping with Shift.** Off, as the line and polygon tools. Not taken: snapping the leading axis and deriving the other; a possible follow-up.
- **V47-Q3 scope.** Drawing a line from its centre with Alt is left out.

## 6. Acceptance criteria

Unit tests in `tests/unit/v47-drag-modifiers.test.ts`, through editor `input`:

- **V47-A1** D1 and D3 for rectangle, ellipse, frame and polygon: Shift, Alt and both, dragging in every quadrant; in a rotated adopting frame the rectangle is square and centred in that frame's axes; a frame drawn where the adopting frame refuses it is square in page axes; a polygon's side-count change keeps the modifiers; a click with modifiers creates nothing; Escape after a modifier change restores the document.
- **V47-A2** R1 and R2 for corner and edge handles of a page-root rectangle: Shift, Alt and both, growing, shrinking and flipping.
- **V47-A3** R3 for a rotated node (its centre stays on the page with Alt, its proportions with Shift), a nested node, a multi-selection (also flipped), a path whose curve box is inside its frame, a frame with constraints and a zero-height line.
- **V47-A4** D2 and R4: with Shift no snap and no overlay, also when Shift is pressed while a guide shows, and the snap returns on release; with Alt the dragged edge lands on the candidate, and a corner drag's guide spans the symmetric box.
- **V47-A5** K1: pressing and releasing each key mid-drag (resize, ellipse and polygon) gives the same document as one move with the new modifiers, including the sizing of a hug frame and of an auto-sized text on an edge drag, also when a pointer move brings the change; the keys are consumed, also by `code` under a substitute `key`, while a remapped Escape still cancels; nothing happens before the first move; the whole drag is one undo step and one undo restores the document. During move and rotate drags the keys are not consumed. K2: Alt repeats and its key-up after a release are consumed once, not after a drag without Alt, and not after the next press or a `pointercancel`.
- **V47-A8** R5: a press with Shift, Alt or both already held resizes from a handle and from an edge; an Alt-drag inside a small box still duplicates.
- **V47-A6** Without Shift and Alt nothing changes: the existing unit tests pass unmodified except M2-A08's Alt press on a resize handle, which now scales about the centre (R1), and `pnpm check` and `pnpm build` pass.
- **V47-A7** Browser, main PC through the coordinator: `test:v47-drag-modifiers` in headed Chrome and Edge: in the studio with real key presses, Shift and Alt drawing and resizing give the sizes section 2 and 3 state, also with the keys pressed and released mid-drag, every Alt event of a drag is prevented (`defaultPrevented`), before and after the pointer is released, and the canvas keeps focus. Injected keys do not show what a native Alt press does (M2-U8 notes), so the native Windows menu stays UNVERIFIED unless a person presses the key.

## 7. Review and record

Contract review r1 (fresh-context reviewer, 2026-12-23): NOT READY. Blocker: "same as moving with it held" was false, because a gesture's updates accumulate and a hug axis once made fixed stays fixed; K1 now restarts a resize from the pre-gesture document. Should-fix, all applied: Alt released after the pointer (K2), R5's description of today's presses, the polygon's axes and arrow keys, sizing under Shift, matching by `code`, the amended documents, and wider acceptance criteria. Nits applied in D1, R2 and K1.

Review r2 (fresh-context reviewer, 2026-12-23, the revised contract and the implementation together, PR #605; there was no separate contract re-review before the code): READY WITH FOLLOW-UPS, no blocker; its probe compared 39,999 generated drags with the matching single move and found no difference. Applied: K2 narrowed to editor gestures and ended by any press, `code` read only under a substitute `key`, the polygon's mid-drag cases, the refused adoption and the pointer-move restart in the unit tests, and `defaultPrevented` in the browser spec. An auto-sized text giving back its sizing when Shift is released is tested too.

Headed V47-A7, main PC (Windows) at `0656d81`, 2026-12-23, relayed by the coordinator: `pnpm test:v47-drag-modifiers` PASS, Chrome 2/2 and Edge 2/2, Alt released before and after the pointer. A native Windows Alt press: NOT RUN (the PC session cannot send keys to a browser window), so the native menu behaviour stays UNVERIFIED.

Native Alt key, 2026-12-24: the user released the real Alt key after a resize on the main PC at c9133e2 and reported that it works ("둘다 정상 동작", both work). That focus stays out of the browser's menu is inferred from this; the report does not name the browser.
