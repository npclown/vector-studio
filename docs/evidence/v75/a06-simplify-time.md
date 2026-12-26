# V75-A06: time of Simplify on 10,000 points

Contract: [V75-Q6](../../plans/viz-v75-outline-simplify-contract.md#7-choices-recommended-option-first), item V-132. All numbers are exploratory, not reference runs under `docs/benchmarks/README.md`.

## 2026-12-27: why the test failed in CI

**Simplify did not get slower.** Between #642 (603016f) and `main` 9d09ea9 the search in `simplify-command.ts` and the curve fit in `freehand.ts` have no code change (`git diff`; only the choice of targets and the written node differ). `simplifySegments` on the test's 10,000 curves, bundled from both commits, cloud container (4 cores, Node 24.22.1), ten runs each in two alternating pairs of processes: 809 to 1,099 ms at 9d09ea9 and 912 to 1,227 ms at 603016f. Lines: 235 to 416 ms and 235 to 399 ms.

**The CI machines differ in speed.** The vitest log gives the whole time of the test "handles 10,000 points in under 2 s". It runs lines and curves once each when both are fast enough, and repeats a shape up to three times when it takes 2 s or more.

| CI runs (Windows) | Whole time of the test |
| --- | --- |
| 16 runs on 2026-12-24, 05:00 to 09:30 UTC, around the merge of #642 (runs 51540056858 to 51555334444) | 1.20 to 2.50 s in 15; 4.12 s in one, with repeats |
| 82 runs on 2026-12-25 and 26 (latest attempt of each) | 1.17 to 2.67 s in 73; 4.5 to 7.7 s in nine, with repeats, three of which failed (best of three 2.07, 2.08 and 2.15 s) |
| Three first attempts that were run again (#726 and two others) | #726 failed (best of three 2.29 s); the other two passed A06 |

Slow runs tend to be slow in the neighbouring test too, though not tightly. The test "stays within the tolerance on 300 random paths" runs just before it in the same file, and most of its time is the test's own distance check. It took 4.8 to 13.2 s in the 82 runs, and 9.0 to 11.8 s in the nine with repeats. In the 73 without repeats the ratio of the two tests stayed between 0.17 and 0.31 (middle 0.25), against 0.18 to 0.20 alone in the cloud and 0.24 in the whole suite there. The run with the slowest neighbour, 13.2 s, passed A06 without a repeat at 2.67 s. The logs hold clock times only, so they do not say how much of this is waiting and how much a slower processor. So the best of three runs in a row does not help, and a bound in clock time measures the machine.

## The method of V75-Q6, tried before the change

Temporary copies of the test, not committed to `main`. Windows CI means a temporary workflow on the item's branch that ran the whole unit suite on `windows-latest`, one job per machine.

**First draft: the test's distance check `off` as the work.** Lowest of three or four rounds each. Curves: ratio 3.43 to 4.12 in the cloud (seven runs, two of them beside 4 and 8 busy processes), but 4.34, 6.14, 4.41, 6.48, 4.62 and 5.23 in the six Windows jobs of [run 51980579084](https://github.com/npclown/vector-studio/actions/runs/51980579084). With a bound of 6.67 it would have failed sooner or later, as the independent review had expected from the logs. The same jobs also timed a work that evaluates curves into new arrays of points; paired by round, the median ratio of the curves to it was 2.77, 3.44, 3.35, 3.24, 2.61 and 3.23.

**The method as proposed: that second work, median of five paired ratios.** Curves:

| Where | 300-path test in the unchanged file | Median ratio | Range of the five | Clock time of Simplify |
| --- | ---: | ---: | --- | --- |
| Windows CI job 1 | 8.7 s | 2.90 | 2.65 to 3.30 | 1,401 to 1,492 ms |
| Windows CI job 2 | 9.8 s | 3.40 | 2.86 to 4.19 | 1,550 to 1,948 ms |
| Windows CI job 3 | 9.3 s | 3.21 | 2.60 to 3.94 | 1,447 to 1,688 ms |
| Windows CI job 4 | 5.3 s | 3.79 | 2.89 to 4.56 | 864 to 1,227 ms |
| Windows CI job 5 | 9.4 s | 2.87 | 2.61 to 3.45 | 1,414 to 1,784 ms |
| Windows CI job 6 | 9.0 s | 3.06 | 2.76 to 4.22 | 1,441 to 1,631 ms |
| Windows CI job 7, beside 4 busy, allocating processes | 17.8 s | 3.24 | 3.05 to 3.57 | 3,491 to 5,431 ms |
| Windows CI job 8, the same | 22.6 s | 3.39 | 2.51 to 4.20 | 4,635 to 5,859 ms |
| Cloud, whole file, two runs | | 2.81, 3.28 | 2.34 to 3.90 | |
| Cloud, timing tests alone, three runs of the review | | 2.71, 3.95, 2.97 | up to 4.57 | |
| Cloud, beside 8 busy, allocating processes | | 3.64 | 3.00 to 4.29 | up to 3.5 s |
| Cloud, Simplify twice as slow (a wait) | | 6.32 | 4.40 to 6.86 | |

The Windows rows are the jobs of [run 51982002361](https://github.com/npclown/vector-studio/actions/runs/51982002361). The second column is the time of the 300-path test in the unchanged `v75-simplify.test.ts`, which ran in the same job some seconds after the copy that measured the ratio; it places the machine among the CI runs above. The unchanged A06 test passed in jobs 1 to 6 and **failed in jobs 7 and 8**, at 3.60 and 3.40 s, while the ratio there was as on a quiet machine. The added load is not what an ordinary CI run has: eleven other tests of each of these two jobs failed too, nearly all at time limits. It also shows waiting rather than a slower processor: of those 3.5 to 5.9 s, 1.5 to 1.7 s were processor time. The measuring test for lines and curves took up to 46 s there.

The median was 0.72 to 0.85 for lines and 0.83 to 1.27 for the wide tolerance over all runs of this method, the review's included.

## Acceptance of the change, 2026-12-27

Test of commit 62ad2fd, cloud container (4 cores, Node 24.22.1). Median ratio of each shape, bound 6; for the curves also the range of the five rounds and the clock time of Simplify.

| Check | Curves | Range | Clock time | Lines | Wide | Result |
| --- | ---: | --- | --- | ---: | ---: | --- |
| (1) whole unit suite 1 | 3.56 | 3.31 to 3.80 | 962 to 1,116 ms | 0.92 | 0.95 | pass |
| (1) whole unit suite 2 | 2.99 | 2.30 to 3.54 | 858 to 958 ms | 0.74 | 0.84 | pass |
| (1) whole unit suite 3 | 3.75 | 3.44 to 4.07 | 1,103 to 1,524 ms | 0.82 | 0.88 | pass |
| (1) file alone 1 | 3.32 | 2.85 to 3.38 | 883 to 1,027 ms | 0.73 | 0.82 | pass |
| (1) file alone 2 | 3.09 | 2.88 to 3.21 | 870 to 1,001 ms | 0.71 | 0.89 | pass |
| (1) file alone 3 | 2.72 | 2.48 to 3.33 | 838 to 981 ms | 0.80 | 0.83 | pass |
| (2) beside 8 busy processes 1 | 3.10 | 2.28 to 3.89 | 2,655 to 4,169 ms | 0.88 | 1.05 | pass |
| (2) beside 8 busy processes 2 | 2.71 | 2.18 to 3.14 | 1,990 to 3,394 ms | 1.04 | 1.02 | pass |
| (2) beside 8 busy processes 3 | 3.06 | 2.67 to 4.95 | 2,187 to 2,733 ms | 0.81 | 1.08 | pass |
| (3) 3 times as long 1 | 9.54 | 9.02 to 10.75 | | 2.34 | 3.16 | curves fail |
| (3) 3 times as long 2 | 9.39 | 8.66 to 11.74 | | 2.37 | 3.20 | curves fail |
| (3) 3 times as long 3 | 9.19 | 8.39 to 9.95 | | 2.37 | 3.17 | curves fail |

The whole suite passed each time: 439 files and 10,331 tests, 4 files and 20 tests skipped. (3): the middle median is 9.39 against 3 × 3.09 = 9.27, 1% apart (25% allowed); lines and the wide tolerance do not reach the bound at that factor, as V75-Q6 says. The middle median of the curves over (1) and (2) is 3.09 (at most 4.5 asked). The highest single round is now 4.95. (4): jobs 7 and 8 above, and the first Windows CI run of the pull request (2e9e589, [job](https://github.com/npclown/vector-studio/actions/jobs/160736820954)) passed with 2.99 for the curves (2.76 to 3.40, 1,534 to 1,861 ms), 0.79 for lines and 0.87 for the wide tolerance.

## Other tests that slow CI machines stopped

Seven other unit tests are known to have failed in the same weeks at vitest's default limit of 5 s per test, in the runs below. None of them has a time criterion; the limit only guards against a hang.

| Run | Tests |
| --- | --- |
| 51812797879 | `v33-svg-import` "fails references that multiply the output past the point budget (V33-C2)" |
| 51850328439, first attempt | `e30-u5-backend-encode` "issues the calls and bytes of a scene that packs every state afresh" |
| 51861685391 | `e26-u5c-incremental-derivation` "answers null for sets published by the full oracle and past the log cap"; `v122-property-upkeep` "detach, duplicate, paste, and entering and leaving a set keep the look"; `v124-instance-text` "canvas, hits, bounds, SVG and PDF are those of the changed component" |
| 51889513555, first attempt | `p1-runner-aggregate` "rejects missing and duplicate top-level repetition identities"; the ten tests of the file, most of which write and read 40 folders of small files, took 19 s together against 0.5 s in the cloud |
| 51988818228 (this pull request; V75-A06 passed there with 3.23) | the `v122-property-upkeep` test again; `v129-boolean-commands` "after a create it leaves the path of E41, for random shapes" |

`v33-svg-import` (#702) and `e30-u5-backend-encode` (#710) had got a limit of 30 s before this item. The other five have it now (for `p1-runner-aggregate` the whole file); no assertion changed. The default stays 5 s. In the two loaded jobs above further tests passed it (in `v131-shape-model`, `v131-shape-ui`, `v64-staged-pipelines`, `v32-u2a-image-table`, `m6a-model` and `v129-boolean-hits`); none of them did in an ordinary run seen here, so they are unchanged.
