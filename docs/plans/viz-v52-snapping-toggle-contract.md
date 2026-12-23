# V-52 contract: a Snap button in the studio

Status: DONE 2026-12-23 (#615), Full tier (user-visible behavior). Visualization-track item [V-52](d9-visualization-track.md#status-index). The user approved it on 2026-12-23 ("어 진행해", to the coordinator's proposal of a snapping on/off button). The choices in section 4 are adopted as recommended under the user's standing instruction of 2026-10-24 (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

Snapping can be turned off with the `setSnapping` command ([M2 contract, section 4.2](mvp-m2-interaction-contract.md#42-snapping)), but no control shows or changes it. A person can only hold Ctrl or ⌘ during each drag, or Shift, which also changes the shape.

## 2. Behavior

**V52-H1 button.** The top bar's view group gains **Snap** (`toggle-snapping`) after Rulers and Grids. It is pressed while `snapshot.snapping` is true and a press runs `setSnapping` with the opposite value. Its tooltip is "Snapping (hold Ctrl or ⌘ while dragging to pause it)", or "Snapping" while off. It adds no undo step and changes no document data.

**V52-H2 meaning.** The command's meaning is unchanged. Off stops snapping to objects, equal spacing, page guides, layout grid lines, path anchors and rotation angles. Shift's 15° rotation steps still work. Holding Ctrl or ⌘ does not turn snapping back on while it is off.

**V52-H3 top bar.** The button and its gap take about 45 px, so both V-46 breakpoints rise by 50 px, which leaves at least the room there was before: the name is hidden below 1590 px and the toolbar moves to its own row below 1490 px (V-51: 1540 and 1440).

The change is in `apps/next-host`. No package, command, shortcut, schema or stored format changes, and the M8 layout is unchanged.

## 3. Acceptance criteria

- **V52-A1** H1, in the studio: Snap starts pressed. After a press it is not pressed, the undo depth is unchanged, and a rectangle dropped 3 px from an aligned place stays there, also with Ctrl held. After another press the same drag lands on the aligned place. The button follows a `setSnapping` command. `test:v38-rulers`, headless in the cloud and in headed Chrome and Edge on the main PC. The rest of H2 is the existing command's behavior, which the unit tests `m2-snap` (objects, spacing), `v38-snap` (guides, grid lines) and `m2-rotate` cover.
- **V52-A2** H3 (amends V46-A01 and A02): `test:v46-topbar` passes with its boundary widths at 1590, 1589, 1490 and 1489 px and one more control counted, in the same places; the main PC's fonts decide.
- **V52-A3** `pnpm check` and `test:m8-next-host` pass.

## 4. Choices (adopted as recommended, 2026-12-23)

- **Place.** (a) beside Rulers and Grids, where its state is always visible (recommended). (b) an item in the zoom menu: no width needed, but the state is hidden, and "why does it not snap" is the question the button should answer. Adopted (a).
- **Shortcut.** (a) none (recommended: a new keymap action changes the public keymap, and Ctrl or ⌘ already covers a single drag). (b) a new action. Adopted (a).
- **Remembering it.** (a) on after every reload, like the Rulers and Grids defaults (recommended). (b) store it in the browser, which should then cover all three. Adopted (a).

## 5. Disclosures

- Windows from 1440 to 1489 px now show the two-row bar, and those from 1540 to 1589 px lose the "Vector Studio" name.
- Opening a file or starting a new one keeps the current setting.

## 6. Documents and record

This item updates `docs/requirements.md` (Editing behavior), the V-46 contract's status line (widths) and the V-52 track row.

- Order: the implementation was drafted before the contract review, to measure the button's width, so one independent review (2026-12-23) judged the contract and the diff together, with separate verdicts. This differs from the Full tier's order in `AGENTS.md`.
- Review: contract and diff both READY WITH FOLLOW-UPS, nothing blocking. Applied: a 50 px rise instead of 40 (less than the button takes), A1 narrowed and Ctrl added to its test, the test's drag no longer starts at the aligned place, and wording here and in the requirements.
- Container run (2026-12-23, Node 22.24.0, headless Chromium), all PASS: `test:v38-rulers` 7, `test:v46-topbar` 17, `test:m8-next-host` 18, and the format, lint, type and boundary checks. `test:unit`: 6786 of 6787, the one failure being `p3-b0r-identity`, the known Node 22 failure. Screenshot at 1600 px, on above off: [Snap](../evidence/v52/snap-on-off-1600.png).
- Headed record (main PC, 2026-12-23, at `c6213161`), all PASS, the same counts in Chrome and in Edge: `test:v46-topbar` 17, `test:v38-rulers` 7 and `test:m8-next-host` 18. V52-A1 to A3 are met.
- With the polygon tool on, the main PC's bar has about 53 px of spare room at 1590 px and 48 px at 1490 px before it would wrap.
- Merged with `6ad3b2ae` (V-50), headless in the container: the three suites pass with the same counts.
