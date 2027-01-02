# V-184: timing tests that failed now and then

Item V-184. Questions [V168-Q10](../../plans/viz-v168-arrowheads-contract.md#12-questions-recommended-option-first-all-a-adopted-추천안-자동-채택-2026-12-30) and [V169-Q11](../../plans/viz-v169-layout-baseline-strokes-stacking-contract.md#14-questions-recommended-option-first-all-a-adopted-추천안-자동-채택-2026-12-30). All numbers are exploratory, not reference runs under `docs/benchmarks/README.md`. Node 24.22.1 everywhere.

## What failed

The logs of the 130 latest finished Validate runs up to 2027-01-02 09:26 UTC (121 passed, 9 failed in "Static, unit and build"):

| Test | Failures | Values |
| --- | --- | --- |
| V168-A05 "take at most half of the time of the united outline" | 3: main 61158d12 and 7329d5b2, #864 | pieces 56.6, 47.2, 41.1 ms against half of the united outline, 56.5, 46.7, 39.1 ms |
| V162-A02 (2) "in the property panel, Export, Import and the styles" | 5: main 5e2ffa9d, 851858e6, f1f3660e, 635dee4f, and 0e52fdb5 of a pull request | "timed out in 30000ms"; the test ran for 32 to 41 s |
| V170-A02 "over 20,000 boxes" | 1: main 1705fcfd | "timed out in 5000ms"; left alone, see the end |

V169-A09 checks its ratio only when `V169_COST=1` is set, so it fails nothing in CI. Its failures are the two of eight runs on the main PC in [V-169's record](../v169/record.md).

## V162-A02: already repaired

The test has no time criterion; the limit only guards against a hang. Its time follows the CI machine: 7.2 to 9 s on the fast ones on 2026-12-30 and on 2027-01-02 alike, 20 to 41 s on the slow ones. So it has not become slower. #856 (0e77d2ce, 2027-01-02 06:29 UTC) raised the limit from 30 to 90 s. The last failure, run 53256127465, is older than that merge; the two slow runs since then that took more than 30 s (35.2 and 36.2 s) passed. V-184 changes nothing there.

## V168-A05: the order of the rounds

The test timed five rounds of the pieces and then five of the united outline, after one untimed projection of the pieces. Both share the stroker, and the first of the five rounds of each are slow because the engine has not optimized the code yet. Medians over 18 runs of a probe alone on Windows CI, in ms:

| | Round 1 | 2 | 3 | 4 | 5 | After ten rounds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Pieces | 26 | 15 | 16 | 15 | 14 | 12 |
| United outline, after the pieces | 65 | 57 | 40 | 35 | 36 | 34 |

So the two medians are taken at different stages of the warm-up. In the middle values that shift is small (15/40 against 12/34). What reaches 0.5 is how much it varies from run to run (the first run alone of job 1: 21 and 37.5 ms, 0.56), and bursts of other work on the machine: one that lasts as long as a block of five hits one side only. Both contribute; how the three failures split between them is not known.

No slowdown: `v168-scene.test.ts` at the commit of V-168 U1 (2415206c) and at main 8dd6c186, four runs of each in turn in the cloud container, gave 24.6 to 29.0 ms and 25.2 to 26.8 ms for the pieces, and 66.9 to 103.4 ms and 68.2 to 82.5 ms for the united outline.

The probe (not committed to `main`) ran in [six Windows CI jobs](https://github.com/npclown/vector-studio/actions/runs/53280668412), in each three times alone and as four copies of the file inside one run of the whole unit suite, so those four are not independent. First it timed as the test did, then it made 30 rounds, each one of the pieces and one of the united outline. Ratio of the medians, bound 0.5:

| Job | As the test did | Alternating, 15 rounds after 5 untimed ones |
| --- | --- | --- |
| 1, alone | 0.56, 0.38, 0.35 | 0.35, 0.34, 0.34 |
| 1, suite | 0.47, 0.30, 0.33, 0.46 | 0.29, 0.41, 0.27, 0.32 |
| 2, alone | 0.34, 0.43, 0.37 | 0.29, 0.30, 0.30 |
| 2, suite | 0.32, 0.28, 0.39, 0.22 | 0.32, 0.26, 0.27, 0.34 |
| 3, alone | 0.38, 0.44, 0.40 | 0.34, 0.33, 0.35 |
| 3, suite | 0.31, 0.41, 0.39, 0.31 | 0.34, 0.33, 0.36, 0.31 |
| 4, alone | 0.34, 0.36, 0.40 | 0.36, 0.35, 0.34 |
| 4, suite | 0.36, 0.55, 0.42, 0.37 | 0.32, 0.34, 0.33, 0.28 |
| 5, alone | 0.26, 0.34, 0.38 | 0.32, 0.35, 0.35 |
| 5, suite | 0.40, 0.39, 0.33, 0.32 | 0.37, 0.30, 0.28, 0.33 |
| 6, alone | 0.37, 0.36, 0.36 | 0.30, 0.31, 0.30 |
| 6, suite | 0.44, 0.36, 0.36, 0.36 | 0.29, 0.29, 0.27, 0.30 |

Two of 42 are over the bound in the old way, one of them alone, and none in the new way. How many rounds are needed, over every place at which that many consecutive rounds can start in the 30, after the first five:

| Rounds | Places | Over 0.5 | Over 0.45 | Highest |
| ---: | ---: | ---: | ---: | ---: |
| 5 | 882 | 1 | 9 | 0.564 |
| 7 | 798 | 0 | 6 | 0.500 |
| 9 | 714 | 0 | 5 | 0.476 |
| 15 | 462 | 0 | 0 | 0.441 |

The places overlap, so they are not independent samples.

## V169-A09: too early passes

The test left out 20 passes and took the median of the next 40. The `baseline` row runs code the plain one does not, and the engine optimizes it later: in the same probe runs, over passes counted from the first, the middle ratio of the 18 runs alone was 1.29 for passes 20 to 60, 1.23 for 60 to 100 and 1.17 from 100 to 200. Ratio `baseline` / plain, bound 1.5:

| Job | Passes 20 to 60 | Passes 100 to 200 |
| --- | --- | --- |
| 1, alone | 1.33, 1.25, 1.32 | 1.18, 1.15, 1.20 |
| 1, suite | 0.97, 1.22, 1.11, 1.16 | 1.01, 1.19, 1.06, 1.15 |
| 2, alone | 1.37, 1.13, 1.42 | 1.25, 1.09, 1.33 |
| 2, suite | 1.28, 1.34, 1.02, 1.75 | 1.21, 1.28, 1.00, 1.46 |
| 3, alone | 1.19, 1.23, 1.24 | 1.22, 1.12, 1.16 |
| 3, suite | 1.18, 1.08, 1.22, 1.20 | 1.13, 1.15, 1.13, 1.16 |
| 4, alone | 1.29, 1.34, 1.19 | 1.18, 1.20, 1.14 |
| 4, suite | 1.16, 1.20, 1.19, 1.31 | 1.15, 1.11, 1.10, 1.15 |
| 5, alone | 1.28, 1.30, 1.30 | 1.14, 1.17, 1.19 |
| 5, suite | 1.24, 1.20, 1.26, 1.24 | 1.15, 1.15, 1.16, 1.17 |
| 6, alone | 1.15, 1.18, 1.30 | 1.13, 1.13, 1.25 |
| 6, suite | 1.29, 1.44, 1.26, 1.26 | 1.20, 1.28, 1.28, 1.19 |

The highest was 1.75 before, in the suite, where the test only logs, and 1.46 now; alone, as the recorded command runs it, 1.42 and 1.33. The ratio of a run uses the upper of the two middle values, as the test does; a middle over several runs in the text and the tables above is the mean of the two, and in the acceptance table below the upper one. The logs of 103 CI runs hold the old ratio from inside the suite: 0.93 to 1.48, middle 1.20.

No run alone was over 1.5 here, so that the warm-up is the cause on the main PC is inferred, not seen; its highest old value there was 1.60.

## Acceptance of the change, 2027-01-02

The tests of commit 2220eba3. Cloud: container with 4 cores. Windows CI: [six jobs](https://github.com/npclown/vector-studio/actions/runs/53283476075) of a temporary workflow. Main PC: Ryzen 7 3700X, reported by the PC session at b19ca7fd (the same test files), fresh clone and build, no suite or browser beside it.

| Check | V168-A05, bound 0.5 | V169-A09, bound 1.5 |
| --- | --- | --- |
| Cloud alone, ten runs | 0.336 to 0.362, pass | 1.11 to 1.23, pass |
| Cloud, whole unit suite, once (14,542 passed, 23 skipped) | 0.326, pass | 1.12, logged only |
| Cloud beside 8 busy, allocating processes, five runs | 0.279 to 0.337, pass | not asked |
| The old test beside the same load, in turn with it | 0.260 to 0.419, pass | not asked |
| Work doubled (not committed), three runs | 0.628, 0.643, 0.654, all fail | 2.23, 2.24, 2.30, all fail |
| Windows CI alone, 18 runs | 0.309 to 0.370, pass (at most 0.45 asked) | 1.12 to 1.21, middle 1.19, pass (at most 1.4 and 1.25 asked) |
| Windows CI, whole unit suite, six runs (14,542 passed each) | 0.302 to 0.397, pass | 1.05 to 1.26, logged only |
| Main PC, eight runs, `V169_COST=1` | not asked | 1.13, 1.09, 1.22, 1.23, 1.13, 1.14, 1.11, 1.22, pass |

The old test did not fail beside the load here; it did once in four loaded runs of the contract review (0.575). Its spread was wider than that of the new one.

## Seen on the way

V170-A02 "has no short, reversed or noise piece over 20,000 boxes" stopped once at vitest's default limit of 5 s (main 1705fcfd). It is not in this item's scope and is unchanged.
