# V-91 record: gradients edited on the canvas

Contract: [V-91](../../plans/viz-v91-gradient-handles-contract.md).

## Cloud, 2026-12-24

Linux container, no GPU: Node 24.22.1, Chromium from Playwright, SwiftShader for WebGPU.

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run`, whole suite, on the final code merged with main 9c3d90c0 | A01 to A05 | 7943 passed |
| Type, lint, boundary and format checks, `pnpm build` | A07 | passed |
| `pnpm test:v91-gradient-handles` (headless smoke) | A06, canvas pixels within 6/255 | 4 passed |
| m3, m6b (headless smoke) and v38 specs, v38 with launch flags for SwiftShader WebGPU | A07 | 1, 19 and 7 passed |
| m8, v57, v83, v85 and v86 specs (headless smoke), before the review's fixes | A07 | 18, 12, 1, 3 and 1 passed |

Pictures from the last run, looked at: [a linear gradient turned by its end](linear.png), [two letters of a text](text.png), and [the line on a green, a white and a black layer](line-on-colours.png).

## Main PC

Headed Chrome and Edge at 8f3dd448, 2026-12-24, with real input on the machine during the run: 132 of 132 passed (A06, A07). In each browser: v91 4, v85 3, v83 1, v86 1, v57 12, v38 7, m3 1, m6b 19, m8 18. Only documents changed after that commit.

First-draw timing: NOT RUN, since the renderer and its pipelines are unchanged.
