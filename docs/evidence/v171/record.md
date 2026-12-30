# V-171 record: exposed instances and preferred values

Contract: [V-171](../../plans/viz-v171-exposed-properties-preferred-values-contract.md).

## U1 (format, commands, upkeep), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 24.22.1. Written on V-170 U2 at 9fc49ed9, then moved onto its reviewed head 383698e2, which differs in documents only.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v171-model.test.ts` | A01, A02, A03 | 10 passed |
| `tests/unit/v171-commands.test.ts` | A04 to A07 | 22 passed |
| 13 faults put into the upkeep one at a time (each step of K1 to K4 taken out or loosened) | A06, A07 | tests fail each time; one fault passed at first and got a test (two deleted variants of one set that stays) |
| `tests/unit/v131-shape-random.test.ts` and `tests/unit/v170-shape-radius-random.test.ts`, whose table of all document commands now holds the two new ones | A08 | passed |
| `vitest run`, the whole unit suite in two shards | A08 | 13,627 passed, 20 skipped, 1 failed: `tests/unit/v170-shape-radius.test.ts` named revision 26 as the last one; it now finds its rule by name, and passes |
| `test:v122-nested-instances`, `test:v122-component-properties`, `test:v159-reorder-properties`, `test:v101-component-list`, `test:v37-next-host`, `test:v121-newer-documents`, `test:m8-next-host`, headless on SwiftShader | A08 | 2, 2, 4, 3, 1, 4 and 18 passed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A08 | passed |

The M8 export lists did not change: the commands are members of the exported `Command` union, and both keys are fields of exported types.

### Review

The independent code review at a076540 was READY, with no blocking and no should-fix finding. Its own random run (4 seeds of 250 command sequences on a document with both keys, each result loaded again and compared with a second version of K3) found no violation. Its four nits were applied: the path of a bad list on a text property, a byte comparison of the committed fixtures with their own text, and the two gesture cases written into section 10 of the contract. After it the V-122, V-159 and V-171 unit files, `typecheck` and `lint` passed; the whole unit suite runs in CI.

### Main PC

Headed Chrome and Edge at 61a5b45 (the same files as 695782e, which holds main at b898b62), fresh clone, 2026-12-31 05:49 to 05:55 KST: 68 of 68 passed, with no failure and no repeat.

| Suite | Chrome | Edge |
| --- | --- | --- |
| `test:v122-component-properties` | 2 | 2 |
| `test:v159-reorder-properties` | 4 | 4 |
| `test:v101-component-list` | 3 | 3 |
| `test:v37-next-host` | 1 | 1 |
| `test:v121-newer-documents` | 4 | 4 |
| `test:v124-instance-layout` | 2 | 2 |
| `test:m8-next-host`, with the baseline | 18 | 18 |

Differences from the committed setup: port 4196 (V-37 on 4197, V-121 on 4241), `--trace off`, and the geometry WASM copied from the main checkout (570,676 bytes). The PC was locked.

NOT RUN: `test:v122-nested-instances`, which uses the system clipboard and waits for the user's yes.

### Not covered by a browser

- No browser test runs `setInstanceExposed` or `setPreferredValues`, or opens a document that holds either key. They have unit tests only, until U2 and U3 add the controls.
- The change to `packages/editor-core/src/clipboard.ts` has no headed run. Its rules for the two keys are covered by six unit tests in `v171-commands.test.ts` that copy or paste. The headless run of `test:v122-nested-instances` above copied and pasted in a browser, with a document that holds neither key.

Nothing on screen changes in this unit, so there is no hand check: the controls are U2 and U3.

