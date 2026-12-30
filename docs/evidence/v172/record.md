# V-172 record: the text style of a text inside an instance

Contract: [V-172](../../plans/viz-v172-instance-text-style-overrides-contract.md).

## U1 (format, expansion, upkeep), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 24.22.1. Written on main at 1705fcfd.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v172-model.test.ts` | A01, A02 | 10 passed |
| `tests/unit/v172-expansion.test.ts` | A03, A04, A05 | 13 passed |
| `tests/unit/v172-readers.test.ts` | A06 | 7 passed |
| `tests/unit/v172-upkeep.test.ts` | A15 | 9 passed |
| 8 faults put into the engine one at a time (the merge of two records, the px line height, the style under an outer record, the font size binding, a run's letter spacing, what an override needs, the measuring rule, the pass of K5) | A03 to A06, A15 | tests fail each time |
| `vitest run`, the whole unit suite in six shards | A09 | 13,664 passed, 20 skipped, 3 failed: `tests/unit/m8-u3-ui-api.test.ts` compares the exports of `ui` with those of `react`, and `ui` lacked the new ones; with them it passes |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A09 | passed |
| Browser suites, headless on SwiftShader | A09 | see below |

What differs from the contract:

- `packages/ui/src/index.ts` changed after all, by three lines: the M8 rule that `ui` re-exports all of `react` needs the new type there. The helper `layerTypography` and its answer's type are in the same lists, so U3 finds them where the panel imports from. No other file of `ui` changed.
- `exportCss` writes the box of an instance and nothing of its content, so its text style comment can only be seen on a detached text. A06 checks it there, and the rest of the instance's CSS against the oracle.
- The oracle under `tests/support/v172-typography.ts` does not rewrite a component for a variable mode. A04 and the last case of A06 are checked by stated sizes and boxes, the box against that of the same document without the record.
