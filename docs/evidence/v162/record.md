# V-162 record: Korean screens and a dark theme

Contract: [V-162](../../plans/viz-v162-korean-ui-dark-theme-contract.md).

## T1 (the theme properties of `ui`), cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, headless Chromium of Playwright. The colour list was recorded on main 924a40d0, before any change of `ui`; the results below are of the unit merged with main 74dde1c3.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v162-theme` before the change, `V162_RECORD=1` | A05 | 24 states recorded; a second run against the same build passed for 19 and failed for the five refusal lines, whose new colour the spec expects. After the review one state was added (an image fill, with the inline swatches) and the font list was cut to its box, whose rows depend on the machine's fonts; both were recorded on a build with the `ui` source of main 74dde1c3 |
| `pnpm test:v162-theme` after the change | A05 | 25 passed: only the five refusal lines changed, from `#b00` to `#c4302b` (V162-T3) |
| `tests/unit/v162-theme.test.ts` | A05 (fallbacks, light values), A06 (ratios, static test of `ui`) | 31 passed |
| `pnpm test:unit` | A05 | 12,379 passed, 20 skipped, 0 failed |
| Next-host suites v39, v42, v62, v69, v131, v146, v149, v150, v151, v153, v161, m4, m5 and m8, one headless project | A05 | 193 passed, 2 skipped, 0 failed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | - | passed |
| `git diff --name-only` against main | A07 | no file of `contracts`, `editor-core`, `model`, `persistence-idb` or a renderer; `package.json` gains one script and no dependency |
| Headed Chrome and Edge, and M8-N3 against the main PC's baseline | A05 | NOT RUN: section 7 of the contract asks for the headed run after T2 and L7, and the main PC was in use; `pnpm test:v162-theme` on Windows goes with T2's headed runs |

![The studio with the dark values set by hand on its root element: panels, menus and the colour picker are dark; the rulers are still light](t1-dark-preview.png)

The picture is a preview only: the studio sets no dark value before T2, which also turns the rulers.

### Contrast (V162-T4, Q9)

WCAG 2 ratios of the values in `themes.ts`. A translucent colour is laid over `--vs-bg` first, the ruler's shade over `--vs-ruler-bg`. The least value holds for the dark set only; the light set is today's look and is recorded, not judged.

| Pair | Least | Dark | Light |
| --- | --- | --- | --- |
| `--vs-text` on `--vs-bg` | 4.5 | 13.95 | 16.67 |
| `--vs-text` on `--vs-hover` | 4.5 | 11.49 | 14.63 |
| `--vs-text` on `--vs-accent-soft` | 4.5 | 10.95 | 14.86 |
| `--vs-text` on `--vs-selected` | 4.5 | 9.47 | 14.66 |
| `--vs-text` on `--vs-ruler-bg` | 4.5 | 12.81 | 15.29 |
| `--vs-muted` on `--vs-bg` | 4.5 | 6.93 | 4.74 |
| `--vs-muted` on `--vs-hover` | 4.5 | 5.71 | 4.16 |
| `--vs-muted` on `--vs-accent-soft` | 4.5 | 5.44 | 4.23 |
| `--vs-muted` on `--vs-selected` | 4.5 | 4.70 | 4.17 |
| `--vs-muted` on `--vs-ruler-bg` | 4.5 | 6.36 | 4.35 |
| `--vs-accent` on `--vs-bg` | 4.5 | 8.81 | 2.99 |
| `--vs-accent` on `--vs-hover` | 4.5 | 7.26 | 2.63 |
| `--vs-accent` on `--vs-accent-soft` | 4.5 | 6.91 | 2.67 |
| `--vs-accent` on `--vs-ruler-shade` (since T2) | 4.5 | 6.01 | 2.28 |
| `--vs-muted` on `--vs-ruler-shade` (since T2) | 4.5 | 4.72 | 3.62 |
| `--vs-on-accent` on `--vs-accent` | 4.5 | 11.23 | 2.99 |
| `--vs-on-accent` at 0.6 on `--vs-accent` | 4.5 | 4.62 | 1.93 |
| `--vs-menu-text` on `--vs-menu-bg` | 4.5 | 14.16 | 16.67 |
| `--vs-menu-text` at 0.6 on `--vs-menu-bg` | 4.5 | 6.11 | 6.77 |
| `--vs-danger` on `--vs-bg` | 4.5 | 7.47 | 5.52 |
| `--vs-on-danger` on `--vs-danger` | 4.5 | 7.47 | 5.52 |
| `--vs-on-danger` on `--vs-danger-hover` | 4.5 | 9.25 | 7.42 |
| `--vs-inverse-text` on `--vs-inverse-bg` | 4.5 | 14.11 | 16.67 |
| `--vs-inverse-text` on `--vs-inverse-hover` | 4.5 | 10.70 | 9.74 |
| `--vs-border` on `--vs-bg` | 1.3 | 1.52 | 1.30 |
| `--vs-disabled` on `--vs-bg` | 2 | 3.23 | 1.74 |
| `--vs-menu-muted` on `--vs-menu-bg` | 2 | 3.44 | 3.13 |

### What the colour list covers

`tests/v162-theme/light-colours.json` holds the computed colours of the elements of 25 states of the light studio: the empty studio, eight selections and tool states, the zoom, context and style menus, the font list, the colour picker, the shortcut, command, file and version history dialogs, the find panel, the WebGPU guide, and each of the five refusal lines of the panels. An element that is new since the list was written is left out; one that is gone fails. A later unit that changes the light look on purpose adds the change to `CHANGES` in the spec; a change of the panels' structure writes the list again from the commit before it (`V162_RECORD=1`).

### Limits

