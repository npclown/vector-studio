# V75-A06: time of Simplify on 10,000 points

Contract: [V75-Q6](../../plans/viz-v75-outline-simplify-contract.md#7-choices-recommended-option-first), item V-132. All numbers are exploratory, not reference runs under `docs/benchmarks/README.md`.

## 2026-12-27: why the test failed in CI

**Simplify did not get slower.** Between #642 (603016f) and `main` 9d09ea9 the search in `simplify-command.ts` and the curve fit in `freehand.ts` have no code change (`git diff`; only the choice of targets and the written node differ). `simplifySegments` on the test's 10,000 curves, bundled from both commits, cloud container (4 cores, Node 24.22.1), ten runs each in two alternating pairs of processes: 809 to 1,099 ms at 9d09ea9 and 912 to 1,227 ms at 603016f. Lines: 235 to 416 ms and 235 to 399 ms.

**The CI machines differ in speed.** The vitest log gives the whole time of the test "handles 10,000 points in under 2 s". It runs lines and curves once each when both are fast enough, and repeats a shape up to three times when it takes 2 s or more.

| CI runs (Windows) | Whole time of the test |
| --- | --- |
| 16 runs on 2026-12-24, 05:00 to 09:30 UTC, around the merge of #642 | 1.20 to 2.50 s in 15; 4.12 s in one, with repeats |
| 82 runs on 2026-12-25 and 26 (latest attempt of each) | 1.17 to 2.67 s in 73; 4.5 to 7.7 s in nine, with repeats, three of which failed (best of three 2.07, 2.08 and 2.15 s) |
| Three first attempts that were run again (#726 and two others) | #726 failed (best of three 2.29 s); the other two passed A06 |

The slow runs are slow throughout. The test "stays within the tolerance on 300 random paths" runs beside it, and most of its time is the test's own distance check. It took 4.8 to 13.2 s in the 82 runs, and 9.0 to 11.8 s in the nine with repeats. In the 73 without repeats the ratio of the two tests stayed between 0.17 and 0.31 (middle 0.25). So the best of three runs in a row does not help, and a bound in clock time measures the machine.

## The method of V75-Q6, tried before the change

A temporary copy of the test, cloud container, lowest of three rounds of the work (`off` on a fixed path of 40 segments, six times) and of Simplify:

| Condition | Curves | Work | Ratio, curves | Ratio, lines | Ratio, wide |
| --- | ---: | ---: | ---: | ---: | ---: |
| Whole file 1 | 1,202 ms | 307 ms | 3.92 | 0.93 | 1.28 |
| Whole file 2 | 1,143 ms | 302 ms | 3.78 | 0.88 | 1.21 |
| The timing tests alone 1 | 1,056 ms | 272 ms | 3.88 | 1.09 | 1.28 |
| The timing tests alone 2 | 1,167 ms | 324 ms | 3.60 | 1.00 | 1.69 |
| Beside 4 busy, allocating processes | 1,701 ms | 413 ms | 4.12 | 0.73 | 1.37 |
| Beside 8 of them | 3,061 ms | 891 ms | 3.43 | 1.09 | 2.03 |
| Simplify twice as slow (a wait) | 2,057 ms | 295 ms | 6.97 | 2.03 | 2.35 |

The bound is 6.67. Thread processor time was tried beside the clock: with 8 busy processes the curves took 1.07 to 1.24 s of it and 2.5 to 3.5 s of clock time, against 0.81 to 0.91 s of both alone.

## The P1 runner aggregate test

`tests/unit/p1-runner-aggregate.test.ts` failed once in the same weeks (run 51889513555, 2026-12-26), at vitest's default limit of 5 s per test. The cause is a different one: it has no time bound of its own, each of its tests writes and reads about 40 folders of small files, and in that run all ten tests of the file took 19 s together, against 0.5 s in the cloud, while the V75-A06 test of the same run passed without a repeat (1.95 s). It was not changed here.
