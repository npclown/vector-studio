# V-164 record: undo keys and Escape in a panel field

Contract: [V-164](../../plans/viz-v164-field-keys-contract.md).

## Cloud, 2026-12-30 KST

Linux container without a GPU, Node 24.22.1, headless Chromium 1243 (the `smoke` projects), on main 2336f7dc plus this change. Keys were sent to the page; a held key is a repeated key-down of the same page.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v164-field-keys` on the build of 2336f7dc | A11 | 15 of 19 failed, each at the expected assertion: A1 (three tests), A2 (the new press), A3 (number field and Link), A4 (two), A5, A6 (two), A7, A9 (panel and alone) and A13. Passed there: the other two of A2, A8 and A10, which prove nothing alone |
| `pnpm test:v164-field-keys` | A1 to A10, A13 | 19 passed |
| `tests/unit/v164-field-keys.test.ts` | K1: the keys, and the same letter as editor-core's `eventToken` | passed |
| `pnpm test:unit` | A12 | 12,540 passed, 20 skipped, 0 failed; `m9-u1-text-field` and `m8-u7-text-run-focus` unchanged |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A12 | passed |
| `m6b-next-host` 19, `m8-next-host` 18, `v39-styles` 14, `v57-canvas-focus` 21, `v58-rename-pages` 6, `v62-panel-names` 6, `v69-font-list` 16 (1 skipped), `v92-number-fields` 10, `v99-opacity-percent` 3, `v152-spacing-units` 6, `v154-find-replace` 18, `v161-text` 21 (2 skipped), `v146-panel-layout` 28, `v37-studio` 1 | A12, and two suites beyond it | passed |
| `v149-colour-picker` 39 of 40 (1 more skipped), `v150-label-drag` 25 of 26, `v151-tidy-up` 9 of 10, `v153-selection-colours` 16 of 17, `m4-next-host` 4 of 5 | A12 | one failure each, in a test that reads the drawn canvas (`m4`: that expects no WebGPU error). The same test fails at the same place on 2336f7dc |
| `v122-component-properties`, `v131-shapes`, `v134-image-adjust` | A12 | not judged here: their tests read the drawn canvas early and stop there, on 2336f7dc too. Left to the main PC |
| `v162-theme` 29 of 30, `v148-spacing-handles` 0 of 4 | beyond A12 | the WebGPU guide test fails on 2336f7dc too; `v148` waits for the WebGPU renderer, which this container never starts |

After the evidence review ([contract, section 8](../../plans/viz-v164-field-keys-contract.md#8-record)) the suite has 22 tests: a held letter that becomes the undo key (failed at aa9e8f2e, passes with the correction), a host that moves the focus when an undo takes its field away, and the undo of a font on its own, which fails on 2336f7dc. All 22 passed on the corrected build, and so did the unit tests of the panel fields, the picker and V-164.

NOT RUN here: headed Chrome and Edge, a real input method, and real keys of a person.
