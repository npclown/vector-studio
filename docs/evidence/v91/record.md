# V-91 record: gradients edited on the canvas

Contract: [V-91](../../plans/viz-v91-gradient-handles-contract.md).

## Cloud, 2026-12-24

Linux container, no GPU: Node 24.22.1, Chromium from Playwright, SwiftShader for WebGPU.

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run`, whole suite | A01 to A05 | 7929 of 7930 passed; the one failure (the bench aside had gained a button) was fixed and its file passed again |
| `pnpm test:v91-gradient-handles` (headless smoke) | A06, canvas pixels within 6/255 | 4 passed |

Pictures from the last run, looked at: [a linear gradient turned by its end](linear.png), [two letters of a text](text.png), and [the line on a green, a white and a black layer](line-on-colours.png).

## Main PC

NOT RUN yet.
