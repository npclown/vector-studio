# Vector Studio system architecture

Status: Accepted direction for the prototype

This document is the source of truth for top-level system boundaries, ownership, and dependency direction. Detailed graphics algorithms belong in `docs/graphics-engine-architecture.md`; product behavior belongs in `docs/requirements.md`.

## Architectural goals

- Keep the canonical editor model independent from UI frameworks and rendering technology.
- Make the custom graphics engine replaceable from the editor core through a narrow port.
- Keep React as an adapter, not the owner of editor state.
- Use Rust/WASM for coarse-grained geometry computation without moving browser or product semantics into WASM.
- Allow future persistence, import/export, animation, and collaboration adapters without changing the canonical document format by accident.
- Preserve a path from trusted build-time extensions to a future isolated plugin model.

## System map

```text
Host application / playground
             |
      UI and framework adapters
             |
        Editor public API
             |
      Editor core and document
        /         |          \
 Renderer port  Geometry port  Persistence port
      |              |               |
 Graphics engine  Rust/WASM      IndexedDB/host
      |
 WebGPU backend
```

Arrows point from a consumer to a dependency. Concrete adapters depend inward on contracts; domain layers do not import concrete adapters.

## Boundary ownership

### Document model

Owns versioned, JSON-serializable persistent data: documents, pages, nodes, styles, text runs, symbols, and stable identifiers.

It must not contain DOM nodes, React values, browser events, GPU handles, WASM pointers, renderer cache keys, or persistence handles.

### Editor core

Owns commands, transactions, history, selection semantics, tool state machines, queries, extension registration, and coordination between document and ports.

It depends on document types and abstract ports. It does not depend on React, a concrete renderer, WebGPU, IndexedDB, or a concrete collaboration engine.

### Geometry contract

Owns renderer-independent requests and results for bounds, flattening, tessellation, hit testing, and snapping. Inputs and outputs are deterministic plain data or typed numeric buffers.

The Rust/WASM kernel implements this contract. The editor and renderer must cross the WASM boundary in batches rather than with per-node hot-loop calls.

### Renderer contract

Owns incremental `RenderChangeSet`-style input, viewport state, lifecycle, diagnostics, and renderer statistics. It expresses render intent, not WebGPU commands.

The editor core may depend on this contract. It must not import the concrete WebGPU backend.

### Graphics engine

Owns the retained render mirror, visibility, paint-order-preserving draw-list construction, GPU resource caches, batching, invalidation, and structured diagnostics.

It consumes renderer and geometry contracts. It does not own document semantics, selection behavior, command history, or extension UI.

### WebGPU backend

Owns browser capability checks, adapter/device/context lifecycle, pipelines, buffers, textures, render passes, submission, device-loss recovery, and GPU diagnostics.

It depends on graphics-engine draw packets. Nothing outside the graphics engine may depend on its WebGPU objects.

### Framework adapters

React bindings expose providers, selectors, hooks, and headless primitives over the external editor store. They subscribe to stable snapshots and dispatch editor commands.

Framework adapters do not mutate documents, execute geometry algorithms, or issue renderer commands directly.

### UI packages

UI packages compose framework bindings into optional controls and panels. The minimal prototype UI must use the same public contracts available to a host application.

### Persistence adapters

Persistence adapters serialize committed document snapshots and schema versions. They never persist GPU/WASM caches or transient selection and viewport state unless a requirement explicitly adds such behavior.

## Dependency direction

The intended package-level direction is:

Every arrow below means **consumer imports dependency**, including type-only imports:

```text
contracts        -> model
editor-core      -> model, contracts
renderer-core    -> contracts
renderer-webgpu  -> renderer-core, contracts
geometry-wasm    -> contracts
geometry-reference (test-only) -> contracts
react            -> editor-core, contracts
ui               -> react
persistence adapters -> model, contracts
text-dom         -> contracts
webgpu-host (packaged host composition) -> renderer-webgpu, renderer-core, geometry-wasm, contracts
playground / host composition -> public API and selected concrete adapters
```

The host composition root constructs the concrete renderer, geometry, and persistence adapters and injects them through contracts. Neither `editor-core` nor `renderer-core` imports `geometry-wasm`. The TypeScript geometry reference is an independent test oracle, not a production dependency of the WASM adapter. See [ADR 0001](docs/decisions/0001-port-composition.md) for the correction to the earlier package diagram.

