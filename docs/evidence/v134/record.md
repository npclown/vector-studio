# V-134 record: image adjustments

Contract: [V-134](../../plans/viz-v134-image-adjustments-contract.md).

## U1, cloud, 2026-12-27

Linux container, no GPU: Chromium from Playwright, SwiftShader for WebGPU.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v134-swiftshader` | A04, limit 2/255 | 3 passed; pixel ratio 1 with 31 sets of values, 1,962,920 probes, and ratio 2 with M1 to M3, 762,252 probes; worst 0.50/255 |
| `pnpm test:v32-swiftshader` | A05, more than it asks in the cloud | 6 passed |
| `pnpm test:v133-swiftshader` | A05, more than it asks in the cloud | 6 passed |

![A drawn landscape sixteen times: without values and with each of the seven values up, then mixed and with each value down](adjustments.png)

The picture is the canvas of the E23 check page at pixel ratio 2. Upper row: without values, then exposure, contrast, saturation, temperature, tint, highlights and shadows at 0.7, each alone. Lower row: M1, then the same seven at -0.7. All sixteen draw one texture.

## U1, main PC

NOT RUN yet: the headed tier 3 run, the three suites run separately, the first drawing (A05) and the old build (A01).
