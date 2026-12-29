# V-154 record: find and replace text

Contract: [V-154](../../plans/viz-v154-find-replace-text-contract.md).

## Cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, headless Chromium with SwiftShader for WebGPU, base main 308b8a2e.

| Check | Criterion | Result |
| --- | --- | --- |
| `v154-find-replace.test.ts` (22) | A01 to A05 | passed; A02's comparison with one command for each match ran over random documents with a fixed seed and more than 300 replacements |
| `vitest run`, the whole unit suite | A07 | 11,674 passed, 20 skipped, 7 failed in 4 files: the fixed lists of default chords, public exports and command names did not have the new entries. With them added those 4 files pass (320); the whole suite was not run again here, CI runs it |
| `test:v154-find-replace` (16) | A06 | passed, at the first run apart from mistakes in the test's own reading of the viewport and of a menu option |
| `test:m2-next-host`, `test:m6b-next-host`, `test:m8-next-host` | A07 | 6, 19 and 18 passed |
| `test:v57-canvas-focus`, `test:v94-shortcuts`, `test:v96-layer-search-menu`, `test:v98-command-search`, `test:v106-command-search-studio` | A07 | 21, 6, 9, 10 and 6 passed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A07 | passed |

[The panel in the studio](find-replace.png), with the first of three matches shown: from a script that went once through the steps of the user's hand check with mouse and keys, and is not kept (three texts typed after "New file", find, Match case, Replace, Replace all, `Ctrl+Z` twice, Escape). Each step gave what the hand check says.

Found on the way and left alone: `setText` with an empty `text` and a `style`, on a text of several pieces that has a paragraph list, is refused with `document.invalid-field` at `/paragraphs`, on main too. The comparison of A02 gives no style there. `replaceText` does not go that way.

## Review of the code, 2026-12-29 KST

Independent reviewer at 558498f5: READY WITH FOLLOW-UPS, no blocking finding. All applied, but for one that became a limit in section 7 of the contract (a pass over words that a replacement joins to a new match).

- The panel read `Ctrl+Z` and `Ctrl+F` by the place of the key. On a German keyboard `Ctrl+Y` took a replacement back and `Ctrl+Z` did not. It now reads a key as the editor does; a unit test compares both over 13 keys.
- "Replaced 1 match" came back after an undo and a redo, stayed after a press on a disabled "Next match", and counted a pasted tab that changes nothing. `Ctrl+F` during a composition in the panel reached the browser.
- Tests that could not fail: a locked first match, both buttons disabled with only locked matches left, the normalization of `with`, simple case folding (`ẞ`), a self-sizing text followed by a fixed one without a text layout, and a named match that a variable blocks. All are covered now. The check that a property is a text one has a test too; the one that a stored key names a text layer can still be weakened without a failing test.
- The track row and M6b section 5.1.

After these changes `v154-find-replace.test.ts` (26), `test:v154-find-replace` (18, two new), `format:check`, `lint`, `typecheck` and `pnpm build` passed in the cloud. The other suites did not run again there, since the changes are inside the new panel; CI runs the unit suite.

## Main PC, headed, 2026-12-29 12:06 to 12:16 KST

At 720157e3 (main 8e561790 merged in), a fresh clone, reported by the session that ran it: 220 of 226 passed. Port 4196, 4 workers, `--trace off`, the PC on the Windows lock screen.

Each browser, Chrome and Edge alike: `v154-find-replace` 18 of 18, `m2-next-host` 5 of 6, `m6b-next-host` 17 of 19, `m8-next-host` 18, `v57-canvas-focus` 21, `v94-shortcuts` 6, `v96-layer-search-menu` 9, `v98-command-search` 10, `v106-command-search-studio` 6.

Three tests failed in both browsers, on both tries, each where it reads or pastes from the system clipboard, which was empty or gave nothing. They passed headless in the cloud, and this change does not touch clipboard code:

- `m2-next-host`: "M2-A13: copy, cut and paste through the system clipboard, also in a second tab";
- `m6b-next-host`: "M6b-A13: real keys follow rules 1 to 6, Tab keeps focus, the clipboard chords run";
- `m6b-next-host`: "M6b-A13: a DOM paste of text/plain with HTML reads the plain text, in and outside edit mode".

**Owed:** these three headed at main on the unlocked PC. Until then A07 is not fully met; A06 is met.

After that run main 2fb93ce9 (V-153 U1) was merged in. It added code beside this one's in `editor.ts` and `types.ts` and in three lists; both sides were kept. In the cloud the unit files of V-153 and V-154 and the lists of exports, chords and commands (433 tests), `test:v154-find-replace` (18), `format:check`, `lint`, `typecheck` and `pnpm build` passed after it. The headed run was not repeated.

## CI

At bb301c53 one unit test failed, "createMessageScheduler runs posted tasks in order on a MessageChannel message" of `m6b-u7-text-host.test.ts`, which this item does not touch; the other 11,782 passed. It gave the messages a fixed 20 ms. On a busy event loop the timer can fire first: a script outside the repository saw it 1 time in 200 with a busy loop and never in an idle one. The test now waits for the tasks and checks their order as before.
