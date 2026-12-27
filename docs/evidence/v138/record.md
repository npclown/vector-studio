# V-138 record: variable aliases, variable modes on frames, grid styles

Contract: [V-138](../../plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md).

## U1 (aliases), cloud, 2026-12-28 KST

Linux container, no GPU, Node 24.22.1, on main f8996715.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm run test:unit` | A01 to A03, A15 | 10,649 passed, 20 skipped; new: `v138-aliases.test.ts` (27) and `v138-aliases-ui.test.ts` (5) |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A15 | passed |
| `pnpm test:v39-styles`, headless project (the export is read, the canvas is not) | A03 (the open menu), A04, and the V-39, V-81 and V-88 suites | 9 passed |

![Left: the menu "Use a variable" of Color 1 with the choice Color 2. Right: Color 1 with the chip Color 2 in both modes](u1-link-menu-and-chips.png)

After the review's changes: `typecheck`, lint of the changed files, `pnpm build`, the V-39, V-88, V-138 and m8 unit files (299 passed) and `pnpm test:v39-styles` (9 passed) again; the whole unit suite runs in CI.

## U1 (aliases), main PC, headed Chrome and Edge, 2026-12-28 KST

At 81f4bc49, 06:27:38 to 06:30:14 KST, as reported by the main PC's session: 54 passed, 0 failed, no repeats. The only difference from the commit was port 4196 instead of 4194 in the Playwright configs, since the user's editor holds 4194. Nothing was run on the base commit.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v39-styles` | A04 (the canvas is read too), A15 | 18 passed over 4 spec files, `v138-aliases.spec.ts` included |
| `pnpm test:m8-next-host`, with the usual `M8_N3_BASELINE` | A15 | 36 passed |

## U2 (modes for layers), cloud, 2026-12-28 KST

Linux container, no GPU, Node 24.22.1, at 303eaaa0 (main a34a1029 merged; the unit and browser suites ran one commit earlier, which differs by a type assertion only). No control changed, so there is no picture.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm run test:unit` | A05, A06, A15 | 10,716 passed, 20 skipped; new: `v138-modes.test.ts` (43) |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A15 | passed |
| `pnpm test:v39-styles`, headless project (the export is read, the canvas is not) | A15, the V-39, V-81, V-88 and U1 suites | 9 passed |

`v138-modes.test.ts` holds 60 random sequences of 30 commands (modes, moves, moves with a resize in one gesture, pastes, duplicates, groups, components, detaches, undo): every document validates, and no move or change of a mode loses a binding. Turning off the rule for layers a gesture update puts back, the rule for copies or the exception for detached nodes each fails a test.

## U2 (modes for layers), main PC, headed Chrome and Edge, 2026-12-28 KST

At 32cd6b24, 07:59:28 to 08:02:18 KST, as reported by the main PC's session: 54 passed, 0 failed, no repeats. The only difference from the commit was port 4196 instead of 4194 in the Playwright configs. Nothing was run on the base commit.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v39-styles` | A15 | 18 passed |
| `pnpm test:m8-next-host`, with the usual `M8_N3_BASELINE` | A15 | 36 passed |
