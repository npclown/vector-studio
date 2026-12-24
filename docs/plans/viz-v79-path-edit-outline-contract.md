# V-79 contract: the edited path is outlined in path edit mode

Status: DONE 2026-12-24 (#647). Full tier (user-visible behaviour). Visualization-track item [V-79](d9-visualization-track.md#status-index). It closes a limit of [V-74](viz-v74-pen-path-lines-contract.md#5-limits), seen again in the pictures taken on the main PC after that item was merged. The user asked on 2026-12-24 for new work to go on with the recommended options, without waiting for an approval; the choices in section 3 are adopted that way (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

Path edit mode shows the anchors and the visible handles of the edited path, but no line along the path. A white stroke over a white shape, or a path without fill and stroke, leaves only loose points: the segments a double-click inserts an anchor on cannot be seen.

## 2. Behaviour

**V79-D1 outline.** In path edit mode the edited path has a line along its centre, every segment and subpath of it, whatever is selected: 1.5 px `#1E78FF` on 3.5 px white with round joins, so 1 px of white on each side as in V74-D1, and thinner than the 2 px handle lines. A closed subpath's outline closes; an open one's does not. The line follows the path's rotation, its containers, the camera and a drag in progress. Its widths are CSS pixels and do not change with zoom.

**V79-D2 order.** The outline's white line lies below every blue line of the mode, and its blue line below the handle lines and all markers.

**V79-D3 unchanged.** Marker and handle places, pick areas and pointer behaviour. Outside path edit mode nothing changes, and exports never contain the overlay. The change is in `apps/next-host`; no package, schema, query or command changes. The `pathOverlay` query leaves out handles that are not shown, so the host reads the path from the document. The studio and the M8 layout share the overlay, so both get it.

## 3. Choices (adopted as recommended, 2026-12-24)

- **Thickness.** (a) blue 1.5 on white 3.5 (recommended): it is told apart from the handle lines, which run close to the curve near an anchor, and hides less of the stroke. (b) blue 2 on white 4, the pen's lines: drafted first and dropped after the first PC picture (section 6), where curve and handle line looked the same and partly merged. The path now gets 0.5 px thinner from drawing to editing. (c) blue 1 on white 3: easier still to tell apart, but at a pixel ratio of 1 the blue turns pale (V-65), with a contrast of about 2.0 on white where the line falls between two pixel rows, against about 2.8 for (a).
- **When.** (a) always in path edit mode (recommended). (b) only where the path does not stand out from what is below it: it would come and go during a drag, and has no answer for gradients and images.
- **Where the path comes from.** (a) the document, in the host (recommended). (b) a new field of the `pathOverlay` query: a public API change for one drawing.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V79-A1 | The outline's points are those of the path in CSS pixels at the camera, for a closed cubic path, for a path of several subpaths and for an open path in a rotated group, where they agree with the anchors of the `pathOverlay` query; it closes only for a closed subpath, and is absent outside path edit mode | Unit test |
| V79-A2 | The D1 widths and colours and the D2 order | Unit test |
| V79-A3 | The curve of a white 1 px path is easy to see over white, black and green while edited, and a 10 px stroke stays visible beside the outline, at pixel ratios 1 and 2 | Screenshots of the studio, looked at |
| V79-A4 | `pnpm check` passes, and `test:m3-next-host` and `test:m8-next-host` pass in headed Chrome and Edge | CI; headed |

## 5. Limits

- A stroke up to 3.5 px wide on the screen is hidden while its path is edited, and a very small or dense path mostly, its fill too; the colours show again on leaving the mode or zooming in.
- On a white page or shape the white edge does not show; the blue line does.
- The outline is not clipped by a frame or a mask, as the markers are not.
- A very large path is slower to redraw while edited: the outline's text took 12 ms to build for 10,000 cubic segments in the review (one run in Node, no performance claim). The mode already draws two shapes per anchor.
- The outline is the path's centre line. A stroke set inside or outside the edge lies beside it.
- A handle line covers the outline where it runs along the path, and merges with it for a short stretch beside a smooth anchor; its round end still shows.

## 6. Record

- Order: drafted before the contract review, to judge it in screenshots, so one independent review judges the contract and the diff together, with separate verdicts, as in V-74. This differs from the Full tier's order in `AGENTS.md`.
- Screenshots of the running studio (headless Chromium on SwiftShader, 2026-12-24), without the outline above with it; the white 1 px path is edited on the left and the dark 10 px path on the right: [pixel ratio 1](../evidence/v79/path-outline-1x.png), [pixel ratio 2](../evidence/v79/path-outline-2x.png). The upper pictures are the same page with the outline hidden by a style rule.
- Review r1 (2026-12-24, outline 2 px on 4 px): contract and diff both READY WITH FOLLOW-UPS, nothing blocking. It compared the host's placement with the editor's on 3,000 random paths in nested, rotated containers: at most 9.8e-13 page units apart. Applied: a test with several subpaths and one that the drawn outline is the edited path's, the missing limits and wording.
- Container run (2026-12-24, Node 22.24.0, headless Chromium), at 2 px on 4 px and before the changes of review r1, which touch no behaviour: `test:m3-next-host` 1 and `test:m8-next-host` 18, format, type and boundary checks, all PASS; `test:unit` 7245 of 7246, the one failure being `p3-b0r-identity`, the known Node 22 failure.
- Headed on the main PC (2026-12-24, `36488d63`, outline 2 px on 4 px), all PASS, the same counts in Chrome and in Edge: `test:m3-next-host` 1 and `test:m8-next-host` 18. In the picture taken there (kept in the project's files, not committed) the outline shows along its whole length over a white shape, and near the selected anchor it looks the same as the handle lines.
- Width change after that picture: 1.5 px on 3.5 px, the screenshots above retaken. Review r2 of the change: contract READY WITH FOLLOW-UPS (wording, applied), diff READY. Container run again: the overlay's unit tests, lint, type check, `test:m3-next-host` 1 and `test:m8-next-host` 18, all PASS; the full `test:unit` is left to CI.
- Headed on the main PC at the final width (2026-12-24, `088e33c7`): `test:m3-next-host` PASS, 1 in Chrome and 1 in Edge. `test:m8-next-host` was not repeated there (NOT RUN): it never enters path edit mode, and passed at `36488d63`. In a picture at a pixel ratio of 2 the curve is clearly thinner than the handle line over white, less clearly over black. V79-A1 to A4 are met.
