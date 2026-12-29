# V-161 record: justified text, links, run letter spacing, px line height

Contract: [V-161](../../plans/viz-v161-text-justify-links-spacing-contract.md).

## U1 (justify), cloud, 2026-12-29 KST

Linux container, no GPU, on main 1addbae5. The browser suites were run with Node 22.24.0; the unit suite and the last run of `test:v161-text` with the pinned 24.22.1, after main cf7130ca was merged.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v161-main-texts.test.ts` | A01 | 40 texts of the M6a, V-70, V-112 and V-115 unit tests: bytes, port requests, placed layouts and SVG equal those written on main 1addbae5 before the change (`main-1addbae5-texts.json`) |
| `tests/unit/v161-justify.test.ts` | A02, A03, A05, A14 (the declaration) | 17 passed; A03 runs 200 seeded texts |
| `pnpm test:v161-text`, headless project (the export is read, the canvas is not) | A04 | 1 passed |
| The same spec on SwiftShader, which draws the canvas (temporary config, not committed) | A04 with the canvas | 1 passed; the picture below |
| `pnpm test:v160-copy-as-css v160-drawn`, headless | A14 (the words in Chromium), V160-A3 to A5 | 4 passed |
| `pnpm test:v115-text-case-spacing`, `test:v70-text-formatting`, `test:v152-spacing-units`, headless | A16 | 4, 6 and 6 passed |
| `pnpm run test:unit` (`vitest run`) | A16 | 12,348 passed, 20 skipped, 0 failed (with Node 22 one pinned hash, `p3-b0r-identity.test.ts`, differs, on main too) |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A16 | passed |

![Three justified paragraphs in the studio: the wrapped lines reach both edges of the box, the last line of each paragraph does not](u1-justified.png)

Independent code review at 5b431454: READY WITH FOLLOW-UPS, applied.

NOT RUN here: the headed Chrome and Edge suites of A16 (main PC). Owed: the user's hand check.
