# V-64: staged first draw of the studio canvas (2026-12-24)

Record for V64-A6 to A8 of the [V-64 contract](../plans/viz-v64-staged-first-draw-contract.md). The times are functional observations, not a benchmark claim.

## First draw on the main PC (V64-A6)

Milliseconds from the start of the navigation to the completion of the first submitted GPU work, on the empty default page. Mean of 4 (lowest to highest).

| Browser | Profile | `98257c4` (`main`) | `4b42dd6` (V-64) |
| --- | --- | --- | --- |
| Chrome 159.0.8154.113 | new | 3320 (3256-3394) | 1300 (1248-1387) |
| Chrome 159.0.8154.113 | reopened | 879 (872-888) | 512 (495-548) |
| Edge 159.0.4402.78 | new | 3478 (3436-3527) | 1279 (1229-1335) |
| Edge 159.0.4402.78 | reopened | 1025 (981-1053) | 555 (537-582) |

The slowest open with the change was faster than the fastest one without it in every row, so V64-A6 is met.

The last of the 156 pipelines is finished at about the same time on both sides (on a new profile about 3.3 s in Chrome and 3.5 s in Edge). The gain is an earlier first frame, not less pipeline work: a document that needs a later group, such as text, effects or blend modes, still waits for that group and gains less. Such a document was not timed on the main PC.

Machine: Ryzen 7 3700X (8 cores), GTX 1660 SUPER, driver 32.0.16.1088. `node tooling/measure-first-draw.mjs --channel chrome,msedge --runs 2` ran for `98257c4`, `4b42dd6`, `98257c4`, `4b42dd6` from 03:51 to 03:53 UTC, after one discarded warm-up run per side, with no other GPU work and no user input. "Reopened" is a second page in the same running browser, not a browser restart. Every line of output is in [v64/main-pc-4b42dd6.jsonl.txt](v64/main-pc-4b42dd6.jsonl.txt); port 4196 is `98257c4` and port 4197 is `4b42dd6`.

## Headed runs on the main PC

- V64-A7, `test:v64-first-draw` at `4b42dd6`: 2/2 in Chrome and 2/2 in Edge.
- V64-A8, `pnpm test:headed --tier 2` at `4b42dd6` (03:55 to 04:26 UTC): 381/381 in 13 stages, no failed, flaky or skipped test, no user input recorded. gpu 129 (Chrome only at this tier, so NOT RUN in Edge); in Chrome and Edge each p5 2, m1 1, m2 6, m3 1, m4 5, m5 5, m6a 13, m6b 19, m6c 50, m6c typing 4, m7 2 and m8 18.

The headed runs were not repeated after the later sync with `main` (#631, #634, #635 and what followed), which does not touch the renderer packages; the merged tree has CI and a cloud run of `test:v64-first-draw`.
