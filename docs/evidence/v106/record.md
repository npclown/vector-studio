# V-106 record: studio commands in the command search

Contract: [V-106](../../plans/viz-v106-command-search-studio-contract.md).

## Cloud, 2026-12-25

Linux container, no GPU: Node 22.24.0 (the repository pins 24.22.1, which CI runs), Chromium from Playwright (headless), SwiftShader for WebGPU. The code is on main at 8645816a (V-102).

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run tests/unit/v106-command-search-studio.test.ts` | A01 to A03 | 10 passed |
| `pnpm test:unit`, whole suite | A05 | 8412 passed, 1 failed: `p3-b0r-identity`, which fails under Node 22 without this change too |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm build` | A05 | passed |
| `pnpm test:v106-command-search-studio` | A04 | 6 passed |
| `pnpm test:v98-command-search` | A04 | 10 passed, the spec unchanged |
| v102, v51, v66, v94 and m8 browser suites | A05 | 2, 6, 13, 6 and 18 passed |

Two expectations of the V-98 unit test changed with the list: a search for "text" and for "component" now also finds "Select same text properties" and "Select same component".

Picture from the run, looked at: [New file found](command-search-studio.png).

## Main PC

Headed Chrome and Edge: the results are in the description of the pull request, which merges only if they pass.

## Not run

- A real file picker chosen by hand and a real download kept by the browser: NOT RUN beyond Playwright's file chooser and download events.
- A Mac, a real input method and a screen reader: NOT RUN, none available.

## Reviews
