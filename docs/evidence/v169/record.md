# V-169 record: baseline alignment, strokes that take room, first on top

Contract: [V-169](../../plans/viz-v169-layout-baseline-strokes-stacking-contract.md).

## U1 (format, layout, drawing, instances, copied CSS), cloud, 2026-12-30 KST

Linux container, 4 cores, no GPU, Node 24.22.1, on main e35eca20; after the sync with main 24152066 (V-168 U1) the unit suite, the static checks, the build and the headless browser test ran again. Timing is from before the sync.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v169-model.test.ts` | A01 | 28 passed |
| `tests/unit/v169-baseline.test.ts`: the baselines and lines, 300 random rows against a second implementation, 200 random sequences of 6 edits | A02, A03 | 17 passed |
| `tests/unit/v169-stroke-room.test.ts` | A04 | 16 passed |
| `tests/unit/v169-paint-order.test.ts` | A05 | 12 passed |
| `tests/unit/v169-instances.test.ts`, with `tests/fixtures/v169/sources.json` | A06 | 21 passed |
| `tests/unit/v169-copied-css.test.ts`; the CSS of a holder without the three has the hash it has at e35eca20 | A08 | 17 passed |
| `test:v160-copy-as-css`, headless: 243 of 400 seeded holders (those whose CSS has no note) lie within 0.5 px of the editor's layout, 149 with a baseline row, 125 with stroke room, 132 with first on top, each setting alone in at least 40; 599 overlapping pairs stack in the editor's paint order | A08 | 7 passed |
| `vitest run`, the whole unit suite | A09 | 13,428 passed, 20 skipped, none failed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A09 | passed |

With either seed of B5 taken out of the draft, the random sequences of A03 fail. Two in five of their edits run as a gesture, checked after its update (where it changes no component) and after its commit.

### Reviews

The independent review at 0d7d730f was NOT READY; the findings and what was done are in section 15 of the contract. Each new test was run against the code without its fix and failed: the row around a participant that loses its auto layout, the row around a dragged layer, the row inside an instance, the gap of "space between" with stroke room.

The second review at 837ed479 was READY WITH FOLLOW-UPS, with four nits. Its random probe of about 45 commands found no stale layout in 2,500 sequences of the document and in 37,128 expansions of instances.

### Cost (A09)

`V169_COST=1 npx vitest run tests/unit/v169-cost.test.ts --reporter=verbose`, five runs, medians of 40 warm passes over 1,000 participants of which 100 are texts:

| Row | Median | Against the plain row |
| --- | --- | --- |
| plain | 1.01 to 1.69 ms | |
| `baseline` | 1.08 to 2.00 ms | 1.07 to 1.19 times (bound 1.5) |
| `strokesInLayout` | 0.96 to 1.77 ms | 0.96 to 1.07 times |

The plain row of that test at the parent commit and here, eight runs of each in turn: 0.92 to 1.57 ms (median 0.98) and 0.97 to 1.90 ms (median 1.03). The difference lies within the spread of the parent's runs.

The command of [V78-A09](../v78/a09-layout-cost.md) with `V78_COST=1`, fourteen runs of each commit in turn, in two series:

| Test (bound) | Parent e35eca20 | U1 |
| --- | --- | --- |
| V78-A09, lines (5 ms) | 2.30 to 5.95 ms | 2.15 to 5.43 ms |
| V78-A09, limits (5 ms) | 3.23 to 5.71 ms, median 4.5 | 3.36 to 7.09 ms, median 5.0 |
| V78-A09, nest (1 ms) | 0.60 to 1.04 ms | 0.73 to 1.14 ms |
| Runs with a bound passed | 6 of 14 | 8 of 14 |

So the bounds are not shown to hold in this container, for the parent commit either; on the main PC they hold (below). These tests take the median of the first five passes, before the engine has optimized the code. The row with limits, timed for 340 passes in ten runs of each commit in turn, took 1.53 to 2.34 ms at the parent (median 2.2) and 1.58 to 2.27 ms here (median 2.0) after the first 40 passes, and its first five had medians from 3.0 to 6.4 ms and from 2.7 to 9.2 ms. No slowdown of that row shows beyond the spread of the runs.

### Not in CSS

A page holds the baseline of a box with `overflow: hidden` within its edges. The layout leaves it where the content is (B1), so copied CSS has a note there (C2). A fixed frame smaller than its own paddings is larger on a page than on the canvas, with or without stroke room; that is so since V-160 and is not changed here.

### Main PC

Reported by the PC session: headed Chrome and Edge at ab7edd0c, fresh clone, 2026-12-31 00:08 to 00:41 KST, 348 of 348 passed, no failure and no repeat. Different from the committed setup: port 4196, `--trace off`, the geometry WASM copied from the main checkout. The commits after ab7edd0c change documents only.

| Suite | Chrome + Edge |
| --- | --- |
| `test:v34-next-host` | 1 + 1 |
| `test:v78-auto-layout` | 3 + 3 |
| `test:v124-instance-layout` | 2 + 2 |
| `test:v125-layout-components` | 3 + 3 |
| `test:v148-spacing-handles` | 4 + 4 |
| `test:v167-stroke-sides` | 6 + 6 |
| `test:v160-copy-as-css`, without V160-A6 | 6 + 6 |
| `test:v30-export` | 131 + 131 |
| `test:m8-next-host`, with the committed baseline | 18 + 18 |

NOT RUN: V160-A6, which uses the PC's clipboard; owed.

The timing command of V78-A09 there (Ryzen 7 3700X, Node 24.22.1), before the headed run, three runs of each commit in turn, every one within the bounds, in ms:

| Row (bound) | Parent 24152066 | U1 at ab7edd0c |
| --- | --- | --- |
| 1,000 in lines (5) | 2.591, 2.602, 2.552 | 2.574, 2.978, 2.595 |
| 1,000 limited in lines (5) | 3.977, 3.928, 4.458 | 3.650, 3.443, 3.520 |
| The same, all held (5) | 4.049, 3.755, 4.222 | 3.797, 3.933, 4.237 |
| 10-deep limited nest (1) | 0.670, 0.685, 0.713 | 0.858, 0.777, 0.814 |
| V34-A08 row | 1.899, 1.321, 1.330 | 1.340, 1.291, 1.758 |
| V34-A08 nest | 0.388, 0.442, 0.326 | 0.350, 0.351, 0.349 |

The limited nest was slower in each of the three runs of U1, by about 19% between the medians (0.814 against 0.685), and stays within its bound of 1 ms. Three runs cannot size the difference exactly. The other rows show none beyond their spread. Finding the cause is in the backlog of the contract.

Nothing on screen changes in this unit, so there is no hand check: the controls are U2.

## U3 (the baseline of instances), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 24.22.1, on main 183a87d. `editor-core` only.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v169-instance-baseline.test.ts`: the baselines of X4; the rows laid out again after an edit of the component, an override, a swap, a flip, a gesture's commit and a mode; 300 random components against the frame that a detach makes of the instance; 100 random sequences of edits with instances in the rows, each step compared with a fresh layout and a new cache; an instance in a mode other than that of its component's place, against the oracle of V147-X1, also where a swap brings in the bound component | A07 | 21 passed |
| `tests/unit/v169-copied-css.test.ts`: the note of a flipped instance alone, and the notes of what gives the line inside an instance | A08 (C2) | 18 passed |
| `test:v160-copy-as-css`, headless, without V160-A6 | A09 | 6 passed |
| `vitest run`, the whole unit suite | A09 | 13,465 passed, 20 skipped, one failed at 5eb889d: V157-A04 passed its time limit of 5 s while the second review ran beside it. Alone it passes in 2.5 to 2.7 s, here and at 88c31d0c. After the last fix the files of V-124, V-125, V-138, V-147 and V-169 ran again: 791 passed, 6 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A09 | passed |

