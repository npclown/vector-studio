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

// V-111: a resize of several layers starts every drag update from the document before the drag
// (M2 contract, section 4.1), also where one layer's auto layout moves the parent of another.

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

/** An auto-layout row of an item and a card; the card holds a free badge. */
function row() {
  const target = createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
  ok(target, { type: 'setSnapping', enabled: false });
  const frame = (at: Frame, parent?: string) =>
    ok(target, {
      type: 'createFrame',
      frame: at,
      fill: null,
      stroke: null,
      ...(parent === undefined ? {} : { parent }),
    })[0]!;
  const rect = (at: Frame, parent: string) =>
    ok(target, { type: 'createRectangle', frame: at, fill: red, stroke: null, parent })[0]!;
  const outer = frame(box(0, 0, 200, 80));
  const item = rect(box(0, 0, 40, 40), outer);
  const card = frame(box(60, 0, 80, 60), outer);
  ok(target, { type: 'addAutoLayout', ids: [outer] });
  ok(target, {
    type: 'setLayout',
    ids: [outer],
    autoLayout: { direction: 'horizontal', gap: 10, padding: [5, 5, 5, 5] },
    layoutSizing: { horizontal: 'fixed', vertical: 'fixed' },
  });
  const at = target.query({ type: 'node', id: card })!.frame;
  const badge = rect(box(at.x + 10, at.y + 5, 10, 10), card);
  return { target, outer, item, card, badge };
}

/** Drags the bottom-right handle of the item and the badge, selected together, from (75, 45). */
function dragged(moves: readonly XY[], release: boolean) {
  const made = row();
  ok(made.target, { type: 'setSelection', ids: [made.item, made.badge] });
  pointer(made.target, 'pointerdown', [75, 45]);
  for (const to of moves) pointer(made.target, 'pointermove', to);
  if (release) pointer(made.target, 'pointerup', moves.at(-1)!);
  return made;
}

describe('V-111: a resize of several layers does not compound', () => {
  const to: XY = [110, 65];
  const far: XY = [215, 125];

  it('ends the same after one move, after its release, and after a detour', () => {
    const once = dragged([to], false);
    const expected = once.target.getSnapshot().document.nodes;
    // The item grows by 1.5. The badge maps from (65, 10) to (95, 12.5) about (5, 5) in the
    // card as it lay before the drag, at x 55; the layout then moves the card with its content.
    expect(once.target.query({ type: 'node', id: once.item })!.frame).toEqual(box(5, 5, 60, 60));
    expect(once.target.query({ type: 'node', id: once.badge })!.frame).toEqual(
      box(40, 7.5, 15, 15),
    );
    for (const [moves, release] of [
      [[to], true],
      [[far, to], false],
      [[to, far, [40, 20], to], true],
    ] as const) {
      const made = dragged(moves, release);
      expect(made.target.getSnapshot().document.nodes, `${moves.length} ${release}`).toEqual(
        expected,
      );
    }
  });

  it('lists in its change event the nodes that return to where they were', () => {
    const made = row();
    ok(made.target, { type: 'setSelection', ids: [made.item, made.badge] });
    const touched: (readonly string[])[] = [];
    made.target.subscribe((event) => {
      if (event.type === 'document') touched.push(event.touched);
    });
    pointer(made.target, 'pointerdown', [75, 45]);
    pointer(made.target, 'pointermove', far);
    expect(made.target.query({ type: 'node', id: made.card })!.frame.x).toBe(135);
    pointer(made.target, 'pointermove', [75, 45]);
    // The card, which only the layout moved, is back at x 55 and is part of the change.
    expect(made.target.query({ type: 'node', id: made.card })!.frame.x).toBe(55);
    expect([...touched.at(-1)!].sort()).toEqual([made.item, made.card, made.badge].sort());
  });

  it('records nothing when the drag returns to its start', () => {
    const made = row();
    ok(made.target, { type: 'setSelection', ids: [made.item, made.badge] });
    const before = made.target.getSnapshot();
    pointer(made.target, 'pointerdown', [75, 45]);
    pointer(made.target, 'pointermove', far);
    pointer(made.target, 'pointermove', [75, 45]);
    pointer(made.target, 'pointerup', [75, 45]);
    const after = made.target.getSnapshot();
    expect(after.document.nodes).toEqual(before.document.nodes);
    expect(after.history.undoDepth).toBe(before.history.undoDepth);
  });
});
