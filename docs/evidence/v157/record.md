# V-157 record: styles come along when layers are pasted into another file

Contract: [V-157](../../plans/viz-v157-paste-styles-across-files-contract.md).

## U1, cloud, 2026-12-29 KST

The fragment key `tables` and the four style tables. Linux container, no GPU, Node 24.22.1, headless Chromium with SwiftShader for WebGPU and a geometry WASM built in the container, branched from main 3ac5e6d0 (V-156 U2).

| Check | Criterion | Result |
| --- | --- | --- |
| `v157-paste-styles.test.ts` (35) | A01, A02, A03, A09 | passed; 27 of the first 34 failed before the code, the other 7 describe what stays as it was |
| `v157-paste-random.test.ts` (300 pairs, fixed seed) | A04 | passed |
| `pnpm test:unit`, whole suite in two shards | CI | 12,000 passed, 20 skipped (one test was added after it and run alone) |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed on the touched files and packages |
| `test:v157-paste-tables` | A08, and the two-tab run of A10 headless | 3 passed |
| `test:v39-styles`, `test:m7-next-host`, `test:v54-copy-style`, `test:v66-stored-files`, `test:v156-layer-commands`, `test:m2-next-host`, `test:m8-next-host` | A10 headless | running |
| `git diff origin/main --name-only` | A10 | nothing under `contracts`, `renderer-*`, `webgpu-host`, `geometry-*` or `persistence-idb`; in `model` only `parse.ts` and the export of `validateTables` with its result type in `index.ts`; `FORMAT_REVISION` is 15 |
| The headed suites in Chrome and Edge | A08, A10 | NOT RUN yet, see below |

[The first file's styles in the second file, after the colour of "Brand" was changed there](recoloured.png), headless Chromium.

- The two texts of A01's "as before" cases (`tests/fixtures/v157/`) were written by the code of 3ac5e6d0, not of 3e96167 as the contract says; `copyFragment` did not change between them.
- Each rule was taken out of the code once, 18 changes. Seventeen made a test fail, one of them only after the test for an ID that names no entry was added. The one that did not is the filter of R2, which passes over the styles that only a linked component names: without it such a style is added in the trial and left out as unused, so the result is the same.

Existing tests that expected no binding in another document, changed to the new rule:

| Test | Was | Is |
| --- | --- | --- |
| `v39-commands.test.ts`, two tests of V39-A06 | the colour style binding is gone | the style is added and the binding holds |
| `v81-text-styles.test.ts`, V81-A6 | the text style binding is gone | the same |
| `v88-effect-styles.test.ts`, V88-A5 | the effect style binding is gone | the same |
| `v138-grid-styles.test.ts`, V138-A11 | the grid style binding is gone | the same |
