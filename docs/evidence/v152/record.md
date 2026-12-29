# V-152 record: letter spacing and line height in percent or px

Contract: [V-152](../../plans/viz-v152-text-spacing-units-contract.md).

## Cloud, 2026-12-29 (KST)

Linux container, no GPU: Node 24.22.1, headless Chromium, SwiftShader for WebGPU, on main 899fc17d. "First" is the product code of a840aa63, the commit the code review read; "final" is the code after its fixes. Results of the final code for the whole unit suite, lint, format and boundaries come from the pull request's CI.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:unit`, whole suite | A01, A08 | First, before the commit: 11,677 passed, 20 skipped, 4 failed, all in `v146-panel-order`: the new lines of the control list were wrong for two selections. Corrected in a840aa63; that file then passed 120 of 120 |
| `vitest run` of the eight unit files of the panels and the fields | A01, A07, A08 | Final: 405 passed |
| `pnpm typecheck`, `pnpm build`, eslint on the changed files | A08 | Final: passed. `pnpm lint`, `format:check` and `check:boundaries`: passed before a840aa63 |
| `pnpm test:v152-spacing-units` | A02 to A07 | Final: 6 passed |
| `pnpm test:v146-panel-layout` | A07 | Final: 28 passed; the text panel is 811.36 px high at both widths (0.771 of the base) and Text 0.748, limits 0.7905 and 0.82 |
| Requirements, host API guide, V-92, V-150 and M8 contracts; hand checks for the user, walked through once in the studio | A09 | Done |
| v39, v85, v92, m4-next-host | A08 | Final: 11, 3, 10 and 5 passed |
| v49, v57, v62, v115, v150, m8-next-host | A08 | First: 6, 21, 6, 4, 26 and 18 passed. NOT RUN on the final code here; the headed run covers them |

After main 308b8a2e (with #773 and #775) was merged in: `pnpm typecheck`, `pnpm lint`, `format:check`, `check:boundaries` and `pnpm build` passed; 883 unit tests of the panels passed; `v152-spacing-units` 6, `v151-tidy-up` 10 and `v146-panel-layout` 28 passed, the text panel still 811.36 px high.

[The Text section with both fields in px](text-section.png).

The code review found, and the final code fixes: a value typed in the other unit was dropped when its number looked like the shown one; the disabled unit button took the focus from a text being edited, and did not look disabled.

Not covered by a test: assistive technology, and Safari and Firefox.

## Headed, main PC

NOT RUN yet: needs Chrome and Edge on the main PC.
