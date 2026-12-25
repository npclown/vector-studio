import type { Frame } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type Modifiers,
} from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-113: a resize of one layer starts every drag update from the document before the drag
// (M2 contract, section 4.1), so a sizing an earlier update made fixed does not stay.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const red = { r: 1, g: 0, b: 0, a: 1 };
type XY = readonly [number, number];

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

const box = (x: number, y: number, width: number, height: number): Frame => ({
  x,
  y,
  width,
  height,
});

function pointer(target: Editor, kind: 'pointerdown' | 'pointermove' | 'pointerup', [x, y]: XY) {
  ok(target, { type: 'input', event: { kind, point: { x, y }, modifiers: none } });
}

/** A selected auto-layout frame that hugs one 40 by 40 rectangle: 50 by 50 with padding 5. */
function hugging() {
  const target = createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
  ok(target, { type: 'setSnapping', enabled: false });
  const outer = ok(target, {
    type: 'createFrame',
    frame: box(0, 0, 50, 50),
    fill: null,
    stroke: null,
  })[0]!;
  const child = ok(target, {
    type: 'createRectangle',
    frame: box(0, 0, 40, 40),
    fill: red,
    stroke: null,
    parent: outer,
  })[0]!;
  ok(target, { type: 'addAutoLayout', ids: [outer] });
  ok(target, {
    type: 'setLayout',
    ids: [outer],
    autoLayout: { direction: 'horizontal', gap: 0, padding: [5, 5, 5, 5] },
    layoutSizing: { horizontal: 'hug', vertical: 'hug' },
  });
  ok(target, { type: 'setSelection', ids: [outer] });
  return { target, outer, child };
}

const nodes = (target: Editor) => target.getSnapshot().document.nodes;
const sizing = (target: Editor, id: string) =>
  (nodes(target)[id] as { layoutSizing?: unknown }).layoutSizing;

