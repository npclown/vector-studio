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

Review r3 (2026-12-29 KST, a third independent reviewer, a9ba44f): READY WITH FOLLOW-UPS, no blocking finding; the notes on words are applied. The reviewer ran `v39-styles` (11), `v57-canvas-focus` (21), `v133-gradients` (4) and `v86-multiple-strokes` (1) at that code, and all passed; most of the others ran again in the headed run below.

## U3, main PC, headed Chrome and Edge, 2026-12-29 KST

Run at 39b6398, 05:48 to 06:07 KST, port 4196, 4 workers, `--trace off`, the usual `M8_N3_BASELINE`, the PC on the lock screen. The suites: the cloud's of U3 less `m5-next-host`, `v42-align`, `v53-flip`, `v69-font-list`, `v87-frame-corners`, `v107-corner-handles` and `v110-star-tool`.

Result: 332 of 336 passed. The other four are `m6b-next-host.spec.ts:489` and `:606` (M6b-A13, the system clipboard) in both browsers, twice, as in U1 behind the lock screen. They count as NOT RUN; the rerun is owed with U1's.

| Selection | Chrome and Edge, U3 | Ratio to the base |
| --- | --- | --- |
| Rectangle | 726.19 | 0.743 |
| Rectangle with a stroke | 1,052.89 | 0.769 |
| Text | 930.11 | 0.881 |
| Frame with auto layout | 1,097.44 | 0.814 |

A8 in both browsers: 0.700 for the rectangle (limit 0.74) and 0.751 for the rectangle with a stroke (limit 0.77).

After the merge of main 0a75efe (U5, list icons, no panel code): `pnpm check` and `pnpm build` passed (11,403 unit tests, 20 skipped), and `v146-panel-layout` in the cloud (20).

## U5 (list icons), cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, base main d0883f7b. U3 runs beside it in its own pull request; the two share no rows.

| Check | Criterion | Result |
| --- | --- | --- |
| `v146-list-icons.test.ts` (9 tests) | A12: icon and no text, names, tooltips, seven different drawings, the eye follows the state | passed; fails at the base |
| `pnpm test:v146-panel-layout`, headless, overlay and classic scrollbar | A12 in both layouts: names, tooltips, icons inside their buttons, the clicks' results, three Tab stops a row | 16 passed |
| `pnpm run test:unit`; `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | all units | 11,403 passed, 20 skipped; passed |
| `m8-next-host`, `v20-count`, `v55-duplicate-page`, `v97-page-reorder`, `v58-rename-pages`, `v48-layer-drag` (section 8), headless | section 8 | passed |
| 20 more suites that use the left column, headless: `v96`, `v101`, `v106`, `v66`, `v99`, `v124`, `v98`, `v51`, `v129`, `e41-studio`, `v57`, `v68`, `v122` (two), `v94`, `v131`, `v104`, `v102`, `v145`, `v62` | no regression | passed |

`v20-count` ran with its browser path pointed at this container's Chromium. `v21-count` and `m1-next-host` have no project that starts here: NOT RUN. Headed Chrome and Edge on the main PC: owed at this point.

Boxes measured before and after, 1,280 × 900: in the M8 layout the page row (21 px), the reorder row (21), a layer row (37), the layer tree (240) and the canvas origin are the same; in the studio a layer row is the same (22.8), the page buttons take 24 px in place of 68.4 and the reorder buttons 24 in place of 22.8, so the layer list starts 43 px higher.

![The lists before and after, studio on the left, M8 layout on the right](u5-before-after.png)

Tests changed, by section 8's rule: `m8-next-host.spec.ts`, `v20-render-count.spec.ts` and `m8-u4-ui-layers.test.ts` read "hide" and "show" from the accessible name in place of the text. The other tests of section 8's U5 rows are unchanged.

Hand check 3 of section 8 matches the screen as written.

Review r1 (c89baea, independent reviewer): READY WITH FOLLOW-UPS, no blocking finding. Applied: the A12 browser test reads the M8 layout's row height of 37 px and moves a layer two places for "front" and "back"; the M8 page buttons stretch again when a page name wraps. Not applied: no test says which of the seven drawings is the right one, only that they differ; the reviewer checked them by eye. After it, `v146-panel-layout`, `m8-next-host` and `v20-count` ran again and passed (16, 18 and 5 tests).

## U5, main PC, headed Chrome and Edge, 2026-12-29 KST

Run at 32db409c, 05:26 to 05:40 KST, port 4196, 4 workers for the headed suites, `--trace off`, the usual `M8_N3_BASELINE`, the PC on the lock screen. The suites: `v146-panel-layout`, `m1-next-host`, `m2-next-host`, `m8-next-host`, `v48-layer-drag`, `v55-duplicate-page`, `v57-canvas-focus`, `v58-rename-pages`, `v66-stored-files`, `v96-layer-search-menu`, `v97-page-reorder`, `v101-component-list`, `v106-command-search-studio`, `v129-editable-booleans`, `e41-studio`; and `v20-count` and `v21-count`, headless in the bundled Chromium 151.

Result: 261 of 265 passed. The other four:

- `m2-next-host.spec.ts:933` (M2-A13, the system clipboard) in both browsers, twice, as in U1 behind the lock screen. It counts as NOT RUN; the rerun is owed with U1's.
- Both tests of `v21-count`, twice: the bundled Chromium gives no WebGPU adapter on this PC. They fail the same way on main d0883f7b and on b6fb321e. With `V21_CHROMIUM` set to the installed Chrome 159, headless, 2 of 2 passed at 32db409c.

## U4 (text), cloud, 2026-12-29 KST

The same container kind and base heights as U1; base main decb7a98 (U3).

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm check`, `pnpm build` | A2, A3 | passed; 11,403 unit tests passed, 20 skipped |
| `pnpm test:v146-panel-layout`, headless, overlay and classic scrollbar | A6, A9, A10; the lines of R6; F2's two fields to a line | 28 passed |
| `pnpm test:v62-panel-names`, headless, classic and overlay scrollbar | A11 | 6 passed |
| The suites that reach the text fields or a place in the column, headless | section 8 | 21 more suites passed |

