# V-71 U3 stroke position from the document, in a container

Contract: [V-71](../../plans/viz-v71-stroke-position-contract.md), V71-A06 (through the projector), A09 and A10, container half. Functional evidence, no performance claim. The headed runs on the main PC are a separate record.

- Date: 2026-12-24. Revision: A06 and A10 at db2c6b0a, A09 at the commit that adds the gradient fixture; both on main e1002d49. Environment: cloud container, headless Chromium 159.0.8154.112 on SwiftShader's Vulkan, 4x MSAA, DPR 1; next-host built with `pnpm build`, geometry WASM with `pnpm build:kernel`.
- Shapes: `tests/support/v71-stroke-documents.ts` makes 21 documents with the editor's commands, each inside and outside: A06's list, and an instance's border. The oracle is V71-G1's, `tests/support/v71-stroke-oracle.ts`.

| Check | Command | Result |
| --- | --- | --- |
| A06: the projected documents on the canvas at zoom 1.3 and 3 | `pnpm test:v71-swiftshader -g projector` | 2/2 passed; colours within 0.5/255 (limit 2) |
| A09: exported PNG at 1x and 2x | `pnpm test:v30-export v71-stroke` | 2/2 passed; colours within 1.0/255 (limit 6); with fill and stroke on one node, an outside stroke's seam is 255 (limit 254) and an inside stroke's 0 (limit 1), but for the two pixels below |
| A09: exported SVG drawn by the browser at 1x and 2x | same | colours within 1.0/255 (limit 6), the 20-unit square with a 10-unit outside stroke uncut; seams recorded only |
| A10: the menu in the studio | `pnpm test:v71-stroke-position` | 1/1 passed |

Recorded seams (contract section 11), worst pixel at 1x and 2x: in an SVG with an edge at a fractional pixel, up to 101/255 of the fill's colour around an inside stroke, and 191/255 where an outside stroke meets its fill. In a PNG of a frame, an instance or stacked fills, 64/255 and 176/255. On the canvas all of these are 0 and 255.

A09 also draws the rotated rectangle with a red image in place of the red fill. In the PNG a tiled image's seam against an outside stroke is 255 (limit 254), and that of an image that ends at the shape's edge is 247 at worst (limit 240; contract section 11 has a worse case outside these fixtures). The same rectangle with a gradient fill of the same red keeps the plain limits; the painter before the review failed that fixture and the image ones.

**PDF (V72-A03).** The scenes of `tests/v30-export/v72-formats.spec.ts`, drawn by PDFium and compared with the PNG by `tooling/compare-export-pdf.py`, at the commit that adds this paragraph: all 18 passed. `aligned-strokes`: pixel 2.6 (limit 8), block 2.8 (limit 16). `inside-stroke-over-fill`: pixel 45.0 (limit 64), block 3.2.

**The two pixels.** At 2x, two corners of the rotated rectangle show 38/255 of the red fill under the inside stroke. A plain opaque Canvas 2D stroke of the same rectangle, without V-71's code, covers those two pixels to 192/255 in the same browser with GPU rasterization, and to 255 without it, so the browser misses one of four samples where two sides of the stroke join.

![The studio with an outside stroke chosen in the Stroke section](u3-studio.png)
