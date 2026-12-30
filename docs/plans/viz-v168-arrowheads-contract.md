# V-168 contract: arrowheads on open paths and more kinds of line end

Status: DRAFT 2026-12-30 (KST); Full tier (document format, the props of two public commands, product behaviour). Planning only: this file is the contract, and each unit of section 10 is implemented in its own thread from it. Visualization-track item [V-168](d9-visualization-track.md#status-index), item 22 of the ranked gap audit of 2026-12-28 ("arrowheads on pen paths and more kinds"); the coordinator's pick under the user's standing instruction to keep going, not typed by the user. Questions V168-Q1 to Q9 (section 12) are adopted as recommended under the user's instruction of 2026-12-24 (추천안 자동 채택, recommended option auto-adopted, 2026-12-30).

Owners: this file owns the three new values of `Arrow`, the keys `startArrow` and `endArrow` on a `path`, the region of a head on a path (section 4), how a path with heads is projected, hit, measured, outlined, copied and exported, the controls of section 8, criteria V168-A01 to A10 and the units. The [M1 contract](mvp-m1-document-v2-contract.md) keeps a line and its two first heads (section 5, M1-Q5), the [M4 contract](mvp-m4-appearance-contract.md) the stroke and a line's two modes (M4-P5), [V-35](viz-v35-fills-blend-contract.md) the leaves of a layer, [V-37](viz-v37-variants-overrides-contract.md) overrides, [V-54](viz-v54-copy-style-contract.md) copied styles, [V-71](viz-v71-stroke-position-contract.md) the position, [V-75](viz-v75-outline-simplify-contract.md) "Outline stroke", [V-86](viz-v86-multiple-strokes-contract.md) several strokes, [V-121](viz-v121-newer-documents-contract.md) the format revision, [V-135](viz-v135-paint-pipelines-on-demand-contract.md) the shader budget, [V-146](viz-v146-panel-order-contract.md) the panel's sections, [V-155](viz-v155-outline-view-pixel-grid-contract.md) the outline view, [V-160](viz-v160-copy-as-css-contract.md) copied CSS and [V-162](viz-v162-korean-ui-dark-theme-contract.md) the words on screen. They stay in force except as section 2.2 lists.

Terms. A **kind** is a value of `Arrow`. The **old kinds** are `none`, `line` and `triangle`; the **new kinds** are `reversedTriangle`, `circle` and `diamond`. A **filled kind** is every kind but `none` and `line`. An **end** of a path is the start or the end of an open subpath that has a drawing segment of a length above 0 (a run of `runsOf` in `stroke-outline.ts` that is not closed and has segments). A **head** is what a kind other than `none` draws at an end; it is **drawn** for a stroke when that stroke's `width` is above 0. `w` is that stroke's width.

## 1. What a person sees

1. **A path drawn with the pen or the pencil that is not closed takes arrowheads.** Its panel shows "Start arrow" and "End arrow", as a line's does. The head sits with its tip on the path's end point, turned along the path's last stretch, and its size follows the stroke width.
2. **Three more kinds for lines and paths**: "Reversed triangle", "Circle" and "Diamond", beside "None", "Line" and "Triangle".
3. **A button "Swap start and end"** exchanges the two kinds.
4. **It is part of the document**: there after a reload, in a copy, in an instance, in "Copy style" and "Paste style", and in PNG, JPEG, SVG and PDF exports. "Outline stroke" keeps the heads in the shape it makes.
5. A path without the keys, a closed path, and a line with the old kinds are as today.

Not in this item (section 11): a size for a head apart from the stroke width, a head on one anchor of several, heads as instance overrides, SVG markers on import or export, heads on custom layers and boolean shapes.

## 2. Starting point and changes to earlier rules

### 2.1 Starting point (main at 516316cb)

- **Document.** `Arrow` is `'none' | 'line' | 'triangle'` (`model/types.ts`), read by `readEnum` against `ARROWS` (`model/parse.ts`) for the required keys `startArrow` and `endArrow` of a `line`, in every schema version that has lines. A `path` has no such key, and an unknown key or value is `document.invalid-field`, so both additions are format changes by V121-F4. `FORMAT_REVISION` is 22 (V-167). A `NodeOverride` holds no arrow key: an instance draws its source's.
- **Commands.** `createLine` takes optional `startArrow` and `endArrow`; `setNodeProps` takes them on a `line` only (`PROPS` of `edits.ts`). "Copy style" keeps a line's two kinds (`arrows` of `copy-style.ts`) and "Paste style" writes them on a line only.
- **Drawing a line.** `lineContent` (`projector.ts`) follows M1 section 5 and M4-P5: a head has its tip `T` on the end point, the outward unit direction `u`, the base centre `T − 4w·u` and base corners `± 2w·n`. Stroke mode (no dash and no `triangle`, or a dash and no head) is one stroked path node whose geometry is the segment and, for a `line` head, the open polyline corner, tip, corner. Fill mode is one filled outline in the stroke's paint: the shaft from a triangle's base, caps, the dashes of the whole segment clipped to the shaft, the triangles, and two bars for a `line` head. A line with several strokes is a container with one such leaf a stroke (V86-R1).
- **Drawing a path.** A `path` with at most one plain fill and one stroke is one scene node with the path's geometry, its fill and a `PathStroke` (cap, join, miter limit, dash) that the renderer strokes; otherwise it is the container of V35-P2 with fill leaves and one stroke leaf a stroke (`strokeLeafId`). A path with an open subpath draws every stroke centred (`effectiveStrokeAlign`, V71-S3).
- **Readers.** Hit testing takes a line's heads from `lineOutline` (`hit-test.ts`) and a path's stroke from its flattened geometry; `visualBounds` takes a line's heads in `lineBox` and grows a path's point box by `strokeGrowth` (`visual-bounds.ts`); `strokeRegion` of `outline-command.ts` outlines a line through `lineContent` (`fillOutline` in fill mode) and a path through `strokeOutline`; the outline view draws a line without heads (`outline-scene.ts`); copied CSS notes "the arrowheads" on a line (`export-css.ts`); the fragment reader's check of older fragments names a line's two keys (`clipboard.ts`).
- **Tools `editor-core` has.** `strokeOutline` gives the region of a stroked path as contours for `nonzero`, dashes included, and can fail (`too-large`, `failed`); `dashRun` cuts a run at arc lengths; `fillOutline` unites same-winding polygons.
- **Exports.** `buildExportScene` projects the page and every writer draws the scene's path nodes, stroked or filled; no writer knows a line or a head.
- **Panel.** `LineSection` of `ui/property-panel.tsx` (legend "Line") shows the two choices from `ARROWS` of `ui/property-model.ts` when the selection holds a line, enabled when exactly one layer is selected, each a `setNodeProps` (`arrowCommand`). SVG import skips an element with a marker and says so.

### 2.2 Changes to earlier rules

- V121-F4: revision 23 (S4). U1 corrects the sentence of V121-F4 that names the latest revision.
- M1 section 2 and 5, M1-Q5: `Arrow` has six values (S1) and a head's shape is section 4's table. M4-P5: a line is in stroke mode when it has no dash and each end is `none` or `line`, or a dash and no head, as today for the old kinds; a filled kind takes fill mode (K1).
- V35-P2, V86-R1: a path with a drawn head projects as the container, whatever its fills (K2). V75-O2: the region of a path's stroke holds its heads (E5). V54: a path gives and takes the two kinds (E2). V160: the arrowhead note also stands on a path (X2).
- `setNodeProps` takes `startArrow` and `endArrow` on a `path`, and `createPath` takes them as options (E1). Each contract of this list gets a dated pointer to this file in U1; V-146 and the words of section 8 get theirs with U2.
- `docs/requirements.md` and `docs/host-api.md`: each unit adds the sentences it makes true.
- Nothing changes for a document without a new value and without the keys on a path: its text, its scene, its export scene and every command's result are what they are today (A01, A03). No `contracts`, renderer or geometry package changes, and no shader or pipeline is added (K6).

## 3. Model and format (U1)

- **V168-S1 the kinds.** `Arrow` is `'none' | 'line' | 'triangle' | 'reversedTriangle' | 'circle' | 'diamond'`. A new kind is accepted in a v8 document and a v8 fragment only; below v8 it is `document.invalid-field` at the key, as an unknown value is today. `model` exports the list `ARROWS` in this order; `editor-core`, `react` and `ui` re-export it as M8-T1 and T2 say, and `ui/property-model.ts` uses it in place of its own list (U2).
- **V168-S2 the keys on a path.** A v8 `path` may hold `startArrow` and `endArrow`, each a kind. The value `none` is accepted and dropped, so a stored path never holds it. They are written directly after the path's `stroke`, in that order. Below v8, and on every other node type but `line`, the keys are unknown as today. A line's keys stay required.
- **V168-S3 what they mean.** On a path, `startArrow` is the kind at the start of every open subpath and `endArrow` the kind at its end, in the direction the points are stored. A closed subpath, and an open one without a segment of a length above 0, has no end and draws no head. Every stroke of the layer (`stroke`, `moreStrokes`) draws the heads at its own width (V86-R1). A stroke of width 0 and a layer without a stroke draw none. The keys are kept when a subpath is closed or the stroke removed; they have no effect then.
- **V168-S4 format revision (V121-F4).** U1 raises `FORMAT_REVISION` to 23 with the entry `{ revision: 23, item: 'V-168 arrowheads', uses }`; `uses` is true when a `path` holds `startArrow` or `endArrow`, or a `line` or `path` holds a new kind. A document without either is written byte for byte as before, with the stamp it had. No `schemaVersion` change and no migration. If another unit has taken 23 by then, U1 takes the next free number and renumbers this entry in the same pull request.
- **V168-S5 a part of the node.** Whatever copies a path node copies the keys: duplicate, the clipboard, a detach, a component's content in its instances (K7). The paths that `flattenNodes`, a boolean result, `outlineStrokes` and `convertToPath` make are new shapes and hold no key. An override cannot change a head (Q7).
- **V168-S6 older and newer builds.** A build before U1 answers `document.newer-version` for a document of revision 23 and keeps it (V121-F3, F5), and refuses a copied layer with a new kind or with the keys on a path. A build with U1 reads every older document unchanged.

## 4. The region of a head

- **V168-G1 frame of a head.** A head has its tip `T` on the end point, an **axis** `u` (a unit vector pointing out of the path), the normal `n = (−u.y, u.x)` and the width `w` of the stroke that draws it. On a line `u` is M1's (`d` at `P1`, `−d` at `P0`). On a path, let `L` be the arc length of the end's subpath and `Q` the point of that subpath at the arc length `min(4w, L)` from the end: `u = (T − Q) / |T − Q|`. When `Q` is `T` (a subpath that returns to its end), `u` is the subpath's direction at the end (its last derivative that is not zero, reversed at the start); when that is zero too, the end draws no head.
- **V168-G2 shapes.** With `B = T − 4w·u` and `M = T − 2w·u`:

  | Kind | Region | Cut `c` |
  | --- | --- | --- |
  | `line` | The open polyline `B + 2w·n`, `T`, `B − 2w·n`, stroked `w` wide and solid with the stroke's cap, join and miter limit | none |
  | `triangle` | The triangle `T`, `B + 2w·n`, `B − 2w·n` | `3.5w` |
  | `reversedTriangle` | The triangle `T + 2w·n`, `T − 2w·n`, `B` | `0.5w` |
  | `circle` | The disc of radius `2w` about `M`, its outline four cubics of `QUARTER_ARC_HANDLE` | `2w` |
  | `diamond` | The square `T`, `M + 2w·n`, `B`, `M − 2w·n` | `2w` |

  Every head lies behind its tip, so changing a kind does not move the layer's end points.
- **V168-G3 the shaft.** The **shaft** of an open subpath is the subpath from the arc length `c` of its start head to `L − c` of its end head (`c = 0` for `none` and `line`). An end cut by `c > 0` takes no cap; another end takes the stroke's cap as today. A dash pattern runs along the whole subpath from its start by E24-K1 to K5, as `dashRun` cuts it, and is then clipped to the shaft; a dash cut by the shaft's end takes no cap there. When the two cuts leave no shaft (`c₀ + c₁ ≥ L`) the subpath draws its heads only. The cut lies inside its head, so that the shaft's end is covered however the path bends there.
- **V168-G4 the region of a stroke with heads.** For one stroke of a path, the region `F` is the union of: the stroke of every closed subpath and of every open subpath without a drawn head, as today; the stroke of every shaft; every drawn head. `editor-core` has one function for the ends of a path (each end's `T`, `u`, kind and cut for a width), which the projector, hit testing, bounds, `strokeRegion` and the tests use, and exports `pathEnds(path)`, the number of ends, for the panel.
- **V168-G5 lines.** A line with a new kind at an end is in fill mode (M4-P5): the shaft runs from the cut of G2, with a triangle's cut at its base as today, and the new head is G2's region; the other end and the dashes are M4-P5's. A line with the old kinds projects the vertices it projects today.

## 5. Drawing (`editor-core` projector, U1)

- **V168-K1 two modes for a path's stroke**, as a line has. **Stroke mode**, when the stroke has no dash and every drawn head is `line`: one stroked path node, its geometry the path's followed by one open three-point subpath a head, its style the `PathStroke` of today. **Fill mode**, when a filled kind is drawn, or a head is drawn on a dashed stroke: one path node with `style.stroke` null and `style.fill` the stroke's paint composed in the layer's box (`composePaint(color, W, H)`, as a line's fill mode), its geometry the contours of `F` for `nonzero`, made with `strokeOutline` and united with the heads. A stroke without a drawn head projects as today.
- **V168-K2 a path with a drawn head expands.** It projects as the container of V35-P2, whatever its fills and however many strokes it has: its fill leaves on the path's own geometry, then one leaf a stroke with the ID `strokeLeafId(id, index)`, in V86-R1's order. V35-P6 and V86-R4 count these leaves. A mask source draws its fill area only, as today.
- **V168-K3 when fill mode cannot be made.** When the path has more than 512 drawing segments, or `strokeOutline` fails, the stroke projects as today, with its dash and without heads. Nothing is reported.
- **V168-K4 not computed twice.** The fill-mode geometry of a stroke is kept for the node's path data, frame size, stroke and kinds, so that moving, rotating, selecting or drawing the layer again does not compute it again.
- **V168-K5 one coverage.** In both modes a stroke with its heads is one scene node, so a half-transparent stroke paint is not darker where a head lies over the shaft.
- **V168-K6 no renderer change.** The scene uses node kinds and fields it has today. No WGSL character and no pipeline is added (V135-K6): `MOST_CHARACTERS` and the pipeline totals of the unit tests stay as they are.
- **V168-K7 instances.** The expansion draws a path or line inside an instance by the same rules from the source's kinds and the effective strokes (an override's stroke changes the width, so the heads' size).

## 6. Editing (`editor-core`, U1)

- **V168-E1 commands.** `setNodeProps` takes `startArrow` and `endArrow` on a `path` as on a `line`; `none` removes the key from a path. `createPath` takes both as options. A value that is no kind fails as it fails on a line today. No new command and no new code. Path editing commands (move, insert, remove, close, open, simplify) and the pen and pencil tools do not change the keys; a new path has none.
- **V168-E2 copied styles (V-54).** A line and a path both give their two kinds to a copied style (a path without keys gives `none`), and "Paste style" writes them on a line or a path.
- **V168-E3 hit testing.** A layer is hit on a drawn head: inside a filled head's region, and within the stroke's hit radius of a `line` head's polyline, with the least reach every outline has today. In paint mode (the eyedropper) a head answers the stroke's paint. The stroke itself is hit along the whole path as today.
- **V168-E4 bounds.** `visualBounds` and the export's content bounds (V45-S3) hold every drawn head: a filled head by its points (a disc by its box), a `line` head by its three points grown by `strokeGrowth`. The selection box, the content box (V-26), snapping, auto layout and constraints do not read the heads, as for a line today.
- **V168-E5 "Outline stroke" (V-75).** `strokeRegion` gives `F` for a path's stroke with a drawn head, in either mode, and fails as V75-O3 says when `F` cannot be made (K3's two cases included). A line's region comes from `lineContent` as today, the new kinds with it. The paths it makes hold no key (S5).
- **V168-E6 everything else.** The outline view draws the path's geometry without heads, as a line's (V-155). Flips, the scale tool, variables and selection colours need nothing new: a head follows the geometry and the width.

## 7. Exports and copied CSS (U1)

- **V168-X1 PNG, JPEG, SVG, PDF.** The export scene holds the nodes of K1, so every writer draws the heads; no writer changes. In an SVG a filled head is part of a `<path>` with a `fill`, and a `line` head a subpath of the stroked `<path>`; no `marker` is written.
- **V168-X2 copied CSS.** A path with a drawn head gets the note a line gets today, "the arrowheads", counted in the notice. Nothing else of the CSS changes.

## 8. The panel (`ui`, U2)

- **V168-P1 the section.** The section of `LineSection` shows when the selection holds a line, or a path with at least one end (`pathEnds`). Its legend is "Line" when every such layer is a line, else "Ends". It holds the two choices of today with six options, then a button "Swap start and end" (`data-testid` `line-swap-ends`). As today they are enabled when exactly one layer is selected. A choice sends one `setNodeProps`; the button sends one `setNodeProps` with both keys exchanged, one undo step, and is disabled when the two kinds are equal.
- **V168-P2 words.** Keys in both catalogues, added by U2:

  | Key | English | Korean |
  | --- | --- | --- |
  | `panel.ends` | Ends | 끝 모양 |
  | `line.arrow.reversedTriangle` | Reversed triangle | 역삼각형 |
  | `line.arrow.circle` | Circle | 원 |
  | `line.arrow.diamond` | Diamond | 마름모 |
  | `line.swapEnds` | Swap start and end | 시작과 끝 맞바꾸기 |

  "Start arrow" (시작 화살표), "End arrow" (끝 화살표) and the three old option names stay. "맞바꾸기" is the word of `shortcut.swapFillStroke`. Both layouts of `next-host` mount the panel, so both get the controls.
- **V168-P3 hand check.** U2's thread writes the user's hand check for the whole item, every step from an empty canvas with the exact words on screen, in the language the studio opens in on the user's PC.

## 9. Acceptance criteria

The studio criteria have a new spec, `tests/v168-arrowheads/`, with its own config and the script `test:v168-arrowheads`. No test presses a system-level key.

| ID | Criterion | Evidence |
| --- | --- | --- |
| V168-A01 | S1, S2, S4 to S6: each new kind round-trips on a line and on a path; the keys on a path stand after `stroke`; `none` on a path is dropped; a word that is no kind, a number and `null` are refused with the path; a new kind in a v7 document and an older fragment, and the keys on a rectangle, are refused; revision 23 for a path with one key of an old kind, for a line with a new kind, the old stamp without either, the next number answers `document.newer-version`; committed fixtures are byte-equal | Unit (model) |
| V168-A02 | G1 to G3: the ends of a path with one open subpath, two open subpaths, an open and a closed one, a closed one, a single point, a subpath shorter than `4w`, and one that returns to its end; `u` for a straight end equals the line's; each kind's points; the shaft's two arc lengths for each pair of kinds; no shaft when the cuts meet | Unit (editor-core) |
| V168-A03 | K1 to K3, K6, K7: the scene of a path with each kind at each end, solid and dashed, with a fill, with two strokes, inside an instance; stroke mode for `line` heads on a solid stroke and fill mode otherwise; the container and leaf IDs of K2; a path of 513 segments and one whose outline fails project as without heads; a path without keys, a path with keys and no end, and a line with the old kinds project deep-equal to U1's parent commit over the committed fixtures; the shader character and pipeline totals are unchanged | Unit |
| V168-A04 | G4, K5: at 10,000 seeded points a case (points more than 0.05 from an edge), the fill-mode geometry under `nonzero` agrees with a point test written from section 4's words, for seeded curved paths with each pair of kinds, each cap, solid and dashed; the same for a line with each new kind; in stroke mode the same point test agrees with `strokeOutline` of the node's geometry | Unit |
| V168-A05 | K4: a second projection of the same node value, and of the node moved and rotated, returns the kept geometry (the same object); a changed width, path or kind does not. U1's record holds the measured time of the first fill-mode projection of a path of 512 curved segments in the cloud container | Unit, record |
| V168-A06 | E1, E2: `setNodeProps` and `createPath` with each kind, `none` removing the key, a bad value's failure and path, undo and redo; the keys after each path editing command, a duplicate and a paste; copied and pasted style between a line and a path in both directions | Unit |
| V168-A07 | E3 to E5: a point inside each filled head and near a `line` head hits the layer and a point just outside does not; the eyedropper on a head gives the stroke's paint; `visualBounds` holds 10,000 seeded points of `F` a case and is no more than `strokeGrowth` larger than the box of `F`; the selection box is unchanged by a kind; `outlineStrokes` of a path and of a line with each kind gives a path whose region agrees with A04's point test and holds no key | Unit |
| V168-A08 | Pixels against section 4, on the canvas at 4x: an open curved path with each kind at both ends; a straight path against a line with the same kinds (the same pixels within the limit); a dashed path with a triangle; round and square caps with a `line` head; a stroke of opacity 0.5 over a fill (no darker patch at a head); two strokes; a path with an open and a closed subpath; a path in a rotated instance. Pixels more than 1 px from an edge of a region are within 2/255 of the regions composited in order | SwiftShader in the cloud, then headed Chrome and Edge on the main PC (`test:v71-swiftshader -g V168` and its headed spec) |
| V168-A09 | X1, X2: A08's layers in exported PNG and SVG are within 6/255 more than 1 px from a region edge; the PDF matches the PNG in `tooling/compare-export-pdf.py` (a scene `arrowheads` added to both lists); the SVG text holds no `marker`; the CSS of a path with a head holds the note and that of a path without one is unchanged | Browser `test:v30-export`, container; unit |
| V168-A10 | P1 to P3 and nothing else moved. Unit (ui): the section's presence and legend for a line, an open path, a closed path, a line with a path, a rectangle; the six options; the command of each choice and of the button; the button disabled for equal kinds; both catalogues hold the keys and the word test passes. In the studio, Chrome and Edge headed, from an empty canvas: a pen path of three points left open; "End arrow" set to "Triangle" puts stroke-coloured pixels beside the last point; "Swap start and end" moves them to the first point; each new kind on a line; undo of each step; a reload keeps the kinds; with `&lang=ko` the legend, options and button are the Korean ones. `pnpm check`, `pnpm build`, `pnpm test:unit`; headed on the main PC `test:v75-outline-simplify`, `test:v86-multiple-strokes`, `test:v30-export`, `test:v54-copy-style`, `test:v160-copy-as-css`, `test:v37-next-host` and `test:m8-next-host` in U1; `test:m8-next-host`, `test:v146-panel-layout`, `test:v62-panel-names` and `test:v162-theme` in U2. U2 adds the button to `tests/fixtures/v146-panel/controls.json` and to any Tab walk that passes it, records again the base heights of the selections whose panel grows, and says so. In every unit: new exports carry TSDoc and enter the M8 export lists; `docs/host-api.md` and `docs/requirements.md` hold the sentences the unit makes true; U2's record holds a looked-at screenshot of the section for a line and for a path, in English and in Korean, a looked-at canvas picture of the five kinds, and the hand check (P3) | Unit (ui); browser `test:v168-arrowheads`, headed; M8 tests; review |

## 10. Units

Each unit is one pull request from its own thread, in this order, with its own independent code review and a headed run on the main PC.

| Unit | Holds | Criteria | A person sees |
| --- | --- | --- | --- |
| U1 | Model, parser, serializer, revision 23; the ends of a path and the heads' regions; projector (paths, and the new kinds on lines), hit testing, bounds, "Outline stroke"; `setNodeProps`, `createPath`, copied styles; the CSS note; the pointers of 2.2 | A01 to A09, and A10's commands for U1 | Nothing new in the studio's panel; a host can set the keys through `setNodeProps`, and they draw and export |
| U2 | `LineSection` for paths, six options from the model's `ARROWS`, the swap button, the words, the studio spec, the hand check | A10 | **The unit a person sees** |

U1 does not touch `apps/next-host` or `ui`, but for the exports of S1 and G4 in the `ui` index; the panel's own list keeps three options until U2. U2 starts after V-167 U2 (the "Sides" controls, which change `ui` and both catalogues) is merged, and after U1. The studio at :4194 is relaunched after U2, and after U1 it is not rolled back below U1 for a document of revision 23 (V-121).

## 11. Limits to tell the user, and backlog

- Only open paths and lines take heads. A closed path, a boolean shape and a custom layer draw none; a path keeps its kinds while it is closed and draws them again when it is opened.
- A path with several open parts draws the start kind at each part's first point and the end kind at each part's last point. Nothing on the canvas marks which end is the start; "Swap start and end" exchanges them.
- A head's size follows the stroke width (four widths long and wide); there is no size field. With several strokes each stroke draws its own heads.
- A head points along the straight line from the path's point four widths back to its end, not along the tangent at the end. A path shorter than its heads draws the heads alone.
- A path of more than 512 segments, and one whose stroke cannot be outlined, draws no filled head and no head on a dashed stroke; `line` heads on a solid stroke always draw.
- Fill-mode edges are path edges of an outline within 0.02 px of the stroke the renderer draws, so a stroke's antialiasing can change slightly when a filled head is chosen. A path with a head costs a container and a leaf more than one without.
- The two choices work with one layer selected, as for a line today. An instance draws its component's heads; "Layer overrides" has no field for them.
- An SVG holds shapes, not markers, so another tool or SVG import reads an outline, not a stroke with a head. SVG import still skips elements with markers. Copied CSS has no heads and says so.
- The selection box and snapping do not count a head, as for a line.
- Builds before U1 refuse a document or a copied layer with a new kind or with the keys on a path, and keep it (V-121).
- Not checked: how Figma sizes and turns its heads; the statements about it in section 12 are from memory.
- Backlog: a size for heads; a kind for one anchor; an override key; SVG markers on import and export; a bar and a square kind; the choices for several selected layers; a command that reverses a path's direction; heads past 512 segments.

## 12. Questions (recommended option first; all (a) adopted, 추천안 자동 채택 2026-12-30)

- **V168-Q1 how a path's heads are drawn.** (a) By the projector, in a line's two modes: stroked subpaths for `line` heads, else one filled outline of shaft and heads. One node a stroke gives one coverage for half-transparent paints, and no renderer, scene contract, shader or export writer changes. (b) Heads as scene nodes of their own beside the renderer's stroke: cheaper, but a half-transparent stroke is darker where a `line` head crosses the shaft, and a seam can show where a filled head meets it. (c) A cap kind in the renderer's stroker: a shared-surface change, shader code against the 5,200,000-byte budget, and each export writer taught the same shapes.
- **V168-Q2 storage.** (a) The node keys a line has, optional on a path: one place and one command for both layer types, and "Copy style" already carries them. (b) Keys on the stroke: every stroke its own heads and overrides for free, but two places for one thing, or a migration of every line. (c) A kind stored with each anchor (Figma's vector networks): the path data format changes.
- **V168-Q3 which kinds.** (a) Reversed triangle, circle and diamond, the set Figma offers beside the two we have. (b) Also bar and square: backlog, since each kind is a format value for good.
- **V168-Q4 sizes.** (a) Every kind four widths long and wide with its tip on the end point, as today's two: a line does not jump when its kind changes, and no new field. (b) A scale field for each end: a format and panel item of its own, backlog.
- **V168-Q5 direction on a curve.** (a) Along the chord from the point four widths back: the head sits on the stretch of the path it covers, and a straight end gives a line's direction. (b) The tangent at the end point: a head on a tight curve stands apart from the shaft that enters it.
- **V168-Q6 several open subpaths.** (a) Each one takes both kinds: one rule, no anchor reference to keep valid while points are edited. (b) Only the first open subpath: the pencil and pen make one subpath at a time, but a joined or imported path would lose heads without a reason a person can see.
- **V168-Q7 instances.** (a) No override; an instance draws its component's heads, as for a line today. (b) Override keys `startArrow` and `endArrow`: two keys in overrides, properties and the panel, backlog.
- **V168-Q8 a closed or unstroked path.** (a) The keys are kept without effect, as `sides` on an ellipse (V167-Q8): no path editing command needs a special case, and reopening brings the heads back. (b) Closing removes them.
- **V168-Q9 large paths.** (a) Fill mode up to 512 segments, kept per node value, else no filled heads: an arrow is a short path, and a long pencil stroke must not cost an outline on every edit. (b) No limit but `strokeOutline`'s own (131,072 pieces): an edit of a long path could hold the canvas.

Hard to undo once documents are saved: the three value names, the key names on a path, and that both kinds apply to every open subpath.

## 13. Record

- 2026-12-30 (KST): drafted at main 516316cb. Nothing was run; the starting point (2.1) was read in the code.
