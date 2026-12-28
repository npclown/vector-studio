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

## U2 (radii and layer), cloud, 2026-12-29 KST

The same container kind and base heights as U1. Main b14f4c2 (V-147 U1) merged in.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm check`, `pnpm build` | A2, A3 | passed; 11,219 unit tests passed, 20 skipped |
| `pnpm test:v146-panel-layout`, headless, overlay and classic scrollbar | A6, A7, A13; the radius button's line and focus | 12 passed |
| `pnpm test:v62-panel-names`, headless, classic and overlay scrollbar | A11 | 6 passed (overlay: the studio's rows); new selections: two strokes, a bound fill, opacity, radius and stroke width with short and with long names, a text with "Fixed size", "Centre" and "Bottom"; new checks: legends, cut chips, 72 px |
| The suites that reach the changed sections, headless | section 8 | passed, except the runs named below |

A7, the same with both scrollbars: 0.721 for the rectangle (limit 0.75) and 0.744 for the text (limit 0.80).

| Selection | Base | U2 | Ratio |
| --- | --- | --- | --- |
| Rectangle | 975 | 827 | 0.848 |
| Rectangle with a stroke | 1,365 | 1,216 | 0.891 |
| Text | 1,052 | 950 | 0.903 |
| Frame with auto layout | 1,345 (1,401) | 1,196 (1,253) | 0.890 (0.894) |

![U1 and U2 side by side for the four selections](u2-before-after.png)

Suites run: `v146-panel-layout`, `v62-panel-names`, `v131-shapes`, `v42-align`, `v39-styles`, `v57-canvas-focus`, `v93-select-inner`, `v99-opacity-percent`, `v69-font-list`, `v110-star-tool`, `v53-flip`, `v85-text-gradient`, `v107-corner-handles`, `v87-frame-corners`, `v92-number-fields`, `v73-opacity-keys`, `v145-component-keys`, `v109-shadow-spread`, `v77-no-colour`, `e41-studio`, `v133-gradients`, `v134-image-adjust`, `m4`, `m6b`, `m7` and `m8-next-host`.

All suites but three ran before the merge of main b14f4c2, whose changes are in `editor-core`, `model` and documents; `v146-panel-layout`, `v62-panel-names` and `v107-corner-handles` ran again after it. Runs that did not pass here:

- `v107-corner-handles` A05 failed while three groups of suites ran at once, as in U1, and passed alone.
- `v64-first-draw` has no project that starts in this container: NOT RUN.

After review r1 (READY WITH FOLLOW-UPS) the radius button keeps the focus when Tab after an edit reaches it, the opacity field is wider and V-62's config has a second headless project, for the studio with an overlay scrollbar (in the M8 layout, which A11 does not name, that width cuts "Columns" and "Stretch" in the menus of Layout grid, whose rows this unit does not change); `v146-panel-layout`, `v62-panel-names`, `v99-opacity-percent`, `v39-styles` and `v87-frame-corners` ran again and passed.

Tests changed, by section 8's rule: `v146-panel-order` (the radius controls' order), `v87-corner-panel` (marks and tooltips in place of the words, the order), `v62-panel-names.test.ts` (the second exception to a visible name), `m8-u5-ui-property` (the section and the `aside` have the same radius controls in another order). `v62-panel-aside.test.ts` (A3) and `controls.json` are unchanged. The spec of V-62 no longer skips legends, except the hidden "Align", and reads a chip's box in place of its cut text.

Hand checks: no step of V-138, V-147, V-134, V-133, V-122, V-115 or V-69 names a place that moved.

## U2, main PC, headed Chrome and Edge, 2026-12-29 KST

Run at 5fe56a7, 03:15 to 03:38 KST, port 4196, 4 workers, `--trace off`, the usual `M8_N3_BASELINE`, the PC on the lock screen: the cloud's suites above and `v64-first-draw`.

Result: 416 of 420 passed. The other four are `m6b-next-host.spec.ts:489` and `:606` (M6b-A13, the system clipboard) in both browsers, twice, as in U1 behind the lock screen. They count as NOT RUN; the rerun is owed with U1's.

| Selection | Chrome and Edge, U2 | Ratio to the base |
| --- | --- | --- |
| Rectangle | 828.75 | 0.848 |
| Rectangle with a stroke | 1,221.03 | 0.892 |
| Text | 954.11 | 0.904 |
| Frame with auto layout | 1,200 | 0.890 |

A7 in both browsers: 0.722 for the rectangle (limit 0.75) and 0.745 for the text (limit 0.80).

## U3 (fill and stroke), cloud, 2026-12-29 KST

The same container kind and base heights as U1; base main b6fb321 (V-149 U1). The suites ran before the merge of main d0883f7, whose changes are outside the changed rows; `v146-panel-layout` and `v62-panel-names` ran again after it.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm check`, `pnpm build` | A2, A3 | passed after the merge of main d0883f7 (V-147 U2); 11,394 unit tests passed, 20 skipped |
| `pnpm test:v146-panel-layout`, headless, overlay and classic scrollbar | A6, A8, A13; the lines of R4 and R5 | 16 passed |
| `pnpm test:v62-panel-names`, headless, classic and overlay scrollbar | A11 | 6 passed; new selections: two gradient fills, and a gradient style bound to the fill and the stroke, with seven names and one or two fills |
| The suites that reach the changed sections, headless | section 8 | 31 suites, 193 tests passed, before the fixes of reviews r1 and r2 (below); `v107-corner-handles` A05 failed while three groups ran at once, as in U1, and passed alone |

