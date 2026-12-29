# V-155 record: an outline view and a pixel grid

Contract: [V-155](../../plans/viz-v155-outline-view-pixel-grid-contract.md).

## U1, cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, base main cf18799a (the contract, [#780](https://github.com/npclown/vector-studio/pull/780)).

| Check | Criterion | Result |
| --- | --- | --- |
| `v155-outline-commands.test.ts` (16) | A01, commands and queries only; actions, keys and names are U2's | passed |
| `v155-outline-scene.test.ts` (28) | A02, A04 | passed |
| `v155-outline-random.test.ts` (5) | A03: 400 random documents with fixed seeds, each kind of shape, line, text, frame and instance compared at least 5 times on the page and inside instances, components and sets on the page; every fill path of the export scene is accounted for | passed |
| The whole unit suite, `vitest run`, before the review and the export fix; the whole suite after them runs in CI on the pull request | CI | 11,798 passed, 20 skipped, 2 failed: the export lists of `m8-u3-ui-api.test.ts`, since `ui` did not re-export the two new types; that file passed after the fix |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |

No browser test ran: nothing on the screen uses the flags or the query before U2. No cost was measured, and none is claimed (A08 records it on the main PC with U2).

Two readings of S2 follow the canvas. A truncated text in edit mode is whole also in the instances that show that same text unchanged (V115-T5). A boolean whose sources a gesture began flat is placed by its fitted path, as it is drawn (V129-D1).

## Review, 2026-12-29 KST

Independent reviewer at 57f8ddc4: READY WITH FOLLOW-UPS, no wrong content found; 27 changes to the code in a copy, of which the V-155 and V-115 tests caught 25. Applied: the same scene object after a font answer that changes no text of the page, and the same runs with more than 10,000 different texts (both were built again before, against S4); tests for an instance whose radii follow its variable mode (one of the two changes that survived), for an edited text shown by an instance, and for S3 from the export scene's side; a redundant freeze removed (the other); more exact words here. After a font answer that needs all layouts again, texts beyond the 10,000 that the layout cache holds get new runs though they look the same.

For U2: a text port whose `layout` throws makes `outlineScene` throw, as `exportScene` does.
