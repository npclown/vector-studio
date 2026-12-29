# V-43 contract: the studio keeps your work across a reload

Status: DONE 2026-12-23 (#607; headed record in section 7), Full tier (user-visible behavior; additive options and one code in `persistence-idb`). Visualization-track item [V-43](d9-visualization-track.md#status-index). The user approved the fix on 2026-12-23 ("전체 진행해", all nine items of the 2026-12-23 gap audit; this is fix 1). Questions V43-Q1 to V43-Q5 (section 6) are adopted as recommended under the user's standing instruction of 2026-10-24 (추천안 자동 채택, recommended option auto-adopted).

## 1. Diagnosis

M5 built IndexedDB autosave and restore but made it opt-in: M5-Q12 (a) turns it on only with `?persist=1`, so that the headed specs stay storage-free. The V-25 studio, added later as the default page for a person, kept that rule. A person who opens the page has no autosave, and a reload drops the document with no warning.

Turning M5 on by default exposes four gaps that M5 disclosed for an opt-in feature:

- After a failed open or restore, or a failed write, edits are not saved, and only a small `persist: error …` text says so.
- An edit made less than the debounce before a reload may not be written (M5 section 9, "Lost last edits").
- A restore replaces edits made before it ends, and clears undo (M5 section 5.3).
- Two tabs overwrite each other without notice (M5-Q7 (a)): a tab opened earlier can replace the work of a later one.

## 2. Behavior

**V43-H1 when persistence is on** (amends M5-Q12 and M5 section 5.3). `persistQuery(search)` decides, in this order:

1. `persist=1`: on, and it wins over `fixture=`, as before.
2. Any other `persist` value: off.
3. Otherwise on exactly when the page is the studio (`studioLayout`), has no `test=1` and has no `fixture=` key.

So `/` autosaves; every `?test=1` page (the studio specs with `layout=studio` included), `?bench=1`, `?layout=legacy` and `?fixture=` page stays storage-free unless it asks. A `?test=1&persist=1` page does change: it gets H2, H3 and H5 like `/` (A7 covers those specs). The database, key and envelope stay M5's, so work saved earlier with `?persist=1` is what `/` opens.

**V43-H2 leave warning.** While persistence is on (outside the bench) and there is unsaved work, `beforeunload` starts a flush and asks the browser for its leave prompt. The *baseline* is the document at page load, then each restored document (`committedDocument` after the load), then the exact document a successful write captured when it started. Documents are compared by object identity. Work is unsaved when at least one holds:

- the committed document is not the baseline (a pending or failed write, a conflict, edits after a failed open or restore);
- a write of a document other than the committed one is in flight (an undo during a write);
- the live document is not the committed one (a drag or text composition in progress).

Otherwise there is no prompt: not after a failed restore without an edit, and not for a page switch alone, even one refused as a conflict, since the active page is not work. The browser shows the prompt only after the person has interacted with the page.

*V-121 amendment (2026-12-25, [V-121 contract](viz-v121-newer-documents-contract.md)):* H3 and S1 do not hold for an entry saved by a newer version: a read that finds one does not become the known entry, a refused `write` or `clear` over one answers its newer-version code, and neither "Save this version" nor "Discard stored document" is offered for it (V121-F5, H4).

*V-158 amendment (2026-12-29, [V-158 contract](viz-v158-named-versions-contract.md), H9):* "Discard stored document" deletes the entry only of a file without named versions. With versions, or when they cannot be listed, it writes this tab's document over the entry, under the same conflict check.

**V43-H3 two tabs** (amends M5-Q7 (a)). A write goes through only if the stored entry is still what this tab last read or wrote (S1). Otherwise nothing is written, the entry keeps the other tab's work, and the status is an error with code `persistence.conflict`. Any conflict status offers **Save this version** and never "Discard stored document". Pressing it takes the entry's current value as known, attaches autosave if it is not attached, and writes this tab's document over the entry, a corrupt entry included: it is the person's explicit choice. If that read fails, the conflict stays, so the button can be pressed again. Reloading instead opens the other version, after the H2 prompt. Until one of the two is chosen, each later write is refused again. "Discard stored document" deletes the entry only if it is still what the failed restore read; otherwise it is a conflict as well.

**V43-H5 edits during the restore** (amends M5 section 5.3). If an entry exists but the live document is not the page-load document (object identity, so an undone early edit does not count) when the read ends, nothing is loaded and autosave does not attach: the status is a conflict with stage `restore`. The person's edits stay, the saved work stays, and H3's choice applies. This holds wherever persistence is on; the bench starts from an empty database, so it never meets it.

**V43-H4 status text.** The studio's status bar says, in place of the `persist: …` text: `Opening saved work` while restoring; `Autosave on (this browser)` for `empty`, `restored` and `saved`; `Not saved: changed in another tab` for a conflict, or `Not saved: earlier saved work exists` when its stage is `restore`; `Not saved: <code> <path>` for any other failure, in the error style and with `role="alert"`. "Discard stored document" stays as in M5. The M8 layout keeps `persist: …` (the M5 headed spec reads it) and gains the "Save this version" button.

## 3. `persistence-idb` (additive)

**V43-S1 `detectConflicts`.** `DocumentStoreOptions` gains `detectConflicts?: boolean`, default false, which leaves every existing behavior unchanged. When true, the store remembers the entry it knows: what its last completed `read` found (a text, an entry that is not a string, or absence; parseable or not), the text of its last successful `write`, or absence after `clear`. A new store knows absence, so a host reads before it writes over an entry. `write` and `clear` read the entry in their own readwrite transaction and compare inside that read's callback, so overlapping calls each see the result of the one before:

- `write`, the entry equals the text to write: no `put`, `{ ok: true, written: false }`, and the entry becomes the known one;
- the entry equals the known one: `write` puts, `clear` deletes, with their M5 results;
- otherwise nothing changes: `{ ok: false, code: 'persistence.conflict', path: '' }`, and the known entry stays.

A failed write keeps the known entry (an aborted transaction changes nothing). Two entries that are not strings count as equal. The skip without a transaction (M5 section 4.2) does not apply, since another tab may have written.

*V-158 (2026-12-29, [contract](viz-v158-named-versions-contract.md), P6):* `clear` takes an optional argument that says what becomes of the file's named versions. It is looked at only when the comparison above lets the clear run; a clear it refuses (`persistence.version-newer`, `persistence.versions-changed`) changes nothing and keeps the known entry. The bench's wrapper of `clear` (`e26-bench.ts`) passes no argument, and the bench gives none.

**V43-S2** `PERSISTENCE_ERROR_CODES` gains `'persistence.conflict'`, last.

The session (`apps/next-host/src/m5-persistence.ts`) turns `detectConflicts` on, except in the bench, whose write measurements (E26, M9) keep the M5 path. It gains `unsaved(): boolean` (H2) and `overwrite(): Promise<void>` (H3; does nothing unless the status is a conflict).

## 4. Acceptance criteria

- **V43-A1** H1: `persistQuery` for `''`, `?persist=0`, `?persist=1`, `?test=1`, `?test=1&layout=studio`, each with `persist=1`, `?bench=1`, `?layout=legacy`, `?fixture=x`, `?fixture=`, `?persist=`, `?bench=1&persist=1` and `?persist=1&fixture=x`. The M5-A08 assertion that `''` is off changes on purpose. Unit test.
- **V43-A2** S1: with two stores on one database, each row of the S1 list, a failed write that then retries, a non-string entry, a new store over an entry, overlapping writes, and a refused and an accepted `clear`; the entry's raw value checked after each. Without the option the M5-A04 tests pass unchanged. Unit tests (fake IndexedDB).
- **V43-A3** H2: `unsaved()` for each listed case: false at start, after a restore, after a write, after a failed restore without an edit and after a refused page switch; true for a pending write, an edit after a failed open, restore or write, a conflict over an edit, an undo during a write, and a drag in progress. Unit tests.
- **V43-A4** H3 and H5: two sessions on one database: the second writer is refused, the entry is unchanged, a later edit is refused again, `overwrite()` stores this session's document and autosave goes on, and the other session is then the one refused; `overwrite()` over a corrupt entry; a refused discard; an edit made before the read ends stays, as does the entry, until `overwrite()`; an early edit undone before the read ends restores as usual. Unit tests.
- **V43-A5** H4: the text of each status. Unit test.
- **V43-A6** browser: on `/` with no query, draw, wait for the save and reload: the shape is there and no prompt shows; an edit followed at once by a reload shows the prompt; `/?persist=0` creates no database; two tabs show the conflict and "Save this version" resolves it. Playwright spec `tests/v43-autosave`, in the cloud's headless Chromium (needs no GPU), and in headed Chrome and Edge on the main PC.
- **V43-A7** the specs that use `persist=1` still pass headed on the main PC: `test:m5-next-host`, and the reload tests of m4, m7 and `v32-image-flow`.

## 5. Disclosures

- The prompt cannot be shown when the page is killed (crash, power loss, a discarded or mobile tab) or before any interaction. Up to the M5-Q6 window (2 s, longer during a press or a text composition) can then be lost. The S1 read before the `put` adds one IndexedDB callback to the last flush, so a page being destroyed is less likely to finish it than in M5.
- The conflict check compares the whole entry, so a page switch in one tab also makes the next write of another tab a conflict. It errs on the side of asking.
- "Open file" replaces the document, as before, and now also the autosaved copy about half a second later, with undo cleared. In the studio it adds a file instead since V-66 (V66-H6).
- A known intermittent defect (README, "Known limitations": a drag stops applying and its release is lost) was seen twice, both times with an autosave write during the press. Its cause is not found; the 2026-12-23 audit's fix 2 works on a candidate. If autosave plays a part, more people meet it now. E26-U6a already holds autosave writes during a press.
- A restore keeps the default camera, so work far from the origin needs a zoom to fit. Superseded 2026-12-24 by [V-66](viz-v66-stored-files-contract.md) (V66-H3).
- Storage is one document per browser profile and origin; since V-66 the studio keeps several (V66-H1), and H1 to H5 here apply to the file on screen. The browser may evict it, or the person may clear it; "Save file" stays the durable copy.
- A reload no longer gives an empty document. There is no "New document" control; until one exists, a fresh start needs deleting the content, `?persist=0`, or opening a file. Listed as follow-up work, not part of this item. Done since by [V-51](viz-v51-new-document-contract.md).

## 6. Questions (adopted as recommended, 2026-12-23)

- **V43-Q1 fix.** (a) autosave on by default in the studio (recommended). (b) only a leave warning. Adopted (a), with the warning for what autosave cannot cover.
- **V43-Q2 fixtures.** (a) `?fixture=` stays storage-free (recommended: a fixture must not replace saved work). (b) persistence wins. Adopted (a).
- **V43-Q3 two tabs.** (a) refuse a write over an entry another tab changed and let the person choose (recommended, M5-Q7 (c)). (b) one writing tab by Web Locks: a forgotten open tab would leave the new one unsaved. (c) last writer wins, as M5. Adopted (a).
- **V43-Q4 edit then immediate reload.** (a) prompt while a write is pending (recommended: the write is not guaranteed to finish). (b) flush only. Adopted (a).
- **V43-Q5 spec pages.** (a) `?test=1` stays off (recommended: every headed spec keeps the page it was written for). (b) on everywhere. Adopted (a).

## 7. Documents and record

This item updates the requirement (`docs/requirements.md`, Persistence), dated amendment notes in the M5 contract (M5-Q7, M5-Q12, section 5.3) and the V-43 track row.

- Contract review r1 (2026-12-23): NOT READY, two blocking findings (a restore over early edits; an incomplete "unsaved" rule) and eight should-fix; applied in r2 (H5 added; H2 rewritten; guarded `clear`; "Save this version" always has an effect or stays; disclosures; A7 widened).
- Contract review r2 (2026-12-23): READY, two document corrections and five nits, all applied.
- Implementation review r1 (2026-12-23): READY WITH FOLLOW-UPS, no blocking finding; the three should-fix items (the drag defect disclosure, a failed read under "Save this version", the leave handler's flush) and the test and comment nits are applied.
- Headless Chromium in the cloud (2026-12-23): `tests/v43-autosave` 5/5 and the M5 next-host spec's smoke project 5/5.
- Headed record (main PC, 2026-12-23, at `e154522`, Chrome 159.0.8154.113 and Edge 159.0.4402.78), all PASS, per browser: `test:v43-autosave` 5, `test:m5-next-host` 5, the m4 and m7 `persist=1` reload tests 1 each, `V32-A08 paste` 1. A scripted check at `/` in a fresh profile, in both browsers: two shapes were there after a reload with no prompt, and a reload right after a third raised the prompt. A check by a person's hand: NOT RUN.
