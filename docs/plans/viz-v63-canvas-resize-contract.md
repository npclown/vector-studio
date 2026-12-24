# V-63 contract: the canvas keeps drawing while its size changes

Status: done 2026-12-24 (#628). Full tier (public API addition, user-visible behaviour). Visualization-track item [V-63](d9-visualization-track.md#status-index). The user asked for the remaining annoyances of the 2026-12-23 audit to be fixed on 2026-12-24 ("남은 불편들을 해결하고"); this one is "창 크기를 바꾸면 캔버스가 잠시 빕니다" (the canvas goes blank for a moment when the window is resized).

## 1. Need and cause

`EditorCanvas` creates its renderer in an effect that depends on `width` and `height`. Each size change therefore disposes the WebGPU device and builds it again with its 156 pipelines, mesh caches, glyph atlas and decoded images. React has already set the canvas's new `width`, which clears it, so it stays empty until the new renderer's first frame. At `c9133e2` in the cloud container (SwiftShader) four window resizes created 4 devices and 624 pipelines, with 3.6 to 3.8 s from each size change to the next submitted frame.

`WebGpuBackend.resize(cssSize, devicePixelRatio)` already changes the size in place and keeps all of that, but no editor code calls it.

## 2. Behaviour

**V63-D1 handle.** `RendererHandle` (`@vector-studio/react`) and `WebGpuRendererHandle` (`@vector-studio/webgpu-host`) gain `resize`, which takes the same size value as the factory. It is optional in `RendererHandle`, so existing host factories stay valid, and always present in the packaged one, where it calls the backend's `resize`. `packages/contracts` does not change.

**V63-D2 canvas.** When `width` or `height` changes, `EditorCanvas` calls `resize` with the new size and the current `devicePixelRatio`, in a layout effect. The renderer, its device and its caches stay, and it draws in the next animation frame. The cleared canvas is not shown as long as the host commits the new size between two frames, that is, not synchronously inside an animation callback or a `ResizeObserver` callback; D4 does so for the studio. A size that changes while the renderer is being created is applied once it exists, before it is attached. The renderer is recreated, as today, when:

- the handle has no `resize`, or `resize` throws (for example while a lost device is being recovered);
- the last creation failed, so a resize still retries it;
- the size changed during a creation that then failed, whose error is not reported because the newest size gets its own attempt;
- the editor or `createRenderer` changes.

Except for an attempt made because the size changed during a creation, a recreation that a resize causes waits until no other size follows for 120 ms, the studio's former wait, so a drag does not retry on every frame.

`onRendererReady` is called once per created renderer, so an in-place resize does not call it.

**V63-D3 canvas buffer.** React writes the canvas's `width` and `height` attributes only for the first render. After that the renderer owns them: it sets device pixels, and a React write of CSS pixels would clear the canvas once more and leave the wrong buffer size at a device pixel ratio other than 1. Before each creation the canvas is given the CSS size, as React did, for factories that rely on it. A canvas without `createRenderer` keeps following the props.

**V63-D4 studio.** The studio waited until the window had not changed size for 120 ms, because each change rebuilt the renderer. It now follows the window while it is being resized, at most once per frame. It measures in a task after the `ResizeObserver` callback, not in it, which meets D2's condition. The strip that a growing window adds is then not left empty until the drag pauses.

**V63-D5 unchanged.** The camera keeps the page point at the canvas's top left. A change of `devicePixelRatio` alone still waits for the next size change. The time to the first draw is a separate item.

## 3. Alternatives

- Keep the old picture on top until the new renderer is ready: hides the gap, but it still costs seconds of work per resize, and the picture is stale and at the wrong size.
- Detect an in-place resize inside the factory by canvas identity: hides a lifetime rule from hosts that write their own factory.
- Keep the 120 ms wait: leaves an empty strip along the growing edge during a drag.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V63-A1 | The lifecycle of D2 and D3, in a class without React or DOM calls: resize in place; a size changed during creation; no `resize`; a throwing `resize`; retry after a failure; one renderer at a time per canvas; disposal during creation and after | Unit tests |
| V63-A2 | The packaged handle's `resize` reaches the backend with the CSS size and pixel ratio | Unit test |
| V63-A3 | Window resizes in the studio create no device and no pipeline | `test:v63-canvas-resize`, headed Chrome and Edge |
| V63-A4 | Every change of the canvas buffer size is followed by a submitted frame in the same animation frame | Same |
| V63-A5 | After resizing, the buffer matches the canvas box in device pixels, a shape keeps its place and colour, and the added area shows the page | Same, at pixel ratios 1 and 1.5 |
| V63-A6 | During a run of size changes in consecutive frames the canvas follows without waiting for the end | Same |
| V63-A7 | `test:unit`, `test:v50-webgpu-guide`, `test:v46-topbar`, `test:v38-rulers` and `test:m8-next-host` pass | CI; headed |

No performance claim is made; times in the record are observations.

## 5. Limits

- A host factory without `resize` still rebuilds its renderer on each size change.
- Each step of a drag reallocates the canvas attachments and draws the mask textures again; the other caches stay.
- The canvas component's own effects have no unit test, because the repository has no DOM test library: that a canvas without `createRenderer` follows its props and that a changed factory uses the current size are checked by reading only.
- If the renderer fails to draw a frame after a resize, the canvas stays empty until the next one, as after any failed draw.
- `WebGpuRendererParts.size` stays the size at creation. next-host registers its text probe again after a resize.

## 6. Amended documents

`docs/host-api.md` (the canvas paragraph) and the [V-25 plan](viz-v25-editor-ui-plan.md) (the canvas size note, V25-A05 and the limit on settled resizes), and the renderer note in the [V-46 contract](viz-v46-narrow-topbar-contract.md).

## 7. Record

- Baseline (2026-12-24, `c9133e2`, cloud container, headless Chromium on SwiftShader): `test:v63-canvas-resize` fails with 4 devices, 624 pipelines and 8 undrawn size changes over 4 window resizes.
- Contract review (2026-12-24): READY WITH FOLLOW-UPS, no blocker, seven should-fix and five nits, all applied: the frame condition of D2, sizes changed during a failing creation, the wait before a retry, the text probe, the V-25 amendment, and a spec that also sees attribute writes and size changes made while a frame is produced.
- Cloud container after the change (2026-12-24, same browser): `test:v63-canvas-resize` 12 of 12 (3 repeats of 2 tests at pixel ratios 1 and 1.5): no device, no pipeline, no undrawn size change; 1 to 113 ms from a size change to the next submitted frame; 29 of 30 size changes in consecutive frames followed while they happened. An earlier version of the spec counted 2 undrawn changes in some runs, because it told the end of a frame by a posted message that could run after React's task; it now marks the frame's callbacks themselves. `test:unit` 6922 of 6922.
- Cloud container, `5b502bf` (2026-12-24): `test:v50-webgpu-guide` 7/7, `test:v46-topbar` 17/17, `test:m8-next-host` 18/18, `test:v38-rulers` 6/7. The seventh reads the canvas, and the smoke project of that config asks for no software adapter; with one it passes.
- Diff review (2026-12-24, `5b502bf`): READY WITH FOLLOW-UPS, no blocker, four should-fix and eight nits. Applied: a resize that threw no longer counts as undone when the size returns, a drawn frame must be submitted after its size change, edge pixels instead of one in the middle, the wait and the wrapper note in `docs/host-api.md`. Not applied: a unit test of the React component (section 5).
- Headed on the main PC (2026-12-24, 02:25 to 02:29 UTC, `581fea4`): 106 of 106, 53 each in Chrome and Edge, none skipped or flaky: `test:v63-canvas-resize` 4/4 (two at each pixel ratio), `test:v50-webgpu-guide` 7/7, `test:v46-topbar` 17/17, `test:v38-rulers` 7/7, `test:m8-next-host` 18/18 per browser. Every resize run showed no device, no pipeline and no undrawn size change, and 29 of 30 consecutive changes were followed while they happened. The next frame was submitted 6 to 16 ms after a size change, once 67 ms (the first resize of its run; four browser windows ran at once; cause not looked into).