- The dark values are measured pair by pair, not on the screen; T2 measures the screen (A06) and may change a value. Text that `ui` dims by opacity is not among the pairs: in the row of a hidden layer (opacity 0.5) `--vs-text` has about 4.1 on `--vs-hover` and 3.9 on `--vs-accent-soft`, and `--vs-muted` about 2.8 on `--vs-bg`, so T2 has to settle that row.
- Of the light changes of V162-T3, only the refusal lines change with T1. The edges and the shadows follow when T2 sets `--vs-edge` and `--vs-shadow` in the studio, as does the refusal line of the sample Star panel, which is next-host's.
- The colour list was recorded in headless Chromium on Linux. Chrome and Edge on Windows may give the browser's own controls other colours; the first headed run shows whether the list needs one per system. `pnpm test:headed --tier 2` does not include `pnpm test:v162-theme`, so T2 runs it by name.
- `VS_THEMES` is a value of a client module: a Server Component gets a reference, not the object.

### Review

Independent review of the code and the evidence at 71408264: READY WITH FOLLOW-UPS, no blocking finding. Applied: the guide says which seven properties the components read, what `VS_THEMES.light` changes and which pairs the contrast covers; the limits above; the image fill state, the font list and stricter unit tests. No review after these edits.

## L1 (the words mechanism of `ui`), cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, headless Chromium of Playwright, no geometry WASM built. "The base" is main 72a367ff in a second work tree. The markup comparison, the build and the browser suites ran before the merge with main 4db8139 (V-161 U2) unless a row says otherwise.

| Check | Criterion | Result |
| --- | --- | --- |
| Rendered markup of 17 components of `ui` without a provider (every node selection of the fixture, two tools), the menu, command and shortcut models, the notices, refusals and import lines: base against branch | A01 | about 5.1 MB compared, equal but for the new class name `vs-arrange`. A temporary test, removed from both trees |
| `tests/unit/v162-words.test.ts` | A02 | passed: no bare word in a converted file, no bare word in the converted parts drawn with a catalogue of marks, both catalogues complete with the same places |
| `tests/unit/v162-preferences.test.ts` | A04 (the module) | passed |
| `pnpm vitest run` | A01 | 12,417 passed, 20 skipped, 2 failed; both read next-host's source as text (the import list of `page.tsx`, the opening tag of the pages group). The code was changed to keep those texts, not the tests; then their files and the related ones (380 tests) passed. After the merge with main 4db8139 the whole suite: 12,447 passed, 20 skipped, 0 failed |
| Next-host suites v33, v46, v55, v62, v96, v97, v98, v101, v104, v106, v146, v152 and m8, one headless project | A01 | 132 passed, 1 skipped, 0 failed |
| `tests/v162-theme/words.spec.ts` | V162-L2, L4, S2 | 3 passed, after the merge with main 4db8139 and the review: a mounted toolbar, its refusal and its notice change with the language; the same words in a new object draw nothing below again; both layouts follow `?lang=ko` and are English without it |
| `pnpm test:v162-theme`, the colours | A01 | 24 passed, 1 failed (the WebGPU guide); the same test fails in the same way on the base |
| Suites v110 and v129, one headless project | A01 | 1 and 6 failed; the same tests fail with the same message on the base in this container, so they say nothing about this unit; on the main PC they pass (below) |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | - | passed |
| `git diff --name-only` against main | A07 | no file of `contracts`, `editor-core`, `model`, `persistence-idb` or a renderer; no `package.json` and no lock file |
| Main PC, headed Chrome and Edge, at 03f3131d, 2026-12-30 01:47 to 01:49 KST, fresh clone, `pnpm build`, geometry WASM built | A01, V162-L2, S2 | 70 of 70 at the first attempt, per browser: `test:v162-theme` 28 with the WebGPU guide and `words.spec.ts`, v110 1, v129 6 (on port 4196). The colour list recorded on Linux holds on Windows in every state; an element that is not in the list is not reported |
| The full headed run (`--tier 2`) | A01 | NOT RUN: section 7 of the contract asks for it after T2 and L7 |

![The studio opened with ?lang=ko: the zoom menu is Korean, the panels are still English](l1-korean-parts.png)

The picture is the studio at `?lang=ko`. Without that parameter a browser in Korean still gets English until L7.

### Limits

- A refusal that is on screen when the language changes follows it in the toolbars only. The context menu, the layer and component lists and the panels keep the text until the next command (`context-menu.tsx`, `layers.tsx`, `component-list.tsx`: L2; `property-panel.tsx`, `align-section.tsx`, `shape-section.tsx`: L4; `styles-panel.tsx`: L5): the unit that converts the file keeps the result in the state and makes the text when it draws, as `toolbar.tsx` does.
- The lines of `import-panel.tsx` and the note of `export-panel.tsx` stay English until L4 passes the messages.
- Until L7 `?lang=ko` shows a mix: the toolbars, the zoom menu, the shared fields and the refusals are Korean, the rest is English.
- In the older layout (`?layout=legacy`) the narrow toolbar breaks Korean words inside a word ("선/택"). A03 is judged in L7, which may set `word-break: keep-all` there.
- The Korean wording was not read by a second Korean reader; the user reads it after L7.

### Review

Independent review of the code and the evidence at de98dae2: READY WITH FOLLOW-UPS, no blocking finding. The reviewer compared 14 components with the base by an own script: equal but for the new class name and the Link field that came with main. Applied: the wording of the A02 row; a source test that also finds words in conditions, templates and fallbacks, and a raw key on an element; the browser test of a language that changes; the limits above; a key that is not in the package answers itself; more compound particles. Not applied: a change of the stored choice between the first drawing and the subscription is seen at the next change only (L7 may read again). No review after these edits.

## T2 (the dark studio), cloud, 2026-12-29 KST

