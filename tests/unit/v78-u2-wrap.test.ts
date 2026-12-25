import {
  parseDocument,
  serializeDocument,
  validateDocument,
  type AutoLayout,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { DocumentCommand, Editor } from '../../packages/editor-core/src/index.js';
import { layoutFrame } from '../../packages/editor-core/src/auto-layout.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import {
  autoLayoutSection,
  layoutPatchCommand,
  lineGapCommand,
} from '../../packages/ui/src/layout-model.js';
import {
  autoLayout,
  box,
  documentOf,
  editorOf,
  frame,
  frameIn,
  laidOut,
  nodeIn,
  ok,
  rawDocument,
  rect,
  sizing,
  text,
  type Loose,
} from '../support/v78-layout-documents.js';
import { held, HOLDERS, useHolder } from '../support/v125-holders.js';

// V-78 U2 (docs/plans/viz-v78-auto-layout-options-contract.md): wrapping rows. V78-A01 to A03,
// A06, A07 and A09 for wrap.

const wrap = (patch: Partial<AutoLayout> = {}) => autoLayout({ wrap: true, ...patch });

/** A frame `f` of `width` × `height` with rectangles `a` to `e`, `g` and `h` of the given sizes. */
function boxes(
  width: number,
  height: number,
  layout: AutoLayout,
  sizes: readonly (readonly [number, number])[],
  extra: Record<string, unknown> = {},
  each: Record<string, Record<string, unknown>> = {},
): Loose[] {
  const ids = sizes.map((_, i) => 'abcdegh'[i]!);
  return [
    frame('f', 'p1', box(0, 0, width, height), ids, { autoLayout: layout, ...extra }),
    ...sizes.map(([w, h], i) => rect(ids[i]!, 'f', box(0, 0, w, h), each[ids[i]!] ?? {})),
  ];
}

const at = (frames: Record<string, { x: number; y: number }>, ids: string) =>
  [...ids].map((id) => [frames[id]!.x, frames[id]!.y]);

/** Five children on three lines in a width of 100: [a b], [c d], [e]. */
const FIVE = [
  [40, 10],
  [40, 30],
  [50, 20],
  [30, 20],
  [60, 10],
] as const;

