# V34-A08 layout cost (2026-11-12)

Contract: [viz-v34-auto-layout-contract.md](../../plans/viz-v34-auto-layout-contract.md), V34-A08.

**Result: PASS.** Both medians are inside their bounds on every run.

| Run | 1,000 participants (100 fill), `layoutFrame` median of 5 | 10-deep hug nest, one `setFrames` command median of 5 |
| --- | ---: | ---: |
| 1 | 1.146 ms | 0.506 ms |
| 2 | 1.036 ms | 0.454 ms |
| 3 | 1.049 ms | 0.445 ms |
| Bound | ≤ 5 ms | ≤ 1 ms |

- Command: `npx vitest run tests/unit/v34-u2-auto-layout.test.ts -t A08 --reporter=verbose`, three runs, nothing else running.
- Machine: the cloud container (x86_64, 4 cores, Node 22.23.4). Source: the commit on `claude/viz-v34-u2-auto-layout` that adds this record (U2 and U3 on the v8 scaffold, after the review fixes).
- The test asserts the bounds only outside CI (`process.env.CI` unset), so this container record is the A08 evidence. The Windows CI runners only log the numbers, so a slow shared runner cannot fail an unrelated change.
- Under a parallel full suite on the same container, an earlier draft measured a median of 5.8 ms. Building the box from the frame at rotation 0 (instead of `rotatedBounds`), a `Set` for the fill participants and one reduce for the maximum brought it to the numbers above, and the full suite no longer exceeds the bound.

## 2026-12-25: why the test failed under load

Item V-119. The test passed alone and failed in a loaded full suite in the cloud (medians of 5.4 and 6.6 ms against 5 ms, and the nest's 1.0 to 1.2 ms against 1 ms even alone in some runs). Two causes, both measured on the cloud container (x86_64, 4 cores, Node 24.22.1, other sessions' load not controlled). These are exploratory numbers, not reference runs under `docs/benchmarks/README.md`.

