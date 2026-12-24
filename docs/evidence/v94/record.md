# V-94 record: more shortcuts, and a list of them

Contract: [V-94](../../plans/viz-v94-shortcuts-contract.md).

## Cloud, 2026-12-24

Linux container, no GPU: Node 24.22.1, Chromium from Playwright (headless), SwiftShader for WebGPU. The code includes main at 261db7e4 (V-93); merged later with 3fca1611 (V-87), after which the unit suite (8172), v94 and m2 ran again. After the browser runs only the shortcut list's rule for chords that the canvas takes before the keymap changed; the unit tests of V-94 and `test:v94-shortcuts` ran again on it.

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run`, whole suite | A01 to A06 | 8122 passed |
| Type, lint, boundary and format checks, `pnpm build` | A08 | passed |
| `pnpm test:v94-shortcuts` | A07 | 6 passed |
| `pnpm test:m2-next-host`, each default chord pressed | A07 | 6 passed |
| m8, v42, v58, v93, v57 and v92 specs | A08 | 18, 2, 6, 4, 12 and 5 passed |

Picture from the last run, looked at: [the list in the studio](shortcuts.png).

## Not run

- Headed Chrome and Edge on the main PC: pending.
- By hand with a physical keyboard: that the browsers give the page `Alt+D` and `Ctrl+Shift+?` before they use them. NOT RUN: Playwright sends keys to the page directly.
- A Mac: NOT RUN, none available.
