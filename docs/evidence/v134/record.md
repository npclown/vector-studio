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

## U2, cloud, 2026-12-27

Linux container, no GPU: Chromium from Playwright (`M8_NEXT_HOST_CHROMIUM`), pypdfium2 5.16.0 for the PDF. Branch on U1's head d8083115.

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run tests/unit/v134-exports.test.ts` | A07, A06 (cache, PDF images) | 13 passed |
| `pnpm test:v30-export v134-adjust` | A06, limit 2/255 | 10 passed with A08; PNG against `adjustColor` at most 1.28/255 over each value alone at -1, -0.5, 0.5 and 1, M1 to M3 at 1x and 2x, several sets at once, under a drop shadow and under a layer blur |
| the same run | A08, limit 6/255 | SVG as Chromium draws it against the PNG at most 2.00/255 |
| `pnpm test:v30-export v72-formats` | A06, JPEG by V72-A01's rule (6 and 16/255) | flat blocks at most 4.00/255, means at most 2.01/255 |
| `V72_OUTPUT_DIR` files with `tooling/compare-export-pdf.py` | A06, limit 16/255 | all 28 scenes pass; `adjusted-images` 10.0/255 (its JPEG with exposure -0.5 and saturation -0.4; with M3 the JPEG reads 26/255, contract section 12), the two pages of `adjusted-pages` 2.0/255 each |
| `pnpm test:v30-export`, the other files | nothing else moved | all pass but six tests of `v45-effects.spec.ts`, which fail in this container without the change too ([V-133's record](../v133/record.md)) |

- The rule over 4,096 × 4,096 px takes 1.0 to 1.5 s in Node here, a feasibility reading and not a performance record.
- Not checked: programs other than Chromium and PDFium drawing the files.

## U2, main PC, 2026-12-28

Windows, headed Chrome and Edge, head 32e9d85e, 01:25:22 to 01:47:34 KST: `pnpm test:v30-export`, 4 workers, **250 passed, 0 failed**, no repeats. The readings are the same in both browsers.

| Reading | Worst | Limit |
| --- | --- | --- |
| A06, PNG against `adjustColor` | 1.09/255 (M1 at 1x and 2x, and several sets at once at 1x) | 2 |
| A06, under a layer blur and under a drop shadow | 0.84/255 each | 2 |
| A08, SVG against PNG | 2.00/255 (M3, and several sets at once) | 6 |
| A06, JPEG by V72-A01's rule | flat blocks 4.00/255, means 2.04/255 | 6 and 16 |

The PDF files, one set from each browser, were compared in the container (`tooling/compare-export-pdf.py`, pypdfium2 5.16.0), since the PC has no Python: **28 of 28 scenes pass in both sets**; `adjusted-images` 10.0/255, the two pages of `adjusted-pages` 1.0 and 2.0/255 (A06, limit 16).
