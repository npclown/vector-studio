# V-122 U1: cost of an edit with 100 nested instances (2026-12-25)

**An observation, no claim.** It is not a benchmark under [`docs/benchmarks/README.md`](../../benchmarks/README.md) and sets no threshold. The [V-122 contract](../../plans/viz-v122-nested-instances-component-properties-contract.md), section 9, asks for it.

- **What.** `tooling/v122-nested-cost.mjs` times the edit functions of the built `editor-core` alone: no renderer, no projection, no browser. The model refuses nested documents until unit U3, so the script calls `applyEdit` with one expansion cache rather than an editor.
- **Pages.** `nested`: 100 instances of the card of `tests/fixtures/v122/three-levels.json` (a card holds a button, which holds two icons), every other one twice the size. `flat`: 100 instances of the icon alone.
- **Steps.** `source-edit` moves the rectangle inside the icon, which every instance reaches; `gesture-update` is the same edit as a gesture update; `instance-move` moves one page instance.
- **Environment.** Shared cloud container, Intel(R) Xeon(R) Processor @ 2.30GHz, 4 CPUs, Node v24.22.1. Five runs of 100 edits after one untimed run. Raw: [`u1-expansion-cost.json`](u1-expansion-cost.json).

| Page | Step | Scene nodes | Median ms per edit | Runs |
| --- | --- | ---: | ---: | --- |
| flat | source-edit | 400 | 0.53 | 0.56, 0.57, 0.53, 0.53, 0.52 |
| flat | gesture-update | 400 | 0.53 | 0.53, 0.54, 0.52, 0.60, 0.52 |
| flat | instance-move | 400 | 0.12 | 0.14, 0.11, 0.15, 0.12, 0.08 |
| nested | source-edit | 2,100 | 1.75 | 2.13, 1.75, 1.80, 1.73, 1.67 |
| nested | gesture-update | 2,100 | 1.81 | 2.04, 1.85, 1.77, 1.65, 1.81 |
| nested | instance-move | 2,100 | 0.18 | 0.18, 0.18, 0.18, 0.15, 0.09 |

## Against main

The `flat` page and `tooling/v116-command-cost.mjs` (no instances, 100 commands per run) were run twice on each build, alternating main at 99461e95 and this branch. Median ms per edit, first and second run; only these medians were kept:

| Page | Step | Main | This branch |
| --- | --- | ---: | ---: |
| flat | source-edit | 0.54, 0.58 | 0.53, 0.60 |
| flat | gesture-update | 0.50, 0.52 | 0.53, 0.55 |
| flat | instance-move | 0.12, 0.13 | 0.12, 0.15 |
| 2,000 layers | move-one-layer | 0.63, 0.61 | 0.60, 0.60 |
| 2,000 layers | style-one-layer | 0.60, 0.57 | 0.56, 0.59 |
| 8,000 layers | move-one-layer | 2.42, 2.46 | 2.44, 3.01 |
| 8,000 layers | style-one-layer | 2.40, 2.56 | 2.43, 2.71 |

The second run of this branch at 8,000 layers is the slowest here.

### Main PC

`tooling/v116-command-cost.mjs` (300 commands, five repetitions) on the main PC (Ryzen 7 3700X, Node 24.22.1), main at 99461e95 and this branch at 90340bef in turn, two rounds. Medians in ms, main then branch in each round; raw: [`u1-command-cost-main-pc.json`](u1-command-cost-main-pc.json).

| Layers | Step | Round 1 | Round 2 |
| ---: | --- | ---: | ---: |
| 500 | move-one-layer | 0.0380, 0.0387 | 0.0481, 0.0437 |
| 500 | style-one-layer | 0.0364, 0.0380 | 0.0387, 0.0411 |
| 2,000 | move-one-layer | 0.7625, 0.7799 | 0.7409, 0.8182 |
| 2,000 | style-one-layer | 0.7540, 0.7425 | 0.7523, 0.7381 |
| 8,000 | move-one-layer | 3.0161, 3.1036 | 3.1182, 3.1258 |
| 8,000 | style-one-layer | 3.4954, 3.1605 | 3.0658, 3.1960 |

The slower run at 8,000 layers in the cloud did not repeat.

### Moving one layer among 2,000

The branch was higher in both rounds above. Four more alternating rounds on the PC gave 0.7615, 0.7354, 0.7438 and 0.7321 ms on main and 0.7539, 0.7422, 0.7548 and 0.7420 ms on this branch; over all 30 runs of each build the medians are 0.7460 and 0.7507 ms (+0.6 %), with single runs from 0.70 to 0.98 ms. The 0.8182 did not repeat. A cost of about 1 % is possible but not shown. (The raw file holds the first two rounds.) Ten runs per build in the cloud had overlapping ranges too, with medians of 0.58 and 0.62 ms.

### Instances on the main PC

`tooling/v122-nested-cost.mjs`, two rounds, median ms per edit. Raw runs of this branch: [`u1-expansion-cost-main-pc.json`](u1-expansion-cost-main-pc.json); of main only the medians were kept.

| Page | Step | Main | This branch |
| --- | --- | ---: | ---: |
| flat | source-edit | 0.565, 0.585 | 0.607, 0.586 |
| flat | gesture-update | 0.553, 0.548 | 0.582, 0.599 |
| flat | instance-move | 0.137, 0.139 | 0.140, 0.136 |
| nested | source-edit | not supported | 1.868, 2.089 |
| nested | gesture-update | not supported | 1.923, 1.837 |
| nested | instance-move | not supported | 0.131, 0.131 |

Editing a component with 100 plain instances may cost about 4 to 7 % more than on main (0.02 to 0.04 ms per edit); two rounds do not settle it.
