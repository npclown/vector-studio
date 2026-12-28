# V-145 record: component words and missing keys

Contract: [V-145](../../plans/viz-v145-component-words-keys-contract.md).

## Cloud, 2026-12-28

Linux container, no GPU: Node 24.22.1, headless Chromium, SwiftShader for WebGPU. First round at 9ff296a9; after the diff review a second round of what its fixes touch, at 850f673f.

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run`, whole suite | A01 to A05, A07 | 9ff296a9: 10,897 passed, 20 skipped. The fixes of 850f673f: 10,898 passed and 1 failed, a mistake in a new test; its file then passed, 29 of 29 |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm build` | A07 | 9ff296a9: passed. 850f673f: typecheck, build and lint of the changed files passed; CI runs the rest |
| `pnpm test:v145-component-keys` | A01, A03 to A06 | 5 passed at both |
| `pnpm test:v46-topbar` | A03 | 9ff296a9: 20 passed |
| m2, m3 and m8 next-host suites | A07 | 6, 1 and 18 passed at both |
| m7 next-host, v94, v96, v98, v83, v131, v47, v101, v122 (two), v129, v91 | A07 | 9ff296a9: 2, 6, 9, 10, 1, 5, 2, 3, 2 and 2, 6 and 4 passed |
| `pnpm test:v107-corner-handles` | A07 | 9ff296a9: 1 of 2 passed while three suites shared the container; "a frame is rounded" missed a 5 s wait for a drawn pixel, then passed 3 of 3 alone |

Pictures, looked at: [the component menu](component-menu.png), [the points of a rectangle](rectangle-points.png). Headless screenshots show the canvas itself empty.

## Main PC

Headed Chrome and Edge, 2026-12-28 11:42:32 to 11:54:35 KST, at 053820f9: 208 passed, 0 failed, none repeated, half in each browser. Both browsers together: v145-component-keys 10, v46-topbar 40, m2 12, m3 2, m7 4 and m8 36 (next-host), v94-shortcuts 12, v96-layer-search-menu 18, v98-command-search 20, v83-image-crop 2, v107-corner-handles 4, v131-shapes 10, v47-drag-modifiers 4, v101-component-list 6, v122-nested-instances 4, v122-component-properties 4, v129-editable-booleans 12, v91-gradient-handles 8.

Fresh clone, frozen lockfile, `pnpm build` exit 0, geometry WASM served with status 200 (570,676 bytes), `--trace off`, `VS_HEADED_WORKERS=4`, `M8_N3_BASELINE` the main PC's headed file of 17a2b0a. Port 4194 was changed to 4196 for the run. The base commit was not run. v107 "a frame is rounded" passed at its one run in each browser, which says little about how often it fails under load.

The merge of main at 5ec4e5e0 (V-144, focus on opening) after that run conflicted in the track table only. It was checked in the cloud at 95bf0f4a, not by a second headed run: `pnpm build`, v145 5, v57 with V-144's tests 21, v94 6, v98 10, m2 6 and v46 20 passed.

## Hand checks

NOT RUN yet, for the user: the keys of section 3 on a physical keyboard in Chrome and Edge.
