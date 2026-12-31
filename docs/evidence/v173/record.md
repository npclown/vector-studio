# V-173 record: undo keys on every control of a panel, and in an extension's fields

Contract: [V-173](../../plans/viz-v173-panel-undo-keys-contract.md).

## Cloud, 2026-12-31 KST, before the merge of main 930bd21

Linux container without a GPU, Node 24.24.0, headless Chromium 1243 (the `smoke` projects), on main fbeb0643 plus this change. Keys were sent to the page; a held key is a repeated key-down of the same page.

| Check | Criterion | Result |
| --- | --- | --- |
| `v173-panel-keys.spec.ts` on the build of fbeb0643 | A8 | 13 of 16 failed, each at the expected assertion: A1 (2), A2 (4), A3 (2), A5, A6 (2) and A7 (2). The three tests of A4 passed there and prove nothing alone. `v173-alone.spec.ts` was not run there, since the export is missing |
| `pnpm test:v164-field-keys` | A1 to A7, and V-164 | 41 passed: 22 of V-164, unchanged but for helpers moved to `tests/support`, and 19 new |
| `pnpm test:unit` | A9, A10 | 13,655 passed, 20 skipped, 0 failed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A10 | passed |
| `v146-panel-layout` 28, `v57-canvas-focus` 21, `v161-text` 21 (2 skipped), `v165-export-settings` 11, `v39-styles` 14, `v62-panel-names` 6, `v159-reorder-properties` 4, `v33-svg-import` 3, `v92-number-fields` 10, `v69-font-list` 16 (1 skipped), `m8-next-host` 18 | A10 | passed |
| `v149-colour-picker` 39 of 40, `v150-label-drag` 25 of 26, `v151-tidy-up` 9 of 10, `v153-selection-colours` 16 of 17, `m4-next-host` 4 of 5, `v162-theme` 105 of 122 | A10 | the same tests fail on the build of fbeb0643: they read the drawn canvas or need the main PC's fonts |
| `v110-star-tool`, `v122-component-properties`, `v170-corners`, `v171-exposed-preferred`, `v30-export` | A10 | not judged here: tests in them wait for the WebGPU renderer or read the canvas. The first four stop on fbeb0643 too. Of `v30-export`, six of the first 73 tests fail, the same six on fbeb0643 (pixel comparisons); the rest was not judged. Left to the main PC |

## Cloud, after the merge of main 930bd21 (V-171 U3, V-172 U1) and the review's fixes

The independent review of d282301a found nothing blocking: two should-fix on this record and eight nits. All are applied. In the code, a repeat of a held key now counts only on the control it began on, and on the controls without text the keys do nothing while a pointer holds any slider, also after Tab. The tests of A1, A2 and A7 check more: the tool, redo, and the M8 layout. The same container ran these on the fixed code.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v164-field-keys` | A1 to A7, and V-164 | 42 passed, 20 of them new, in the second review's run at 0c22d6ce. An earlier run had 41: the slider test expected a wrong step count after Tab and was corrected |
| `pnpm test:unit` | A9, A10 | 13,701 passed, 20 skipped, 0 failed |
| `build`, `typecheck`, and `eslint` and `prettier` on the changed files | A10 | passed |
| `v146-panel-layout` 28, `v57-canvas-focus` 21, `v161-text` 21 (2 skipped), `v165-export-settings` 11, `v39-styles` 14, `v159-reorder-properties` 5 | A10 | passed |
| `v149-colour-picker` 39 of 40, `v150-label-drag` 25 of 26, `v151-tidy-up` 9 of 10, `v153-selection-colours` 16 of 17, `v162-theme` 105 of 122 | A10 | the failures are those of the first table, and of fbeb0643 |

The other suites of A10 were not repeated here after the merge. The base run of the first table was not repeated with the tests this section changed. No test covers K4's "unless the host or the panel moved it to another control", nor a repeat on another control after the first one was removed.

The second review, of 0c22d6ce, found nothing blocking: two should-fix and five nits, all in the documents and applied there.

## Main PC, 2026-12-31 09:55 to 10:55 KST, headed Chrome and Edge

At 6628bbfa in a fresh clone: 1,118 runs, 1,116 passed, 2 skipped, 0 failed, none repeated. The numbers below are for each browser; both gave the same.

| Suites | Criterion | Passed in each browser |
| --- | --- | --- |
| `v164-field-keys`, with `v173-panel-keys` | A1 to A7, and V-164 | 42 |
| `v146-panel-layout` 14, `v162-theme` 122, `v110-star-tool` 1, `v122-component-properties` 2, `v170-corners` 12, `v171-exposed-preferred` 9, `v57-canvas-focus` 21, `v149-colour-picker` 40 (1 skipped: a screenshot test that needs `V149_SHOTS`), `v150-label-drag` 26, `v165-export-settings` 11, `v39-styles` 14, `v62-panel-names` 5, `v151-tidy-up` 10, `v153-selection-colours` 17, `v159-reorder-properties` 5, `v161-text` 23, `v69-font-list` 17, `v92-number-fields` 10, `v33-svg-import` 3, `m4-next-host` 5, `m8-next-host` 18 with the committed baseline, `v30-export` 131 | A10 | all |

Differences from the committed setup: port 4196 (`v162`, `v110` and `m4` on their own), `--trace off`, and the geometry WASM copied from the main checkout. The PC was locked. No test used the system clipboard or sent keys outside the page.

NOT RUN anywhere: the browser's own list of an open menu, a real input method, and real keys of a person. The last two are in the user's hand check.
