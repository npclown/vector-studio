# V-98 record: command search

Contract: [V-98](../../plans/viz-v98-command-search-contract.md).

## Cloud, 2026-12-25

Linux container, no GPU: Node 22.24.0 (the repository pins 24.22.1, which CI runs), Chromium from Playwright (headless), SwiftShader for WebGPU. The code is on main at 9e5a71c0 (V-97).

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run tests/unit/v98-command-search.test.ts` | A01 to A06 | 98 passed |
| `pnpm test:unit`, whole suite | A08 | 8310 passed, 1 failed: `p3-b0r-identity`, which fails under Node 22 without this change too |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm build` | A08 | passed |
| `pnpm test:v98-command-search` | A07 | 6 passed |
| `pnpm test:m2-next-host`, each default chord pressed | A07 | 6 passed |
| m8, v57 and v94 specs; v58 and v46 too, for the focus rules and the status bar | A08 | 18, 12, 6, 6 and 17 passed |

Pictures from the last run, looked at: [one match](command-search.png), [a greyed entry](command-search-greyed.png).

Found while testing: a `close` event of the dialog can arrive after the next opening on a busy page and emptied the box once; the studio now ignores it while the dialog is open. The shortcut list's dialog (V-94) has the same handler and was left as it is.

## Main PC

Headed Chrome and Edge: the results are in the description of the pull request, which merges only if they pass.

First-draw timing: NOT RUN, since the renderer and its pipelines are unchanged.

## Not run

- By hand with a physical keyboard: that Chrome and Edge give the page `Ctrl+/` before they use it. NOT RUN: Playwright sends keys to the page directly.
- A Mac: NOT RUN, none available.
- Place image from the box with a real file picker: NOT RUN; the entry calls the toolbar button's function.

## Reviews