A8, the same with both scrollbars: 0.698 for the rectangle (limit 0.74) and 0.749 for the rectangle with a stroke (limit 0.77).

| Selection | Base | U3 | Ratio |
| --- | --- | --- | --- |
| Rectangle | 975 | 724 | 0.742 |
| Rectangle with a stroke | 1,365 | 1,048 | 0.768 |
| Text | 1,052 | 926 | 0.880 |
| Frame with auto layout | 1,345 (1,401) | 1,094 (1,150) | 0.813 (0.821) |

![U2 and U3 side by side for the four selections](u3-before-after.png)

Suites run: `v146-panel-layout`, `v62-panel-names`, `v149-colour-picker`, `v133-gradients`, `v134-image-adjust`, `v39-styles`, `v57-canvas-focus`, `v71-stroke-position`, `v77-no-colour`, `v83-image-crop`, `v86-multiple-strokes`, `v91-gradient-handles`, `v92-number-fields`, `v93-select-inner`, `v34-studio`, `v35-studio`, `v68-instance-image`, `v87-frame-corners`, `v85-text-gradient`, `v99-opacity-percent`, `v69-font-list`, `v107-corner-handles`, `v110-star-tool`, `v131-shapes`, `v42-align`, `v53-flip`, `v145-component-keys`, `e41-studio`, and `m4`, `m5`, `m6b`, `m7`, `m8-next-host`.

Tests changed, by section 8's rule: `v146-panel-order` (the place of a fill's buttons, and no move buttons for a single fill), `m8-u5-ui-property` (the section and the `aside` differ by the same rule). `v62-panel-aside.test.ts` (A3) and `controls.json` are unchanged. A6 also takes two fills with two strokes, and a bound fill with a bound stroke width.

Skipped there: the test of `v69-font-list` that needs a desktop browser's real font list, and the screenshots of `v149-colour-picker`, which need an option.

Hand checks: no step of V-138, V-147, V-134, V-133, V-122, V-115, V-69 or V-149 names a place that moved.

Review r1 (2026-12-29 KST, independent reviewer, d245a30): NOT READY, one blocking finding: "Type" cut the name of a gradient bound to a style, beside the chip and the remove button. "Type" got a least width for a gradient's name.

Review r2 (2026-12-29 KST, another independent reviewer, a90e1c4): NOT READY, two blocking findings: that width, 130 px, still cut "Diamond gradient" (it needs 140), and the check of V62-A6 counted 16 px for a menu's padding and arrow where the studio's take about 29, so it could not see it. The width is 144 px, and the check now compares each menu with the width it takes by itself for its chosen option; it fails on the earlier code. Should-fix, applied: a bound paint's chip, style button and the buttons after them leave the "Type" line together. `v146-panel-layout` (16, with the chip's line for five names) and `v62-panel-names` (6) passed after it, with the same ratios.

Review r3 (2026-12-29 KST, a third independent reviewer, a9ba44f): READY WITH FOLLOW-UPS, no blocking finding; the notes on words are applied. The reviewer ran `v39-styles` (11), `v57-canvas-focus` (21), `v133-gradients` (4) and `v86-multiple-strokes` (1) at that code, and all passed; the other suites run again at it with the headed run.
