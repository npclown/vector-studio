# V-150 record: a number changed by dragging its name

Contract: [V-150](../../plans/viz-v150-label-drag-contract.md).

## Cloud, 2026-12-29 (KST)

Linux container, no GPU: Node 24.22.1, headless Chromium, SwiftShader for WebGPU. Two rounds, both on V-149 U2: the first after the fixes of the first code review (#769 at 5b718025, main f637b37d), the second on the final code after the second review (#769 at 96d3c124, whose files are those of main e5124d22). The second round holds the rows marked so; the other suites did not run again.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:unit`, whole suite | A01, A02, A10 | Second round: 11,514 passed, 20 skipped. First round: 11,454 passed, 20 skipped, 1 failed: `m9-u1-text-field` reads the source of `TextField` and named the old state variable. The test names the new one now, and the file passed again |
| `pnpm typecheck`, `pnpm build`, eslint and prettier on the changed files | A10 | Passed in both rounds; `pnpm check:boundaries` in the first |
| `pnpm test:v150-label-drag` | A03 to A09 | Second round: 26 passed: 13 selections with every handle, and the number fields without one, in the [fixed list](../../../tests/fixtures/v150-names.json), 13 tests of the behaviour |
| m4 and m8 next-host, v34, v35, v39, v49, v57, v62, v77, v78, v83, v85, v86, v87, v92, v99, v109, v115, v131, v134, v146-panel-layout, v148, v149, e41 | A10 | 5, 18, 1, 3, 11, 6, 21, 6, 3, 3, 1, 3, 1, 8, 10, 3, 28, 4, 5, 7, 28, 4, 33 (1 skipped) and 8 passed |
| `pnpm test:v38-rulers` | A10 | 6 passed, 1 failed: "the Canvas section sets the background and grid colour" reads the canvas and needs a real GPU (`CaptureError: not-ready`), as in the V-92 record. NOT RUN here in effect; it belongs to the headed run |

[The studio during a drag of `W`](dragged-width.png), before the release: the field, the rulers and the canvas show the new width.

Faults of the product that the tests and the review found, all fixed: after a drag the field could show the number from before it, because React applied the clearing of a typed text after the new value (`TextField` keeps only a typed text now, and shows the document's value otherwise); Escape during a drag also dropped the chosen layer of an instance; a held Escape went on to the canvas; a text typed in "Layer text" was not committed before the drag.

Not covered by a test: a panel that is unmounted during a drag, since the studio always shows its panel. The refusal test makes the gesture refuse some widths itself, because no number of today's panels is refused within its rule. A touch and a pen are sent as events, not by a device.

The second review (READY WITH FOLLOW-UPS, no blocking finding) asked for more fields in the list (a gradient of a text, the effects of an instance's layer, a second stroke), for the start value to count as accepted whatever the field's parser says, and for a drag to end also when a listener throws. All applied before the second round.

## Headed, main PC

2026-12-29, 08:46 to 09:10 KST, at c1cd9de0, Chrome and Edge, 4 workers, port 4196, `--trace off`, the PC on its lock screen: 478 of 478 passed the first time, nothing skipped or repeated. Reported by the PC's session.

Each browser: v150-label-drag 26, v34 1, v35 3, v38 7 (its Canvas background test, which the cloud cannot run, included), v39 11, v49 6, v57 21, v62 5, v77 3, v78 3, v83 1, v85 3, v86 1, v87 8, v92 10, v99 3, v109 28, v115 4, v131 5, v134 7, v146-panel-layout 14, v148 4, v149 34, e41 8, m4-next-host 5, m8-next-host 18.

After it, main 69d08e99 (V-151 U1, engine commands) was merged in; the only conflict was a row of the track table. On the merged tree `pnpm typecheck` passed and the unit files of v92, v138, v149, v150, v151, m8-u6 and m9-u1 312 of 312; CI runs the rest. The browser suites did not run again.

Open: the user's hand check of the speed and feel of a drag with a real mouse.
