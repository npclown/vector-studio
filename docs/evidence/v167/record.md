# V-167 record: a stroke width for each side of a box

Contract: [V-167](../../plans/viz-v167-stroke-sides-contract.md).

## U1 (format, drawing, hits, bounds, outlines, patches, exports, copied CSS), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, on main cc7beec8.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v167-stroke-sides.test.ts`, `v167-stroke-band.test.ts`, `v167-stroke-sides-scene.test.ts`, `v167-stroke-sides-shape.test.ts` | A01 to A05 | 180 passed |
| `tests/unit/v160-copy-as-css.test.ts`, with the cases of V167-A08 | A08 | 50 passed |
| `vitest run`, the whole unit suite | A10 | 13,050 passed, 20 skipped, 1 failed: `m5-envelope` lists the files of the model package and did not know `stroke-sides.ts`. The file was added to its list and the test file then passed by itself (59) |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A10 | passed |
| `test:v71-swiftshader`, "V167-A06", 26 fixtures at two zooms | A06 | passed, every settled pixel within 2/255 ([pictures](u1-swiftshader.png)); "V71-K3c" passed beside it |
| `test:v30-export v71-stroke`, "V167-A07", PNG and SVG at 1x and 2x, and the SVG of a stroke on the bottom only | A07 | passed; worst settled difference 0.9/255 |
| `test:v30-export v72-formats` and `tooling/compare-export-pdf.py`, scene `sided-strokes` | A07 | passed; worst pixel 7.0/255, worst block 2.0/255; the other scenes passed too |
| `test:v160-copy-as-css`, headless, with the two sided layers in V160-A4 | A08 | 6 passed |
| `test:v86-multiple-strokes`, `test:v87-frame-corners`, `test:v75-outline-simplify`, `test:v53-flip`, `test:v54-copy-style`, `test:v109-shadow-spread`, `test:v39-styles`, `test:v37-next-host`, `test:m8-next-host`, headless | A10 | 1, 8, 5, 5, 1, 28, 14, 1 and 18 passed |

The first run of "V167-A07" failed on the turned box with radii of 12 and a stroke on the bottom only: pixels at the two ends of the crescent held 3 to 14 % of the stroke where the oracle expected none. The oracle calls a pixel settled when its middle and 16 points around it lie in one region, and the crescent's ends are thinner than the gaps between those points. A06 and A07 ask only for pixels more than 1 px from an edge of a region. So the oracle now tells the outside of the outer region from the hole at a corner where the band thins out to nothing, and no longer counts such a pixel as settled. The limits are unchanged, and the straight sides of width 0 are still checked for faint lines.

Nothing on screen changes in this unit, so there is no hand check: the controls are U2.
