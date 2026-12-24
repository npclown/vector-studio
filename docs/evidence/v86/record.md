# V-86 several strokes on one layer

Contract: [V-86](../../plans/viz-v86-multiple-strokes-contract.md), V86-A06 to A08, and A09. Functional evidence, no performance claim.

## In a container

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

## On the main PC

- Date: 2026-12-24. Revision: eec4be1b, on main e62757a3. Headed Chrome and Edge.
- Result: 188 of 188 tests passed over the requested suites: `test:v86-multiple-strokes`, the GPU spec `tests/gpu/v71-stroke-position.spec.ts`, `test:v30-export` (`v71-stroke` and `v72-formats`), `test:v71-stroke-position`, `test:v75-outline-simplify`, `test:v35-next-host`, `test:v37-next-host`, `test:v39-styles`, `test:v53-flip`, `test:v54-copy-style`, `test:v62-panel-names`, `test:m4-next-host` and `test:m8-next-host`.
- That covers the headed half of V86-A06 and A08, and A09.
- Per browser: v86-multiple-strokes 1, GPU spec 6, v30-export 38, v71-stroke-position 1, v75 5, v35 3, v37 1, v39 5, v53 5, v54 1, v62 5, m4 5, m8 18, together 94.
- Worst settled colour difference of the exported PNG and SVG: 0.5/255 for the layers with three strokes (limit 6). The only lines above 2 are V-71's five fixtures of a rotated rectangle with an inside stroke in an SVG at 2x, at 6.0 on one pixel, as in [V-71's record](../v71/u3-main-pc.md).
- The PC's keyboard was in use during the run; nothing failed.
