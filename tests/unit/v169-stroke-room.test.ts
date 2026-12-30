import type { AutoLayout, NodeV8, Stroke } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { strokeRoom, type Command, type Editor } from '../../packages/editor-core/src/index.js';
import { documentOf, nodeOf, ok, oneStep } from '../support/v122-nested.js';
import { doc, numberOf, variables } from '../support/v147-numbers.js';
import { at, drag, spacing } from '../support/v148-spacing.js';
import { four } from '../support/v167-band.js';
import {
  auto,
  box,
  docOf,
  editorOf,
  frameOf,
  HUG,
  laidOut,
  ROOM,
  row,
  settled,
  shape,
  sizing,
  stroke,
  type Specs,
} from '../support/v169-layout.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), section 5: the
// room that the strokes of a holder take (V169-A04).

const inside = (width: number, more: object = {}) => stroke(width, { align: 'inside', ...more });
const outside = (width: number) => stroke(width, { align: 'outside' });
const slot = (width: number, more: object = {}) => ({
  ...stroke(width, more),
  visible: true,
  opacity: 1,
  blendMode: 'normal',
});

/** The room of a holder `f` with `more`, whose auto layout has the key unless `layout` says so. */
function roomOf(more: Record<string, unknown>, layout: Partial<AutoLayout> = ROOM) {
  return strokeRoom(docOf({ f: row(layout, {}, more) }).nodes.f!);
}

describe('V169-A04 the room (K1)', () => {
  it('by the position of the stroke and the width of each side', () => {
    expect(roomOf({ stroke: stroke(6) })).toEqual([3, 3, 3, 3]);
    expect(roomOf({ stroke: inside(6) })).toEqual([6, 6, 6, 6]);
    expect(roomOf({ stroke: outside(6) })).toEqual([0, 0, 0, 0]);
    expect(roomOf({ stroke: stroke(0) })).toEqual([0, 0, 0, 0]);
    expect(roomOf({ stroke: null })).toEqual([0, 0, 0, 0]);
    const sides = { sides: four(8, 2, 0, 4) };
    expect(roomOf({ stroke: inside(8, sides) })).toEqual([8, 2, 0, 4]);
    expect(roomOf({ stroke: stroke(8, sides) })).toEqual([4, 1, 0, 2]);
  });

  it('takes the most of several strokes on each side', () => {
    const more = { stroke: inside(8, { sides: four(8, 2, 0, 4) }), moreStrokes: [slot(6)] };
    expect(roomOf(more)).toEqual([8, 3, 3, 4]);
  });

  it('is none without the key, and on a plain frame', () => {
    expect(roomOf({ stroke: inside(6) }, {})).toEqual([0, 0, 0, 0]);
    const plain = { type: 'frame', frame: box(0, 0, 9, 9), stroke: inside(6), children: {} };
    expect(strokeRoom(docOf({ f: plain }).nodes.f!)).toEqual([0, 0, 0, 0]);
  });
});

