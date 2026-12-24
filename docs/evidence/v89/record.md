# V-89 dashed corners in an exported PDF

Item: [V-89](../../plans/d9-visualization-track.md#status-index), against V72-P5 and V72-A03 of the [V-72 contract](../../plans/viz-v72-export-formats-contract.md). Functional evidence, no performance claim.

- Date: 2026-12-24, on main 05ca0ffb. Environment: cloud container, headless Chromium 159.0.8154.112 on SwiftShader, pypdfium2 5.16.0.
- Scenes in `tests/v30-export/v72-formats.spec.ts`: `dashed-corners` (six rectangles with a dash across the start or a gap there, inside, outside, a triangle, an ellipse), `dashed-ends` (a dash that ends exactly at the start; a dash without length) and `dashed-short-start` (a first segment shorter than the stroke is wide).
- Worst values of `tooling/compare-export-pdf.py`, pixel (limit 8) and block (limit 16):

| Scene | `main` | First version (`78ef63db`) | Now |
| --- | --- | --- | --- |
| `dashed-corners` | FAIL 114.9, 114.9 | PASS 0.1, 3.2 | PASS 0.1, 3.1 |
| `dashed-ends` | FAIL 114.9, 43.1 | FAIL 114.9, 28.7 | PASS 0.1, 0.1 |
| `dashed-short-start` | FAIL 115.0, 20.7 | FAIL 115.0, 25.9 | PASS 0.1, 1.0 |

The other 21 scenes pass now too. The exported SVG of the three scenes matches the PNG (tests `V-89 the SVG of …`); the SVG writer did not change.

Unit tests (`tests/unit/v89-joined-dashes.test.ts`) hold `joinedDashes` to `expandDash` of `renderer-core` on 60 random closed outlines and to exact results for the boundary cases, one dash around a whole outline among them: there the PNG itself has the notch (Chromium's 2D canvas), so no scene compares it.

Headed run on the main PC (GTX 1660 SUPER), 2026-12-24, at `bc6041eb`: `test:v30-export`, files `v72-formats` and `v71-stroke`, 88 of 88 (Chrome 44, Edge 44). No scene needed a second draw, and the only settled SVG differences above 2 are V-71's known five at 6.0. `compare-export-pdf.py` was NOT RUN there, because that PC has no Python; the cloud run above is the evidence for the PDF. It passed again, 24 of 24, after the merge with #654 (`166a3b38`).

Not checked: PDF viewers other than PDFium, and SVG viewers other than Chromium.
