# V-173 record: undo keys on every control of a panel, and in an extension's fields

Contract: [V-173](../../plans/viz-v173-panel-undo-keys-contract.md).

## Cloud, 2026-12-31 KST

Linux container without a GPU, Node 24.24.0, headless Chromium 1243 (the `smoke` projects), on main fbeb0643 plus this change. Keys were sent to the page; a held key is a repeated key-down of the same page.

| Check | Criterion | Result |
| --- | --- | --- |
| `v173-panel-keys.spec.ts` on the build of fbeb0643 | A8 | 13 of 16 failed, each at the expected assertion: A1 (2), A2 (4), A3 (2), A5, A6 (2) and A7 (2). The three tests of A4 passed there and prove nothing alone. `v173-alone.spec.ts` was not run there, since the export is missing |
| `pnpm test:v164-field-keys` | A1 to A7, and V-164 | 41 passed: 22 of V-164, unchanged but for helpers moved to `tests/support`, and 19 new |
| `pnpm test:unit` | A9, A10 | 13,655 passed, 20 skipped, 0 failed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A10 | passed |
| `v146-panel-layout` 28, `v57-canvas-focus` 21, `v161-text` 21 (2 skipped), `v165-export-settings` 11, `v39-styles` 14, `v62-panel-names` 6, `v159-reorder-properties` 4, `v33-svg-import` 3, `v92-number-fields` 10, `v69-font-list` 16 (1 skipped), `m8-next-host` 18 | A10 | passed |
| `v149-colour-picker` 39 of 40, `v150-label-drag` 25 of 26, `v151-tidy-up` 9 of 10, `v153-selection-colours` 16 of 17, `m4-next-host` 4 of 5, `v162-theme` 105 of 122 | A10 | the same tests fail on the build of fbeb0643: they read the drawn canvas or need the main PC's fonts |
| `v110-star-tool`, `v122-component-properties`, `v170-corners`, `v171-exposed-preferred`, `v30-export` | A10 | not judged here: tests in them wait for the WebGPU renderer or read the canvas. The first four stop on fbeb0643 too. Left to the main PC |

NOT RUN here: headed Chrome and Edge, the browser's own list of an open menu, a real input method, and real keys of a person.