Linux container, no GPU, headless Chromium of Playwright, geometry WASM built in the container; main 0f0d9344 is "the base". The pictures are drawn with SwiftShader. After the merge with main 36fccc11 (V-161 U3) and the second review's fix, the build, `typecheck`, `format:check`, the lint of the changed code, the 72 browser tests of `pnpm test:v162-theme` and the 78 unit tests of V-162 ran again and passed; the full unit suite of the merged code is CI's, and the next-host suites are the headed run's. After the later merge with main 54af93f2 (V-162 L2 and V-161 U4), whose conflicts were in four documents only, the build, `typecheck`, the format check and lint of the changed files, the 73 browser tests of `pnpm test:v162-theme` and the 92 unit tests of V-162 passed. After the merge with main 2336f7dc (V-162 L3, V-163 and the V-164 contract), again with conflicts in documents only, the build, `typecheck`, lint, 74 browser tests and 101 unit tests passed. The state of a text with a link now opens the row by V-163's link button and checks that the button's icon has the colours of its neighbours in the dark set (`#ececec`, no background of its own).

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/v162-theme/dark.spec.ts` | A06 | 38 passed: the 25 states of the light list with `?theme=dark`, and the Preferences dialog, hidden and locked rows (one selected, one hovered, one at rest), a text with a link, a disabled command, the sample Star panel with its refusal, an instance with the Components section, the outline view and a toolbar refusal, a refusal of the canvas's context menu, a component, a layer being renamed, and a hovered danger button and guide button; then the same check on the light studio, which finds faults there, and the marks and the artboard labels, equal in both themes |
| `tests/v162-theme/light-colours.spec.ts` | A05 | 25 passed: beside T1's refusal lines only T3's edges (colour wells, the font list, the style menu) and shadows (dialogs, the find box) differ from the list, which is as T1 left it |
| `tests/v162-theme/preferences.spec.ts` | A04 (the theme), S1 to S4 | 6 passed, five of them with `navigator.webdriver` overridden to false |
| `tests/unit/v162-theme.test.ts`, `tests/unit/v162-preferences.test.ts` | A04, A05, A06 (static test of next-host's files) | 36 and 13 passed |
| `pnpm test:unit` | A05 | 12,453 passed, 20 skipped, 1 failed: the pinned hash of `p3-b0r-identity.test.ts`, which fails on the base in this container too, whose Node is 22.24.0 and not the pinned 24.22.1; CI runs the pinned one |
| Next-host suites v38, v39, v43, v46, v50, v51, v57, v62, v66, v69, v94, v96, v98, v106, v110, v145, v146, v148, v149, v150, v153, v154, v155, v158, v161, m1, m2, m5 and m8, headless | A05 | passed, but for five tests that fail on the base in this container too: four heights of the Text section in v146 (the Link row of #801 adds 47.58 px), and the canvas read-back of v38, which has no GPU here. Most ran before the review's changes, which are a colour value and a focus ring; v38 and v155 ran again after them |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | - | passed |
| `git diff --name-only` against main | A07 | in `packages/` only `ui/src/themes.ts`; no `package.json` and no lock file |
| Main PC, headed Chrome and Edge, at 866fd9d6, 2026-12-30 03:01 to 03:21 KST: `test:v162-theme` and 16 next-host suites (v38, v46, v50, v57, v62, v66, v94, v96, v98, v106, v146, v149, v154, v155, v158, v161) | A05, A06 | 564 passed, 4 failed. v162-theme 72 of 72 in each browser, so the light list recorded on Linux holds. The four are V146-A9 and V146-A10 in both browsers, which fail on main 36fccc11 on that PC with the same heights: the Link row of #801, not this unit. V50-A03 and V50-A04 use the system clipboard and were NOT RUN. Windows was in light mode: nothing ran with Windows itself in dark mode |
| `pnpm test:headed --tier 2` on the main PC, the gpu stage, at 866fd9d6, Chrome only, 4 workers, 2026-12-30 04:06 to 04:29 KST | A05 | 150 passed, 1 failed of 151: `webgpu-recovery.spec.ts:13`. Its recovery assertions had passed; the canvas screenshot at its end reached the test's limit of 30 s. Repeated alone on one worker it passed 3 of 3. The load of the parallel windows is the likely cause, which is not proved, and the stage was not run on main |
| The 11 next-host suites of tier 2 (p5, m1 to m5, m6a, m6b, m6c, m7, m8), on the main PC, headed Chrome and Edge, at 866fd9d6 | A05 | 246 passed, 0 failed |
| The other 66 next-host suites (v30 to v160), the same way | A05 | 920 passed, 2 failed: `v156-layer-commands.spec.ts:336` in both browsers, which expected five items in a submenu that has had six since #795; main repaired it in 2c634614 (see L2) |
| `test:v162-theme` on the main PC, headed Chrome and Edge, at fba5cdf5 (after the merges with main), a fresh clone, 2026-12-30 07:01 to 07:05 KST | A05, A06 | 148 passed, 74 in each browser |
| Not run on the main PC | A05 | NOT RUN: the clipboard tests, which are owed (M2-A13, the two of M6b-A13, V50-A03, V50-A04, V122-A16, "puts the copied ellipse" of v156, the v157 test that copies to another tab, V160-A6 and all of v104); v20-count and v21-count, which are headless only; the SwiftShader configurations; anything with Windows itself in dark mode; v146 again after #808, which repairs V146-A9 and A10 |

![The dark studio with the colour picker open: panels, rulers and the picker are dark, the page and its marks are as in the light look](t2-dark-studio.png)

![The Preferences dialog with the theme's three choices, on a page whose address sets the theme](t2-preferences.png)

### What the screen showed (A06)

The measurement found one fault that T4's pairs do not hold: placeholders, which had 3.58 in the browser's own dark colour and now take `--vs-muted`. The review found another that the measurement cannot see: the ruler's ordinary numbers (`--vs-muted`) on the span of the selection had 4.31. The dark `--vs-ruler-shade` went from an alpha of 0.18 to 0.14, which gives them 4.72, and the pair is in the unit test. The row of a hidden layer and the link "Open" were known before ([choices](../../plans/viz-v162-korean-ui-dark-theme-contract.md#11-record)).

### Limits

- The check composites each text over the backgrounds and opacities of its ancestors. A shape beside it is not seen: the two pairs of the ruler's numbers and the selection's shade are held by the unit test instead. Nor is the page: what lies on the canvas is judged against the pasteboard. Beside the find box and the WebGPU guide, which are opaque, three things of the interface lie there: the refusal of the canvas's context menu, which has an opaque box in the dark studio, the field that renames an artboard, which has one in both looks, and the artboard labels, which T5 keeps out of the theme.
- Not on any measured state: the menu that a layer's variant opens, a page or an artboard being renamed, a failed panel's line in the status bar, and the rows of layers, pages and component properties while they are dragged, whose half opacity makes them faint for that moment in both looks (a selected layer's name has 4.04 and its kind 2.48 in the dark one). A light background is found only as one of the three values A06 names.
- The static test leaves out the eleven files that draw over the page as whole files.
- Icons are not measured, only text; most take the text's colour. The icon buttons of a layer row show on hover and are read only there.
- The dark set has no picture of every surface; a person's look at it is the hand check.
- A choice made in another tab before the page's first drawing has subscribed is seen at the next change (L1's limit).
- The older layout (`?layout=legacy`, `?test=1`) has no theme, and its colours are unchanged.
- In the light studio "Open" beside a text's link and the placeholders keep the browser's colours.

### Review

Independent review of the code and the evidence at ac4a933e: NOT READY, one blocking finding (the ruler's numbers on the selection's span, above). Applied: that value with its pair, the search for named colours in next-host's inline styles, the literals of `page.tsx`, five more measured states, a focus ring on the dialog's radio buttons, and the limits above. Not applied: `color-scheme` on the document stays as the page was opened, which nothing shows, since the studio covers the window and sets its own.

Second review at f61b7e00, by a fresh reviewer who ran the 71 browser tests and the 49 unit tests: NOT READY, one blocking finding: a refusal of the canvas's context menu was the dark set's light red directly on the page, 2.21 on a white one. It has a box of its own in the dark studio now, as the other notices have in both looks, and a measured state. Also applied: the pair of the ruler's numbers in T4's list, and the limits about the page and the dragged rows.

Third review at 1f4278db, by another fresh reviewer: READY WITH FOLLOW-UPS, no blocking finding. Applied: the two sentences of this record. Not applied: in a narrow window a long refusal of the canvas's context menu is cut at the canvas's edge, as before this unit. No review after these edits, which are in this record only.

## L2 (the lists and the context menus), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.24.0, headless Chromium of Playwright, no geometry WASM built. "The base" is main 0f0d9344 in a second work tree.

| Check | Criterion | Result |
| --- | --- | --- |
| Without a provider, for three documents, every page and every selection of none, one or two neighbouring layers: the flat and folded canvas and row menus, the command search entries, the rows of the layer list, and the markup of `LayerTree`, `PageList`, `ComponentList`, `CanvasContextMenu` and `PropertyPanel`: base against branch | A01 | 27 MB compared, byte for byte equal. A temporary test, removed |
| `tests/unit/v162-words.test.ts` | A02 | 43 passed: the eight files are in the source list; the layer, page and component lists, the canvas menu and the menu models of both menus have no bare word, every word of the menus and every kind of layer is read by a test, and the menus have the same items in both languages |
| `pnpm exec vitest run` | A01 | 12,460 passed, 20 skipped, 1 failed: `p3-b0r-identity`, run on Node 22 by mistake; it passes on Node 24. After the merge with main 36fccc11 (V-161 U3), on Node 24: 12,485 passed, 20 skipped, 0 failed. The existing test files changed are V-162's own two, `v162-words.test.ts` and `words.spec.ts` |
| `tests/v162-theme/words.spec.ts` | V162-L2 | 4 passed: the lists, an open menu with its submenu, the number found and the four refusal lines change with the language while mounted |
| `pnpm test:v162-theme`, the colours | A01 | 24 passed, 1 failed (the WebGPU guide), as on main in this container (L1) |
| Next-host suites v37, v46, v48, v54, v55, v58, v96, v97, v98, v101, v102, v104, v106, v145, v160 and m8, one headless project | A01 | 110 passed, 2 skipped, 0 failed |
| Suites v156 and v146, headless | A01 | v156: 3 passed, 4 failed; v146: 24 passed, 4 failed; the same tests fail on the base in this container |
| Suite v129 | A01 | NOT RUN to an end: it ran out of its time, and six of its tests fail here on main too (L1) |
| `playwright.v20-count.config.ts` (how often the rows are drawn) | A01 | 5 passed, with the same counts as the base |
| The studio with `?lang=ko` at 1280 x 720 and 1920 x 1080: the lists, the row menu and four of its submenus | A03, informative | no element is cut |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | - | passed |
| `git diff --name-only` against main | A07 | no file of `contracts`, `editor-core`, `model`, `persistence-idb` or a renderer; no `package.json` and no lock file |
| Main PC, headed Chrome and Edge, at 3d67fe8f, 2026-12-30 03:26 to 03:32 KST, fresh clone, `pnpm build` | A01, V162-L2, S2 | 122 passed, 2 failed. Per browser: `test:v162-theme` 29 with `words.spec.ts`, v96 9, v97 9, v101 3, v129 6, v156 5 and 1 failed; one clipboard test of v156 ("puts the copied ellipse") was left out and is owed |
| The failed test of v156, "both menus and their submenus with all items lie in the window" | A01 | It fails on main 36fccc11 too: it expected five items in "Copy/Paste as", and #795 added "Copy as CSS" as the sixth. Commit c1bce045 corrects the count, a test-only change; the test then passes in headless Chromium in the cloud. Headed with the new count: NOT RUN before the merge, it is run again on the merged main |

![The studio opened with ?lang=ko: the menu of a layer row and its Arrange submenu are Korean](l2-korean-menu.png)

### Limits

- The headings "Layers", "Pages" and "Components" above the lists are the studio's own words and stay English until L7.
- The command search shows the names of the menu's items in English until L3, and the panel's buttons that share a word with the menus (flip, booleans, "Combine as variants") until L4.
- The Korean wording was not read by a second Korean reader; the user reads it after L7.
- A menu that is open while the language changes is not placed again, so one at the edge of the window could reach over it until it is next opened.

### Review

Independent review of the diff at d2d9d86c: READY WITH FOLLOW-UPS, no blocking finding. The reviewer compared the English markup with main by an own script (equal) and made 15 changes to the code to see the tests fail; three words of the menus and the rows could go bare unseen. Applied: the tests read every word of the menus and every kind of layer; the two zoom terms, which could be read as resizing the layer; "이미지로 채워짐"; the terms, limits and wording of the documents. No review after these edits.

## L3 (the shortcut list and the command search), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.24.0, headless Chromium of Playwright, no geometry WASM built. "The base" is main 54af93f2 in a second work tree.

| Check | Criterion | Result |
| --- | --- | --- |
| Without a provider, for a document with components and an empty one with the Mac keymap, every selection of none or one layer and one of two: the shortcut groups, the command entries, the order of six searches, and the markup of `ShortcutList` and `CommandSearch`: base against branch | A01 | 1.8 MB compared, byte for byte equal. A temporary test, removed |
| `tests/unit/v162-words.test.ts` | A02, V162-L5 | 52 passed: the four files are in the source list; both components and both models have no bare word; every new key is read; both languages have the same rows and entries, no two alike in Korean; in Korean every entry is found by its English name and by its English group |
| `pnpm exec vitest run` | A01 | 12,522 passed, 20 skipped, 0 failed. The test files changed are V-162's own two |
| `tests/v162-theme/words.spec.ts` | V162-L2, L5 | 5 passed: a mounted list and search follow the language, and a typed "align left" still finds its entry in Korean |
| `pnpm test:v162-theme`, the colours | A01 | 24 passed, 1 failed (the WebGPU guide), as on main in this container (L1) |
| Next-host suites v94, v98, v104, v106, v145 and m8, one headless project | A01 | 48 passed, 0 failed |
| The studio with `?lang=ko` at 1280 x 720 and 1920 x 1080: the two dialogs | A03, informative | no element is cut |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | - | passed |
| `git diff --name-only` against main | A07 | no file of `contracts`, `editor-core`, `model`, `persistence-idb` or a renderer; no `package.json` and no lock file |
| Main PC, headed Chrome and Edge, at 45dbda9d, 2026-12-30 04:57 to 05:00 KST, fresh clone, `pnpm build`, geometry WASM built | A01, V162-L2, L5, S2 | 114 of 114 at the first attempt, per browser: `test:v162-theme` 30 with the WebGPU guide and `words.spec.ts`, v94 6, v98 10, v106 6, v145 5 (on port 4196). v104, which writes to the system clipboard: NOT RUN headed, it goes with the owed clipboard runs; headless it passes (above) |

L2's test of the lists and menus could run out of its time on a slow machine: it clicked the item that opens a submenu, which the submenu, open since the pointer came, can cover. It hovers now.

![The studio opened with ?lang=ko: the shortcut list is Korean, its heading is still English](l3-korean-shortcuts.png)

### Limits

- The headings and the Close button of the two dialogs, the buttons "Commands" and "Shortcuts", and the studio's own commands in the search are next-host's words and stay English until L7.
- While a syllable is being typed, the search compares the unfinished one, so the list can be empty for a moment.
- The Korean wording was not read by a second Korean reader; the user reads it after L7.

### Review

Independent review of the diff at b1435a33: READY WITH FOLLOW-UPS, no blocking finding. The reviewer compared the English models with main by an own script (equal) and made six changes to the code; the tests saw five, and a wrong but unique Korean word passes, as section 10 of the contract accepts. Applied: a match by the English group ranks after those by the English name, and the test compares the order of four more searches with English; two Korean names that read as if the key itself left the canvas; the wording of the contract's record and the guide. The unit test, the browser tests of the words and suites v98 and v106 were run again after these edits; no review after them.

## L5 (the appearance sections, the colour picker and the styles), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.24.0, headless Chromium of Playwright, no geometry WASM built. "The base" is main 2336f7dc in a second work tree.

| Check | Criterion | Result |
| --- | --- | --- |
| Without a provider, the markup of `PropertyPanel`, `PropertySections`, `StylesPanel`, `AppearancePanel` (aside and section), `CanvasSection` and `ColourPicker` for seven documents, the selections of V-62 and a document with every kind of style and variable, 2,310 renders: base against branch | A01 | equal but for React's own empty comments between two texts, which nobody sees. A temporary test, removed |
| The same panels mounted in a browser, with each of 326 pickers, menus and fold-out fields opened: base against branch | A01 | 16,527 lines compared, equal. A temporary script, removed |
| `tests/unit/v162-words.test.ts` | A02 | 69 passed: the 15 files are in the source list, which now also looks at the names `heading`, `empty` and `legend`; the appearance sections for every selection of V-62, the styles, the colours of a selection and the picker have no bare word, and keep their test IDs and values in Korean |
| `pnpm exec vitest run` | A01 | 12,539 passed, 20 skipped, 0 failed. The test files changed are V-162's own two |
| `tests/v162-theme/words.spec.ts` | V162-L2 | 6 passed: an open picker, an open list of styles, the sections and the refusal of the styles panel follow the language |
| Next-host suites, one headless project | A01 | 35 suites run to an end: 240 passed, 51 failed. Passed whole: v35, v39, v62, v70, v77, v85, v92, v99, v101, v112, v115, v146, v152, v155 and v161. The others (m4, p5, v68, v71, v83, v86, v87, v91, v107, v122 nested instances, v125, v129, v131, v133, v134, v148, v149, v150, v153, v162) fail where they wait for the drawn canvas or the geometry kernel. The base was run on the same 20 suites: 46 of the 51 tests fail there too; the other five (four of v87, one of v129) were not reached in the base's time limit. v109: stopped, its tests compare drawn pixels |
| The studio with `?lang=ko` at 1280 x 720 and 1920 x 1080: the sections with a solid and a gradient fill, the picker and the styles | A03, informative | no text is cut |
| `format:check`, `lint` (of `packages/ui`, `apps/next-host` and the changed tests; CI runs all), `typecheck`, `check:boundaries`, `build` | - | passed |
| `git diff --name-only` against main | A07 | no file of `contracts`, `editor-core`, `model`, `persistence-idb` or a renderer; no `package.json` and no lock file |
| After the merge with main 1524bbac (T2, V-164), on the merged head 2867a514 in the cloud | A01 | `vitest run`: 12,564 passed, 20 skipped, 0 failed. v164 22 passed, v146 28 passed, v149 39 passed and 1 failed (it reads the canvas), v162 72 passed and 3 failed (the WebGPU guide) |
| Main PC, headed Chrome and Edge, at 727c326d, 2026-12-30 07:41 to 08:08 KST, fresh clone, `pnpm build`, geometry WASM built, port 4196, `--trace off` | A01, V162-L2 | 434 of 434 at the first attempt, per browser: v39 14, v62 5, v68 1, v71 1, v77 3, v83 1, v85 3, v86 1, v87 8, v91 4, v99 3, v109 28, v133 4, v134 7, v146 14, v149 41, v150 26, v153 17, v162 31, m4 5 |

![The studio opened with ?lang=ko: the fill, stroke and corner sections and the colour picker are Korean](l5-korean-fill.png)

![The studio opened with ?lang=ko and nothing selected: the styles panel is Korean](l5-korean-styles.png)

The headed head was on main 2336f7dc, so without T2 and V-164; the dark theme with these words is covered headed after L7. The clipboard suite `v122-nested-instances` was left out and goes with the owed clipboard runs: NOT RUN headed.

The red line in the status bar and the shape without its fill are this container's: it has no geometry kernel.

### Limits

- The transform and layer sections, effects, the fields of a layout grid and the canvas section stay English until L4, the text section and the font list until L6. So the opened fields of an effect, grid or text style are still partly English.
- The name of the picker's dialog holds the English name of a colour that L4's or L6's sections give it.
- The Korean wording was not read by a second Korean reader; the user reads it after L7.

### Review

Independent review of the diff at dba7e298: READY WITH FOLLOW-UPS, no blocking finding. The reviewer compared the English markup with the base by an own script (equal). Applied: the names of the buttons that move a row ("위로 이동: 채우기 2", which had read as moving above it), "모드 삭제", the three names the source test did not look at, five menus instead of three in the contract's record, more terms there, and the exact reach of the styles panel in the guide. The unit test of the words was run again after these edits; no review after them.

## L6 (the Text section, the font list and the find panel), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.24.0, headless Chromium of Playwright, no geometry WASM built. "The base" is main 1524bbac in a second work tree; the branch also holds L5 (#811).

| Check | Criterion | Result |
| --- | --- | --- |
| Without a provider, the markup of `PropertyPanel`, `PropertySections`, `StylesPanel` and `FindReplace` for the selections of V-62 and seven text selections (a link in a truncated box, a gradient, three letter cases, two different texts, a text not yet made): base against branch | A01 | equal but for React's own empty comments between two texts, which nobody sees. A temporary test, removed |
| `tests/unit/v162-words.test.ts` | A02 | passed: the six files `font-*`, `find-*` and `spacing-units.ts` are in the source list; the Text section for five selections, the find panel and its lines have no bare word, and the section keeps its test IDs and values in Korean |
| `pnpm exec vitest run` | A01 | 12,573 passed, 20 skipped, 0 failed. The test files changed are V-162's own two |
| `tests/v162-theme/words.spec.ts` | V162-L2 | 7 passed: an open font list, its highlighted row, the find panel and what a replacement said follow the language |
| Next-host suites, one headless project: v39, v62, v69, v70, v77, v85, v99, v112, v115, v146, v152, v154, v161, v164, m6b | A01 | 172 passed, 3 skipped, 0 failed |
| The whole of `v162-theme` | A01 | 73 passed, 3 failed: the three tests of the WebGPU guide, which fail on the base in this container too |
| The studio with `?lang=ko` at 1280 x 720 and 1920 x 1080: a text in a box of a fixed size, truncated, justified, with a link; the open font list; the find panel | A03, informative | no text or chosen option of these is cut |
| `format:check`, `lint` (of `packages/ui` and the changed tests; CI runs all), `typecheck`, `check:boundaries`, `build` | - | passed |
| `git diff --name-only` against main | A07 | no file of `contracts`, `editor-core`, `model`, `persistence-idb` or a renderer; no `package.json` and no lock file |
| Main PC, headed Chrome and Edge | A01, V162-L2 | requested in the pull request |

![The studio opened with ?lang=ko and a text selected: the Text section is Korean](l6-korean-text.png)

![The studio opened with ?lang=ko: the font list and the find panel are Korean](l6-korean-fonts-find.png)

The red line in the status bar and the text that is not drawn are this container's: it has no geometry kernel.

### Limits

- The name of the font size's variable button and of its chip stay English until L4, which changes the type that all variable buttons share. `property-panel.tsx` joins the source list, and `PropertyPanel` the render test, with the later of L4 and L6.
- What `font.installed`, `font.blocked` and `font.failed` say was not seen in a browser: a headless browser does not ask for the permission. The catalogue test covers their words.
- The Korean wording was not read by a second Korean reader; the user reads it after L7.

### Review

Independent review of the diff at 8eab9283: READY WITH FOLLOW-UPS, five small notes, no blocking finding. The reviewer compared the English markup with the base by an own script (equal). Applied: clearer Korean for a missing font, "Replace with", "From a variable" and "Title Case", a check of the word of a missing font, the exception in the guide and more terms in the contract's record. The tests of the words, the Korean screen and v69 and v154 were run again after these edits; no review after them.

## L4 (the property panel, Export and Import), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.24.0, headless Chromium of Playwright, no geometry WASM built. "The base" is L5 merged with main 1524bbac, which has the code of main 0e7cd517. The branch also holds L6 (#812). The suites and the look at the screen ran before L6 was merged in; the unit tests, `words.spec.ts`, `build` and the English comparison ran again after it.

| Check | Criterion | Result |
| --- | --- | --- |
| Without a provider, the markup of `PropertyPanel`, `ExportPanel`, `ImportPanel` and `StylesPanel` for the selections of V-62, and every selection of one layer or two neighbours in a document of components (each layer of an instance focused) and one of booleans, 392 renders: base against branch | A01 | equal but for the `white-space: nowrap` of the caption "Gap" and, with L6, React's own empty comments between two texts. A temporary test, removed |
| `tests/unit/v162-words.test.ts` | A02 | 105 passed: every file of `packages/ui/src` that shows words is in the source list; the four panels for every selection above, and for modes, masks, unseen effects and several paints, have no bare word and keep their test IDs and values in Korean; every key of the unit is read but for nine that the test names. It found one miss, the four size limits, now repaired |
| `pnpm test:unit` | A01 | 12,600 passed, 20 skipped, 0 failed. The test files changed are V-162's own two |
| `tests/v162-theme/words.spec.ts` | V162-L2 | 8 passed: three refusals of the panel, the note of Simplify, a failed export and import, "Nothing to export" and the note of an SVG without blurs follow the language |
| 26 next-host suites, one headless project | A01 | 19 passed whole: m8, v33, v34, v37, v38, v39, v42, v53, v62, v77, v78, v92, v99, v101, v115, v146, v152, v159, v164. Seven have failures that wait for the drawn canvas, compare pixels or need the WebGPU guide: v84 (1), v122 component properties (2), v122 nested instances (2), v151 (1), v162-theme (3), and v30 and v75, which were stopped after 4 minutes. The same tests fail on the base, but for one of v30 (V45-A05b, compared pixels) that the base did not reach in its time |
| The studio with `?lang=ko` at 1280 x 720 and 1920 x 1080, 70 selections | A03, informative | no chosen option is cut and nothing leaves the panel. The signs 상 우 하 좌 are 1 px wider than their 12 px, as W is in English. 간격 broke in two lines, repaired |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | - | passed |
| `git diff --name-only` against main | A07 | no file of `contracts`, `editor-core`, `model`, `persistence-idb` or a renderer; no `package.json` and no lock file |
| Main PC, headed Chrome and Edge, at ade28ff6 (the later commits change documents only), a fresh clone, 2026-12-30 09:00 to 09:44 KST | A01, V162-L2 | 786 of 786 at the first attempt, 393 in each browser: `test:v162-theme` 77, v146 14, v62 5, m8 18, v30 125, v33 3, v34 1, v37 1, v39 14, v42 2, v53 5, v75 5, v78 3, v84 5, v87 8, v92 10, v99 3, v101 3, v109 28, v122 component properties 2, v122 nested instances 1, v125 3, v129 6, v131 5, v148 4, v151 10, v152 6, v159 4, v164 22. V122-A16, which writes to the system clipboard: NOT RUN, it goes with the owed clipboard runs |

![The panel of a frame with auto layout and layout grids in Korean](l4-korean-layout.png)

![The panel of a component instance in Korean; the names of layers and properties are the document's](l4-korean-instance.png)

### Limits

- The refusal in the appearance sections (`useAppearance`, L5's file) keeps its text in the state, so one on screen while the language changes stays in the old language until the next command. L7 takes it.
- That a failed batch, or a ZIP file that grows too large, is said in the language is tested by the function that makes the text and by the source test, not in a browser.
- The width of the Korean words was measured with this container's fonts, not with those of Windows.
- The Korean wording was not read by a second Korean reader; the user reads it after L7.

### Review

Independent review of the diff at 92ad63ff: READY WITH FOLLOW-UPS, no blocking finding. The reviewer compared the English of about 580 renders with the base by an own script (equal but for the caption). Applied: a time limit for the longest unit test; the source test also looks at the lines that Export and Import keep, and the browser test at three more of them; the exception in the guide; an owner for the refusals of the appearance sections; clearer Korean for the layers of an instance, sizing, visibility and the line gap. Not applied: the visible signs of the paddings are 상 우 하 좌 while their spoken names are 위쪽 to 왼쪽, for want of room; the user judges it after L7. The tests of the words and the look at the screen were run again after these edits; no review after them.

## L7 (the studio's own words and the choice of a language), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.24.0, headless Chromium of Playwright, the geometry WASM built. "The base" is main 5a66e884. The results are those of the first commit, 224329a7, unless a row or the review names another. After the style of the padding sign (54dfd426) these ran again: v62, v78, v146 and v148, 41 passed; the 1,123 unit tests that read `ui`, of which two passed their time limit of 5 s beside other runs and pass alone; `format:check`, `lint`, `typecheck` and `build`; CI runs every unit test.

| Check | Criterion | Result |
| --- | --- | --- |
| The English studio, base against branch: every element, attribute and text of the page in 26 states (the surfaces of A05, the frame presets and the Star panel with the path data) | A01 | equal but for the new Language group in the Preferences dialog, its three commands in the command search, and how the text "4 layers" is split into text nodes. A temporary test, removed. The base served no geometry WASM, so its status bar also showed that error, and the state of the WebGPU guide was not compared; `v50-webgpu-guide` passes unchanged |
| `tests/unit/v162-studio-words.test.ts` | A02, S5, L6, L7 | 64 passed: both catalogues have the same places, no Korean text equals its English one, no particle follows a place, and no key is unread; no file of `apps/next-host/src` nor `page.tsx` shows a bare word but for a fixed list (the older layout, the fault panels, the line before the page mounts) |
| `tests/unit/v162-preferences.test.ts` | A04 | every step of S2 and every case of S1, for both preferences. The test "until unit L7 only the address gives Korean" is gone, since this unit ends that |
| `tests/v162-theme/preferences.spec.ts` | A04, S1 to S4 | 10 passed: a person picks 한국어 and Dark and finds both after a reload; a browser set to Korean opens in Korean, and a choice of English stays; another tab follows; the command search finds a language by either name; `/`, `/?test=1` and `/?test=1&layout=studio` are English with Korean stored, and in a Korean browser |
| `tests/v162-theme/korean.spec.ts`, the words | S5 | 27 passed: in the 27 states of the dark studio no text, name, tooltip or placeholder holds an English word outside the kinds of V162-L3 and the limits below |
| `tests/v162-theme/korean.spec.ts`, the fit | A03, informative | the bar keeps its heights at the eleven widths, all menus fit, a long file name without spaces stays in its dialog, the right panel does not scroll sideways, and nothing in the bars and sidebars is cut at 1280 x 720 and 1920 x 1080 but the sign W, 13 px wide in a box of 12 px with this container's fonts; it is the same in English and fits on the main PC |
| `tests/v162-theme/words.spec.ts`, `dark.spec.ts`, `light-colours.spec.ts` | L2, A05, A06 | 8, 38 and 25 passed; the list of light colours is unchanged |
| 46 next-host suites, one headless project | A01 | 44 passed whole: m8, v39, v42, v43, v46, v50, v51, v55, v57, v58, v62, v66, v69, v73, v77, v92 to v99, v101, v102, v106, v108, v110, v121, v145, v146, v149 to v154, v156 to v161, v164. One test of v38 reads the drawn canvas back and fails on the base too, for want of a GPU. The cost observation of v155 ran out of time among the parallel suites and passes alone, on the base and here. No existing suite was changed. The suites that wait for the drawn canvas (v30, v35, e41 and others) are left to the main PC |
| `pnpm test:unit` | A01 | 12,663 passed, 20 skipped, 0 failed. The test files changed are V-162's own |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | - | passed. Three files join the list of `tsconfig.json`, since tests import them |
| `git diff --name-only` against main | A07 | no file of `contracts`, `editor-core`, `model`, `persistence-idb` or a renderer; no `package.json` and no lock file |
| Main PC, headed Chrome and Edge | A01, A03 to A06 | `test:v162-theme` at f2af9779: 239 of 244, the same in a second run; the causes stand below. At the final code of the unit, 54dfd426: 244 of 244 at the first attempt, 122 in each browser. `pnpm test:headed --tier 2` and 81 v* suites at that commit: their results go to the pull request. NOT RUN: the clipboard tests, which go with the owed clipboard runs |

![The Korean studio with a frame selected, light](l7-korean-light.png)

![The same, dark](l7-korean-dark.png)

![The Preferences dialog in Korean, on a page whose address sets both](l7-preferences.png)

### What the screen showed

- The older layout's toolbar broke Korean names inside a word at 1280 px; its buttons now break between words, which changes nothing in English.
- The first headed run (v162-theme at f2af9779, Chrome and Edge: 239 of 244) found the padding signs 상, 우, 하 and 좌 1 px wider than their box with the fonts of Windows. In `property-panel.tsx` the box now has 12 px as its `flex-basis` in place of its `width`, so it grows with a wider sign; at the studio's font size the box of every element of the English panel is as before. W in the Transform grid keeps its `width`: it fits on Windows, and a change could move the English panel. The fifth failure was the test's own: it did not know the address `edge://`.
- The note under Language touched the title of Theme; the second group has a margin.

