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

The `flat` page and `tooling/v116-command-cost.mjs` (2,000 and 8,000 layers, no instances) were also run twice, alternating with main at 99461e95. The medians of the two builds overlapped in most rows, and the last run of this branch at 8,000 layers was slower (3.01 and 2.71 ms against 2.46 and 2.56 ms on main, 2.44 and 2.43 ms in the run of this branch before it). A page without instances does not reach the changed code, so this is read as noise of the shared host; it was not repeated on the main PC.
