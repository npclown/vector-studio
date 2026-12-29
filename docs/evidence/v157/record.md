# V-157 record: styles come along when layers are pasted into another file

Contract: [V-157](../../plans/viz-v157-paste-styles-across-files-contract.md).

## U1, cloud, 2026-12-29 KST

The fragment key `tables` and the four style tables. Linux container, no GPU, Node 24.22.1, headless Chromium with SwiftShader for WebGPU and a geometry WASM built in the container, branched from main 3ac5e6d0 (V-156 U2).

| Check | Criterion | Result |
| --- | --- | --- |
| `v157-paste-styles.test.ts` (39) | A01, A02, A03, A09 | passed; 27 of the first 34 failed before the code, the other 7 describe what stays as it was |
| `v157-paste-random.test.ts` (300 pairs, fixed seed) | A04 | passed |
| `pnpm test:unit`, whole suite in two shards | CI | 12,000 passed, 20 skipped at the reviewed code but for one test added after it |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed on the touched files and packages |
| `test:v157-paste-tables` | A08, and the two-tab run of A10 headless | 3 passed |
| `test:v39-styles`, `test:m7-next-host`, `test:v54-copy-style`, `test:v66-stored-files`, `test:v156-layer-commands`, `test:m2-next-host`, `test:m8-next-host` | A10 headless | 14, 2, 1, 14, 7, 6 and 18 passed, at 246ed44e |
| `git diff origin/main --name-only` | A10 | nothing under `contracts`, `renderer-*`, `webgpu-host`, `geometry-*` or `persistence-idb`; in `model` only `parse.ts` and the export of `validateTables` with its result type in `index.ts`; `FORMAT_REVISION` is 15 |
| The headed suites in Chrome and Edge | A08, A10 | 124 of 124 that ran; three clipboard tests owed, see below |

[The first file's styles in the second file, after the colour of "Brand" was changed there](recoloured.png), Chrome on the main PC; the text is black on the black page.

- The two texts of A01's "as before" cases (`tests/fixtures/v157/`) were written by the code of 3ac5e6d0, not of 3e96167 as the contract says; `copyFragment` did not change between them.
- Rules were taken out of the code one at a time, 18 changes before the review and more by the reviewer, and tests were added where nothing failed (see the review). What still fails no test: the filter of R2, which passes over the styles that only a linked component names (without it such a style is added in the trial and left out as unused, so the result is the same); the comparison of tables in `planStyles` (values of two kinds are never equal); and the freezing of the read tables.

Existing tests that expected no binding in another document, changed to the new rule:

| Test | Was | Is |
| --- | --- | --- |
| `v39-commands.test.ts`, two tests of V39-A06 | the colour style binding is gone | the style is added and the binding holds |
| `v81-text-styles.test.ts`, V81-A6 | the text style binding is gone | the same |
| `v88-effect-styles.test.ts`, V88-A5 | the effect style binding is gone | the same |
| `v138-grid-styles.test.ts`, V138-A11 | the grid style binding is gone | the same |

### Review, U1, 2026-12-29 KST

Independent reviewer at 246ed44e: READY WITH FOLLOW-UPS, no fault in the product code. On random documents of its own generator (components, nested and overridden instances, auto layout, hugging, variables and modes; 2,116 pastes and 1,306 `pasteReplace` in the largest run) every paste from elsewhere equalled main's but for bindings and added styles, drew main's IDs plus one per added style, left the target's tables alone and undid exactly; pastes in place were byte-equal to main's. 1,000 styles of one name with eight effects each took about 0.45 s. Applied:

- Four tests for lines whose loss no test noticed: the target's variables stay when a style is left out; a drawn ID, and an ID of the target's tables, equal to one the trial uses; a left-out style in `pasteReplace`. Each was seen to fail with its line taken out.
- V-138's limits and V147-E6 said that no style travels; two comments; a hidden default argument in `symbols.ts`.

Kept: the table comparison and the freezing named above. Not covered by the reviewer's random runs: custom layers, booleans, variant sets, component properties and images.

No review ran after these last edits. After them these ran in the cloud: 50 unit files that touch styles, instances and pasting (1,457), `lint`, `format:check`, `typecheck`, `check:boundaries`, `build`, `test:v157-paste-tables` (3) and `test:m2-next-host` (6). CI runs the whole unit suite on the final code.

### Main PC, headed, U1, 2026-12-29 17:54 to 18:02 KST

At 13089c1c, a fresh clone with the geometry WASM, reported by the session that ran it: all 124 tests that ran passed at the first try in headed Chrome and Edge. Port 4196 where the suites use 4194, 4 workers, `--trace off`, the PC on the Windows lock screen.

Each browser: `v157-paste-tables` 2 of 3, `v39-styles` 14, `m7-next-host` 2, `v54-copy-style` 1, `v66-stored-files` 14, `v156-layer-commands` 6 of 7, `m2-next-host` 5 of 6, `m8-next-host` 18.

**NOT RUN, owed on the unlocked PC, both browsers**, because they use the system clipboard, which is empty on the lock screen: "Ctrl+C and Ctrl+V take the styles to another tab" (V-157), "M2-A13: copy, cut and paste through the system clipboard, also in a second tab" (m2) and "Paste to replace" puts the copied ellipse in the place of a rectangle (V-156). They pass headless in the cloud. With this A08 is met for styles, and A10 for U1 but for these three and the user's hand check.
