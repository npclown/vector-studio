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
