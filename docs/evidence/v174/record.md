# V-174 record: sections on the canvas

Contract: [V-174](../../plans/viz-v174-sections-contract.md).

## U1 (model, drawing, picking, exports, refusals), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU. Written on main at 61158d12 and synced with 930bd21 (V-171 U3) before any check below. The revision is dd4db3c, and **head** where a row says so: dd4db3c with the changes after the review, which touch zoom to fit, tests and documents.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v174-model.test.ts` | A01, A02 | 10 passed |
| `tests/unit/v174-scene.test.ts` (200 random documents against the oracle, 18 edits with undo and redo, 25 random documents moved and hidden) | A03 | 29 passed |
| `tests/unit/v174-picking.test.ts` | A04, A05, E1 | 36 passed |
| `tests/unit/v174-readers.test.ts` | A06 | 17 passed (head) |
| `tests/unit/v174-exports.test.ts` | A07 | 10 passed |
| `tests/unit/v174-commands.test.ts` | A09, the half of U1 | 63 passed (head) |
| `tests/unit/v174-random.test.ts` (4,000 random commands on nested sections; after each one the document parses and its drawing is the oracle's) | A09, K2 | 2 passed |
| `tests/v30-export/v174-sections.spec.ts`, headless, page and section at 1x and 2x | A07, PNG | 2 passed, no pixel differs (head) |
| 22 faults put into the engine one at a time, before one line of `marqueeHits` was simplified | A01 to A09 | 21 make tests fail, the parser's parent check with a build of `model`; the other showed a condition of `marqueeHits` that did nothing, now removed |
| `tests/unit/v174-instances.test.ts` (nested sections that hold an instance with a text style of its own, V-172: duplicated, on a copied page, pasted into the same file and into another one, with and without the component; the same as open frames) | A09 | 6 passed (synced with f989555) |
| `pnpm test:unit`, Node 24.22.1 (synced with f989555) | A16, A19 | 13,973 passed, 20 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build`, Node 24.22.1 (head) | A16, A19 | passed |
| `/mnt/project-files/v174/a18-old-build.mjs`, this build against main at 61158d12, headless | A18 | passed: the old build names a newer version, offers no discard and leaves the stored text untouched; without the sections the stamp is gone and it opens the file |
| headless on the software renderer, before one line of `marqueeHits` was simplified and before the change of zoom to fit: `test:m8-next-host`, `test:v39-styles`, `test:v48-layer-drag`, `test:v165-export-settings`, `test:v155-outline-view`, `test:v84-clip-content`, `test:v121-newer-documents`, `test:v95-drag-inside-selected`, `test:v37-next-host` | A16 | 18, 14, 11 (1 skipped), 11, 8, 5, 4, 2 and 1 passed |
| `test:v30-export`, headless, the files of V-71, V-72 and V-174 | A16 | 60 passed. A run of all 133 tests was cut off by a time limit at the 77th. Six blur tests of `v45-effects` failed in it: the software canvas is over their limits, and the base commit fails the same six with the same numbers |
| the suites of tier 2 and 13 headed suites of the areas touched, main PC, Chrome and Edge, at ccc8ef7b | A16 | 854 of 855 passed the first time; one flaky test of `v48-layer-drag` failed, see [the headed run](#headed-run-main-pc) |
| the clipboard tests of `m2` and `m6b`, `test:v122-nested-instances`, `test:v156-layer-commands`, `test:v157-paste-tables`, `test:v104-copy-as`, V160-A6 | A16 | NOT RUN: they use the system clipboard and wait for the user's yes. The reading of copied sections is covered by unit tests |

### Headed run, main PC

Run on 2026-12-31 KST at ccc8ef7bc32b49b31edea18cf77c3792bf8a7a5b, in a fresh clone, with `--trace off`, port 4196 where a suite uses 4194, the geometry WASM copied from the main checkout and the screen locked. The stages of tier 2 ran one by one with tier 2's settings, not through the runner. Another build overlapped the last minute of the GPU stage. The counts are the PC session's report; its logs are not in the repository.

- Tier 2 (Chrome + Edge): gpu 153 (Chrome only), p5 2+2, m1 1+1, m2 5+5, m3 1+1, m4 5+5, m5 5+5, m6a 13+13, m6b 17+17, m6c 50+50 and its typing 4+4, m7 2+2, m8 18+18.
- Other suites: v30-export 133+133 (with `v174-sections`), v37 1+1, v39 14+14, v48 11+12, v84 5+5, v93 4+4, v95 2+2, v121 4+4, v129 6+6, v153 17+17, v155 8+8, v165 11+11, v166 5+5, v169 6+6.
- The one failure: "V48-A04 ends the scope only when a moved node leaves it" in Chrome. After a drop the test opens group G and waits for the row of `b`, which never appears. The whole suite passed when repeated, 24 of 24. That test alone, 24 times in each browser, failed 1 of 48 times on this branch and 5 of 48 on its parent 930bd214, always in the same way, so it is flaky without this change too. The cause is not known: the click may come too soon after the drop and be lost, in the test or in the product. Left for the backlog. (2027-01-02: followed up as V-176, see the [V-48 record](../../plans/viz-v48-layer-drag-contract.md#7-record).)
- NOT RUN: M2-A13, M6b-A13 with real keys and the M6b-A13 test that writes rich text, one each in both browsers. They use the system clipboard.
- The head that merges has had no headed run. After ccc8ef7b it took in main up to 0fa5947 (V-172 U2, V-173, the V-175 contract) without a change by hand to product code; the unit suite covers the combination.

### Readers of a page's children (V174-T1)

Every place in `editor-core` that asks for a page by a node's parent, or reads the children of a page. An **artboard rule** holds for a top frame, whose parent is a ground. A **page-space reader** uses a page child's `frame` as page space and takes a child of a section through `spaceOf` or `boundsOf`, as a child of a frame. The rest only walk or edit the lists of a page.

| Reader | Which | After U1 |
| --- | --- | --- |
| `selectionTarget`, and `targetChain` through it (`hit-test.ts`) | artboard rule | `isGround`, `isTopFrame`'s rule |
| `scopeAbove` (`tree.ts`), which every new scope comes from | artboard rule | `isTopFrame`; never a section |
| `marqueeHits` (`hit-test.ts`), "contained entirely" | artboard rule | for every frame-like candidate, on the page and in a section |
| `marqueeHits`, a page child's own frame | page-space reader | a child of a section by `boundsOf` |
| `snapSet` (`snap.ts`), the children of top frames and the boxes above a moving layer | artboard rule | through sections; a section's box is a candidate |
| `adoptionOwner`, the scope of a removed set (`adopt.ts`) | artboard rule | a section counts as the page |
| `dropAdoption`, the guard of a page child (`adopt.ts`) | artboard rule | unchanged but for a section, which never enters a frame; E5 is U2's |
| `scopeAfterSetRemoval` (`editor.ts`) | artboard rule | a section counts as the page |
| `selectParent` (`editor.ts`) | neither: "has a parent layer" | right as it is: the parent of a section's child is the section |
| `alignNodes`, `distributeNodes` (`arrange.ts`), the exact place of a page child | page-space reader | unchanged |
| `rotateNodes`, the ends of a line, the parent of `createInstance` (`edits.ts`) | page-space reader | unchanged |
| the parent of `insertImages` (`image-commands.ts`) | page-space reader | unchanged |
| the exact path cases (`path-edit.ts`, `paths.ts`) | page-space reader | unchanged |
| the origin of `scaleNodes` (`scale-command.ts`) | page-space reader | unchanged |
| the roots of a copy, `placedIn` (`clipboard.ts`) | page-space reader | unchanged |
| the place of a rule, `writePlace` (`export-css.ts`) | page-space reader | unchanged |
| zoom to fit (`editor.ts`) | list of roots | also what is in a section, which can hang out of its box (D4) |
| the roots of an export (`export.ts`) | list of roots | unchanged; a section is one root |
| hits, the outline scene, the projector, clip and isolation limits, `pageOf`, `childrenOf` (`tree.ts`), `duplicatePage`, `removePage`, the order of a copy and of `outlineStrokes` | walks from the page's children | unchanged; they pass through containers, and a section is one |
| the target page of `moveNodes` (`edits.ts`) | page of a parent | unchanged |
| the tree views of `draft.ts` and `auto-layout.ts` | plumbing | unchanged |

### What differs from the contract

- `ui` needed more than the word of W1: the lists of container types in its fill, stroke and appearance models name the types that take fills and strokes, and its appearance model offers no opacity and no blend mode for a section. Nothing shows it until U3.
- The PNG criterion compares with a real group of a frame without children and the children, because a studio cannot hold the oracle's tree, whose groups need not fit. The unit test compares the export scenes with the oracle itself.
- `booleanNodes` and `combineAsVariants` with a single section answer that they need two layers, which is a check of their own arguments (C4).
- A paste of a section with a frame selected is refused until U2 gives C5's target.
- The order of two refusals: `combineAsVariants` names a section before it finds that the layers are not siblings, where `groupNodes`, `createSymbol` and `booleanNodes` find that first. With a section in the list, `setEffect` with an unknown `kind` and `setStyle` with both `fill` and `fills` name the section. The checks they skip come after checks of the listed layers today, and moving them would change answers for documents without a section.
- K3 lists effects among the keys of `setStyle`, which has no such key: `/style/effects` is refused for every layer, as before.
- Until U2, `flipNodes` and `scaleNodes` take a section, as they take a frame; the keys leave it out. The document stays valid.
- `v174-random.test.ts` also counts how often layers that the commands made lie in a section, to show that the sequences reach sections. `setInstanceTypography` (V-172 U2) joined the sequences with the sync and changed them, so one of the two seeds gave 78 where the guard asked for more than 100; the guard now asks for more than 25. What is checked after each command did not change.

### Review

The independent code review at dd4db3c was READY WITH FOLLOW-UPS, with no blocking finding. It compared layers in sections with the same layers on the page over about 1,500 pointer positions and 14 commands, a section with an open frame over 38 commands on 70 documents, and ran random pointer sessions of 40 steps; none crashed or stored an invalid document. Applied: zoom to fit counts what hangs out of a section; this record names revisions, the headed run and the right reader (`distributeNodes`); tests for a refused binding, the path of K1's refusal and an instance made in a section. The refusal orders, K3's wording and U2's two commands are disclosed above.

A second review looked at the change of zoom to fit and at the clipboard's reading (before the last commit of tests): READY WITH FOLLOW-UPS, no defect in the code. It showed by faults that no test held the page place of a copy out of a section, nor zoom to fit in a section in a section; both are tested now.

## U2 (commands, tool, adoption, resize), cloud, 2027-01-02 KST

Linux container, 4 cores, no GPU, Node 24.22.1. Written on main at fcb24c1, which is the **base** below.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v174-create.test.ts` (`createSection`, wrap, ungroup, the paste target) | A08, A09 (C5) | 13 passed |
| `tests/unit/v174-tools.test.ts`, resizing: the eight handles, three drags through the opposite side, there and back, Shift and Alt, `setFrames`, three nodes with and without a turned one | A10 | passed |
| the same file, drops: 500 random drops on documents without a section against the base's `dropAdoption` (`tests/support/v174-base-adoption.ts`), and the named cases | A11 | passed |
| the same file, the tool, the Mod marquee and the presses in a section | A12, the half of U2 | passed, 41 in the file |
| `tests/unit/v174-commands.test.ts`, now also the four commands and `setFrames` of E7 | A09, A10 | passed |
| `tests/unit/v174-random.test.ts`, with `createSection`, the `section` kind, and sections among what `setFrames` and `ungroupNodes` take | A09, K2 | 2 passed |
| `tests/unit/v94-shortcuts.test.ts`, `tests/unit/v98-command-search.test.ts` | A19 | passed |
| 26 faults put into the engine one at a time | A08 to A12 | 19 made tests fail at once; 6 did not, and tests were added that fail for each; the last (`leavesScope` from the last drop alone) was not run, since a drop from a scope has one new parent |
| `pnpm test:unit`, synced with f1f3660, after the review | A16, A19 | 14,057 passed, 20 skipped |
| `pnpm test:unit`, synced with 7329d5b (V-175 U1) | A16, A19 | 14,196 passed, 23 skipped and 1 failed: a test of V-175 expected the old answer of `dropAdoption` (null, now an empty list); corrected, its file passes |
| `pnpm test:unit`, synced with 635dee4 (V-178 U1) | A16, A19 | 14,247 passed, 23 skipped and 1 failed: in one seed of `v170-shape-radius-random.test.ts`, which the two items' new commands had shifted together, no `moveComponentProperty` was accepted. The helper now draws mostly valid indices for it; the four files that use it pass (78 tests) |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A16, A19 | passed |
| headless on the software renderer, 16 next-host suites: `v37`, `v47`, `v48`, `v53`, `v84`, `v93`, `v94`, `v95`, `v98`, `v104`, `v108`, `v121`, `v129`, `v150`, `v156`, `v157` | A16 | 11 suites passed. 12 tests in `v84`, `v129`, `v150`, `v156` and `v157` failed here and on the base, because the container had no geometry WASM, without which the canvas stays empty. With the WASM built, at 009acd3: these five suites pass whole, 48 tests, and so do the 6 of `m2` |
| the suites of tier 2 and 13 headed suites of the areas touched, main PC, Chrome and Edge, at abe2969; after the sync with V-175 U1 five suites again at 009acd3 | A16 | every test passed but two: one was fixed, one passed in every repeat, see [the headed run of U2](#headed-run-of-u2-main-pc) |
| the clipboard tests of `m2` (one) and `m6b` (two), `test:v122-nested-instances`, `test:v156-layer-commands`, `test:v157-paste-tables`, `test:v104-copy-as`, V160-A6, headed on the main PC | A16 | NOT RUN: they use the system clipboard and wait for the user's yes. `v104`, `v156` and `v157` passed headless in the container |

### Headed run of U2, main PC

Run on 2027-01-02 KST in a fresh install and build. The counts are the PC session's report; its logs are not in the repository. Chrome + Edge.

- At abe2969, tier 2 stage by stage with its settings: gpu 152 of 153 (Chrome only) and 153 of 153 in a repeat, p5 2+2, m1 1+1, m2 4+4 passed and 1+1 failed, m3 1+1, m4 5+5, m5 5+5, m6a 13+13, m6b 17+17, m6c 50+50 and its typing 4+4, m7 2+2, m8 18+18.
- At abe2969, other suites, all passed in the first run: v30-export 133+133, v37 1+1, v39 14+14, v47 2+2, v53 5+5, v84 5+5, v94 6+6, v98 10+10, v108 2+2, v121 4+4, v129 6+6, v150 27+27, v165 11+11.
- At 009acd3, with V-175 U1: v48 12+12, v93 4+4, v95 2+2, v129 6+6, m2 5+5.
- The failure of `m2`: "every default chord reaches the editor" did not press the new Shift+S. The step was added in 009acd3.
- The failure of gpu: "E41-A06 scenes without effects draw identically under effects v0 and v1" in Chrome, once, inside the full stage with other tests beside it. That is 1 failure in 42 runs on this branch (the two runs of the stage, and 40 alone at 009acd3) and none in 40 alone on the base. It is rare, was not reproduced and is not shown to be older than this change. This unit changes no renderer, shader or projector code. The cause is not known.
- The head that merges has had no headed run: after 009acd3 it took in main and documents.

### Readings of the contract (추천안 자동 채택 2027-01-02)

- E7 gives no path for a `setFrames` that turns a section: `/frames/<n>/rotation`.
- E4: the Mod drag becomes a marquee past V-93's threshold of 4 CSS px; a smaller movement is the Mod click, which selects the section.
- E5: a frame that already hangs out of its section and is moved inside it goes to the page, because "stays" holds only for the section that contains its whole box.
- E7: the scale tool has no handles with a section selected, but a press on the section itself moves it, as the scale tool moves any layer.
- C6: a drawn section ends a scope that is open, since no scope can hold one (E1).
- `next-host` shows no rotate cursor beside a selected section: one condition in the hover, because the press there no longer turns anything.
- C5: a section pasted with a scope open goes outside it, and the scope stays open, as `setSelection` leaves it today; the next press on the section ends it.
- A13's menu entries are U3's: until then "Wrap in new section" is in the shortcut list and the command search only, and `v162-words.test.ts` names it as the one menu word that no menu shows.

### Review of U2

The independent code review at 6415b3b was READY WITH FOLLOW-UPS, with no blocking finding. It ran 278 random resizes and 3,000 random pointer steps without a crash, an invalid document or a broken undo. Applied: `docs/host-api.md` said that every frame joins only when wholly inside; a test that holds the variable mode of each root's own target in a paste (the fault it put in makes that test fail); comments on `adoptIntoFrames`, `insertImages` and the empty handles; a rotation that is no number keeps the old answer in `setFrames`; an image inserted over a section, tested. The scope after a paste is a reading above. A second review looked at these changes alone (abe2969): READY WITH FOLLOW-UPS, no blocking finding. Its points changed tests, comments and `docs/host-api.md`, no product logic. For U4's hand check: a frame that hangs out of its section leaves it when it is dragged.

## U3 (layer list, panel, toolbar, menus), cloud, 2027-01-02 KST

Linux container, 4 cores, no GPU, Node 24.22.1, geometry WASM built. Written on main at a95e349, which is the **base** below. Browser suites ran headless on the software renderer.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v174-ui.test.ts`: the row, the drop rule, every enabled item of the menu and entry of the command search run with a section alone and beside other layers, the panel's sections, "each artboard" | A13, A14 | 12 passed |
| `pnpm test:v174-sections`: the browser half of A12, and A13 to A15 | A12 to A15 | 9 passed |
| `pnpm test:v46-topbar` at the new widths | A15 | 23 passed |
| `pnpm test:v146-panel-layout`, unchanged | A14 | 28 passed |
| `pnpm test:v162-theme` | A15, A16 | 114 passed, 8 failed: the eight "Korean fits" panel tests, where the label "W" is 1 px wider than its column in the container's font. The same 8 fail on the base |
| `pnpm check` and `pnpm build` | A16 | passed in CI at 9f0ea1d, synced with main ce17589 |
| other suites: `m8`, `v39`, `v42`, `v47`, `v48`, `v50`, `v62`, `v63`, `v93`, `v94`, `v95`, `v96`, `v97`, `v98`, `v99`, `v102`, `v104`, `v106`, `v108`, `v110`, `v129`, `v145`, `v151`, `v155`, `v156`, `v160`, `v164`, `v165` | A16 | all passed, after three counts in `v62` and `v96` took the new button and menu item |
| headed Chrome and Edge on the main PC, tier 2 and the suites above | A15, A16 | at dd355287: v174-sections 9+9, v46-topbar 23+23, v146-panel-layout 14+14, v162-theme 122+122 (the Korean fits tests pass with the PC's fonts) and v178-table-folders 17+17, 370 of 370 without a repeat. The counts of the other suites, of tier 2 and of the rerun at 9f0ea1d are in [#859](https://github.com/npclown/vector-studio/pull/859). All counts are the PC session's report |
| the clipboard tests of `m2` (one) and `m6b` (two), `v122`, `v156`, `v157`, `v104`, V160-A6, headed on the main PC | A16 | NOT RUN: they use the system clipboard and wait for the user's yes |

### Width of the top bar (V174-P4)

The button is 32 px and its gap 2 px. Widths at which the bar changes, in the container's fonts, by steps of 1 px from 1900 to 620 px:

| | English | Korean |
| --- | --- | --- |
| needed for one row with the name, with the polygon's Sides field | 1692 | 1697 |
| needed for one row without the name, with Sides | 1593 | 1599 |
| wide buttons on their own row wrap below, with Sides | 1123 | 1131 |
| narrow buttons wrap below, with Sides | 1007 | 1015 |
| narrow buttons wrap below, without Sides | 914 | 914 |

The wide breakpoints rose by 40 px, as for the two buttons before (V-110, V-145), from 1700 and 1600 to 1740 and 1640 px. With the old third breakpoint the toolbar would wrap between 1100 and 1130 px with the Sides field, so it moved from 1100 to 1140 px. At 900 px the toolbar now wraps without the Sides field too; before, it did so from about 883 px. `tests/v46-topbar` tests 1920, 1740, 1739, 1640 (one row), 1639, 1600, 1440, 1400, 1370, 1366, 1280, 1140, 1139, 1100, 1099, 1024 (two rows), 930 (wraps with Sides), 900, 768 and 640 px (wraps).

### Height of the menus

At 1280 × 720 the longest canvas menu had 18 items and 616 px in an area of 632 px. A 19th item of 31 px made it scroll, against V117-A03. The items of the studio's right click menus are now 2 px lower (padding 5 px instead of 6), which gives 609 px with 19 items; the longest layer menu went from 625 to 618 px. English and Korean are the same.

### Screenshots

[English](u3/section-en.png), [Korean](u3/section-ko.png), [Korean, dark](u3/section-ko-dark.png) and [the layer list's menu](u3/menu-en.png), headless. The canvas's own drawing is missing in them, because the container's browser does not put it in a screenshot; only the handles show.

### Readings of the contract for U3 (추천안 자동 채택 2027-01-02)

- P1: with a section selected, alone or beside other layers, the menus also disable what C4 refuses: group, frame, mask, create component, auto layout and outline stroke. "Simplify path" and "Flatten" stay, since they take the paths and the booleans and leave the rest.
- P1: the command search disables flip and rotate only when every selected layer is a section, because their keys act on the other layers. What a section always makes fail (group, frame, mask, booleans, outline stroke, auto layout, create component) is disabled there as in the menus.
- P1: the toolbar's Group, Mask and Create component buttons keep their rule, which counts layers; with a section the command refuses and the toolbar shows its code for 4 s, in both languages, as for its other refusals without a sentence.
- P3: the studio's Import section shows too. It is not about the selection and shows always.
- P5: the frames of a hidden section are left out, as a hidden frame is.
- The menus' lower items and the third breakpoint, above.
- The word of a section is 섹션, and "Wrap in new section" is 새 섹션으로 감싸기, beside 프레임으로 감싸기.

### Review of U3

The independent code review at 41df566 was READY WITH FOLLOW-UPS, with no blocking finding. It tried 6,161 drops of layer rows, every enabled menu item for a section paired with every kind of layer, the panel's controls in a browser, and the top bar at every width from 1900 to 620 px. Applied: "Flatten" was disabled in the menus where its command works; the command search offered eight commands that a section always makes fail; the unit test now has a stroked layer, an auto layout frame and the search's entries, and fails for both faults; the dark screenshot was a light one, and a test now opens the dark theme; `docs/host-api.md` names what U3 adds to the public components. For the backlog, older than this item: a row of an instance can be dropped on its own component, which the editor refuses (`editor.symbol-cycle`).

A second review looked at 9d9d566 alone, the product changes made for the first: READY WITH FOLLOW-UPS, no blocking finding. It ran the search's entries on 539 selections: what is now disabled fails in every one with a section, and nothing changes without one. Its points changed documents and tests, no product code.

## U4 (names, artboard list, text colour), cloud, 2027-01-02 KST

Linux container, 4 cores, no GPU, Node 24.22.1, geometry WASM built. Written on main at 8dd6c186. Browser suites ran headless on the software renderer.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v174-studio.test.ts`: names and artboards at any depth in page space, lock and hide, the place of a new artboard, the markup, the text colour | A17 | 6 passed |
| `pnpm test:v174-sections`: four new tests (names in both themes with click, Shift, Mod, rename and the list; a cut, a locked and a hidden name; preset and text colour) and the nine of U3 | A17, A12 to A15 | 13 passed; the four new ones fail against a build of the base |
| `pnpm test:unit` | A16 | 14,548 passed, 23 skipped |
| `pnpm test:v58-rename-pages` | A16 | 6 passed |
| `pnpm test:v162-theme` | A16 | 114 passed, 8 failed: the same eight "Korean fits" tests as on the base (the container's font, see U3) |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A16 | passed |
| headed Chrome and Edge on the main PC, at e6ceef1 | A16, A17 | v174-sections 13+13, v162-theme 122+122, v58-rename-pages 6+6 and v46-topbar 23+23: 328 of 328 without a repeat. The counts of tier 2 are in [#865](https://github.com/npclown/vector-studio/pull/865). All counts are the PC session's report |
| the clipboard tests of `m2` (one) and `m6b` (two), `v122`, `v156`, `v157`, `v104`, V160-A6, headed on the main PC | A16 | NOT RUN: they use the system clipboard and wait for the user's yes |

### Screenshots of U4

[Light](u4/names-ko-light.png) on a light page and [dark](u4/names-ko-dark.png) on the default page, in Korean, headless with the canvas drawn: two sections, a frame in each, the inner section selected.

### Readings of the contract for U4 (추천안 자동 채택 2027-01-02)

- L1: a section inside a hidden section shows no name, and neither does a frame there; its row in the artboard list stays. A frame that is itself hidden keeps its name, as on the page.
- L1: a name inside a locked section selects nothing, as a press on the layer does (V-31). A double click still renames, as on a locked artboard.
- L1: a name has at least 48 px before it is cut, as an artboard's has.
- L2: "the page's frames and sections" of the placement rule are the artboards and the sections at any depth, hidden ones too, as a hidden frame counts today.
- L4: a section whose own fill is too thin to count (a new one is grey at 16 %) lets the layers behind it decide, as a rectangle does. A frame without an opaque fill stops the search among its siblings there, which is unchanged.
- A17: a text in a frame inside a section has the colour it has in the same frame on the page when that frame has an opaque fill. In a frame without one the section's fill decides, so the text still reads.
- The rename box of a section has a name of its own for screen readers, "section name" and 섹션 이름, which W1 does not list.

A text typed over a section lies on the page, not in the section. This is the rule of M6b for frames too, so nothing was changed; it is in section 11 of the contract as a limit and in its backlog.

### Review of U4

The independent code review at 1873fb6 was READY WITH FOLLOW-UPS, with no blocking finding. It ran the new tests on the head and on the base, and the user's hand check step by step. Applied: the base fails all four new tests, not three; the placement test has a frame that hangs out of its section; the overlap of a frame's name and its section's is a limit and a backlog entry; wording here, in the contract, the requirements and two comments. No behaviour changed after the review.
