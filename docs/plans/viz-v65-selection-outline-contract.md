# V-65 contract: a selection outline that shows on any colour

Status: DONE 2026-12-24 (#627). Full tier (user-visible behaviour). Visualization-track item [V-65](d9-visualization-track.md#status-index). The user asked on 2026-12-24 for the remaining inconveniences of the gap audit to be fixed; this is number 6 of the list given to them that day (the first limit in [V-60, section 5](viz-v60-default-shape-fill-contract.md#5-limits)). The choices in section 3 are adopted as recommended under the user's standing instruction of 2026-10-24 (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

The selection outline is a 1 px line in `#1E78FF`. Its contrast ratio against the green of new shapes (`#2B8A3E`, V-60) is 1.1, so it is told apart by hue only, and on a blue shape it disappears. On a screen with a device pixel ratio of 1 the line also falls between two pixel rows at whole-number positions, so each row gets half of its colour. The green was the user's choice and stays.

## 2. Behaviour

**V65-D1 outline.** The outline around the selection is a 2 px `#1E78FF` line on a 4 px white line, both centred on the selection box, so the blue has 1 px of white on each side. Widths are CSS pixels and do not change with zoom. A selection box without width or height, which a horizontal or vertical line has, keeps the 1 px blue line alone: there the outline lies on the line itself, and 4 px would hide it.

By the WCAG formula the blue has a contrast ratio of 4.0 against the white beside it, whatever lies under the outline, where the edges fall on whole pixels; WCAG asks 3 of graphics. The white has 4.4 against the green.

**V65-D2 unchanged.** The box's place and size, the handles, their pick areas, the pointer behaviour, and every other overlay line (marquee, pen, path edit, text box, edit scope, instance focus, snap and page guides). Exports never contain the overlay. The change is in `apps/next-host`; no package, schema or command changes. The studio and the M8 layout share the overlay, so both get it.

## 3. Choices (adopted as recommended, 2026-12-24)

- **How.** (a) a white edge beside the blue (recommended): the only option that does not depend on the colour below. (b) another single colour: each one fails on shapes of a similar colour, and violet, magenta and orange already mean edit scope, snap guides and page guides. (c) a colour computed from the shape: changes from shape to shape and has no answer for gradients, images and multiple selection.
- **Widths.** (a) blue 2, white 4 (recommended). (b) blue 1, white 3: crisp at a pixel ratio of 2, but at 1 the blue mixes with the white into a pale `#8EBBFF`. Compared in screenshots of the running studio at both ratios.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V65-A1 | The overlay draws the white line below the blue one with the same points and the D1 widths and colours, only the 1 px blue one for a horizontal or vertical line, and neither without a selection; the blue has a contrast ratio of at least 3 against the white, and the white against `DEFAULT_RECTANGLE_FILL` | Unit test |
| V65-A2 | On a selected new rectangle the outline is easy to see on the black and on a white page, at pixel ratios 1 and 2, and at ratio 1 also zoomed and rotated | Screenshots of the studio before and after, looked at |
| V65-A3 | `pnpm check` passes, and `test:m1-next-host` and `test:m8-next-host` pass in headed Chrome and Edge | CI; headed |

## 5. Limits

- The outline covers 2 px on each side of the box's edge instead of half a pixel, so more of a shape only a few pixels wide on the screen is hidden while it is selected.
- At a pixel ratio of 1, an edge between whole pixels (other zooms, rotated shapes) mixes the white with its neighbours, for a contrast of about 2 at worst. A full row of blue remains.
- A line 1 px thick on the screen is still covered by the blue line while selected, as before.
- On a white page beside a white shape the white edge does not show; the blue line does, as before.
- The other overlay lines keep the low contrast on green listed in [V-60, section 5](viz-v60-default-shape-fill-contract.md#5-limits). The pen and path-edit lines got a white edge in [V-74](viz-v74-pen-path-lines-contract.md).

## 6. Record

- Order: the overlay was drafted before the contract review, to compare the options in screenshots, so one independent review judges the contract and the diff together, with separate verdicts, as in V-52. This differs from the Full tier's order in `AGENTS.md`.
- Review r1 (2026-12-24): contract and diff both READY WITH FOLLOW-UPS, nothing blocking. Applied: the thin outline on straight lines, the whole-pixel condition on the contrast, the limits for other positions, and wording.
- Screenshots of the running studio (headless Chromium on SwiftShader, 2026-12-24), enlarged: [before above after](../evidence/v65/outline-before-after.png), on black and white pages at a pixel ratio of 1, then of 2; [zoomed, zoomed and rotated, and a 4 px line](../evidence/v65/outline-zoom-rotate.png) at a ratio of 1, before above after. The "before" pictures are the same page with the old widths set on the overlay.
- Review r2 (2026-12-24): contract READY, diff READY WITH FOLLOW-UPS. Applied: a 0.01 px tolerance for a box without width or height, which rounding needs when several lines are selected, and a vertical line in the test.
- Container run (2026-12-24, Node 22.24.0, headless Chromium), all PASS: `test:m1-next-host` 1, `test:m8-next-host` 18, and the format, lint, type and boundary checks. `test:unit` ran before the review changes: 6911 of 6912, the one failure being `p3-b0r-identity`, the known Node 22 failure; the test files around the overlay ran again after them. The browser runs came after review r1 and before the tolerance of r2.
- Headed on the main PC (2026-12-24, `4308e220`), all PASS, the same counts in Chrome and in Edge: `test:m1-next-host` 1 and `test:m8-next-host` 18. V65-A1 to A3 are met.