describe('V-113: a resize of one layer does not keep what an earlier update changed', () => {
  it('leaves a hug frame as it was after a drag back to its start, with no undo step', () => {
    const { target, outer } = hugging();
    const before = target.getSnapshot();
    expect(before.document.nodes[outer]!.frame).toEqual(box(0, 0, 50, 50));
    pointer(target, 'pointerdown', [50, 50]);
    pointer(target, 'pointermove', [100, 80]);
    // While it is larger, both axes are fixed.
    expect(nodes(target)[outer]!.frame).toEqual(box(0, 0, 100, 80));
    expect(sizing(target, outer)).not.toEqual({ horizontal: 'hug', vertical: 'hug' });
    pointer(target, 'pointermove', [50, 50]);
    pointer(target, 'pointerup', [50, 50]);
    const after = target.getSnapshot();
    expect(after.document.nodes).toEqual(before.document.nodes);
    expect(after.history.undoDepth).toBe(before.history.undoDepth);
  });

  it('keeps an axis hugging that the drag ends without changing', () => {
    // A detour through a taller box, ending wider only: one move there gives the same.
    const through = (moves: readonly XY[]) => {
      const made = hugging();
      pointer(made.target, 'pointerdown', [50, 50]);
      for (const to of moves) pointer(made.target, 'pointermove', to);
      pointer(made.target, 'pointerup', moves.at(-1)!);
      return nodes(made.target);
    };
    const direct = through([[100, 50]]);
    expect(
      through([
        [100, 80],
        [100, 50],
      ]),
    ).toEqual(direct);
  });

  it('leaves a self-sizing text and a laid-out fill child as they were', () => {
    const { target, outer, child } = hugging();
    ok(target, {
      type: 'setLayout',
      ids: [outer],
      layoutSizing: { horizontal: 'fixed', vertical: 'fixed' },
    });
    ok(target, { type: 'setFrames', frames: [{ id: outer, frame: box(0, 0, 100, 50) }] });
    ok(target, { type: 'setLayout', ids: [child], layoutSizing: { horizontal: 'fill' } });
    const label = ok(target, {
      type: 'createText',
      frame: box(0, 200, 1, 1),
      runs: [{ text: 'abcd', family: 'Inter', size: 10, color: { r: 0, g: 0, b: 0, a: 1 } }],
      sizing: 'autoWidth',
    })[0]!;
    for (const id of [child, label]) {
      ok(target, { type: 'setSelection', ids: [id] });
      const before = target.getSnapshot();
      const { x, y, width, height } = before.document.nodes[id]!.frame;
      const parent = id === child ? before.document.nodes[outer]!.frame : box(0, 0, 0, 0);
      const corner: XY = [parent.x + x + width, parent.y + y + height];
      pointer(target, 'pointerdown', corner);
      pointer(target, 'pointermove', [corner[0] + 30, corner[1] + 20]);
      expect(nodes(target)[id], id).not.toEqual(before.document.nodes[id]);
      pointer(target, 'pointermove', corner);
      pointer(target, 'pointerup', corner);
      const after = target.getSnapshot();
      expect(after.document.nodes, id).toEqual(before.document.nodes);
      expect(after.history.undoDepth, id).toBe(before.history.undoDepth);
    }
  });

  it('leaves a hug frame as it was after a flip past its opposite corner and back', () => {
    const { target, outer } = hugging();
    const before = target.getSnapshot();
    pointer(target, 'pointerdown', [50, 50]);
    pointer(target, 'pointermove', [-30, -20]);
    expect(nodes(target)[outer]!.frame).toEqual(box(-30, -20, 30, 20));
    pointer(target, 'pointermove', [50, 50]);
    pointer(target, 'pointerup', [50, 50]);
    const after = target.getSnapshot();
    expect(after.document.nodes).toEqual(before.document.nodes);
    expect(after.history.undoDepth).toBe(before.history.undoDepth);
  });

  it('ends a drag with a flip detour as one direct move does', () => {
    const through = (moves: readonly XY[]) => {
      const made = hugging();
      pointer(made.target, 'pointerdown', [50, 50]);
      for (const to of moves) pointer(made.target, 'pointermove', to);
      pointer(made.target, 'pointerup', moves.at(-1)!);
      return nodes(made.target);
    };
    expect(
      through([
        [-30, -20],
        [100, 50],
      ]),
    ).toEqual(through([[100, 50]]));
    // And a drag that ends flipped, after a detour on the near side.
    expect(
      through([
        [100, 80],
        [-30, 50],
      ]),
    ).toEqual(through([[-30, 50]]));
  });

  it('lists in its change event a neighbour that the layout moves back', () => {
    const { target, outer, child } = hugging();
    const first = ok(target, {
      type: 'createRectangle',
      frame: box(0, 0, 40, 40),
      fill: red,
      stroke: null,
      parent: outer,
    })[0]!;
    // The new rectangle comes first in the row, and the child follows it at x 45.
    expect(nodes(target)[first]!.frame.x).toBe(5);
    expect(nodes(target)[child]!.frame.x).toBe(45);
    ok(target, { type: 'setSelection', ids: [first] });
    const touched: (readonly string[])[] = [];
    target.subscribe((event) => {
      if (event.type === 'document') touched.push(event.touched);
    });
    // Its bottom-right handle; growing it pushes the child along the row.
    pointer(target, 'pointerdown', [45, 45]);
    pointer(target, 'pointermove', [75, 45]);
    expect(nodes(target)[child]!.frame.x).toBe(75);
    const moved = nodes(target);
    pointer(target, 'pointermove', [45, 45]);
    const back = nodes(target);
    expect(back[child]!.frame.x).toBe(45);
    const differs = Object.keys(back)
      .filter((id) => moved[id] !== back[id])
      .sort();
    expect(differs).toEqual(expect.arrayContaining([first, child]));
    expect([...touched.at(-1)!].sort()).toEqual(differs);
  });
});
