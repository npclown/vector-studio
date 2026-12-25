# V-116 record: what a document command costs on a large page

Item [V-116](../../plans/d9-visualization-track.md#status-index), light tier. The V-96 work saw each command get slower as a page grows, about 2 ms at 2,000 layers in the cloud, without looking for the cause.

## Cause

Measured at `main` d4c5d834 with a CPU profile of `setFrames` on one layer of a page of 2,000 rectangles (built `editor-core`, no renderer, cloud container). Four steps of every command visited every node of the document, whatever the command changed. The profile itself is not committed; the independent review's own profile gave 28%, 23%, 16%, 13% and 15% for the first five rows.

| Step                                                                       | Share of the command |
| -------------------------------------------------------------------------- | -------------------- |
| `Draft.document` builds the node record from the draft's Map               | 27%                  |
| `new Draft` copies the node record into a Map                              | 24%                  |
| `deepFreeze` visits every node of the new record                           | 15%                  |
| `hasInstance` scans every node before the expansion check                  | 11%                  |
| Garbage collection of the copies                                           | 13%                  |
| The command itself (validation, rules, history, events), all other frames | about 10%            |

## Change

All inside `packages/editor-core`; no public type, command, event or document format changes.

- `Draft` keeps the base node record and its own writes (`node-table.ts`) instead of a Map copy. `NodeTable` reads, iterates and writes out as the Map did, key order included.
- `Draft.document` freezes only the nodes the draft wrote when the base's node record is frozen, which holds for every document the editor stores. A base that is not frozen is frozen in full as before.
- The expansion check remembers documents found without instances; a document made from one is scanned only in the nodes the edit wrote.

## Measurement

`node tooling/v116-command-cost.mjs` after `pnpm build`: the mean wall time of one `execute` over 300 commands, five repetitions after one untimed run, median of the five in ms. Cloud container (Linux 6.18, Intel Xeon 2.30 GHz, 4 logical cores, 16 GB, Node 22.24.0, not the pinned 24.22.1), 2026-12-25. These are exploratory numbers from a shared machine, not a reference run under `docs/benchmarks/README.md`, and no acceptance threshold depends on them.

| Scenario        | Layers | Before, d4c5d834 | After, d26b7a6d |
| --------------- | ------ | ---------------- | --------------- |
| move one layer  | 500    | 0.363            | 0.148           |
| move one layer  | 2,000  | 1.623            | 0.537           |
| move one layer  | 8,000  | 6.651            | 2.175           |
| style one layer | 500    | 0.357            | 0.134           |
| style one layer | 2,000  | 1.760            | 0.554           |
| style one layer | 8,000  | 6.698            | 2.256           |

On the main PC (Windows 10.0.26300, AMD Ryzen 7 3700X, 16 logical cores, 32 GB, Node 24.22.1), 2026-12-25 10:47 to 10:49 KST, the same script ran four times in the order `main` 718c8e7a, this branch 0c6a9c84, `main`, this branch. Median ms per command, first and second run:

| Scenario        | Layers | Before, 718c8e7a | After, 0c6a9c84 |
| --------------- | ------ | ---------------- | --------------- |
| move one layer  | 500    | 0.255, 0.245     | 0.046, 0.044    |
| move one layer  | 2,000  | 1.564, 1.612     | 0.772, 0.795    |
| move one layer  | 8,000  | 6.719, 6.607     | 3.113, 3.462    |
| style one layer | 500    | 0.240, 0.227     | 0.042, 0.042    |
| style one layer | 2,000  | 1.591, 1.549     | 0.775, 0.778    |
| style one layer | 8,000  | 6.560, 6.712     | 3.297, 3.227    |

So on the PC a command costs about a fifth to a sixth of before at 500 layers and about half at 2,000 and 8,000, where the copy of the node record weighs more than in the cloud. The [four PC records](main-pc-runs.json) are in run order, without the host name; their `dirty` flag comes from a Playwright port setting in the clones and from the script copied onto `main`, and no package source differed. These runs are exploratory as well: no browser is involved, and the environment was not recorded as a reference run needs.

The two cloud records were taken with the script as of d26b7a6d; the review then found that its style scenario changed nothing on most commands for an odd layer count, which is corrected and does not touch these even counts.

Raw records with every repetition: [before](cloud-before-d4c5d834.json) (its `dirty` flag is the measuring script alone, copied onto `main`) and [after](cloud-after-d26b7a6d.json).

## What is left

- A command still grows with the page: at 2,000 layers and more it costs about half of before on the main PC and about a third in the cloud. In the cloud profile after the change, 54% of a command at 2,000 layers is the one copy of the node record that a new document needs, since `DocumentV8.nodes` is a plain record. Removing it needs another shape for the stored nodes, which is a change of a public type and so a full-tier item of its own; it is not started.
- A document with component instances keeps the scan for the first instance and the page walk of the expansion check on every command. The review measured one such case, one instance after 2,000 layers: 2.35 ms before and 1.26 ms after, one run each.
- The renderer's part of a command (the projector) is outside this measurement; E26 and E30 cover it.
- Creating a layer also copies the page's list of children, which grows with the page.

## Review

Independent review at 4b72b9d2, 2026-12-25: READY WITH FOLLOW-UPS, no blocking finding. Its probes: a shadow Map beside every `NodeTable` in 210 unit test files (44,913 drafts, no mismatch, every finished document frozen), the instance shortcut against a full scan (55,933 checks, no disagreement), and 150 random sequences of 120 commands on `main` and on this branch with equal results, events, documents and key order. Its random sequences did not include text, images, styles, variables or extension nodes. Follow-ups taken: the script's odd-count fault, a test that a document with an instance is never remembered as one without, and two corrections of this record.

## Headed run

Main PC, 2026-12-25 10:41 to 10:47 KST, at 0c6a9c84 (this branch synced with `main` 718c8e7a, V-113): 92 of 92 in one round in Chrome and Edge, each v37 1/1, v47 2/2, v78 3/3, v108 2/2, v112 3/3, v101 3/3, v55 2/2, v53 5/5, v34 1/1, m8 18/18, m2 6/6. All input was Playwright's to its own page.
