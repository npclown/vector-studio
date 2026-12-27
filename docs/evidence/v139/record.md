# V-139 record: the A04 readback test stopped without a result

Test: `tests/gpu/e3-a04-readback.spec.ts` ([E3 contract](../../plans/d9-e3-b4-precision-contract.md), section 19.1). It stopped in Chrome and Edge on the main PC and on the laptop with "Execution context was destroyed, most likely because of a navigation" ([V-133 record](../v133/record.md)).

## Cause

In Chrome on the laptop the page did not navigate: Chrome refused the page's answer because it was too large. For Edge and the main PC this is inferred from the same message.

- **Laptop, 2026-12-27** (Chrome 159.0.8154.109, main b3c8b6f6; reported by the session that ran it): the protocol error is `Runtime.callFunctionOn: Object is too large to be returned by value`. Playwright 1.62.1 shows such an error as a destroyed execution context. The log had no navigation after the first load, no crash, and no reload or closed socket of the Vite client. The test stops on the chunk of 64 cases whose first draw is `C9/k04/T6/z0.01-d3/center/k0`; the chunk has 1,900,957 points, and 8 of its large draws (1,002,496 points) are refused where 4 (501,248) pass.
- **Cloud, 2026-12-27** (Chrome for Testing 159.0.8154.112, no WebGPU used): a page function that returns 12 numbers a point, as the test's page does, in 8 draws. It was called by Playwright's `page.evaluate`, which gave the text above, and by `Runtime.evaluate` with `returnByValue` on a protocol session, which gave the raw error.

| Points returned | Result |
| --- | --- |
| 250,000, 500,000 and 750,000 | returned |
| 1,000,000 and 1,900,957 | refused |

Vite was the first suspect. A diff of `dist/client/client.mjs` from the npm packages of 8.2.2 and 8.2.6 shows only changed comments. The test writes under `.tools/`, outside the server's root `apps/playground`.

Not shown: the raw error in Edge and on the main PC. The test passed on 2026-11-10 in Chrome 156 and Edge 157; that the limit came with a later browser is an inference.

## Repair

The test still works on 64 cases at a time, but asks the page for at most 250,000 points in one call (a larger draw would go alone; the largest has 125,312) and joins the answers before the check. The cases, bounds and checks are the same. If the shader hash of any call differs, the check fails.

## Runs of the repaired test

- **Cloud, SwiftShader, 2026-12-27** (software, so not evidence for E3): a temporary copy with calls of at most 5,000 points, stopped after the first 10,944 cases, so that the split is used often. Passed: 10,656 draws and 1,560,565 points in 448 calls, 57 chunks split over more than one call, 0 failures, 0 clip mismatches, and E3-PC12 rejected. The chunk that stopped the laptop was not reached: Node's own part of it did not finish there within 10 minutes.
- **Full set, headed Chrome and Edge, 2026-12-27**: passed in both on the laptop, below. This meets V-139's acceptance; what ran was a copy equal to the committed test in all that bears on the result.

### Full set on the laptop

A secondary record, as on 2026-11-10 ([E41 exit record](../e41/exit-2026-11-10.md)): the main PC is the reference machine for GPU evidence, and the repaired test had not run there then (next section). The figures were reported by the session that ran it.

- Machine DESKTOP-O0IIPP6, main b3c8b6f6, Node heap limit 12,288 MB, one browser after the other. WebGPU took the Intel gen-12lp iGPU in both, not the RTX 4050.

| | Chrome 159.0.8154.109 | Edge 159.0.4402.78 |
| --- | --- | --- |
| Result | `passed: true`, exit 0 | `passed: true`, exit 0 |
| Time | 4,024 s | 3,990 s |
| Peak Node working set | 5,183 MB | 4,938 MB |
| Lowest free memory | 6,376 MB | 2,654 MB |

- The same in both: 13,364 cases (`idsSha256` f220b37d...26ae5), 13,076 draws, 14,525,631 points, 0 failures, 0 page errors, E3-PC12 rejected, 216 draws skipped as empty and 72 as rejected.
- Largest error against its bound: 0.2497 on the vertex path, 0.3679 on the feature path (limit about 1). Clipped draws: 3,374, with 53,375,187 pixel centres compared and 0 mismatches. Widest crack 0.0035 (reported, not judged).
- Shader 1986fd23...59ee and WASM 1d7cd698...2788 are those of 2026-11-10. The laptop compared both records field by field with the [committed ones](../e41/laptop-1bbec13/e3-u4.txt); only the browser versions differ. The records of this run are [Chrome's](laptop-chrome.json.txt) and [Edge's](laptop-edge.json.txt), named `.txt` so that formatting leaves their bytes alone. They were rebuilt here from the November records with the new browser versions, and have the SHA-256 that the laptop gave for its originals: 1129e7d8225cb7752dd84788a126439caf70574816ae2d459057ee6ea3a9ac27 and 76cf90ffb96e3e4774b22d3d3f809d0820d1d25bd8e15139639ac243fa593fa0. The version is the field `browser.version`; `userAgent` still says Chrome 151, as in November.
- The WASM was not built again for the run. A build in the cloud from main 79d5f53b with #730 has the same SHA-256, and no geometry package changed from there to b3c8b6f6.

**The file that ran** was an untracked copy, git blob 9cfa2af9, not the committed test. That blob was rebuilt here and compared: the committed test differs only in three comments and in the shader hash it checks. The copy checks the last call of a chunk, the committed test every call. The split, the points, the bounds and the joining are the same.

Since the mesh shader is the one of November, this run shows that the readback and its results did not change. It does not draw the new gradients; `v133-gradient-kinds.spec.ts` does. A04's precision stays UNVERIFIED as disclosed at the P3 exit.

## Full set on the main PC

2026-12-28 (KST), in the headed tier 3 run of V-134's U1 at d8083115 ([record](../v134/record.md)), one browser at a time, one worker, a 12 GB Node heap: **passed in both browsers**, about 113 minutes each, Node at most 5.1 GB as the session that ran it reported. NVIDIA adapter (`turing`), the shader and WASM hashes of the laptop's run.

The files are the ones the session on the PC handed over, unchanged. The two browsers gave the same figures ([Chrome 159.0.8154.113](main-pc-chrome.json.txt), [Edge 159.0.4402.78](main-pc-edge.json.txt)): 13,364 cases, 14,525,631 points, 0 failures, largest vertex ratio 0.2667 and feature ratio 0.3747, widest crack 0.002891, 0 clip mismatches of 53,375,187 compared, PC12 rejected as it must be, no page errors.