**1. A real slowdown of every node read, since V-116 (#686).** A draft has read nodes from the document's record since then, not from a `Map` copy. V8 keeps a record built by an object spread or `Object.fromEntries` in its compact form, and a lookup by a varying key in such a record of 1,001 keys took 85 to 120 ns here against 10 to 15 ns in a `Map` (a record from `JSON.parse` is in the other form and took 10 ns). `NodeTable.toRecord` builds every edited document by a spread, so this holds for a real session too. A CPU profile of the layout pass put two thirds of its time in `NodeTable.get` and `inBase`.

Change: `NodeTable` remembers the nodes of the base it has read in a `Map` (`packages/editor-core/src/node-table.ts`); a write, a removal and a node set again are looked up before that `Map`, so a read never returns an older node (`tests/unit/v116-node-table.test.ts`).

| `layoutFrame`, 1,000 participants, mean of 350 passes after 50 untimed | ms |
| --- | ---: |
| V-34 as merged (fefac75, `Map` copy per draft; the copy itself 0.07 to 0.08 ms) | 0.44 to 0.48 |
| `main` 3a49283 | 1.83 to 2.05 |
| With the read cache | 0.96 to 1.10 |

The pass is still about twice as slow as at fefac75. The rest was not traced: the first read of each node still pays the slow lookup (about 0.1 ms for 1,000), and V-78 added the limits and wrap steps to the pass.

V-116's own measure (`node tooling/v116-command-cost.mjs`, median ms per command, two runs each in the order before, after, before, after): move one layer at 500 / 2,000 / 8,000 layers 0.060, 0.050 / 0.93, 1.00 / 3.58, 4.92 before and 0.058, 0.065 / 1.18, 0.98 / 4.32, 3.65 after; style one layer 0.041, 0.046 / 0.84, 1.12 / 4.06, 5.04 before and 0.068, 0.056 / 1.01, 0.80 / 4.82, 4.74 after. Two runs of the same code differ by up to 37%. Five of the six rows show no order between the two codes; style at 500 layers was slower after in both runs (by about 43% on the means). The independent review repeated that row with `--sizes 500 --commands 2000`, four interleaved pairs that swapped only `node-table.ts`: style 0.031 to 0.035 ms with the old table and 0.029 to 0.035 ms with the cache, move 0.030 to 0.035 and 0.030 to 0.034 ms. So no change is shown in either direction, and a small one could not be seen on this machine.

**2. The test timed code the engine had not warmed up.** One `setFrames` on the 10-deep nest, by repetition in one process: at fefac75 the first command took 5.1 ms, the second to fifth 0.63 to 0.87 ms and the 100th to 300th 0.19 to 0.26 ms; on `main` 7.7 to 12.7 ms, 0.88 to 2.5 ms and 0.27 to 0.46 ms. The median of the first five therefore measured how much code a command runs through before it is compiled, which grew with each feature since V-34, and not the layout of the nest. The method is changed under V34-Q7 of the contract: 30 untimed passes, then the median of five, with the bounds unchanged. After 30 passes the nest command is still getting faster (0.44 to 0.45 ms at passes 31 to 35 against 0.27 to 0.29 ms at passes 101 to 300 in the review's runs), so the method errs on the strict side.

| Three runs of the test alone, new method | 1,000 participants | 10-deep nest | First pass, first command |
| --- | ---: | ---: | ---: |
| `main` code | 2.57, 1.99, 2.59 ms | 0.66, 0.53, 0.76 ms | 7.1 to 9.5 ms, 7.9 to 11.7 ms |
| With the read cache | 1.53, 0.97, 1.47 ms | 0.45, 0.48, 0.81 ms | 6.8 to 9.2 ms, 7.3 to 10.8 ms |
| Bound | ≤ 5 ms | ≤ 1 ms | none (logged) |

Under load with the new method (the review's runs, eight busy loops on the four cores, which do not reproduce a full suite's memory pressure): 4 of 4 passed, with 0.94 to 1.52 ms and 0.44 to 0.52 ms and first passes up to 20.8 ms. A08 inside a loaded full suite was run once by `pnpm check`, which passed.

What the cache costs: one more `Map` per draft with references to the base nodes that draft read, dropped with the draft. Moving every layer of a page showed no cost in the review's runs (32 to 36 ms before and 32 ms after at 2,000 layers).

What this gives up: A08 no longer bounds the first edits of a session, and it is not a sensitive check: `main` without the cache passes the new method (first row of the table), so A08 would not have caught this slowdown. From today's values the 1,000-participant pass must get about 3 to 5 times slower to fail and the nest about 1.2 to 2 times. The 2026-11-12 table above was taken with the old method and stays as the record of that day.

### Main PC, 2026-12-25 (as reported by the PC thread through the coordinator)

Windows 10.0.26300, AMD Ryzen 7 3700X, 16 logical cores, 32 GB, Node 24.22.1, nothing else running; head 668471f against `main` 15536d5. Exploratory, as above.

The same method on both codes (the test of this change, three runs each, median after 30 untimed passes):

| Code | 1,000 participants | 10-deep nest | First pass | First command |
| --- | ---: | ---: | ---: | ---: |
| `main` 15536d5 with this change's test | 1.317, 1.641, 1.333 ms | 0.374, 0.486, 0.375 ms | 6.124, 6.499, 5.173 ms | not reported |
| 668471f, with the read cache | 0.764, 0.777, 0.779 ms | 0.426, 0.348, 0.358 ms | 5.750, 5.539, 5.057 ms | 5.144, 5.394, 5.458 ms |

So the layout pass is about 1.7 times faster with the cache (1.33 to 0.78 ms by the middle runs), and the nest command shows no clear change. **The first pass is above 5 ms on this PC, on `main` and with the cache, and the first command of the nest is above 1 ms: since V34-Q7 the bounds of A08 do not cover them.** `main` with its own test of the old method printed 2.036, 1.975, 1.882 ms and 0.711, 0.707, 0.673 ms, which the old bounds allowed; those are not comparable with the rows above.

`node tooling/v116-command-cost.mjs`, median ms per command in the order `main`, 668471f, `main`, 668471f ([the four records](v119-command-cost-main-pc.json), without the host name; their `dirty` flag is a Playwright port setting in the clone):

| Scenario | Layers | `main` | 668471f |
| --- | ---: | ---: | ---: |
| move one layer | 500 | 0.0384, 0.0407 | 0.0386, 0.0434 |
| move one layer | 2,000 | 0.7781, 0.7508 | 0.8664, 0.7469 |
| move one layer | 8,000 | 3.0119, 3.1108 | 3.0823, 3.0903 |
| style one layer | 500 | 0.0370, 0.0378 | 0.0367, 0.0388 |
| style one layer | 2,000 | 0.7445, 0.7205 | 0.7542, 0.7208 |
| style one layer | 8,000 | 3.1844, 3.1303 | 3.2502, 3.0887 |

No change beyond the spread between rounds, so V-116's gain is kept.

Headed run on the main PC, 2026-12-25 14:01 to 14:04 KST, at 668471f (the later commits change documents only): 56 of 56 in one round in Chrome and Edge, each `test:v34-next-host` 1/1, `test:v78-auto-layout` 3/3, `test:m8-next-host` 18/18, `test:m2-next-host` 6/6.

## 2026-12-25, second round: A08 under load

Item V-123, for V34-Q8 of the contract. After V-119 merged, one of four runs of `pnpm check` and the whole unit suite in the cloud failed A08: the nest at 1.0196 ms against 1 ms. The ways of timing below were computed from the same passes of one run of the test with temporary logging (not committed), `main` d4bdcb2, cloud container, Node 24.22.1, other sessions' load not controlled. Nest command in ms:

| Run | Q7: median of passes 31 to 35 | (b): median of passes 101 to 105 | (a): lowest of five medians, passes 31 to 55 |
| --- | ---: | ---: | ---: |
| Alone 1 | 0.750 | 0.517 | 0.658 |
| Alone 2 | 0.756 | 0.324 | 0.618 |
| Alone 3 | 1.040 | 0.636 | 0.673 |
| Alone 4 | 0.526 | 0.316 | 0.408 |
| Alone 5 | 0.448 | 0.558 | 0.393 |
| In the parallel suite 1 | 0.815 | 0.638 | 0.630 |
| In the parallel suite 2 | 0.537 | 0.688 | 0.537 |
| In the parallel suite 3 | 0.999 | 0.361 | 0.610 |

Each run made 130 passes of the nest's `setFrames` command, alone with `npx vitest run tests/unit/v34-u2-auto-layout.test.ts -t A08` and in the suite with `npx vitest run tests/unit`. Running alone did not help the nest: the highest value of Q7's method came from a run alone. The 1,000-participant pass in the same runs: median of passes 31 to 35 from 0.92 to 1.23 ms alone and 1.54 to 2.89 ms in the suite; the lowest single pass from 0.87 to 0.99 ms alone and 1.35 to 2.45 ms in the suite. Eight runs are few; the acceptance of V34-Q8 asks for ten runs of the suite with the changed test.

The independent review of V34-Q8 measured the same three ways with its own copy of the test (nest, ms, lowest to highest run):

| Condition | Q7 | (a) | (b) |
| --- | ---: | ---: | ---: |
| Alone, 6 runs | 0.417 to 0.736 | 0.377 to 0.594 | 0.315 to 0.377 |
| Alone, V-119's read cache taken out, 6 runs | 0.439 to 0.501 | 0.375 to 0.427 | 0.306 to 0.340 |
| In the parallel suite (cut off after A08), 3 runs | 0.396 to 0.578 | 0.396 to 0.465 | 0.389 to 0.392 |
| Beside 8 busy, allocating processes, 4 runs | 0.427 to 0.718 | 0.388 to 0.666 | 0.363 to 0.685 |
| Beside 16 of them, 4 runs | 0.457 to 12.759 | 0.405 to 0.792 | 0.336 to 0.597 |

In the run of 12.759 ms the five group medians were 12.76, 0.79, 0.86, 0.89 and 16.39 ms. For the 1,000-participant pass, method (a) gave 0.931 to 1.077 ms with the read cache and 1.691 to 1.847 ms without it.

### Acceptance of V-123 (2026-12-25)

Same container and Node, test of commit a8ba64d; exploratory numbers, as above. "First group" is the median of passes 31 to 35, the passes that Q7 takes; the nest may be slightly warmer there than in Q7's own test, since 20 more layout passes run before it.

**(1) Ten consecutive runs of the whole unit suite** (`npx vitest run --reporter=verbose`, one after another): 10 of 10 passed, 402 files and 8,839 tests each. The highest nest value is 0.498 ms, against the margin of 0.8 ms. In run 5 the first group alone was 1.710 ms, over the bound, so Q7's method would very likely have failed there. ms:

| Run | Nest | Nest, first group | 1,000 participants | 1,000 participants, first group |
| --- | ---: | ---: | ---: | ---: |
| 1 | 0.403 | 0.445 | 1.336 | 1.394 |
| 2 | 0.392 | 0.510 | 1.393 | 1.654 |
| 3 | 0.372 | 0.424 | 1.377 | 1.379 |
| 4 | 0.423 | 0.750 | 1.357 | 1.357 |
| 5 | 0.498 | 1.710 | 1.380 | 1.382 |
| 6 | 0.422 | 0.912 | 1.432 | 2.314 |
| 7 | 0.386 | 0.857 | 1.375 | 1.375 |
| 8 | 0.389 | 0.483 | 1.378 | 1.428 |
| 9 | 0.379 | 0.485 | 1.343 | 1.375 |
| 10 | 0.387 | 0.439 | 1.342 | 1.342 |

Three runs alone, before those: nest 0.389, 0.358, 0.537 ms (first group 0.526, 0.775, 0.677) and 1,000 participants 0.953, 0.960, 1.404 ms; all passed.

**(2) V-119's read cache taken out** (`node-table.ts` of 15536d5, not committed), alone, interleaved: 1,000 participants 0.948, 0.984, 0.966 ms with the cache and 1.732, 1.779, 1.695 ms without it. The middle values differ by a factor of 1.79 (at least 1.4 asked). The test still passes without the cache, as V34-Q8 says: the value shows such a slowdown, the bound does not catch it.

**(3) The nest's command made slower by a known factor** (a wait at the end of `Editor.execute` in proportion to the time the command took, not committed), alone, interleaved:

| Factor | Nest, three runs | Middle | Against factor 1 | Test |
| ---: | ---: | ---: | ---: | --- |
| 1 | 0.435, 0.643, 0.392 ms | 0.435 ms | 1 | 3 of 3 pass |
| 2 | 0.721, 0.788, 0.758 ms | 0.758 ms | 1.74 | 3 of 3 pass |
| 3 | 1.381, 1.212, 1.110 ms | 1.212 ms | 2.79 | 3 of 3 fail |

Both ratios are within 25% of the factor. The values at factor 1 spread from 0.392 to 0.643 ms, so three runs are a noisy baseline; the independent review repeated the check with 0.424, 0.400, 0.393 ms at factor 1 and got 2.00 and 2.85, with 3 of 3 failing at factor 3. The wait imitates a command that is slower throughout; it does not show how a slowdown of one part would read.

After the merge of `main` 99461e9 (a883605) the whole unit suite passed once more: 403 files, 8,898 tests, nest 0.428 ms (first group 0.920) and 1,000 participants 1.356 ms.
