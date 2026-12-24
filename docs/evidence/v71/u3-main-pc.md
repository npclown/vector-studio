# V-71 U3 on the main PC

Contract: [V-71](../../plans/viz-v71-stroke-position-contract.md), V71-A06 (through the projector), A09 and A10. Functional evidence, no performance claim.

- Date: 2026-12-24. Revision: b58a4800, a fresh clone, installed and built; the only changed files were the Playwright configurations, with port 4196 instead of 4194. Headed Chrome and Edge, GTX 1660 SUPER.
- Result: 98 of 98 passed. In each browser: `test:v71-stroke-position` 1/1, `test:v30-export` 20/20, `test:m4-next-host` 5/5, `test:m8-next-host` 18/18, and the GPU spec `v71-stroke-position` 5/5.
- Again after the merge with V-72's PDF writer and V-75's `outlineStrokes`, at fbfde25d: 112 of 112. In each browser: `test:v30-export` 51/51 and `test:v75-outline-simplify` 5/5. A09 gave the same values.

**A09, exported PNG and SVG** (26 fixtures inside, 27 outside, at 1x and 2x). Away from the edges, colours are exact but for 0.5/255 at opacity 0.5, up to 1.0/255 with a gradient stroke, and the pixel below. No seam failed its limit.

**One pixel at the limit.** The SVG of the rotated rectangle with an inside stroke, drawn at 2x, differs by 6/255 at one pixel, and the limit is 6. Both browsers show it in the same place, with each of the five fills: pixel (151, 46) is `0,6,0` and should be black. The rectangle's right corner lies at (150.74, 47.31), so the pixel is outside the shape, 0.41 px from the corner at its nearest point. It holds a trace of the stroke and none of the fill, so it is not the seam of section 11.

- Read as: the browser's GPU raster softens the edge of a clip path by a fraction of a pixel, which at a sharp corner reaches the next pixel. The file is right: the clip path is the rectangle itself.
- Not proven: the same SVG gives 0 there in the container in five configurations (software raster, and SwiftShader with several antialiasing settings), so this rests on the pixel's place and colour, not on a reproduction.
- The limit stays at 6. The value is the same in every run so far, so the check passes, without any margin; another GPU could exceed it.