Each cause of X4 was taken out of the code in turn, and at least one of these tests failed each time: the rows considered after a measuring step, the instances followed though they do not hug, a flip, the placed source of a fixed instance and its mark, the mark of a changed instance, the reuse of an instance that only moved, and the record of a nested instance read for its line.

### Cost (A09)

The limited nest of V78-A09 (ten deep, bound 1 ms), its own document timed for 500 passes in six runs of each commit in turn, medians in ms. U1 had made it slower on the main PC.

| Passes | Before U1 (e35eca20) | U1 (88c31d0c) | U3 |
| --- | --- | --- | --- |
| first 5 | 1.19 to 2.82 | 1.32 to 2.14 | 1.63 to 2.01 |
| 6 to 100 | 0.60 to 0.83 | 0.65 to 0.96 | 0.61 to 0.80 |
| after 500 | 0.40 to 0.51 | 0.41 to 0.51 | 0.38 to 0.47 |

No slowdown against U1 shows (the commit between, V-168 U2, changes `ui` only). The runs are from before the fixes after the reviews, which touch components shown in a mode, and before a shortcut that gives a layer without auto layout its height at once. The difference lies within the spread of the runs. A first version of U3 looked for the baseline rows above each laid-out frame anew and was slower in five runs of five; the rows are now looked up once for each node in a refit.

`V169_COST=1 npx vitest run tests/unit/v169-cost.test.ts --reporter=verbose`, six runs of U1 (88c31d0c) and U3 in turn: plain 1.13 to 1.45 and 0.93 to 1.52 ms, `baseline` 1.22 to 1.41 and 1.22 to 1.40 times that (bound 1.5), `strokesInLayout` 0.92 to 1.13 and 0.96 to 1.12 times.

A row of 1,000 instances whose component is edited, medians in this container: 159.7 ms where the row aligns by "Start" and 158.7 ms where it aligns by "Baseline" for instances that hug, 133.6 and 134.4 ms for instances of a fixed size. A changed gap of the row: 103.3 and 105.1 ms, 112.1 and 105.8 ms. This was a script of one run, not a committed benchmark.

### Reviews

The independent review at 973eeb7 was NOT READY; the finding and what was done are in section 15 of the contract. Its random probes of the draft (600 sequences with 3,646 steps, 1,153 gesture updates) and of a font that arrives (4,193 expansions) found no fault. The two tests of the finding fail without the fix.

The second review at 5eb889d was NOT READY: the fix missed a bound component that a swap stored inside the component brings in. Four tests hold that case. The review's random documents against its own oracle of V147-X1 (120 documents, 5,760 comparisons, with such swaps) show no difference after the fix.

### Main PC

NOT RUN yet: the headed suites of A09 need the main PC's GPU and browsers. `test:v160-copy-as-css` runs there without V160-A6, which uses the clipboard.
