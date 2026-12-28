# V-145 record: component words and missing keys

Contract: [V-145](../../plans/viz-v145-component-words-keys-contract.md).

## Cloud, 2026-12-28

Linux container, no GPU: Node 24.22.1, headless Chromium, SwiftShader for WebGPU. First round at 9ff296a9; after the diff review a second round of what its fixes touch, at 850f673f.

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run`, whole suite | A01 to A05, A07 | 9ff296a9: 10,897 passed, 20 skipped. The fixes of 850f673f: 10,898 passed and 1 failed, a mistake in a new test; its file then passed, 29 of 29 |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm build` | A07 | 9ff296a9: passed. 850f673f: typecheck, build and lint of the changed files passed; CI runs the rest |
| `pnpm test:v145-component-keys` | A01, A03 to A06 | 5 passed at both |
| `pnpm test:v46-topbar` | A03 | 9ff296a9: 20 passed |
| m2, m3 and m8 next-host suites | A07 | 6, 1 and 18 passed at both |
| m7 next-host, v94, v96, v98, v83, v131, v47, v101, v122 (two), v129, v91 | A07 | 9ff296a9: 2, 6, 9, 10, 1, 5, 2, 3, 2 and 2, 6 and 4 passed |
| `pnpm test:v107-corner-handles` | A07 | 9ff296a9: 1 of 2 passed while three suites shared the container; "a frame is rounded" missed a 5 s wait for a drawn pixel, then passed 3 of 3 alone |

Pictures, looked at: [the component menu](component-menu.png), [the points of a rectangle](rectangle-points.png). Headless screenshots show the canvas itself empty.

## Main PC

NOT RUN yet: headed Chrome and Edge.

## Hand checks

NOT RUN yet, for the user: the keys of section 3 on a physical keyboard in Chrome and Edge.