### Limits

- English in every language: the line "loading editor" before the page mounts, the older layout's own words, the message of the renderer behind the code in the WebGPU guide, the hidden text field of the package `react` ("Text input"), and what V162-L3 and S5 name.
- A notice on screen keeps its language until it is next written (S5). So do the studio's own entries in a command search that is open while another tab changes the language, until it opens again.
- The title of the browser tab and the `lang` of the `html` element are English; `lang` stands on the studio (S3).
- A changed language gives the sample Star panel a new title, which mounts it again: a collapsed panel opens, and a half-typed value is lost.
- The check for English words leaves out the names in the document wherever they stand, so it cannot tell a bare "Frame" from a layer's name; the unit test of the sources covers that.
- L4's note that a refusal of the appearance sections would have to follow the language was mistaken: it is a code and a path, the same in every language. A check in `words.spec.ts` holds that.
- The Korean wording was not read by a second Korean reader; the user reads it with the hand check.

### Review

Independent review of the evidence at cde1336e: READY WITH FOLLOW-UPS, no blocking finding. The reviewer compared the 172 English strings with the base by an own script and ran `preferences.spec.ts` and `korean.spec.ts`. Applied: a long Korean file name without spaces left the Files dialog, since Korean text breaks between words only; it now breaks where it must, with a test. Clearer Korean for a file saved in another tab and one word for "Copied"; the panel's new mount in the guide; four more limits above. Not applied: the entries of an open command search and the names in the check for English words, both listed as limits. A second reviewer read the difference up to 54dfd426, with the repairs after the headed run: READY WITH FOLLOW-UPS, no blocking finding; the English padding grid was measured at six widths and without the studio's stylesheet, with no difference. Its two findings on this record are applied; no review after them.
