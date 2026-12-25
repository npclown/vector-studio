# V-116 record: what a document command costs on a large page

Item [V-116](../../plans/d9-visualization-track.md#status-index), light tier. The V-96 work saw each command get slower as a page grows, about 2 ms at 2,000 layers in the cloud, without looking for the cause.

## Cause

Measured at `main` d4c5d834 with a CPU profile of `setFrames` on one layer of a page of 2,000 rectangles (built `editor-core`, no renderer, cloud container). Four steps of every command visited every node of the document, whatever the command changed:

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

Raw records with every repetition: [before](cloud-before-d4c5d834.json) (its `dirty` flag is the measuring script alone, copied onto `main`) and [after](cloud-after-d26b7a6d.json).

## What is left

- A command still grows with the page, at about a third of the earlier cost. After the change 54% of a command at 2,000 layers is the one copy of the node record that a new document needs, since `DocumentV8.nodes` is a plain record. Removing it needs another shape for the stored nodes, which is a change of a public type and so a full-tier item of its own; it is not started.
- A document with component instances keeps the page walk of the expansion check on every command. Not measured here.
- The renderer's part of a command (the projector) is outside this measurement; E26 and E30 cover it.
- Creating a layer also copies the page's list of children, which grows with the page.
