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

The bytes differ from the main PC's, whose compiled shaders are for another graphics card; A05's and A06's limits are for the main PC.

## Main PC, 615e64f4, 2026-12-27

Headed Chrome and Edge, production builds N (615e64f4), P (79d5f53b) and Q (d8dc4cb7), five runs a build after a discarded warm-up, order turned ([raw lines](pr736-615e64f4.jsonl.txt), with the durations of the first 15 pipelines in creation order). The PC was idle except for a few short file reads and git commands during round 1. The empty document was measured in two rounds; the second is a repeat, decided after round 1 and its miss had been read, not an independent sample. Medians of `firstDrawn`, ms.

**Empty document, new profile: MISSED** (limit P + 50, each round alone).

| | N | P | Q | N - P |
| --- | --- | --- | --- | --- |
| Chrome, round 1 | 1242 | 1141 | 1253 | **+101** |
| Chrome, round 2 | 1226 | 1175 | 1156 | **+51** |
| Edge, round 1 | 1269 | 1275 | 1211 | -6 |
| Edge, round 2 | 1282 | 1236 | 1256 | +46 |
| Chrome, both rounds (range) | 1234 (1177 to 1321) | 1158 (1129 to 1306) | 1205.5 (1067 to 1286) | +76 |
| Edge, both rounds | 1270 (1200 to 1347) | 1247.5 (1152 to 1395) | 1240 (1143 to 1348) | +22.5 |

**The rest met its limits.**

| Check | Chrome | Edge | Limit |
| --- | --- | --- | --- |
| Empty, reopened, N against P (rounds) | 437 against 541, 437 against 539 | 474 against 572, 457 against 587 | 50 below |
| `effect-away`, reopened (range) | 430 (414 to 602) | 440 (431 to 487) | 50 above the empty one |
| `layer-away`, reopened (range) | 433 (419 to 460) | 480 (437 to 492) | 50 above the empty one |
| `both`, new, N against Q | 2657 against 2598 | 2992 against 3086 | 100 above |
| `both`, reopened, N against Q | 1108 against 1119 | 1280 against 1258 | 100 above |
| First shadow on a gradient, new | 430 | 463 | 600 |
| First shadow on a gradient, reopened | 49 | 49 | 200 |

Bytes in the shader cache: N empty 4,331,684 (budget 5,200,000), `effect-away` 5,361,692 and `layer-away` 5,355,880 (limit 6,291,456), `both` 6,385,888; P 6,293,220; Q 6,385,888. For the record, an empty document opened after `both` in the same profile: 645 (Chrome) and 647 (Edge), about 170 to 210 ms later than a plain reopening. `pnpm test:v64-first-draw`: 12 of 12.

**Looking for a cause of the miss.** Medians of ten in Chrome with a new profile, in ms: the device is ready at 848.5 (N) and 812.5 (P), and from the first pipeline's request to the drawing it takes 386.5 and 349.5, so N is later by about 36 in both halves. The ranges overlap in each. The parts that vary most, in N as in P, are the wait for the adapter, for the device and for the first pipeline (101 to 224 in N, 98 to 203 in P); the next 14 pipelines take 207 and 204.

- In a cloud container (Chromium, SwiftShader) the WebGPU calls of both builds were written down with their arguments and shader text. Up to and including the first submission there is no difference: 71 calls, 30 of them pipeline requests (the contract's reviewer repeated the comparison on builds of their own, with the written data). On the main PC, too, every open of the three builds has 30 requests before its first drawing.
- The page loads 2,630,538 bytes in N and 2,619,764 in P. The script time before the first drawing was not compared.
- The numbers neither show a real difference nor rule one out: exchanging the ten Chrome opens of N and P at random gives a difference this large in about one of nine cases. P itself had a median of 1287 in the earlier session against 1141 and 1175 here, and Q, which creates as many pipelines as P, is 47.5 above P here.

## Main PC, the deciding run for a new profile, d9d38cec, 2026-12-27

The rule in section 5 of the contract, written and reviewed before the run: forty opens a build in turn, each in its own new profile, limit P + 50 ms. One attempt, not interrupted, 09:56:52 to 10:10:14 KST, PC idle; the file was opened after the tool had ended ([raw lines](decide-d9d38cec.jsonl.txt)). N is the build of 615e64f4, which has the same `packages/` and `apps/` as d9d38cec, on port 4196; P is 79d5f53b on port 4197.

| `firstDrawn`, ms | N: median (min, quartiles, max) | P | N - P |
| --- | --- | --- | --- |
| Chrome | 1184 (996, 1130, 1297, 1362) | 1244 (1005, 1164, 1305, 1356) | **-60** |
| Edge | 1261.5 (1104, 1237, 1306, 1353) | 1267 (1144, 1220, 1316, 1391) | **-5.5** |

**Both are within the limit.** The ranges overlap widely, so this says that a new profile is not slower than before, not that it is faster. The first measurement's miss above stays on record.

## Headed tier 3, main PC, d9d38cec, 2026-12-27

14 stages in headed Chrome and Edge, 10:13 to 14:04 KST: **566 passed, 2 failed**, the same counts as V-133's U1 (#730). `packages/` and `apps/` were built from 615e64f4, which has the same files.

| Stage | Passed | Failed |
| --- | --- | --- |
| `test:gpu` | 290 | 2 |
| the 12 next-host stages (p5 4, m1 2, m2 12, m3 2, m4 10, m5 10, m6a 26, m6b 38, m6c 100 and 8, m7 4, m8 36) | 252 | 0 |
| `test:gpu:viz-v4` | 24 | 0 |

- The two failures are `e3-a04-readback` ("E3-U4 GPU model check and E3-PC12"), once in Chrome and once in Edge, so that test is INCONCLUSIVE here. It stopped the same way before this change (#730): Chrome refuses a `page.evaluate` result that is too large. [#740](https://github.com/npclown/vector-studio/pull/740) (b33180d7) repairs the test and is newer than this head. It was not repeated, nor run on the base that day.
- Two attempts of `test:gpu:viz-v4` are not counted: at 10:12 all 24 stopped before any comparison, because `pnpm viz-v4:expected` had not been run, and the one from 12:44 to 13:15 was cut off by a movement of the mouse, with no failure printed.
- In the clone alone: `a08-expected-status.json` made again for the WASM 1d7cd698 (byte-identical to #730's), and port 4196 instead of 4194 in the Playwright configs. Lowest free memory 3.7 GB.
- `main` was merged in after the run. Its changes touch no file of `renderer-core` or `renderer-webgpu`, and in the canvas's image port only a comment, so the run was not repeated.
- Closed on 2026-12-28: the repaired test passed on the main PC in V-134 U1's tier 3 ([V-134 record](../v134/record.md#headed-main-pc-d8083115-2026-12-27-and-28)).
