# V-158 record: named versions of a file

Contract: [V-158](../../plans/viz-v158-named-versions-contract.md).

## U1, cloud, 2026-12-29 KST

The version store in `packages/persistence-idb` and the export of `requiredRevision`. Linux container, no GPU, Node 24.24.0 (the repository pins 24.22.1, which CI uses), branched from main eaa50e79. A person sees no change: nothing in the studio calls the new code yet.

| Check | Criterion | Result |
| --- | --- | --- |
| `v158-version-store.test.ts` (95) | A01 to A04 | passed; the first 92 failed before the code, for the missing export, and three came later (below) |
| `m5-persistence-store.test.ts` | A01 | passed; only the pinned code list changed, by the seven codes |
| Whole unit suite, in three shards | A12 | 12,144 passed, 20 skipped, 1 failed: the pinned list of the package's source files in `m5-persistence-boundary.test.ts`, which now names the two new files and passes (12) |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `git diff origin/main --name-only` | A12 | in `packages`: `persistence-idb` and the one export line of `model/src/index.ts`; `FORMAT_REVISION` is 15, `ENVELOPE_VERSION` 1 and `DATABASE_VERSION` 1 |

- **In a real browser** (headless Chromium, the built package, a scratch page outside the repository): add, `unlessSame`, rename, list, read, clear with `'take'` and `putBack` answered as in the unit tests, and `listDocumentKeys` named the file only. With the browser's profile on a disk of 80 MB, versions of 6 MB were stored until the ninth, which answered `persistence.no-room`; the entry and the eight versions stayed readable and one could be removed. So the abort event does carry `QuotaExceededError` on a full disk in Chromium.
- **Rules taken out one at a time**, 19 changes to the code: 16 failed a test at once; three did not (other keys inside a file's range, versions of equal length but another text before the equal one, and an info whose `bytes` is not the text's length), and got the two tests that now fail without them.

Choices where the contract leaves room:

- The keys are read whole and filtered in the code, not by an `IDBKeyRange`. It is the same set for every key S1 names; an `IDBKeyRange` would be a second browser global beside the factory, against section 4.2 of the M5 contract, and a test would have to install one. No value but the infos of the file is read.
- `same` answers `persistence.read-failed` for an envelope the serializer cannot write.
- A key inside a file's range that is no info and no text is not listed or counted; a file's delete takes it along, as P6 says of the whole range.

### Review, U1, 2026-12-29 KST

Independent reviewer at a337fb89: READY WITH FOLLOW-UPS, no fault in the product code. It changed 18 rules in a copy of its own (three passed the tests), ran the built package in headless Chromium, two tabs that add at 49 versions included, and saw `persistence.no-room` on a full disk of 90 MB with the database unchanged. Applied, tests and documents only:

- The tests abort a transaction as a browser does, with `transaction.error` null until the `abort` event, so an answer decided in the `error` event fails.
- The order of P3 is tested: no entry before an equal version, the limit before an `id` that exists.
- H8 and H9 of the contract say what `persistence.version-newer` from `clear` means there, for U2.

For U2, no change here: a readable version whose text is not a string offers "Save as file", which then answers `persistence.version-damaged`; and `same` and `add` each serialize the envelope, beside the host's own serialization for H10's room check.

Not checked: Chrome and Edge headed, Firefox and Safari, and very large values.

## U2, cloud, 2026-12-29 KST

The host model: `apps/next-host/src/v158-versions.ts` (H2 to H7, H10, H11), a file's delete and its Undo in `v66-stored-files.ts` (H8) and the discard in `m5-persistence.ts` (H9). Linux container, no GPU, Node 24.22.1, branched from main 436f930b. A person sees no change until a file has versions, which only U3's dialog can add.

The [case table of the restore](u2-restore-cases.md) was written first and read against the contract by an independent reviewer: NOT READY with one blocking finding, applied before the code. A version deleted in the same tab while a restore runs could have been the only one that held the canvas; the delete is now one of H11's requests. Its should-fix findings (a disposed session looked for after every wait, three ways the restored document's own save can end, a press that has not changed the document yet, the page of D) are in the table.

| Check | Criterion | Result |
| --- | --- | --- |
| `v158-file-versions.test.ts`, `v158-file-removal.test.ts` (101) | A05, A06, A08, A09 | passed; of the first 95, 84 failed before the code, for the missing API, and 11 passed: the paths without versions, which do not change |
| `v158-random-versions.test.ts` (4 groups of 50 sequences of 30 steps, about 14 s) | A07 | passed; every group reached a restore that kept a version, the limit of 50, a file without an entry, "Save this version", and a delete by the other tab with its Undo |
| Whole unit suite, three shards at once | A12 | 12,248 passed, 20 skipped, 2 timed out at 5 s under that load (`v154-find-replace`, `v156-fit-frames`, neither touched here); run alone both files pass (57) |
| `test:v43-autosave` 5, `test:v51-new-document` 6, `test:v66-stored-files` 14, `test:v121-newer-documents` 4, `test:m5-next-host` 5, `test:v106-command-search-studio` 6, headless Chromium | A12 | 40 passed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `git diff origin/main --name-only` | A12 | nothing under `packages`; the three version numbers are as before |

- **At every moment.** The tests of a restore run an edit, a drag, a due autosave, a dispose and another tab's delete after 0, 1, 2 and so on turns of the event loop until the restore is over, and an edit after each of 24 microtasks around its last answer. Each time either the canvas has the edit and the restore stopped, or the version was loaded first and the state before it is held by a version.
- **In a real browser** (headless Chromium, the built studio, a scratch script): "Discard stored document" on a damaged entry with a version left an entry that opens after a reload, and the version; the Files dialog asked "Delete “Untitled” and its 2 versions?", the delete took all five values and Undo brought all five back.
- **Rules taken out one at a time**, 36 changes to the code: 28 failed a test at once. Of the other eight, four got the tests that now fail without them, three were checks another rule already makes and were removed, and one (a record is not begun before a file's first save) got its test afterwards.

Choices where the contract leaves room:

- A restore takes the canvas at the press, so an edit during the version's read or the flush stops it, too (A06; H4 alone would keep such an edit in the automatic version).
- The sentences the contract does not give: a press ("Finish what you are drawing or typing, then restore again."), a changed canvas ("The canvas changed in the meantime, so the version was not restored."), busy, versions that cannot be listed before a delete, and versions Undo could not store. One version is "its 1 version".
- The Files dialog already asks H8's question from the model's text; U3 has the rest of the dialogs.

Not checked: Chrome and Edge headed, a real full disk with the studio, and an estimate that never answers (the request would wait for it, and with it every change of file until a reload).
