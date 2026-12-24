# V-74 contract: pen and path-edit lines that show on any colour

Status: DONE 2026-12-24 (#638). Full tier (user-visible behaviour). Visualization-track item [V-74](d9-visualization-track.md#status-index). It takes the pen and path-edit lines out of the limits of [V-65](viz-v65-selection-outline-contract.md#5-limits). The user asked on 2026-12-24 for new work to go on with the recommended options, without waiting for an approval; the choices in section 3 are adopted that way (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

While the pen tool draws, the pending path, the segment to the pointer and the handle lines are 1 px lines in `#1E78FF`; so are the handle lines of path edit mode. Their contrast ratio against the green of new shapes (`#2B8A3E`) is 1.1, and on a blue shape they disappear. A selected anchor and the first anchor under a closing press are filled with the same blue and have no edge of another colour.

## 2. Behaviour

**V74-D1 lines.** The pending path, the segment to the pointer and the handle lines, of the pen and of path edit mode, are 2 px `#1E78FF` lines on 4 px white ones, as the selection outline is (V65-D1). Widths are CSS pixels and do not change with zoom. Within the pen's drawing and within path edit's, all white lines are drawn below all blue ones, so where two lines meet or cross neither cuts the other. The white lines and the pen's path have round joins, so a sharp corner gets no long white spike.

**V74-D2 markers.** Every anchor of both modes, and every handle end of path edit mode, has a white rim 1 px wide outside its blue outline. The pen's handle ends keep the white outline they have.

**V74-D3 unchanged.** The size of the blue and white parts of the markers, their places, their pick areas, the pointer behaviour, the closing distance, and every other overlay line (marquee, text box, edit scope, instance focus, snap and page guides). The pencil has no guide line: it shows the stroke itself. Exports never contain the overlay. The change is in `apps/next-host`; no package, schema or command changes. The studio and the M8 layout share the overlay, so both get it.

## 3. Choices (adopted as recommended, 2026-12-24)

- **How.** (a) the white edge of V-65 (recommended): it does not depend on the colour below, and the guide lines look alike. (b) another single colour: fails on shapes of a similar colour, and violet, magenta and orange already have a meaning.
- **Handle lines.** (a) the same widths as the path (recommended): blue 1 on white 3 turns pale at a pixel ratio of 1, as V-65 found. (b) thinner than the path: sets handles apart by weight, but their round ends already do.
- **Markers.** (a) a white rim on all of them (recommended). (b) only on the filled ones, which are the ones that vanish: the anchors would then differ in size when selected.
- **Scope.** (a) pen and path edit only (recommended). (b) also the edit scope, focus and guide lines: each has a colour with a meaning and some are dashed, so they need their own choice.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V74-A1 | For the pen and for path edit, each blue line has a white one with the same geometry and the D1 widths, and all white lines come before the first blue one; every D2 marker has its rim directly below it | Unit test |
| V74-A2 | On a new rectangle the pen's path, next segment, closing anchor and handles, and path edit's handles and selected anchor, are easy to see at pixel ratios 1 and 2, on black and on white pages | Screenshots of the studio before and after, looked at |
| V74-A3 | `pnpm check` passes, and `test:m3-next-host` and `test:m8-next-host` pass in headed Chrome and Edge | CI; headed |

## 5. Limits

- A handle line covers 2 px on each side instead of half a pixel, so in path edit mode it hides more of a thin path that runs along it, such as near a smooth anchor.
- Markers are 1 px larger on each side to the eye, not to the pointer; where two nearly meet, the later one covers that much more of the earlier one.
- On a white page the white edge does not show; the blue line does, as before.
- Path edit mode draws no line along the edited path, as before: a path without a visible fill or stroke shows only its anchors and handles. [V-79](viz-v79-path-edit-outline-contract.md) adds one.
- The marquee, the text box and the thin outline of a selected straight line stay 1 px blue lines without a white edge. The edit scope, instance focus, snap and page guide lines keep the low contrast on green listed in [V-60, section 5](viz-v60-default-shape-fill-contract.md#5-limits).

## 6. Record

- Order: the overlay was drafted before the contract review, to judge it in screenshots, so one independent review judges the contract and the diff together, with separate verdicts, as in V-65. This differs from the Full tier's order in `AGENTS.md`.
- Screenshots of the running studio (headless Chromium on SwiftShader, 2026-12-24): before above after, with the pen drawing, the pen over its first anchor, and path edit; [pixel ratio 1](../evidence/v74/pen-path-edit-1x.png), [pixel ratio 2](../evidence/v74/pen-path-edit-2x.png), both on a black page, and on a white page at [ratio 1](../evidence/v74/pen-path-edit-white-1x.png) and [ratio 2](../evidence/v74/pen-path-edit-white-2x.png).
- Review r1 (2026-12-24): contract and diff both READY WITH FOLLOW-UPS, nothing blocking. Applied: the "before" and ratio 2 pictures on white, round joins and the closing segment in the test, exact handle counts, and the missing limits and wording. The order above is accepted, since the draft was one small file.
- Container run (2026-12-24, Node 22.24.0, headless Chromium): `test:m3-next-host` 1 and `test:m8-next-host` 18, format, lint, type and boundary checks, all PASS. `test:unit` ran before the review changes: 6991 of 6992, the one failure being `p3-b0r-identity`, the known Node 22 failure; the test files around the overlay ran again after them, 41 PASS.
- Headed on the main PC (2026-12-24, `ec96db78`), all PASS, the same counts in Chrome and in Edge: `test:m3-next-host` 1 and `test:m8-next-host` 18. No picture of the lines was taken there (NOT RUN); the look rests on the container screenshots. V74-A1 to A3 are met.