This diagram reserves boundaries; it does not require every box to become a package immediately. A package is created only when a boundary needs independent compilation, dependency isolation, testing, or distribution.

At P0.4, only `contracts`, `renderer-core`, `renderer-webgpu`, and `playground` existed. That checkpoint covered those four packages in the boundary checker; later packages must extend the checker and contract tests before use. The reserved dependency graph is not evidence that the editor, model, or geometry services have been implemented.

P2.1 adds `geometry-reference` as an independently compiled test-only package and extends the boundary checker to cover it, including relative cross-package imports. No production package may import this oracle. The concrete Rust/WASM adapter and public geometry service remain unimplemented at this checkpoint; test composition imports the oracle's private numeric data directly.

P2.3 adds the private `geometry-wasm` TypeScript adapter/cache over the owned Rust kernel, with independent compilation and boundary coverage. It has no external or oracle dependency. Renderer packages do not import it; test composition supplies WASM and compares plain results. Its factory and batch types are private implementation contracts, not the editor's public `GeometryPort`. See the [adapter review and evidence](docs/evidence/p2.3-adapter-review-2026-09-26.md).

P3 V1 ([ADR 0002](docs/decisions/0002-path-scene-and-fill-mesh-port.md)) adds the first concrete geometry port. `contracts` defines a fill-mesh port with plain-data requests and results; `geometry-wasm` implements it beside its P2 private session; the host composition root obtains that adapter from a `geometry-wasm` factory and injects it into `renderer-core`. Among current packages, only the playground, as host composition, may depend on `geometry-wasm`. The scene contract gains a path node whose fill rule is part of its geometry. The port is fill only until stroke has its own approved contract. These contracts are accepted; their code lands in D8 checkpoints V2 and V3.

Pointer, 2026-10-20 (B2 ST-U5): stroke now has its own approved contract, the [B2 stroke contract](docs/plans/p3-b2-stroke-contract.md). `contracts` defines `StrokeMeshPort` beside `FillMeshPort`, with the same plain-data rules and the same mesh form. `geometry-wasm` implements it with `createStrokeMeshPort` over its own kernel instance, and the host composition root injects it into `renderer-core` (ST-U6). No dependency edge changes.

Pointer, 2026-10-25 (P5-U6, [P5 editor-slice plan](docs/plans/p5-editor-slice.md)): `apps/next-host` is a second host composition root beside the playground. Like the playground, it may depend on `geometry-wasm`, `renderer-core` and `renderer-webgpu`, and it also depends on `model`, `editor-core` and `react`. It loads the renderer and geometry packages only by dynamic `import()` inside the canvas effect. `@vector-studio/react` depends only on `contracts` and `editor-core`; the renderer reaches it as a host-supplied factory. The boundary checker also rejects `react`, `react-dom` and `next` in `contracts`, `model` and `editor-core`, and `next` in `react`.