describe('V78-A02 wrapped layouts (section 3.2)', () => {
  it('breaks into lines as high as their tallest child', () => {
    const f = laidOut(boxes(120, 200, wrap({ gap: 10, padding: [5, 10, 7, 10] }), FIVE));
    expect(at(f, 'abcde')).toEqual([
      [10, 5],
      [60, 5],
      [10, 45],
      [70, 45],
      [10, 75],
    ]);
    expect(f.f).toEqual(box(0, 0, 120, 200));
  });

  it('places the block and each child by the cross alignment, each line by the main one', () => {
    // Content: lines 30, 20 and 10 with gaps of 10: 80 of 200.
    const centre = laidOut(
      boxes(100, 200, wrap({ gap: 10, primaryAlign: 'center', counterAlign: 'center' }), FIVE),
    );
    expect(at(centre, 'abcde')).toEqual([
      [5, 70],
      [55, 60],
      [5, 100],
      [65, 100],
      [20, 130],
    ]);
    const end = laidOut(
      boxes(100, 200, wrap({ gap: 10, primaryAlign: 'end', counterAlign: 'end' }), FIVE),
    );
    expect(at(end, 'abcde')).toEqual([
      [10, 140],
      [60, 120],
      [10, 160],
      [70, 160],
      [40, 190],
    ]);
    const between = laidOut(
      boxes(100, 200, wrap({ gap: 5, primaryAlign: 'spaceBetween', counterGap: 10 }), FIVE),
    );
    expect(at(between, 'abcde')).toEqual([
      [0, 0],
      [60, 0],
      [0, 40],
      [70, 40],
      [0, 70],
    ]);
  });

  it('keeps a line that fits exactly, thirds included, and overflows with a wide child', () => {
    const third = 100 / 3;
    const thirds = laidOut(
      boxes(100, 50, wrap(), [
        [third, 10],
        [third, 10],
        [third, 10],
        [1, 10],
      ]),
    );
    expect(at(thirds, 'abcd').map(([, y]) => y)).toEqual([0, 0, 0, 10]);
    const wide = laidOut(
      boxes(100, 50, wrap({ gap: 10 }), [
        [20, 10],
        [150, 10],
        [20, 10],
      ]),
    );
    expect(at(wide, 'abc')).toEqual([
      [0, 0],
      [0, 20],
      [0, 40],
    ]);
    expect(wide.b!.width).toBe(150);
  });

  it('does not break a line whose widths add up past the frame by rounding only', () => {
    const seventh = 100 / 7;
    expect(Array.from({ length: 7 }, () => seventh).reduce((a, b) => a + b, 0)).toBeGreaterThan(
      100,
    );
    const f = laidOut(
      boxes(
        100,
        50,
        wrap(),
        Array.from({ length: 7 }, () => [seventh, 10] as const),
      ),
    );
    expect(at(f, 'abcdegh').map(([, y]) => y)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('hugs its height; a frame that hugs its width stays on one line', () => {
    const high = laidOut(
      boxes(100, 1, wrap({ gap: 10, padding: [1, 0, 2, 0] }), FIVE, {
        layoutSizing: sizing('fixed', 'hug'),
      }),
    );
    expect(high.f).toEqual(box(0, 0, 100, 83));
    const wide = laidOut(
      boxes(10, 1, wrap({ gap: 10, padding: [0, 3, 0, 2] }), FIVE, {
        layoutSizing: sizing('hug', 'hug'),
      }),
    );
    expect(wide.f).toEqual(box(0, 0, 265, 30));
    expect(at(wide, 'abcde').map(([, y]) => y)).toEqual([0, 0, 0, 0, 0]);
  });

  it('shares each line’s free width among its fill children', () => {
    const fill = { layoutSizing: sizing('fill', 'fixed') };
    const f = laidOut(
      boxes(
        100,
        50,
        wrap({ gap: 10 }),
        [
          [50, 10],
          [70, 10],
          [70, 10],
          [90, 10],
          [5, 10],
        ],
        {},
        { b: fill, c: fill, e: fill },
      ),
    );
    // b and c count 1 each, so they stay beside a; d takes the next line and e, at 1, the third.
    expect([f.a, f.b, f.c, f.d, f.e]).toEqual([
      box(0, 0, 50, 10),
      box(60, 0, 15, 10),
      box(85, 0, 15, 10),
      box(0, 20, 90, 10),
      box(0, 40, 100, 10),
    ]);
  });

  it('starts a spaceBetween line with a fill child at the start; fill is inert under hug', () => {
    const each = { a: { layoutSizing: sizing('fill', 'fixed') } };
    // 1 + 1.5 + 50 is past 52, so each child has its own line and starts it.
    const tight = laidOut(
      boxes(
        52,
        50,
        wrap({ gap: 1.5, primaryAlign: 'spaceBetween' }),
        [
          [30, 10],
          [50, 10],
          [20, 10],
        ],
        {},
        each,
      ),
    );
    expect(at(tight, 'abc')).toEqual([
      [0, 0],
      [0, 11.5],
      [0, 23],
    ]);
    const rounded = laidOut(
      boxes(
        51 - 5e-7,
        50,
        wrap({ primaryAlign: 'spaceBetween' }),
        [
          [30, 10],
          [50, 10],
        ],
        {},
        each,
      ),
    );
    // The line fits within the tolerance and overflows: the gap stays 0.
    expect(at(rounded, 'ab')).toEqual([
      [0, 0],
      [1, 0],
    ]);
    const hug = laidOut(
      boxes(
        10,
        10,
        wrap({ gap: 2 }),
        [
          [30, 10],
          [50, 10],
        ],
        { layoutSizing: sizing('hug', 'hug') },
        each,
      ),
    );
    expect(hug.a!.width).toBe(30);
    expect(hug.f!.width).toBe(82);
  });

  it('gives a line whose other children are flat a height of 1 for its fill child', () => {
    const f = laidOut(
      boxes(
        100,
        50,
        wrap(),
        [
          [40, 0],
          [40, 5],
          [100, 5],
        ],
        {},
        { b: { layoutSizing: sizing('fixed', 'fill') } },
      ),
    );
    expect([f.b!.height, f.c!.y]).toEqual([1, 1]);
  });

  it('settles a loaded child that hugs its width and fills the height before breaking', () => {
    const f = laidOut([
      frame('f', 'p1', box(0, 0, 48, 159), ['a', 'c'], {
        autoLayout: wrap({ gap: 1 }),
        layoutSizing: sizing('hug', 'fixed'),
      }),
      rect('a', 'f', box(0, 0, 61, 26)),
      frame('c', 'f', box(0, 0, 116, 48), ['r'], {
        autoLayout: autoLayout(),
        layoutSizing: sizing('hug', 'fill'),
      }),
      rect('r', 'c', box(0, 0, 67, 9)),
    ]);
    expect(f.f!.width).toBe(129);
    expect(f.c).toEqual(box(62, 0, 67, 26));
  });

  it('measures a fill-width text before the line height', () => {
    const f = laidOut([
      frame('f', 'p1', box(0, 0, 100, 1), ['a', 't', 'b'], {
        autoLayout: wrap(),
        layoutSizing: sizing('fixed', 'hug'),
      }),
      rect('a', 'f', box(0, 0, 40, 10)),
      text('t', 'f', box(0, 0, 300, 20), 'aaaa aaaa aaaa', {
        sizing: 'autoHeight',
        layoutSizing: sizing('fill', 'fixed'),
      }),
      rect('b', 'f', box(0, 0, 80, 15)),
    ]);
    // 59 wide less the b that no longer fits: t shares the first line, 60 wide, 3 lines of text.
    expect(f.t).toEqual(box(40, 0, 60, 60));
    expect(f.b).toEqual(box(0, 60, 80, 15));
    expect(f.f!.height).toBe(75);
  });

  it('fills the line height beside a taller child, also in a hugging frame, not alone', () => {
    const fill = { layoutSizing: sizing('fixed', 'fill') };
    for (const vertical of ['fixed', 'hug'] as const) {
      const f = laidOut(
        boxes(
          100,
          200,
          wrap({ gap: 10 }),
          [
            [40, 5],
            [40, 30],
            [90, 25],
          ],
          { layoutSizing: sizing('fixed', vertical) },
          { a: fill, c: fill },
        ),
      );
      expect(f.a).toEqual(box(0, 0, 40, 30));
      // Alone in its line, c keeps its height.
      expect(f.c).toEqual(box(0, 40, 90, 25));
      expect(f.f!.height).toBe(vertical === 'hug' ? 65 : 200);
    }
  });

  it('uses the line gap when set, 0 and negative included, else the gap', () => {
    const y = (patch: Partial<AutoLayout>) =>
      at(laidOut(boxes(100, 200, wrap({ gap: 10, ...patch }), FIVE)), 'ace').map(([, v]) => v);
    expect(y({})).toEqual([0, 40, 70]);
    expect(y({ counterGap: 3 })).toEqual([0, 33, 56]);
    expect(y({ counterGap: 0 })).toEqual([0, 30, 50]);
    expect(y({ counterGap: -5 })).toEqual([0, 25, 40]);
    // A negative gap overlaps the children, so four fit.
    expect(at(laidOut(boxes(100, 200, wrap({ gap: -20 }), FIVE)), 'abcde')).toEqual([
      [0, 0],
      [20, 0],
      [40, 0],
      [70, 0],
      [0, 10],
    ]);
  });

  it('skips hidden children, places a rotated one by its box, keeps an empty frame', () => {
    const f = laidOut(
      boxes(
        100,
        100,
        wrap(),
        [
          [60, 10],
          [60, 10],
          [40, 20],
        ],
        {},
        { b: { visible: false }, c: { rotation: Math.PI / 2 } },
      ),
    );
    // c is 20 wide and 40 high when turned, so it fits beside a.
    expect(f.b).toEqual(box(0, 0, 60, 10));
    expect(f.c!.x).toBeCloseTo(50, 9);
    expect(f.c!.y).toBeCloseTo(10, 9);
    const empty = laidOut(
      boxes(30, 40, wrap({ padding: [9, 9, 9, 9] }), [], { layoutSizing: sizing('hug', 'hug') }),
    );
    expect(empty.f).toEqual(box(0, 0, 30, 40));
  });

  it('does nothing under a vertical direction', () => {
    const column = boxes(100, 30, wrap({ direction: 'vertical', counterGap: 7 }), FIVE);
    const plain = boxes(100, 30, autoLayout({ direction: 'vertical' }), FIVE);
    expect(laidOut(column)).toEqual(laidOut(plain));
  });

  it('wraps inside a hugging column that it fills, on one resize', () => {
    const target = editorOf([
      frame('o', 'p1', box(0, 0, 200, 30), ['f'], {
        autoLayout: autoLayout({ direction: 'vertical' }),
        layoutSizing: sizing('fixed', 'hug'),
      }),
      frame('f', 'o', box(0, 0, 200, 30), ['a', 'b'], {
        autoLayout: wrap(),
        layoutSizing: sizing('fill', 'hug'),
      }),
      rect('a', 'f', box(0, 0, 80, 30)),
      rect('b', 'f', box(80, 0, 80, 30)),
    ]);
    ok(target, { type: 'setFrames', frames: [{ id: 'o', frame: box(0, 0, 100, 30) }] });
    expect(frameIn(target, 'f')).toEqual(box(0, 0, 100, 60));
    expect(frameIn(target, 'b')).toEqual(box(0, 30, 80, 30));
    expect(frameIn(target, 'o').height).toBe(60);
    ok(target, { type: 'undo' });
    expect(frameIn(target, 'b')).toEqual(box(80, 0, 80, 30));
  });
});

/** Six 40 × 20 children, two to a line, gap 10: lines at y 0, 30 and 60. */
function grid(): Editor {
  const target = editorOf([
    ...boxes(
      100,
      100,
      wrap({ gap: 10 }),
      Array.from({ length: 6 }, () => [40, 20] as const),
    ),
    rect('z', 'p1', box(300, 0, 40, 20)),
  ]);
  ok(target, { type: 'setLayout', ids: ['f'], autoLayout: { padding: [0, 1, 0, 0] } });
  ok(target, { type: 'setLayout', ids: ['f'], autoLayout: { padding: [0, 0, 0, 0] } });
  expect(frameIn(target, 'd')).toEqual(box(50, 30, 40, 20));
  return target;
}

const order = (target: Editor) => nodeIn(target, 'f').children!.join('');
const move = (id: string, x: number, y: number): DocumentCommand => ({
  type: 'setFrames',
  frames: [{ id, frame: box(x, y, 40, 20) }],
});

describe.each(HOLDERS)('V78-A03 dropping into lines (V78-E2), on a %s', (holder) => {
  useHolder(holder);
  it.each([
    ['later in its line', 'a', 60, 0, 'bacdeg'],
    ['to the end of an earlier line', 'e', 80, 5, 'abecdg'],
    ['to the start of an earlier line', 'g', -10, 28, 'abgcde'],
    ['between two children of a later line', 'a', 20, 55, 'bcdeag'],
    ['past the last line', 'b', 70, 300, 'acdegb'],
    ['above the first line', 'd', 10, -90, 'adbceg'],
  ])('puts a child %s', (_, id, x, y, expected) => {
    const target = grid();
    const { revision } = target.getSnapshot();
    ok(target, move(id, x, y));
    expect(order(target)).toBe(expected);
    expect(target.getSnapshot().revision).toBe(revision + 1);
    ok(target, { type: 'undo' });
    expect(order(target)).toBe('abcdeg');
  });

  it('drops back into a line that the drag emptied', () => {
    const target = grid();
    ok(target, { type: 'deleteNodes', ids: ['d'] });
    // Lines [a b], [c e], [g]; g dropped a little lower stays the last line.
    ok(target, move('g', 5, 70));
    expect(order(target)).toBe('abceg');
    ok(target, move('g', 5, 32));
    expect(order(target)).toBe('abcge');
  });

  it('keeps the order of two candidates that land in one place', () => {
    const target = grid();
    ok(target, {
      type: 'setFrames',
      frames: [
        { id: 'a', frame: box(80, 60, 40, 20) },
        { id: 'b', frame: box(120, 60, 40, 20) },
      ],
    });
    expect(order(target)).toBe('cdegab');
  });

  it('floats during a gesture and drops at the commit', () => {
    const target = grid();
    const { gesture } = internalsOf(target);
    gesture.begin();
    gesture.update(move('a', 30, 31));
    expect(frameIn(target, 'a')).toEqual(box(30, 31, 40, 20));
    expect(frameIn(target, 'b')).toEqual(box(50, 0, 40, 20));
    gesture.update(move('a', 20, 31));
    gesture.commit();
    expect(order(target)).toBe('bcadeg');
    ok(target, { type: 'undo' });
    expect(order(target)).toBe('abcdeg');
  });

  it('takes the line whose space reaches halfway to the next one', () => {
    // Lines at 0 to 20 and 30 to 50: 25 is the border.
    const above = grid();
    ok(above, move('e', 80, 14.5));
    expect(order(above)).toBe('abecdg');
    const below = grid();
    ok(below, move('e', 80, 15.5));
    expect(order(below)).toBe('abcdeg');
  });

  it('ignores hidden children when it finds the line and the place in it', () => {
    const target = grid();
    ok(target, { type: 'setNodeProps', id: 'c', props: { visible: false } });
    // Lines [a b], [d e], [g]; the hidden c keeps its old frame at (0, 30).
    ok(target, move('g', -30, 31));
    expect(order(target)).toBe('abcgde');
    ok(target, move('b', -30, 65));
    expect(order(target)).toBe('acgdbe');
  });

  it('uses the plain rule in a frame that did not wrap before', () => {
    const target = editorOf(
      boxes(100, 100, autoLayout({ gap: 10 }), [
        [40, 20],
        [40, 20],
        [40, 20],
      ]),
    );
    ok(target, { type: 'setLayout', ids: ['f'], autoLayout: { gap: 0 } });
    // Far below: without lines only the x of the centre counts.
    ok(target, move('c', 1, 90));
    expect(order(target)).toBe('acb');
  });

  it('puts copies into the line under them', () => {
    const target = grid();
    const [copy] = ok(target, { type: 'duplicateNodes', ids: ['c'] });
    const children = nodeIn(target, 'f').children!;
    expect(children.filter((id) => id !== copy).join('')).toBe('abcdeg');
    expect(children.indexOf(copy!)).toBe(3);
    expect(frameIn(target, copy!)).toEqual(box(50, 30, 40, 20));
  });

  it('puts a layer moved in from the page into the line under it', () => {
    const target = grid();
    ok(target, move('z', 20, 32));
    ok(target, { type: 'moveNodes', ids: ['z'], parent: 'f', index: 0 });
    expect(order(target)).toBe('abczdeg');
  });
});

describe.each(HOLDERS)('V78-A01 and A06 fields and commands, on a %s', (holder) => {
  useHolder(holder);
  const nodes = boxes(100, 100, autoLayout({ gap: 4 }), FIVE);
  const layoutWith = (patch: Record<string, unknown>) =>
    validateDocument(
      rawDocument(
        held([{ ...nodes[0]!, autoLayout: { ...autoLayout(), ...patch } }, ...nodes.slice(1)]),
      ),
    );

  it('round-trips wrap and counterGap after counterAlign, and drops a false wrap', () => {
    const value = serializeDocument(
      documentOf([{ ...nodes[0]!, autoLayout: wrap({ counterGap: -0 }) }, ...nodes.slice(1)]),
    );
    const again = parseDocument(value);
    if (!again.ok) throw new Error(again.code);
    expect(serializeDocument(again.document)).toBe(value);
    const written = (JSON.parse(value) as { nodes: { f: { autoLayout: object } } }).nodes.f;
    expect(Object.keys(written.autoLayout).slice(-3)).toEqual([
      'counterAlign',
      'wrap',
      'counterGap',
    ]);
    expect(written.autoLayout).toMatchObject({ wrap: true, counterGap: 0 });
    const off = layoutWith({ wrap: false });
    expect(off.ok && serializeDocument(off.document)).toBe(
      serializeDocument(
        documentOf([{ ...nodes[0]!, autoLayout: autoLayout() }, ...nodes.slice(1)]),
      ),
    );
  });

  it.each([
    [{ wrap: 1 }, 'wrap'],
    [{ wrap: undefined }, 'wrap'],
    [{ counterGap: null }, 'counterGap'],
    [{ counterGap: 10001 }, 'counterGap'],
    [{ counterGap: -10001 }, 'counterGap'],
    [{ lineGap: 1 }, 'lineGap'],
  ])('refuses %j', (patch, key) => {
    expect(layoutWith(patch)).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: `/nodes/f/autoLayout/${key}`,
    });
  });

  it('takes the bounds of counterGap and keeps both fields on a column', () => {
    for (const counterGap of [-10000, 10000]) {
      expect(layoutWith({ wrap: true, counterGap }).ok).toBe(true);
    }
    const column = layoutWith({ direction: 'vertical', wrap: true, counterGap: 3 });
    if (!column.ok) throw new Error(column.code);
    expect(column.document.nodes.f).toMatchObject({
      autoLayout: { direction: 'vertical', wrap: true, counterGap: 3 },
    });
  });

  it('patches several frames in one step, removes, refuses, and records no empty step', () => {
    const target = editorOf([
      ...nodes,
      frame('g', 'p1', box(0, 300, 50, 50), [], { autoLayout: autoLayout() }),
    ]);
    const { revision } = target.getSnapshot();
    ok(target, { type: 'setLayout', ids: ['f', 'g'], autoLayout: { wrap: true, counterGap: 8 } });
    expect(target.getSnapshot().revision).toBe(revision + 1);
    for (const id of ['f', 'g']) {
      expect(nodeIn(target, id).autoLayout).toMatchObject({ wrap: true, counterGap: 8 });
    }
    expect(frameIn(target, 'c').y).toBe(38);
    ok(target, { type: 'setLayout', ids: ['f'], autoLayout: { counterGap: null } });
    expect(nodeIn(target, 'f').autoLayout).not.toHaveProperty('counterGap');
    expect(frameIn(target, 'c').y).toBe(34);
    const still = target.getSnapshot().revision;
    ok(target, { type: 'setLayout', ids: ['f'], autoLayout: { wrap: true, counterGap: null } });
    expect(target.getSnapshot().revision).toBe(still);
    expect(
      target.execute({ type: 'setLayout', ids: ['f'], autoLayout: { counterGap: 20000 } }),
    ).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: '/nodes/f/autoLayout/counterGap',
    });
    ok(target, { type: 'setLayout', ids: ['f'], autoLayout: { wrap: false } });
    expect(nodeIn(target, 'f').autoLayout).toEqual(autoLayout({ gap: 4 }));
    expect(frameIn(target, 'c')).toMatchObject({ x: 88, y: 0 });
  });
});