describe('V169-A04 the layout (K2)', () => {
  const two = { a: shape(20, 10), b: shape(30, 40) };
  const layout = { gap: 5, padding: [1, 2, 3, 4] as const };
  const sided = { stroke: inside(8, { sides: four(8, 2, 0, 4) }) };

  it('a holder that hugs grows by the room, a fixed one moves its content in', () => {
    const without = laidOut({ f: row(layout, two, { ...HUG, ...sided }) });
    expect(frameOf(without, 'f').slice(2)).toEqual([61, 44]);
    const hugging = laidOut({ f: row({ ...layout, ...ROOM }, two, { ...HUG, ...sided }) });
    expect(frameOf(hugging, 'f').slice(2)).toEqual([67, 52]);
    expect(frameOf(hugging, 'a')).toEqual([8, 9, 20, 10]);
    const fixed = (more: Partial<AutoLayout>) =>
      laidOut({ f: row({ ...layout, ...ROOM, ...more }, two, sided) });
    expect(frameOf(fixed({}), 'f').slice(2)).toEqual([400, 100]);
    expect(frameOf(fixed({}), 'a')).toEqual([8, 9, 20, 10]);
    const ends = fixed({ primaryAlign: 'end', counterAlign: 'end' });
    expect(frameOf(ends, 'b')).toEqual([400 - 4 - 30, 100 - 3 - 40, 30, 40]);
  });

  it('counts for the wrap limit and for what fills', () => {
    const wrap = (more: Partial<AutoLayout>) =>
      laidOut({
        f: row({ wrap: true, ...more }, two, { frame: box(0, 0, 55, 200), stroke: inside(3) }),
      });
    expect(frameOf(wrap({}), 'b').slice(0, 2)).toEqual([20, 0]);
    expect(frameOf(wrap(ROOM), 'b').slice(0, 2)).toEqual([3, 13]);
    const shares = laidOut({
      f: row(
        { ...ROOM, gap: 10 },
        { a: shape(5, 5, sizing('fill', 'fill')), b: shape(5, 5, sizing('fill', 'fixed')) },
        { frame: box(0, 0, 100, 50), stroke: inside(5) },
      ),
    });
    expect(frameOf(shares, 'a')).toEqual([5, 5, 40, 40]);
    expect(frameOf(shares, 'b')).toEqual([55, 5, 40, 5]);
  });

  it('leaves an absolute child where it is', () => {
    const children = {
      ...two,
      p: { ...shape(9, 9), frame: box(1, 2, 9, 9), layoutPosition: 'absolute' },
    };
    const document = laidOut({ f: row({ ...layout, ...ROOM }, children, { ...HUG, ...sided }) });
    expect(frameOf(document, 'p')).toEqual([1, 2, 9, 9]);
  });

  it('a component keeps the room too', () => {
    const symbol = { type: 'symbol', frame: box(0, 0, 9, 9), autoLayout: auto(ROOM), ...HUG };
    const document = laidOut({ c: { ...symbol, stroke: inside(4), children: two } });
    expect(frameOf(document, 'c').slice(2)).toEqual([58, 48]);
  });
});

describe('V169-A04 a change of the strokes lays the holder out (K3)', () => {
  const tables = variables([numberOf('edge', 4, 12)]);
  /** Holder `f` inside column `o`, with a stroke of 4 inside that follows `edge` when `bound`. */
  function stage(layout: Partial<AutoLayout>, bound = false): Editor {
    const f = row(
      layout,
      { a: shape(20, 10) },
      {
        ...HUG,
        stroke: inside(4),
        ...(bound ? { bindings: { strokeWidth: { variable: 'edge' } } } : {}),
      },
    );
    const o = row({ direction: 'vertical', gap: 2 }, { f, below: shape(9, 9) }, HUG);
    const document = laidOut({ o });
    return editorOf(bound ? { ...document, variables: tables } : document);
  }
  const sizes = (editor: Editor) => {
    const document = documentOf(editor);
    settled(document, 'edit');
    return [frameOf(document, 'f')[2], frameOf(document, 'a')[0], frameOf(document, 'below')[1]];
  };
  const EDITS: Record<string, readonly [Command, readonly number[]]> = {
    setStroke: [{ type: 'setStroke', ids: ['f'], index: 0, patch: { width: 10 } }, [40, 10, 32]],
    'setStroke, position': [
      { type: 'setStroke', ids: ['f'], index: 0, patch: { align: 'outside' } },
      [20, 0, 12],
    ],
    setStyle: [
      { type: 'setStyle', ids: ['f'], style: { stroke: inside(7) as unknown as Stroke } },
      [34, 7, 26],
    ],
    removeStroke: [{ type: 'removeStroke', ids: ['f'], index: 0 }, [20, 0, 12]],
  };

  for (const [name, [command, after]] of Object.entries(EDITS)) {
    it(`${name}, in one step, and undo`, () => {
      const editor = stage(ROOM);
      expect(sizes(editor)).toEqual([28, 4, 20]);
      oneStep(editor, command);
      expect(sizes(editor)).toEqual(after);
      ok(editor, { type: 'undo' });
      expect(sizes(editor)).toEqual([28, 4, 20]);
      // Without the key nothing moves.
      const plain = stage({});
      const before = sizes(plain);
      ok(plain, command);
      expect(sizes(plain)).toEqual(before);
    });
  }

  it('a width that follows a variable, over a switch of the mode', () => {
    const editor = stage(ROOM, true);
    oneStep(editor, { type: 'setVariableMode', id: 'comfy' });
    expect(sizes(editor)).toEqual([44, 12, 36]);
    ok(editor, { type: 'undo' });
    oneStep(editor, { type: 'setNodeVariableMode', ids: ['f'], mode: 'comfy' });
    expect(sizes(editor)).toEqual([44, 12, 36]);
    const plain = stage({}, true);
    ok(plain, { type: 'setVariableMode', id: 'comfy' });
    expect(sizes(plain)).toEqual([20, 0, 12]);
  });

  it('turning the key on and off', () => {
    const editor = stage({});
    oneStep(editor, { type: 'setLayout', ids: ['f'], autoLayout: { strokesInLayout: true } });
    expect(sizes(editor)).toEqual([28, 4, 20]);
    oneStep(editor, { type: 'setLayout', ids: ['f'], autoLayout: { strokesInLayout: false } });
    expect(sizes(editor)).toEqual([20, 0, 12]);
    expect(nodeOf(editor, 'f')).not.toHaveProperty('autoLayout.strokesInLayout');
  });

  it('the scale tool scales the room with the widths (E3)', () => {
    const editor = stage(ROOM);
    ok(editor, { type: 'scaleNodes', ids: ['o'], factor: 3 });
    expect(sizes(editor)).toEqual([84, 12, 60]);
    expect(strokeRoom(nodeOf(editor, 'f'))).toEqual([12, 12, 12, 12]);
    expect(nodeOf(editor, 'f')).toMatchObject({ autoLayout: { strokesInLayout: true } });
  });
});