Pointer, 2026-10-29 (M6a-U4, [M6a contract](docs/plans/mvp-m6a-text-model-contract.md#4-vector-studiotext-dom), [ADR 0003](docs/decisions/0003-browser-text-and-glyph-atlas.md)): `@vector-studio/text-dom` is the browser implementation of the plain-data `TextLayoutPort` in `contracts`. It depends on `contracts` only, keeps its DOM types inside the package and lays text out in a hidden measurement element, so it runs on the main thread of a page. The host composition creates it on the client and injects it into the editor; the renderer holds no layout port and rasterizes glyphs through E28's `GlyphRasterPort`. Among current packages only `next-host` may depend on it. The boundary checker also rejects `react`, `react-dom` and `next` in it.

Pointer, 2026-11-09 (E41-Q2 (a), [E41 contract](docs/plans/d9-e41-boolean-effects-contract.md#24-algorithm-e41-q2-a-typescript-in-editor-core)): boolean path operations run in `editor-core` as a synchronous TypeScript module over plain path data. They are an edit-time document operation, not a render-path geometry request, so they do not cross the geometry port or the Rust/WASM kernel. Amended 2026-12-26 (V-129, [contract](docs/plans/viz-v129-editable-booleans-contract.md#4-the-result)): the same module also computes the result of a document's boolean nodes when the editor projects, hits, measures or exports them. It still runs synchronously inside `editor-core`, and the renderer receives an ordinary path.

Pointer, 2026-11-01 (M8-U3, [M8 contract](docs/plans/mvp-m8-host-api-ui-contract.md#5-vector-studioui-and-its-boundary)): `@vector-studio/ui` is the minimal UI package, the reserved `ui -> react` edge. It depends on `@vector-studio/react` and the `react` npm package only, and its entry re-exports everything `react` exports, so an extension panel imports `ui` alone. Its sources import `react`, `react/jsx-runtime` and `@vector-studio/react` exactly, or relative paths inside `packages/ui/src`; the boundary checker rejects any other specifier, such as a subpath of `react` or a path into another package's sources, so the UI uses only the public contracts available to a host. Among current packages only `next-host` may depend on it. The boundary checker also rejects `react-dom` and `next` in it.

Pointer, 2026-11-05 (AR-U1, [alpha release plan](docs/plans/alpha-release-plan.md), [ADR 0004](docs/decisions/0004-packaged-webgpu-host-composition.md)): `@vector-studio/webgpu-host` is a host composition root shipped as a package. It injects `geometry-wasm`'s fill and stroke mesh ports into `renderer-core`'s service on the `renderer-webgpu` backend with the editor's service options, and exports a factory of the shape of `react`'s `RendererFactory` without importing it. It depends on `contracts`, `geometry-wasm`, `renderer-core` and `renderer-webgpu` only, and the boundary checker rejects `react`, `react-dom` and `next` in it. Renderer packages still never import `geometry-wasm`; among current packages only `next-host` depends on `webgpu-host`.

Pointer, 2026-11-05 (AR-U2, [alpha release plan](docs/plans/alpha-release-plan.md)): `geometry-wasm` also ships the kernel WASM it adapts, as `dist/kernel.wasm` built by `tooling/build-geometry-kernel.mjs` with the identity build's toolchain and remaps, and a second entry `@vector-studio/geometry-wasm/kernel` that gives its URL to a host composition. Its main entry and its adapter contracts stay private implementation contracts; no dependency edge changes.

Forbidden dependency examples:

- `model -> renderer-webgpu`
- `editor-core -> React`
- `react -> renderer-webgpu`
- `geometry-wasm -> editor-core`
- `renderer-webgpu -> UI`
- `persistence adapter -> GPU resource cache`

## State classification

| State                               | Owner                            | Durable                                  |
| ----------------------------------- | -------------------------------- | ---------------------------------------- |
| Document nodes and styles           | Document model                   | Yes                                      |
| Commands and undo entries           | Editor core                      | Session/history policy                   |
| Selection, hover and active tool    | Editor core session              | No                                       |
| Viewport and camera                 | Editor session/renderer contract | No by default                            |
| Last open page ID                   | Host/persistence envelope        | Yes; separate from document edit history |
| World bounds and spatial index      | Derived services                 | Rebuildable                              |
| Flattened paths and meshes          | Geometry/graphics cache          | Rebuildable                              |
| GPU buffers, textures and pipelines | WebGPU backend                   | Rebuildable                              |
| React component state               | Framework/UI adapters            | No                                       |

## Extension boundary

Trusted prototype extensions register declarative node definitions, tools, commands, shortcuts, and UI contributions. They use public command, query, event, geometry, and render-contribution contracts.

Extensions cannot receive mutable store internals, arbitrary WebGPU handles, WASM pointers, or unrestricted global access through the SDK. This constraint keeps a future message-based sandbox possible.

Trusted build-time extensions execute in the host's JavaScript environment. Restricting SDK handles is an API boundary, not a security sandbox; isolation remains deferred by the requirements.

## Cross-cutting policies

- All persistent mutations occur inside transactions.
- Diagnostics cross boundaries as structured records with stable codes.
- Derived caches carry source revisions and are invalidated explicitly.
- Browser and GPU capability failures are surfaced; there is no silent renderer fallback in the prototype.
- Performance optimization cannot change paint order, selection semantics, fill rules, or document serialization.
- Public contracts use opaque identifiers and do not leak concrete dependency types.

## Decision changes

A change to a top-level boundary or dependency direction requires updating this document and adding a focused decision record under `docs/decisions/`. Subsystem algorithm changes update their subsystem architecture document instead.
