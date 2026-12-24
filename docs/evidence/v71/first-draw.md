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

At `11766aa3` an empty document requests the same 156 pipelines as `main`. The baseline is V-64's branch at `4b42dd6` (merged as #632), because V-64 alone makes the first draw earlier. Same machine and command as above, 3 alternating rounds after one discarded warm-up per side; mean (lowest to highest) in ms.

| Browser | Profile | `firstDrawn`, `4b42dd6` | `firstDrawn`, `11766aa3` | `pipelineEnd`, `4b42dd6` | `pipelineEnd`, `11766aa3` |
| --- | --- | --- | --- | --- | --- |
| Chrome | new | 1317 (1292-1331) | 1344 (1324-1371) | 3318 (3271-3352) | 3344 (3322-3368) |
| Chrome | reopened | 511 (500-530) | 524 (518-532) | 855 (833-888) | 909 (865-989) |
| Edge | new | 1252 (1232-1268) | 1264 (1223-1324) | 3487 (3475-3497) | 3499 (3470-3551) |
| Edge | reopened | 578 (574-584) | 550 (538-563) | 1026 (1017-1045) | 1010 (986-1033) |

The added 330 to 420 ms on a reopened page are gone. The remaining differences are small and go both ways: `firstDrawn` is later by 12 to 27 ms in three rows and earlier by 28 ms in the fourth, and only that fourth row's ranges do not overlap. Three rounds cannot tell such differences from noise. Every line of output is in [main-pc-11766aa3-detail.jsonl.txt](main-pc-11766aa3-detail.jsonl.txt) (port 4196 is `4b42dd6`, 4197 the branch).

NOT RUN: the time for a document that uses an inside or outside stroke, which still needs the trims.
