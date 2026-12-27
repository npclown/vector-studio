# Benchmark policy and result format

Status: Accepted for prototype development

This directory is the source of truth for benchmark methodology and observed results. Acceptance thresholds are owned by the relevant execution or milestone plan; result files report facts and never redefine those thresholds.

## Directory layout

```text
docs/benchmarks/
  README.md
  results/
    TEMPLATE.md
    YYYY-MM-DD_<milestone>_<scenario>_<browser>_<machine>.md
```

Raw machine-readable output should be stored beside a result when the runner produces it, using the same base name and a `.json` extension. Large traces and screenshots may live in the test artifact store and be linked from the result.

Every new run needs a collision-free identity, such as a UTC time/run-ID suffix after the machine name. Writers must refuse to replace an existing artifact. Keep committed observations immutable; append a correction/review record or a new run instead. The legacy `benchmark:p0:p0-3` runner still violates this rule through fixed filenames and must not be reused in the tracked checkout. Its P0.5 successor is the safe root `benchmark:p0` runner documented in the [active plan](../plans/p0-webgpu-foundation.md#p05-playground-and-measurement-harness).

## Reproducibility requirements

### P1.6b observation runner

Run `pnpm benchmark:p1 --profile functional` (optional `--output-dir artifacts/p1.6b/<fresh-id>`). It reserves an exclusive run directory, builds production assets and runs four native workloads in each of headless Chrome and Edge. Its three warm-up and five observed callbacks validate instrumentation only. Historical P1.6a observations remain immutable.

The [P1.6b contract](../plans/p1-observed-runner.md) separately permits `pnpm benchmark:p1 --profile reference --environment-json <observations.json>`. This runs headed Chrome then Edge, one worker, five fresh repetitions of every scenario, with the unchanged five-second warm-up and ten-second measurement windows. No trace, video or screenshot runs during the timed windows. Missing/unknown/acceptance profiles and incomplete reference metadata are rejected before build or browser launch.

The environment JSON supplies `observedAt` (ISO timestamp) and provenance-bearing observations: `displayRefreshHz: {value: <positive number>, source: <observation provenance>}`, plus `power`, `backgroundLoad`, `driver` and `display`, each `{value: <nonempty observation>, source: <provenance>}`. Power includes source and mode; display identifies the selected monitor and unobscured-window conditions. These fields record actual current observations, not defaults or inferred operator actions.

Raw records, failures and per-browser/scenario aggregates remain immutable. Reference results distinguish measured A05/A08 disposition from Primary acceptance review; functional results never become performance evidence. Every record retains overall P1, A09 and A10 as UNVERIFIED. The CPU counters observe geometry construction separately from backing writes and GPU uploads; neither counts memory or physical presentation.

### P2.5 geometry runner

Run `pnpm benchmark:p2 --profile functional` (optional `--output-dir artifacts/p2.5/<fresh-id>`) for production CPU/WASM instrumentation validation in headless Chrome then Edge. It runs the real adapter/kernel on the frozen 1,000-path workload, with separate preparation, one warm-up pair and two observed pairs. FUNCTIONAL_PASS has no performance disposition.

`pnpm benchmark:p2 --profile reference --environment-json <observations.json>` requires the same provenance-bearing environment shape described above. The [P2 plan](../plans/p2-geometry-kernel.md#prospective-benchmark-contract) owns the headed five-repetition sampling schedule and speedup thresholds; the [runner contract](../plans/p2-benchmark-runner.md) owns mechanics and functional acceptance. Each run first validates/rebuilds the pinned release WASM, builds a separate production page, and retains source/build/configuration hashes, raw records, source-end integrity, independent aggregate and final runner status. Output is exclusive and outside Playwright cleanup. P2 measurements do not establish P1 A09/A10 or authorize P3.

### Accepted reference runs

Every accepted run records:

- Git commit or explicit dirty-worktree marker
- UTC timestamp and local timezone
- Production/development build mode
- Operating system and version
- CPU, logical-core count, and installed memory
- GPU adapter description, vendor, architecture, driver when exposed, and WebGPU limits
- Browser product, channel, and exact version
- Viewport CSS size, physical size, and device-pixel ratio
- Power source and relevant power mode
- Scene ID, seed, object counts, and configuration hash
- Warm-up duration, measured duration, sample count, and repetition count
- Whether DevTools, tracing, screen recording, or other known overhead was enabled
- Commands and runner version

A result missing required metadata is exploratory and cannot satisfy an acceptance criterion.

For new runs, include schema version, full scenario configuration (not only its hash), source and runner provenance, browser launch flags, selected WebGPU features/sample count, and display refresh rate where the gate depends on it. Capture actual clean/dirty state before generating output. A dirty run must identify its base commit and reproducible source delta, such as an archived patch or source-manifest hash tied to the subsequently committed files; a bare `+dirty` suffix is insufficient to reconstruct the measured implementation. Unavailable environment fields need an explicit reason; acceptance-sensitive fields must be resolved before accepting the run.

The runner reports measured values and numeric PASS/FAIL/UNVERIFIED, initially with Exploratory status. Only an execution-plan review linking the source, metadata, artifacts, and owning criteria accepts a result as a baseline. A generated `pass: true` or `Status: Accepted` label alone cannot establish acceptance. Older records retain their historical labels; the active plan records limits on their reuse.

The P0 runner accepts `--power-source`, `--power-mode`, `--background-load` and `--gpu-driver` observations from a documented operator/shell preflight, alongside `--display-refresh-hz`. These are supplied observations, not automatic hardware detection; record their provenance in the run review. Browser Battery API observations and actual window/screen geometry remain separate. A missing preflight value retains an explicit unavailable reason. For a multi-monitor setup, verify each applicable display's active mode and the recorded browser-window bounds; a controller-wide refresh value alone is insufficient. Never invent metadata to make an acceptance run eligible.

## Run protocol

1. Use a production build served from localhost or HTTPS.
2. Close unrelated GPU-heavy applications where practical and record unavoidable load.
3. Keep the browser window visible and unobscured for reference hardware runs.
4. Disable DevTools and tracing during measured repetitions unless the scenario explicitly measures with them.
5. Warm the scene before sampling so shader/pipeline creation and first-load work are measured separately. Since V-64 the renderer is ready before all pipelines exist; the warm-up shows everything the measured part shows and lasts until the `pipelinesCreated` statistic has stayed the same for 5 s (it grows in steps, and a set made ahead comes after the last group). Its final value depends on the scene since [V-135](../plans/viz-v135-paint-pipelines-on-demand-contract.md): 116 for the editor's renderer, 20 more for each set of paint variants for layers and 4 more for each set of stroke trims.
6. Run at least five measured repetitions for P0 reference results.
7. Record every repetition; do not discard outliers without preserving and explaining them.
8. Report median, p95, and p99 where sample count permits, plus minimum and maximum across repetitions.
9. Compare only runs with compatible scene, viewport, DPR, browser channel, build mode, and reference-machine class.

## Standard metrics

- Initialization wall time
- First-present wall time
- Frame interval median/p95/p99
- CPU encode-and-submit time median/p95/p99
- The E30 frame split of a primitive frame, when recorded: `split.prepareMs`, `split.submitMs`, `split.acknowledgeMs` and `split.gpuMs` (median/p95/p99/max each), from the renderer's `vs-*` User Timing measures over the measured window ([E30 contract, section 3](../plans/d9-e30-renderer-cost-contract.md#3-the-frame-split-u1)). Each CPU part lies inside the encode-and-submit time, so per frame the three sum to at most it (the measures' own cost falls inside it); medians do not add. `gpuMs` is submit end to `onSubmittedWorkDone()` for every eighth frame, a queue-completion proxy, not GPU execution or presentation. A record says `splitEnabled: false` and `split: null` when the run turned the measures off (`E26_SPLIT=0`; its record file name ends in `--nosplit`, and the summarizer refuses a row that mixes on and off runs). The split reaches `summary.json` (`splitMedianMs`, `splitP95Ms`) only, not `summary.md`
- Pointer-to-present latency when interaction exists. Since E30-U1b the E26 bench's raw latency samples, which records carry, add `performance.now()` stamps: a revised move's `dispatchMs` and `handlerEndMs` (its `pointermove` dispatch, around the canvas's handlers) and every claimed sample's `claimMs` (end of the render callback whose submission claimed it; keys carry `claimMs` only). Since E30-U1c a latency run with the split on opens a frame measurement window over the press and records `split` from them: `inputToDispatchMs`, `handlerMs`, `waitToPrepareMs` (handler end to the claiming callback's `vs-prepare` start), `prepareMs`, `submitMs` and `claimToDoneMs` (median/p95/p99/max each, over the ended moves it could pair), with `splitPairs` (`paired`, `unpaired`); a move pairs with the last `vs-prepare` starting at or after its handler end and ending at or before its claim, and with the first `vs-submit` after that prepare and before the claim, and is never guessed; moves claimed by one frame each carry that frame's prepare, submit and claim-to-done values (weighted by move), and `submitMs.count` may be below `paired`. `summary.json` latency rows add `splitMedianMs`, `splitP95Ms` and `splitUnpaired` when a run has a split. Under `E26_SPLIT=0` no window opens (as before E30) and `split` and `splitPairs` are null
- Frames submitted and frames presented where measurable
- Draw calls or render-pass count
- Pipeline/shader creation count
- Bytes uploaded per frame
- Live and peak tracked GPU-resource bytes
- JavaScript heap and WASM linear memory when available
- Long tasks greater than 50 ms
- Diagnostic error/warning counts

Browser APIs do not expose every GPU timing or allocation consistently. Missing metrics are recorded as unavailable, not guessed. Tracked allocation bytes are labeled as engine-accounted estimates rather than physical GPU memory.

## Measurement semantics

Each metric records its clock, start/end event, unit, observation method, and availability. WebGPU separates submission and completion; `onSubmittedWorkDone()` reports queue-work completion. Treating either as physical display presentation would be an inference, not a measured display timestamp. See the [WebGPU queue API reference](https://gpuweb.github.io/types/interfaces/GPUQueue.html#onsubmittedworkdone). A requestAnimationFrame interval is a callback cadence, and CPU encode-and-submit time excludes later GPU execution.

For startup, report navigation-to-ready separately from initialize-call-to-ready. First submission, queue completion, and observed presentation require distinct names. For recovery, use the current-generation loss observation as the start and label ready, first rebuilt submission, and presentation endpoints separately. A proxy must not silently satisfy a threshold written for presentation: if that event cannot be measured, mark it UNVERIFIED and resolve the owning plan before an acceptance run.

The explicitly approved [P0 observable-boundary revision](../plans/p0-webgpu-foundation.md#approved-observable-boundary-contract-2026-09-09) uses initialization-to-first-work queue completion in startup v2 and loss-to-rebuilt-work queue completion in lifecycle v2, paired with separate headed visual checks. These named completion endpoints replace former P0 timing requirements prospectively; physical-display timestamps remain unavailable. Historical v1 records and other scenario versions are unchanged. This exception does not redefine presentation or supply presentation latency for future milestones.

The current P0 `framesPresented` field increments on submission. Historical values must be interpreted as submission-path counts; screenshots separately support visible output. Do not infer startup, recovery, or pointer-to-present latency from this field.

## Samples and aggregation

- Preserve the raw timed samples for new timing runs, actual window boundaries, event counts, and every repetition, including failures. Summaries alone cannot reproduce percentile calculations.
- Use a declared percentile algorithm; the P0.3 runner uses nearest rank (`ceil(p * n) - 1` on ascending samples). Empty samples are unavailable, never zero. Reject NaN, infinity, negative durations, and missing required observations.
- Report each repetition's median/p95/p99 and sample count. For steady-frame ceilings, all repetitions must pass: use the maximum per-run p95, not a pooled p95 or a percentile of percentiles. Discrete invariants must hold in every repetition.
- Startup has one timing sample per fresh load; compute its p95 across the declared fresh-load sample set. At five samples nearest-rank p95 is the maximum and does not establish a stable tail estimate. Plans requiring stronger estimates must set larger counts before the run.
- A missing/unsupported long-task observer is unavailable, not zero long tasks. Bound observer collection to the measured window and record the diagnostics from that window and its setup separately.
- Hidden/occluded/throttled runs and unexpected GPU errors are retained but cannot be accepted without investigating the environmental or functional failure. Do not discard them and silently report only replacements.

## Scenario identity

A benchmark scenario has a stable ID and version. Changing scene composition, animation path, viewport, sample window, or metric calculation increments the scenario version. Seeded randomness is mandatory; the seed is part of the result.

The configuration hash covers the full deterministic configuration, including scenario version, scene/object counts, viewport/DPR, sample count, animation/resize sequence, warm-up/window, and repetition settings with a defined serialization. Store that configuration alongside the hash. Measurement corrections create successor scenarios when they change the observations or calculation; document their relationship and unchanged thresholds in the owning plan before running them.

P0 scenario definitions and thresholds are in `docs/plans/p0-webgpu-foundation.md`. P1's 1,000/10,000-node scenes remain owned by `docs/prototype-plan.md` until a dedicated P1 execution plan replaces them.

## Regression comparison

- Functional acceptance uses hard criteria from the execution plan.
- Performance acceptance uses both a hard ceiling and comparison with the most recent compatible accepted baseline where specified.
- A regression greater than 10% in a primary p95 metric requires investigation even when it remains under the hard ceiling.
- A result is not a regression baseline until the active plan marks it accepted.
