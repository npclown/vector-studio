# V-133 record: angular and diamond gradients

Contract: [V-133](../../plans/viz-v133-angular-diamond-gradients-contract.md).

## U1, cloud, 2026-12-27

Linux container, no GPU: Chromium from Playwright, SwiftShader for WebGPU.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v133-swiftshader` | A04, limit 2/255 | 6 passed; 76 scenes (rectangle, rectangle stroke, path, path stroke and text; straight, sheared under a rotated parent, zoomed, clipped, in a layer, each spread; pixel ratios 1 and 2), 845 to 92,135 probes a scene, worst 0.70/255 |
| `pnpm test:v85-swiftshader` | A05, limit 3/255 | 3 passed; worst 0.73/255, as in the V-85 record |
| `pnpm test:v32-swiftshader` | A05, more than it asks in the cloud | 6 passed |

![Angular (top) and diamond (bottom) gradients on a rectangle, a stroke and text](gradient-kinds.png)

The picture is the canvas of the E23 check page at pixel ratio 2, with one colour at the first and the last stop, so the angular gradient shows no seam.

## U1, main PC, 2026-12-27

Windows, headed Chrome and Edge, head cbf83370 against base 79d5f53b.

- `pnpm test:v85-text-gradient` 6 passed, `pnpm test:v64-first-draw` 4 passed.
- Old build (A01): 79d5f53b refuses the revision 9 file and the stored document with its newer-version messages, offers no Discard, and the stored text is unchanged after a reload and after drawing. The head restores it with the same picture, text and file bytes.
- First drawing (A05) in ms, `tooling/measure-first-draw.mjs`, five runs a side in alternation after one discarded warm-up ([raw output](first-draw-cbf83370.jsonl.txt), whose first 8 lines are the warm-ups):

| Browser | Profile | Base, median (range) | Head, median (range) | Difference |
| --- | --- | --- | --- | --- |
| Chrome | new | 1136 (1070 to 1221) | 1226 (1199 to 1234) | +90 |
| Chrome | reopened | 534 (513 to 546) | 594 (554 to 616) | +60 |
| Edge | new | 1276 (1238 to 1342) | 1240 (1237 to 1325) | -36 |
| Edge | reopened | 569 (559 to 581) | 610 (594 to 647) | +41 |

156 pipelines and 42 shader modules on both sides. Within the limit of 100 ms, by only 10 ms in a new Chrome profile. The reopened page draws later in both browsers with no overlap of the ranges, so part of the cost is real; the longer paint and text modules are the likely cause, which was not tested.

- Tier 3 (`pnpm test:headed --tier 3`): **566 passed, 2 failed**. `tests/gpu/v133-gradient-kinds.spec.ts` 12 passed, worst 0.73/255 (A04, limit 2). E23, V-32 and the M8-N3 row are in the passing part.

| Suite | Passed | Failed |
| --- | --- | --- |
| gpu-corpus | 24 | 0 |
| gpu | 290 | 2 |
| p5 | 4 | 0 |
| m1, m2, m3, m4, m5 | 2, 12, 2, 10, 10 | 0 |
| m6a, m6b, m6c rest, m6c typing | 26, 38, 100, 8 | 0 |
| m7, m8 | 4, 36 | 0 |

### The two failures: `tests/gpu/e3-a04-readback.spec.ts`, INCONCLUSIVE on the main PC, passed on the laptop

- It is one test, "E3-U4 GPU model check and E3-PC12", in both browsers. It gave no result: `page.evaluate` stopped with "Execution context was destroyed, most likely because of a navigation" at line 127, after 34.5 minutes in Chrome and 29.3 in Edge.
- Alone on the base 79d5f53b it stops the same way in both browsers, after about 25.5 minutes with at least 9 GB of memory free. So the stop does not come from this change. Its cause was not found then, and there is no complete result of this test on the main PC for the head or the base.
- What the change could affect there, by reading: the test's shader is `MESH_FILL_SHADER`, and neither it, `packages/geometry-*`, the playground page nor the test's own files changed. Of the modules the test loads, `contracts/src/scene.ts`, `paint-records.ts`, `scene-validation.ts` and `text-atlas.ts` in `renderer-core` changed, only in the gradient kinds they name; the test's cases hold no gradient.
- On the laptop, where this test passed on 2026-11-10 with a 12 GB Node heap ([E41 exit record](../e41/exit-2026-11-10.md)), it stopped the same way at b3c8b6f6 on 2026-12-27. Chrome there refuses an answer that is too large. On the main PC that cause is inferred from the same message. The repair is in the [V-139 record](../v139/record.md).

The full set then passed on the laptop in Chrome and Edge on 2026-12-27, at main b3c8b6f6, which holds U1, with the repaired test as an untracked copy ([V-139 record](../v139/record.md#full-set-on-the-laptop)). A05 is closed on that, with the departure that this one test ran on the laptop and not on the main PC; the decision is in the [contract's record](../../plans/viz-v133-angular-diamond-gradients-contract.md#13-record).

## U2, cloud, 2026-12-27

Linux container, no GPU: Chromium from Playwright (`M8_NEXT_HOST_CHROMIUM`), pypdfium2 for the PDF.

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run tests/unit/v133-exports.test.ts` | A07, A09, A13 | 36 passed |
| `pnpm test:v30-export v133-gradients` | A06, limit 2/255 | 40 passed with A08; PNG against `paintColorAt` at most 1.70/255 |
| the same run | A08, limit 4/255 | SVG against PNG at most 3.98/255 for the angular scenes (a stop of alpha 0.5) and 4.00 for the diamond ones (rotated parent); no uncovered pixel; the slow diamonds change by at most 2.00/255 from pixel to pixel, limit 3 |
| the same run, more than A08 asks | three cycles of `reflect` and `repeat`, limit 8/255 | SVG against PNG at most 4.00/255 |
| the same run, more than A08 asks | a 250 px inside stroke of 1000 × 700 px, and a miter limit of 1,000, limit 4/255 | SVG against PNG at most 2.00/255 |
| `V72_OUTPUT_DIR` files with `tooling/compare-export-pdf.py` | A09, limit 16/255 | 26 of 26 scenes pass; `gradients-angular` 3.0/255, `gradients-diamond` 11.0/255 |

