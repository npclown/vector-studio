# V-117 contract: submenus in the layer row menu and the canvas menu

Status: ADOPTED 2026-12-25 (record in section 6). Full tier (user-visible behaviour). Visualization-track item [V-117](d9-visualization-track.md#status-index). The coordinator picked it on 2026-12-25 after the headed run of V-114 showed the cause: the layer row menu had grown to 28 items and was 958 px high, taller than a 900 px window, so it scrolled and its last item started outside the window ([V-114 record](viz-v114-star-panel-contract.md#6-limits-and-record)). The questions in section 4 take the recommended option (추천안 자동 채택).

The menus of [V-25 slice 10](../host-api.md) and [V-96](viz-v96-layer-search-menu-contract.md) show their items in one list. This item groups some of them in submenus so that both menus fit a window 720 px high. Every item, its test ID, label, shortcut, command and disabled rule stay as they are; no command, key or document format changes.

## 1. What a user can do

- The right click menu of a layer row and of the canvas is shorter: at most 18 and 19 items, where it had up to 28.
- Five items open a submenu beside the menu: **Copy/Paste as** (Copy as PNG, Copy as SVG, Copy style, Paste style), **Select same** (the V-102 items, for one selected layer), **Arrange** (the four orders and the two flips), **Path** (Outline stroke, Simplify path and the four booleans, each only when the selection takes it) and **Component** (Create symbol, Create instance, Detach instance, Combine as variants).
- A submenu opens when the pointer comes over its item or the item is pressed, and with ArrowRight, Enter or Space. ArrowLeft or Escape closes it and returns to its item.

## 2. Rules (`ui`)

**V117-S1 folding.** `withSubmenus(model)` in `context-menu-model.ts` takes the flat menu of `contextMenuItems` or `layerMenuItems` and gives the menu as shown. The items of a submenu leave their groups and stand, in their order, under one item with test ID `context-sub-<id>` (`copy-paste-as`, `select-same`, `arrange`, `path`, `component`) at the place of the first of them. A group left empty goes; neighbouring groups that hold submenu items only become one group. A submenu that would have no item is not shown, and one with a single item is still a submenu, so an item is always found in the same place. A submenu item is disabled when every item under it is. An item no submenu takes stays where it is, so the empty canvas's menu is unchanged. The two flat functions keep their results, and the command search (V-98) keeps listing every action by itself.

**V117-S2 opening and closing.** `ContextMenuView` shows the folded menu. A submenu item has `aria-haspopup="menu"` and `aria-expanded`, and a mark "▸" where a shortcut stands. Its submenu (`role="menu"`, named by the item's label, test ID `context-sub-<id>-menu`) opens when the pointer enters the item, without moving the focus, and when the item is pressed or ArrowRight, Enter or Space is pressed on it, with the focus on the submenu's first enabled item. One submenu is open at a time. It closes when the pointer enters another item of the menu, when the menu scrolls, on ArrowLeft or Escape in it (the focus returns to its item, and the menu stays open) and with the menu. In the submenu ArrowUp, ArrowDown, Home and End move between enabled items as in the menu; Tab closes the whole menu as it does there; a pick runs the item and closes both. Keys in a submenu do not reach the canvas. A press inside the submenu is not a press outside the menu.

**V117-S3 placing.** The submenu stands to the right of the menu, its top at its item's top; to the left of the menu when it would pass the right edge of the menu's bounds (the window for the layer menu, the canvas area for the canvas menu); moved up when it would pass the bottom; never left of or above the bounds. Higher than the bounds it scrolls. Both menus are now placed by their size rounded up to whole px, so a menu moved up no longer passes the bottom edge by a part of a px.

**V117-S4 unchanged.** V96-M3 and M4 and the canvas menu's pattern hold for the menu itself: first enabled item focused, Escape, Tab, a wheel outside, a press outside and a window blur close it, and the focus returns as before.

## 3. Out of scope

Submenus in other menus (zoom, toolbar), a delay or a "safe triangle" for a pointer that crosses other items on its way to the submenu, more than one level, type-ahead by letter, and any new item.

## 4. Questions, taken as recommended on 2026-12-25

- **V117-Q1 which items go in submenus.** (a, taken) The five groups of section 1, which brings both menus under 720 px with room to spare. (b) Only "Copy as" and "Select same", as first named: the layer menu would keep 24 items and still pass 720 px.
- **V117-Q2 the arrange orders.** (a, taken) All four go in "Arrange" with the flips; their keys still show there. (b) "Bring to front" and "Send to back" stay in the menu, as in Figma: two more items in each menu.
- **V117-Q3 where the folding lives.** (a, taken) In the view both menus share, from the flat model, so hosts, tests and the command search that read the flat list are untouched. (b) In `contextMenuItems`, which would change what a public function returns.
- **V117-Q4 a submenu with one item** (for example "Path" with only "Outline stroke"). (a, taken) Still a submenu, so the place of an item does not depend on the selection. (b) Shown in the menu itself.

## 5. Acceptance criteria

| ID       | Criterion                                                                                                                                                                                                                              | Evidence                                              |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| V117-A01 | S1: every flat item is kept once with its own state; the groups and the items under each submenu, in order; "Select same" and Rename in the layer menu; the disabled rule; a menu without such items is unchanged; at most 19 items | Unit `v117-menu-submenus`                             |
| V117-A02 | S2: the closed submenu item's markup, and none of its items in the menu                                                                                                                                                              | Unit `v117-menu-submenus`                             |
| V117-A03 | In a 1280 × 720 window the layer menu lies inside the window, does not scroll and shows its last item; a submenu opens by the pointer beside the menu and inside the window, closes over another item, and a pick runs and closes both; a press outside closes both | Browser `test:v96-layer-search-menu`, headed          |
| V117-A04 | By keyboard in the layer menu: ArrowRight, Enter, ArrowLeft, Escape, End, wrap, a pick by Enter, Tab; in the canvas menu: it fits, a submenu opens inside the window, and a key in it does not reach the canvas                         | Browser `test:v96-layer-search-menu`, headed          |
| V117-A05 | V96-A05 again expects the last item in the 900 px window without a key (the End press added under V-114 is taken back)                                                                                                                 | Browser `test:v96-layer-search-menu`, headed          |
| V117-A06 | `pnpm check` and `pnpm build` pass; the suites that pick a grouped item pass with the submenu opened first: v102, v104, v54, v53, v75, e41; v83 and m8 pass unchanged                                                                   | CI; headed                                            |

## 6. Limits and record

- A pointer that leaves a submenu item diagonally over another item closes the submenu before it is reached; a straight move to the side reaches it.
- A submenu opened near the top or bottom edge can be moved away from its item's height.
- Screen reader output and a Mac were not checked. The physical menu key and Shift+F10 open the menu as before (V-96's open hand check stands).
- As V-95 and the items after it, the contract and the implementation are in one pull request and were reviewed together, by the coordinator's process for the overnight work (a deviation from the Full tier's review before implementation).
