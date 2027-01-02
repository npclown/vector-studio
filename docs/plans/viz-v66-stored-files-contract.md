# V-66 contract: several files in the browser, and the last view

Status: DONE 2026-12-24 (#631; headed record in section 7), Full tier (user-visible behavior, a product requirement, one additive export in `persistence-idb`). Visualization-track item [V-66](d9-visualization-track.md#status-index). The user asked for it on 2026-12-24 ("남은 불편들을 해결하고", to a list whose item 7 is "브라우저에 문서를 하나만 보관하고, 다시 열면 보던 위치와 배율이 초기화됩니다"). Questions V66-Q1 to V66-Q5 (section 6) are adopted as recommended under the user's standing instruction of 2026-10-24 (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

Since V-43 the studio keeps one document per browser profile. "New file" (V-51) and "Open file" both replace it, for good. After a reload the document is back but the camera is at the origin at 100%, so work elsewhere on the canvas has to be found again.

A *file* below is a document stored in this browser, with a name. Everything here applies only where the page is the studio and persistence is on (V43-H1). With persistence off, "New file" and "Open file" keep their V-51 and M5 behavior; the M8 layout and the bench keep the single entry `default` and no saved view.

## 2. Behavior

*V-76 amendment (2026-12-24, [V-76 contract](viz-v76-file-names-contract.md)):* a delete can be undone until the dialog closes (H4), "Open file" also drops a repeated download's number (H6), and "Save file" carries the file's name.

**V66-H1 storage.** Each file is one entry of the existing database and object store (`vector-studio-next-host`, `envelopes`), under its own key. The database version, the envelope and the document schema do not change. The entry `default`, written by every earlier version, is simply a file, so work saved before this change is there, unmoved. A new file gets a random key (at least 64 random bits, without `crypto.randomUUID`, which needs a secure context), never one made from a name or a count, so two tabs cannot pick the same. The entries alone decide which files exist.

What is not document content is one `localStorage` record per file, `vector-studio-next-host:file:<key>`: the name, the time of last use (set when the file opens and at each save) and the last camera. It is written synchronously, so it survives an immediate reload. Each write reads the record again and changes only its own field, so a camera never undoes a rename in another tab; a save puts the name back if it is missing (H8). The first save of a document that was not restored also writes this tab's camera, and after "Discard stored document" its name, since the record is about work that is gone. A new file's record begins with its first successful write. A missing or invalid record or field means "Untitled", an unknown time and no saved view; it never hides a file. `sessionStorage` holds the key of the tab's own file.

**V66-H2 which file opens.** A page load opens the first of these that has an entry: the tab's own file; the file last used in this browser; `default`; any other entry. With no entry, or when the entries cannot be listed, it opens `default`. The page-load document stays V43-H5's reference while this is found out, so an early edit is never replaced; the status is `restoring` and V43-H2's leave warning applies from page load.

**V66-H3 last view.** The camera is recorded shortly (200 ms) after it moves, and at once when the page is hidden or left, or the file is left. A restored file gets its recorded camera (a file without an entry is not restored, so neither is its view); without one it is shown at the origin at 100%. A camera belongs to the file on screen when it moved: a pending one is written under that file's key before the file is left, and the camera set by opening a file is never recorded under the old key. The view is recorded only while autosave is attached, so a failed restore never replaces it. It is not work: it is not in history, in the document, in a saved file or in the leave warning.

*V-128 amendment (2026-12-26):* the record (H1) also holds the page last shown. It is written at once when the page changes, under H3's conditions, and with a file's first save, because the save that carries `lastOpenPageId` waits for autosave and a reload comes before it. A page load and "open" (H5) show the recorded page if the document has it, and the entry's page otherwise. A page change alone is still not unsaved work and asks nothing.

*V-121 amendment (2026-12-25, [V-121 contract](viz-v121-newer-documents-contract.md)):* a file saved by a newer version is not opened, not even as a blank canvas (H5), and is not offered for Delete (H4); the dialog says so (V121-H2, H3).

*V-158 amendment (2026-12-29, [V-158 contract](viz-v158-named-versions-contract.md), H8, H9, H11):* a file's delete takes its named versions along, in one transaction, and its question counts them; a file with a version a newer build saved is not deleted, nor one whose versions cannot be listed or changed since the question (H4). A change of file (H5), a file's delete and the requests about versions run one at a time, and a file whose damaged entry is discarded keeps an entry when it has versions.

*V-182 amendment (2027-01-02, [V-182 contract](viz-v182-file-previews-contract.md)):* each row of the list (H4) starts with a picture of the file, kept in a database of its own, and opening the list also saves the current file.

**V66-H4 the Files section.** The left sidebar starts with a section "File": the current file's name on a button, which opens the modal dialog "Files in this browser". It lists every stored file, last used first, with its name and when it was last used, and marks the current one. The current file is always listed; without an entry it says "Not stored yet". The list is read when the dialog opens and after each change. Per file:

- **the name** opens it and closes the dialog (H5). Choosing the current file only closes the dialog;
- **Rename** turns the name into a text field: Enter or leaving the field keeps it, Escape restores it and leaves the dialog open. Names are trimmed, at most 100 characters; an empty name changes nothing. Two files may have one name. If the browser refuses to store the name the dialog says so and the old name stays;
- **Delete** reads the entry and asks in the row ("Delete “name”? This cannot be undone.", **Delete** and **Keep**), then removes the entry with V43-S1's conflict check, and its record. If another tab saved the file since the question, or the delete fails, the entry and record stay and the dialog says so. The store read for the question closes with it. The current file has no Delete, and says so.

After Rename, Keep and Escape focus is on the row's own control, after Delete on "Close". Opening the dialog clears a focused instance layer, as in V51-H3.

If the entries cannot be read the dialog says so with the code. The section's button is disabled during a restore, as "New file" is; "Open file" now is too.

**V66-H5 opening another file.** The steps are:

1. The chosen entry is opened and read while the current file stays open and editable. If the entry is gone or cannot be read from the store, nothing changes, and the dialog says so and lists again.
2. The current file is flushed. If work is then still unsaved (V43-H2: a conflict, a failed write, a failed open, a drag or text composition in progress), the question is asked (H7). "Leave" covers only the document the question was asked about; after a later edit the steps run again. After the answer step 1 is done again before step 3, so a version another tab saved meanwhile is the one opened. A blank document never asks.
3. In one synchronous task, with nothing awaited since the check in step 2: the editor loads the chosen document with undo, selection and scope cleared, the camera is set, the old session ends, and the new session starts on the store that step 1 read. So the old document is never shown or editable under the new key, and an edit is never dropped between check and switch. A document the editor refuses changes nothing: the old session stays attached and the code is shown.

An entry that is there but cannot be parsed opens as a blank canvas with M5's error and its "Discard stored document"; the entry stays, and the list still leads to the other files. Only one request runs at a time; a second one meanwhile does nothing. The tab's own file (H1) changes in step 3.

**V66-H6 New file and Open file** (amend V51-H3, V51-H4 and M5 section 3). Both now add a file and leave the current one stored:

- **New file** on a blank document does what V51-H2 says, if autosave is attached and there is no error; after a failed restore it leaves that entry and makes a new file. Otherwise it goes on without a question to a blank document in a new file, camera at the origin at 100%. Only unsaved work asks (H7).
- **Open file** reads and checks the text first; a failure, also one of the editor's own load checks, changes nothing and shows its code, as before. Then it loads the document in a new file, named after the chosen file without `.vstudio.json` or `.json`, camera at the origin at 100%.
- Both use H5's steps 2 and 3, the check of step 2 included; their store is opened and the name chosen before step 2, and a failed open goes on without storage. The new entry is written at once, and until that write has succeeded the document counts as unsaved. A failed first write shows its code and keeps the document on screen; a reload then opens an earlier file. If storage is unavailable the document opens unsaved, as in V-51. A new file is named "Untitled", or "Untitled 2" and so on when that is taken.

**V66-H7 the question.** The V-51 dialog stays for unsaved work, for all three ways of leaving it. Its title is "Leave without saving?"; it says that the latest changes are not saved in this browser and will be lost, and in a conflict that the other saved version is kept. Its buttons are "Save file" (downloads and stays), "Cancel" and "Leave" (goes on). Focus starts on "Save file". It closes the Files dialog, which does not come back after Cancel. With persistence off, V-51's "Start a new file?" question is unchanged.

*V-158 amendment (2026-12-29, [V-158 contract](viz-v158-named-versions-contract.md), H1, H5):* the section has a second button, "Version history". When its "Open as new file" asks this question, that dialog stays open under it: Cancel gives it back, "Leave" closes it on the new file, or it says why the version did not open. For the other ways of leaving nothing changes.

**V66-H8 two tabs.** Two tabs may show different files without conflict. The same file in two tabs keeps V-43's rule. A file deleted in one tab while open in another gives the other a conflict at its next write, and "Save this version" stores it again under its name.

## 3. Packages

`@vector-studio/persistence-idb` gains `listDocumentKeys(options?: { indexedDB?, databaseName? })`, which returns `{ ok: true, keys }` (the string keys of the object store, in key order) or a `StoreFailure` (`persistence.unavailable`, `persistence.read-failed`), and closes its connection. It creates the database when absent, as `openDocumentStore` does. Nothing else in a package changes; the rest is in `apps/next-host`.

## 4. Acceptance criteria

- **V66-A1** `listDocumentKeys`: an absent database, several keys, a non-string key left out, no factory, a failed read. Unit test (fake IndexedDB).
- **V66-A2** H1: with only a V-43 `default` entry and no records, a page load restores it, leaves its raw value unchanged, and lists it as "Untitled". Invalid JSON, wrong types and a throwing `localStorage` in the records lose no file. A camera written after another tab's rename keeps the new name. Unit test.
- **V66-A3** H2: each step of the order, a tab whose file was deleted, two tabs on two files, `default` absent with no records, and storages that throw; an edit made during the listing is unsaved and kept. A session disposed during the listing or during a switch (strict mode) attaches nothing. Unit test.
- **V66-A4** H3: a moved camera comes back after a flush with no timer run; each file has its own; an invalid camera is ignored; a failed restore leaves the record; a camera move just before a switch goes to the old file only. Unit test.
- **V66-A5** H5, H6: open, new, and open from text leave the raw value of the earlier entry equal to its last document, also when the edit was still pending or was made during any awaited step; undo is empty; the new entry is stored; a refused or conflicted write returns "unsaved" and changes nothing until forced, and then the earlier entry keeps the other version; "Leave" for one document does not cover a later one; choosing the current file with an edit pending changes nothing; a chosen file saved by another tab while the question is open opens in its newer version; a missing entry and a document the editor refuses change nothing and leave autosave attached; a corrupt entry is reported and kept, over a blank document; New file after a failed restore; a document opened from text is unsaved until written, a failed first write included; two overlapping requests do not mix files. Unit test.
- **V66-A6** H4: rename, the length and empty rules, delete, a delete refused after another tab's save, and no delete of the current file. Unit test.
- **V66-A7** browser, on `/`: draw, New file, draw something else, open the first from the list and find its drawing; zoom and pan, reload at once, and find the same zoom and position; rename, reload, and find the name; delete another file, which is gone after a reload; Open file adds a file; the conflict question appears and Cancel keeps the work; Escape in a rename keeps the dialog open; focus returns to the canvas after a pointer choice (V-57). Playwright spec `tests/v66-stored-files`, headless in the cloud and in headed Chrome and Edge on the main PC. A screenshot of the section and the dialog is attached.
- **V66-A8** the unit suite and `test:v43-autosave`, `test:v51-new-document` (its A4 cases amended to H6 and H7; V51-A3 stays as a test of `startNewDocument`, which persistence off uses), `test:v55-duplicate-page`, `test:v57-canvas-focus`, `test:m5-next-host` and the `persist=1` test of `v32-image-flow` pass.

## 5. Disclosures

- Names, times and views are in `localStorage`. If only that is cleared, the files stay but are called "Untitled".
- The recorded view is the canvas's top left corner and zoom, one per file. In a window of another size the same corner is shown, not the same centre. With one file in two tabs, the last camera moved is kept.
- Browser storage is still limited and can be evicted; "Save file" stays the durable copy. The dialog does not show sizes. (Since V-158 the Version history dialog shows the sizes of the file's versions and how much room the site uses.) A write that does not fit fails with its code, as before.
- A delete can be undone only while the list stays open (V-76). A tab that shows the deleted file is told only at its next write. A blank file left behind stays in the list until deleted.
- A rename in another tab shows on this tab's button only once the list is read.
- An earlier build of the page (a rollback) sees only `default`; the other entries stay.
- An image still being read when the file changes may land in the newly opened one (V-51's disclosure).
- With one file in two tabs, the page last shown in either is the one that opens, maybe with the other tab's camera (V-128). An earlier build of the page and the M8 layout with `?persist=1` (on `default`) save the entry's page but not the record's, so back in the studio the older recorded page opens.
- The M8 layout with `?persist=1` has no records, so there a page change still needs its save to survive a reload (V-128).

## 6. Questions (adopted as recommended, 2026-12-24)

- **V66-Q1 shape.** (a) a list of named files (recommended: nothing is replaced any more). (b) one "previous document" slot, which the second New file would drop. Adopted (a).
- **V66-Q2 Open file.** (a) adds a file (recommended: today it silently replaces the stored work). (b) replaces the current one. Adopted (a).
- **V66-Q3 names, times and views.** (a) `localStorage` beside the entries (recommended: no schema or database version change, and synchronous, so the last view survives a reload). (b) a second object store: a new database version, which closes the store under any tab still open on the old build. (c) a document name field: a schema version. Adopted (a).
- **V66-Q4 place.** (a) the left sidebar (recommended: the top bar has no room, V-52). (b) the top bar. Adopted (a).
- **V66-Q5 the tab's file.** (a) `sessionStorage` (recommended: `/` stays the address). (b) a `?file=` address, which could be bookmarked. Adopted (a).

## 7. Documents and record

This item updates `docs/requirements.md` (Persistence: several files, and position and zoom are restored, selection, hover and panel state are not; the V-51 line on asking before a replacement), dated notes in the V-43, V-51 and M5 (sections 3 and 5.1) contracts, and the V-66 track row.

- V-128 (2026-12-26, [#715](https://github.com/npclown/vector-studio/pull/715)): headless Chromium `test:v66-stored-files` 14 of 14 PASS; its V-128 case failed before the fix. Diff review at `c345bcd`: READY WITH FOLLOW-UPS, no blocking finding; two should-fix (a test that a page stays with its own file, the M8 layout's disclosure) and the nits on tests and two tabs applied. Not applied: if the browser refuses `localStorage` writes, an older recorded page goes on opening. Headed Chrome and Edge on the main PC at `0fc86bf8`, both together: 68 of 68 PASS (`test:v66-stored-files` 28, `test:v43-autosave` 10, `test:v51-new-document` 12, `test:v97-page-reorder` 18). A scripted page change and immediate reload kept the page 6 of 6 times per browser; on main `39de6ca2` all 3 changes to Page 1 were lost.
- Contract review r1 (2026-12-24): NOT READY, three blocking findings (the old document under the new key, edits during awaited steps, an opened document counted as saved), ten should-fix and five nits; all applied in r2.
- Contract review r2 (2026-12-24): NOT READY with one blocking sentence (choosing the current file), seven should-fix and six nits; all applied in the reviewer's wording, for which the reviewer asked no third review.
- Container run (2026-12-24, Node 24.24.0, headless Chromium), all PASS: `test:unit` 6,948 and `test:v66-stored-files` 8 after the review fixes; `test:v51-new-document` 6, `test:v43-autosave` 5, `test:v55-duplicate-page` 1, `test:v57-canvas-focus` 11, `test:m5-next-host` 5, `test:v46-topbar` 17. Screenshots at 1280 px, drawn with SwiftShader: [section](../evidence/v66/section-1280.png), [dialog](../evidence/v66/dialog-1280.png).
- Diff review (2026-12-24, at `b2f7ced`): READY WITH FOLLOW-UPS, no blocking finding; four should-fix (a rename dropped after a failed restore, a stale record after a discard, a held Enter in the dialogs, the `v32-image-flow` record) and nine nits; all applied but one: a view recorded for a file deleted in another tab leaves a harmless record.
- Headed record (main PC, 2026-12-24, at `ce6c820`, Chrome and Edge): 75 of 76 PASS. Per browser: `test:v66-stored-files` 8, `test:v51-new-document` 6, `test:v55-duplicate-page` 2, `test:v57-canvas-focus` 11, `test:m5-next-host` 5, `V32-A08 paste` 1; `test:v43-autosave` 5 in Chrome and 4 of 5 in Edge.
- The failure, V43-A6 with a second tab, is a timing weakness of that test. Repeated 30 times it also failed on `main` (`c9133e2` passed 22, `ce6c820` 17). Both tabs drew the same first rectangle; when autosave ran before the second one, the entry equalled this tab's document, which V43-S1 takes as known. No work is lost then, since this tab's document holds all of the other tab's. A 900 ms pause between the drawings reproduced it in the cloud every time; the test now draws the first rectangle elsewhere and passes with that pause. Headed at `a453c88`: `test:v43-autosave` 5 of 5 in each browser, and that test repeated 15 of 15 in each. V66-A1 to A8 are met.
