# V-135 record: paint pipelines on demand

Contract: [V-135](../../plans/viz-v135-paint-pipelines-on-demand-contract.md).

## Before the contract: cause and prototypes, main PC, 2026-12-27

Windows, headed Chrome 159 and Edge, an empty document, `tooling/measure-first-draw.mjs`, five runs a build in turned order after one discarded warm-up, only while the PC was idle; "reopened" is a second page in the same running browser ([raw lines](prototypes.jsonl.txt), each pipeline's duration in creation order instead of the tool's list).

| Build | Pipelines | Bytes in the shader cache | Chrome, reopened, median (range) ms | Edge, reopened | Chrome, new profile | Edge, new profile |
| --- | --- | --- | --- | --- | --- | --- |
| P, 79d5f53b, before V-133 | 156 | 6,293,220 | 534 (531 to 579) | 573 (560 to 578) | 1287 | 1320 |
| A, d628d27f, V-134's U1 | 156 | 6,547,308 | 691 (680 to 751) | 749 (728 to 786) | 1254 | 1341 |
| D, cd2db7e2, A without paint variants in the layer and effect groups | 116 | 4,385,664 | 428 (424 to 461) | 480 (424 to 497) | 1240 | 1267 |
| E, 285eeec0, A without any paint variant | 96 | 3,316,412 | 427 (426 to 440) | 454 (440 to 475) | 1306 | 1282 |

The bytes are read from the header of the index of the profile's `DawnWebGPUCache` by the tool at 5fcd724b (branch `claude/project-thread-bzyt9i`), which V-135's tool takes over without the option that raises the limit (`--browser-args` passes any such switch). They are what is on disk, so they can exceed the 6,291,456 bytes the memory cache holds.

In a new profile the ranges overlap; the pipelines there take, first to last, 2417 (A) and 1763 ms (D) in Chrome and 2806 and 2062 in Edge, medians. Reopened, by medians, the first pipeline takes 68 to 102 ms in P and A and 4 to 5 ms in D and E, and the 14 after it 15 (P), 152 to 165 (A) and 3 to 4 ms (D and E). So P did not fit either.

**The cause.** A in Chrome, three runs each: with the feature `AggressiveShaderCacheLimits`, which doubles Chromium's limit, it reopens in 445 ms (443 to 450), and with a limit of 64 MiB and the GPU work in the browser's own process in 486 (476 to 809; the 809 began its pipelines 330 ms late). An earlier test with `--gpu-disk-cache-size-kb` alone changed nothing ([raw lines](cache-switch.jsonl.txt), with d8dc4cb7 as build 0: 6,385,888 bytes; the `bytes` of its lines without `entries` are sizes of files from an older version of the tool), because Chromium does not hand that switch to the process that holds the cache.

The prototypes D and E are commits of the branch `claude/viz-v135-prototypes` and are not for merging: they draw no gradient or image where they leave out the pipelines.

## The implementation, cloud container, 2026-12-27

Chromium headless on SwiftShader, so the times say nothing and are left out; `pnpm test:v64-first-draw` with `V64_CHROMIUM` set, and the tool.

| Opened document | Pipelines asked for | Bytes in the shader cache |
| --- | --- | --- |
| both kinds of layers in view, then an empty document in the same profile | 156, then 116 | 5,031,216 |
| a gradient and an image with a shadow, out of view | 136 | 4,175,428 |
| neither, then a shadow added to the gradient | 116, then 136 | 4,175,428 |

The bytes differ from the main PC's, whose compiled shaders are for another graphics card; A05's and A06's limits are for the main PC. They and A07's times are measured there next.
