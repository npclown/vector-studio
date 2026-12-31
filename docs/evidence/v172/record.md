# V-172 record: the text style of a text inside an instance

Contract: [V-172](../../plans/viz-v172-instance-text-style-overrides-contract.md).

## U1 (format, expansion, upkeep), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 24.22.1. Written on main at 1705fcfd.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v172-model.test.ts` | A01, A02 | 10 passed |
| `tests/unit/v172-expansion.test.ts` | A03, A04, A05 | 13 passed |
| `tests/unit/v172-readers.test.ts` | A06 | 7 passed |
| `tests/unit/v172-upkeep.test.ts` | A15 | 10 passed |
| 8 faults put into the engine one at a time (the merge of two records, the px line height, the style under an outer record, the font size binding, a run's letter spacing, what an override needs, the measuring rule, the pass of K5) | A03 to A06, A15 | tests fail each time |
| `vitest run`, the whole unit suite in six shards | A09 | 13,664 passed, 20 skipped, 3 failed: `tests/unit/m8-u3-ui-api.test.ts` compares the exports of `ui` with those of `react`, and `ui` lacked the new ones; with them it passes |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A09 | passed |
| `test:v37-next-host`, `test:v122-nested-instances`, `test:v122-component-properties`, `test:v124-instance-layout`, `test:v39-styles`, `test:v121-newer-documents`, `test:m8-next-host`, headless on SwiftShader with the geometry kernel built | A09 | 1, 2, 2, 2, 14, 4 and 18 passed |

What differs from the contract:

- `packages/ui/src/index.ts` changed after all, by three lines: the M8 rule that `ui` re-exports all of `react` needs the new type there. The helper `layerTypography` and its answer's type are in the same lists, so U3 finds them where the panel imports from. No other file of `ui` changed.
- `exportCss` writes the box of an instance and nothing of its content, so its text style comment can only be seen on a detached text. A06 checks it there, and the rest of the instance's CSS against the oracle.
- The oracle under `tests/support/v172-typography.ts` does not rewrite a component for a variable mode. A04 and the last case of A06 are checked by stated sizes and boxes, the box against that of the same document without the record.

A first headless run of `test:v122-component-properties` failed both tests because the container had no geometry kernel, so the canvas drew nothing. With `pnpm build:kernel` it passed.

### Review

The independent code review at cae0a25a was READY WITH FOLLOW-UPS, with no blocking finding. It ran 250 random sequences of 14 commands on nested, hugging auto-layout components with records, and loaded the document again and compared the expansion with a fresh one after every step; 300 pastes between documents; and 60 seeded layouts against the oracle. None failed. All three should-fix findings were applied: this record now holds the browser results, `updateTextStyle` and `removeTextStyle` are tested with a style that texts and records share, and the runs of the test documents have a strikethrough, a letter case and a link. The two faults it had put in without a test failing now fail one or more. Three nits were applied (an exact assertion for a detached paste, the wording about the oracle, a sentence in the host API). Two are for U2: the type of `setInstanceOverride` still accepts `typography`, which the command refuses (section 5), and A08 should cover the styles of detached texts (K4). After it the four V-172 files, `lint` of the changed files and `typecheck` passed; only tests and documents changed.

### Main PC

Headed Chrome and Edge at 46972ff7 (synced with main at d433802), fresh clone, 2026-12-31 07:47 to 07:55 KST: 90 of 90 passed, with no failure and no repeat. The later sync with fbeb0643 brought files of `ui` only.

| Suite | Chrome | Edge |
| --- | --- | --- |
| `test:v37-next-host` | 1 | 1 |
| `test:v122-component-properties` | 2 | 2 |
| `test:v124-instance-layout` | 2 | 2 |
| `test:v39-styles` | 14 | 14 |
| `test:v121-newer-documents` | 4 | 4 |
| `test:v171-exposed-preferred` | 4 | 4 |
| `test:m8-next-host`, with the baseline | 18 | 18 |

Differences from the committed setup: port 4196 (V-37 and V-121 on their own ports), `--trace off`, and the geometry WASM copied from the main checkout (570,676 bytes). The PC was locked.

NOT RUN: `test:v122-nested-instances`, which uses the system clipboard and waits for the user's yes.

### Not covered by a browser

No browser test opens a document that holds the key; U3 adds the controls and their spec. Nothing on screen changes in this unit, so there is no hand check.

## U2 (command, carrying, paste), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 24.24.0 where not said otherwise. Written on main at e8770460, synced with 930bd214.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v172-command.test.ts` | A05, A07 | 43 passed |
| `tests/unit/v172-carry.test.ts` | A08 | 56 passed |
| 12 faults put into the engine one at a time (among them the styles listed as used, as unnamed and as chosen, those of detached copies, the renaming, the words in place, the record in `setInstanceOverride`, the px line height, a style beside other keys, the letter spacing, a path key that names nothing) | A07, A08 | tests fail each time, one of them after its test was rewritten |
| `vitest run`, the whole unit suite at 1a917123, Node 22 | A09 | 13,757 passed, 20 skipped, 2 failed: `p3-b0r-identity` and `v168-baseline` compare hashes that differ under Node 22.24 on the unchanged base too; both pass under Node 24 |
| `vitest run`, the whole unit suite in two shards at 7d939620, after the merge of 930bd214 | A09 | 13,792 passed, 20 skipped |
| `vitest run`, the whole unit suite in two shards on the code of da400a76 with the tests of f353827c | A08, A09 | 13,799 passed, 20 skipped, 1 failed: a new test of `v172-carry` that was still being written; finished, the file passes with 56 |
| `prettier --check .`, `lint`, `tsc --build`, `check:boundaries`, `build` at da400a76 | A09 | passed |
| `test:v37-next-host`, `test:v122-nested-instances`, `test:v122-component-properties`, `test:v124-instance-layout`, `test:v39-styles`, `test:v121-newer-documents`, `test:m8-next-host`, `test:v157-paste-tables` at da400a76, headless on SwiftShader with the geometry kernel built | A09 | 1, 2, 2, 2, 14, 4, 18 and 3 passed |

What differs from the contract is in its section 12: a paste into a document with a full table of text styles is refused, and a paste compares every override it carries with what the place shows.

Four limits of the carry of V-122, unchanged from before for every field of an override and so for a record, are in section 12 of the contract, and tests in `v172-carry.test.ts` pin them.

### Review

The code review at 1a917123 was READY WITH FOLLOW-UPS, with no blocking finding. It ran 160 random sequences of 30 commands without a failure. Its first finding was that a paste compared a carried record with the stored font size and not with that of the variable mode of the place. The answers to it were reviewed one by one, each time with random pastes against main, and five were NOT READY:

| Reviewed | Blocking finding | Closed by |
| --- | --- | --- |
| 68d32017 | compared with the variables as they were copied | 4c4635b8 |
| 4c4635b8 | a copied component keeps its old value when the variable changed | afff6b91 |
| afff6b91 | an inner component both copied and held by a linked one | 58e36baf |
| 58e36baf | two missing components, one shown in the other | 3590f364 |
| 3590f364 | a component that stays, inside a missing one | da400a76 |

The review at da400a76, with about 14,000 random runs, found that last case closed, no crash, no invalid document and no opacity, visibility or own words lost that main keeps. It found the limits (a) and (b), in which a record goes as main already lets an opacity go. It called this NOT READY by the definition it had been given (no record may be lost at all), and READY WITH FOLLOW-UPS if a record may go where the other fields go. The first sentence of K1 allows the latter, so the limits were written into section 12 and pinned by a test.

A last review of the whole unit at 388e211c found no code defect that needs a change, and an opacity and a record lost or kept together in every case that its 25,000 random seeds gave to compare (about 4,500, estimated; without variable modes, own words, bound styles, other documents and detached copies). It was NOT READY for the text alone: K1's sentence about a paste contradicted the limits, and two more of them, (c) and (d), were missing from the contract. K1 now names the exception, section 12 lists all four, and (c) and (d) have a test each. The same reviewer read those changes at f353827c and gave the verdict for the unit: READY WITH FOLLOW-UPS. The follow-ups are wording, applied, the whole unit suite and the headed runs in the tables here, and an item of its own for the repair of the four limits, which the coordinator keeps in the backlog.

### Main PC

Headed Chrome and Edge at 388e211c (the later commits changed tests and documents only, before the sync with main), fresh clone, 2026-12-31 10:57 to 11:04 KST: 86 of 86 passed, with no failure and no repeat.

| Suite | Chrome | Edge |
| --- | --- | --- |
| `test:v37-next-host` | 1 | 1 |
| `test:v122-component-properties` | 2 | 2 |
| `test:v124-instance-layout` | 2 | 2 |
| `test:v39-styles` | 14 | 14 |
| `test:v121-newer-documents` | 4 | 4 |
| `test:m8-next-host`, with the baseline | 18 | 18 |
| `test:v157-paste-tables`, without its system clipboard test | 2 | 2 |

Differences from the committed setup: port 4196 (V-37 and V-121 on their own ports), `--trace off`, and the geometry WASM copied from the main checkout (570,676 bytes). The PC was locked.

NOT RUN, since they use the system clipboard and wait for the user's yes: `test:v122-nested-instances`, and "Ctrl+C and Ctrl+V take the styles and variables to another tab" of `test:v157-paste-tables`.
