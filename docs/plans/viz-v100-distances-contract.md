# V-100 contract: distances between layers with Alt

Status: implemented 2026-12-25, Full tier. Visualization-track item [V-100](d9-visualization-track.md#status-index), the second entry of the comparison with Figma of 2026-12-24, picked by the Primary under the user's request to keep starting new work. Figma's behaviour is the model. The questions in section 6 take the recommended option (추천안 자동 채택 2026-12-25).

It adds one read-only query to `editor-core` and its drawing to the `next-host` overlay. `docs/requirements.md` and `docs/host-api.md` say what is new. No change to the document, commands, tools, pointer handling, keymap, renderer, other packages or dependencies.

## 1. What a user gets

With a layer selected and the select tool active, holding **Alt** and pointing at another layer shows how far apart the two are: red lines between their boxes, each with its length in page units, and an outline round the layer pointed at. Pointing at the frame that holds the selection shows the distances to its four sides. Two layers side by side show the one gap between them. With **Ctrl** (Cmd on a Mac) held too, the layer measured to is the innermost one under the pointer. Letting go of Alt, pressing a button or leaving the canvas removes the lines. Nothing in the document changes.

## 2. The query (`editor-core`)

`{ type: 'distances'; point: PagePoint; deep?: boolean }` returns a `DistanceOverlay` or null. It reads the current document and session, changes nothing and raises no event.

```ts
type DistanceLine = Readonly<{ a: PagePoint; b: PagePoint; distance: number }>;
type DistanceOverlay = Readonly<{
  target: string;
  from: Frame; // the selection's box
  to: Frame; // the target's box
  lines: readonly DistanceLine[]; // at most four
  extensions: readonly Segment[];
}>;
```

- **V100-Q1 when.** Null unless the tool is `select`, the selection is not empty, no gesture is active, and none of text edit, path edit, crop and gradient edit mode is set. Null for a `point` that is not two finite numbers.
- **V100-Q2 the node hit** is M1's deepest hit at `point` on the active page at the current zoom: visible, not locked, never a group itself. Null when nothing is hit.
- **V100-Q3 target.** With `deep` true it is the node hit. Otherwise it is the node a plain press there would act on by the scope rule of M2, section 5: the outermost ancestor of the hit below the scope, with the page as the scope when the hit lies outside the session scope, a top-level frame acting as an artboard; a hit on the session scope's own node gives that node. A node of the selection that lies on the way from the hit to that target does not replace it.
- **V100-Q4 pointing at the selection.** When the target is a selected node, the target becomes the nearest frame, component or component set that is an ancestor of every selected node; null when there is none. A target inside a selected node, or round one, is measured as it is.
- **V100-Q5 boxes.** `from` is `boundsOf` the selection and `to` is `boundsOf` the target: page-aligned boxes in page space, so a turned layer counts by the box round it, and a path by its curve (V-26).
- **V100-Q6 how the boxes lie.** Every comparison has a tolerance of 0.005 page units, so that rounding in the boxes does not change the case. On one axis the two boxes are **apart** when their intervals share no more than the tolerance and neither interval lies within the other (a box without width or height, as a straight line has, lies within when its coordinate does); otherwise they **overlap** there.
- **V100-Q7 lines.**
  - Apart on one or both axes: one **gap** line for each such axis, from the selection's side to the target's facing side. Nothing is drawn for an axis on which they overlap, so two layers side by side show one number.
  - Overlapping on both axes (one inside the other, or crossing): on each axis one line between the two lower sides and one between the two upper sides, from the selection's side to the target's.

  A line shorter than the tolerance is left out. `distance` is the length in page units, not rounded. Horizontal lines come first, each pair from the lower coordinate up. `a` is the end on the selection's side.
- **V100-Q8 where a line lies** on the other axis: at the middle of the part the two intervals share there when they overlap on it, else at the middle of the selection's box.
- **V100-Q9 extensions.** Only when the boxes are apart on both axes: each gap line ends beside the target, and one extension runs from its end `b` along the target's side to the nearest corner of the target's box.

## 3. The host (`next-host`)

Both layouts of the host get it, as they share the canvas host and the overlay.

- **V100-H1 what the host keeps.** The pointer's place in the canvas, in CSS px, from every `pointermove` whose target is the canvas itself (not a ruler) with no button held; and whether Alt and the deep key are held, from every `pointermove` on the canvas host and from `keydown` and `keyup` of Alt, Ctrl and Meta heard on the window, wherever the focus is. The deep key is V93-D1's: Meta with `platform: 'mac'`, else Ctrl. The place is forgotten on `pointerleave` and on any pointer press in the window; Alt and the deep key are forgotten on a window blur. Moves without Alt do not render the page again.
- **V100-H2 showing.** While a place is kept and Alt is held, the overlay asks the query on every render, with the page point that the place has under the camera of that render, so a wheel pan or zoom with the pointer at rest measures what is under it now. After an Alt+click with Alt still held, the lines come back with the next move.
- **V100-H3 drawing.** In screen space, above the selection outline: the target's box as a 1 px outline; each line 1 px in `#f24822` on a 3 px white edge (the rule of V-65 and V-74), with a 7 px tick across each end; each extension dashed `3 3`; at the middle of each line its length on a filled label, white on `#c8320f` (contrast 5.4), 11 px. The number has at most two decimals and no trailing zeros.
- **V100-H4 the Alt key.** The host prevents the default of an Alt key-down after which a measurement shows, and, once one has shown during a hold of Alt, of every Alt key event up to and including the key-up of that hold, also when nothing shows any more. A measurement that a wheel pan or a change of the document brings up at rest counts. Alt is known by `key` or by `code` `AltLeft` and `AltRight`, as in V47-K1. So a Windows browser does not move the focus to its menu when Alt is let go after measuring. The editor still gets the events. Other keys and Alt chords are untouched, and an Alt hold that never showed a measurement is untouched (V-47's checks stay as they are).
- **V100-H5 test hooks.** `data-testid="distances"` with `data-target`, `distance-target` on the outline, and one `distance-line` with `data-distance` per line, `distance-extension` per extension and `distance-label` per label.

## 4. Acceptance

| ID | Check | Kind |
| --- | --- | --- |
| V100-A01 | Q5 to Q9, each case with its expected lines: a target on each of the four sides, overlapping on the other axis (one gap line, no extension); a diagonal one (two gap lines, two extensions); the selection inside the target and the target inside the selection (four lines each); crossing boxes; touching and equal boxes (no line); boxes that touch but for rounding (1.1 + 2.2 against 3.3); a selected and a pointed-at horizontal and vertical straight line, inside a frame and beside a box; a turned layer, a path and a multiple selection by their boxes | Unit |
| V100-A02 | Q2 to Q4: a sibling on the page; a child of a top-level frame and that frame's background; inside and outside a session scope and on the scope's own node; `deep` two groups down; a hidden and a locked node under the pointer; empty canvas; the selected node itself, in a frame, in a group in a frame and on the page; a child of the selected frame; a selected node between the hit and the target | Unit |
| V100-A03 | Q1: null with each other built-in tool, in each of the four modes, during a move gesture, with nothing selected and for a bad `point`; the query leaves `revision`, the snapshot and the event count unchanged | Unit |
| V100-A04 | H3: the number format; the screen segments, ticks and label places of a line under a camera with a zoom and an offset | Unit |
| V100-A05 | In the studio with Playwright's own keys: Alt held and the pointer moved onto a second rectangle shows the lines with the lengths the boxes give, and the target's outline; Alt pressed after the pointer came to rest shows them too, also with the focus in the layer list; the deep key pressed and let go at rest changes the target to the inner layer of a group and back; a wheel pan at rest measures what is then under the pointer; letting go of Alt, a press, leaving the canvas and a window blur hide them, and after an Alt+click they come back with the next move; over a ruler nothing shows; the Alt key-up has its default prevented after a measurement, also when Alt is let go over empty canvas or outside the canvas, and an Alt hold without a measurement has neither event prevented; the document is unchanged | Browser, `test:v100-distances`; headed in Chrome and Edge |
| V100-A06 | A screenshot of the studio with the lines over the default green shape and over a white frame, attached to the pull request | Rendered output |
| V100-A07 | Nothing else changes: `pnpm check`, and `test:v47-drag-modifiers`, `test:m2-next-host` (Alt-drag and Alt+click) and `test:v38-rulers` | Regression; the browser suites headed in Chrome and Edge |

## 5. Known limits

- No distances while a drag runs; a drag shows the snap lines of M2 as before.
- Locked and hidden layers, guides and the inner layers of an instance are not measured to. A frame without a fill is pointed at only on its border or through its children.
- A turned layer is measured by the page-aligned box round it.
- A straight line that lies exactly on a side of the other box counts as within it, as a divider on its frame's side must: beside a box it then shows the distance to the box's far side and to its two ends, not nothing.
- AltGr is not Alt here; lines that a move brought up with it stay until the next move.
- Ctrl+Alt+click is an Alt press, as before: it does not select the inner layer just measured.
- Labels of short lines can lie over each other, and the middle of a long line, with its label, can be outside the view.
- Whether a real Alt key leaves the browser's menu alone on Windows cannot be shown by Playwright, which sends keys to the page: NOT RUN until tried by hand. An Alt key-down over empty canvas is not prevented, so only the key-up is when the pointer reaches a layer later.
- While a guide is dragged the rulers keep key-downs to themselves; the next pointer event sets Alt right.
- Figma was not compared side by side; the rules for crossing boxes are this contract's.
- Hosts other than `next-host` draw the query's result themselves.

## 6. Decisions

- **V100-D1 where it is computed.** (a) A query in `editor-core`, with the host tracking Alt and the pointer as it already does for the handle cursors of V-28 (recommended): every host gets the same target rule and numbers, and the pointer code of the tools stays as it is. (b) Session state fed by hover moves: hosts would have to send every move without a press through the tools.
- **V100-D2 the layer measured to.** (a) The one a plain click would select, and the innermost with Ctrl (recommended): the same two rules as selecting. (b) Always the innermost.
- **V100-D3 pointing at the selection itself.** (a) Its frame's four sides (recommended). (b) Nothing.
- **V100-D4 colour.** (a) Red `#f24822` on a white edge, labels on the darker `#c8320f` (recommended): apart from the blue of the selection, the pink of the snap lines and the default green of shapes. (b) The snap lines' pink.
- **V100-D5 layers side by side.** (a) Only the gap between them (recommended): one number for the commonest case. (b) Also how far their upper and lower sides are apart: three numbers, two of them inside the selection.

## 7. Record

- Review 1 of the contract (`reviewer`), 2026-12-25: NOT READY. Blocking: no case for a box without width or height, no tolerance in the overlap tests, and an Alt rule that missed the key-up over empty canvas; Q6 to Q9 and H4 are rewritten for them. Its should-fix points are taken: only the gap for layers side by side (D5), keys heard on the window, the canvas as the pointer's target, the place kept in CSS px, V-93's deep key, the track row, the wider acceptance list and both layouts. The condition on the canvas menu is dropped: a press hides the lines, and the menu opens with one.
- Implementation review (`reviewer`), 2026-12-25: READY WITH FOLLOW-UPS on ab39f91. Taken: a measurement that comes up at rest counts for H4, Alt is also known by `code`, tests for the outline and for upright straight lines, the two limits above, and this record. It ran 300,000 random box pairs through Q6 to Q9 without a violation.
- Cloud container, 2026-12-25, Node 24.22.1, headless Chromium with SwiftShader: `pnpm check` exit 0; `test:v100-distances` 2/2; `test:v47-drag-modifiers` 2/2, `test:m2-next-host` 6/6, `test:v93-select-inner` 4/4, `test:v95-drag-inside-selected` 2/2. `test:v38-rulers` 6/7: the test that captures a frame fails there with and without V-100, as V-93's record says.
- V100-A06: three screenshots from that container ([beside](../evidence/v100/side.png), [the frame's four sides](../evidence/v100/frame.png), [diagonal](../evidence/v100/diagonal.png)).
- Main PC, 2026-12-25, headed Chrome and Edge at 9acc7a65: 46/46 in one round. Each browser: v100 2/2, v47 2/2, v38 7/7, v95 2/2, v93 4/4, m2 6/6.
- NOT RUN: a real Alt key on Windows, a hand check for the user; a Mac.
