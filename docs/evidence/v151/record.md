# V-151 record: tidy up and the space between several layers

Contract: [V-151](../../plans/viz-v151-tidy-up-spacing-contract.md).

## U1, cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, base main 14e099d4 (the contract, [#770](https://github.com/npclown/vector-studio/pull/770)).

| Check | Criterion | Result |
| --- | --- | --- |
| `v151-tidy.test.ts` (66) | A01 to A04, A06 | passed |
| `v151-tidy-random.test.ts` (2) | A05: 300 counted cases for C3 (1) and (3) together, 300 for C3 (2), fixed seeds; every case also compares the bands with R1 written out a second time in the test | passed |
| The whole unit suite, `vitest run` | CI | 11,530 passed, 20 skipped, 1 failed: `m2-keymap.test.ts` had no case for the new default chord. With the case added that file passes (189); the whole suite was not run again here, CI runs it |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `test:m2-next-host`, headless Chromium with SwiftShader, with one press of `Ctrl+Alt+Shift+T` | A06 | 6 passed; the chord reaches the page and is consumed there |
| `test:v94-shortcuts`, `test:v98-command-search`, `test:m8-next-host`, headless | the action in the lists | 6, 10 and 18 passed |
| `test:m2-next-host` in headed Chrome and Edge | A06 | NOT RUN yet |

A01 names "a layer inside a later column's extent". By R1 a layer whose centre lies inside a later layer's box joins that layer, so the test has the two forms that can occur: a layer that a later column's extent partly covers, and one that lies wholly inside the extent of the column before it.
