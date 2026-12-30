# V-108 contract: scale tool (K)

Status: Done 2026-12-25, #680, with the headed run before the V-109 sync and one case not asserted (record in section 8); amended by [V-115](viz-v115-text-case-spacing-contract.md) (V115-E3: a text's paragraph spacing scales with its sizes); adopted 2026-12-25 (추천안 자동 채택), Full tier (a public command, a built-in tool, a default shortcut and user-visible behaviour). Visualization-track item [V-108](d9-visualization-track.md#status-index). The coordinator picked it from the ranked comparison with Figma under the user's instruction of 2026-12-25 to keep starting new work overnight.

Amended 2026-12-31 by [V-170](viz-v170-corner-smoothing-rounded-polygons-contract.md), unit U2: a scale also multiplies the `radius` of a polygon's recipe, and not a star's `cornerRadius` (V108-E3; V170-P4).

Today a handle drag changes a layer's box only: a stroke stays 2 px wide, a corner keeps its radius and a shadow its blur, and a frame's children follow their constraints. Only text inside a group changes its size with the group (M6a contract, section 6.3). This item adds a second tool that scales the selection as a picture: its box and everything in it that is measured in page units, by one factor. The select tool and ordinary resizing stay as they are, and the document format does not change.

It amends the [M2 contract](mvp-m2-interaction-contract.md) (the default keymap in section 7 and the tool list), the [V-46 contract](viz-v46-narrow-topbar-contract.md) (V108-U1), the [V-34](viz-v34-auto-layout-contract.md) and [V-78](viz-v78-auto-layout-options-contract.md) contracts (V108-E7 replaces their resize rules for a scale), the [V-93 contract](viz-v93-select-inner-contract.md) (V93-K2 holds in the scale tool too, V108-T2) and the [V-38 contract](viz-v38-rulers-guides-grids-contract.md) (a guide is picked up in the scale tool too), [`requirements.md`](../requirements.md) and [`host-api.md`](../host-api.md) (the last two with the implementation).

## 1. What the user can do

- Press K, or the Scale button beside the Select button of the studio toolbar. The selection keeps its box and handles.
- Drag a handle or an edge of the selection box. The selection grows or shrinks in proportion, and its strokes, dashes, corner radii, shadows, blurs, text sizes and auto-layout spacing grow or shrink with it.
- Press V for the select tool. The scale tool stays active after a drag, as Figma's does.

## 2. The command

**V108-E1.** `scaleNodes { ids, factor, origin? }`. `factor` is a finite number in `[0.01, 100]`. `origin` is a page point that stays in place; without it, it is the centre of the union of the boxes (`boundsOf`) of all listed roots, laid-out ones included. Checks and their order follow the arrange commands (M2 section 4.4): `/ids`, `/factor`, `/origin`, then `editor.unknown-node`. A listed descendant of a listed node is ignored. It returns empty `ids` and is one undo step. With `factor` 1, or when no node changes, it returns the document itself and nothing is recorded. It is a relative command: inside a gesture it goes through `replace`, never `update`. A failure after these checks leaves the document unchanged, as for every command: `editor.no-text-layout` for a self-sizing text without a layout port, and `document.invalid-field` when a field without an upper bound, such as a frame or a stroke width, leaves the finite numbers.

**V108-E2 placement.** A listed node (a root) keeps its rotation, its centre moves to `origin + factor · (centre − origin)` on the page, and its width and height are multiplied by `factor`. Every descendant keeps its rotation and has the `x`, `y`, `width` and `height` of its frame multiplied by `factor` in its parent's space. Constraints are not applied: a child pinned to the right side of a frame scales like any other. A group above a root refits when the command or the gesture ends, as after a move.

**V108-E3 what scales.** On the own fields of every node of the scaled subtrees, multiplied by `factor`:

| Field | Values |
| --- | --- |
| Strokes (`stroke` and `moreStrokes`) | `width`, the dash `pattern` and `phase` |
| Corners | the four `cornerRadii` of a rectangle, frame or component |
| Effects | `offsetX`, `offsetY`, `radius` and a shadow's `spread` (V-109) of every effect, visible or not |
| Text | the `size` of every run, and a line height in px (since [V-161](viz-v161-text-justify-links-spacing-contract.md)) |
| Auto layout | `gap`, `counterGap`, the four `padding` values, and the `layoutLimits` |
| Layout grids | `size`, `gutter` and `offset` |
| Image fills | `scale`, which the `tile` mode uses |

