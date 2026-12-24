# V-98 record: command search

Contract: [V-98](../../plans/viz-v98-command-search-contract.md).

## Cloud, 2026-12-25

Linux container, no GPU: Node 22.24.0 (the repository pins 24.22.1, which CI runs), Chromium from Playwright (headless), SwiftShader for WebGPU. The code is on main at 9e5a71c0 (V-97).

| Check | Criterion | Result |
| --- | --- | --- |
| `vitest run tests/unit/v98-command-search.test.ts` | A01 to A06 | 100 passed |
| After review r2: the V-98 unit file, m2-keymap and m2-input unit files, `pnpm test:v98-command-search` | A01 to A07 | passed (counts in the pull request) |
| `pnpm test:unit`, whole suite | A08 | 8311 passed, 2 failed: `p3-b0r-identity`, which fails under Node 22 without this change too, and the time limit of `v34-u2-auto-layout` A08 on the loaded container, which passed when run by itself (45 passed) |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm build` | A08 | passed |
| `pnpm test:v98-command-search` | A07 | 10 passed, three times in a row |
| `pnpm test:m2-next-host`, each default chord pressed | A07 | 6 passed |
| m8, v57 and v94 specs; v58, v46 and v93 too, for the focus rules, the status bar and the waiting press | A08 | 18, 12, 6, 6, 17 and 4 passed |

Pictures from the last run, looked at: [one match](command-search.png), [a greyed entry](command-search-greyed.png).

Found while testing: a `close` event of the dialog can arrive after the next opening on a busy page and emptied the box once; the studio now ignores it while the dialog is open. The shortcut list's dialog (V-94) has the same handler and was left as it is.

## Main PC

Headed Chrome and Edge: the results are in the description of the pull request, which merges only if they pass.

First-draw timing: NOT RUN, since the renderer and its pipelines are unchanged.

## Not run

- By hand with a physical keyboard: that Chrome and Edge give the page `Ctrl+/` before they use it. NOT RUN: Playwright sends keys to the page directly.
- A Mac: NOT RUN, none available.
- A real input method and a screen reader: NOT RUN; the composing keys are sent as events.

## Reviews

- r1 (`reviewer`, 2026-12-25, at 50f27659, contract and code together): NOT READY. One blocking finding: `runAction` did not refuse while a press was held that was no drag yet (a marquee, a waiting Ctrl+press), and the contract claimed "as its key would" where the active tool takes a key first. Thirteen should-fix and nit findings: a missing composition test, entries left enabled without a selection, a chord shown for a binding with other args, the focus lost by a press on the box's edge, missing browser tests, limits to state, wording. All taken in r2: the editor now refuses while a press is held, the contract and the host guide say that a tool's own keys are no actions, and the tests were added.
- r2 (`reviewer`, 2026-12-25, at 80d6a2c1): READY WITH FOLLOW-UPS, no blocking finding. Two should-fix (the empty status text was hidden from screen readers again by its style; the contract called the joint review of contract and code a practice, where it is a deviation) and five nits (a weaker test and limits to state, among them that the release of another button ends the refusal, which stays a limit because a release event names no button). All taken.