describe('V169-A04 the spacing handles (K4)', () => {
  const editorWith = (children: Specs, layout: Partial<AutoLayout>, more: object = {}) => {
    const editor = editorOf(
      laidOut({
        f: row(layout, children, {
          frame: box(100, 100, 300, 200),
          stroke: inside(10, { sides: four(10, 6, 4, 8) }),
          ...more,
        }),
      }),
    );
    ok(editor, { type: 'setViewportSize', width: 1200, height: 800 });
    ok(editor, { type: 'setSnapping', enabled: false });
    ok(editor, { type: 'setSelection', ids: ['f'] });
    return editor;
  };
  const padding = [20, 30, 40, 50] as const;

  it('the padding handles lie inside the room, and a drag writes the stored padding', () => {
    const points = (layout: Partial<AutoLayout>) =>
      spacing(editorWith({ a: shape(40, 60) }, { padding, ...layout }))!.padding.map(
        ({ point }) => [point.x, point.y],
      );
    const plain = points({});
    // Each one is moved in by the room of its side, and along the side to the middle of the rest.
    const [top, right, bottom, left] = points(ROOM);
    expect(top).toEqual([plain[0]![0]! + 1, plain[0]![1]! + 10]);
    expect(right).toEqual([plain[1]![0]! - 6, plain[1]![1]! + 3]);
    expect(bottom).toEqual([plain[2]![0]! + 1, plain[2]![1]! - 4]);
    expect(left).toEqual([plain[3]![0]! + 8, plain[3]![1]! + 3]);

    const editor = editorWith({ a: shape(40, 60) }, { padding, ...ROOM });
    const { point } = spacing(editor)!.padding[3]!;
    drag(editor, [point, at(point.x + 6, point.y), at(point.x + 12, point.y)]);
    const node = nodeOf(editor, 'f') as NodeV8 & { autoLayout: AutoLayout };
    // The handle stands in the middle of its band or at its line; the picture follows the pointer.
    expect(node.autoLayout.padding).not.toEqual(padding);
    expect(frameOf(doc(editor), 'a')[0]).toBe(node.autoLayout.padding[3] + 8);
    settled(documentOf(editor), 'drag');
  });

  it('the gap of "space between" is in use when a maximum holds a holder at its content', () => {
    const children = { a: shape(40, 90), b: shape(50, 90) };
    const gaps = (maxWidth: number, layout: Partial<AutoLayout>, minWidth = 0) =>
      spacing(
        editorWith(
          children,
          { gap: 30, padding: [0, 0, 0, 0], primaryAlign: 'spaceBetween', ...layout },
          { ...HUG, layoutLimits: { ...(minWidth > 0 ? { minWidth } : {}), maxWidth } },
        ),
      )!.gaps.length;
    // 40 + 30 + 50 = 120, and 14 of room.
    expect(gaps(125, {})).toBe(1);
    expect(gaps(110, {})).toBe(0);
    expect(gaps(135, ROOM)).toBe(1);
    expect(gaps(125, ROOM)).toBe(0);
    // A minimum between the content without the room and with it changes nothing.
    expect(gaps(200, ROOM, 130)).toBe(1);
    expect(gaps(200, {}, 130)).toBe(0);
  });
});
