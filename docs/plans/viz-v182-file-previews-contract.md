# V-182 contract: a preview picture for each file in "All files"

Status: APPROVED 2027-01-02 (KST) under the standing rule (independent contract reviews r1 NOT READY, r2 READY WITH FOLLOW-UPS, all applied; section 9). Full tier (user-visible behavior, two new options of the public functions `exportPng` and `exportJpeg` of `react`). Visualization-track item [V-182](d9-visualization-track.md#status-index), the first half of item 4 of the gap audit of 2027-01-02, taken by the coordinator under the user's standing instruction to keep going with new work (2027-01-02). The file name in the top bar, the second half, is not part of it. The questions of section 6 take the recommended option (추천안 자동 채택, recommended option auto-adopted, 2027-01-02).

## 1. Need

The dialog "Files in this browser" ([V-66](viz-v66-stored-files-contract.md)) lists files by name and time only. Most are called "Untitled 7" or so, and a person has to open one after another to find a drawing. Each row gets a small picture of the file.

**What does not change.** The document format, the envelope, the entries, images and named versions of the database `vector-studio-next-host`, its version, every rule of [V-43](viz-v43-default-autosave-contract.md), V-66, [V-76](viz-v76-file-names-contract.md), [V-158](viz-v158-named-versions-contract.md) and [V-179](viz-v179-stored-images-contract.md) about saving, opening and deleting except the flush of M2, the downloaded file, and `persistence-idb`. No preview exists where the studio keeps no files (`?persist=0`, `?test=1`, the M8 layout, the bench), and no database for them is opened there.

## 2. The preview and where it is kept

**V182-S1 what it is.** A preview is `{ image, background }`: a PNG `Blob` of everything on one page that an export draws, at most 192 × 128 pixels with the page's proportions of content kept, or null for a page on which nothing draws; and the page's background (`pageBackground`, so the default one where the page has none) as a CSS colour `rgb(r g b)` with integers from 0 to 255 (a page's background is always opaque). The page is the one on screen when the preview is made, which is the one the file opens on (V-128).

**V182-S2 a database of its own.** Previews lie in the IndexedDB database `vector-studio-next-host-previews` (version 1, one object store `previews`), under the file's key. It is a cache: every preview can be made again from its file, nothing else reads it, and deleting the whole database loses only pictures. No read, write, open or delete of a file waits for or follows from a request on this one; the only request on the files' database that does is the separate key listing of M5. A connection is closed after each request. An earlier build of the page does not know this database.

**V182-S3 failures are silent.** A preview that cannot be painted, stored, read or deleted (a refused database, a full disk, a browser without canvas filters, a stored value without a `Blob` or null as `image` and a background in S1's form) leaves the row without a picture or with the older one. It changes no status, shows no message, and never makes a save, an open, a delete or an undo fail or wait.

## 3. When it is made

**V182-M1 only of stored work.** A preview is made of the document on screen only while that document is the one stored: autosave is attached, the document was restored from or saved to the entry, the session's status is not an error, `unsaved()` is false, and the file's record (V66-H1) has no later `used` time than this tab's own last restore or save of it. So a conflict (also one that followed a page change alone, or an edit since undone), a failed write, "Leave", and a save or an opening by another tab that this one has not met never put a picture over the stored work's. The `used` time is looked at when the scene is taken and again before the picture is stored.

**V182-M2 three occasions.** It is made when the document or page differs from the one this tab last tried a preview of since the file came on screen; a failed try counts, so it is not repeated until something changes.

- *When the person pauses*: no document or session event for 5 seconds, no press on the canvas, and at least 60 seconds since this tab's last preview of this file, which the first one after the file came on screen does not need. So a file that had no picture gets one a few seconds after it is opened. If only the press or the spacing is missing it is looked at again until the preview can be made; if only the save is missing, the save starts the 5 seconds.
- *When the list opens*: after the rows are shown, the current file is flushed, without waiting for the stored pictures, and then its preview is made; a stored picture read later does not replace it in the row. The flush is the one of V66-H5; a failure shows in the status bar as any failed save does (this adds to V66-H4), and the rows wait for none of it. A picture made while the list is open, the left file's included, shows in its row at once. Only the row's picture changes then: the order, the words, the focus and an open rename or question stay.
- *When another file takes its place*: in step 3 of V66-H5, before the new document is loaded.

**V182-M3 order within a tab.** Of two previews of one file being made in one tab, the one started later is kept if it succeeds, whichever ends first. A delete of the file in this tab drops the ones still being made.

**V182-M4 when the work runs.** What is drawn (the export scene) is taken from the document at once, in the task of the occasion; on a change of file that is the only part in the switch's task. Images are read and decoded next, in later tasks. The painting starts at least 100 ms later, in a task of its own, and never while the canvas is pressed: it waits for the release, and the 100 ms then start again ([E26 contract](d9-e26-pointer-priority-contract.md), section 5). Nothing waits for it, and it holds no lock that a save needs. Each image is decoded to at most 768 pixels on its longer side (section 5), at most three at a time, so a file with many photos does not hold them all at full size.

`buildExportScene` takes its list of top-level nodes in time proportional to the nodes asked for and their depth, in the same pull request. Today it compares every such node with every other: 10,000 rectangles took about 4.5 s in one cloud run, nearly all of it there (a diagnosis, not a performance claim). What it returns does not change.

**V182-M5 delete.** After the entry is gone, its preview is deleted; the delete does not wait for that. The tab keeps the picture in memory if it could be read, and Undo (V76-H3) stores it again when the undo has put the entry back, and only if the file has no preview meanwhile. Where it could not be read the file comes back without a picture.

The picture is read and deleted in one transaction, and this tab's requests on the previews run in the order they were asked for, so an Undo's store follows the delete's.

*Clean-up.* A preview whose file has no entry (one deleted by an earlier build, for example) is deleted when a list opens. This runs after the rows are shown and nothing waits for it: the previews' keys are read, then the entries' keys are listed once more, in this order so that a file another tab has just created keeps its picture, and the previews without an entry are deleted. If the listing fails, nothing is deleted.

## 4. The list

**V182-L1** Each row starts with a box of 72 × 48 CSS pixels: the page's background with the picture centred in it, its proportions kept. It is part of the button that opens the file; beside the rename field and the delete question it stays but cannot be pressed. It is decoration, the page symbol of L2 too: hidden from assistive technology, so the row's controls keep their names, and no words are added. The picture's object URL is released when the picture changes or goes.

**V182-L2 without a preview** (a file not opened since this change, one saved by a newer version, one not stored yet, one whose preview failed) the box holds a grey page symbol in both themes. An empty page shows its background alone. The rows are shown before the pictures are read.

**V182-L3** Everything else of V66-H4 stays: order, words, focus, keys.

## 5. Packages

`@vector-studio/react`: `ExportPngOptions`, and so `ExportJpegOptions`, gain `fit?: Readonly<{ width: number; height: number }>`, in place of `scale`: the image is drawn at the largest scale in (0, 16] at which it is at most `width` × `height` pixels, and each image fill is decoded to at most four times the longer side of `fit` (and never larger than without `fit`). The pixel size is cut to `fit` where rounding up would pass it. A side that is not an integer from 1 to 16,384, or `fit` together with `scale`, rejects with a `RangeError`, as an image over the 2^27 pixel limit still does. They also gain `beforePaint?: () => Promise<void>`, called once after the images are decoded and awaited before the painting, with the images read in a later task than the call's; a rejection ends the export with it, and where nothing would draw it is not called. The scene is always taken at the call. Without these two nothing changes. `ui` passes the type `ExportPngOptions` on, so its types have them too. `editor-core` changes only inside `buildExportScene` (M4). No dependency, command, query, event or code is added. [host-api.md](../host-api.md) gets both options, and the exception that with `fit` an adjusted image (V-134) is adjusted after it was scaled down.

Everything else is in `apps/next-host`: a new module `v182-file-previews.ts` (free of React), the calls in `v66-stored-files.ts`, the box in `v66-files.tsx`, and its styles.

## 6. Questions (adopted as recommended, 2027-01-02)

- **V182-Q1 stored or made when the list opens.** (a) stored pictures (recommended). (b) read and draw every file each time: opening the list would read every document and photo. Adopted (a).
- **V182-Q2 where.** (a) a database of its own (recommended: no save, delete or earlier build can meet it, and it can be dropped). (b) beside the entries under array keys: one more kind of key that every write and clear of `persistence-idb` has to know. (c) `localStorage`: about 5 MB for all, shared with the files' names and views, and written synchronously. Adopted (a).
- **V182-Q3 files that have no picture yet.** (a) a page symbol until the file is next opened (recommended). (b) make them in the background: a second editor that loads every file, photos included. Adopted (a).
- **V182-Q4 which page.** (a) the page the file opens on (recommended: the picture is what one sees after the click). (b) the first page. Adopted (a).

## 7. Acceptance criteria

- **V182-A1** `fit`: the scale and pixel size for wide, tall, tiny (scale 16) and equal proportions, never a pixel over `fit`, sizes whose rounding would pass it included (a 187 × 1 scene in 192 × 128); the decode sizes, also of an image smaller than the limit; the refusals; `beforePaint` runs after the decodes and before the first paint call, and its rejection ends the export with the images closed; without both the recorded calls are as before. Unit test.
- **V182-A2** M4: for random trees and ID lists (nested, repeated, hidden, with ancestors and descendants both asked) `buildExportScene` answers a scene deep-equal to that of the old filter, kept in the test. The median time for 8,000 top-level nodes is at most 5 times that for the same 8,000 inside one frame, which has one top-level node (the old filter: far above 10 times). Unit test.
- **V182-A3** M1 to M4 with a fake clock and painter: nothing before 5 s of quiet, one after, none again without a change or after a failed try; the 60 s spacing within a file and none for the next file; an event, a press and a save that ends late put it off and it is then made without a further event; none while unsaved, in a conflict, after a conflict met by a page change alone, after an edit undone in a conflict, after another tab's save this tab has not met, after a failed restore or after dispose; on leaving, the picture is of the left document under the left file's key, the painting is not in the switch's task, and the switch does not wait for it; a press that starts during the decodes holds the painting until 100 ms after its release; none when "Leave" gives up work. Unit test.
- **V182-A4** S3: with a preview database that refuses to open, throws, or never answers, and a painter that throws, rejects or never ends: the list, saving, opening, New file, Delete and Undo answer as without previews, also when the flush of the opening list fails or never ends, and the files' database holds the same values. Unit test.
- **V182-A5** M3, M5: a late older picture does not replace a newer one; delete, undo, an undo that meets another tab's entry or picture, an Undo pressed before the preview's deletion has ended, a delete while the preview is being made; a preview without an entry goes when the list opens, one of a file created meanwhile stays, and a failed key listing deletes none; the files' database never holds a key of a preview. Unit test.
- **V182-A6** browser, on `/`: draw in two files, and the list shows both pictures, each with the colour drawn in it (pixels read back) on its page background; after a reload they are there again; an edit followed at once by New file shows in the left file's picture; a stored file without a preview shows the symbol, and a picture after it was opened; an empty page shows the background; Delete and Undo; the picture's press opens the file; names and roles of the row's controls are as before; a file with a photo; `?persist=0`, `?test=1` and the M8 layout with `?persist=1` create no preview database (the bench shares the M8 layout's branch, which attaches no stored files). Korean and dark theme screenshots attached. Playwright suite `test:v182-file-previews`, headless in the cloud and headed in Chrome and Edge on the main PC.
- **V182-A7** `test:v66-stored-files`, `test:v43-autosave`, `test:v51-new-document`, `test:v158-versions`, `test:v179-stored-images`, `test:v121-newer-documents`, `test:v30-export` and the dialog cases of `test:v162-theme` pass, and the unit suite.

## 8. Disclosures

- A tab closed within a minute of the last pause leaves a picture up to that much older; it is made again a few seconds after the file is next opened, or when the list opens.
- A picture shows what a PNG export shows, not guides, grids or the selection, with text in the fonts the browser has. Photos are drawn from a smaller decode, so a tightly cropped one looks soft and a strongly adjusted one may differ slightly from an export.
- If another tab or an earlier build saved a file, its picture is the older one until that tab makes one or the file is opened here. A tab whose file another tab has opened or saved since makes no picture until its own next save. A delete undone while a clean-up runs can lose its picture until the file is next opened.
- Pictures take room in the browser's storage, usually under 50 kB per file.
- Making one occupies the page briefly in a pause, when the list opens and when files change, longer in files of many thousand layers, and reading many photos takes several short moments.
- When Undo meets a file that another tab has stored again, its row keeps this tab's picture until the list is opened again.

## 9. Documents and record

This item updates `docs/requirements.md` (Persistence), a note in the V-66 contract (H4), [host-api.md](../host-api.md) (Export) and the V-182 track row.

- Contract review r1 (2027-01-02): NOT READY, four blocking findings (a conflict's old document could be pictured, the painting's task and a press, the order of the key listings, the spacing across files), ten should-fix and nine nits; all applied.
- Contract review r2 (2027-01-02): READY WITH FOLLOW-UPS, no blocking finding; three should-fix (the flush and the stored pictures, a quick Undo, the moment after a release) and seven nits, all applied in the reviewer's wording, for which the reviewer asked no third review. Its timing of 8,000 top-level nodes against the same in one frame: 2,556 to 25 ms before, 38 to 25 ms with a linear filter (one cloud run in Node, a diagnosis).
- Addition while implementing (2027-01-02): a picture made while the list is open shows at once (M2), because a file left just before with many photos may still be painting.
- Code review (2027-01-02, fresh context): READY WITH FOLLOW-UPS, no blocking finding; five should-fix (pictures decoded in a later task, this tab's own saves told from another tab's, three missing tests) applied. Delta review of `2a5c954`: READY; its two small remarks (a stricter test of unsaved work, one comment) applied.
- V-162's checks: `v182-file-previews.ts` joins the files whose colours are the page's own, and the recorded light colours of the file list gain the preview box.
- Headed Chrome and Edge on the main PC (2027-01-02). At `ff04ad23`, 646 of 648 passed in the first run: v66 14 + 14, v43 5 + 5, v51 6 + 6, v121 4 + 4, v158 18 + 18, v179 10 + 10, v162-theme 122 + 122, v30-export 133 + 133, and v182-file-previews 11 + 11 with one failure in each browser; a repeat of v182-file-previews failed twice, both in Edge. At `89944c56`, v182-file-previews passed 12 + 12 in one run.
- The failures were V182-A4 "the rows show and work while the browser refuses every save" and, in the repeat, "never ends every save" too: the test blocked saving before the picture of the file just left was stored. At `89944c56` the two tests failed in 16 of 80 repeats as written and in none of 80 with a wait for that picture, which came within 0.83 s. The tests now wait; V182-A6 "a file without a picture" had the same fault. No product code changed for this, and the committed wait itself ran in the cloud only.
- One cloud observation (headless Chromium, a diagnosis and not a performance claim): the preview of a file of 10,000 rectangles took one task of 55 ms, that of ten photos of 4000 × 3000 pixels none over 50 ms; 9 and 14 kB.
- Screenshots from the cloud: the list in Korean, [light](../evidence/v182/list-ko-light.png) and [dark](../evidence/v182/list-ko-dark.png), and [files without a picture](../evidence/v182/symbol.png).
