# V-175 record: lines, groups and component instances in boolean shapes

Contract: [V-175](../../plans/viz-v175-boolean-sources-contract.md).

## U1 (lines and groups in the model, the drawing and the commands), cloud, 2027-01-02 KST

Linux container, 4 cores, no GPU, Node 24.22.1. Written on main at fcb24c1.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v175-boolean-model.test.ts` | A01, A04 | 17 passed |
| `tests/unit/v175-boolean-region.test.ts` (the fixtures and 2,000 random source sets with lines and groups against an oracle of the test's own; counters) | A02, A03 | passed |
| `tests/unit/v175-boolean-hits.test.ts` | A05 | passed |
| `tests/unit/v175-boolean-commands.test.ts` (2,000 random commands on documents that start with lines and groups in booleans) | A06, A07 | 68 passed |
| `tests/unit/v175-boolean-export.test.ts` (drawing, SVG and PDF against the equal path, copy and paste, 400 drag updates; `booleanState`) | A02, A03, A08 | 11 passed |
| `tests/unit/v175-boolean-words.test.ts` | A11, the sentence | 1 passed |
| [Timings T7 to T9](u1-region-cost.md) | A09 | 1.33, 1.61 and 4.39 ms at most; bounds 3, 10 and 20 ms |
| `tests/unit/v175-boolean-base.test.ts` against digests that the same test wrote in a worktree of fcb24c1: result keys, results, drawing, SVG and bytes of V-129's page, 300 random sets, 444 creations, every flatten | A10 | 1 passed in both |
| The reader of fcb24c1, built and run: a pasted fragment with a line, and one with a group, in a boolean; the fixture page with and without its revision | A07 (S4), S3 | refused at `/nodes/solid/children/1` and `/nodes/groupUnion/children/1` (`document.invalid-field`); `document.newer-version`; `document.invalid-field` |
| `pnpm test:unit`, before the changes after the review | A10, A16 | 14,115 of 14,149 passed, 23 skipped, 11 failed: the lists named under "Earlier tests changed"; after their update those 10 files and all files of V-129, V-162 and V-175 passed (1,008, 9 skipped). `v135-paint-sets` passed unchanged. CI runs the whole suite at every head |
| `format:check`, `lint`, `typecheck`, `check:boundaries` | A16 | passed |
| Each rule taken out of the code alone | A16 | see [below](#each-rule-taken-out) |
| The headed suites of A15 and `test:v30-export`, main PC, Chrome and Edge | A08, A15 | 402 passed, 2 skipped, none failed or repeated, see [the headed run](#headed-run-main-pc) |
| The clipboard tests of `m2` and `m6b`, `test:v122-nested-instances`, `test:v156-layer-commands`, `test:v157-paste-tables`, `test:v104-copy-as`, V160-A6 | none of U1 | NOT RUN: they use the system clipboard and wait for the user's yes |

### Headed run, main PC

2027-01-02 KST, fresh clone and build, port 4196, `--trace off`, the geometry WASM of the main checkout. The counts (Chrome + Edge) are the PC session's report; its logs are not in the repository.

- At 6a2bcf37: v129-editable-booleans 6+6, e41-next-host 8+8, m8-next-host 18+18, v93-select-inner 4+4, v96-layer-search-menu 9+9, v48-layer-drag 12+12, v75-outline-simplify 5+5, v168-arrowheads 6+6 (1+1 skipped: the screenshot test that needs `V168_SHOTS`), v30-export 133+133.
- At 62fb317d, which changes how a gradient is re-mapped for a flat boolean: v129 6+6, e41 8+8, v96 9+9. The other suites were not run again there. After it only tests and documents changed.

### Choices and differences from the contract

- `packages/ui/src/index.ts` also changes, which U1's file list does not name: `ui` re-exports every export of `react` (M8-T2), so `canCombine` is there too.
- `adopt.ts`, `editor.ts`, `outline-scene.ts` and `export-css.ts` are in U1's file list and needed no change: they take the place of a new or dropped node from `outsideBooleans`, and a boolean's shape from its result.
- "Select same" leaves out nodes in a boolean already, at any depth, since its walk stops at a boolean. Its file is U2's.
- `custom` nodes in `canCombine` count as having an outline (L1); the command decides.
- A boolean whose sources were flat when a gesture began, and only it, now keeps its gradient on the box it had at the gesture's start, as every other node does in a gesture. Before, the gradient followed the fitted outline until the gesture ended.
- A10 asks for the base's key function as a test helper. Instead the test compares digests that the same test wrote at the base commit, which cover the results and the drawing too.
- The gradient of a level path keeps its stored matrix when the path is the bottom input (E41, A10), and its page pixels when it lies in a group (P1's rule for a side of 0). The same holds for a flat boolean at the bottom: of V-129's types alone it keeps the matrix, with a line or a group in it the page pixels.
- No test shows that of two sources without a result the first in paint order names the state: no source that fails for certain with `failed` is known.
- `tests/fixtures/v175/page.json` holds no instances in a boolean and none of U3's components.

### Callers of the old `isSource`, and tests of a parent's type (N1)

| Place | After U1 |
| --- | --- |
| `clipDepthViolation`, `isolationCount` (`tree.ts`) | `inBoolean` |
| `childIsolationCount`, `isolationViolators` (`tree.ts`) | `inBoolean` added; they relied on the parent alone |
| `outsideBooleans` (`tree.ts`) | passes every ancestor in a boolean |
| `simplifyPath`'s targets (`simplify-command.ts`), `outlineTargets` (`outline-command.ts`) | `inBoolean` |
| the report of images the renderer cannot draw (`noteImages`, `projector.ts`) | `inBoolean` |
| the participants of auto layout | no change: a layout places a frame's own children, and a boolean is one of them |
| the walk of selection colours (`selection-colors.ts`) | stops at a group in a boolean too |
| `structural` (`edit-support.ts`), `createNode` and `moveNodes` (`edits.ts`), `pasteReplace` (`clipboard.ts`) | `holdsSources` and `unfitSource`, the whole subtree |
| `hitsAt` (`hit-test.ts`), `sourceAt` (`tools.ts`) | go through groups |
| `visual-bounds.ts`, `content-box.ts`, `outline-scene.ts`, `export-css.ts`, `boolean-path.ts`, `flatten-command.ts`, `editor.ts` (`booleanState`, the key actions), `image-crop.ts`, `setNodeProps` | ask whether the node itself is a boolean; right as they are |

### Earlier tests changed (A10)

- New expectation, since U1 lifts the refusal or changes the sentence: `e41-u3-boolean-command` (the unsupported types are now a frame and a group that holds one), `e41-u3b-boolean-ui` and `v129-boolean-ui` (the sentence), `v129-boolean-commands` ("refuses what E41 refuses": its group holds a frame), `v129-boolean-node` (S1 with a frame, a mask group and a text; E5 with a frame).
- Lists that name every export: `m8-u1-editor-core-api`, `m8-u2-react-api`, `m8-u6-host-api` (`canCombine`).
- Lists of fixtures older than a revision, which now leave out `v175`: `v125-layout-components`, `v129-boolean-node`, `v131-shape-model`, `v133-gradient-kinds`, `v134-image-adjust`, `v138-aliases`, `v138-modes`, and the helper `v168-baseline`.

### Each rule taken out

70 faults were put into the code of sections 3 to 7 one at a time, each in a copy of the repository, and the tests of V-175, V-129 and E41 were run against it. 67 make a test fail. The runs went along with the last changes, so they are of several revisions; the faults in what changed were put in again. Four gaps found on the way got tests (the isolation levels inside a boolean, the dashes of a stroke without a width, a custom node without an outline as donor and in `canCombine`), and so did two from the reviews (a flat result, a flat boolean as donor). The three that no test shows make no difference to see:

- `union` computing the union of a single clean shape instead of keeping it: the same area, with contours that can differ in rounding, and one engine call more.
- `sourceAt` stopping at the first hit instead of looking for one in the boolean: the topmost hit at a double-click that enters a boolean is in it.
- `booleanContainer` keeping the paint bindings of a line donor: a line has no `fill` binding, and the draft drops `stroke` and `strokeWidth` from a node without a stroke.

## U2 (buttons, menus, command search, panel and layer list), cloud, 2027-01-02 KST

Linux container, 4 cores, no GPU, Node 24.22.1, geometry WASM built. Written on main at 8dd6c186. Browser suites ran headless on the software renderer.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v175-boolean-ui.test.ts`: what is offered for 13 selections by the toolbar, both menus, the command search and the panel; the rules of L2 beside the commands' own answers; drops of 15 sets of layers on six places up to three levels deep beside `moveNodes` | A11 | 13 passed |
| `pnpm test:v175-boolean-sources` | A12 | 2 passed headless; 2 of 2 in headed Chrome and 2 of 2 in headed Edge |
| The headed suites of A15, main PC, Chrome and Edge | A12, A15 | 446 passed, 2 skipped, none failed or repeated, see [the headed run](#headed-run-of-u2-main-pc) |
| `pnpm test:unit`, whole, before the changes after the review; CI runs it at every head | A10, A16 | 14,550 of 14,576 passed, 23 skipped, 3 failed: `e41-u3b-boolean-ui`, whose expectation this unit changes, a wrong fixture of the new test, and the 5 s limit of one case of `m7-u2-expansion` under the load of a browser suite beside it. All three files passed afterwards. `v135-paint-sets` passed unchanged |
| `lint`, `typecheck`, `check:boundaries`, `format:check` | A16 | passed |
| 16 faults put into the rules of L1 to L3 one at a time | A16 | each makes a test fail. The `disabled` attribute of the panel's "Detach instance" button has no test, since no document can show it before U3 |
| The clipboard tests of `m2` and `m6b`, `v122`, `v156`, `v157`, `v104`, V160-A6 | none of U2 | NOT RUN: they use the system clipboard and wait for the user's yes |
| `v129-editable-booleans` 6, `e41-next-host` 8, `v96-layer-search-menu` 9, `v48-layer-drag` 11 (1 skipped), `v93-select-inner` 4, `v75-outline-simplify` 5, `v168-arrowheads` 6 (1 skipped), `v98-command-search` 11, `v106-command-search-studio` 6, `v174-sections` 9, `v62-panel-names` 6, `v94-shortcuts` 6, `v146-panel-layout` 28, `m8-next-host` 18, before the changes after the review | A15 | all passed, headless |
| `v162-theme`, as above | A15 | 114 passed, 8 failed: the eight "Korean fits" panel tests that fail on main too in the container's font (V-174 record) |

### Headed run of U2, main PC

2027-01-02, 19:41 to 19:53 KST, at 60a2a82d, fresh install and build, headed Chrome and Edge. 448 tests: 446 passed, 2 skipped, none failed, none repeated. None of these suites uses the system clipboard. Later commits of the pull request change documents only, or bring in `main`.

| Suite | Chrome | Edge |
| --- | --- | --- |
| `v175-boolean-sources` | 2 | 2 |
| `v129-editable-booleans` | 6 | 6 |
| `e41-next-host` | 8 | 8 |
| `m8-next-host`, with `M8_N3_BASELINE` | 18 | 18 |
| `v93-select-inner` | 4 | 4 |
| `v96-layer-search-menu` | 9 | 9 |
| `v48-layer-drag` | 12 | 12 |
| `v75-outline-simplify` | 5 | 5 |
| `v168-arrowheads` | 6, 1 skipped | 6, 1 skipped |
| `v98-command-search` | 11 | 11 |
| `v106-command-search-studio` | 6 | 6 |
| `v146-panel-layout` | 14 | 14 |
| `v162-theme` | 122 | 122 |

The skipped test of `v168-arrowheads` only takes screenshots and needs `V168_SHOTS`.

### Choices and differences from the contract (추천안 자동 채택 2027-01-02)

- L3 needed a second exported predicate, `canLieInBoolean`. The contract was amended and that amendment reviewed before the code (its section 15).
- The command search greys the operation that one selected boolean already has, as the menus do. Before, the four entries were enabled for every selection.
- The command search still lists "Outline stroke" as enabled for any selection; L2 takes it out of the menus and the panel (V75-U1).
- "Detach instance" is greyed for an instance in a boolean in all four places. No document can hold one until U3, so the test gives the models a document that the reader refuses.
- `select-same-model.ts` and `layer-model.ts` needed no change: the walk of "Select same" stops at a boolean, and the rows of a group in a boolean come from the tree.
- `editActions` and `symbolActions` take whether a selected layer is in a boolean as an optional input, so their earlier tests stand unchanged.
- Earlier tests changed (A10): `e41-u3b-boolean-ui` (a rectangle with a line now qualifies, one with a frame does not), and the lists of every export in `m8-u1-editor-core-api`, `m8-u2-react-api` and `m8-u6-host-api`.
- The longest menu does not grow: the operations stand in the "Path" submenu (V-117).
- The toolbar asks `booleanTarget` at each change of the editor's state. The first version built every outline to ask; now the rule reads types alone, and a group is walked through once for a document and a selection, so a pan costs nothing. Medians in the container for a new document each time: 5,000 rectangles 2.0 ms, 500 paths of 2,000 coordinates 0.1 ms (22 ms before), two groups of 10,000 shapes 5.6 ms. It is no benchmark record.

### Screenshots

[A line subtracted from a rectangle and made thicker](u2/line.png), [the menu for a rectangle and a group](u2/menu.png), and [the menu for two circles in the group in the boolean](u2/inside.png), headless. The container's browser draws the page background black or leaves the drawing out in some of them.

### Hand check

Every step from an empty canvas with the Korean words on screen, as attached to the project ("hand-checks-ko.md" of V-175). Its steps were walked through once in the Korean studio, headless, with a script; the texts of the steps themselves are not tested.

### Review of U2

The independent code review at cb96b65 was READY WITH FOLLOW-UPS, with no blocking finding. It compared the menu, the command search and the editor's answer for every layer and pair of layers of a document with nested booleans, and ran every drop that about 760,000 positions in the layer list offer. Applied: the cost of `booleanTarget` above; "Remove auto layout" was greyed in the menus for an auto layout frame selected beside a layer in a boolean, which the command takes; two clearer steps in the hand check. Left: a test of the panel's greyed "Detach instance", which U3 can write.

A second review looked at 180c7f1 alone, the product changes made for the first: READY, no finding in the code.
