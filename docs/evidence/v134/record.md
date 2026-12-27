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

### Second measurement, d8083115, 2026-12-27: A05's first drawing MET

By the rule in A05: forty opens a build after a discarded warm-up, new and reopened, production builds, limit +100 ms. Against faa652e1 16:04:51 to 16:20:16 KST, against d8dc4cb7 16:20:25 to 16:37:44. One attempt each, exit 0, no repeat; these and the watcher's entry below are as the session on the PC reported them. The medians below were computed again from the raw lines and equal the tool's ([faa652e1](first-draw-2-vs-faa652e1.jsonl.txt), [d8dc4cb7](first-draw-2-vs-d8dc4cb7.jsonl.txt)). The last column is the approximate standard error of the difference.

| Base | Case | d8083115: median (range) | Base: median (range) | Difference | Error |
| --- | --- | --- | --- | --- | --- |
| faa652e1 | Chrome, new profile | 1150.5 (1022 to 1336) | 1190 (1006 to 1381) | -39.5 | 25 |
| faa652e1 | Chrome, reopened | 436 (375 to 472) | 437 (387 to 469) | -1 | 6 |
| faa652e1 | Edge, new profile | 1246 (1138 to 1388) | 1265 (1137 to 1358) | -19 | 16 |
| faa652e1 | Edge, reopened | 450 (405 to 507) | 446 (425 to 505) | +4 | 5 |
| d8dc4cb7 | Chrome, new profile | 1167.5 (982 to 1333) | 1141.5 (1026 to 1330) | +26 | 24 |
| d8dc4cb7 | Chrome, reopened | 438.5 (387 to 506) | 589 (520 to 631) | -150.5 | 6 |
| d8dc4cb7 | Edge, new profile | 1275.5 (1141 to 1407) | 1256.5 (1165 to 1348) | +19 | 14 |
| d8dc4cb7 | Edge, reopened | 445 (413 to 497) | 612.5 (549 to 678) | -167.5 | 6 |

- Builds: d8083115 on port 4196, faa652e1 on 4197, d8dc4cb7 on 4198. Pipelines 116, 116 and 156. Cache bytes: 4196 4,385,664, 4197 4,331,684, 4198 6,385,888.
- Edge's new profile, +124 ms with five opens a side, is +19 ms with forty. No cause was looked for or removed, and the build measured is a later one.
- At 16:05:25, in the first minute, the watcher logged a change of the front window that cleared within the same second, with no key or mouse input for over 5 minutes. The window is unknown; the run was not stopped and every open counts. The first file was read while the second measurement ran, after its own tool had ended.

Old build (A01), headless Chrome and Edge, d8dc4cb7, as the session on the PC reported it (no log is kept): `page.json` as a file is refused with "That file was saved by a newer version of Vector Studio and cannot be opened here."; as a stored document the page says "Saved by a newer version of Vector Studio. Not opened; the stored copy is kept." Neither offers Discard; the open document, the store and the file are unchanged, the stored text also after a reload and after drawing. d8083115 then opens the same store with the same picture and bytes.

### Headed, main PC, d8083115, 2026-12-27 and 28

**Tier 3: 578 passed, 0 failed**, in headed Chrome and Edge. The counts and times are as the session on the PC reported them; no raw log is kept but the readback's. The times of the next-host stages were not reported.

| Check | Result |
| --- | --- |
| Tier 3, `gpu-corpus` | 24 passed, in six runs of 4 (19:13 to 00:35 KST) |
| Tier 3, `test:gpu` without `e3-a04-readback` | 300 passed, in six shards of 50 (00:35 to 01:25) |
| Tier 3, the 12 next-host stages | 252 passed |
| Tier 3, `e3-a04-readback`, on its own at the end | 2 passed, Chrome 01:52 to 03:45, Edge 03:45 to 05:38 |
| Run separately: `pnpm test:v64-first-draw`, `test:v83-image-crop`, `test:v68-instance-image` | 12, 2 and 2 passed |

