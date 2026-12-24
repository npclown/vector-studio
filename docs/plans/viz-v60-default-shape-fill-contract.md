# V-60 contract: the default fill of new shapes

Status: implemented, in review. Full tier (user-visible behaviour). Visualization-track item [V-60](d9-visualization-track.md#status-index). The user asked for it on 2026-12-23 ("화면이랑 다른 색으로 하자. 사각형 색을": give rectangles a colour that differs from the screen).

## 1. Need

New rectangles, ellipses and polygons are `#CCCCCC`. The studio shows a `#E8E8E8` canvas area until the first frame, its panels are white and exported pages are often light, so the grey reads as part of the interface or as no colour at all. The user saw this while watching test windows, in which most tests ended before the first frame. A colour does not change that part: nothing is drawn before the first frame (V-59 works on that wait).

## 2. Behaviour

**V60-D1 colour.** `DEFAULT_RECTANGLE_FILL` becomes `#2B8A3E` (43, 138, 62, opaque), stored as exact 255ths, so the colour field shows that hex value. It is the fill of a rectangle or ellipse created without a fill by a tool or a command, of a polygon drawn with its tool, and of a fill added with `addFill` or the panel's `+`, for a mixed selection too. The panel's copy of the constant follows it. The export keeps its name; a host that creates shapes without a `fill` gets the new colour.

**V60-D2 unchanged.** Frames stay white, pen and pencil paths and lines keep their stroke rule, text keeps its own colour rule, and SVG import keeps SVG's defaults. Choosing Solid or a gradient for a shape without a fill still starts from black. Documents store each fill, so existing ones keep their colours, as do copies, instances and undo.

By the WCAG formula the contrast ratio is 4.8 against black (the default page), 4.4 against white and 3.6 against `#E8E8E8`; WCAG asks 3 of graphics. The grey had 13.1, 1.6 and 1.3.

## 3. Alternatives

- Orange `#E8590C`, the first recommendation: the outline of a focused layer inside an instance (`#E07A00`) and the page guides (`#FF5A36`) are nearly that colour (contract review, S2).
- Blue, violet or magenta: taken by the selection outline (`#1E78FF`), the edit scope outline (`#8A5CF6`) and the snap guides (`#E0218A`). No overlay is green.
- Changing only the colours of the tests: the user's request is about the rectangle they see, and the grey is the product's default.
- A different default page background: changes how existing documents without a background look (V41-Q5).

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V60-A1 | A rectangle and an ellipse by command and by tool, a polygon by tool, a fill added with `addFill` and with `+` on a mixed selection have the D1 colour, and it is `#2B8A3E` as the panel writes hex; a frame, a path and a line keep theirs | Unit tests |
| V60-A2 | The contrast ratio is at least 3 against black, white and `#E8E8E8` | Unit test |
| V60-A3 | A document with a `#CCCCCC` rectangle parses and serializes unchanged | Unit test |
| V60-A4 | A drawn rectangle, an added fill and its multiply blends show the expected colours on the canvas within 6 of 255 | Headed `test:m1-next-host`, `test:m7-next-host` and `test:v35-next-host`, Chrome and Edge |
| V60-A5 | The selection outline and its handles are visible on a selected new rectangle | Headed screenshot in Chrome, looked at |
| V60-A6 | `test:unit` and `test:m8-next-host` pass | CI; headed |

## 5. Limits

- The selection outline had about the shape's luminance (contrast 1.1; 2.5 on grey) and was told apart by its hue, which is harder for some colour-blind users; [V-65](viz-v65-selection-outline-contract.md) gives it a white edge. The other overlay lines lose contrast in the same way where they cross a new shape: snap guides 1.0 (2.7 on grey), the edit scope outline 1.0 (2.7), page guides 1.4 (1.9), the focus outline 1.4 (1.9).
- A host cannot set the default; it can pass `fill` in its own commands.
- On a page of a similar green a new shape is as hard to see as grey was on a light one.
- A shape whose fill was removed and then set to Solid is black, which does not show on the default page.

## 6. Amended documents

The literal in the P5 plan (P5-U2 notes) and `docs/host-api.md`. The [M1 contract](mvp-m1-document-v2-contract.md) (section 4.1), V40-G2 and V35-C1 refer to the rectangle's style or default fill without its value, so they stay true.

## 7. Record

- Contract review r1 (2026-12-23): READY WITH FOLLOW-UPS, five should-fix and six nits, all applied or listed in section 5. Its finding on the overlay colours changed the colour from orange to green (추천안 자동 채택 2026-12-23, recommended option auto-adopted).
- Repair on the way: `m1-next-host.spec.ts` failed on `main` too, because it expected the `fill` shorthand as a node field, which V-35 replaced by `fills`. Its expected document now follows `fills`.
- Cloud container (2026-12-23, Chromium headless on SwiftShader, Node 22): `test:v35-next-host` 3/3 with its pixel checks; `test:m1-next-host` 1/1 and `test:m7-next-host` 2/2, with their pixel checks turned on by a temporary edit; `test:m8-next-host` 18/18. In a screenshot of a selected new rectangle on the black page, the outline and handles are visible.
- Headed on the main PC (2026-12-23, `fbd1c0d`): 48 of 48, 24 each in Chrome and Edge, none skipped: `test:m1-next-host` 1/1, `test:m7-next-host` 2/2, `test:v35-next-host` 3/3, `test:m8-next-host` 18/18 per browser. A Chrome screenshot of a selected new rectangle on the black page was looked at for V60-A5. M1-A12 fails on `main` in both browsers without the spec repair.
- Diff review (2026-12-23, on `4ce9629`): READY WITH FOLLOW-UPS, no product defect; three should-fix (tolerance in the M7 spec, a rectangle tool test, the V-59 link) and seven nits, all applied.
