# V-91 contract: edit a gradient on the canvas

Status: ADOPTED 2026-12-24 (r3; reviews in section 10). Full tier (commands, a session mode, user-visible behaviour). Visualization-track item [V-91](d9-visualization-track.md#status-index). The user asked on 2026-12-24 to keep starting new work and to go with the recommended options ("추천사항으로 진행하고 … 새로운 일을 계속 진행해"); the coordinator picked the item under that request. It takes the two follow-ups of [V-85](viz-v85-text-gradient-contract.md). The questions in section 7 take the recommended option (추천안 자동 채택 2026-12-24).

A gradient can be placed only through the panel: an angle for a linear one, nothing for a radial one, and numbers for its stops. This item puts the gradient's line on the canvas, with handles for its start, its end and its stops. The document format, the scene contract, the renderer, the exports and every threshold stay as they are.

## 1. What a user can do

- Select one layer with a gradient and press **"Edit on canvas"** under the gradient's stops in the panel. The gradient's line appears over the layer, with a round handle at each end and a coloured square beside the line for each stop.
- **Drag an end** to place the gradient; Shift keeps the line on 45° steps. Dragging the centre of a radial gradient moves the whole gradient. **Drag a square** along the line to move that stop, also past another one.
- **Escape**, Enter, "Done" or a click away from the layer ends the mode. Each drag is one undo step.
- It works for every fill and stroke of a shape or frame, and for a text, or only the selected letters of one.
- With the keyboard: after a stop is removed in the panel, the focus stays in the list of stops.

## 2. The line

**V91-G1 space.** A gradient's `transform` `[a, b, c, d, e, f]` lies in the unit box of the node's frame. Here it is taken in the node's box in page units, where a side of 0 counts as 1, as the projector does (M4-P1): start `S = (e·w, f·h)`, axis `A = (a·w, b·h)`, second axis `C = (c·w, d·h)`, end `S + A`. Stop `t` lies at `S + t·A`. The node's placement (rotation, parents) maps the box to the page. For a flipped text the box is then mirrored about the centre of its frame, since its stored gradient is drawn mirrored (V85-P2).

**V91-G2 a new axis.** When an end moves, `C` turns and scales with `A`: in the box, the similarity that takes the old axis to the new one takes `C` to its new value. So a gradient whose bands cross the line at a right angle, as every new one's do, keeps that, a slanted one keeps its slant, and an ellipse of a radial gradient keeps its proportions.

**V91-G3 shortest axis.** A changed axis shorter than 1 screen pixel is not written: the drag keeps its last result until the pointer is farther away. The model refuses a gradient without an extent. Moving a radial gradient does not change its axis, so it is not limited.

## 3. Commands and queries (`editor-core`)

**V91-E1 the mode.** Session state, never history: `gradientEdit: { id, paint } | null` in the snapshot, a query of the same name, and a `session` event with that field. `paint` names the gradient: `{ kind: 'fill', index }` or `{ kind: 'stroke', index }` (bottom first, as `setFill` and `setStroke` count), or `{ kind: 'text', start, end }`, a range as in `setTextStyle`.

- `enterGradientEdit { id, paint }` needs a node of the active page that is drawn (it and its ancestors visible) and not locked (nor in a locked layer), and there a visible fill, a stroke, or a text range that `setTextStyle` accepts and whose runs all have one equal paint, that is a gradient. Otherwise the mode does not start: `editor.invalid-command` at `/id` for no string and at `/paint` for a malformed `paint` (its exact keys; safe integers of at least 0; `start < end`), `editor.unknown-node` for no node of the page, `editor.gradient-no-target` at `/paint` for the rest, a range out of bounds or through a surrogate pair included.
- Entering does what `enterImageCrop` does (V83-E3): it commits an active text composition, cancels another gesture, ends path edit, text edit and crop mode, sets the tool to `select` and the selection to `[id]`. Entering the same gradient again changes nothing; another gradient of the same node moves the mode to it.
- `exitGradientEdit` ends the mode and keeps the selection.
- The mode ends by itself when one of the conditions no longer holds, the selection is not `[id]`, the tool or the scope changes, a document is loaded, or path edit, text edit or crop mode starts. A drag of the mode in progress is then cancelled, and what ended the mode wins, as in V83-E3.
- An index or a range does not follow what it names, so the mode also ends, whatever made the change (undo and redo too), when a text's characters change, when the number of the node's fills (for a stroke, of its strokes) changes, or when one change gives more than one of them another value (compared by value), as a move does. An edit of one of them in place keeps it. A flip rewrites every gradient and image of the list, so it ends the mode when there are two or more, although their order stays.
- Otherwise undo and redo keep it while the conditions hold. Cancelling a gesture keeps it.

**V91-E2 `gradientOverlay` query.** Null outside the mode, else `{ id, kind, start, end, stops, normal, stopDistance, box }` in page space: `kind` `linear` or `radial`, `start` and `end` the ends of the line, `stops` each stop's `{ offset, color, point }` in order with `point` on the line, `box` the corners of the node's frame. A stop's square is centred `stopDistance` (16) screen pixels from its point along the unit vector `normal`, which is a quarter turn counter-clockwise on the screen from the line's direction: above a line that runs to the right. Since 2026-12-27 ([V-133](viz-v133-angular-diamond-gradients-contract.md), H4) `kind` can be `angular` or `diamond`, each stop has its own `normal`, and `second` is the end of the second axis.

**V91-E3 other queries.** `handles` is null in the mode, and a right click selects nothing, both as in crop mode.

**V91-E4 writes.** A drag writes the whole paint with `setFill`, `setStroke` or `setTextStyle` over the range. So a paint bound to a colour style or variable is detached by a drag (V-39), and several nodes are never written.

## 4. Select tool in the mode

**V91-T1 press.** In the 16 px square of a stop, the nearest one and the later one of two at the same place, starts a stop drag; else within 8 screen pixels of an end (more than the 6 of other handles, to cover its disc), the nearest one and the end before the start at the same place, an end drag. Else a press inside the node's box, or within 8 of the line between the ends, is consumed and does nothing, so a near miss does not end the mode or move the layer. Any other press ends the mode and acts by the usual rules, without the selection's handles for this press. A double-click where a press would not end the mode is consumed. For an angular gradient a press within 8 screen pixels of the ring its stops lie around is consumed too ([V-133](viz-v133-angular-diamond-gradients-contract.md), H5).

**V91-T2 ends.** The grabbed handle keeps its offset from the pointer. The other end stays and G2 gives the new transform; dragging the start of a radial gradient moves start and end together. With Shift the line goes to the nearest 45° direction on the page, from the end that stays, as long as the distance from there to the pointer (its grab offset removed); for the start of a radial gradient Shift does nothing. Pressing or releasing Shift re-applies at the last pointer position. An end may leave the layer. Nothing snaps. What is said here and in T4 of a radial gradient holds for every gradient with a centre: radial, angular and diamond ([V-133](viz-v133-angular-diamond-gradients-contract.md), 2.2).

**V91-T3 stops.** The pointer's movement since the press, projected on the line, moves the stop's offset, clamped to `[0, 1]`. Offsets never decrease in a document (M4-S2), so a stop dragged past others takes its new place in the list; at an equal offset it stays on the side it came from. Every update starts from the stops at the press, so a stop dragged past another and back restores their order. A stop of an angular gradient follows the pointer around the ring instead ([V-133](viz-v133-angular-diamond-gradients-contract.md), H6).

**V91-T4 undo.** As V83-T4: one drag is one step, Escape restores the gradient from before, and a click records no step. A result whose moved ends lie within 1e-9 of the box's larger side (0 counting as 1) from where they were at the press, or whose offset is within 1e-9 of that at the press, restores the paint of the press exactly, its binding included, so a drag out and back records no step in spite of rounding. Moving a radial gradient changes only `e` and `f`. Before the pointer has moved, Shift changes nothing.

**V91-T5 keys.** Enter and Escape end the mode. Delete and Backspace do nothing in it, since they would remove the whole layer while a stop looks chosen. Every other binding acts as usual, cut included, except Tab, which goes to the browser ([V93-K3](viz-v93-select-inner-contract.md)); the arrow keys move the layer, and its gradient with it.

## 5. Host and panel

**V91-U1 overlay (`next-host`).** In the mode the selection outline and handles give way to, from below: a 1 px blue outline of the box on 3 px white, none for a box without width or height, as in V-65; the line and a short stem from it to each stop's square, 2 px blue on 4 px white as in V-65 and V-74, all white below all blue; at each end a white disc of radius 5 with a 2 px blue edge and a white rim; for each stop a 9 px square in the stop's opaque colour with a 2 px white border, a 1 px blue edge and a thin white rim around it, 16 px in all. The later stop is drawn on top. Over a handle the pointer is `move`. Ruler guides take no press, as in crop mode. An angular gradient's ring is drawn with the line and the stems ([V-133](viz-v133-angular-diamond-gradients-contract.md), H7).

**V91-U2 button (`ui`).** The gradient controls get a toggle "Edit on canvas" beside "add stop". It shows when exactly one layer is selected and E1 accepts that gradient; in text edit, for the selected letters. For a caret without a selection it shows disabled, as the other gradient controls do. Only the button of the gradient being edited reads "Done" and ends the mode; another gradient's button moves the mode there. Its accessible name is the text and the gradient's name, as in "Edit on canvas: fill 2". Like the other text fields, it works from text edit, which it ends. It is absent in "Layer overrides" and in the bench aside, whose markup V62-A3 keeps. A text bound to a colour style shows no gradient controls, as today, so no button; binding one in the mode leaves the mode on, and Escape, Enter or a press away ends it.

While the mode is on a range of a text, the family, size, weight, type, colour and gradient fields show and write that range. The formatting buttons, the bullet list and the Style menu show and act on the whole text, as they do outside text edit.

**V91-U3 focus.** When the button that removes a stop has been pressed with a key, the focus goes to the remove button that now has its number, to the last one when there is none, and to "add stop" when only one stop is left, since that stop cannot be removed. In text edit the text edit goes on. A held Enter acts once on these buttons, so it does not run through the stops, and once on "Edit on canvas". After a pointer press the focus returns to the canvas, as before (V-57).

The state, the overlay type and the commands are exported where the crop ones are, and [host-api.md](../host-api.md) lists them. No menu entry and no key binding is added.

## 6. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V91-A01 | G1 to G3: ends and stop points for a wide box, a box with a side of 0, a rotated node in a rotated parent and a flipped text; a dragged end lands at the pointer plus the grab offset, the other end stays, right angles, slants and ellipse proportions stay in the box; an axis under 1 screen pixel is not written, at two zooms, and a radial gradient that short still moves | Unit |
| V91-A02 | E1: entering for a fill, a lower fill, both stroke fields and a text range; every refusal with code and path; every way the mode ends, also during a drag; from and to path edit, text edit (also with a composition) and crop mode; undo and redo inside it; undo and redo of typing before, inside and after the range, and of adding, moving and removing a fill or stroke, end the mode, also when the same offsets or index still hold a gradient; an edit of another fill and the undo of a drag with two fills keep it; a flip and its undo with one and with two gradient fills | Unit |
| V91-A03 | E2 to E4: the overlay's values, `handles`, a bound fill detached by a drag, only the named fill, stroke or letters written; a right click selects nothing | Unit |
| V91-A04 | T1 to T5: the order of the hits, a near miss, a press away selects the layer there; both ends of both kinds, Shift pressed and released; a stop clamped, moved past two others and back, and at equal offsets; Escape; one step per drag and none for a click, an end dragged out and back, or a stop dragged across the line in a rotated node; Delete keeps the layer | Unit |
| V91-A05 | U2, U3: when the button shows, a caret included, its text, the range in the Text section, and the formatting buttons on the whole text; V-62's name test; U1's widths, colours and order | Unit (ui) |
| V91-A06 | In the studio: a rectangle's linear gradient turned by its end so that the canvas pixels follow; a stop dragged; undo of each; Escape; a radial gradient moved; the letters of a text edited; the line readable on a green, a white and a black layer in screenshots that were looked at; stops removed by key with the focus of U3, also in text edit and with Enter held; a handle over a ruler guide is dragged, not the guide | Browser `test:v91-gradient-handles`, headed Chrome and Edge |
| V91-A07 | `pnpm check` and `pnpm build` pass; `test:v85-text-gradient`, `test:v83-image-crop`, `test:v86-multiple-strokes`, `test:v57-canvas-focus`, `test:v38-rulers`, `test:m3-next-host`, `test:m6b-next-host` and `test:m8-next-host` pass | CI; headed |

## 7. Questions (recommended option first)

- **V91-Q1 how it starts.** (a) A button at the gradient's fields: the panel shows the fields of every selected layer all the time, so handles that came by themselves would always cover the layer and take the presses meant for it. (b) Always on for a selected layer with a gradient. Figma shows them while its colour picker is open, which this panel does not have.
- **V91-Q2 where stops are grabbed.** (a) On squares beside the line, so that a stop at 0 or 1 does not lie under an end's handle. (b) On the line.
- **V91-Q3 the centre of a radial gradient.** (a) Moves the whole gradient. (b) Moves the centre only, which also changes the size.
- **V91-Q4 a stop dragged past another.** (a) Changes places with it. (b) Stops there.
- **V91-Q5 a press on the layer beside the handles.** (a) Does nothing. (b) Ends the mode.

## 8. Limits and backlog

- Adding, removing and recolouring stops stay in the panel, as does the spread. The two radii of a radial gradient cannot be changed apart from each other; a third handle would do that.
- The panel's angle is measured in the unit box, as before, so in a layer that is not square it differs from the line's angle on the screen, and typing an angle places the line afresh.
- Not for several layers at once, nor for a layer inside an instance.
- Adding the last possible stop (the 16th) by key still loses the focus, since that button is then disabled.
- At an equal offset only the later stop can be grabbed; it can be moved away to reach the other.
- Ending the mode does not bring a selection of letters back; to edit the same letters again, select them again. When the text then has several paints, its gradient controls go away, and with them the focus, if "Done" was pressed with a key.
- In a layer with a side of 0, as a horizontal line's stroke, the gradient is stored against a side of 1, so giving that side a size later stretches the gradient, which must then be placed again.

## 9. Documents and pull request

One pull request holds this contract and the implementation. It adds the V-91 row to the track, the editing on the canvas to [requirements.md](../requirements.md) and the mode to `host-api.md`, and points here from V83-E3 (crop mode also ends when this mode starts), M6b 7.3 (`enterGradientEdit` commits a composition first) and the limits of V-85.

## 10. Record

- Contract review r1 (2026-12-24, independent reviewer): NOT READY, one blocking finding (after an undo of typing the mode could write other letters), eleven should-fix and eight nits, all applied in r2.
- Contract review r2 (2026-12-24): READY WITH FOLLOW-UPS, four should-fix and four nits, applied, but for the tolerance far from the origin (a spurious undo step in a layer of size 1 near coordinate 1e7), which is accepted.
- Implementation review (2026-12-24, independent reviewer): READY WITH FOLLOW-UPS, no defect against the contract; four should-fix (three rules without a test that fails, the state of A07 in the record) and nine nits, applied, but for the comparison of paints in the panel by their text, which holds since the model writes their keys in one order. The reach of a stop became its whole square.
- Main PC (2026-12-24): 132 of 132 headed at 8f3dd448, [record](../evidence/v91/record.md).