**V108-E4 what does not scale.** Values that are ratios or sit in the layer's unit box follow the box without a change: path and line points, gradients, an image's crop, a text's line height (a multiple) and letter spacing, and the miter limit. Opacity, colours, page guides, the page grid and a custom node's `data` stay.

**V108-E5 ranges.** A scaled value that would leave its field's range in the model takes the nearest value in the range: a text size at most 4096, an effect radius at most 1000, its offsets within ±10,000 and a shadow's spread within ±1000, `gap` and `counterGap` within ±10,000, padding at most 10,000, a size limit at most 100,000 (a maximum at least 1), an image `scale` in 0.01 to 100, a uniform grid's `size` at most 10,000, and a band grid's `size`, `gutter` and `offset` at most 1e7. The model package exports the bounds it keeps private today. Adjacent runs of a text that become equal by this are merged (M6a-S2). A text size has no lower bound here: derived sizes may go below `MIN_AUTHORED_TEXT_SIZE`, as in a group resize. The layer's box still scales by `factor`, so beyond a range the picture is no longer exact. Values are not rounded.

**V108-E6 text.** A text keeps its sizing mode. One that sizes itself is laid out again at its new sizes, as a uniform group resize does (M6a section 6.3), so its box can differ from the multiplied one by the layout's rounding (and more when a size was held by E5), and it grows from the anchor of its alignment rather than about `origin`.

**V108-E7 auto layout.** A root that an auto-layout frame places stays in its slot: the layout puts it back, so `origin` does not move it. On each axis where it fills its parent it becomes fixed. That is the only sizing change: this replaces V-34 section 4.2's rule that every resized `hug` axis and `fill` child becomes fixed, so `hug` stays everywhere and the children inside a scaled auto-layout frame keep their sizing. (Since 2026-12-26 the `hug` axis of a scaled instance becomes fixed, because its content does not scale: [V-125](viz-v125-layout-components-contract.md), H7.) The layout pass runs on the scaled values; a `fill` child is still at least 1 wide and high, so a small factor is not exact there.

An absolute child inside a scaled subtree scales by E2, and V78-P2's constraint step does not run for it from the size before the scale. When the layout pass then gives its frame a size other than the multiplied one, the child follows its constraints from the multiplied size to the final one. An absolute root moves about `origin` like a free layer.

**V108-E8 components.** A scaled component (or a variant, or a component set, whose variants scale with it) changes its instances as any edit of the source does. An instance itself only has its box scaled, as a root and as a descendant, with its own effects: the content of an instance is laid out from its source by the constraints (M7 section 1.2), so its strokes, radii and text keep the source's sizes. An instance's `overrides` and `textOverrides` do not change, neither when the instance scales nor when its source does, so an overridden stroke keeps its width beside a scaled source. This is a stated limit; removing it needs a scale field on instances, a format change that is not part of this item.

**V108-E9 bindings.** A value that changes and came from a variable or a style (a stroke width, a corner radius, a text style, an effect style) loses that binding, as any direct edit does (V39-E4).

**V108-E10 locked and hidden layers.** They scale like any other, as roots and as descendants (V31-E4).

## 3. The tool

