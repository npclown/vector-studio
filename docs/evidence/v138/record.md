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

NOT RUN in the cloud: headed Chrome and Edge, where A04 also reads the canvas, and the m8 suite of A15. Both belong to the main PC.
