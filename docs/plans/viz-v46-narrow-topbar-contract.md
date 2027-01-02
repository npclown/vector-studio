# V-46: studio top bar on narrow windows

Status: done (#611). Amended 2026-12-23 by [V-51](viz-v51-new-document-contract.md): its New file button raises both breakpoints by 70 px, so section 2's ranges start at 1540 and 1440 px, and A01 and A02 are checked at 1920, 1540, 1539 and 1440 px (one row), 1439, 1400, 1370, 1366, 1280 and 1024 px (two rows), and 900, 768 and 640 px as before. Amended again 2026-12-23 by [V-52](viz-v52-snapping-toggle-contract.md): its Snap button raises both by a further 50 px, to 1590 and 1490 px, checked at 1920, 1590, 1589 and 1490 px (one row), 1489, 1440, 1400, 1370, 1366, 1280 and 1024 px (two rows), and 900, 768 and 640 px as before. Tier: full (user-visible editor layout). Requested by the user on 2026-12-23 (item 4 of the fix list: "at window widths of 1280 px and below, top bar buttons overlap and some cannot be clicked"). Amended 2026-12-25 by [V-108](viz-v108-scale-tool-contract.md): its Scale button raises both breakpoints by 30 px, to 1620 and 1520 px, and the toolbar that wraps only with the Sides field does so at 930 px instead of 900 px. Amended again 2026-12-25 by [V-110](viz-v110-star-tool-contract.md): its Star tool button raises both by a further 40 px, to 1660 and 1560 px (section 3, U3 of that contract has the widths that wrap).

## 1. Cause

Measured at `81891be` in the container's Chromium on the studio layout, 800 px high:

- `.vs-topbar` is a `1fr auto 1fr` grid. The toolbar column is 914 px and never shrinks. The two side groups have `min-width: 0`, so their columns shrink below their content (242 px and 164 px) and the content spills over the toolbar.
- Both side columns are `1fr`, so each needs the width of the wider side. The content therefore spills below about 1414 px and is covered from about 1398 px, after the 8 px gap on each side; at 1366 px, a common laptop width, 16 px of Open file is covered. At 1280 px the centre of Open file is covered. At 1024 px Save file, Open file, two booleans and Place image are covered. At 768 px nine controls are covered or outside the window.
- The polygon tool's Sides field adds 99 px, and a refusal or notice in the toolbar adds its text width, so both cause the overlap in wider windows.

## 2. Design

The change is in next-host's studio styles (`apps/next-host/src/v25-studio.tsx`), plus the notices' markup and the 4 s refusal timer in `EditorToolbar` and `ZoomMenu` (`packages/ui/src/editor-toolbar.tsx`). No command, test ID, prop or export changes. The M8 layout is unchanged.

- **Side columns never shrink below their content.** The toolbar column may shrink, and the toolbar wraps by group when it does. This is the guarantee; the widths below only choose a tidy arrangement.
- **1470 px and wider:** one row, as today.
- **1370 to 1469 px:** one row without the "Vector Studio" name.
- **1369 px and narrower:** two rows. The first has the name and file controls on the left and the view toggles and zoom menu on the right. The second has the toolbar, which wraps to further rows when it is wider than the window. The toolbar's dividers lose most of their margin here, so the polygon tool's Sides field fits on the same row at 1024 px.
- **The bar's height follows its rows** (44 px for one row including the border, as today), and the canvas takes the rest. Two rows are 64 px and a wrapped toolbar 98 px, whole and even like the 44 px bar: with a fractional height a dropped file lands up to 1 px off, and with an odd one the canvas centre moves to a half pixel.
- **Notices leave the flow.** The toolbar's refusal, image and eyedropper notices are wrapped in one `vs-notices` element, rendered only while there is a notice. The studio places it centred just below the bar. The zoom menu's refusal becomes a sibling of the `vs-zoom` element, and the studio places it just below the bar at its right end. A notice therefore never moves a button or resizes the canvas.
  - Look: text on an opaque light background with a border. It is at most 480 px (280 px for the zoom refusal) or the window's width less 16 px, and longer text wraps. Several toolbar notices stack in a column; a zoom refusal that meets them is drawn on top.
  - Stacking: above the canvas, rulers and sidebars, below an open menu, with no pointer events, so a press reaches whatever is beneath it.
  - Clearing: a refusal now clears after 4 s, as the image notice does, as well as on the next command from the same control. It would otherwise cover artwork until then. A repeated refusal restarts the 4 s.

Alternatives not chosen: an overflow "more" menu hides tools and needs new keyboard behaviour; horizontal scrolling hides tools with no cue.

## 3. Acceptance criteria

| ID | Criterion | Method |
| --- | --- | --- |
| V46-A01 | At 1920, 1470, 1469, 1400, 1370, 1369, 1366, 1280, 1024, 900, 768 and 640 px, with the select tool and with the polygon tool, every visible top bar button and field, disabled ones included, lies inside the window and is hit at its centre and near its four corners | `test:v46-topbar` |
| V46-A02 | With both tools the bar is 44 px high including its border at 1370 px and wider, 64 px with the toolbar below the file controls at 1369, 1366, 1280 and 1024 px, and 98 px at 768 and 640 px. At 900 px it is 64 px with the select tool and 98 px with the polygon tool (section 4). The canvas cell starts where the bar ends | `test:v46-topbar` |
| V46-A03 | At 1280 and 768 px, a long image notice, a toolbar refusal and a zoom refusal each move no top bar control, keep the canvas cell's box, lie below the bar inside the window, and take no pointer events; a press at the centred notice at 1280 px reaches the canvas. A refusal is gone 4 s after its last repeat. (Set-up: an unsupported file for the image notice, a Sides value of 2 for the toolbar, one zoom command stubbed to fail for the zoom) | `test:v46-topbar` |
| V46-A04 | At 1024 px the zoom menu opens above the canvas and its enabled items are hit | `test:v46-topbar` |
| V46-A05 | The unit suite and the other studio and M8 specs still pass | `test:unit`; `test:m8-next-host`, `test:v30-export`, `test:v33-svg-import`, `test:v34-next-host`, `test:v35-next-host`, `test:v37-next-host`, `test:v38-rulers`, `test:v39-styles`, `test:e41-next-host` |

`test:v46-topbar` is a Playwright spec on `?test=1&layout=studio` in headed Chrome and Edge, with a headless smoke project as in V-39.

## 4. Limits

- Below 640 px the bar is not specified: the two sidebars alone take 520 px.
- From 894 to 986 px (container fonts) the Sides field adds a toolbar row, so choosing the polygon tool there makes the canvas 34 px shorter and recreates its renderer (since [V-63](viz-v63-canvas-resize-contract.md) the renderer resizes in place). Outside that range the row count is the same with both tools.
- In the two-row layout Tab still goes file controls, toolbar, view toggles, zoom: the DOM order is unchanged.

## 5. Documents to update with the change

`docs/plans/viz-v25-editor-ui-plan.md` (slice 1 design: the 44 px row), `docs/host-api.md` (`EditorToolbar` and `ZoomMenu`: `vs-notices`, refusal placement and timing) and the V-46 row in `docs/plans/d9-visualization-track.md`.

## 6. Review and record

- Contract review r1 (2026-12-23) NOT READY: missing suites in A05, notices over the canvas underspecified, bar height wording. All adopted, with the 1024 px Sides field fix.
- Contract review r2 (2026-12-23) NOT READY on one text item: the zoom refusal below its button would cover the toolbar row and could not reach the canvas. Adopted as the reviewer proposed, with the timer restart, the scope sentence and the test set-ups. Disposition: the Primary accepted the contract with these text changes, which are the reviewer's own wording, and ordered no third contract review.
- Diff review r1 (2026-12-23) READY at `d167ab1`, no blocking item: the wrap range above (from its 1 px sweep) and this record corrected. A 640 px minimum is not added to `docs/requirements.md`: it is this layout's tested range, not a product promise.
- Container run on `81891be` plus this change (2026-12-23, Node 22.24.0, headless Chromium): `test:v46-topbar` 15 of 15; with the old studio styles its 1280 and 1024 px cases fail and 1920 px passes (the other widths were not run with them). The other A05 browser suites pass: m8 18, e41 8, v38 6, v33 3, v35 3, v30, v34, v37 and v39 1 each. `test:unit` 6510 of 6511, the one failure being the known Node 22 failure of `p3-b0r-identity`.
- Found while running A05: a bar of 63.8 px and then of 65 px made `test:e41-next-host` place images up to 0.8 px off, so the two-row bar is fixed at 64 px.
- The browser suites were run again with the same counts after merging `b0ddd99` (Next.js 16.4.6). Screenshot at 1440, 1280, 1024 (polygon tool, a refusal) and 768 px: [topbar](../evidence/v46/topbar-1440-1280-1024-768.png).
- Headed run on the main PC (DESKTOP-DKVUSAV) at `2d4a5db`, 2026-12-23, no failures, the same counts in Chrome and in Edge: v46-topbar 15, m8 18, e41 8, v38-rulers 6, v33 3, v35 3, v30, v34, v37 and v39 1 each. With Windows fonts the polygon tool still fits one row at 1370 px. By hand on :4194 at 1280 and 1024 px: two rows, 64 px, none of the 30 buttons overlapping or outside the window. V46-A01 to A05 are met.
- Merged with `51f4bb6` (V-42, V-43, V-47, V-48 and V-49), headless in the container: all suites above pass with the same counts, plus v43 5, v48 11 (1 skipped), v49 6, v47 2 and v42 2.
- 2027-01-02, [V-174](viz-v174-sections-contract.md) U3: the widths `test:v46-topbar` tests moved with the Section button; they are listed in [its record](../evidence/v174/record.md#u3-layer-list-panel-toolbar-menus-cloud-2027-01-02-kst).
