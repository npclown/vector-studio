# V-122 U2: cost of drawing an edit with 100 instances (2026-12-25)

**An observation, no claim.** It is not a benchmark under [`docs/benchmarks/README.md`](../../benchmarks/README.md) and sets no threshold. It extends the [U1 record](u1-expansion-cost.md) with the projection.

- **What.** `tooling/v122-nested-cost.mjs` runs the edit functions and then the `SceneProjector` of the built `editor-core`, with one expansion cache for both, as an editor does. The renderer accepts every change set without work, so the renderer's own time is not in the numbers, nor is a browser.
- **Pages.** As in the U1 record: `flat` has 100 instances of the icon, `nested` 100 instances of the card (a card holds a button, which holds two icons). The components are drawn too, so `nested` has 2,139 scene nodes and `flat` 404.
- **Builds.** Main at 2225a625 (U1) and this branch, alternating, three rounds of five runs of 100 edits each. Main draws an instance inside a component as nothing, so its `nested` projection is not comparable.
- **Environment.** Shared cloud container, Intel(R) Xeon(R) Processor @ 2.10GHz, 4 CPUs, Node v24.22.1. Raw: [`u2-projection-cost.json`](u2-projection-cost.json).

Median ms per edit in each round:

| Page | Step | Edit, main | Edit, branch | Projection, main | Projection, branch | Scene nodes sent, main and branch |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| flat | source-edit | 0.73, 0.77, 0.72 | 0.76, 0.73, 0.72 | 1.56, 1.68, 1.56 | 0.95, 0.94, 0.92 | 101, 101 |
| flat | gesture-update | 0.74, 0.77, 0.70 | 0.99, 0.71, 0.73 | 1.58, 1.62, 1.54 | 1.32, 0.94, 0.95 | 101, 101 |
| flat | instance-move | 0.16, 0.15, 0.14 | 0.17, 0.15, 0.18 | 0.05, 0.05, 0.05 | 0.06, 0.06, 0.07 | 1, 1 |
| nested | source-edit | 2.12, 1.99, 2.02 | 2.09, 2.09, 2.07 | 0.17, 0.15, 0.16 | 3.02, 3.01, 3.30 | 3, 205 |
| nested | gesture-update | 2.17, 2.01, 2.03 | 2.07, 2.08, 2.18 | 0.15, 0.14, 0.16 | 3.06, 3.11, 3.47 | 3, 205 |
| nested | instance-move | 0.15, 0.14, 0.13 | 0.14, 0.14, 0.16 | 0.05, 0.05, 0.05 | 0.05, 0.05, 0.06 | 1, 1 |

- **Plain instances.** An edit inside a component with 100 instances projects in about 0.94 ms instead of 1.6 ms here, since an instance now keeps its own frame nodes when only a layer inside it changed: the branch without that shortcut took 1.64 to 1.76 ms in three rounds before it was added (medians only, raw runs not kept), as main did. The first gesture round of the branch is slower than the others in both columns. Moving one instance projects in 0.06 to 0.07 ms instead of 0.05 ms in all three rounds, about 0.01 ms more; that may be noise.
- **Nested instances.** An edit of the innermost icon projects in about 3 ms, for 205 changed scene nodes, on top of the 2 ms that the edit itself takes since U1.

## Main PC

The script ran twice on each build on the main PC (AMD Ryzen 7 3700X, Node v24.22.1), main at e9eedc72 and this branch at 523e03e4. `nested` ran on the branch only. Raw: [`u2-projection-cost-main-pc.json`](u2-projection-cost-main-pc.json). Median ms per edit, first and second round:

| Page | Step | Edit, main | Edit, branch | Projection, main | Projection, branch |
| --- | --- | ---: | ---: | ---: | ---: |
| flat | source-edit | 0.64, 0.64 | 0.69, 0.67 | 1.57, 1.56 | 0.93, 0.87 |
| flat | gesture-update | 0.62, 0.62 | 0.61, 0.61 | 1.44, 1.46 | 0.85, 0.82 |
| flat | instance-move | 0.17, 0.19 | 0.17, 0.16 | 0.06, 0.06 | 0.06, 0.06 |
| nested | source-edit | not run | 2.02, 1.98 | not run | 3.00, 2.94 |
| nested | gesture-update | not run | 1.95, 1.97 | not run | 2.83, 2.87 |
| nested | instance-move | not run | 0.15, 0.15 | not run | 0.06, 0.06 |

- The projection of an edit with plain instances is cheaper here too. The slower instance move of the cloud runs does not show.
- The edit itself was 5 to 8 % slower on the branch in `source-edit` in both rounds, but not in `gesture-update`. Two rounds do not tell whether that is noise.