- Between 4 and 8 px from an angular centre A08 allows 8/255 in this comparison (amended 2026-12-27); the worst there is 6.91/255 (a stop of alpha 0.5). The measurements behind the change are in the [contract's record](../../plans/viz-v133-angular-diamond-gradients-contract.md#13-record).
- Six tests of `tests/v30-export/v45-effects.spec.ts` (shadows and blurs) fail in this container. On the base d8dc4cb7 the same spec also gives 6 failed and 10 passed, with the same readings above the limit (4.66, 6.26, 6.85, 10.77 and 6.04/255), so they do not come from this change; the software canvas there blurs differently (V-45). The headed run below passes them.
- Not checked: programs other than Chromium and PDFium drawing the files (Firefox, Safari, Inkscape, Illustrator).

## U2, main PC, 2026-12-27

Windows, headed Chrome and Edge, head b5418999.

- `pnpm test:v30-export` with 4 workers: **211 passed, 1 failed** of 212.
  - The failure, in Chrome: `v71-stroke-position.spec.ts` "V71-A09 outside strokes in an exported PNG and SVG" reached its 300 s limit while it waited for the export panel. It takes 27 fixtures through that one limit. Alone with 1 worker it passes in 2.4 minutes, on this head and on main d8dc4cb7. That the limit is short with 4 workers is inferred. The whole suite was not repeated.
- `v133-gradients.spec.ts` passed, with the same readings in both browsers:

| Reading | Worst | Limit |
| --- | --- | --- |
| A06, PNG against `paintColorAt` | 1.71/255 | 2 |
| A08, SVG against PNG | 4.00/255 (diamond, rotated parent); next 3.98 (angular, a stop of alpha 0.5) | 4 |
| A08, 4 to 8 px from an angular centre | 6.89/255 | 8 |
| A08, slow diamonds, step between pixels | 3.00/255 (turned, SVG), else 2.00 | 3 |
| Three cycles of `reflect` and `repeat` | 4.00/255 | 8 |
| Uncovered pixels | 0 | 0 |

- Two of A08's readings lie at their limits. The colours there are whole numbers of 1/255, so the next worse reading would be a failure. The PC's browsers and the container's software drawing give the same worst value for the first, so it does not seem to depend on the GPU; another version of the browser may still draw a pattern otherwise and fail the test. A person would not see such a difference.
- PDF comparison: the PC has no Python, so its files were compared in the container (`tooling/compare-export-pdf.py`; one set, each file from the browser that wrote it last). **24 of 26 scenes pass**, among them `gradients-angular` 10.0 and `gradients-diamond` 10.0 (A09, limit 16). Two miss:
  - `images`: pixel 28.1 (limit 16), block 27.2 (limit 16). A PNG image with transparency loses its blue in the PDF; the PNG export of the scene is right. The cause is not known.
  - `text-list`: pixel 11.0. The script holds this scene to 8, though V72-A03 allows 16 for text.
  - Main d8dc4cb7 writes byte-identical files for both scenes in both browsers (`images.pdf` sha256 143ba07f9cfdfddd…, `text-list.pdf` d6930f92033e8439…), so neither comes from U2. Files written on this PC had not been compared before. V-136 takes both up.

## U3, cloud, 2026-12-27

Linux container, Node 24.22.1, no GPU: Chromium from Playwright, SwiftShader for WebGPU; branch from main 82d4eef8.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:unit` | A10 `tests/unit/v133-gradient-panel.test.ts`, V-62's name and aside tests; A11 `tests/unit/v133-gradient-handles.test.ts` | 10,451 passed, 20 skipped |
| `git diff` of `tests/fixtures/v62-panel` | A10: the regenerated `aside` fixtures | the lines of the two options only, 8 of each |
| `pnpm test:v133-gradients` | A12, limit 2/255 | 4 passed; canvas at most 0.50/255 (18 readings, 3,719 to 36,104 probes each), exported PNG at most 1.48/255 |
| `pnpm test:v91-gradient-handles`, `test:v62-panel-names`, `test:v77-no-colour`, `test:v85-text-gradient` | nothing else moved | 4, 5, 3 and 3 passed |

- The screenshots of `test:v133-gradients` were looked at: the ring, the line, the stems and the squares can be told apart on a green, a white and a black layer, for both kinds; so can the two swatches in the Local styles panel.
- The spec reads the SVG's marks and the PDF's header alone: how those files draw is A08's and A09's.
- After the reviews, with the diamond swatch's lower layer (R2 amended) and three more tests of the handles: the V-133, V-91, V-62 and V-39 unit files, `pnpm build` and `pnpm test:v133-gradients` were run again and pass; the numbers above are those of 2791828f.

## U3, main PC, 2026-12-27

Headed Chrome and Edge at fad8f43d, `--trace off`, 09:23:09 to 09:29:37 KST: 100 passed, 2 failed.

| Suite | Passed, both browsers |
| --- | --- |
| `test:v133-gradients` (A12) | 8 of 8 |
| `test:v91-gradient-handles` | 8 of 8 |
| `test:v85-text-gradient` | 6 of 6 |
| `test:v62-panel-names` | 10 of 10 |
| `test:v77-no-colour` | 4 of 6 |
| `test:v39-styles` | 16 of 16 |
| `test:m4-next-host` | 10 of 10 |
| `test:m8-next-host` | 36 of 36 |

- The two failures are one test in both browsers, V77-A5 (`tests/v77-no-colour/v77-no-colour.spec.ts`): the darkest pixel of the covered colour picker is 117, expected at least 118. A repeat reads 117 again, and so does a build of d762b948, which is main 82d4eef8 with #735 and without U3. So it does not come from U3; the cause is the browser's drawing of CSS gradients on the GPU ([V-137's record](../v77/gradient-rounding.md)).
- Six of the Chrome screenshots were looked at on the PC: the ring, the line and the squares are visible on the white layer for both kinds, "Spread" shows for the diamond only, and two stops at one position show the upper marker alone.
- The branch was then synced with main b3c8b6f6 (#735). Its two changes in product code are the alpha option of the image decode in `export-painter.ts` and a comment in `image-source.ts`; none of these suites exports an image, so the run stands for the synced branch.