## U2 (exposing in the panel), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 24.22.1, on main at 83184111.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v171-panel.test.ts` | A09, A10 | 19 passed; one test compares the sections of 400 random documents with a list read from the expansion |
| 8 faults put into `packages/ui/src/nested-layers.ts` one at a time | A10 | the unit file fails each time; one fault passed at first (a deeper section read from the stored component, not from the one shown after a swap) and got a case |
| `test:v171-exposed-preferred`, new, headless on SwiftShader | A09 to A11, A15 | 4 passed: the studio path of A11 with canvas pixels, two undos, a reload and the switch off; the commands of a section against those of the focused layer; no cut legend or row at 239 px in English and in Korean |
| `vitest run`, the whole unit suite | A08 | 13,646 passed, 20 skipped, 0 failed; the case named above was added afterwards, and its file passed again |
| `test:v122-nested-instances`, `test:v122-component-properties`, `test:v159-reorder-properties`, `test:v101-component-list`, `test:v37-next-host`, `test:v121-newer-documents`, `test:m8-next-host`, headless on SwiftShader | A08 | 2, 2, 4, 3, 1, 4 and 18 passed |
| `test:v146-panel-layout`, `test:v62-panel-names`, the same way | A08, A15 | 28 and 6 passed; the base heights are the committed ones, and V-146's control list gained the switch in one selection |
| `test:v162-theme`, the same way | words on screen | 114 passed, 8 failed: "Korean fits" finds the sign W 13 px wide in a box of 12 px with this container's fonts, as the records of V-162, V-165 and V-168 say for main |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A08 | passed |

Screenshots of the new browser test: [the switch](u2-expose-switch.png), [the section on an instance](u2-exposed-section.png).

### Review

The independent code review at e6150267 was READY WITH FOLLOW-UPS, with no blocking finding. Its should-fix finding: below a section named "Icon (2)" a deeper name started with "Icon". The name now starts with that of the section above it, with a test. Its nits: a rare equal accessible name is written into section 10 of the contract, and A09 is named at the browser suite above, which counts one step for a press of the switch. After the change the V-171 and V-162 unit files, the four tests of `test:v171-exposed-preferred`, `lint`, `format:check` and `build` passed; the whole unit suite runs in CI.

The Korean words of the sections were changed from the contract's first text; its section 8 (W1) says why.

### Main PC

Headed Chrome and Edge at 48b68ff5 (the head merged with main at 1705fcfd differs from it in two files under `docs/plans` only), fresh clone, 2026-12-31 06:57 to 07:11 KST: 354 of 354 passed, with no failure and no repeat.

| Suite | Chrome | Edge |
| --- | --- | --- |
| `test:v171-exposed-preferred` | 4 | 4 |
| `test:v146-panel-layout` | 14 | 14 |
| `test:v162-theme`, "Korean fits" among them | 122 | 122 |
| `test:v62-panel-names` | 5 | 5 |
| `test:v122-component-properties` | 2 | 2 |
| `test:v159-reorder-properties` | 4 | 4 |
| `test:v101-component-list` | 3 | 3 |
| `test:v37-next-host` | 1 | 1 |
| `test:v121-newer-documents` | 4 | 4 |
| `test:m8-next-host`, with the baseline | 18 | 18 |

Differences from the committed setup: port 4196 (V-162, V-37 and V-121 on their own ports), `--trace off`, and the geometry WASM copied from the main checkout (570,676 bytes). The PC was locked.

NOT RUN: `test:v122-nested-instances`, which uses the system clipboard and waits for the user's yes.

### Hand check

The steps are in Korean in the project's files (`v171/hand-checks-ko.md`). They were followed once from an empty canvas in the cloud's headless browser. The person's own check is open.

### Noticed, not changed

- With the keyboard focus on a menu (a `select`) of the property panel, Ctrl+Z does nothing. The Component menu of V-101 does the same on main; the toolbar's undo button works.
- At 239 px the sign "W" of Transform is one pixel wider than its box with this container's fonts, and a very long layer name without a space widens a row of the instance's "Layers" list.

