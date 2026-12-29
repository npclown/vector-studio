# V-42 contract: align and distribute buttons

Status: DONE 2026-12-23 (#604; record in section 5), Full tier (user-visible behaviour). Visualization-track item [V-42](d9-visualization-track.md#status-index). Requested by the user on 2026-12-23 ("전체 진행해" on the coordinator's list, whose first missing feature is align and distribute buttons). It gives the product requirement "Align and distribute" ([`requirements.md`](../requirements.md)) its controls.

The commands exist: `alignNodes` and `distributeNodes` ([M2 contract, section 4.3](mvp-m2-interaction-contract.md), done in M2-U4), and the `align` and `distribute` keymap actions, which have no default chord. This item changes code in `packages/ui` only, and amends the panel order of the [M8 contract, section 7.3](mvp-m8-host-api-ui-contract.md) and the panel's description in [`host-api.md`](../host-api.md). It changes no command, keymap, schema, geometry or public export.

## 1. What the user can do

- Select two or more layers and line them up by their left edges, horizontal centres, right edges, top edges, vertical centres or bottom edges with one click.
- Select one layer inside a frame and align it to that frame the same way.
- Select three or more layers and even out the horizontal or vertical gaps between them. The outermost two stay where they are.
- See which of these apply: a button is disabled when the selection has too few layers, or when auto layout places them.

## 2. The section

**V42-U1 place.** `PropertyPanel` starts with an "Align" section, above the appearance panel, whenever at least one node is selected, so it needs no scrolling to reach (since 2026-12-28 the position follows it directly and the legend is not shown, [V146-O1 and R1](viz-v146-panel-order-contract.md#3-order); Figma puts these buttons at the top of its panel; the studio's artboard presets still come before the panel while the frame tool is active). It has one row (since 2026-12-29 a second one below it for several layers, [V151-P1](viz-v151-tidy-up-spacing-contract.md#6-panel-ui)): the six align buttons, a divider, then the two distribute buttons. The buttons are icons of the existing `Icon` set, 26 px square with 2 px gaps and no wrapping, so the row takes one line in the studio's 280 px column with a scroll bar. With nothing selected the section is absent.

**V42-U2 buttons.** Each click sends one command with the whole selection, so it is one undo step, and the selection stays.

| Test ID | Accessible name | Command |
| --- | --- | --- |
| `align-left` | Align left | `alignNodes`, `left` |
| `align-hcenter` | Align horizontal centres | `alignNodes`, `hcenter` |
| `align-right` | Align right | `alignNodes`, `right` |
| `align-top` | Align top | `alignNodes`, `top` |
| `align-vcenter` | Align vertical centres | `alignNodes`, `vcenter` |
| `align-bottom` | Align bottom | `alignNodes`, `bottom` |
| `distribute-horizontal` | Distribute horizontal spacing | `distributeNodes`, `horizontal` |
| `distribute-vertical` | Distribute vertical spacing | `distributeNodes`, `vertical` |

The tooltip is the name, followed by the shortcut when the host's keymap binds that action, as the toolbar does.

**V42-U3 enabling.** The *roots* of the selection are the selected nodes with no selected ancestor, which is what the commands act on.

- *Laid out.* All eight are disabled when auto layout places a root: the root is a child of an auto-layout frame, or reaches one through groups and mask groups only. The layout would put it back or reorder it (V-34 section 4.1); the panel's X and Y are read-only for direct children for the same reason. The exception is two or more roots that share one group as parent: they line up with each other inside it, wherever the layout then puts the group.
- *Align.* If not laid out, enabled with two or more roots, or with one root that has a frame, symbol or component set among its ancestors.
- *Distribute.* If not laid out, enabled with three or more roots.

The laid-out rule is deliberately simple: a selection that mixes laid-out and free layers is disabled although the free ones could move, and so is a hidden child of an auto-layout frame.

A locked node is moved like any other: commands never refuse a locked node (V31-E4) and the panel's X and Y already move it. A click that changes nothing (already aligned) records no undo step (M2 section 4).

**V42-U4 refusal.** A refused command shows its code in the section (`align-refusal`, `role="status"`) until the selection changes or a later click succeeds. `property-refusal` stays the status of the other sections, so one refusal shows once.

## 3. Out of scope

Default keyboard shortcuts (added by [V-94](viz-v94-shortcuts-contract.md) on 2026-12-24), context menu entries, a typed gap value ("tidy up"; both added by [V-151](viz-v151-tidy-up-spacing-contract.md) on 2026-12-29), aligning to a chosen key object or to the page, and showing the buttons in the top bar.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V42-A01 | The eight actions send the commands in the U2 table with the whole selection; enabling follows U3: one page-root node, one node in a frame (direct, and through a group), two, three, a selected parent with its child, auto-layout children (direct, one and two in a group, mixed with a free node), locked nodes. Each of the eight is one undo step and keeps the selection | Unit tests |
| V42-A02 | The panel shows the section first with a selection and not without one; names, disabled states and a host-bound shortcut in the tooltip | Unit tests (server render) |
| V42-A05 | A refusal shows its code, and clears on a selection change and on a later success (U4) | Playwright spec of A03, with a refusal forced through the test hook |
| V42-A03 | Through the real studio page: clicking align left, and distribute horizontal on three rectangles, gives the exact positions; one undo restores them; the row is one line inside the 280 px column | `tests/v42-align/v42-align.spec.ts`, `pnpm test:v42-align`, headed Chrome and Edge on the main PC |
| V42-A04 | `test:m8-next-host` still passes with the taller panel | Headed on the main PC |

## 5. Record

- Contract review r1, 2026-12-23: NOT READY (layers in a group inside an auto-layout frame were enabled; wording and evidence gaps). All findings applied before implementation.
- Implementation, 2026-12-23, cloud container (Linux, Node 24.22.1): V42-A01 and A02 pass in `tests/unit/v42-align-buttons.test.ts` (14 tests). The A03 and A05 spec passes 2/2 as a headless Chromium smoke run, which is not the headed evidence.
- Implementation review, 2026-12-23: READY WITH FOLLOW-UPS, applied (a cleared refusal came back on reselecting; the names are now asserted literally; symbol, component set, mask group and parent-with-child cases added).
- Headed run, 2026-12-23, main PC (Windows), at `80de8e2`: `test:v42-align` Chrome 2/2 and Edge 2/2 (V42-A03, A05); `test:m8-next-host` Chrome 18/18 and Edge 18/18 at both viewport heights, with the M8-N3 baseline (V42-A04). V42-A01 to A05 have evidence.