describe('V78-A07 the panel’s wrap and line gap', () => {
  it('shows wrap for rows only, the line gap with wrap, and mixed values', () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 50, 50), [], { autoLayout: wrap({ gap: 6 }) }),
      frame('g', 'p1', box(0, 100, 50, 50), [], { autoLayout: wrap({ gap: 6, counterGap: 2 }) }),
      frame('h', 'p1', box(0, 200, 50, 50), [], { autoLayout: autoLayout() }),
      frame('v', 'p1', box(0, 300, 50, 50), [], { autoLayout: wrap({ direction: 'vertical' }) }),
      frame('n', 'p1', box(0, 400, 50, 50), []),
    ]);
    const section = (...ids: string[]) => autoLayoutSection(ids.map((id) => nodeIn(target, id)))!;
    expect(section('f')).toMatchObject({
      wrap: { state: 'one', value: true },
      lineGap: { state: 'one', value: 6 },
    });
    expect(section('f', 'g').lineGap).toEqual({ state: 'mixed' });
    expect(section('f', 'h')).toMatchObject({ wrap: { state: 'mixed' }, lineGap: null });
    expect(section('h')).toMatchObject({ wrap: { state: 'one', value: false }, lineGap: null });
    expect(section('f', 'v')).toMatchObject({ wrap: null, lineGap: null });
    expect(section('n')).toMatchObject({ wrap: null, lineGap: null });
    const both = section('f', 'g');
    expect(lineGapCommand(both, ' ')).toEqual(layoutPatchCommand(both, { counterGap: null }));
    expect(lineGapCommand(both, '3')).toEqual(layoutPatchCommand(both, { counterGap: 3 }));
    expect(lineGapCommand(both, 'x')).toBeNull();
  });
});

