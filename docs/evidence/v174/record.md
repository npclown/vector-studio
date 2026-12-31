# V-174 record: sections on the canvas

Contract: [V-174](../../plans/viz-v174-sections-contract.md).

## U1 (model, drawing, picking, exports, refusals), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 22.24.0 (the repository asks for 24.22.1; CI runs that one). Written on main at 61158d12 and synced with 930bd21.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v174-model.test.ts` | A01, A02 | 10 passed |
| `tests/unit/v174-scene.test.ts` (200 random documents against the oracle, 18 edits with undo and redo, 25 random documents moved and hidden) | A03 | 29 passed |
| `tests/unit/v174-picking.test.ts` | A04, A05, E1 | 36 passed |
| `tests/unit/v174-readers.test.ts` | A06 | 16 passed |
| `tests/unit/v174-exports.test.ts` | A07 | 10 passed |
| `tests/unit/v174-commands.test.ts` | A09, the half of U1 | 58 passed |
| `tests/unit/v174-random.test.ts` (4,000 random commands on nested sections; after each one the document parses and its drawing is the oracle's) | A09, K2 | 2 passed |
| `tests/v30-export/v174-sections.spec.ts`, headless, page and section at 1x and 2x | A07, PNG | 2 passed, no pixel differs |
| 22 faults put into the engine one at a time | A01 to A09 | 20 make tests fail; one showed a condition of `marqueeHits` that did nothing, now removed; the parser's parent check needs a build of `model` and failed A01 when repeated with one |
| the whole unit suite, 13,882 tests | A16, A19 | 13,860 passed, 20 skipped, 2 failed: the pinned SHA-256 of `p3-b0r-identity` and `v168-baseline` depend on the Node version; both files pass with Node 24.22.1 and fail alike on the base commit with Node 22 |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A16, A19 | passed |
| `/mnt/project-files/v174/a18-old-build.mjs`, this build against main at 61158d12, headless | A18 | passed: the old build names a newer version, offers no discard and leaves the stored text untouched; without the sections the stamp is gone and it opens the file |
| headless suites on the software renderer | A16 | running |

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
| `alignNodes`, `spaceNodes` (`arrange.ts`), the exact place of a page child | page-space reader | unchanged |
| `rotateNodes`, the ends of a line, the parent of `createInstance` (`edits.ts`) | page-space reader | unchanged |
| the parent of `insertImages` (`image-commands.ts`) | page-space reader | unchanged |
| the exact path cases (`path-edit.ts`, `paths.ts`) | page-space reader | unchanged |
| the origin of `scaleNodes` (`scale-command.ts`) | page-space reader | unchanged |
| the roots of a copy, `placedIn` (`clipboard.ts`) | page-space reader | unchanged |
| the place of a rule, `writePlace` (`export-css.ts`) | page-space reader | unchanged |
| zoom to fit (`editor.ts`), the roots of an export (`export.ts`) | list of roots | unchanged; a section is one root |
| hits, the outline scene, the projector, clip and isolation limits, `pageOf`, `childrenOf` (`tree.ts`), `duplicatePage`, `removePage`, the order of a copy and of `outlineStrokes` | walks from the page's children | unchanged; they pass through containers, and a section is one |
| the target page of `moveNodes` (`edits.ts`) | page of a parent | unchanged |
| the tree views of `draft.ts` and `auto-layout.ts` | plumbing | unchanged |

### What differs from the contract

- `ui` needed more than the word of W1: the lists of container types in its fill, stroke and appearance models name the types that take fills and strokes, and its appearance model offers no opacity and no blend mode for a section. Nothing shows it until U3.
- The PNG criterion compares with a real group of a frame without children and the children, because a studio cannot hold the oracle's tree, whose groups need not fit. The unit test compares the export scenes with the oracle itself.
- `booleanNodes` and `combineAsVariants` with a single section answer that they need two layers, which is a check of their own arguments (C4).
- A paste of a section with a frame selected is refused until U2 gives C5's target.
