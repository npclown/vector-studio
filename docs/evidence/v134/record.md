# V-134 record: image adjustments

Contract: [V-134](../../plans/viz-v134-image-adjustments-contract.md).

## U1, cloud, 2026-12-27

Linux container, no GPU: Chromium from Playwright, SwiftShader for WebGPU.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v134-swiftshader` | A04, limit 2/255 | 3 passed; pixel ratio 1 with 31 sets of values, 1,962,920 probes, and ratio 2 with M1 to M3, 762,252 probes; worst 0.50/255 |
| `pnpm test:v32-swiftshader` | A05, more than it asks in the cloud | 6 passed |
| `pnpm test:v133-swiftshader` | A05, more than it asks in the cloud | 6 passed |

![A drawn landscape sixteen times: without values and with each of the seven values up, then mixed and with each value down](adjustments.png)

The picture is the canvas of the E23 check page at pixel ratio 2. Upper row: without values, then exposure, contrast, saturation, temperature, tint, highlights and shadows at 0.7, each alone. Lower row: M1, then the same seven at -0.7. All sixteen draw one texture.

After `main` with V-135 (faa652e1) was merged in, on the merged tree:

| Check | Result |
| --- | --- |
| `pnpm run test:unit` | 10,617 passed, 20 skipped |
| `pnpm test:v134-swiftshader`, with two tests more: the mixed sets in a layer and in an effect layer | 5 passed, limit 2/255 |
| `pnpm test:v133-swiftshader`, `v85`, `v32` | 6, 3 and 6 passed |
| `pnpm test:v64-first-draw` on SwiftShader | 6 passed |

## U1, main PC

First drawing, d628d27f (A) against d8dc4cb7 (0), 2026-12-27, before V-135, five runs a side after a discarded warm-up, medians of `firstDrawn` in ms, limit +100 ([raw lines](first-draw-1.jsonl.txt); the first line of each build, browser and state is the warm-up; `B` there is the prototype 8e179a9a, which was not kept): **MISSED in three of four cases.**

| | A: median (range) | 0 | Difference |
| --- | --- | --- | --- |
| Chrome, new profile | 1256 (1227 to 1335) | 1275 (1147 to 1296) | -19 |
| Edge, new profile | 1360 (1271 to 1371) | 1236 (1217 to 1311) | **+124** |
| Chrome, reopened | 694 (677 to 711) | 585 (569 to 592) | **+109** |
| Edge, reopened | 740 (729 to 757) | 624 (611 to 675) | **+116** |

The cause of the reopened misses is in the [V-135 record](../v135/record.md). It does not explain Edge's new profile, for which no cause was looked for; the second measurement makes that comparison again.

NOT RUN yet at the present head: the first drawing (A05), the headed tier 3 run, with the repaired `e3-a04-readback` that V135-A08 waits for, the three suites run separately and the old build (A01).
