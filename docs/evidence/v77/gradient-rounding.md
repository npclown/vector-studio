# V-77 evidence: the cover's line reads one level low on a GPU

For criterion V77-A5 of the [V-77 contract](../../plans/viz-v77-no-colour-contract.md#6-record), item V-137. Main PC, 2026-12-27: Windows, GTX 1660 SUPER, headed Chrome 159.0.8154.113 and Edge 159.0.4402.78. [Script](cover-probe.mjs.txt) (rename it to `.mjs` to run it), [console](cover-probe-console.txt), [readings](cover-probe.jsonl.txt), a line per launch without the screenshots (`png`) and one unrelated `chrome://gpu` entry.

Four launches of each browser: as installed, Skia Graphite off, Graphite on, and GPU rasterization off. `chrome://gpu` reported hardware rasterization in the first three and software in the last. Counts of pixels at 117 where the colour drawn is `#767676` (118); no pixel of the cover was darker than 117.

| Drawn | 6 launches with GPU rasterization | 2 launches without |
| --- | --- | --- |
| Studio, the picker with its cover (128 dark pixels) | 1, once 2 | 0 |
| Studio, the cover without its diagonal line | 0 | 0 |
| Plain page, the cover | 3 | 0 |
| Plain page, the cover's border alone; a flat `#767676` box | 0 | 0 |
| Plain page, a gradient from `#767676` to `#767676` (828 pixels) | 22 | 0 |
| Plain page, the cover at a fractional position; without its border; a wide gradient | 3; 2; 12 | 0 |

- Without the cover the darkest value is 1, the picker's own `#010101`. The disabled picker was not probed.
- So the level is lost by the browser's drawing of CSS gradients on the GPU, not by the studio. The low pixels lie on a regular lattice (rows 4 and 12 of the flat gradient, mostly every fourth column), on the plain page the same with both Skia backends, which points to ordered dithering; that is not confirmed.
- In the cloud (software drawing, Chromium 159.0.8154.112) `pnpm test:v77-no-colour` passes 3 of 3; with the value printed it reads 118 for the picker over an image layer and 200 for the disabled one.
- When it began is not known: the test passed on this PC on 2026-12-24, and the browser versions of that run were not compared. Other GPUs were not checked.