- `e3-a04-readback` finished on the main PC for the first time since it was repaired; its figures are in the [V-139 record](../v139/record.md#full-set-on-the-main-pc). With it V135-A08 is met.
- Not counted: runs cut off by a movement of the cursor (the Chrome run of `fringe-4x` was cut five times before its full run; no cut run printed a failure), and a first tier 3 attempt, 15 passed and 9 failed on a missing Playwright file, because Windows Storage Sense deleted `node_modules` from the clone in Temp at 16:53 while it ran.
- The counted tier 3 ran from 17:09 in a new clone on drive D. The first drawing, A01 and the three separate suites used the clone in Temp, at the same commit, and had ended before the deletion.
- In the clones alone: `a08-expected-status.json` made again for that PC's WASM, and port 4196 instead of 4194 in the Playwright configs. Lowest free disk 65.2 GB, lowest free memory 9.8 GB.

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

## U3, cloud, 2026-12-28

Linux container, no GPU: Chromium from Playwright on SwiftShader, headless. Branch on U2's head 4f6653fd; it was brought onto `main` with U2 (6ba3f84a) after these runs.

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run tests/unit/v134-adjust-ui.test.ts` | A09, but the filter on the crop picture, which A10 reads | 11 passed |
| `pnpm test:v134-image-adjust` | A10 | 3 passed: the canvas against `adjustColor` at most 0.50/255 (limit 2) for each field at 60 and -60, M1 to M3 and after a reload; the PNG from the panel 1.09, its SVG as Chromium draws it 1.76 (limit 6); the crop picture 1.38 and the thumbnail 1.76 (limit 6) |
| `pnpm run test:unit` | A11, nothing else moved | 10,641 passed, 20 skipped, before the review's corrections; after them the 19 files on the panel, the crop, images on instances and the public exports, 408 passed |
| `pnpm test:v83-image-crop`, `test:v68-instance-image`, `test:v62-panel-names`, `test:v92-number-fields` | nothing else moved | 1, 1, 5 and 5 passed |

![The panel with the seven adjustment fields under an image fill, and the first of three images adjusted](panel.png)

![Crop mode on the adjusted image: the faint part outside the shape has the colours of the part inside](crop-mode.png)

A10 in headed Chrome and Edge is in the next section.

## U3, main PC, 2026-12-28

Windows, headed Chrome and Edge, head ddae1bac, 06:13:00 to 06:16:31 KST: **66 passed, 0 failed**, no repeats. The only difference from the commit was the port in the Playwright configurations (4196 instead of 4194, where the user's editor runs). Nothing was run on the base.

| Suite | Passed, both browsers together |
| --- | --- |
| `pnpm test:v134-image-adjust` (A10) | 6 |
| `test:v83-image-crop` | 2 |
| `test:v68-instance-image` | 2 |
| `test:v62-panel-names` | 10 |
| `test:v92-number-fields` | 10 |
| m8-next-host, against the M8-A14 baseline | 36 |

The readings of A10 are the same in both browsers ([all lines](u3-main-pc-lines.txt)). The passed counts are as the PC session reported them; no test log is kept.

| Reading | Worst | Limit |
| --- | --- | --- |
| Canvas against `adjustColor`: each field at 60 and -60 | 0.90/255 (temperature and tint) | 2 |
| Canvas after each undo and after "Reset adjustments" | 0.40/255 | 2 |
| Canvas, M3; three sets of values, the file chosen again, read back | 0.84/255; 0.88/255 each | 2 |
| Crop mode, inside the shape | 0.84/255 (M3) | 6 (the test holds both parts to one limit) |
| Crop mode, the faint picture outside it | 1.38/255 (a value typed in the mode) | 6 |
| Thumbnail | 1.76/255 | 6 |
| PNG from the panel | 1.09/255 | 2 |
| SVG from the panel, as each browser draws it | 1.81/255 (the instance's override) | 6 |

The test looks only at the header of the panel's PDF and at its three images, not at its colours; those are A06's. The screenshots of the panel, crop mode and the instance's override were looked at; the last one is below. Shadows, the seventh field, stands alone in its row and is as wide as the panel; it was left so.

![An instance with its own image values under "Layer overrides", in Edge](override-edge.png)
