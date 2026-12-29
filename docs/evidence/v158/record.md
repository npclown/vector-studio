# V-158 record: named versions of a file

Contract: [V-158](../../plans/viz-v158-named-versions-contract.md).

## U1, cloud, 2026-12-29 KST

The version store in `packages/persistence-idb` and the export of `requiredRevision`. Linux container, no GPU, Node 24.24.0 (the repository pins 24.22.1, which CI uses), branched from main eaa50e79. A person sees no change: nothing in the studio calls the new code yet.

| Check | Criterion | Result |
| --- | --- | --- |
| `v158-version-store.test.ts` (94) | A01 to A04 | passed; the first 92 failed before the code, for the missing export, and two came later (below) |
| `m5-persistence-store.test.ts` | A01 | passed; only the pinned code list changed, by the seven codes |
| Whole unit suite, in three shards | A12 | 12,144 passed, 20 skipped, 1 failed: the pinned list of the package's source files in `m5-persistence-boundary.test.ts`, which now names the two new files and passes (12) |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `git diff origin/main --name-only` | A12 | in `packages`: `persistence-idb` and the one export line of `model/src/index.ts`; `FORMAT_REVISION` is 15, `ENVELOPE_VERSION` 1 and `DATABASE_VERSION` 1 |

- **In a real browser** (headless Chromium, the built package, a scratch page outside the repository): add, `unlessSame`, rename, list, read, clear with `'take'` and `putBack` answered as in the unit tests, and `listDocumentKeys` named the file only. With the browser's profile on a disk of 80 MB, versions of 6 MB were stored until the ninth, which answered `persistence.no-room`; the entry and the eight versions stayed readable and one could be removed. So the abort event does carry `QuotaExceededError` on a full disk in Chromium.
- **Rules taken out one at a time**, 19 changes to the code: 16 failed a test at once; three did not (other keys inside a file's range, versions of equal length but another text before the equal one, and an info whose `bytes` is not the text's length), and got the two tests that now fail without them.

Choices where the contract leaves room:

- The keys are read whole and filtered in the code, not by an `IDBKeyRange`. The range of S1 is the same set; an `IDBKeyRange` would be a second browser global beside the factory, against section 4.2 of the M5 contract, and a test would have to install one. No value but the infos of the file is read.
- `same` answers `persistence.read-failed` for an envelope the serializer cannot write.
- A key inside a file's range that is no info and no text is not listed or counted; a file's delete takes it along, as P6 says of the whole range.

Not checked: Chrome and Edge headed, Firefox and Safari, and very large values.
