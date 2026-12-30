# V-169 record: baseline alignment, strokes that take room, first on top

Contract: [V-169](../../plans/viz-v169-layout-baseline-strokes-stacking-contract.md).

## U1 (format, layout, drawing, instances, copied CSS), cloud, 2026-12-30 KST

Linux container, 4 cores, no GPU, Node 24.22.1, on main e35eca20.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v169-model.test.ts` | A01 | 28 passed |
| `tests/unit/v169-baseline.test.ts`: the baselines and lines, 300 random rows against a second implementation, 200 random sequences of 6 edits | A02, A03 | 15 passed |
| `tests/unit/v169-stroke-room.test.ts` | A04 | 16 passed |
| `tests/unit/v169-paint-order.test.ts` | A05 | 12 passed |
| `tests/unit/v169-instances.test.ts`, with `tests/fixtures/v169/sources.json` | A06 | 20 passed |
| `tests/unit/v169-copied-css.test.ts`; the CSS of a holder without the three has the hash it has at e35eca20 | A08 | 14 passed |
| `test:v160-copy-as-css`, headless: 243 of 400 seeded holders (those whose CSS has no note) lie within 0.5 px of the editor's layout, 149 with a baseline row, 125 with stroke room, 132 with first on top, each setting alone in at least 40; 599 overlapping pairs stack in the editor's paint order | A08 | 7 passed |
| `vitest run`, the whole unit suite | A09 | 13,185 passed, 20 skipped, 7 failed; see below |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A09 | passed |

The seven failures were tests that hold every earlier fixture below an older format revision; they now leave out `tests/fixtures/v169`, as they leave out later items' fixtures, and those seven files passed (361 tests).

With either seed of B5 taken out of the draft, the random sequences of A03 fail.

### Cost (A09)

`V169_COST=1 npx vitest run tests/unit/v169-cost.test.ts --reporter=verbose`, five runs, medians of 40 warm passes over 1,000 participants of which 100 are texts:

| Row | Median | Against the plain row |
| --- | --- | --- |
| plain | 1.01 to 1.69 ms | |
| `baseline` | 1.08 to 2.00 ms | 1.07 to 1.19 times (bound 1.5) |
| `strokesInLayout` | 0.96 to 1.77 ms | 0.96 to 1.07 times |

The plain row of that test at the parent commit and here, eight runs of each in turn: 0.92 to 1.57 ms (median 0.98) and 0.97 to 1.90 ms (median 1.03). The difference lies within the spread of the parent's runs.

The command of [V78-A09](../v78/a09-layout-cost.md) with `V78_COST=1`, six runs of each commit in turn:

| Test (bound) | Parent e35eca20 | U1 |
| --- | --- | --- |
| V34-A08, 1,000 participants | 1.42 to 1.61 ms | 1.40 to 2.70 ms |
| V78-A09, lines (5 ms) | 3.54 to 5.95 ms, median 4.44 | 3.56 to 5.43 ms, median 3.85 |
| V78-A09, limits (5 ms) | 3.63 to 5.57 ms, median 4.59 | 4.11 to 6.16 ms, median 4.97 |
| V78-A09, nest (1 ms) | 0.64 to 0.88 ms | 0.73 to 1.14 ms |

A bound was passed in 3 of 6 runs at the parent and in 5 of 6 here. These tests time the first five passes, before the engine has optimized the code, and this container passes their bounds without this change too, so the bounds are not shown to hold here for either commit. The warm rows above are the comparison.

### Not in CSS

A page holds the baseline of a box with `overflow: hidden` within its edges. The layout leaves it where the content is (B1), so copied CSS has a note there (C2). A fixed frame smaller than its own paddings is larger on a page than on the canvas, with or without stroke room; that is so since V-160 and is not changed here.

### Main PC

NOT RUN yet: headed Chrome and Edge, `test:v34-next-host`, `test:v78-auto-layout`, `test:v124-instance-layout`, `test:v125-layout-components`, `test:v148-spacing-handles`, `test:v160-copy-as-css`, `test:v30-export`, `test:v167-stroke-sides` and `test:m8-next-host`.

Nothing on screen changes in this unit, so there is no hand check: the controls are U2.
