# V-121 contract: documents saved by a newer version are kept, never discarded

Status: DONE 2026-12-25 (#693; record in section 10), Full tier (shared document format, two new error codes, user-visible behavior). Visualization-track item [V-121](d9-visualization-track.md#status-index). Picked by the coordinator under the user's standing instruction of 2026-12-24 ("사용자 승인을 기다리지 말고, 추천사항으로 진행하고"); the user did not name it. Questions V121-Q1 to V121-Q6 (section 7) are adopted as recommended under that instruction (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

Since 2026-12-24 several items added optional keys or values to schema v8 without a version change (stroke `align`, `moreStrokes`, shadow `spread`, list levels, letter case, paragraph spacing, `truncate`, `maxLines` and others), as [the v8 rule](viz-schema-v8.md#rule) allows. A build from before such an item does not know the key and refuses the whole document with `document.invalid-field`. What happens then, read from the code at main `310686e1`:

| Way in | Code path | Result for a document the build cannot read |
| --- | --- | --- |
| Page load, from the browser's storage | `attachPersistence` `start` (`apps/next-host/src/m5-persistence.ts`) | The canvas stays blank, autosave stays off, the entry is kept. The status shows the code and the button **"Discard stored document"**, whose one press clears the entry for good (`offersDiscard`, `discard`). |
| Another file chosen in "Files in this browser" | `attachStoredFiles` `open` (`v66-stored-files.ts`) | The file opens as a blank canvas with the same status and the same Discard button (V66-H5). |
| "Delete" in that dialog | `askRemoval` | Offered, with "This cannot be undone." |
| "Save this version" after a conflict | `overwrite` | Reads the entry, then writes this tab's document over it whether or not the entry could be parsed (only a failed store read stops it), so an old tab can replace what a newer tab saved. |
| "Open file" from disk | `openText`, `restoreEnvelope` | Nothing changes; the status shows `error <code> <path>`. The file on disk is safe. |

So the PC report is right: an older build offers to discard good work, and nothing tells the person that the work is fine and only the build is old. M5 already meant such an entry to be "kept for that build" (M5 contract, section 5.2), but a newer document cannot be told from a damaged one, and the Discard button is shown for both.

## 2. How a document says it is newer

**V121-F1 format revision.** Schema v8 gets a counter beside `schemaVersion`: the *format revision*. The model exports `FORMAT_REVISION`, the highest revision this build reads. It is **1** with this item, and revision 1 is everything main accepts when this item merges, so no existing key needs a rule.

**V121-F2 the key.** A document's text may carry the top-level key `formatRevision`, written directly after `schemaVersion`: the lowest revision a reader needs for this document. Absent means 1. The serializers (`serializeDocument`, `serializeEnvelope`) compute it from the content and write the key only when it is 2 or more. So every document written today keeps its exact bytes, and a document that uses nothing new still opens in an older build, as it does now. The key is not part of the in-memory document: every reader checks and drops it, and the writer computes it again.

**V121-F3 reading.** `parseDocument`, `validateDocument`, `validateAnyDocument` and `parseEnvelope` answer `document.newer-version` (a new code), and load nothing, when

- `schemaVersion` is an integer above 8, with the path `/schemaVersion`; or
- `schemaVersion` is 8 and `formatRevision` is an integer above `FORMAT_REVISION`, with the path `/formatRevision`.

The order in a document reader is: the JSON parse and the plain-object check as before; `schemaVersion` (newer, or `document.unsupported-version` for any other value the reader does not accept: it accepts 1 to 8, `validateDocument` only 8); then `formatRevision` (newer, or `document.invalid-field` at `/formatRevision` when it is not an integer of 1 or more, or is on a document below v8); then the duplicate-key and depth scan and every other check, unchanged. So nothing else about a newer document is judged. `parseEnvelope` looks for a newer document right after its own version check (step 3 of M5 section 2.1), before its scan, its key check and `lastOpenPageId`, and prefixes `/document`; every other document finding keeps its place in step 6. An `envelopeVersion` that is an integer above 1 is `envelope.newer-version` (a new code) at `/envelopeVersion`; any other stays `envelope.unsupported-version`.

The model also exports `newerFormat(text)`, which answers the newer code and path of an envelope text, or null, without validating anything else (for F5).

Clipboard fragments keep their rules: `validateFragmentTree` and paste answer `document.unsupported-version` for `schemaVersion` 9 as before, and a fragment holder with `formatRevision` is refused as an unknown key.

**V121-F4 the rule for later format changes** (amends [the v8 rule](viz-schema-v8.md#rule)). From this item on, a change after which the build can write a document that the main before it would refuse (a new key, a new value of an existing key, a wider range, a new node type) takes the next format revision in the same PR:

1. raise `FORMAT_REVISION` by one;
2. add one entry to the model's revision list: the revision, the item, and a function that says whether a document uses the addition;
3. test that a document using it is written with that `formatRevision`, that one not using it is written as before, and that the key with the next number is answered `document.newer-version`.

A document uses an addition when the serializer writes it, so a default that is left out does not raise the revision. A change to the envelope itself raises `envelopeVersion`. The functions of the list also get the clipboard's holder, whose page list is empty, and are run at every save, so each is one pass at most.

The list is `REVISION_RULES` in `packages/model/src/format-revision.ts`. Its latest entry is revision 29, the sections of [V-174](viz-v174-sections-contract.md) (S4).

**V121-F5 the store never replaces a newer entry** (amends V43-S1). In `persistence-idb`, with `detectConflicts` on:

- a `read` that answers a newer code does not become the entry the store knows, so the store goes on treating the entry as someone else's;
- a `write` or `clear` that is refused because the entry is not the known one answers the entry's newer code and path (through `newerFormat`) when the entry is a newer file, and `persistence.conflict` otherwise. *V-179 amendment (2027-01-02):* an entry in the split form of this build is not a newer file, so it answers `persistence.conflict` too, unless its document is newer ([V179-P2](viz-v179-stored-images-contract.md#4-the-package-vector-studiopersistence-idb)).

So no call sequence on such a store writes over or clears a newer entry, whatever the host does. Without `detectConflicts` (the bench only) the last write still wins.

A change that alters or removes what existing data means still needs a new `schemaVersion` with a migration. One format change is open at a time, as the coordinator already arranges. Clipboard fragments are not covered (section 6).

## 3. Behavior in the studio

A *newer file* below is one whose read answers `document.newer-version` or `envelope.newer-version`. For it the wording is always that it was saved by a newer version of Vector Studio, that it was not opened, and that it is kept. No code or path is shown for it, except in the M8 layout, which keeps its `persist: error <code> <path>` line before the sentence.

**V121-H1 page load.** The canvas stays blank and autosave stays off, as after any failed restore. The status says "Saved by a newer version of Vector Studio. Not opened; the stored copy is kept. Changes here are not saved: use New file." (the M8 layout, which has no "New file": its `persist: error <code> <path>` line, then "Saved by a newer version of Vector Studio. The stored copy is kept; changes here are not saved."). Neither "Discard stored document" nor "Save this version" is offered, and `discard()` and `overwrite()` do nothing. The entry keeps its exact text. "New file", "Open file" and the Files dialog work as after any failed restore: they leave this entry and go on in another file (V66-H6).

**V121-H2 another file in the Files dialog.** Choosing a newer file changes nothing: the current file stays open and attached, the dialog stays open and says "“name” was saved by a newer version of Vector Studio. It cannot be opened here and is kept as it is." When the file turns out newer only after the "Leave without saving?" question (V66-H5 reads it again), the file status shows the same sentence. This replaces V66-H5's blank canvas for this case only; an entry that is damaged keeps V66-H5.

**V121-H3 Delete.** Pressing Delete on a newer file asks nothing and removes nothing; the dialog shows H2's sentence. The file can be deleted from a build that reads it. If the entry turns newer between the question and Delete, or before Undo (V76-H3), nothing changes, the dialog shows H2's sentence, and Undo ends as it does for a conflict. *V-158 (2026-12-29, [contract](viz-v158-named-versions-contract.md), H8):* a file with a named version a newer build saved is not deleted either; Undo leaves a newer entry as it is and puts the file's versions beside it.

**V121-H4 a newer version saved from another tab.** When a write is refused with a newer code (F5: another tab, running a newer build, saved the file meanwhile), or the read inside "Save this version" answers one, nothing is written and the session stops saving: it unsubscribes, disposes its autosave, and `attached()` becomes false, so no later edit, flush or change of file tries again. The status says "A newer version of Vector Studio saved this file in another tab. That copy is kept. Your changes here are not saved: use Save file to keep them." "Save this version" is not offered, so for a newer entry it is never shown: the refused write itself carries the newer code. The leave warning (V43-H2) stays on, and the "Leave without saving?" question keeps its line that the other saved version is kept. The same holds when "Discard stored document" on a damaged entry is refused with a newer code (a newer tab saved over it meanwhile): nothing is cleared, autosave stays off, this status is shown and neither button is offered, whatever the stage. A write result that arrives after the session stopped saving is ignored.

**V121-H5 Open file.** A newer file from disk changes nothing and stores nothing. The file status says "That file was saved by a newer version of Vector Studio and cannot be opened here."

Everything else keeps its behavior: a damaged entry still shows its code and still offers "Discard stored document".

## 4. What this protects, and what it cannot

- It protects from this build on: a build that has V-121 meets a document from a later build and keeps it, provided the later build followed F4.
- **Builds made before V-121 cannot be changed.** They refuse a document with keys they do not know, or with `formatRevision`, as `document.invalid-field`, and they still offer Discard. Going back to such a build stays unsafe for documents that use newer features; the stored copy is intact until someone presses Discard.
- Version 8 documents that already carry the keys of 2026-12-24 and 2026-12-25 are read as they are by this build and every later one. They get no marker, because every build that could understand a marker reads them anyway.
- A document with a host extension's custom node type or data that this build lacks is not a format revision: it still fails as `document.unknown-custom-type` or `document.invalid-custom-data` and still offers Discard. The studio registers no such extension.
- The M8 layout has one entry and no "New file": with a newer entry it stores nothing until a build that reads the entry opens it.
- A later item that adds to the format and forgets F4 is not caught by a machine: the older build then treats the document as damaged, as today. F4's test list and the review of each format change are the guard.
- A host that writes the committed document with its own `JSON.stringify`, not with the model's serializers, writes no `formatRevision`.

## 5. Packages

- `@vector-studio/model`: `FORMAT_REVISION`; the codes `document.newer-version` (in `DOCUMENT_ERROR_CODES`, a `ModelErrorCode`) and `envelope.newer-version` (in `ENVELOPE_ERROR_CODES`); F2 in the serializers; F3 in the readers. The revision list is internal. *V-158 (2026-12-29, [contract](viz-v158-named-versions-contract.md), S2):* `requiredRevision` is exported, for the info of a stored version; the list stays internal.
- `@vector-studio/model` also exports `newerFormat`.
- `@vector-studio/editor-core`: `loadDocument` and the constructor pass the new code through `validateAnyDocument`; no other change.
- `@vector-studio/persistence-idb`: F5. `write` and `clear` may now answer the two newer codes (`StoreFailure` already allows model codes).
- `apps/next-host`: section 3. `docs/host-api.md` lists the code where it lists load failures, if it does.

Amended by this contract, each with a dated one-line note at the place: [the v8 rule](viz-schema-v8.md#rule) (F4), M5 contract sections 2.1 and 5.2 (F3, H1), V-43 contract H3 and S1 (F5, H4), V-66 contract H4 and H5 (H2, H3), V-76 contract H3 (H3).

## 6. Not in scope

- Reading newer documents in part, or downgrading them.
- Clipboard fragments: a paste from a newer build that this build cannot read fails as it does now and loses nothing.
- A copy of the raw stored text before "Discard stored document" on a damaged entry (backlog: it would also cover a forgotten F4).
- Any change to builds already made, or to `schemaVersion`.

## 7. Questions, adopted as recommended (2026-12-25, 추천안 자동 채택)

| ID | Question | Options; the first is adopted |
| --- | --- | --- |
| V121-Q1 | How a document says it is newer | (a) a format revision beside `schemaVersion: 8`, written only when needed. (b) raise `schemaVersion` for every addition: about 1,080 places in 300 files name version 8, and every bump would need a migration step and would make every saved document unreadable one build back. (c) always write the build's own revision: simpler, but every save would lock out the build before it even when nothing new is used |
| V121-Q2 | Existing v8 documents with the recent keys | (a) revision 1, no marker, bytes unchanged. (b) mark them: no build that understands the marker would need it |
| V121-Q3 | New codes or reuse `*.unsupported-version` | (a) two new codes, so a host tells "newer, keep it" from "not a version at all" without reading the path. (b) reuse and compare numbers in the host |
| V121-Q4 | Delete of a newer file in the Files dialog | (a) refused, as the goal says "never offers a discard". (b) allowed with a stronger question: the person may be cleaning up, but the build cannot show or undo what it deletes |
| V121-Q5 | Choosing a newer file in the Files dialog | (a) stay on the current file and say so. (b) open a blank canvas as for a damaged entry: it would leave the person on an unsaved canvas for no gain |
| V121-Q6 | A page load whose file is newer | (a) blank canvas with the sentence (H1). (b) open another stored file instead: surprising, and it hides which file was meant |

## 8. Acceptance criteria

- **V121-A1** F3 in the model, for `parseDocument`, `validateDocument`, `validateAnyDocument` and `parseEnvelope`: `schemaVersion` 9 and 100, and `formatRevision` 2 on v8, answer `document.newer-version` with the stated path, also when the rest of the document has unknown keys, a duplicate key or too much depth, and in an envelope also with an extra envelope key or a bad `lastOpenPageId`; `schemaVersion` 0, -1, 8.5, `"9"` and absent stay `document.unsupported-version`; `formatRevision` 1 is accepted and absent from the result; 0, 1.5, `"2"`, and 1 on a v7 document are `document.invalid-field` (`validateDocument` keeps `document.unsupported-version` for v7); `formatRevision` 0 with a duplicate key answers `/formatRevision` from `parseDocument` and the scan's finding from `parseEnvelope`; `envelopeVersion` 2 is `envelope.newer-version`, and 0, `"2"`, 1.5 stay `envelope.unsupported-version`; `validateFragmentTree` and paste keep `document.unsupported-version` for version 9 and refuse `formatRevision`; `newerFormat` answers each newer case and null for a current, an older and a damaged text. Unit test.
- **V121-A2** F2: every existing serializer test passes unchanged (no key at revision 1); with a test-only revision list a document that uses the addition is written with `formatRevision` after `schemaVersion`, one that does not is written without it, and the text is read back by a reader of that revision. Unit test.
- **V121-A3** H1, for each of the two codes: a restore of a newer entry ends in an error of stage `restore` with the new code; `offersDiscard` and `offersOverwrite` are false; `discard()` and `overwrite()` leave the raw entry byte for byte; autosave is not attached and a later edit writes nothing. A damaged entry still offers Discard and `discard()` still clears it; a damaged entry replaced by a newer one before `discard()` keeps its raw text and both offers are false. Unit test (fake IndexedDB).
- **V121-A4** F5 and H4. Store: a new store's `write` and `clear` over a newer entry answer the newer code; after a newer `read`, `write` and `clear` answer the newer code and leave the raw entry; after a readable `read`, an entry replaced by a newer one gives the newer code, one replaced by a readable one still gives `persistence.conflict`. Session: an autosave write that meets a newer entry ends in the newer code with stage `write`, `attached()` false, `offersOverwrite` false and `unsaved()` true; the same when the entry turns newer between a conflict and the press of "Save this version", also with a write that comes due during that read; afterwards an edit with the timers run, `flush()`, `discard()`, `overwrite()`, and in `attachStoredFiles` `create`, `open` and `openText` each leave the raw entry byte for byte. Unit test.
- **V121-A5** H2, H3, H5 in `attachStoredFiles`, for each of the two codes: `open` of a newer file fails with the new code and leaves the current file, its session and the entry as they were; `askRemoval` fails with the new code and removes nothing; a page load on a newer file gives A3's state and "New file" then goes to a new entry; `openText` of a newer text fails, adds no entry and changes no document; an entry that turns newer after the delete question or before Undo is kept, with the new code. Unit test.
- **V121-A6** the sentences of section 3: the status texts for H1 and H4, the dialog text, the file status text (also after the Leave question, H2), the delete and Undo texts (H3), for both codes; the Leave question's conflict line under H4. Unit test of the text functions.
- **V121-A7** in the real studio (Chromium, `playwright.v121-newer-documents.config.ts`): with a newer entry stored for the tab's file, the page shows H1's sentence and no "Discard stored document" button, and after a reload the raw entry is unchanged; a second, newer file in the Files dialog shows H2's sentence on its name and on Delete and is still listed; "Open file" with a newer file shows H5's sentence and the canvas document is unchanged; a damaged entry still shows the Discard button.
- **V121-A8** unchanged behavior: `pnpm check`, `pnpm test` and the headed suites m5, m8, v43, v51, v66 pass. The only test changes: the committed `unsupported-version` fixtures (five documents, and the envelopes `unsupported-version`, `document-unsupported-version`, `order-2-3`, `order-3-4`, `order-5-6`) move from version 9 or envelope version 2 to 0, so that they keep testing the unsupported-version codes and the order of the steps; with them the two fixture hashes in `m5-envelope.test.ts`; tests that build version 9 by hand expect the new code for documents (fragments and paste keep theirs), and the `loadDocument` case of `p5-editor-core.test.ts` is split into version 0 and version 9; lists of all error codes gain the two codes at their ends; and the list of the model's source files gains `format-revision.ts`.

## 9. Validation

`pnpm check`, `pnpm build`, `pnpm test` in the cloud. A7 and A8's headed suites run on the PC (the cloud has no GPU for the studio canvas) and are NOT RUN until the coordinator arranges them.

## 10. Record

- Contract review r1 (2026-12-25, fresh `reviewer`): NOT READY, two blocking findings. B1: the read inside "Save this version" made a newer entry the store's known one, so the autosave still attached, a flush or a change of file would have written over it; answered by F5 and the rewritten H4. B2: A8 could not be met, because tests pinned version 9 to the unsupported-version codes. Eight should-fix findings and six nits were applied (fragments, the "not saved" wording, the M8 layout, the Leave path, custom types, the offer before the press, the check order, the amended documents).
- Contract review r2 (2026-12-25): READY WITH FOLLOW-UPS, no blocking finding; it found no sequence that writes over or clears a newer entry with `detectConflicts` on. Applied before any code: a refused Discard (H4), Delete and Undo (H3), `validateDocument` and v7 (F3, A1), A8's list, envelope changes (F4), and five nits.
- Implementation (2026-12-25, cloud container, Node 24.22.1, at e8b237c before the merge of `main`): `pnpm check` passed (403 files, 8,888 unit tests); A1 to A6 in `tests/unit/v121-newer-documents.test.ts` (51 tests then). Two of its groups were checked against the code without the fix: with the store adopting a newer read as known, four tests failed; with the session not stopping on a newer write, four tests failed.
- Implementation review (2026-12-25, fresh `reviewer`, 72a8776 after the merge of `main` d4bdcb2): READY WITH FOLLOW-UPS, no blocking finding and no path that writes over, clears or offers a newer entry. Applied: a session that stopped saving during the read of "Save this version" stays stopped (it could attach again and go on saving under the "not saved" status; no newer entry was at risk); `keepsOtherCopy` for the Leave question's line, with a test; tests for "Open file" and another file with leaving agreed, for a late write result, and for "Save this version" after a restore-stage conflict; a pending view is not recorded once the session stopped; the exact file status text in the browser test; A8's list and two wordings. Not applied: the test-only revision list is run through the document writer only (`serializeEnvelope` embeds the same ordered document).
- After the review (2026-12-25, cloud, the commit after 72a8776 in the PR): `pnpm check` passes (403 files, 8,898 unit tests); the V-121 unit file has 58 tests; without `detached` in `overwrite` one test fails, without the guard on a late result one test fails.
- A7 and A8 in the cloud at that commit (headless Chromium, `M8_NEXT_HOST_CHROMIUM` and `M5_NEXT_HOST_CHROMIUM`, no GPU): `test:v121-newer-documents` 4/4, `test:v66-stored-files` 13/13, `playwright.v43-autosave.config.ts` 5/5, `playwright.v51-new-document.config.ts` 6/6, `test:m5-next-host` 5/5, `test:m8-next-host` 18/18.
- A7 and A8 headed on the main PC (2026-12-25, Chrome and Edge, run through the coordinator at 6226c16f, 16:18 to 16:24 KST): 102 run, 102 passed, no repeats. Per browser: v121-newer-documents 4/4, v66-stored-files 13/13, v43-autosave 5/5, v51-new-document 6/6, m5-next-host 5/5, m8 18/18.
- Documents of the build before (same run, both browsers): a document saved by `main` d4bdcb29 with a numbered list, upper case with paragraph spacing 14 and a cut to 2 lines, bold title case and a shadow with spread 20 opened in this build as restored, with the same picture and stored document; after an ellipse was drawn and saved no `formatRevision` was written, and d4bdcb29 opened it as restored again, picture and document the same. NOT RUN: a real later build with revision 2, since none exists.
- One addition to section 3 found on the screenshot: the studio's status bar wrote "File" before the file status, which read "File That file was saved…"; a status that is a whole sentence now stands alone.
- Not tested: two real tabs of two builds in one browser (H4 is covered by unit tests on a fake IndexedDB, which write the newer entry by hand); a build from before V-121 meeting `formatRevision` (it has no such document to meet until revision 2 exists; its refusal is read from the parser's exact-key check).
