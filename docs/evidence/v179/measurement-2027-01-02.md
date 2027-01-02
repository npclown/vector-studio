# V-179 autosave cost (measurement, 2027-01-02, main 7329d5b)

Not a performance claim: cloud container (Xeon 2.1 GHz, 4 cores), headless Chrome for Testing 159, production build, no WebGPU drawing, 5 saves per case, medians. Photos are generated 12 MP JPEGs of 3.4 MB. "Korean" means that the document holds one text layer with Hangul. Script: [measure-autosave.mjs.txt](measure-autosave.mjs.txt), kept as text as it was run (its linted successor is [measure-saves.mjs](measure-saves.mjs); results after the change are in the [record](record.md)).

| Document | Text, Mi chars | Page blocked per save, ms | Edit-to-stored work, ms | Disk written per save, MiB |
| --- | --- | --- | --- | --- |
| 100 layers | 0.09 | under 50 | 2 | about 0 |
| 1,000 layers | 0.89 | under 50 | 7 | 0.1 |
| 10,000 layers | 8.9 | 95 | 61 | 0.6 (compresses; the rectangles are alike) |
| 1 photo, Korean | 4.5 | 50 | 84 | 6.6 |
| 3 photos, no Korean | 13.2 | under 50 | 96 | 13.2 |
| 3 photos, Korean | 13.2 | 150 | 241 | 19.6 |
| 10 photos, no Korean | 43.9 | 170 (two blocks) | 284 | 43.9 |
| 10 photos, Korean | 43.9 | 622 (115 + 507) | 799 | 65.2 |
| 30 photos, Korean | 131.5 | 1,980 (about 400 + 1,550) | 2,489 | 195.7 |
| 10,000 layers, 3 photos, Korean | 22.1 | 327 | 340 | 20.7 |

"Page blocked" is the sum of the browser's long tasks (50 ms or more) during a save. "Edit-to-stored work" runs from the end-stage JSON.stringify to the end of the transaction, without the ordering of the document before it and without the 500 ms wait, so it can be below the blocked time.

Continuous editing (one new rectangle every 300 ms for 6 s, at most one save per 2 s): with 10 photos and Korean, 1.4 s of 6 s blocked; with 30 photos and Korean, 3.9 s. With autosave off (10 photos without Korean; 10,000 layers) no gap over 50 ms.

Each save also reads the whole stored entry back to compare it (V43-S1). Main cause of the Korean cost: one non-Latin-1 character makes the whole string, images included, two bytes per character.
