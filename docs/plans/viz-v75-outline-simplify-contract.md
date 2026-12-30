# V-75 contract: outline strokes and simplify paths

Amended 2026-12-30 by [V-168](viz-v168-arrowheads-contract.md): "Outline stroke" of a path's stroke holds the arrowheads it shows (V75-O2; V168-E5).

Amended 2026-12-30 by [V-167](viz-v167-stroke-sides-contract.md): a stroke with a width for each side is outlined as its band, and has a width when one of its sides does (V75-O1, O4; V167-E6).

Status: ADOPTED 2026-12-24 (r3), Full tier (two public commands, a default shortcut, error codes and user-visible behaviour). Visualization-track item [V-75](d9-visualization-track.md#status-index), from the deferred part of the feature inventory. The user asked on 2026-12-24 for new work to keep starting with the recommended options ("추천사항으로 진행"), so the choices in section 7 take option (a) (추천안 자동 채택 2026-12-24).

Amended 2026-12-24 by [V-88](viz-v88-effect-styles-contract.md): an effect style's binding goes with the effects to the layer that keeps them.

Amended 2026-12-28 by [V-147](viz-v147-variables-sizes-text-contract.md), unit U2: a `visible` binding moves with `opacity` to the node that takes the layer's place (O5b).

Neither command changes the document format, the scene contract, the renderer or the kernel. Both write ordinary `path` nodes.

## 1. What the user can do

- **Outline stroke** turns a stroke into a filled shape. The drawing looks the same (section 8 names the exceptions), and the outline can then be edited point by point, given a gradient fill, or combined with other shapes.
- **Simplify** removes points a path does not need, such as those of a traced or imported drawing, while the path stays within one screen pixel of what it was.

Both are in the right-click menu and in a new "Path" section of the property panel. Outline stroke also has the shortcut Ctrl+Alt+O (Figma's on Windows).

## 2. `outlineStrokes { ids }`

**V75-O1 targets.** The targets are the listed nodes and all their descendants that are a `rectangle`, `ellipse`, `line`, `path` or `custom` node with a stroke of width above 0. The first child of a mask group is left out, because its stroke is not drawn. Frame, symbol, set and instance borders are not targets, and nothing inside an instance is reached; the source symbol's layers are, when listed or below a listed node. A target whose stroke covers nothing (a butt-capped point, or a custom node without a path) is skipped.

Checks, in order: `/ids` (a non-empty list without repeats, `editor.invalid-command`), `editor.unknown-node`, then `editor.no-stroke` when no target remains. A listed descendant of a listed node is ignored, and nodes of any page are accepted, as in `booleanNodes`. Inside a gesture the command follows `booleanNodes` too. Hidden and locked nodes are converted like any other (V31-E4) and stay hidden or locked.

**V75-O2 region.** The outline covers the region the renderer draws for the stroke: the [B2 stroke contract](p3-b2-stroke-contract.md)'s ST-S1 to ST-S10 on the path that E24's dash rules give, with the joins, caps and miter rule of the stroke. A line with arrowheads takes the outline `lineContent` draws, heads included. The region is node-local; curves are offset within `τ = min(0.02, D / 10,000, w / 100)` page units, `D` being the diagonal of the stroked bounds and `w` the stroke width. Every boundary point of the result is within `2τ + 10⁻⁶ · D` of the exact region's boundary, and the reverse. A round arc is a cubic approximation held to the same `τ`. A handle closer to its end point than 10⁻¹² of the segment's longest leg counts as lying on it, so it gives no direction of its own.

Two neighbouring segments whose directions differ by an angle `α` with `α · w / 2 ≤ τ` meet without a join, so rounding in stored points makes no tiny join shapes.

**V75-O3 clean result.** The outline has no overlapping pieces: the pieces are combined with the E41 boolean engine under `union`, then pieces of one curve that the engine cut are joined again where that gives the same curve, and straight runs become one line. The result has fill rule `nonzero`, counters wind against outer contours. A subpath, or a dash, is combined on its own first; those results are combined with each other only when their boxes touch and they stay within the engine's 4,096 segments, and otherwise stay separate contours, which draw the same.

The engine takes a limited number of segments at once and can refuse a set. The pieces of a subpath are therefore combined in halves, and halves that cannot be combined, or whose combination fails a check of its inside and outside against the pieces at sample points, stay separate contours. They all wind the same way, so `nonzero` still draws the right region, with some contours overlapping; the renderer draws overlaps (E39-K5). Only a positioned stroke (O9) needs one more boolean step, and the command fails with `editor.outline-failed` when that step does.

More than 4,096 dashes on a target, more than 131,072 segments in the pieces of a target before they are combined, or more than 65,536 result segments in one command, is `editor.outline-too-large`. A failure changes nothing.

**V75-O4 a shape without a drawing fill** (`fillDraws`) is replaced by one new `path` node in its place. It keeps the name, constraints, rotation, opacity, visibility, lock, blend mode and effects, and its page placement. Its only fill is the stroke's paint; a gradient is remapped so that every pixel keeps its colour, with an axis of size 0 counted as 1, as the projector does (`composePaint`). It has no stroke. Fills of the old shape that do not draw are dropped. Its export settings go to the path since [V-165](viz-v165-export-settings-contract.md) (C2), and its ratio lock since 2026-12-30 ([V-166](viz-v166-aspect-lock-contract.md), C2).

**V75-O5 a shape with a drawing fill** becomes a group in its place, holding the shape without its stroke and, above it, the outline path of O4. The shape keeps its ID, name, type, fills and corner radii, so it stays a rectangle or ellipse. The group is new and takes over the name, constraints, rotation, opacity, visibility, lock, blend mode (`normal` becomes `passThrough`) and effects, since those apply to fill and stroke together. Both children have `start` constraints, no layout sizing, rotation 0, opacity 1, no effects, blend mode `normal`, and are visible and unlocked; the outline path is named after the shape with " stroke" added. The group takes the export settings, and neither child has any ([V-165](viz-v165-export-settings-contract.md), C2). The group takes the ratio lock too; the shape keeps its own and the outline path has none (since 2026-12-30, [V-166](viz-v166-aspect-lock-contract.md), C2). The group has the shape's rotation, so a shadow keeps its direction.

**V75-O5b bindings.** `stroke` becomes `fill` on the outline when the paint is unchanged by the remap (a colour always is), `opacity` moves to the node that takes the opacity (O4's path, O5's group), and `strokeWidth` is dropped. `fill` and `cornerRadius` stay on the shape of O5 and are dropped in O4.

**V75-O6 result.** One undo step for the whole command. IDs are drawn target by target in paint order, the group before its path. The command returns, and selects, the listed IDs with every replaced node's ID exchanged for its replacement's (the path or the group); a listed container stays selected and an ignored descendant is left out. Undo restores the old selection (as E41-B3). Every check runs with placeholder IDs first, so a failure draws no ID (M2 S8). Structural limits such as clip, tree and isolation depth are checked as for `groupNodes`.

**V75-O7 instances.** Instances follow their source, as after any edit. In the same transaction the overrides an instance holds on a converted layer move with what they change: `opacity`, `visible` and `effects` to the node that took them over (O4's path, O5's group); a `stroke` override becomes a `fills` override on the outline that holds its paint, remapped as in O4, or an empty list when it was `null` or had width 0; `fills` stays on the shape of O5 and is dropped in O4.

**V75-O8 auto layout.** Auto layout places a layer by its frame, and a converted layer is larger by the stroke width. Its siblings therefore move apart and a hugging parent grows. A `fill` or `hug` sizing of the shape is not carried over; the converted layer has a fixed size, and it keeps its index among its siblings (V48-E1). An absolute child (V78-S2) stays absolute and its siblings do not move. Size limits (V78-S3) are not carried over either, because a maximum would squeeze the larger layer. In a parent of fixed size, siblings with `fill` sizing shrink instead.

**V75-O9 stroke position.** A stroke inside or outside the edge (V-71) becomes G1's region: the stroke at twice the document's width `w`, cut by, or cut out of, the shape's fill. The position counts where it takes effect (V71-S3), so an open path or a line is outlined centred. V-71's unit U3 passes the document's `align` and holds the command test.

## 3. `simplifyPaths { ids, tolerance }`

**V75-S1 targets.** The listed `path` nodes and the `path` descendants of listed containers, mask sources included. Checks, in order: `/ids` as in O1, `/tolerance` (`editor.invalid-command`, finite and above 0, page units), `editor.unknown-node`, `editor.not-a-path` when there is no path. Rectangles, ellipses, lines and custom nodes are ignored.

**V75-S2 method.** Points are only removed. A kept point stays where it is, and a segment between two points that were neighbours before is copied. Their stored values are bit-equal when the path's box is unchanged; otherwise M3 section 3.1 rewrites every coordinate with its placement bound. A run of segments between two kept points is replaced by one segment:

- one line, when the run holds only lines (or curves that are straight) and stays within the tolerance of it;
- else one cubic, fitted by least squares with the path's own directions at the two kept points, so a smooth point stays smooth.

A replacement is allowed when the run and the new segment are within 0.9 of the tolerance of each other, measured both ways at at least 16 sample points per segment (the margin covers what lies between samples), and the new cubic turns by at most 135°, so a circle keeps at least three points. Among the runs S6 examines in a pass, the subpath gets the fewest segments, and among those the least error.

**V75-S3 corners.** A point is a corner when the path's direction turns by more than 30° across it, judged twice: by the path's own directions on both sides of the point, and between the points of the path that lie four tolerances before and after it (or the subpath's ends) and by its own tangents where a neighbouring segment is longer than that. The second test must hold at that distance and at each of six successive halves of it. Corners, the ends of an open subpath and the first point of a closed one are always kept. Jitter below about half the tolerance therefore does not count as corners while the path's own bends are wider than the tolerance, and neither do the points of a smooth curve that is small against the tolerance.

**V75-S4 what stays.** The number of subpaths, their order, open or closed, the fill rule, the stroke, the fills and the node's ID stay. A closed subpath keeps at least 3 points, or 2 when one of its segments is a curve. A subpath that would not lose a point is untouched. The frame is refitted as in every path edit (M3 section 3.1), which leaves an unchanged box alone.

**V75-S5 result.** One undo step; the selection stays, and the command returns the IDs of the paths it changed. When no point can go, it returns `ids: []` and records no step and no event, and a point selection stays. It is a relative command (M2 S1), because each repeat measures from the current shape. In path editing the mode stays and a change clears the point selection.

**V75-S6 limit.** A run is searched forward until eight longer runs in a row have failed, and holds at most 32 segments, so the work grows about linearly with the path. When a path of more than 32 segments lost points, the search runs again over the points left, until no more go; every run is still measured against the original path. The result can therefore have more points than the least possible.

## 4. Shortcuts, menu and panel

**V75-K1.** Two keymap actions: `outlineStroke`, bound by default to `Mod+Alt+O`, and `simplify`, unbound. Both act on the selection; with nothing selected they are consumed no-ops. `simplify` uses a tolerance of 1 screen pixel, `1 / zoom`. A key repeat of either is consumed without acting.

**V75-U1 menu.** After the flip items the right-click menu has a group "Outline stroke" (`context-outline-stroke`) and "Simplify path" (`context-simplify`). Each is shown only when the selection holds, at any depth, a layer of a type O1 or S1 takes (with a stroke of width above 0 for the first). A stroke that covers nothing is found only by the command, whose refusal then shows.

**V75-U2 panel.** A "Path" section shows under the same condition. It has the number of points when the selection holds a path (`path-points`, "42 points", the M3-P1 anchors of the paths S1 would take, so a closing point counts once), and the buttons "Outline stroke" (`path-outline`) and "Simplify" (`path-simplify`), each present when it has a target. A click of Simplify that changes nothing shows "No points to remove at this zoom" (`path-note`, `role="status"`) until the selection or the document changes. Refusals show in `property-refusal` with a sentence, not a code; a refused shortcut shows nothing, as for the other shortcuts.

## 5. Out of scope

Outlines of text (there is no glyph outline source), of frame and instance borders, a strength slider for Simplify, smoothing (moving points), and removing overlaps inside a path.

## 6. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V75-A01 | O2: for lines, polygons, curves with inflections, tight bends (radius below `w / 2`), cusps, loops, closed and open paths, repeated points, every cap and join, miter limits, dashes with a phase and across a closed seam: at 2,000 seeded points per shape further than the O2 bound from the boundary, inside or outside equals an independent test of the exact region (nearest-point and join geometry on a dense polyline), with points placed in every dash, cap and hole. The same for 300 seeded random paths | Unit |
| V75-A02 | O3: a 100 × 60 rectangle with a miter join gives two contours of four points, a butt line one of four, a circle of 100 with width 4 two contours with at most 8 points each; no two contours of a clean result cross; the fallback draws the same region; every limit and failure of O3; 4,096 dashes on a curve and a 2,000-segment scribble each take under 5 s on the CI machine | Unit |
| V75-A03 | O2: the dash split equals `renderer-core`'s `expandDash` on lines and curves within 10⁻⁶ of the length; the arrowhead outline equals `lineContent`'s region | Unit |
| V75-A04 | O1, O4 to O8: check order, both result forms, gradient (also on a horizontal line), every binding key, a rotated shape with a shadow, hidden and locked, nested groups, mask source, symbol source with an instance and an override of each field, two outlined siblings in auto layout with a hidden one between them, a rotated shape in a stretched instance, IDs drawn only on success, selection, undo and redo | Unit |
| V75-A05 | O9: both positions against G1's region for a square, a ring with a hole and a star | Unit |
| V75-A06 | S2 to S6: kept points and segments bit-equal with an unchanged box and within M3 section 3.1's bound otherwise, error within the tolerance by an independent dense check, corners kept, a 100-unit circle of 64 points to at most 8, a line of 50 points with jitter 0.2 and one with 0.5 to one segment (all at tolerance 1), a 200 × 120 rectangle with radius 20 unchanged at 0.5, the result equal to an exhaustive search on paths of at most eight segments, a changed and an unchanged box, open and closed subpaths, minimum points, no step without a change, 300 seeded random paths, and 10,000 points (three shapes: lines, curves, close points at a wide tolerance) each in at most 6 times the time of a fixed work timed beside it (median of five rounds), about 2 s in the cloud container (method changed 2026-12-27, V75-Q6; before: under 2 s on the CI machine) | Unit |
| V75-A07 | K1, U1, U2: chord (also with a Korean layout), repeat, empty selection, tolerance from the zoom, menu and panel models, note and refusal texts | Unit |
| V75-A08 | In the studio: outlining a stroked rectangle, a dashed curve and an arrow by menu, key and panel, and a rotated shape with a translucent fill, opacity 0.5 and a drop shadow, all at 100% zoom, leaves the drawn canvas within 24/255 per channel on every pixel except those within 1 px of an edge, one undo restores the document; simplifying a pencil path lowers its point count and one undo restores it | `pnpm test:v75-outline-simplify`, headed Chrome and Edge on the main PC |
| V75-A09 | `test:m2-next-host` (with the new chord) and `test:m8-next-host` pass | Headed, main PC |

## 7. Choices (recommended option first)

- **V75-Q1 a shape with fill and stroke.** (a) A group with the shape and the outline, so nothing is lost and opacity and shadows still apply once. (b) Two loose layers, which changes how opacity and auto layout treat them. (c) Only the outline, dropping the fill.
- **V75-Q2 where the outline is computed.** (a) In `editor-core`, synchronously, on the E41 engine, as booleans are. (b) In the WASM kernel, whose output is a triangle mesh, not curves, and which the editor cannot call synchronously.
- **V75-Q3 how much Simplify removes.** (a) One fixed strength, 1 screen pixel at the current zoom, so the result looks the same where the user is looking; zooming out simplifies more. (b) A slider, which can come later over the same command.
- **V75-Q4 how Simplify works.** (a) Only remove points. (b) Refit the whole path with new points, which moves points the user placed.
- **V75-Q5 shortcut.** (a) Ctrl+Alt+O for Outline stroke, none for Simplify. (b) None for either.
- **V75-Q6 how A06 times 10,000 points (2026-12-27, item V-132, 추천안 자동 채택 under the user's standing rule; reviewed before the test is changed).** The test failed in 4 of 85 CI attempts on 2026-12-25 and 26, at 2.07 to 2.29 s. Simplify did not get slower: its search is unchanged since #642, and so are the CI times. The CI machines differ in speed by about two times, whether from the processor or from load, so the best of three runs in a row does not help, and on the slow ones the unchanged code sits at the bound. The numbers are in [the A06 record](../evidence/v75/a06-simplify-time.md).
  - (a) Time a fixed work beside Simplify and judge the ratio. One **work** goes 1,500 times over the 40 segments of `randomPath(random(5), 40, false)`: each time it evaluates a segment at 17 even parameters into a new array of points and sums the lengths and the absolute angles of the 16 chords; the sum is checked to be finite, so the engine cannot drop the work. It uses the test's own `evaluate` and no Simplify code, and creates many small points as Simplify does. The count is fixed; it is not repeated until some time has passed. For each of the three shapes the test makes five rounds, each the work and then Simplify, with no round before them, and requires the **median of the five ratios** `Simplify / work` to be at most **6**. The median, its range and all raw times are logged on every run. The check holds in CI and everywhere else. The existing check that lines and curves leave fewer than 200 parts stays for both, outside the timed part. The two tests get a time limit of 120 s, and their titles name the ratio instead of 2 s.
  - (b) Raise the bound, to 4 s for example. On a fast CI machine a slowdown of four times would then pass.
  - (c) Only log in CI and hold 2 s in the cloud container, as V34-A08 does. CI would no longer notice a slowdown.
  - (d) Use the thread's processor time instead of the clock. It leaves out waiting, but does not correct for a slower or shared processor.
  - (e) Count the runs the search tries. It is exact, but blind to the cost of one run and to the corner search.
  - V34-Q8 turned a calibration loop down, because it needs a new bound and a plain loop does not feel memory pressure as the command does. Both points apply here. The first draft of (a) used the test's distance check, which creates few objects: its ratio for the curves was 3.4 to 4.1 in the cloud and up to 6.5 in Windows CI. With the work above the ratio agrees on both, so the new bound is set from both.
  - What (a) changes: no bound in clock time is left. The median ratio of the curves, the slowest shape, was 2.6 to 4.0 in every run so far, so the check fails when the curves cost about 1.5 to 2.3 times as much as today, on a fast, a slow or a loaded machine; a smaller slowdown shows only in the log. Before, that was about 2.3 times on the fastest CI machines and less than 1 on the slowest. The other two shapes, at 0.7 to 1.3, fail only from about 4.6 to 8 times, as before roughly. A false failure needs three of five rounds above 6; the highest single round so far was 5.0. The rounds follow one another, so one long burst that hits Simplify and not the work could still do it. A change of `evaluate`, `controls`, `random` or `randomPath`, or a new Node version, can move the ratio and asks for a new look at the bound.
  - Acceptance of the change to the test: (1) in the cloud, three runs of the whole unit suite and three of the file alone pass; (2) in the cloud, beside 8 busy, allocating processes on the 4 cores, it passes three times, with the curves above 2 s of clock time in at least one round; (3) in the cloud, with a wait that makes each timed `simplifySegments` call 3 times as long (not committed), the curves fail in three of three runs, and the middle median is within 25% of 3 times the middle median of (1)'s runs alone; (4) on Windows CI, at least one run in which the lowest clock time of the curves is above 2 s, so that the old check would fail, has a median of at most 4.5 (met before this text was fixed, by the two loaded jobs in the record), and the pull request's own run passes. The middle median of the curves over the runs of (1) and (2) is at most 4.5; if it is higher, the bound of 6 is looked at again before the merge.

## 8. Known limits

- Edges are redrawn from a fill instead of a stroke, so pixels along an edge can differ slightly in antialiasing.
- An outline scales with its box, as any shape, while a stroke keeps its width. A later resize therefore changes its thickness, and an instance whose size differs from its source's shows the changed thickness at once. Under a non-uniform resize the outline of a rotated shape also skews, as a path does, while the rectangle or ellipse of O5 does not, so the two can separate.
- An instance that overrides a stroke's width, dash, cap or join shows the source's outline in the overriding colour. In O4 a fill that only an instance added is lost.
- Swapping variants carries overrides by layer name, so between a variant that was outlined and one that was not, a colour override can land on the wrong paint or be dropped. Outline all variants together to avoid it.
- In auto layout the converted layer takes more room (O8).
- A stroke width variable, a gradient colour style on a stroke, and the dash pattern are no longer editable as such.
- A curve with many tight bends gives an outline with many points; Simplify reduces them.
- Simplify measures the path itself. A wide stroke's joins can move by more than the tolerance, and dashes can shift along a path whose length changed.
- At a zoom above 50 the curve tolerance of an outline can pass one screen pixel.
- A very large stroke takes seconds, during which the editor does not respond: about 8 s for 10,000 lines that cross each other and 10 s for 2,000 such curves in the cloud container (single runs, not a benchmark).
- Zooming out far does not always lower the point count further. When the bends of a jittery path are smaller than the tolerance, some jitter counts as corners again: a 60 × 32 path of 900 points went to 2 segments at tolerance 32 and to 44 at 64. The result stays within the tolerance.
- The outline of a large stroke that crosses itself very often (hundreds of crossings) keeps some overlapping contours (O3). It draws the same, but its points are not a clean single edge.

## 9. Work and documents

One pull request: this contract, the track row, the [M2 contract](mvp-m2-interaction-contract.md) (section 7), [`requirements.md`](../requirements.md), [`host-api.md`](../host-api.md), then `editor-core` (region, commands, actions), `ui` (menu, panel) and the tests.

## 10. Record

- Contract review r1, 2026-12-24: NOT READY, four blocking (rotated shadows, instance overrides, resized instances, stored values after a box change), 14 should-fix and seven nits. Applied in r2.
- Contract review r2, 2026-12-24: READY WITH FOLLOW-UPS, no blocking finding, five should-fix and eight nits, all applied in r3 before implementation.
- Implementation notes, 2026-12-24 (for the evidence review). (1) O2's `τ` was loosened from `min(0.01, D / 100,000, w / 100)`: with the tighter value the pieces of ordinary curves had too many segments for the engine. (2) O3's fallback changed from "all pieces of the subpath, at most 100" to halves that stay separate, which keeps the result clean wherever the engine works and removes the failure for centred strokes. (3) S6 replaced one pass with runs of 512 by repeated passes with runs of 32, for A06's time limit.
- Cloud smoke run, 2026-12-24: `test:v75-outline-simplify` 5/5 in headless Chromium on SwiftShader, no pixel away from an edge changed by more than 24/255. The headed runs of A08 and A09 are not done yet.
- Correction to note (1), 2026-12-24: the looser `τ` is a relaxed threshold, not only a detail, because A01's bound is written in terms of it. The Primary accepted it (추천안 자동 채택); at 0.02 units it is below one screen pixel up to zoom 50 (section 8).
- Evidence review r1, 2026-12-24: NOT READY. One blocking finding: a curve with an exact cusp at round coordinates froze the editor for up to 40 s, because rounding noise next to the cusp was read as curvature. The direction and curvature there now come from the derivative with the cusp's root divided out; the four reported curves take under 0.1 s and give one contour. Also changed: S3 (a point also needs a corner of its own, so zooming out no longer stops Simplify), linear corner search, an early limit on the pieces (O3), the test oracle at handles that lie on their end point, and tests for the limits and for a refusal by the tree depth.
- Evidence review r2, 2026-12-24: NOT READY. One blocking finding: a curve whose last handle lies on its end point got a round disk there at coordinates that round, because a root of the speed beside the end counted as a cusp. Such an end is now known from the control points. Also changed: the limit on pieces stops the work inside a subpath, S3 judges a corner at seven distances so that jitter no longer counts as corners at a wide tolerance, and tests with coordinates that round.
- Evidence review r3, 2026-12-24: READY WITH FOLLOW-UPS. Applied: a tiny sideways handle beside an end no longer gives a round disk, a real cusp close to an end keeps its disk, and S3 and section 8 state when jitter counts as corners again.
- Main PC run, 2026-12-24, at `d66d2275` (fresh clone, headed): Chrome and Edge each `test:v75-outline-simplify` 5/5, `test:m2-next-host` 6/6 and `test:m8-next-host` 18/18, 58 of 58 in all. A08 and A09 PASS.
- Merged as #642. V-71 U3 (#644) merges after it and passes the document's stroke position to the outline (O9).
- V75-Q6 (item V-132, 2026-12-27), the amendment before the test was changed. r1 at 48daed0: NOT READY, the bound came from the cloud only; the ratio was then measured on Windows CI, and the work, the statistic and the bound were changed. r2 at 0d12b7d: NOT READY, no Windows run in which the old test fails; two loaded jobs added. r3 at 328b2f4: READY, nits applied.
- V75-Q6, the test at 62ad2fd: all four checks met ([record](../evidence/v75/a06-simplify-time.md#acceptance-of-the-change-2026-12-27)). Evidence review at 2e9e589: READY WITH FOLLOW-UPS, no blocking; it made the search itself run two and three times per call and got ratios of 6.90 and 9.15 against 3.30. Its follow-ups, the pull request's own run and the number above, are applied.
