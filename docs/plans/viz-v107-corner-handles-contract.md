# V-107 contract: round corners by dragging handles on the canvas

Status: ADOPTED 2026-12-25 (reviews in section 8). Full tier (a query, a select-tool gesture, user-visible behaviour). Visualization-track item [V-107](d9-visualization-track.md#status-index). The coordinator picked it from the ranked inventory under the user's request of 2026-12-24 to keep going overnight; the questions in section 6 take the recommended option (추천안 자동 채택 2026-12-25).

The corner radii of a rectangle, frame or component can be set only in the panel's fields. This item puts a handle inside each corner of the selected layer, as Figma does. The document format, the commands, the scene contract, the renderer and every threshold stay as they are.

## 1. What a user can do

- Select one rectangle, frame or component with the select tool. A small round handle shows inside each of its corners.
- **Drag a handle** toward the middle to round all four corners, and back to make them square again. The radius is a whole number of page units, or the limit where the drag stops at one.
- **Hold Alt** to change only the corner of the dragged handle.
- Escape during the drag restores the radii. One drag is one undo step.
- A click on a handle, with less than 4 pixels of movement, acts as if the handle were not there.

## 2. The handles (`editor-core`)

**V107-H1 when.** The handles exist when the tool is `select`, the selection is exactly one node of type `rectangle`, `frame` or `symbol`, neither that node nor a layer around it is locked (a hidden one has them, as it has resize handles), both sides of its frame are at least 64 screen pixels (`side × zoom`), and none of path edit, text edit, crop and gradient edit mode is on. Otherwise there are none. An instance has none (its radii are its component's).

**V107-H2 where.** `r` is the corner's drawn radius, that is the stored radii as the projector limits them to the box (`clampedRadii`). The handle of a corner lies inside the box on the corner's diagonal, `d = min(max(r, i), min(width, height) − i)` from both sides that meet there, with `i = 16 / zoom`. So a square corner's handle is 16 screen pixels in, a round corner's handle is at the centre of its arc, the handles of a fully rounded layer meet, and the handle of a corner as large as the box stays 16 pixels from the far sides. The node's placement (rotation, parents) maps the box to the page.

**V107-H3 `cornerHandles` query.** Null without handles, else `{ id, points, radii, max }`: `points` the four handles in page space in the order of `cornerRadii` (top-left, top-right, bottom-right, bottom-left), `radii` the drawn radii, `max` half the shorter side, which is the limit of a drag of all four corners (one drawn radius can be larger beside a smaller one). It changes nothing and raises no event. The `handles` query is unchanged.

## 3. Select tool

**V107-T1 press.** After the resize handles and before the rotate zones, the deep key (V-93), and everything inside the box (V-27, V-95), a press within 8 screen pixels of a corner handle starts a corner drag: the nearest handle, and of handles at one place the one whose corner the pointer is toward, seen from the handle (the largest movement along the corner's diagonal outward), and exactly on the handle the corner with the larger drawn radius. So where the handle of a corner as large as a square box lies on the opposite corner's handle, a press on the near side of it takes the large corner. Every handle is at least 16 pixels from every side (H2), so a point within its reach is never within the 6 pixel reach of a resize handle, and it is inside the box, where edges and rotate zones do not reach.

**V107-T2 drag.** Nothing changes before the pointer is 4 screen pixels from the press, as in V95-D1; from then on the movement since the press counts. In the box's own axes it is projected on the corner's diagonal: `t = (dx · sx + dy · sy) / 2`, where `sx` and `sy` point from the corner into the box, so the handle follows a pointer that moves along the diagonal. The new radius is `r₀ + t` rounded to a whole number, with `r₀` the corner's drawn radius at the press.

- Without Alt all four radii become that value, limited to `[0, max]`. So a corner drawn larger than `max` beside smaller ones comes down to `max` with the others.
- With Alt only the dragged corner changes, limited to 0 and to where its arc meets the drawn arcs of its two neighbours (`min(width − r of the corner across, height − r of the corner along the side)`, and never under `r₀`, which rounding can leave a hair above that). The other corners are written with their drawn radii, which are their stored ones unless the projector was limiting them, so the result is drawn as it is stored and the handle keeps following the pointer, until it is 16 pixels from the far sides (H2).
- Pressing or releasing Alt re-applies at the last pointer position. Nothing snaps and Shift does nothing.

**V107-T3 write.** Each update replaces the gesture's content with one `setStyle { ids: [id], style: { cornerRadii } }`, the command of the panel's fields, so what that command does to a bound radius variable holds here too. While `|t| < 0.5` or the new radius equals `r₀` (to within 1e-9 of it, since a limit and a limited radius can differ by rounding), the document of the press is restored, the other corners and a radius that is not whole included, so a drag out and back records no step.

**V107-T4 release.** A release before the pointer has been 4 screen pixels away cancels the gesture and replays the press without corner handles, with a release at the same point, as a click on an edge does (V-29): it selects, enters or clears as before, so an unsteady click on a layer under a handle still selects it (V95-D4). Otherwise the drag is one undo step, or none when nothing changed. Escape cancels it.

## 4. Host (`next-host`)

**V107-U1 overlay.** For each point of the query, above the selection outline and its handles: a white disc of radius 5.5 below a white disc of radius 4 with a 1.5 px blue edge, so it reads on any colour (V-65). Each has `data-testid="corner-handle"`, `data-corner` (0 to 3) and `data-radius`.

**V107-U2 cursor.** While no button is held, the pointer within 8 pixels of a corner handle, where no resize handle is hit, is `pointer` (`data-cursor="corner"` on the canvas host).

The query's type is exported where `GradientOverlay` is, and [host-api.md](../host-api.md) lists the query. No command, menu entry or key binding is added.

## 5. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V107-A01 | H1 to H3: the query's values for a square and a rounded rectangle, a frame, a component, radii above the limit, one radius above `max`, a rotated node in a rotated parent, and at two zooms; a side of exactly 64 pixels; null for two nodes, an ellipse, an instance, a locked node, a side under 64 pixels, another tool, and gradient edit, crop and text edit mode (path edit mode selects a path, which has none) | Unit |
| V107-A02 | T1: a press on a handle starts no move, also over a child of a selected frame (V-95) and with the deep key; a resize handle and the rotate zone keep working; the reach of 8 pixels; of two handles in reach the nearer one; handles at one place pick by the side of the pointer | Unit |
| V107-A03 | T2, T3: all corners follow the drag, in a rotated node in a rotated parent too, and on a component; the 4 pixels; rounding; the limits 0 and `max`; Alt changes one corner, pressed and released during the drag, up to its neighbours' arcs, and from stored radii above the limit; a corner as large as the box is dragged back by its handle; an Alt-drag outward at the limit records no step, also from radii the projector limits to fractions; a drag out and back from radii that are not whole or above `max`; a frame dragged back to 0 drops its field; a drag out and back and a click record no step; one step per drag; Escape | Unit |
| V107-A04 | T4: a click on a handle over a child of a selected frame selects the child, also when the pointer slips 3 pixels and with Shift or the deep key as beside the handle; on a rectangle it keeps the selection | Unit |
| V107-A05 | In the studio: the handles show on a selected rectangle and frame and not on a small one; a mouse drag rounds the corners so that the canvas pixel at the corner changes; Alt-drag changes one corner; undo; the cursor over a handle; a drag from a frame's layer away from the handles still moves the frame (V-95); a screenshot that was looked at | Browser `test:v107-corner-handles`, headed Chrome and Edge |
| V107-A06 | `pnpm check` and `pnpm build` pass; `test:v95-drag-inside-selected`, `test:v87-frame-corners`, `test:v91-gradient-handles`, `test:m2-next-host` and `test:m8-next-host` pass | CI; headed |

## 6. Questions (recommended option first)

- **V107-Q1 which corners a drag changes.** (a) All four, and one with Alt, as Figma. (b) Only the dragged one.
- **V107-Q2 when the handles show.** (a) Whenever one such layer is selected and at least 64 pixels on both sides, as Figma shows them without a mode. (b) Behind a panel button, as V-91's gradient handles.
- **V107-Q3 the values.** (a) Whole page units, as a drag in Figma gives. (b) Fractions.
- **V107-Q4 a click on a handle.** (a) Acts on what lies under it, so a handle never hides a layer from a click. (b) Does nothing.

## 7. Limits and backlog

- No label with the radius during the drag; the panel's fields show it.
- One layer at a time, and not for instances, polygons, stars or paths.
- Without Alt a corner larger than half the shorter side comes down to it on the first step of a drag; with Alt it keeps its size.
- Without Alt, a drag outward from a layer whose dragged corner is already at half the shorter side changes nothing, also when the other corners are smaller; a step inward brings all four to the new value.
- With Alt the other corners can be written with fractions, when the projector was limiting them.
- Where the handle of a large corner lies on the opposite corner's handle, each is taken from its own side of that place only. Once the two handles have passed each other, the nearer one is taken, which is then the one on the other side.
- The first 4 pixels of a drag change nothing, and the radius then starts from the movement since the press.
- A layer under 64 screen pixels gets its handles after zooming in.
- At a high zoom the whole-number steps are several pixels wide.

## 8. Record

- As V-95 and the items after it, the contract and the implementation are in one pull request and were reviewed together, by the coordinator's process for the overnight work (a deviation from the Full tier's review before implementation).
- Review r1 (2026-12-25, independent reviewer): NOT READY. Two blocking findings: an Alt-drag from stored radii above the limit wrote a radius that was then drawn smaller, and a drag out and back from a radius that is not whole or above `max` changed it. Both fixed in T2 and T3 (the Alt limit by the neighbours' arcs, the drawn radii of the others, no change under half a unit). Five should-fix (the meaning of `max`, an unsteady click, tests for a rotated parent and for the nearer of two handles, this record) and six nits, applied.
- Review r2 (2026-12-25, independent reviewer): NOT READY. Two blocking findings, both from the new Alt limit: the handle of a corner as large as the box lay on the resize handles of the far sides, and a limit a hair under 0 was refused by the command. Fixed in H2 (16 pixels from the far sides) and T2 (the limit is never under `r₀`), which also removes a step without a visible change at the limit. Tests for the three cases added; three nits applied to sections 1 and 7.
- Review r3 (2026-12-25, independent reviewer): READY WITH FOLLOW-UPS, no blocking finding; a fuzz of 12,000 drags found no refused command, no handle within 16 pixels of a side and no radius drawn other than stored. Two should-fix applied (a step without a visible change when a limit differs from the radius by rounding, and its test); five nits applied (an exact tie takes the larger corner, two limits in section 7, a test title, the wording of T2).
- Cloud (2026-12-25, c02168a7): `pnpm run test:unit` 383 files and 8420 tests, lint, typecheck and `pnpm build` pass; headless on SwiftShader `test:v107-corner-handles` 2/2 with both screenshots looked at.
- Main PC (2026-12-25 05:22 to 05:27 KST, c02168a7, WASM present): 84 of 84 headed in one round, in Chrome and in Edge each `test:v107-corner-handles` 2/2, `test:v95-drag-inside-selected` 2/2, `test:v87-frame-corners` 8/8, `test:v91-gradient-handles` 4/4, `test:v47-drag-modifiers` 2/2, `test:m8-next-host` 18/18, `test:m2-next-host` 6/6. The run was reported by the PC thread through the coordinator. It ran before the branch was synced with main 4d27152f (V-102 to V-106), a merge with conflicts only in the track table and `host-api.md`; after the sync the unit suite and the checks of the pull request ran again, the headed suites did not.
