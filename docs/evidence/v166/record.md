# V-166 record: aspect ratio lock

Contract: [V-166](../../plans/viz-v166-aspect-lock-contract.md).

## U1 (format, command, who keeps the lock, resize handles), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, on main 22b1d40d.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v166-aspect-lock.test.ts`, `tests/unit/v166-aspect-lock-handles.test.ts` | A01, A02, A03, A05 | 49 and 52 passed |
| `vitest run`, the whole unit suite with the product code of this unit, before the two new files | A08, and the M8 lists of A09 | 12,645 passed, 20 skipped; no existing test changed but the command list of `v131-shape-random` |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A08 | passed; `lint` of the whole repository before the two new files, which were then linted by themselves |
| The studio of this build and of 22b1d40d in turn, on one origin and one profile, headless Chromium (steps below) | A04 | passed |
| `test:v47-drag-modifiers`, `test:v78-auto-layout`, `test:m2-next-host`, `test:m8-next-host`, `test:v108-scale-tool`, headless | A08 | 2, 3, 6, 18 and 1 passed; 1 of `v108` skipped |

Main PC, headed Chrome and Edge at b04ac826, 2026-12-30 14:32 to 14:36 KST, first run:

| Check | Criterion | Result, each browser |
| --- | --- | --- |
| `test:v47-drag-modifiers`, `test:m8-next-host` (with `M8_N3_BASELINE`), `test:v78-auto-layout`, `test:v108-scale-tool`, `test:m2-next-host` | A08 | 2, 18, 3, 2 and 5 passed; 60 of 60 over both |
| "M2-A13: copy, cut and paste through the system clipboard" of `test:m2-next-host` | A08 | NOT RUN: it uses the PC's clipboard and waits for the user's yes; it passed headless above |
| The studio of b04ac826 and of 22b1d40d in turn (steps below) | A04 | passed |

The branch was then merged with main 0df4760c (V-162 L7) without a conflict; the product code of this unit is as at b04ac826.

The steps of A04, one server at a time on the same port:

1. This build: two rectangles are drawn, `setAspectLock` locks one, and the studio saves. The stored text holds the lock and `formatRevision` 21.
2. The build of 22b1d40d: "Saved by a newer version of Vector Studio. Not opened; the stored copy is kept. Changes here are not saved: use New file.", no "Discard stored document"; after a rectangle is drawn there the stored text is the same, byte for byte.
3. This build opens the file, a third rectangle is drawn, and `setAspectLock` with `lock: false` frees the layer; the saved text has no `formatRevision`.
4. The build of 22b1d40d opens it, with its three layers.

Independent code review at 9872cf51: READY with follow-ups, no blocking finding; it broke 24 rules one at a time in a scratch copy, and each made a test fail. Applied: the maximum width case drags the edge handle, as A05 asks, a mask group among the layers that start free, and three long comment lines.

The whole suite and `lint` on the committed revision are CI's: Validate of pull request 818 passed at b04ac826 and at 61eb6d5b, the merge with main.

Nothing on screen changes in this unit, so there is no screenshot and no hand check: the button and the W and H fields are U2.

## U2 (the button, W and H), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, headless Chromium, on main 811dd920. The Transform section free and locked, in English and Korean, from `V166_SHOTS=<folder> pnpm test:v166-aspect-lock`:

![The Transform section](u2-transform-section.png)

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v166-aspect-lock-panel.test.ts` | A06 | 20 passed |
| `test:v166-aspect-lock` | A07 | 5 passed |
| The section's height and the widths of W and H at 811dd920, read by the same spec from a build of it | A07 | 120.5625, 82.5 and 84.40625 px, equal to this build's in both languages and both states. The spec itself compares the section with and without the button, so it needs no older build |
| `tests/unit/v146-panel-order.test.ts` with the button in its list, `tests/unit/v162-words.test.ts` with a locked layer among its selections, so that both words are read | A06, A08 | passed |
| `test:m8-next-host`, `test:v146-panel-layout` | A08 | 18 and 28 passed. The walk of the Tab key in v146 takes the button without a change, and its base heights are as they were |
| `test:v162-theme` | A08 | 114 passed, 8 failed: "Korean fits" finds the sign W 13 px wide in a box of 12 px with this container's fonts, as V-162's record says for main |
| `test:v53-flip`, `test:v57-canvas-focus`, `test:v62-panel-names`, `test:v92-number-fields`, `test:v131-shapes`, `test:v150-label-drag`, `test:v156-layer-commands`, `test:v164-field-keys` | the panel's neighbours | 5, 21, 6, 10, 5, 26, 7 and 22 passed |

The whole unit suite ran once: 12,860 passed, 20 skipped, 1 failed, the count of buttons without a test ID in `m8-u5-ui-property.test.ts`, which now leaves the new button out as it does the flip buttons; that file then passed. `format:check`, `lint`, `typecheck`, `check:boundaries` and `build` passed.

The user's hand check (P5) is `v166/hand-checks-ko.md` in the project files; its steps were walked through once in the Korean studio of this build, headless, and gave the numbers it names.

Independent code review at 5cd59af1: READY WITH FOLLOW-UPS, no blocking finding; it broke 21 rules one at a time in a scratch copy. Applied: the path of A06 has its curve below the top of its frame and takes W too, since the offset of its box was untested; a pointer in the V-146 contract; words of the hand check. With the lock on it also tried the arrow keys, `50%`, `200*2` and a drag of the name W, which no test repeats: all kept the ratio.

Main PC, headed Chrome and Edge at 9df2f47f, 2026-12-30 15:56 to 16:05 KST, first run, nothing left out:

| Check | Criterion | Result, each browser |
| --- | --- | --- |
| `test:v166-aspect-lock` | A07 | 5 passed |
| `test:v146-panel-layout`, `test:v162-theme`, `test:m8-next-host` (with `M8_N3_BASELINE`) | A08 | 14, 122 and 18 passed, "Korean fits" among them; with the line above 318 of 318 over both |

The user's hand check is open: it follows the merge and the relaunch of the studio.
