# V-106 record: studio commands in the command search

Contract: [V-106](../../plans/viz-v106-command-search-studio-contract.md).

## Cloud, 2026-12-25

Linux container, no GPU: Node 22.24.0 (the repository pins 24.22.1, which CI runs), Chromium from Playwright (headless), SwiftShader for WebGPU. The change is based on main at 8645816a (V-102).

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run tests/unit/v106-command-search-studio.test.ts` | A01 to A03 | 10 passed |
| `pnpm test:unit`, whole suite | A05 | 8412 passed, 1 failed: `p3-b0r-identity`, which fails under Node 22 without this change too |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm build` | A05 | passed |
| `pnpm test:v106-command-search-studio` | A04 | 6 passed |
| `pnpm test:v98-command-search` | A04 | 10 passed, the spec unchanged |
| v102, v51, v66, v94 and m8 browser suites | A05 | 2, 6, 13, 6 and 18 passed |

Two expectations of the V-98 unit test changed with the list: a search for "text" and for "component" now also finds "Select same text properties" and "Select same component".

Picture from the run, looked at: [New file found](command-search-studio.png).

## Main PC

Headed Chrome and Edge on the main PC, 2026-12-25 05:04:43 to 05:08:50 KST, at 462d34c4 (this change merged with main at 3b93a652): 110 of 110 passed in one round with no repeats. Each browser: `test:v106-command-search-studio` 6, `test:v98-command-search` 10, `test:v102-select-same` 2, `test:v51-new-document` 6, `test:v66-stored-files` 13, `test:m8-next-host` 18. The WASM file was served with status 200 (570,676 bytes). No real user input was sent during the run.

That run was before the last sync. The merge of main at 4ff36070 (V-103 and V-104) after it had conflicts in `package.json`, `command-search-model.ts` and `command-search.tsx`, where V-104 added its Copy as entries and a `copyAsPng` parameter beside this change's; both sides were kept, with the host's commands as the fourth parameter of `commandEntries` after `copyAsPng`. It was checked in the cloud (format, lint, typecheck, boundaries, build; unit 8454 passed with the one Node 22 failure named above; headless v106 6, v98 10, v104 3, v102 2) and by CI, not by a second headed run.

## Not run

- A real file picker chosen by hand and a real download kept by the browser: NOT RUN beyond Playwright's file chooser and download events.
- A Mac, a real input method and a screen reader: NOT RUN, none available.

## Reviews

- r1 (`reviewer`, 2026-12-25, at 3d895236, contract and code together): READY WITH FOLLOW-UPS, no blocking finding. Five should-fix: an entry read as disabled stays greyed after its control is enabled again, which the contract did not say (now a limit); "without the prop the list is as before" was false with the new Select same entries, and its test compared a call with itself (reworded, test replaced); the blank-document step of the browser test asserted no effect (it now checks that the view goes back); untested parts of U3 and U4 (the focus after the file list is now tested; the leave question and the order of `onRun` are stated as not tested); the V-102 contract still named the search entry as not built (noted there). Eight nits on wording, a comment's place and a constant, taken; one of them, that the joint review of contract and code is a deviation `AGENTS.md` does not provide for, stays as the contract states it. The reviewer also tried by hand: a held Enter on New file and Add page acts once; the list costs about 6 ms at 1,000 layers and 39 ms at 10,000 with one layer selected (a rough timing, no benchmark record).
- After r1 the static checks, the build, the unit files of v106, v98, v102 and the two export lists (140 passed) and the v106, v98 and v102 browser suites (6, 10 and 2 passed) were run again.
