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
- **Full set, headed Chrome and Edge**: pending on the laptop. It must match the run of 2026-11-10 in its cases (13,364, `idsSha256` f220b37d...26ae5) and say `passed: true`. Until then V133-A05 stays open.
