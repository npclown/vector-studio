# V-135 contract: paint pipelines of layers and effects on demand

Status: DRAFT 2026-12-27 (KST), for independent review; Full tier (user-visible behaviour: when a frame appears; it amends V-64). Visualization-track item [V-135](d9-visualization-track.md#status-index), taken before V-134's U1 ([#732](https://github.com/npclown/vector-studio/pull/732)), which draws over its limit without it.

Owners: this file owns when the paint variants of the layer and effect groups are created, the size of the shader cache an empty document may fill, and criteria V135-A01 to A08. [V-64](viz-v64-staged-first-draw-contract.md) keeps the staged creation, [V-71](viz-v71-stroke-position-contract.md) K3c the trims, [E25](d9-e25-isolated-opacity-contract.md) and E41 what the variants draw.

## 1. Need

The studio asks for its 156 pipelines, in one order, on every open. Chromium keeps compiled WebGPU shaders in one least-recently-used memory cache of 6 MiB (6,291,456 bytes) per site (`kDefaultMaxProgramCacheMemoryBytes` in `gpu/config/gpu_preferences.h`, `MemoryCache` in `gpu/command_buffer/service`). Once the 156 pipelines need more, the entries a reopened page asks for first are those thrown out last time, and storing them again throws out the next ones, so nearly everything compiles again.

Main PC, an empty document in a used profile, 2026-12-27 ([record](../evidence/v135/record.md)):

| Build | Bytes in the shader cache | First drawing, Chrome | Edge |
| --- | --- | --- | --- |
| 79d5f53b, before V-133 | 6,293,220 | 534 ms | 573 ms |
| d628d27f, V-134's U1 | 6,547,308 | 691 ms | 749 ms |
| the same without the 40 pipelines of K1 | 4,385,664 | 428 ms | 480 ms |
| the same without any paint pipeline | 3,316,412 | 427 ms | 454 ms |

With Chromium's own setting that doubles the limit, V-134's U1 is drawn after 445 ms in Chrome, so the limit is the cause. The studio was just over it before V-133, and each longer shader since then costs more. In a new profile the builds do not differ.

The 40 paint variants of the layer and effect groups draw a gradient or an image inside a layer: a group with an opacity, a blend mode, a mask of several fills or an effect such as a shadow. An empty document, a page of plain shapes and a page of gradients and images without such a layer never use them. They are the largest pipelines, since each holds the paint shader together with the layer block.

## 2. Behaviour

- **V135-K1 two sets on demand.** In a staged creation the layer group is created without its paint variants (analytic and mesh, with and without a clip: 20 pipelines, the set `layer-paint`), and the effect group without its shifted ones (20, the set `effect-paint`). 116 pipelines are created up front instead of 156. Their shaders, layouts, keys and states do not change.
- **V135-K2 when they are asked for.** The first packet with a painted draw in a layer, once no other group it needs is pending, asks for `layer-paint`, and for `effect-paint` when a layer of the packet has an effect and the effect group exists. A painted draw is one whose paint is a gradient or an image. A later packet that needs the other set asks for that one. The pipelines of a set are requested at once; each set is asked for once per generation and stays. A set whose group or whose main paint variants are unavailable is not asked for.
- **V135-K3 no wrong frame.** Until the sets a packet needs are there, V64-K2 and K3 hold: the packet is not submitted, the canvas keeps what it shows, and the renderer draws again when they are done. Nothing is drawn in part or in another colour meanwhile. Other packets are drawn.
- **V135-K4 failure.** A set that fails is unavailable for the generation: gradients and images in the layers it serves are not drawn, as V-64 leaves the content of an unavailable group out, and `PAINT_UNAVAILABLE` is reported once per generation with the set's name. Nothing of the set stays cached or tracked.
- **V135-K5 disposal, device loss, test hooks.** V64-K5 and K6 hold. Without staging the sets come with the scene, so a page with a frame capture or a forced sample count has every pipeline when it is ready.
- **V135-K6 a budget.** An empty document fills at most 5 MiB (5,242,880 bytes) of the shader cache. A change that would pass it moves pipelines out of the first creation or gives its reason in its own contract.

Nothing changes in the document, the scene contract, the packet or any pixel.

## 3. What a document that uses such a paint pays

- A gradient, an image or an effect alone costs nothing new: a gradient or an image on a shape uses the main paint variants, and a shadow on a solid shape the effect group, both created up front as today. Only the two together wait, or a gradient or an image inside a group that is drawn as a layer.
- The first time such a layer shows in a page, the canvas holds its last picture while up to 40 pipelines compile. How long on the main PC is measured in A07. The 14 pipelines of the mesh group take 206 to 244 ms in a new profile and about 4 ms when they are cached, which is the only guide so far.
- A document that opens with such a layer waits for the main, clip, paint and layer groups as today and then for the set. All its pipelines together are again about as many bytes as today, so it can still pass 6 MiB and reopen as slowly as today.
- Every other document gains: it is below the limit, which the studio was not even before V-133.

## 4. Alternatives

- Two versions of the paint shader, a short one for plain documents: gives back the bytes before V-133, which were already over the limit, and needs a second set of modules and a way to change from one to the other.
- Every paint pipeline on demand: 60 fewer than today, no clear gain in the first drawing, and the first gradient or image on any page, which is common, then holds the canvas. Kept as the next step if the budget is passed again.
- Ask for the first group again at the end, so that it leaves the cache last: the browser returns the living pipeline without a look into the cache.
- Leave it, and raise V-134's limit of 100 ms: every later shader change pays again.

## 5. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V135-A01 | K1: a staged creation requests 116 pipelines, none of them a paint variant of a layer; the batches before the layer group are V-64's; statistics count each set when it settles and end at 156 with both | Unit, fake device |
| V135-A02 | K2, K3: packets with a gradient and with an image, in a layer and in an effect layer, by an analytic and by a mesh draw, clipped and not: held, the right set asked for once, drawn after it with the same GPU calls as in a scene that was not staged; a painted draw outside a layer, and a layer without one, ask for nothing; the second set later, also while the first is pending | Unit |
| V135-A03 | K4: one diagnostic, the other content drawn, no second request, nothing tracked; a set is not asked for without its group | Unit |
| V135-A04 | K5: a disposal and a device loss while a set is pending; a recovered generation asks again; an unstaged scene has 156 at once | Unit |
| V135-A05 | K6: the WGSL characters of the pipelines a staged creation requests, summed over the pipelines, stay under a number written in the test, set from A06's bytes; and in the browser, the studio opened in a new profile leaves at most 5,242,880 bytes in the profile's WebGPU shader cache | Unit in CI; `test:v64-first-draw`, headed Chrome and Edge |
| V135-A06 | First drawing of an empty document on the main PC with `tooling/measure-first-draw.mjs`, five runs a side after a warm-up, order turned: reopened, the median is at most that of 79d5f53b in Chrome and in Edge; in a new profile at most 50 ms above; cache bytes recorded | Observation in `docs/evidence/v135/` |
| V135-A07 | On the studio's normal page: a gradient and an image in a layer with a shadow and in a group at half opacity show the same pixels as on a page that has every pipeline; while the set is held back by the test no pixel changes; on the main PC, five runs each in Chrome and Edge, in a new profile and reopened: the time from the edit that adds the shadow to its drawing, and the first drawing of a stored document that already holds such layers, with 79d5f53b and d8dc4cb7 beside it; the stored document is drawn at most 100 ms later than at d8dc4cb7 by the medians | `test:v64-first-draw`, headed; observation in `docs/evidence/v135/` |
| V135-A08 | `pnpm check`, `pnpm build`, and the headed tier 3 run | CI, headed |

## 6. Amended documents

- V64-K1 (every group is created right after the mesh group; pipelines never because a frame needs one): K1 and K2 are a second exception beside V71-K3c, and the counts in its section 1 become 40 → 20 and 57 → 37. V64-K4's diagnostics: K4 here.
- The pipeline rule in [graphics-engine-architecture.md](../graphics-engine-architecture.md#gpu-resource-strategy), the counts in [the benchmark method](../benchmarks/README.md#run-protocol), and `docs/validation.md`, which says how A05 is run after a change of a shader or a pipeline.

Touched packages: `renderer-webgpu`. The shared surface does not change.

## 7. Limits

- The 6 MiB are Chromium's present number and hold for all pipelines of one site, so several open pages of different builds share them. Other browsers were not looked at.
- A document with a gradient or an image in a layer gets no faster (section 3).

## 8. Questions (recommended option first)

- **V135-Q1 which pipelines wait.** (a) The paint variants of layers and effects. (b) Every paint variant.
- **V135-Q2 the budget.** (a) 5 MiB, which leaves a sixth of the cache free and lets the present 4.2 MiB grow by a fifth. (b) 6 MiB.
