# V-64 contract: the first frame waits only for the pipelines it draws with

Status: done 2026-12-24 (#632). Full tier (user-visible behaviour: when a frame appears and when a missing pipeline is reported). Visualization-track item [V-64](d9-visualization-track.md#status-index). The user asked on 2026-12-24 to fix the remaining inconveniences, one of which is that the first drawing takes a little over 3 s on first open.

## 1. Need

Since [V-59](../evidence/v59-first-draw-2026-12-23.md) the renderer asks for its 156 pipelines in eight groups, one group after another: primitive 1, mesh 14, clip 15, paint 20, layer 40, text 4, effect 57, blend 5 (116 since [V-135](viz-v135-paint-pipelines-on-demand-contract.md), with 20 in the layer group and 37 in the effect group). The first frame still waits for all of them. On the main PC with a new browser profile the canvas is configured at about 1.0 s, the mesh group is done at 1.3 to 1.4 s, and the first frame is drawn at 3.4 s (Chrome) and 3.7 s (Edge). An empty document needs none of the pipelines after the first group, and most documents do not need the effect and blend groups, which are the last 0.7 to 0.8 s.

## 2. Behaviour

**V64-K1 staged creation.** The renderer becomes ready when the primitive and mesh pipelines exist. The other requested groups are created right after that, in the V-59 order (clip, paint, layer, text, effect, blend) and with the V-59 rules: a group's pipelines are requested together, and a group that fails is left out as a whole. A group is *pending* until then, and afterwards *settled*: available or unavailable for the generation. Every requested group settles, also when a group it depends on is missing or an unexpected error ends the creation. The pipelines, shaders and their order do not change. Pipelines are still created at initialization and at device recovery only, never because a frame needs one (two later exceptions: [V71-K3c](viz-v71-stroke-position-contract.md), and V135-K1, K2 and K7 of [V-135](viz-v135-paint-pipelines-on-demand-contract.md): the paint variants of the layer and effect groups are two sets, each created when a frame first needs it, or one of them after the first drawing). If the mesh group fails, the mesh path is unavailable as before; it is never pending.

**V64-K2 no partial frame.** A frame that needs a pending group is not submitted, and the canvas keeps what it shows; a canvas that is resized meanwhile is blank until the next frame, because the browser clears it. It needs a group when its packet has:

| Group | Part of the packet |
| --- | --- |
| clip | a clip part |
| paint | a paint part (gradients and images) |
| layer | a layer |
| text | a text part |
| effect | a layer with an effect |
| blend | a layer with a blend mode or a backdrop request (a background blur's request comes with its effect) |
| the set `layer-paint` (V-135) | a gradient or an image in a layer that has no effect and is in none that has one |
| the set `effect-paint` (V-135) | a gradient or an image in a layer that has an effect or is in one that has |

While a group is pending, the renderer tells the scene source that effects, blend modes and backdrop snapshots can be drawn, so that the packet asks for them and is held, instead of leaving them out. So a frame never shows a document without content that would appear a moment later. A held frame is not acknowledged, so its writes are prepared again, as for any packet that is not submitted.

What is made while a group is pending must stay right after it settles. The multisample attachment and the layer tile colours get the `TEXTURE_BINDING` usage while the blend group is pending, and keep it if the group fails. The target flags the scene source gets can now change within a generation (from offered to not offered, when a group fails late), so a plan it keeps between frames must not outlive such a change. The kept mask plan already compares the clip chains it was made for, which change with the flag; V64-A4 checks it.

**V64-K3 redraw.** When a group settles and the latest frame was held, the renderer asks for a new frame. That frame can be held again for a later group. Without a held frame, a settling group causes no redraw.

**V64-K4 failures.** (For the two sets of V-135: [V135-K4](viz-v135-paint-pipelines-on-demand-contract.md).) The fallback of an unavailable group does not change: clipped, gradient, text and layer content is not drawn, effects are left out, blend modes draw as normal. The diagnostics `CLIP_UNAVAILABLE`, `PAINT_UNAVAILABLE` and `TEXT_UNAVAILABLE` are still reported once per generation, but when the group settles, which can be after the renderer reported ready. `blendPipelineAvailable` and `effectPipelineAvailable` of the backend are false while their group is pending, so a host that reads them right after ready must not report a missing feature; the statistics count a group's shader modules and pipelines when it settles, now with the blend group's, which they left out. Device errors are reported once the renderer is ready, so an invalid shader or an out-of-memory error in a later group is now also reported as `VALIDATION_ERROR` or `OUT_OF_MEMORY`; before, the creation hid it. This is accepted: it names the cause.

**V64-K5 disposal and device loss.** Disposing the renderer, or losing the device, while groups are pending releases what they created or tracked, now or when they finish, and reports nothing for them. A recovered generation is staged too.

**V64-K6 test hooks.** With frame capture, a forced sample count or another backend test hook that applies to the source, the creation is not staged: ready means that every group is settled, as before.

## 3. Alternatives

- Draw at once and leave out what is not ready: content would appear in steps on every open, and a screenshot or a host that waits for ready could see an incomplete document.
- Create only the pipelines a document needs, when it needs them: the shortest total work, but the first blur, gradient or text of a session would then stall while the user edits, which the engine architecture rules out.
- Request all groups at the same time: the processor is already busy during a group, so it shortens the wait little, and the first frame would compete with 155 other pipelines.
- Order the groups by what the document needs: later groups depend on whether earlier ones exist, so this needs a finer split of the text and layer groups. Left as a limit.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V64-A1 | With all groups requested and only the primitive and mesh pipelines finished, the creation settles and a packet of plain shapes is submitted; the pipelines are requested in the V-59 batches | Unit test |
| V64-A2 | For each group, a packet that needs it is not submitted while the group is pending and is submitted once it is settled, with the same GPU calls as in a scene that was not staged | Unit test |
| V64-A3 | The backend redraws after a held frame and only then; the packets of a held frame ask for effects, blending and backdrops; the attachment has the K2 usage | Unit test |
| V64-A4 | A group that fails late gives the same fallback and one diagnostic; the held frame is then drawn without it; a clipped effect root, held and then drawn after the effect group failed, gives the mask levels, clip states and layer bounds of one that was first shown after the failure | Unit test |
| V64-A5 | A disposal at each stage releases every tracked resource and reports nothing afterwards; statistics end at the same counts as without staging | Unit test |
| V64-A6 | On the main PC, `tooling/measure-first-draw.mjs` draws an empty document sooner than at the parent commit in Chrome and Edge, new profile and reopened: the slowest open after the change is faster than the fastest before | Observation in `docs/evidence/`; not a benchmark claim |
| V64-A7 | On the studio's normal page (`/`, no test hook, so staged), with the pipelines after the mesh group held back by the test: plain shapes are drawn; a layer with a blur, a blend mode and text then changes no pixel until the pipelines are released, and afterwards shows the same pixels as a page that did not hold them | `test:v64-first-draw`, browser screenshots, headed in Chrome and Edge |
| V64-A8 | `test:unit` passes, and headed tier 2 passes on the main PC in Chrome and Edge. Most tier 2 pages set `?test=1` and are not staged (K6), so A7 covers staging on a real device | CI; headed |

## 5. Limits

- A document that uses text, layers, effects or blend modes waits for its last needed group: on a new profile text is ready at about 2.7 s, effects at 3.3 s and blend modes at 3.4 s on the main PC in Chrome (3.6 and 3.7 s in Edge; from the one detailed run in the [V-59 data](../evidence/v59/main-pc-d30bd41.jsonl.txt)). With the browser's shader cache every group is ready at about 0.9 s (1.2 s in Edge).
- For the first 2 to 3 s of a new profile, adding such content holds the canvas until its group is ready. Moving and zooming are held too while a document that needs a pending group is open; the selection outline and the rulers, which are drawn outside this canvas, still move.
- Each held frame costs its preparation, and its glyphs are planned again.
- The pipelines compile while the first frames are drawn, so those frames can be less smooth. Before, nothing was drawn in that time.
- If a browser rejected the pending pipelines of a lost device before it reported the loss, a group would be reported unavailable first. In headless Chromium the loss comes first.
- The time before the canvas is configured (page load, adapter and device, about 1 s on a new profile) does not change.

## 6. Amended documents

- The pipeline creation rule in [graphics-engine-architecture.md](../graphics-engine-architecture.md#gpu-resource-strategy).
- The host-facing note on readiness in [host-api.md](../host-api.md).
- The warm-up step in [the benchmark method](../benchmarks/README.md#run-protocol).
- When the unavailability diagnostics are emitted: E22-K4 ([E22](d9-e22-clip-follow-ups-contract.md)), section 5 of [E23](d9-e23-gradient-paint-contract.md) and E28-D1 say "when the scene comes up"; K4 above replaces that moment, not the once-per-generation rule.
- V35-K7's `blendPipelineAvailable` flag: false also while pending.

Touched packages: `renderer-webgpu`, and a comment in `webgpu-host`.

## 7. Record

- Main PC (2026-12-24, `4b42dd6`): V64-A6, A7 and A8 met ([record](../evidence/v64-staged-first-draw-2026-12-24.md)).
- Diff review (2026-12-24, on `f3c4dbd`): READY WITH FOLLOW-UPS, no product defect, five should-fix (a race in the browser test, the warm-up rule, three test gaps) and seven nits, all applied; the order of a device loss is listed in section 5.
- Cloud container (2026-12-24, Chromium headless on SwiftShader): `test:v64-first-draw` 12/12 (six runs of its two tests). Its screenshots leave out the SVG selection overlay, whose edges differ by one colour level between pages with or without held pipelines; the drawing itself was the same in all eight control runs.
- Contract review (2026-12-24): READY WITH FOLLOW-UPS, six should-fix and seven nits, all applied above. A resized canvas stays a limit; V-63 works on resizing.
- Prototype in the cloud container (2026-12-24, SwiftShader, empty document, two runs): first drawn at 1.1 s on a new profile and 0.6 s reopened, against 4.1 s and 3.2 s at `c9133e2`. These times only show the order of the work.
