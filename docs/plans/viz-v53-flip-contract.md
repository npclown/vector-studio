# V-53 contract: flip horizontal and vertical

Status: DRAFT 2026-12-23, Full tier (a public command, two default shortcuts and user-visible behaviour). Visualization-track item [V-53](d9-visualization-track.md#status-index). The user approved it on 2026-12-23 ("어 진행해", on the coordinator's list that names flipping left-right and up-down).

Today a shape flips only when a resize handle is dragged past the opposite side (V-24, [M1 contract, section 4.4](mvp-m1-document-v2-contract.md)). This item adds a command that flips the selection in place, and reuses V-24's mirror rules (`reflectNode` and `mirrorContent` in `resize.ts`). The document schema does not change: a flip is baked into the content.

It amends the [M2 contract](mvp-m2-interaction-contract.md) (sections 4.3 and 7), [`requirements.md`](../requirements.md) and [`host-api.md`](../host-api.md).

## 1. What the user can do

- Select one or more layers and flip them left to right or top to bottom, with a button beside the rotation field, from the right-click menu, or with Shift+H and Shift+V (Figma's shortcuts).
- The selection stays where it is: it turns over inside its own selection box, and flipping twice gives back the original.

## 2. The command

**V53-E1.** `flipNodes { ids, axis: 'horizontal' | 'vertical' }`. `horizontal` swaps left and right, `vertical` swaps top and bottom, in page space. Checks and their order follow the other arrange commands (M2 section 4.4): `/ids`, `/axis`, then `editor.unknown-node`. A listed descendant of a listed node is ignored. It returns empty `ids`, is one undo step, and is a relative command: inside a gesture it goes through `replace`, never `update`.

**V53-E2 placement.** The mirror line goes through the centre of the union of the nodes' boxes (`boundsOf`, the V-26 content boxes, so a curve turns over inside its visible box). Every root is reflected about that line through its own parent space, so nodes of different and rotated parents mix freely. A node at page angle θ gets −θ. A single root whose box is its frame keeps its exact `x` and `y`, without rounding.

**V53-E3 content.** What mirrors is V-24's list: path and line points, the four corner radii, gradients, and a container's children, whose `start` and `end` constraints swap on that axis when the container is a frame or symbol. In addition, a variant that is itself a flipped root has its content mirrored; as a member of a flipped set it is only moved (V-37). Flipping a symbol changes its instances, as any edit of the source does.

**V53-E4 what does not mirror.** The model has no flip field, so image fills, text, instance content and custom nodes keep their own direction. They still move and take the reflected angle. An image fill in an unrotated rectangle therefore looks the same after a flip (the V32-M6 limit). Shadows, layout grids and auto-layout padding keep their values.

**V53-E5 auto layout.** A flip never reorders the children of an auto-layout frame: the layout pass puts them back in their order, and only their own content is mirrored. This holds both for flipped children and for a flipped auto-layout frame (V-34 section 4.1: a flip makes no drop-order candidate).

**V53-E6 no change.** When the result equals the document, such as a solid rectangle with equal radii flipped alone, nothing is recorded (M2 section 4).

**V53-E7 locked layers.** They flip like any other: commands never refuse a locked node (V31-E4), and align and reorder behave the same.

## 3. Shortcuts

**V53-K1.** A keymap action `flip { axis }`, bound by default to `Shift+H` (horizontal) and `Shift+V` (vertical). It acts on the selection; with nothing selected it is a consumed no-op, and a key repeat is consumed without flipping again. In text editing the keys type as usual.

## 4. Controls

**V53-U1 panel.** The Transform section's grid has an empty cell beside the rotation field. It holds two icon buttons, 26 px square, `flip-horizontal` ("Flip horizontal") and `flip-vertical` ("Flip vertical"), so the panel gets no taller. The tooltip adds the shortcut. They are enabled for every selection, several layers and laid-out layers included. Each click sends one command with the whole selection, which stays selected. A refusal shows in `property-refusal`.

**V53-U2 note.** When the flipped selection holds, at any depth, an image fill, text or an instance, a successful click shows "Images, text and instances are not mirrored." under the grid (`flip-note`, `role="status"`) until the selection changes. Without it, a flip of a lone image would look like a broken button.

**V53-U3 menu.** The right-click menu gets a group after the reorder items: "Flip horizontal" and "Flip vertical" (`context-flip-horizontal`, `context-flip-vertical`), with their shortcuts.

## 5. Out of scope

Mirroring images, text and instances (needs a flip field in the schema, the renderer and both exports; the image case is the most useful follow-up), toolbar buttons, and flipping only the selected points of a path.

## 6. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V53-A01 | E1: failure order, one undo step, undo restores the document, ignored descendants, refused in a gesture `update` | Unit tests |
| V53-A02 | E2: exact results for one node, several nodes, a rotated node, nodes in rotated and different parents, and a curve whose handles leave its box; the selection's box stays; flipping twice restores the document (to 1e-9 where the arithmetic rounds) | Unit tests |
| V53-A03 | E3 to E6: path, line, radii, gradient, group, frame constraints, variant as root and in a set, image, text, instance, auto-layout child and frame, and no step without a change | Unit tests |
| V53-A04 | K1: both chords (also with a Korean layout), repeat, empty selection, text editing, a host rebinding | Unit tests |
| V53-A05 | U1 to U3: names, tooltips, commands, the note, the menu items | Unit tests (server render and model) |
| V53-A06 | On the real studio page: buttons, keys and menu items flip a triangle to its exact mirrored points, one undo restores it, both buttons share the rotation field's row inside the 280 px column, and the note appears for an image and clears on a selection change | `pnpm test:v53-flip`, headed Chrome and Edge on the main PC |
| V53-A07 | A flipped triangle's drawn pixels are mirrored on the WebGPU canvas | The same headed run |
| V53-A08 | `test:m2-next-host` (every default chord reaches the page) and `test:m8-next-host` pass | Headed on the main PC |

## 7. Record

