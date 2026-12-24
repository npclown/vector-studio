# V-71: first draw of the studio canvas with the trim pipelines (2026-12-24)

Record for V71-A11 of the [V-71 contract](../../plans/viz-v71-stroke-position-contract.md). The times are functional observations, not a benchmark claim.

## All trims created with the renderer (`32efe729`)

Milliseconds from the start of the navigation to the completion of the first submitted GPU work, on the empty default page. Mean of 3 (lowest to highest). `main` is `2d075f65` with 156 pipelines; the branch creates 164.

| Browser | Profile | `main` | `32efe729` |
| --- | --- | --- | --- |
| Chrome 159.0.8154.113 | new | 3280 (3203-3349) | 3338 (3289-3423) |
| Chrome 159.0.8154.113 | reopened | 872 (855-886) | 1260 (1173-1344) |
| Edge 159.0.4402.78 | new | 3578 (3503-3672) | 3544 (3450-3659) |
| Edge 159.0.4402.78 | reopened | 1030 (975-1070) | 1371 (1293-1412) |

On a reopened page the branch is slower in every run; on a new profile the ranges overlap. An earlier set of 3 runs per side, with all `main` runs first, showed the same (Chrome 961 and 1288, Edge 994 and 1416 on a reopened page).

Machine: Ryzen 7 3700X (8 cores), GTX 1660 SUPER, driver 32.0.16.1088. `node tooling/measure-first-draw.mjs --channel chrome,msedge --runs 1 --detail` ran three times per side, alternating, after one discarded warm-up run per side, with nothing else on the GPU. "Reopened" is a second page in the same running browser, not a browser restart. Every line of output is in [main-pc-32efe729-detail.jsonl.txt](main-pc-32efe729-detail.jsonl.txt) (port 4196 is `main`, 4197 the branch) and, for the earlier set, [main-pc-32efe729.jsonl.txt](main-pc-32efe729.jsonl.txt).

## Cause

Most of the added time is in pipelines that `main` creates too. On a reopened page, `e39-mesh-stencil-winding`, `-union`, `-joint-stroke` and `-joint-fill`, which are requested before the first trim, take 4 to 6 ms each on `main` and 46 to 59 ms on the branch in every run. That is close to their time on a new profile (56 to 75 ms). So they look compiled again rather than read from the browser's shader cache, as if the 8 extra pipelines no longer fit beside the 156. The browser does not report cache hits, so this is an inference.

The page's own work is an unlikely cause: in the cloud container on SwiftShader, three alternating runs per side of the same two builds gave 3068 to 3171 ms on `main` and 3147 to 3229 ms on the branch for a reopened page, a difference of about 50 ms ([output](container-32efe729-detail.jsonl.txt); port 4301 is `main`, 4302 the branch).

## Trims created on demand (V71-K3c)

NOT RUN yet. An empty document then requests the same pipelines as `main`. The main PC compares the branch with a `main` that has V-64, which alone makes the first draw earlier, before the merge. It also compares `pipelineEnd`, because with V-64 the first draw of an empty page no longer waits for the later groups. The result is added here.