describe('V78-W6 a loaded document with old sizes', () => {
  it('settles nested hugging frames before it breaks the lines', () => {
    const hug = (id: string, parent: string, child: string, vertical: 'fill' | 'hug') =>
      frame(id, parent, box(0, 0, 200, 20), [child], {
        autoLayout: autoLayout(),
        layoutSizing: sizing('hug', vertical),
      });
    const frames = laidOut([
      frame('f', 'p1', box(0, 0, 100, 50), ['g', 'b'], { autoLayout: wrap() }),
      hug('g', 'f', 'h', 'fill'),
      hug('h', 'g', 'a', 'hug'),
      rect('a', 'h', box(0, 0, 40, 20)),
      rect('b', 'f', box(0, 0, 40, 20)),
    ]);
    expect([frames.g!.width, frames.h!.width, frames.b!.x, frames.b!.y]).toEqual([40, 40, 40, 0]);
  });
});

describe('V78-A09 cost', () => {
  it('lays out 1,000 participants (100 fill) in lines', () => {
    const ids = Array.from({ length: 1000 }, (_, i) => `r${i}`);
    const document = documentOf([
      frame('f', 'p1', box(0, 0, 500, 50), ids, {
        autoLayout: wrap({ gap: 2 }),
        layoutSizing: sizing('fixed', 'hug'),
      }),
      ...ids.map((id, i) =>
        rect(
          id,
          'f',
          box(0, 0, 20, 20),
          i % 10 === 0 ? { layoutSizing: sizing('fill', 'fixed') } : {},
        ),
      ),
    ]);
    const times = Array.from({ length: 5 }, () => {
      const draft = new Draft(document);
      const start = performance.now();
      layoutFrame({ tree: draft, measure: undefined }, 'f');
      return performance.now() - start;
    }).sort((a, b) => a - b);
    console.log(`V78-A09 1000 participants in lines, median ${times[2]!.toFixed(3)} ms`);
    // Checked by the recorded sequential command (docs/evidence/v78), which sets V78_COST; beside
    // other work, as in the whole suite, this only logs.
    if (process.env.V78_COST === '1') expect(times[2]!).toBeLessThanOrEqual(5);
  });
});