## U3 (preferred values in the panel), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 24.22.1, on main at d4338021.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v171-panel.test.ts` | A12, A13 | 25 passed, 6 of them new: the order of the list, the command of a press, where the menu shows, and the options of the value menu in "Properties", an exposed section and "Layer properties", in both languages |
| `test:v171-exposed-preferred`, headless on SwiftShader | A12, A14, A15 | 8 passed, 4 of them new: the studio path of A14 with canvas pixels, a reload and a deleted icon; the list by mouse and by keys, its scroll, the limit of 64 and the menu's return to "None"; no cut legend or row at 239 px in English and in Korean |
| `test:v159-reorder-properties`, the same way | A08, A12 | 5 passed, 1 of them new: a drag of a row with the list open |
| `vitest run`, the whole unit suite | A08 | 13,653 passed, 20 skipped, 0 failed |
| `test:v122-nested-instances`, `test:v122-component-properties`, `test:v101-component-list`, `test:v37-next-host`, `test:v121-newer-documents`, `test:m8-next-host`, the same way | A08 | 2, 2, 3, 1, 4 and 18 passed |
| `test:v146-panel-layout`, `test:v62-panel-names`, the same way | A08, A15 | 28 and 6 passed; the base heights are the committed ones, and V-146's control list gained the menu in one selection |
| `test:v162-theme`, the same way | words on screen | 114 passed, 8 failed: "Korean fits" finds the sign W 13 px wide in a box of 12 px with this container's fonts, as section U2 says for main |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A08 | passed |

Screenshots of the new browser test: [the list on the component](u3-preferred-list.png), [an instance with a preferred icon](u3-preferred-menu.png). The open menu is drawn by the operating system and is on no screenshot; the test reads its groups. The black canvas is the headless browser's screenshot; the test reads the canvas pixels themselves.

A screenshot at 239 px showed a fault that the cut-text check does not see: a long component name squeezed its checkbox to a few pixels. The box now keeps its size, and the test compares the widths. Of the headless suites only `test:v171-exposed-preferred` and `test:v146-panel-layout` ran again right after this one-line change.

After the merge with main at fbeb064 (V-170 U3): the 45 unit files of the panel, the words and components (1,204 tests), `test:v171-exposed-preferred` 8, `test:v146-panel-layout` 28, `test:v62-panel-names` 6 and `test:v159-reorder-properties` 5 passed, and `build`, `typecheck`, `format:check` and `lint` on the changed files. The whole unit suite, `test:v162-theme` and the row of `test:v122-nested-instances` were not run again after it.

### Review

The independent code review at b7da0735 was READY WITH FOLLOW-UPS, with no blocking finding. Applied: a dated pointer in the V-159 contract; a new browser test (A13) that chooses from both groups in an exposed section and in "Layer properties", and reads the label of a component of another page; the wording of this record and of two test comments. V-146's control list holds the menu and not the boxes, since no listed selection opens the list. Afterwards `test:v171-exposed-preferred` (9) and `test:v159-reorder-properties` (5) passed.

### Hand check

The steps are in Korean in the project's files (`v171/hand-checks-preferred-ko.md`, A16). They were followed once from an empty canvas in the cloud's headless browser, except opening the menu itself, which that browser does not draw. The person's own check is open.

### Main PC

Headed Chrome and Edge at 947bfaa9 (this unit with main at e8770460, V-172 U1; the head merged with main at 61158d12 differs from it under `docs` only), fresh clone, 2026-12-31 08:29 to 08:45 KST: 366 of 366 passed, with no failure and no repeat.

| Suite | Chrome | Edge |
| --- | --- | --- |
| `test:v171-exposed-preferred` | 9 | 9 |
| `test:v159-reorder-properties` | 5 | 5 |
| `test:v146-panel-layout` | 14 | 14 |
| `test:v162-theme`, "Korean fits" among them | 122 | 122 |
| `test:v62-panel-names` | 5 | 5 |
| `test:v122-component-properties` | 2 | 2 |
| `test:v101-component-list` | 3 | 3 |
| `test:v37-next-host` | 1 | 1 |
| `test:v121-newer-documents` | 4 | 4 |
| `test:m8-next-host`, with the baseline | 18 | 18 |

Differences from the committed setup: port 4196 (V-162, V-37 and V-121 on their own ports), `--trace off`, and the geometry WASM copied from the main checkout (570,676 bytes). The PC was locked.

NOT RUN: `test:v122-nested-instances`, which uses the system clipboard and waits for the user's yes.