**V108-T1.** A built-in tool `scale`, set with `setTool { tool: 'scale' }` and bound by default to `K` (Figma's shortcut). With `returnToSelect` it still stays active after a drag. `scale` becomes a reserved tool name, so an extension tool cannot use that ID.

**V108-T2 as the select tool.** Clicks, Shift+click, Ctrl+click, the marquee, moving the selection (with snapping, and into and out of frames), rotating by the zones outside the corners, entering a group or frame by a double click, and Escape behave as in the select tool. So do Tab and Shift+Tab (V-93), a right click selecting the layer under it, and picking up a page guide in the studio. The selection box and its handles are the same, with the same cursors.

**V108-T3 the drag.** A press on a handle, or on an edge between handles (V-29), starts a scale gesture.

- The factor of a corner handle is the larger of the two axis scales that an ordinary resize would give, with their signs; an edge handle uses the scale of its own axis. An axis of size 0 does not count, and a box of size 0 on every axis the handle moves does not scale.
- The axis scales are taken before V78-E5's size limits, which do not hold the factor, since the limits scale too.
- The factor is held in `[0.01, 100]`. A handle dragged past the fixed point therefore stops at the smallest size; the scale tool never flips.
- The fixed point is the opposite corner, or for an edge the middle of the opposite edge. With Alt it is the centre of the box.
- One layer scales in its own axes, so a rotated layer keeps its angle and its opposite corner; several layers scale in the page-aligned selection box. The handle box of a path is its curve box (V-26), and the fixed point is taken on it.
- The fixed point does not hold for a root that auto layout places, nor for a self-sizing text (V108-E6).
- Each update scales from the state before the gesture, so updates do not compound: an update is a gesture `replace` by one `scaleNodes`, or by nothing at factor 1, so a drag back to its start records no step. Escape restores that state, and the finished drag is one undo step.
- Shift changes nothing, since the scale is always proportional. Nothing snaps during a scale drag (a snapped edge would need a second factor).

**V108-T4 what the tool leaves out.** A double click on a text, a path or an image-filled shape only selects it: text, path, image-crop and gradient editing belong to the select tool. Enter (`enterScope`) and the panel or host commands that start one of those modes switch to the select tool as they do from every other tool. The corner radius handles (V-107) and the Alt distances (V-100) do not show.

## 4. Controls

**V108-U1 toolbar.** `EditorToolbar` shows a button `tool-scale`, named "Scale" with its shortcut in the tooltip, right after Select. The two M8 rows (`ToolbarPrimaryRow`) do not list it: row 1 has no room left (M8-N3), so the shared tool list is filtered for that row. The button and its gap take 30 px, so both of the studio's top bar breakpoints (V-46, last moved by V-52) rise by 30 px: the name is hidden below 1620 px and the toolbar moves to its own row below 1520 px. On its own row the toolbar now wraps at 900 px with every tool, and at 930 px only with the polygon tool's Sides field.

**V108-U2 lists.** The shortcut list (V-94) names the tool under Tools, and the command search (V-98) finds it as "Scale".

## 5. Out of scope

A typed scale factor and an anchor picker in the property panel, scaling the content of instances (V108-E8), snapping during a scale drag, and flipping by the scale tool.

## 6. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V108-A01 | E1: failure order, the range of `factor`, one undo step, undo restores the document, ignored descendants, no step for factor 1, refused in a gesture `update`, and no change after `editor.no-text-layout` | Unit tests |
| V108-A02 | E2: exact frames for one node, a rotated node, a node in a rotated parent, several nodes, the default origin, a frame's children whatever their constraints, a group, a mask group, a group above a root, and a listed descendant placed by its listed ancestor alone | Unit tests |
| V108-A03 | E3 to E6 and E9: every field of the table on every node type that has it, the fields of E4 unchanged, each range of E5 with two runs merged at the size bound, a self-sizing text laid out again, the four bindings dropped and one on a value of 0 kept, and `factor` then `1 / factor` restoring every frame and scaled field to 1e-9 in a document without self-sizing text, without a root that fills an auto-layout parent and with no value at a range bound (bindings stay removed) | Unit tests |
| V108-A04 | E7, E8 and E10: an auto-layout child (fixed, fill and hug), an auto-layout frame with padding, gap, limits and `hug` and `fill` children that keep their sizing, absolute children with `end`, `center`, `startEnd` and `scale` constraints by the command and over several gesture updates, an absolute root, a component with an instance, a variant and a set, an instance as root and as descendant with its `overrides` and `textOverrides` unchanged, a locked and a hidden layer | Unit tests |
| V108-A05 | T1 to T4: the `K` chord (also with a Korean layout), each corner and edge handle, Alt, the stop at 0.01, an axis and a box of size 0, a rotated layer, a path whose curve box lies inside its frame, several layers, a layer with size limits, no compounding, Escape, one undo step, `returnToSelect`, the select behaviours of T2 (Tab and the right click included), a double click not starting the modes of T4, and Enter switching to the select tool | Unit tests |
| V108-A06 | U1 and U2: the button, its name, tooltip and place, its absence from the M8 rows, the shortcut list and the command search | Unit tests |
| V108-A07 | On the real studio page: K and the button activate the tool; a corner drag of a rectangle with a stroke, a corner radius and a shadow gives the exact scaled document values; one undo restores it; the tool is still active afterwards | `pnpm test:v108-scale-tool`, headed Chrome and Edge on the main PC |
| V108-A08 | The scaled rectangle's stroke is drawn thicker on the WebGPU canvas, by pixel probes across the stroke before and after | The same headed run |
| V108-A09 | `test:m2-next-host` (every default chord reaches the page; the spec gains `K`), `test:m8-next-host` and `test:v46-topbar` (with its boundary widths at 1620, 1619, 1520, 1519 and 930 px and one more control counted) pass | Headed on the main PC |

## 7. Choices (추천안 자동 채택, 2026-12-25)

1. A separate tool on K, as in Figma, instead of a modifier on the select tool's resize: every modifier of a resize drag is taken (Shift, Alt, Ctrl).
2. The scale tool never flips and does not snap.
3. Constraints are ignored inside a scaled frame, and values are not rounded, so that scaling up and back down restores the layers where no rule of E5 to E7 and E9 says otherwise.
4. An instance's content does not scale (V108-E8); the format stays as it is.
5. The tool has no typed factor yet; the command takes one, so a panel field is a small follow-up.
6. The M8 rows do not show the tool.

## 8. Record

- Contract review r1, 2026-12-25: NOT READY. Three blocking findings (absolute children of an auto-layout frame mapped twice, text runs made equal by a size bound, an inverse check that contradicted E5 to E7 and E9) and seventeen smaller ones, all applied before implementation; the reviewer confirmed the field lists of E3 and E4 against the v8 model.
- Amended with the implementation, 2026-12-25: E1 and A01 no longer name an extension's refusal, because an extension checks a custom node's `data` alone (`Extensions.check`), which a scale does not change; U1 and A09 name the measured top bar widths.
- Contract written 2026-12-25 at `main` 0dce0316, before the implementation.
- Implementation, 2026-12-25, cloud container (Linux, Node 24.22.1): V108-A01 to A04 pass in `tests/unit/v108-scale-command.test.ts` (30 tests), A05 and A06 in `tests/unit/v108-scale-tool.test.ts` (27 tests); `pnpm check` passes. As headless Chromium smoke runs on SwiftShader, which are not the headed evidence for A07 to A09: `test:v108-scale-tool` 2/2 (the pixel probes ran), `test:v46-topbar` 18/18, `test:m2-next-host` 6/6, `test:m8-next-host` 18/18 (run before the top bar widths changed). A resized and a scaled square side by side: [resize-and-scale.png](../evidence/v108/resize-and-scale.png) (left: the select tool with Shift; right: the scale tool).
- Implementation review r1, 2026-12-25, at d59e909: READY WITH FOLLOW-UPS, no blocking finding, all taken. (1) With several roots, where one root's layout moved another root's parent, drag updates compounded, and a drag back to its start could record a step: the tool's `scale` gesture edit is removed and each update is a `replace` by `scaleNodes` (T3). (2) Tests added: the reviewer's auto-layout case through the tool against the command, the drag back to the start, an absolute child through the tool, Tab by its key, each double click's own selection, the reserved tool name, strokes on an ellipse, a path and a component, a gradient, an image crop and the page's guides and grid unchanged, the lower image scale bound, a `hug` child, one variant, and an instance in a scaled group with `overrides` and `textOverrides` kept. The unit files now hold 33 and 30 tests. (3) Not asserted, although A03 and A05 name them: a custom node (its stroke and its unchanged `data`) and a box of size 0 on both axes, which a press moves instead of scaling.
- Synced with `main` b888bd42 (V-104 to V-107), 2026-12-25: the select tool's corner radius press (V-107) is off in the scale tool, and a unit test presses where a handle lies (31 tool tests).
- Headed run on the main PC, 2026-12-25 07:26 to 07:31 KST, at 90c8d569, before the sync with V-109: 102 of 102 in one round in Chrome and Edge, each `test:v108-scale-tool` 2/2, `test:v107-corner-handles` 2/2, `test:v46-topbar` 18/18, `test:v47` 2/2, `test:v78` 3/3, `test:m8-next-host` 18/18, `test:m2-next-host` 6/6 (A07 to A09). CI passed at that head. All input was Playwright's to its own page.
- Synced with `main` f03f5c8a (V-109), 2026-12-25: a shadow's `spread` scales and is held within ±1000, an absent one stays absent (E3, E5; one unit test, 34 command tests). The headed run above was before this change; the next combined run on the main PC includes `test:v108-scale-tool` and `test:v109-shadow-spread`.
- Review of the spread change, 2026-12-25, at 8913408b: READY WITH FOLLOW-UPS, no blocking finding; the PR description and the status wording were corrected, and the test reaches the upper bound. Follow-ups left open: tests for a custom node and for a box of size 0 on both axes (A03, A05).
- With V-111 (#682), 2026-12-25: a custom node is asserted (its box, stroke and effects scale, its `data` stays), and so is a drag of a flat line's end handle along the axis of size 0 (nothing changes, no step). A box of size 0 on both axes stays not asserted.
