# V-53 contract: flip horizontal and vertical

Status: DONE 2026-12-23 (#617; record in section 7), adopted 2026-12-23 (추천안 자동 채택), Full tier (a public command, two default shortcuts and user-visible behaviour). Visualization-track item [V-53](d9-visualization-track.md#status-index). The user approved it on 2026-12-23 ("어 진행해", on the coordinator's list that names flipping left-right and up-down).

Today a shape flips only when a resize handle is dragged past the opposite side (V-24, [M1 contract, section 4.4](mvp-m1-document-v2-contract.md)). This item adds a command that flips the selection in place, and reuses V-24's mirror rules (`reflectNode` and `mirrorContent` in `resize.ts`). The document schema does not change: a flip is baked into the content. V-24's resize flip shares the size-0 rule of E3.

It amends the [M2 contract](mvp-m2-interaction-contract.md) (sections 4.3 and 7), the M1 contract's section 4.4, [`requirements.md`](../requirements.md) and [`host-api.md`](../host-api.md) (the last with the implementation).

## 1. What the user can do

- Select one or more layers and flip them left to right or top to bottom, with a button beside the rotation field, from the right-click menu, or with Shift+H and Shift+V (Figma's shortcuts).
- The selection stays where it is: it turns over inside its own selection box, and flipping twice gives back the original (sections E3 and E5 name the exceptions).

## 2. The command

**V53-E1.** `flipNodes { ids, axis: 'horizontal' | 'vertical' }`. `horizontal` swaps left and right, `vertical` swaps top and bottom, in page space. Checks and their order follow the other arrange commands (M2 section 4.4): `/ids`, `/axis`, then `editor.unknown-node`. A listed descendant of a listed node is ignored. It returns empty `ids`, is one undo step, and is a relative command: inside a gesture it goes through `replace`, never `update`.

**V53-E2 placement.** The mirror line goes through the centre of the union of the nodes' boxes (`boundsOf`, the V-26 content boxes, so a curve turns over inside its visible box). Every root is reflected about that line through its own parent space, so nodes of different and rotated parents mix freely. A node at page angle θ gets −θ. A root flipped about its own box, when it is no group and its box is its frame, keeps its exact `x` and `y`, without rounding; the general formula and a group's refit may round in the last digits.

A root that auto layout places does not count in that union, because the layout would put it back while the others moved across it. A direct child of an auto-layout frame turns over about its own box. Roots that reach an auto-layout frame through groups and mask groups only turn over about the union of the listed roots with the same parent group.

**V53-E3 content.** What mirrors is V-24's list: path and line points, the four corner radii, fill and stroke gradients, and a container's children, whose `start` and `end` constraints swap on that axis when the container is a frame or symbol. In addition, a variant that is itself a flipped root has its content mirrored (an extra `mirrorContent` call; `reflectNode` still skips variants, so V-24 keeps its behaviour); as a member of a flipped set it is only moved (V-37). An axis of size 0 keeps a node's paints and a path's or line's points, so a vertical flip of a horizontal line changes nothing. Flipping a symbol changes its instances, as any edit of the source does. A mirrored gradient that came from a colour style loses that binding (V39-E4), and a second flip does not bring it back; that happens also when the mirrored gradient looks the same.

**V53-E4 what does not mirror.** *Amended 2026-12-24 by [V-67](viz-v67-flip-content-contract.md): image fills, text and instance content mirror too, so only custom nodes keep their direction.* The model has no flip field, so image fills, text, instance content and custom nodes keep their own direction. They still move and take the reflected angle. A property override of an instance, such as its own gradient, is instance content. An image fill in an unrotated rectangle therefore looks the same after a flip (the V32-M6 limit). Shadows, layout grids and auto-layout padding keep their values.

**V53-E5 auto layout.** A flip never reorders the children of an auto-layout frame: the layout pass puts them back in their order, and only their own content is mirrored. This holds both for flipped children and for a flipped auto-layout frame (V-34 section 4.1: a flip makes no drop-order candidate). The layout places a path by its whole frame, handles included, so a curve that is off-centre in its frame shows shifted inside its slot after a flip.

**V53-E6 no change.** The finished nodes are compared by value with the originals. When all are equal, such as a solid rectangle with equal radii flipped alone, the command returns the document itself and nothing is recorded (M2 section 4).

**V53-E7 locked layers.** They flip like any other: commands never refuse a locked node (V31-E4), and align and reorder behave the same. The key action does not filter them either (unlike `nudge`).

## 3. Shortcuts

**V53-K1.** A keymap action `flip { axis }`, bound by default to `Shift+H` (horizontal) and `Shift+V` (vertical). It acts on the selection; with nothing selected it is a consumed no-op, and a key repeat is consumed without flipping again. `axis` is required (`editor.invalid-keymap` at `args` otherwise). In text editing the keys type as usual. In path editing they flip the whole path; the mode and the selected points stay.

## 4. Controls

**V53-U1 panel.** The Transform section's grid has an empty cell beside the rotation field. It holds two icon buttons, 26 px square, `flip-horizontal` ("Flip horizontal") and `flip-vertical` ("Flip vertical"), so the panel gets no taller. The tooltip adds the shortcut. They are enabled for every selection, several layers and laid-out layers included. Each click sends one command with the whole selection, which stays selected. A refusal shows in `property-refusal`.

**V53-U2 note.** *Amended 2026-12-24 by [V-67](viz-v67-flip-content-contract.md): the note shows for custom nodes only and reads "Custom shapes keep their direction.".* When the flipped selection holds, at any depth, an image fill, text, an instance or a custom node, a successful click shows "Images, text, instances and custom shapes keep their direction." under the grid (`flip-note`, `role="status"`) until the selection changes. It shows also when the click changed nothing, since without it a flip of a lone image would look like a broken button. The shortcut and the menu show no note (a stated limit).

**V53-U3 menu.** The right-click menu gets a group after the reorder items: "Flip horizontal" and "Flip vertical" (`context-flip-horizontal`, `context-flip-vertical`), with their shortcuts.

## 5. Out of scope

Mirroring images, text and instances (needs a flip field in the schema, the renderer and both exports; the image case is the most useful follow-up), toolbar buttons, and flipping only the selected points of a path.

## 6. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V53-A01 | E1: failure order, one undo step, undo restores the document, ignored descendants, refused in a gesture `update` | Unit tests |
| V53-A02 | E2: exact results for one node, several nodes, a rotated node, nodes in rotated and different parents, a curve whose handles leave its box, and a free layer mixed with laid-out ones (direct, and in a group); the selection's box stays; flipping twice restores the document (to 1e-9 where the arithmetic rounds) | Unit tests |
| V53-A03 | E3 to E6: path, line, radii, gradient, group, frame constraints, a gradient from a style, a straight line, variant as root and in a set, image, text, instance, auto-layout child and frame, and no step without a change | Unit tests |
| V53-A04 | K1: both chords (also with a Korean layout), repeat, empty selection, text editing, path editing, a missing `axis`, a host rebinding | Unit tests |
| V53-A05 | U1 to U3: names, tooltips, commands, what triggers the note, the menu items | Unit tests (server render and model); the note appearing and clearing is in A06 |
| V53-A06 | On the real studio page: buttons, keys and menu items flip a triangle to its exact mirrored points, one undo restores it, both buttons share the rotation field's row inside the 280 px column, and the note appears for an image and clears on a selection change | `pnpm test:v53-flip`, headed Chrome and Edge on the main PC |
| V53-A07 | A flipped triangle's drawn pixels are mirrored on the WebGPU canvas | The same headed run |
| V53-A08 | `test:m2-next-host` (every default chord reaches the page; the spec gains the two chords) and `test:m8-next-host` pass | Headed on the main PC |

## 7. Record

- Contract review r1, 2026-12-23: NOT READY (a selection mixing laid-out and free layers collapsed; eight wording and rule gaps). All findings applied before implementation; the note for the shortcut and the menu stays a stated limit.
- Implementation, 2026-12-23, cloud container (Linux, Node 24.22.1): V53-A01 to A05 pass in `tests/unit/v53-flip.test.ts` (22 tests) with `m2-arrange`, `m2-keymap` and `v25-context-menu`. `test:v53-flip` 3/3 (pixel probes on SwiftShader), `test:m2-next-host` and `test:m8-next-host` pass as headless Chromium smoke runs, which are not the headed evidence for A06 to A08.
- Implementation review, 2026-12-23: NOT READY for a conflict with `main` and the pending headed run; no blocking defect in the command. Applied: a size-0 axis also keeps its paints, stronger path-edit and key tests, and wording. Kept as stated: no note for a flipped component set of plain shapes, whose variants only move.
- Implementation review r2, 2026-12-23, at `6f5cb44`: READY, four NITs (the wording of the size-0 rule applied; corner radii still swap on a size-0 axis, left as is).
- Headed run, 2026-12-23, main PC (Windows), at `6f5cb44`: Chrome and Edge each `test:v53-flip` 3/3 (V53-A06, A07), `test:m2-next-host` 6/6 and `test:m8-next-host` 18/18 (V53-A08). V53-A01 to A08 have evidence. The later sync with V-52, V-54 and V-55 was checked by unit tests, headless smoke runs and CI, not headed.
- Found in that run: Ctrl+Z is ignored right after a click on a panel button, because focus stays on the button. It also happens with Align left on `main`, and is handled as a separate item.
