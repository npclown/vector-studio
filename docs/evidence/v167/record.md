# V-167 record: a stroke width for each side of a box

Contract: [V-167](../../plans/viz-v167-stroke-sides-contract.md).

## U1 (format, drawing, hits, bounds, outlines, patches, exports, copied CSS), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, on main cc7beec8.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v167-stroke-sides.test.ts`, `v167-stroke-band.test.ts`, `v167-stroke-sides-scene.test.ts`, `v167-stroke-sides-shape.test.ts` | A01 to A05 | 184 passed |
| `tests/unit/v160-copy-as-css.test.ts`, with the cases of V167-A08 | A08 | 50 passed |
| `vitest run`, the whole unit suite, with the fixes of the first review | A10 | 13,056 passed, 20 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A10 | passed |
| `test:v71-swiftshader`, "V167-A06", 26 fixtures at two zooms | A06 | passed, every settled pixel within 2/255 ([pictures](u1-swiftshader.png)); "V71-K3c" passed beside it |
| `test:v30-export v71-stroke`, "V167-A07", PNG and SVG at 1x and 2x, and the SVG of a stroke on the bottom only | A07 | passed; worst settled difference 0.9/255 |
| `test:v30-export v72-formats` and `tooling/compare-export-pdf.py`, scene `sided-strokes` | A07 | passed; worst pixel 7.0/255, worst block 2.0/255; the other scenes passed too |
| `test:v160-copy-as-css`, headless, with the two sided layers in V160-A4 | A08 | 6 passed |
| `test:v86-multiple-strokes`, `test:v87-frame-corners`, `test:v75-outline-simplify`, `test:v53-flip`, `test:v54-copy-style`, `test:v109-shadow-spread`, `test:v39-styles`, `test:v37-next-host`, `test:m8-next-host`, headless | A10 | 1, 8, 5, 5, 1, 28, 14, 1 and 18 passed |

The first run of "V167-A07" failed on the turned box with radii of 12 and a stroke on the bottom only: pixels at the two ends of the crescent held 3 to 14 % of the stroke where the oracle expected none. The oracle calls a pixel settled when its middle and 16 points around it lie in one region, and the crescent's ends are thinner than the gaps between those points. A06 and A07 ask only for pixels more than 1 px from an edge of a region. So the oracle now tells the outside of the outer region from the hole at a corner where the band thins out to nothing, and no longer counts such a pixel as settled. The limits are unchanged, and the straight sides of width 0 are still checked for faint lines.

Headed Chrome and Edge on the main PC (A06, A10): NOT RUN yet; they follow the independent review.

Independent code review r1 at f4548388: NOT READY, one blocking finding. The region of the band was right (896,076 points over 5,998 boxes against the reviewer's own test of G1), but on about 30 % of boxes with fractional sizes and round corners the shared edges were not cut out, so "Outline stroke" of a stroke on one side had the size of the whole box: an arc's end was missed by a rounding of 1e-16. Applied: the end of an arc is found within 1e-12; an arc that the far side's inset cuts short is matched as a part of the outer one; two arcs that fill a side meet but for rounding; 8,000 seeded boxes with fractional sizes hold a stroke on one side to its side. "Select same stroke" compares the widths of the sides, and a box whose width is bound counts as expanding, since a mode of an instance can make its sides uneven. After these changes the unit suite, the static checks, "V167-A06", "V167-A07", scene `sided-strokes` and V160-A4 passed again; the other browser rows above are from before them.

Independent code review r2 at b8fbda8a: READY WITH FOLLOW-UPS, no blocking finding; all findings of r1 confirmed resolved, and no mismatch at about 2.5 million points over 60,000 boxes. Applied: a corner's arc is searched only for ends that can lie on it, and hit testing builds the band only for a point within its reach; a stroke thinner than a billionth of the box gives no band instead of an empty one; three texts of the contracts. After them the unit suite (13,056 passed, 20 skipped), the static checks, "V167-A06" and "V167-A07" passed again.

Nothing on screen changes in this unit, so there is no hand check: the controls are U2.
