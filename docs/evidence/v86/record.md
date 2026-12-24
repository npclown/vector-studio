# V-86 several strokes on one layer, in a container

Contract: [V-86](../../plans/viz-v86-multiple-strokes-contract.md), V86-A06 to A08, container half. Functional evidence, no performance claim. The headed runs on the main PC are recorded below when they have run.

- Date: 2026-12-24. Revision: 51719176, which has main e62757a3 (V-81, V-84). Environment: cloud container, headless Chromium 159.0.8154.112 on SwiftShader's Vulkan, 4x MSAA, DPR 1; next-host built with `pnpm build`, geometry WASM with `pnpm build:kernel`.
- Shapes: `tests/support/v86-stroke-documents.ts` gives a rectangle, an ellipse, a five-pointed star path, a line and a frame with content three strokes: green 16 wide and centred, half-transparent yellow 12 inside, magenta 4 outside. The oracle is V71-G1's, `tests/support/v71-stroke-oracle.ts`, with each stroke's region composited in order.

| Check | Command | Result |
| --- | --- | --- |
| A06: canvas at zoom 1.3 and 3 | `V71_CHROMIUM=<chromium> pnpm test:v71-swiftshader -g V86` | passed; colours within 0.5/255 (limit 2) |
| A06: exported PNG and SVG at 1x and 2x | `M8_NEXT_HOST_CHROMIUM=<chromium> pnpm test:v30-export v71-stroke -g V86` | passed; colours within 0.5/255 (limit 6) |
| A07: PDF against the PNG | `tooling/compare-export-pdf.py`, scene `multiple-strokes` | passed; pixel 3.0 (limit 8), block 3.0 (limit 16) |
| A08: the panel in the studio | `M8_NEXT_HOST_CHROMIUM=<chromium> pnpm test:v86-multiple-strokes` | 1/1 passed |

**Dashes in a PDF.** The A07 scene has no dashed stroke. With one, PDFium leaves a notch at the corner where a closed outline starts, when the last dash ends there, while the PNG joins the last dash to the first. One centred dashed stroke alone does the same, so it is a difference between the PDF viewer and Canvas 2D that V-72 already had, not one of this item.

![The studio with three strokes on the left rectangle](u3-studio.png)
