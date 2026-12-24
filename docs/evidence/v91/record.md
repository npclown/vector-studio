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

NOT RUN yet: the headed runs of A06 and A07 wait for their turn on that machine.
