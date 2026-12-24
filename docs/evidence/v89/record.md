# V-89 dashed corners in an exported PDF

Item: [V-89](../../plans/d9-visualization-track.md#status-index), against V72-A03 of the [V-72 contract](../../plans/viz-v72-export-formats-contract.md). Functional evidence, no performance claim.

- Date: 2026-12-24, on main 05ca0ffb. Environment: cloud container, headless Chromium 159.0.8154.112 on SwiftShader, pypdfium2 5.16.0.
- Scene `dashed-corners` in `tests/v30-export/v72-formats.spec.ts`: six rectangles (miter and round joins, butt and round caps, inside, outside, a gap at the start), a triangle with square caps and an ellipse, all but one half transparent.

| Check | Without the change | With it |
| --- | --- | --- |
| `tooling/compare-export-pdf.py`, `dashed-corners` | FAIL: pixel 114.9 (limit 8), block 114.9 (limit 16) | PASS: pixel 0.1, block 3.2 |
| The other 21 scenes | PASS | PASS |
| `V-89 the SVG of dashed corners is the PNG` | PASS: 0.00/255 (limit 6) | PASS: 0.00/255 |

The SVG needed no change. Drawn by Chromium, dashed closed outlines from an SVG and from Canvas 2D were also equal in a separate comparison of 288 cases (four shapes, three caps, three joins, four patterns, two scales).

Not checked: PDF viewers other than PDFium, and SVG viewers other than Chromium.
