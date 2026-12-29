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

Headed Chrome and Edge on the main PC: NOT RUN yet.
