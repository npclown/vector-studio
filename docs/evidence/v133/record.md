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

### The two failures: `tests/gpu/e3-a04-readback.spec.ts`, INCONCLUSIVE

- It is one test, "E3-U4 GPU model check and E3-PC12", in both browsers. It gave no result: `page.evaluate` stopped with "Execution context was destroyed, most likely because of a navigation" at line 127, after 34.5 minutes in Chrome and 29.3 in Edge.
- Alone on the base 79d5f53b it stops the same way in both browsers, after about 25.5 minutes with at least 9 GB of memory free. So the stop does not come from this change. Its cause was not found, and there is no complete result of this test on the main PC for the head or the base.
- What the change could affect there, by reading: the test's shader is `MESH_FILL_SHADER`, and neither it, `packages/geometry-*`, the playground page nor the test's own files changed. Of the modules the test loads, `contracts/src/scene.ts`, `paint-records.ts`, `scene-validation.ts` and `text-atlas.ts` in `renderer-core` changed, only in the gradient kinds they name; the test's cases hold no gradient.
- A run on the laptop, where this test passed on 2026-11-10 with a 12 GB Node heap ([E41 exit record](../e41/exit-2026-11-10.md)), is NOT RUN yet.

A05 stays open for this one test; the exception to merge before it is in the [contract's record](../../plans/viz-v133-angular-diamond-gradients-contract.md#13-record).
