# V-76 contract: saved files carry the document's name, and a delete can be undone

Status: done (2026-12-24, PR #640), Full tier (user-visible behavior). Visualization-track item [V-76](d9-visualization-track.md#status-index), a follow-up of [V-66](viz-v66-stored-files-contract.md) picked under the user's request of 2026-12-24 to keep starting new work with the recommended options. Questions V76-Q1 to V76-Q3 (section 5) are adopted that way (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

V-66 gave documents names, but "Save file" still downloads `document.vstudio.json` for every one, so several downloads cannot be told apart. Deleting a stored file is final after one question.

## 2. Behavior

It applies where the browser stores files (V66-H1). Elsewhere (`?persist=0`, the M8 layout, the bench) "Save file" keeps `document.vstudio.json` and there is no list.

**V76-H1 "Save file".** The download is named `<name>.vstudio.json` after the file on screen, from the top bar and from the "Leave without saving?" question. The characters `\ / : * ? " < > |` and control characters become `-`. The content does not change; the name is not in it.

**V76-H2 "Open file".** The new file takes the chosen file's name without `.vstudio.json` or `.json` (V66-H6), and now also without the number a browser puts into a repeated download, as in `Logo.vstudio (1).json` or `Logo.vstudio(1).json`. Only one such ending is taken off. A name that is taken gets a number, as in V-66.

*V-121 amendment (2026-12-25, [V-121 contract](viz-v121-newer-documents-contract.md)):* an entry that became a newer version's before Undo is kept, and Undo ends as for a conflict (V121-H3).

*V-158 amendment (2026-12-29, [V-158 contract](viz-v158-named-versions-contract.md), H8):* Undo also puts the file's named versions back, whenever the file has an entry afterwards, an entry of another tab or a newer build included. If only the versions fail, Undo stays. Versions of more than 64 MiB together are dropped, and such a delete has no Undo.

**V76-H3 undo a delete** (amends V66-H4). The question is "Delete “name”?". After the delete the dialog says "Deleted “name”." with an **Undo** button, which has focus. Undo stores the document again under its own key with its name, last use and view, and lists it again.

- It is offered for the last delete only, until the dialog closes. A rename, another question or a second delete that fails leaves it in place. A delete that ends after the dialog closed offers no Undo; an undo already started completes.
- The record is read just before its removal, and put back only after the entry is written. If the browser refuses the record the file is back as "Untitled", and the dialog says so.
- If another tab has stored the file again meanwhile, that entry and its record stay, Undo goes, and the dialog says so. If the write fails otherwise, the dialog says so and Undo stays.
- After an undo focus is on the row's Delete, or on Close if Undo went without a row.
- An entry that cannot be read has no Undo. Only its question says "This cannot be undone.", and focus is on Close after the delete.

No package, schema, stored format or command changes. The change is in `apps/next-host`.

## 3. Acceptance criteria

- **V76-A1** H1 and H2: the download name for plain, Korean, forbidden-character and "Untitled" names; opening a download gives the name with those characters replaced, also when the name itself ends in `.json` or `.vstudio (1)`; `.json`, `.VSTUDIO.JSON`, `Logo.vstudio (1).json` and `Logo (1).json` (whose number stays, since it may be the person's). Unit test.
- **V76-A2** H3: after a delete and an undo the entry parses to the same document and page, and the record equals the old one; an entry another tab stored again stays, with its record; after a failed write the undo can be run again; a refused record is reported; an unreadable entry offers no undo. Unit test (fake IndexedDB).
- **V76-A3** browser: rename a file, save it, find the name on the download, open that download and find the name with a number; the download from the "Leave without saving?" question has the name too; delete, press Undo, open the file and find its drawing; focus as in H3; a closed and reopened dialog has no Undo. `?persist=0` still downloads `document.vstudio.json`. Playwright spec `tests/v66-stored-files`, headless in the cloud and in headed Chrome and Edge on the main PC. Its V66-A7 delete case is amended to the new question and focus.
- **V76-A4** the unit suite, `test:v51-new-document` and `test:m5-next-host` pass.

## 4. Disclosures

- The undo lives in the open dialog: a reload or a closed dialog ends it. There is no trash.
- When another tab stores the file again before the undo, the deleted version is lost.
- An undo right after another tab stored the very same document keeps that tab's name, last use and view, if it has any.
- An undone entry is written in the current format, so the text of one from an older version may differ, not its document.
- A browser may change a download's name further, for example a very long one.

## 5. Questions (adopted as recommended, 2026-12-24)

- **V76-Q1 keep the question before a delete.** (a) yes (recommended: the undo ends with the dialog). (b) delete at once and rely on undo. Adopted (a).
- **V76-Q2 how long the undo lasts.** (a) while the dialog is open (recommended: no stored state). (b) a trash with a time limit, which needs storage, a list and a clean-up. Adopted (a).
- **V76-Q3 the name inside the file.** (a) only in the file's name (recommended: the envelope stays as it is). (b) a name field in the envelope, a new format version. Adopted (a).

## 6. Documents and record

This item updates `docs/requirements.md` (Persistence), notes in the V-66 contract (H4, H6 and section 5) and the M5 contract (section 3), and the V-76 track row.

- Contract review (2026-12-24): NOT READY, two blocking findings (a criterion that could not pass; the record and a conflict on undo), six should-fix and five nits; all applied, for which the reviewer asked no second review.
- Cloud checks (2026-12-24): format, lint, typecheck and boundaries pass. The full unit suite ran once: 7,080 of 7,085 passed; the five failures (four from a mistake in the new tests, one from the M8 row's pinned source text) were fixed and their two files then passed (75). Headless Chromium: `test:v66-stored-files` 11, `test:v51-new-document` 6, `test:v43-autosave` 5, `test:m5-next-host` 5. The deleted file's Undo: [screenshot](../evidence/v76/undo-1280.png).
- Diff review of `c61cc90b` (2026-12-24): READY WITH FOLLOW-UPS, no blocking finding. Applied: a delete pressed twice lost the name on undo; an undo that ended late could remove a newer Undo; the V-66 disclosure; browser cases for a failed, refused and conflicting undo, an unreadable entry and a dialog closed meanwhile; clearer messages, a description on the Undo button and a fresh list after reopening. Afterwards typecheck, lint, the two unit test files (77) and headless `test:v66-stored-files` 13 and `test:v51-new-document` 6 pass.
- Headed run on the main PC (2026-12-24) at `aa2714f1`, fresh clone: 48 of 48. Chrome and Edge each: `test:v66-stored-files` 13, `test:v51-new-document` 6, `test:m5-next-host` 5.
