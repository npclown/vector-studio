# V-153 record: the colours of the selection

Contract: [V-153](../../plans/viz-v153-selection-colours-contract.md).

## U1, cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, base main 470cdfc2 (the contract, [#777](https://github.com/npclown/vector-studio/pull/777)).

| Check | Criterion | Result |
| --- | --- | --- |
| `v153-selection-colours.test.ts` (54) | A01 to A05 | passed |
| `v153-selection-colours-random.test.ts` (1) | A06: 400 random documents with fixed seeds, of which at least 300 must hold a colour in the selection; the rows, the places and the document after `replaceColor` are compared with sections 2 and 3 of the contract written a second time in the test support | passed |
| `v131-shape-random.test.ts` with a generator for `replaceColor`; `m8-u2-react-api.test.ts` and `m8-u6-host-api.test.ts` with the new queries and types | A01, A06 | passed |
| The whole unit suite, `vitest run` | CI | 11,712 passed, 20 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |

No browser test ran: nothing on the screen uses the command or the queries before U2. No cost was measured, and none is claimed.