A9, the same with both scrollbars: 0.784 for the text (limit 0.82).

A10, against the base of U1. In brackets the classic scrollbar, where it differs:

| Selection | Base | U4 | Ratio | Limit |
| --- | --- | --- | --- | --- |
| Rectangle | 975 | 724 | 0.742 | 0.78 |
| Rectangle with a stroke | 1,365 | 1,048 | 0.768 | 0.80 |
| Text | 1,052 | 831 | 0.790 | 0.84 |
| Frame with auto layout | 1,345 (1,401) | 1,094 (1,150) | 0.813 (0.821) | 0.85 |

With the rectangle selected and the column scrolled to the top, the bottom of Effects is inside the column's visible box.

R6: over the 27 combinations of the three menus none is cut. "Vertical" shares the line in all 27 with an overlay scrollbar and in 19 with a classic one; in the other 8 it has a line of its own. There a change of a menu can move the fields below it by one line, 47 px, and the Text section is then 0.87 of its base height; A9 names the default text only. These counts hold for this container's fonts. The same test also covers two texts with mixed values, and menus without `field-sizing`: nothing is cut.

![The base and U4 side by side for the four selections](u4-before-after.png)

The base halves of the picture are those of U1's picture.

Suites run beside the two above: `v149-colour-picker`, `v133-gradients`, `v34-studio`, `v39-styles` (with `v81-text-styles`), `v42-align`, `v49-text-styles`, `v53-flip`, `v57-canvas-focus`, `v69-font-list`, `v70-text-formatting`, `v77-no-colour`, `v85-text-gradient`, `v92-number-fields`, `v99-opacity-percent`, `v110-star-tool`, `v112-list-levels`, `v115-text-case-spacing`, `v122-component-properties`, `v145-component-keys`, `m6b` and `m8-next-host`. `m6a` and `m6c-next-host` need an installed Chrome: NOT RUN; they test text on the canvas. Headed Chrome and Edge on the main PC: owed at this point.

Skipped there, as in U3: one test of `v69-font-list` and the screenshots of `v149-colour-picker`.

No existing test changed what it asserts, except that the heights test now holds A10's limits. The Tab test (A6) also takes a text whose menus need two lines. Confirmed unchanged: `v25-text-colour`, the Tab steps of `m8-next-host` and `v85-text-gradient`.

Hand checks: no step of V-138, V-122, V-115 or V-69 names a line of the Text section that moved.

Review r1 (2026-12-29 KST, independent reviewer, 81ee909): READY WITH FOLLOW-UPS, no blocking finding. Two should-fix (the owed headed run and the last unit's duties were not named) and the nits on mixed values, `field-sizing`, the 0.87 and the Tab test, all applied. The reviewer measured 32 cases in both layouts with both scrollbars, with and without `field-sizing`: no menu cut.

## U4, main PC, headed Chrome and Edge, 2026-12-29 KST

Run at 886242d4, 06:50 to 07:04 KST, port 4196, 4 workers, `--trace off`, the usual `M8_N3_BASELINE`, the PC on the lock screen. The suites: `v146-panel-layout`, `v62-panel-names`, `v149-colour-picker`, `v39-styles`, `v57-canvas-focus`, `v69-font-list`, `v70-text-formatting`, `v77-no-colour`, `v85-text-gradient`, `v92-number-fields`, `v110-star-tool`, `v112-list-levels`, `v115-text-case-spacing`, `v122-component-properties`, `v145-component-keys`, `m6b` and `m8-next-host`.

Result: 310 of 314 passed. The other four are `m6b-next-host.spec.ts:489` and `:606` (M6b-A13, the system clipboard) in both browsers, twice, as in U1 behind the lock screen. They count as NOT RUN; the rerun is owed with U1's.

| Selection | Chrome and Edge, U4 | Ratio to the base | Limit (A10) |
| --- | --- | --- | --- |
| Rectangle | 726.19 | 0.743 | 0.78 |
| Rectangle with a stroke | 1,052.89 | 0.769 | 0.80 |
| Text | 834.14 | 0.790 | 0.84 |
| Frame with auto layout | 1,097.44 | 0.814 | 0.85 |

In both browsers: A7 0.722 for the rectangle and 0.745 for the text; A8 0.700 and 0.751; A9 0.784. A rectangle's Effects end inside the column. "Vertical" has its own line in 6 of the 27 combinations.
