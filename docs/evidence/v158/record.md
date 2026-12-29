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

The host model: `apps/next-host/src/v158-versions.ts` (H2 to H7, H10, H11), a file's delete and its Undo in `v66-stored-files.ts` (H8) and the discard in `m5-persistence.ts` (H9). Linux container, no GPU, Node 24.22.1, branched from main 436f930b. A person sees no change until a file has versions, which only U3's dialog can add, or its versions cannot be listed.

The [case table of the restore](u2-restore-cases.md) was written first and read against the contract by an independent reviewer: NOT READY with one blocking finding, applied before the code. A version deleted in the same tab while a restore runs could have been the only one that held the canvas; the delete is now one of H11's requests. Its should-fix findings (a disposed session looked for after every wait, three ways the restored document's own save can end, a press that has not changed the document yet, the page of D) are in the table.

| Check | Criterion | Result |
| --- | --- | --- |
| `v158-file-versions.test.ts`, `v158-file-removal.test.ts` (100) | A05, A06, A08, A09 | passed; of the first 95, 84 failed before the code, for the missing API, and 11 passed: the paths without versions, which do not change |
| `v158-random-versions.test.ts` (4 groups of 50 sequences of 30 steps, about 14 s) | A07 | passed; every group reached a restore that kept a version, the limit of 50, a file without an entry, "Save this version", and a delete by the other tab with its Undo |
| Whole unit suite, three shards at once | A12 | 12,248 passed, 20 skipped, 2 timed out at 5 s under that load (`v154-find-replace`, `v156-fit-frames`, neither touched here); run alone both files pass (57) |
| `test:v43-autosave` 5, `test:v51-new-document` 6, `test:v66-stored-files` 14, `test:v121-newer-documents` 4, `test:m5-next-host` 5, `test:v106-command-search-studio` 6, headless Chromium | A12 | 40 passed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `git diff origin/main --name-only` | A12 | nothing under `packages`; the three version numbers are as before |

- **At every moment.** The tests of a restore run an edit, a drag, a due autosave, a dispose and another tab's delete after 0, 1, 2 and so on turns of the event loop until the restore is over, and an edit after each of 24 microtasks around its last answer. Each time either the canvas has the edit and the restore stopped, or the version was loaded first and the state before it is held by a version.
- **In a real browser** (headless Chromium, the built studio, a scratch script): "Discard stored document" on a damaged entry with a version left an entry that opens after a reload, and the version; the Files dialog asked "Delete “Untitled” and its 2 versions?", the delete took all five values and Undo brought all five back.
- **Rules taken out one at a time**, 30 changes to the code: 22 failed a test at once. Of the other eight, six got a test that now fails without them, and two were checks another rule already makes and were removed.

Choices where the contract leaves room:

- A restore takes the canvas at the press, so an edit during the version's read or the flush stops it, too (A06; H4 alone would keep such an edit in the automatic version).
- The sentences the contract does not give: a press ("Finish what you are drawing or typing, then restore again."), a changed canvas ("The canvas changed in the meantime, so the version was not restored."), busy, versions that cannot be listed before a delete, and versions Undo could not store. One version is "its 1 version".
- The Files dialog already asks H8's question from the model's text; U3 has the rest of the dialogs.

Not checked: Chrome and Edge headed, and a real full disk with the studio.

### Review, U2, 2026-12-29 KST

Independent reviewer at 02e5b746 (main 32a97213, V-159, merged in): READY WITH FOLLOW-UPS, no blocking finding. It ran the whole unit suite there (12,264 passed, 20 skipped), tried "Save this version" at 40 moments of a restore and two tabs that discard one entry together, and took 21 rules out of a copy, of which 17 failed a test. Applied:

- A file could be deleted while the same tab was opening it, and was then on screen with nothing stored and no warning. The gap is older than this item, but it now cost the versions too. A file's delete is one of H11's requests; the test tries every moment and failed before.
- The browser's estimate is waited for one second at most; one that never answered held up every change of file.
- H4 says in place that the canvas is taken at the press.
- Tests (105 in the two files now) for the bench's plain discard, for texts above 64 MiB not being read, and for a session disposed during a discard.
- The sentence after an Undo that could not store the versions is now true for another tab's copy too: "The file is there again, without its versions: ...".

An earlier commit of this record gave 36 changes for the rules taken out; that count was wrong (it counted some twice), and 30 is the number of different ones.

After these, 562 unit tests of the versions, the stored files, autosave, the newer documents and M5 pass, and the five browser suites that touch files pass again in headless Chromium (34).

Left as it is: the cut at 100 characters can split an emoji in the name of an automatic version.

### Headed, U2, 2026-12-29 KST

At 405f544fcceea1309ce3095bd81d71821324f534 on the main PC, fresh clone, frozen install and build, 21:36:01 to 21:40:11 KST, four workers, `--trace off`, PC locked: 80 of 80 passed the first time. In each of Chrome and Edge: `test:v43-autosave` 5, `test:v51-new-document` 6, `test:v66-stored-files` 14, `test:v121-newer-documents` 4, `test:m5-next-host` 5, `test:v106-command-search-studio` 6 (on port 4196 instead of 4194). No test there covers the version functions by name.

