# V-94 record: more shortcuts, and a list of them

Contract: [V-94](../../plans/viz-v94-shortcuts-contract.md).

## Cloud, 2026-12-24

Linux container, no GPU: Node 24.22.1, Chromium from Playwright (headless), SwiftShader for WebGPU. The code includes V-93's branch at e810c7a7 and main at ea080941.

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run`, whole suite | A01 to A06 | 8118 passed |
| Type, lint, boundary and format checks, `pnpm build` | A08 | passed |
| `pnpm test:v94-shortcuts` | A07 | 5 passed |
| `pnpm test:m2-next-host`, each default chord pressed | A07 | 6 passed |
| m8, v42, v58, v93, v57 and v92 specs | A08 | 18, 2, 6, 4, 12 and 5 passed |

Picture from the last run, looked at: [the list in the studio](shortcuts.png).

## Not run

- Headed Chrome and Edge on the main PC: pending.
- By hand with a physical keyboard: that the browsers give the page `Alt+D` and `Ctrl+Shift+?` before they use them. NOT RUN: Playwright sends keys to the page directly.
- A Mac: NOT RUN, none available.
