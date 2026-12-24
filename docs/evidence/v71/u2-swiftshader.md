# V-71 U2 inside and outside strokes on SwiftShader

Contract: [V-71](../../plans/viz-v71-stroke-position-contract.md), V71-A06 (container half, hand-built scenes in V71-R2's shape). Functional evidence, no performance claim. The headed run on the main PC is a separate record.

- Date: 2026-12-24. Tree: 1570702e over main e83c6a62; passed again at 72b5e205. Later U2 commits change only the unsupported-mesh branch (V71-K5) and an opacity that rounds to 1. Environment: cloud container, headless Chromium 159.0.8154.112, SwiftShader Vulkan, 4x MSAA, DPR 1. Geometry WASM built from the tree with `pnpm build:kernel`.
- Command: `V71_CHROMIUM=/opt/pw-browsers/chromium pnpm test:v71-swiftshader` (`tests/gpu/v71-stroke-position.spec.ts`): 2/2 passed in 3.6 min.
- Each of 24 fixtures is drawn inside and outside at zoom 1.3 and 3 ('curved, two fills' at 1.3, 9 and 1.3 again): 98 frames.

| Check | Result | Limit |
| --- | --- | --- |
| Colour of the 1,784,436 pixels more than 1 px from a region edge (2 px in the shadow fixture) | worst difference 0.5/255 | 2/255 |
| Red + green on the shared edge of an opaque fill and an opaque outside stroke | 255 everywhere | at least 254 |
| Fill colour around an opaque inside stroke | 0 everywhere | at most 1 |

The two seam rows cover 27,670 edge pixels, among them the separate nodes of a rectangle with two fills and of a frame border at fractional pixels. The curved shape with two fills, whose seam is only recorded (contract section 11), showed none, also after zooming in and back out.

An instance's border, which A06 also names, has no fixture of its own: V71-R2 projects it as the same nodes as the frame border drawn here. U3 draws both through the projector.

The shadow fixture uses 2 px because a shadow is a resampled texture moved by a fraction of a pixel, so its edge is wider than a path edge.

![Inside (rows 1 and 3) and outside (rows 2 and 4) at zoom 1.3](u2-swiftshader.png)

Columns, rows 1 and 2: rectangle, mitred, rounded and rotated rectangle, ellipse, ring (even-odd), star (nonzero, even-odd), dashes. Rows 3 and 4: stroke wider than the shape, no fill, gradient stroke, opacity 0.5, clipping frame, mask, drop shadow, two fills, frame border. The fractional rectangle, the nonzero ring, the curved shape with two fills and the other opacity fixtures were drawn and checked but are not in the picture.