## U3, cloud, 2026-12-29 KST

The dialog `apps/next-host/src/v158-version-history.tsx`, its button in the "File" section, the entry of the command search, and "That copy was kept." in the Files dialog. Linux container, no GPU, Node 24.22.1, branched from main f0b673c1.

| Check | Criterion | Result |
| --- | --- | --- |
| `test:v158-versions` (18; 13 before the review), headless Chromium | A10, A11 | passed |
| `test:v43-autosave` 5, `test:v51-new-document` 6, `test:v66-stored-files` 14, `test:v121-newer-documents` 4, `test:m5-next-host` 5, `test:v106-command-search-studio` 6, headless Chromium | A12 | 40 passed |
| Whole unit suite, three shards at once | A12 | 12,287 passed, 20 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `git diff origin/main --name-only` | A12 | nothing under `packages`; the three version numbers are as before |

Screenshots (drawn with SwiftShader): [the section](section.png), [the dialog after a restore](dialog.png), [versions that cannot be read](unreadable.png).

- **A full disk with the studio.** Headless Chromium with its profile on a memory disk of 90 MB, a file of 900 layers and about 6 MB of text. Nine versions were stored; the tenth answered H10's sentence through the store's own `persistence.no-room`, since the browser's estimate still promised 1.1 GB. An edit then ended in "Not saved: persistence.write-failed", as section 8 says, and a restore stopped with H10's sentence and all 901 layers on the canvas. After three versions were deleted in the dialog the same restore worked, kept the canvas as an automatic version, and autosave stored the file again. The suite has the same case with a transaction that the test aborts, so it never fills a real disk.
- **Sizes.** The dialog counts two bytes a character, as H1 says. Chromium stored that file's plain Latin text in one, so there it said 112 MB for the versions while the browser reported 56 MB for the whole site.

Choices where the contract leaves room:

- The size and room are said as "These versions use 13 kB in this browser. A file keeps at most 50. This site uses 82 kB of the 10.7 GB the browser gives it."
- A version whose text the parser refuses keeps its name in the row, beside "This version cannot be read", until the dialog closes. A document the editor itself refuses (an extension it does not have) stays a readable version, and only the code is shown.
- Something that fails after the dialog was closed is said in the status bar.
- The versions' list failure reads "The versions of this file cannot be read: `code`".

### Review, U3, 2026-12-29 KST

Independent reviewer at 92d90990, in headless Chromium with probes of its own: READY WITH FOLLOW-UPS, no blocking finding and no path that loses canvas work. Applied:

- A double click on a row's "Restore", or on the only button of a damaged version, pressed the question's button that came up under the pointer. The second press of a double click no longer answers a question, and it adds no second version.
- A rename left by a click into "Version name" took the focus back to the row, so the typing went to the wrong place. The focus now stays where the person put it.
- A file that finished opening under the dialog left the dialog on the earlier file's versions. The dialog closes with its file.
- The "still running" message goes when the request ends. While a request runs, a press on "Rename", "Cancel" or "Keep" says so and changes nothing, instead of dropping an edit or looking like a cancel. A name typed during an add stays, and a failed list no longer hides why a request failed.
- The rename field is called "new name for ..." for screen readers, and the V-106 criterion and H1 and H5 say what was built.
- Five tests for these and for the dialog closed during a request. Four fail without the changes; the fifth, a failure said in the status bar, held before.

After these the seven browser suites (58) and the 590 unit tests of the versions, stored files, autosave, newer documents, command search and M5 pass again, with `lint`, `typecheck`, `format:check` and the build. The changes were not reviewed again.

Not checked: IME input in the two name fields, a screen reader, a list of 50 rows and very large versions in the dialog, Firefox and Safari.

### Headed, U3, 2026-12-29 KST

At 5868a6d25bab40d1bd52cc7c7853c2fda117fcb9 (main bdbb34e1, V-160, merged in) on the main PC, fresh clone, 22:29:57 to 22:35:44 KST, `--trace off`, PC locked: 116 of 116 passed the first time, 58 in each of Chrome and Edge. In each: `test:v158-versions` 18, `test:v43-autosave` 5, `test:v51-new-document` 6, `test:v66-stored-files` 14, `test:v121-newer-documents` 4, `test:m5-next-host` 5, `test:v106-command-search-studio` 6 (on port 4196 instead of 4194). Only documents changed after that commit.

Seen there, no test fails on them, left as they are:

- A version whose text is refused shows the code to the person ("This version cannot be read: envelope.unsupported-version /envelopeVersion"), as the contract asks and the studio's other storage messages do. Plainer words belong to all of them together: backlog.
- The time of a version follows the browser's language, as in the Files dialog, so a Korean Edge shows Korean dates in the English window.

Owed: the user's hand check, after the relaunch.
