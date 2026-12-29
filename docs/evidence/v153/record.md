# V-153 record: the colours of the selection

Contract: [V-153](../../plans/viz-v153-selection-colours-contract.md).

## U1, cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, base main 470cdfc2 (the contract, [#777](https://github.com/npclown/vector-studio/pull/777)).

| Check | Criterion | Result |
| --- | --- | --- |
| `v153-selection-colours.test.ts` (53) | A01 to A05 | passed |
| `v153-selection-colours-random.test.ts` (1) | A06: 400 random documents with fixed seeds, of which at least 300 must hold a colour in the selection; the rows, the places and the document after `replaceColor` are compared with sections 2 and 3 of the contract written a second time in the test support | passed |
| `v131-shape-random.test.ts` with a generator for `replaceColor`; `m8-u2-react-api.test.ts` and `m8-u6-host-api.test.ts` with the new queries and types | A01, A06 | passed |
| The whole unit suite, `vitest run`, before the review and the merge of main 8e561790 (V-152); after them the V-153 and M8 unit files, 223 tests, and CI | CI | 11,712 passed, 20 skipped; 223 passed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |

No browser test ran: nothing on the screen uses the command or the queries before U2. No cost was measured, and none is claimed.

## Review, 2026-12-29 KST

Independent reviewer at 6e4957a9: READY WITH FOLLOW-UPS, no defect in the code. In a copy it changed the code in twelve ways. The tests caught six; six survived: the model's and the custom rules' checks on a written node (two changes), which a valid colour cannot fail today, a redundant normalisation of -0, and three with no effect on the result. Applied: a layer with an image fill is now a case of A01 and so of A03 too, a place with an unknown key counts as malformed, and three document lines are more exact.
