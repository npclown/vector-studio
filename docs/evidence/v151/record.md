# V-151 record: tidy up and the space between several layers

Contract: [V-151](../../plans/viz-v151-tidy-up-spacing-contract.md).

## U1, cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, base main 14e099d4 (the contract, [#770](https://github.com/npclown/vector-studio/pull/770)).

| Check | Criterion | Result |
| --- | --- | --- |
| `v151-tidy.test.ts` (74) | A01 to A04, A06 | passed |
| `v151-tidy-random.test.ts` (2) | A05: 300 counted cases for C3 (1) and (3) together, 300 for C3 (2), fixed seeds; every case also compares the bands with R1 written out a second time in the test | passed |
| The whole unit suite, `vitest run` | CI | 11,530 passed, 20 skipped, 1 failed: `m2-keymap.test.ts` had no case for the new default chord. With the case added that file passes (189); the whole suite was not run again here, CI runs it |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `test:m2-next-host`, headless Chromium with SwiftShader, with one press of `Ctrl+Alt+Shift+T` | A06 | 6 passed; the chord reaches the page and is consumed there |
| `test:v94-shortcuts`, `test:v98-command-search`, `test:m8-next-host`, headless | the action in the lists | 6, 10 and 18 passed |
| `test:m2-next-host` in headed Chrome and Edge | A06 | NOT RUN yet |

## Review, 2026-12-29 KST

Independent reviewer at 67c7c84b: READY WITH FOLLOW-UPS, no defect in the product code. Its probes on the real editor (400 random documents with rotated layers, groups, rotated frames, a boolean and a curve) agreed with C2 written a second time. Four should-fix, all in the tests and this record, are applied: a layer inside a later column's extent is now a case of A01 (the first version of this record wrongly said that it cannot occur); both random tests compare the bands with R1 written out again (before, one did, though the record said both); A02 tidies every case of A01 with more than one cell and the rotated layer, line, group, curve and boolean; and the auto layout case of A04 has a real move that the layout takes back, and a drop that changes the order. Of three nits one is applied (the random coordinates stay within ±100,000). Not applied: a command on children of an auto layout frame whose move the layout takes back still records a step, as `alignNodes` does; and the test for `-0` may not be able to fail.

Not checked by the review: headed browsers, instances and texts as roots, and `spaceNodes` on groups, paths and booleans by themselves.
