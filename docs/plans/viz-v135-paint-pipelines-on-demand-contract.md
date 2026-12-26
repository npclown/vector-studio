# V-135 contract: paint pipelines of layers and effects on demand

Status: APPROVED 2026-12-27 (KST) under the standing rule (independent review r1 NOT READY, r2 READY WITH FOLLOW-UPS, all applied; record in section 9), questions of section 8 as recommended (추천안 자동 채택, recommended option auto-adopted, 2026-12-27); Full tier (user-visible behaviour: when a frame appears; it amends V-64). Visualization-track item [V-135](d9-visualization-track.md#status-index), taken before V-134's U1 ([#732](https://github.com/npclown/vector-studio/pull/732)), which draws over its limit without it.

Owners: this file owns when the paint variants of the layer and effect groups are created, the size of the shader cache an empty document may fill, and criteria V135-A01 to A08. [V-64](viz-v64-staged-first-draw-contract.md) keeps the staged creation, [V-71](viz-v71-stroke-position-contract.md) K3c the trims, [E25](d9-e25-isolated-opacity-contract.md) and E41 what the variants draw.

## 1. Need

The studio asks for its 156 pipelines, in one order, on every open. Chromium keeps compiled WebGPU shaders in one least-recently-used memory cache of 6 MiB (6,291,456 bytes) per site (`kDefaultMaxProgramCacheMemoryBytes` in `gpu/config/gpu_preferences.h`, `MemoryCache` in `gpu/command_buffer/service`). Once the 156 pipelines need more, the entries a reopened page asks for first are those thrown out last time, and storing them again throws out the next ones, so nearly everything compiles again.

Main PC, an empty document, opened a second time in the same running browser ("reopened" below), medians, 2026-12-27 ([record](../evidence/v135/record.md)). The bytes are what the browser wrote to disk for the site, which the memory cache may hold only 6,291,456 of:

| Build | Bytes in the shader cache | First drawing, Chrome | Edge |
| --- | --- | --- | --- |
| 79d5f53b, before V-133 | 6,293,220 | 534 ms | 573 ms |
| d628d27f, V-134's U1 | 6,547,308 | 691 ms | 749 ms |
| the same without the 40 pipelines of K1 | 4,385,664 | 428 ms | 480 ms |
| the same without any paint pipeline | 3,316,412 | 427 ms | 454 ms |

With Chromium's own setting that doubles the limit, V-134's U1 is drawn after 445 ms in Chrome, so the limit is the cause. The studio was just over it before V-133, and each longer shader since then costs more. In a new profile the builds do not differ.

The 40 paint variants of the layer and effect groups draw a gradient or an image inside a layer: a group with an opacity, a blend mode, a mask of several fills or an effect such as a shadow. An empty document, a page of plain shapes and a page of gradients and images without such a layer never use them. They are the largest pipelines, since each holds the paint shader together with the layer block.

## 2. Behaviour

- **V135-K1 two sets on demand.** In a staged creation the layer group is created without its paint variants (with the mesh path and the clip variants: 2 analytic and 18 mesh pipelines and their 4 shader modules, the set `layer-paint`), and the effect group without its shifted ones (as many, the set `effect-paint`). So 116 pipelines and 34 modules are created up front instead of 156 and 42; a set's modules, layouts and pipelines are created when it is asked for. Their code, layouts, keys and states do not change. A set has fewer pipelines where the layer group has fewer variants today.
- **V135-K2 when they are asked for.** A layer with a painted draw needs the set its pass draws through: `effect-paint` for a layer with an effect or inside such a layer, while the effect group exists or is pending, and `layer-paint` for any other. A painted draw is an analytic or mesh draw with a paint record, a gradient or an image, for its fill or its stroke. The first packet that needs a set asks for it as soon as the groups the set is made from have settled (clip, paint and layer, and effect for `effect-paint`), whatever else the packet waits for: other groups and the other set are created beside it. V71-K3c's trims are asked for beside a set too: a pending set does not delay them, so a packet that needs both is held once. Each set is asked for once per generation, all its pipelines at once, and stays. A set is not asked for when the main paint variants, the layer group or, for `effect-paint`, the effect group are unavailable; the packet is then drawn by their present fallback. A malformed packet is left to the packet check, as in K3c.
- **V135-K3 no wrong frame.** A set is pending, as a group of V-64 is, from the request until it is there or has failed, and V64-K2 and K3 hold: a packet that needs it is not submitted, the canvas keeps what it shows, and the renderer draws again when it is done. Nothing is drawn in part or in another colour meanwhile. Packets that do not need it are drawn.
- **V135-K4 failure.** A set that fails is unavailable for the generation, and nothing of it stays cached or tracked. The painted draws of the layers it serves are left out, by E23's rule for a gradient without its pipelines; the rest of those layers, their effects and everything outside them is drawn. `PAINT_UNAVAILABLE` is reported with E23's empty context, once per generation, whether one set or both fail; its text says that gradients and images in layers are not drawn. So a failed paint variant no longer takes the layer or the effect group with it, as it does today: a gradient shape with a shadow whose set failed is missing, with the diagnostic, where E41's section 5.3 would have drawn it without the shadow and without a word. The effect group itself keeps E41's rule.
- **V135-K5 disposal, device loss, test hooks.** V64-K5 holds for a pending set, and an unexpected error that ends the staged creation leaves the sets to their own requests, as it does the trims. Without staging (V64-K6) the pipelines come with the scene, in their groups and with today's failure rules, so a page with a frame capture or a forced sample count has all 156, and V71-K3c's 8 trims, when it is ready.
- **V135-K6 a budget.** An empty document fills at most 5 MiB (5,242,880 bytes) of the shader cache. The measure is the size in the header of the cache's index in the profile (`DawnWebGPUCache`), which `tooling/measure-first-draw.mjs` prints from this unit on. A change that would pass it moves pipelines out of the first creation or gives its reason in its own contract.

- **V135-K7 one set ahead** (amendment 2026-12-27, PROPOSED, see section 9). A page can hold a layer that needs a set out of view, and K2 alone would then hold the canvas in the middle of a pan. So the renderer creates a set ahead, without holding a frame:
  - *The need.* The scene source tells in each packet, in the new optional part `paintedLayers`, whether the page has a painted draw (K2) in a visible layer with an effect or inside one (`effect`), and in any other visible layer (`layer`), wherever it lies. The part is absent when there is neither. Text does not count, as in K2. An answer stays true until the next whole scene, also when the layer is deleted, so that the source looks only at what a change wrote.
  - *When.* Once a frame has been submitted, every group of V-64 has settled and no set has been asked for in this generation, the renderer asks for one set: `effect-paint` if the last submitted packet names `effect` and the effect group exists, else `layer-paint`. This moment can come with a frame or with the last group. K2's conditions on the main paint variants and the layer group hold.
  - *Only one.* With one set the pipelines need about 5.5 MB of the cache, with both more than its limit, so a second one ahead would make every reopening of such a page slow, to avoid one hold. The second set, and a set for a layer an edit has just made in view, come by K2.
  - A packet that needs the set before it is there is held as in K3, and a failure is reported as in K4 when it happens. A set that settles without a held frame causes no redraw.

Nothing changes in the document, the scene contract or any pixel. The packet between `renderer-core` and `renderer-webgpu` gains K7's optional part.

## 3. What a person sees and pays

- **An empty document or plain shapes, text, gradients, images, shadows, blurs and blend modes, each by itself:** drawn as today, and sooner on a reopened page (section 1). A gradient or an image on a shape uses the main paint variants, and a shadow on a solid shape the effect group, both created up front.
- **The first gradient or image inside a layer** (a shadow or blur on it, a group with opacity or a blend mode around it): the canvas holds its last picture until the set is there. In a new browser profile the 40 pipelines together took 0.65 s in Chrome and 0.74 s in Edge on the main PC (the time from the first pipeline to the last, without them and with them), so one set should take about 0.3 to 0.4 s, once, though single pipelines took up to 0.66 s among the others; when the browser has them in its cache, a few milliseconds to a tenth of a second. A07 measures and limits it. The document and the selection follow the pointer meanwhile, as in V-64's holds.
- **This can happen during a pan or a zoom**, when such a layer first comes into view, because a packet's draws are only what is in view. With K7 it happens there only for the second set of a page that needs both, or when the person gets there before the set made ahead is done, a few tenths of a second after the first drawing in a new profile. `graphics-engine-architecture.md` keeps pipeline creation out of the interaction path for this reason, and V-64 refused creation on demand in general. The exception is made once per set and page, for two sets, because creating them up front costs every open of every document on every visit.
- **Opening a document that holds such layers:** its first drawing waits for the main, clip, paint and layer groups (and the effect group) as today, and then for its set. With one of the sets it stays below the cache's limit (about 5.5 MB) and gains on a reopened page; with both it needs as many bytes as today.
- **Mixed visits:** after a document that filled the cache past its limit, the next open of any document may find its first pipelines thrown out and is then about as slow as today, once.

## 4. Alternatives

- Two versions of the paint shader, a short one for plain documents: gives back the bytes before V-133, which were already over the limit, and needs a second set of modules and a way to change from one to the other.
- Every paint pipeline on demand: 60 fewer than today, no clear gain in the first drawing, and the first gradient or image on any page, which is common, then holds the canvas. Kept as the next step if the budget is passed again.
- Ask for the first group again at the end, so that it leaves the cache last: the browser returns the living pipeline without a look into the cache.
- Leave it, and raise V-134's limit of 100 ms: every later shader change pays again.

- K7 for both sets: every reopening of a page with both kinds of layers would pay for a hold that happens at most once a visit and, reopened, lasts a tenth of a second at most.
- K7 decided in the renderer from what it has drawn so far: it only ever sees the view.

## 5. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V135-A01 | K1: a staged creation requests 116 pipelines and 34 modules, no paint variant of a layer among them; the batches before the layer group are V-64's; the statistics count a set when it settles and end at 156 and 42 with both | Unit, fake device |
| V135-A02 | K2, K3: a gradient and an image, by an analytic and by a mesh draw, as fill and as stroke alone (a joint draw with only a painted stroke included), clipped and not, in: a layer, a layer with an effect, a layer without one inside an effect root, a layer with a blend mode, one with a background blur. Each is held, asks for exactly its set, once, and is then drawn with the same GPU calls as in a scene that was not staged. A painted draw outside a layer, a layer without one, and a malformed packet ask for nothing. Both sets at once, one while the other is pending, a set beside pending trims, one packet that needs a set and trims (one hold), and a set beside a pending blend group | Unit |
| V135-A03 | K4: each set fails, and both: one diagnostic, the held frame then drawn with its other content and its effects, no second request, nothing cached or tracked, the statistics unchanged by the failed set. `effect-paint` needed while the effect group is pending: asked for once the group has settled, and `layer-paint` instead when the group failed; no request without the main paint variants or the layer group | Unit |
| V135-A04 | K5: a disposal, a device loss and an unexpected creation error while a set is pending; a recovered generation asks again; an unstaged scene has 156 pipelines and 8 trims at once | Unit |
| V135-A05 | K6: in the browser, the studio opened on an empty document in a new profile leaves at most 5,242,880 bytes in the shader cache. In CI, the WGSL characters of the pipelines a staged creation requests, summed over them, are at most a number written in the test: the present sum times 5,242,880 over the bytes A06 measures, rounded down. It is a rough guard, and the test's text says to run the browser check when it fails | `test:v64-first-draw`, headed Chrome and Edge; unit |
| V135-A06 | First drawing of an empty document on the main PC with `tooling/measure-first-draw.mjs` against 79d5f53b, and d8dc4cb7 for the record, five runs a side after a warm-up, order turned: reopened, the median is at least 50 ms below that of 79d5f53b in Chrome and in Edge; in a new profile at most 50 ms above it. Recorded besides: the cache's bytes, and an empty document opened after one that uses both sets | Observation in `docs/evidence/v135/` |
| V135-A07 | On the studio's normal page: a gradient and an image, each with a shadow and each in a group at half opacity, show the same pixels as on a page that has every pipeline; while a set is held back by the test no pixel changes. On the main PC, five runs each in Chrome and Edge, medians: from the edit that adds the first shadow to a gradient shape to its drawing at most 600 ms in a new profile and 200 ms reopened; the first drawing of a stored document with such layers at most 100 ms later than at d8dc4cb7, in a new profile and reopened | `test:v64-first-draw`, headed; observation in `docs/evidence/v135/` |
| V135-A09 | K7: the source's part for each painted draw of A02 in each kind of layer, in and out of view, hidden, as a mask source, after an insertion, a change and a deletion, and no part for a page without one; a frame with 1,000 leaves in which one changes looks at that leaf alone. The renderer asks after the first submitted frame and the last group, whichever is later, for one set, never for a second ahead, and not when a set was asked for by K2; bringing the layer into view then holds nothing; `layer-paint` when the effect group failed; disposal and recovery | Unit |
| V135-A10 | K7 on the studio's normal page: a stored document with a gradient that has a shadow outside the view has asked for 136 pipelines a moment after its first drawing, and panning to the layer draws it without a further one; one without such a layer stays at 116 | `test:v64-first-draw`, headed |
| V135-A08 | `pnpm check`, `pnpm build`, and the headed tier 3 run | CI, headed |

## 6. Amended documents

- V-64: K1 (every group is created right after the mesh group, never because a frame needs one): K1 and K2 are a second exception beside V71-K3c; the counts of its section 1 become 40 → 20 and 57 → 37. K2's table gains the two sets. K4: K4 here.
- V71-K3c ("once no other group it needs is pending"): a pending set does not count there (K2).
- E41's U5b record ("created with the effect pipeline, never on the frame path, and a failure leaves the effect pipeline unavailable") for the shifted paint variants, and with it section 5.3 for them (K4); E25's rule that the layer variants come and fail together; E23's `render.paint-unavailable`, which a failed set also reports.
- The pipeline rule in [graphics-engine-architecture.md](../graphics-engine-architecture.md#gpu-resource-strategy).
- [The benchmark method](../benchmarks/README.md#run-protocol), step 5: `pipelinesCreated` has no fixed final value any more (116, plus 20 for each set and 4 for each set of trims the scene uses). A warm-up shows everything the measured part shows and lasts until no group is pending and the number stays the same. `docs/validation.md`: the same for "pipeline creation count is unchanged during steady-state frames", and how A05 is run after a change of a shader or a pipeline.

Touched packages: `renderer-webgpu`; `renderer-core` (K7: the packet's optional part and the scene source); `tooling/measure-first-draw.mjs`. `packages/contracts` does not change.

## 7. Limits

- The holds of section 3: once per set and page, also in a pan.
- The 6 MiB are Chromium's present number, for all pipelines of one site, so open pages of different builds share them. After a restart of the browser the cache comes from the disk, which was not measured. Other browsers were not looked at.

## 8. Questions (recommended option first)

- **V135-Q1 which pipelines wait.** (a) The paint variants of layers and effects. (b) Every paint variant.
- **V135-Q2 the budget.** (a) 5 MiB, which leaves a sixth of the cache free and lets the present 4.2 MiB grow by a fifth. (b) 6 MiB.
- **V135-Q3 (K7) sets made ahead.** (a) One. (b) Both. (c) None, K2 alone.

## 9. Record

- Contract review r1 (2026-12-27, independent reviewer): NOT READY, two blocking findings (a failed effect set changed E41's fallback without saying so; the first hold was understated though the prototypes' lines show it, and had no limit), seven should-fix and seven nits, all applied in r2. Changed with them: a layer asks only for the set it draws through, as soon as that set can be made. Asking when the document rather than the view first holds such a layer was considered and left: the renderer's packet holds only the view, and a large document would then create pipelines for layers nobody looks at.
- Contract review r2 (2026-12-27, another independent reviewer): READY WITH FOLLOW-UPS, no blocking finding; five should-fix and six nits, all applied. Three of the five came from r2's rule that a failed effect set takes the whole effect group with it, which would have removed every shadow of a page late and without a word. K4 now has one rule for both sets, the first of the two that review r1 had offered.
- Amendment K7, with A09 and A10 (2026-12-27): proposed after the approval, before the code of any of it, on the coordinator's question whether a page that holds such a layer could create its set in the background. It takes back what the entry of review r1 says about the document rather than the view, for one set: the reason given there, pipelines for layers nobody looks at, costs a page with one set nothing it can notice, since it stays below the cache's limit.
