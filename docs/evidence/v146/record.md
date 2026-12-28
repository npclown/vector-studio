# V-146 record: a shorter property panel

Contract: [V-146](../../plans/viz-v146-panel-order-contract.md).

## U1 (order), cloud, 2026-12-28 KST

Linux container, no GPU, Node 24.22.1, base main 5c6a8982. The base heights (`tests/v146-panel-layout/base-heights/`) and the control list (`tests/fixtures/v146-panel/controls.json`) were made at the base, in this pull request's first commit, before any change of the panel; one entry of the list was added later, also made at the base (below).

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm run test:unit` | A1 to A4 | 11,027 passed, 20 skipped; new: `v146-panel-order.test.ts` (120). `v62-panel-aside.test.ts` (the `aside`, A3) is unchanged |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | all units | passed |
| `pnpm test:v146-panel-layout`, headless, overlay and classic scrollbar | A5, A6, A13 | 8 passed; A6 alone, after the fix below, 24 of 24 |
| The other suites that open the studio or the M8 layout, headless (software renderer) | section 8 | passed, except the runs named below |

Heights of the panel in CSS px at 1,280 × 900, overlay scrollbar (classic in brackets where it differs). U1 has no limit to meet; the gain is the "Align" legend and the merged "Name and visibility".

| Selection | Base | U1 | Ratio |
| --- | --- | --- | --- |
| Rectangle | 975 | 918 | 0.941 |
| Rectangle with a stroke | 1,365 | 1,307 | 0.958 |
| Text | 1,052 | 995 | 0.945 |
| Frame with auto layout | 1,345 (1,401) | 1,288 (1,344) | 0.957 (0.959) |

![Base and U1 side by side for the four selections](u1-before-after.png)

Runs that did not pass here:

- Also failing at the base: six tests of `v30-export` (blurs against the oracle) and one of `v38-rulers` (needs a renderer).
- `v107-corner-handles` A05 and `v133-gradients` A12 failed while three suites ran at once and passed alone (A05 in 5 of 5 runs, with a five-second wait for the software renderer's canvas).
- `v64-first-draw`, `v20-count` and `v21-count` have no project that starts in this container: NOT RUN.

Tests changed, by section 8's rule: `v131-shape-ui`, `v42-align-buttons`, `m8-u6-next-host`, `m8-u5-ui-property` (order and legend markup); `m6b-u9-next-host` (the test log's panel); `m8-next-host` (Dash pattern in place of a corner radius as the Appearance field below the column's box); `m4-next-host` and `m6b-next-host` (controls looked up in the whole panel); `v93-select-inner` (Fill within 40 presses of Tab in place of 20); `v39-styles` and `v57-canvas-focus` (which button's menu is opened). `v62-panel-names.test.ts` takes its selections from `tests/support/v62-panel-cases.ts`, without a change of them. Confirmed unchanged: `m8-n3-read.ts`, `v99-opacity-percent`, `v69-font-list`, `v110-star-tool`, `v42-align`, `v53-flip`, `v85-text-gradient`. Not by this item: `v62-panel-names` counts 13 tool buttons, since V-145 added the hand tool.

Review r1 found that A6 numbered the controls before the screen-pick buttons had mounted, so the late buttons had no number (it failed in the reviewer's repeats). The test now waits until the number of controls has stood still for ten frames. The control list also reads the text of a text area and has one more selection, an instance with a focused text layer; it was made again at the base, and the other entries came out the same.

Hand-check words corrected with this unit: V-138 (where "Mode" stands, and "Create component", which V-145 left as "Create symbol") and V-147 (the "Visible" checkbox of "Layer").

Review r2 (f1dc52c): READY WITH FOLLOW-UPS, no blocking finding; the reviewer made the control list again from the base and got the committed file. Its notes on words, and a wait before the heights are read, are applied.

## U1, main PC, headed Chrome and Edge, 2026-12-29 KST

Base heights recorded at d1f5ff5 with `V146_RECORD=1` (`chrome.json` and `edge.json`, byte-identical); suites run at d11d23b, 01:39 to 02:01 KST, port 4196, 4 workers, `--trace off`, the usual `M8_N3_BASELINE`. The suites: `v146-panel-layout`, `v131-shapes`, `v42-align`, `v39-styles`, `v57-canvas-focus`, `v62-panel-names`, `v93-select-inner`, `v99-opacity-percent`, `v69-font-list`, `v110-star-tool`, `v53-flip`, `v85-text-gradient`, `v64-first-draw`, `v107-corner-handles`, `v133-gradients`, `v134-image-adjust`, `v145-component-keys`, `e41-studio`, and `m1`, `m2`, `m3`, `m4`, `m5`, `m6b`, `m7`, `m8-next-host`.

Result: 334 of 340 passed. The other six are three tests of the system clipboard in both browsers, `m2-next-host.spec.ts:933` (M2-A13) and `m6b-next-host.spec.ts:489` and `:606` (M6b-A13). They failed again on a repeat, and fail the same way, twice, at the base d1f5ff5. The PC stood on the Windows lock screen after a restart, where Windows refuses the clipboard (`OpenClipboard` error 5); that this is the cause is likely, not proven. They count as NOT RUN for this unit. U1 changes no clipboard or paste code, and the A13 tests of both suites passed headless in the cloud on the final code. The whole run, the `m8` budget test included, was made behind the lock screen, unlike earlier runs.

| Selection | Chrome and Edge, U1 | Ratio to the base |
| --- | --- | --- |
| Rectangle | 919.89 | 0.941 |
| Rectangle with a stroke | 1,312.17 | 0.958 |
| Text | 998.47 | 0.946 |
| Frame with auto layout | 1,291.14 | 0.957 |

Owed: `m2-next-host` and `m6b-next-host` again, headed, once the PC is unlocked.
