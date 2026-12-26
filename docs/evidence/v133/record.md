# V-133 record: angular and diamond gradients

Contract: [V-133](../../plans/viz-v133-angular-diamond-gradients-contract.md).

## U1, cloud, 2026-12-27

Linux container, no GPU: Chromium from Playwright, SwiftShader for WebGPU.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v133-swiftshader` | A04, limit 2/255 | 6 passed; 76 scenes (rectangle, rectangle stroke, path, path stroke and text; straight, sheared under a rotated parent, zoomed, clipped, in a layer, each spread; pixel ratios 1 and 2), 845 to 92,135 probes a scene, worst 0.70/255 |
| `pnpm test:v85-swiftshader` | A05, limit 3/255 | 3 passed; worst 0.73/255, as in the V-85 record |
| `pnpm test:v32-swiftshader` | A05, more than it asks in the cloud | 6 passed |

![Angular (top) and diamond (bottom) gradients on a rectangle, a stroke and text](gradient-kinds.png)

The picture is the canvas of the E23 check page at pixel ratio 2, with one colour at the first and the last stop, so the angular gradient shows no seam.

## U1, main PC

The tier 3 run, the check with a build of the parent commit and the first drawing (A01, A05) are not run yet.
