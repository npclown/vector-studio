import { describe, expect, it } from 'vitest';
import { canTidy } from '../../packages/editor-core/src/arrange.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { makeAsset } from '../support/v32-images.js';
import {
  depths,
  documentIn,
  editorOf,
  eventsOf,
  noop,
  press,
  select,
  selection,
} from '../support/v145-input.js';
import { arrangement, pageBox } from '../support/v151-tidy.js';
import {
  autoLayout,
  box,
  frame,
  frameIn,
  ok,
  rect,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-151 contract (docs/plans/viz-v151-tidy-up-spacing-contract.md), V151-A01 to A04 and A06.

const RED = { r: 1, g: 0, b: 0, a: 1 };
const idsOf = (nodes: readonly Loose[]) =>
  nodes.filter(({ parent }) => parent === 'p1').map(({ id }) => id);
const group = (id: string, parent: string, bounds: ReturnType<typeof box>, children: string[]) => {
  const { fill, stroke, ...rest } = frame(id, parent, bounds, children);
  void [fill, stroke];
  return { ...rest, type: 'group' } as Loose;
};
/** Rectangles named a, b, c and so on, from `[x, y, width, height]`. */
const rects = (...boxes: readonly (readonly [number, number, number, number])[]): Loose[] =>
  boxes.map((entry, at) => rect(String.fromCharCode(97 + at), 'p1', box(...entry)));
/** A row of layers `size` wide with these gaps. */
const rowOf = (gaps: readonly number[], size = 10): Loose[] => {
  let x = 0;
  return rects(...[0, ...gaps].map((gap, at) => [(x += gap + (at && size)), 0, size, 10] as const));
};
const tidy = (target: Editor, ids: readonly string[]) => ok(target, { type: 'tidyNodes', ids });
const space = (target: Editor, ids: readonly string[], axis: 'horizontal' | 'vertical', to = 0) =>
  ok(target, { type: 'spaceNodes', ids, axis, spacing: to });
const near = (value: readonly number[], expected: readonly number[]) => {
  expect(value).toHaveLength(expected.length);
  value.forEach((entry, at) => expect(Math.abs(entry - expected[at]!)).toBeLessThan(1e-6));
};
/** The top left corners of the layers' page boxes. */
const corners = (target: Editor, ids: readonly string[]) =>
  ids.flatMap((id) => {
    const { x, y } = pageBox(target, id);
    return [x, y];
  });

const JITTER = [
  ...[0, 0, 20, -20, -20, 20],
  ...[-20, 20, 0, 0, 20, 20],
  ...[20, -20, -20, -20, 13, 7],
];
const GRID: Loose[] = rects(
  ...Array.from(
    { length: 9 },
    (_, at) =>
      [
        (at % 3) * 120 + JITTER[at * 2]!,
        Math.floor(at / 3) * 120 + JITTER[at * 2 + 1]!,
        100,
        100,
      ] as const,
  ),
);
const BRICK = rects(
  [0, 0, 100, 100],
  [110, 0, 100, 100],
  [70, 120, 100, 100],
  [180, 120, 100, 100],
);
const CARD = rects([0, 0, 200, 100], [20, 40, 100, 20]);
/** A card with a caption, a plain layer beside it and one below. */
const PILES = rects([0, 0, 200, 100], [20, 40, 100, 20], [230, 7, 50, 50], [9, 140, 60, 20]);
/** `inner` in a frame turned by a quarter about its centre (150, 150). */
const TURNED: Loose[] = [
  frame('f', 'p1', box(100, 100, 100, 100), ['inner'], { rotation: Math.PI / 2 }),
  rect('inner', 'f', box(10, 0, 30, 10)),
  rect('out', 'p1', box(0, 100, 20, 20)),
];

/** A rotated layer, a line of no width, a group, a curve and a boolean in one rough row. */
function kinds() {
  const target = editorOf([
    rect('turned', 'p1', box(0, 0, 100, 20), { rotation: Math.PI / 2 }),
    group('g', 'p1', box(100, 0, 60, 40), ['ga', 'gb']),
    rect('ga', 'g', box(0, 0, 10, 10)),
    rect('gb', 'g', box(40, 30, 20, 10)),
    rect('s1', 'p1', box(400, 0, 100, 100)),
    rect('s2', 'p1', box(490, 90, 60, 60)),
  ]);
  const [line] = ok(target, {
    type: 'createLine',
    start: { x: 80, y: 0 },
    end: { x: 80, y: 40 },
  });
  // The handles reach (200, 100); the curve ends at 75.
  const [arch] = ok(target, {
    type: 'createPath',
    verbs: ['move', 'cubic'],
    points: [200, 0, 300, 0, 300, 100, 200, 100],
    fill: RED,
  });
  const [cut] = ok(target, { type: 'booleanNodes', ids: ['s1', 's2'], op: 'intersect' });
  return { target, line, arch, cut };
}

describe('V151-A01 columns and rows (R1, R2)', () => {
  const cases: readonly [
    string,
    readonly Loose[],
    readonly string[],
    readonly string[],
    readonly number[],
    readonly number[],
  ][] = [
    [
      'a row',
      rects([0, 0, 10, 10], [20, 3, 10, 10], [50, 0, 10, 10]),
      ['a', 'b', 'c'],
      ['abc'],
      [10, 20],
      [],
    ],
    ['a column', rects([0, 0, 10, 10], [2, 30, 20, 10]), ['ab'], ['a', 'b'], [], [20]],
    ['a rough grid', GRID, ['adg', 'beh', 'cfi'], ['abc', 'def', 'ghi'], [-20, -20], [0, -20]],
    [
      'the grid with a hole',
      GRID.filter(({ id }) => id !== 'e'),
      ['adg', 'bh', 'cfi'],
      ['abc', 'df', 'ghi'],
      [-20, -20],
      [20, -20],
    ],
    ['a brick pattern', BRICK, ['a', 'bc', 'd'], ['ab', 'cd'], [-30, -30], [20]],
    [
      'a diagonal',
      rects([0, 0, 10, 10], [50, 40, 10, 10], [100, 90, 10, 10]),
      ['a', 'b', 'c'],
      ['a', 'b', 'c'],
      [40, 40],
      [30, 40],
    ],
    // With `b` as the seed, `c` would join.
    [
      'two layers with one centre, the first in pre-order the seed',
      rects([45, 0, 10, 10], [0, 50, 100, 10], [75, 100, 10, 10]),
      ['ab', 'c'],
      ['a', 'b', 'c'],
      [-25],
      [40, 40],
    ],
    [
      'the same with the wide one first',
      rects([0, 50, 100, 10], [45, 0, 10, 10], [75, 100, 10, 10]),
      ['abc'],
      ['b', 'a', 'c'],
      [],
      [40, 40],
    ],
    ['a card and its caption', CARD, ['ab'], ['ab'], [], []],
    [
      'a small layer whose centre lies in a wide one',
      rects([0, 0, 100, 10], [70, 50, 20, 10]),
      ['ab'],
      ['a', 'b'],
      [],
      [40],
    ],
    [
      "a wide layer that holds a small seed's centre",
      rects([0, 0, 10, 10], [-20, 50, 220, 10]),
      ['ab'],
      ['a', 'b'],
      [],
      [40],
    ],
    // `b` reaches back over `a`, which is no part of its column.
    [
      "a layer under a later column's extent",
      rects([30, 0, 10, 10], [36, 50, 264, 10], [50, 100, 10, 10]),
      ['a', 'bc'],
      ['a', 'b', 'c'],
      [-4],
      [40, 40],
    ],
    // `b`, 12 to 26, lies in the second column, 11 to 61, which its member `d` widens.
    [
      "a layer inside a later column's extent",
      rects([0, 0, 20, 10], [12, 20, 14, 10], [21, 40, 20, 10], [11, 60, 50, 10]),
      ['ab', 'cd'],
      ['a', 'b', 'c', 'd'],
      [-15],
      [10, 10, 10],
    ],
    [
      "a layer inside an earlier column's extent",
      rects([0, 0, 10, 10], [-20, 50, 220, 10], [50, 100, 10, 10]),
      ['ab', 'c'],
      ['a', 'b', 'c'],
      [-150],
      [40, 40],
    ],
  ];

  it.each(cases)('%s', (_, nodes, columns, rows, gapsX, gapsY) => {
    const target = editorOf(nodes);
    const found = arrangement(target, idsOf(nodes));
    expect(found.columns.map((ids) => ids.join(''))).toEqual(columns);
    expect(found.rows.map((ids) => ids.join(''))).toEqual(rows);
    near(found.gapsX, gapsX);
    near(found.gapsY, gapsY);
  });

  it('gives the extents of the bands, and pre-order decides whatever the listed order', () => {
    const target = editorOf(cases[6]![1]);
    for (const ids of [
      ['a', 'b', 'c'],
      ['c', 'b', 'a'],
    ]) {
      expect(arrangement(target, ids)).toMatchObject({
        x: [
          [0, 100],
          [75, 85],
        ],
        y: [
          [0, 10],
          [50, 60],
          [100, 110],
        ],
      });
    }
  });

  it('counts a line of no width, a rotated layer, a group, a curve and a boolean by their boxes', () => {
    const { target, line, arch, cut } = kinds();
    const found = arrangement(target, ['turned', line!, 'g', arch!, cut!]);
    expect(found.columns).toEqual([['turned'], [line], ['g'], [arch], [cut]]);
    near(found.x.flat(), [40, 60, 80, 80, 100, 160, 200, 275, 490, 500]);
    // A line of no width is in the column that its centre lies in.
    ok(target, { type: 'nudgeNodes', ids: [line!], dx: 30, dy: 0 });
    expect(arrangement(target, ['turned', line!, 'g']).columns).toEqual([['turned'], [line, 'g']]);
  });

  it('reads layers of two parents in page space', () => {
    const target = editorOf(TURNED);
    // About (150, 150) by a quarter: x from 200 - 10 to 200, y from 110 to 140.
    const found = arrangement(target, ['inner', 'out']);
    near(found.x.flat(), [0, 20, 190, 200]);
    // Their centres, 110 and 125, are apart, and `inner` starts on that of `out`.
    expect(found.rows).toEqual([['inner', 'out']]);
    near(found.y.flat(), [100, 140]);
    expect(found.columns).toEqual([['out'], ['inner']]);
  });
});

describe('V151-A02 tidyNodes (C2)', () => {
  const cases: readonly [string, readonly Loose[], readonly number[]][] = [
    [
      'a row of three heights gets equal tops',
      rects([0, 0, 10, 10], [20, 3, 10, 20], [50, -2, 10, 30]),
      [0, -2, 25, -2, 50, -2],
    ],
    ['a column gets equal left sides', rects([4, 0, 10, 10], [2, 30, 20, 10]), [2, 0, 2, 30]],
    [
      'a rough grid',
      GRID,
      // Both axes start at -20, and the gaps of -20 and 0 give 0.
      Array.from({ length: 9 }, (_, at) => [
        -20 + (at % 3) * 100,
        -20 + Math.floor(at / 3) * 100,
      ]).flat(),
    ],
    [
      'the grid with a hole',
      GRID.filter(({ id }) => id !== 'e'),
      // The row gaps of 20 and -20 give 0.
      [0, 1, 2, 3, 5, 6, 7, 8]
        .map((at) => [-20 + (at % 3) * 100, -20 + Math.floor(at / 3) * 100])
        .flat(),
    ],
    ['a brick pattern', BRICK, [0, 0, 100, 0, 100, 120, 200, 120]],
    [
      'a diagonal',
      rects([0, 0, 10, 10], [50, 40, 10, 10], [100, 90, 10, 10]),
      [0, 0, 50, 45, 100, 90],
    ],
    [
      'a column as wide as its widest cell',
      rects([0, 0, 10, 10], [2, 20, 50, 10], [70, 0, 10, 10]),
      // The second row is empty at the right; the column is 52 wide before and 50 after.
      [0, 0, 0, 20, 68, 0],
    ],
    [
      'one centre, the narrow one the seed',
      rects([45, 0, 10, 10], [0, 50, 100, 10], [75, 100, 10, 10]),
      [0, 0, 0, 50, 100, 100],
    ],
    [
      'one centre, the wide one the seed',
      rects([0, 50, 100, 10], [45, 0, 10, 10], [75, 100, 10, 10]),
      [0, 50, 0, 0, 0, 100],
    ],
    [
      'a small layer whose centre lies in a wide one',
      rects([0, 0, 100, 10], [70, 50, 20, 10]),
      [0, 0, 0, 50],
    ],
    [
      "a wide layer that holds a small seed's centre",
      rects([0, 0, 10, 10], [-20, 50, 220, 10]),
      [-20, 0, -20, 50],
    ],
    [
      "a layer under a later column's extent",
      rects([30, 0, 10, 10], [36, 50, 264, 10], [50, 100, 10, 10]),
      [30, 0, 40, 50, 40, 100],
    ],
    [
      "a layer inside a later column's extent",
      rects([0, 0, 20, 10], [12, 20, 14, 10], [21, 40, 20, 10], [11, 60, 50, 10]),
      [0, 0, 0, 20, 20, 40, 20, 60],
    ],
    [
      "a layer inside an earlier column's extent",
      rects([0, 0, 10, 10], [-20, 50, 220, 10], [50, 100, 10, 10]),
      [-20, 0, -20, 50, 200, 100],
    ],
    // The second column starts at 230 = 200 + 30, the second row at 140 = 100 + 40.
    ['a pile moves as one piece', PILES, [0, 0, 20, 40, 230, 0, 0, 140]],
    ['two layers', rects([0, 0, 10, 10], [30, 4, 10, 10]), [0, 0, 30, 0]],
  ];

  it.each(cases)('%s', (_, nodes, expected) => {
    const target = editorOf(nodes);
    const ids = idsOf(nodes);
    select(target, ...ids);
    expect(tidy(target, ids)).toEqual([]);
    near(corners(target, ids), expected);
    expect(depths(target)).toEqual([1, 0]);
    expect(selection(target)).toEqual(ids);
    ok(target, { type: 'undo' });
    expect(depths(target)).toEqual([0, 1]);
    near(
      corners(target, ids),
      nodes.flatMap((node) => {
        const { x, y } = node.frame as { x: number; y: number };
        return [x, y];
      }),
    );
  });

  it.each([
    [[10, 14, 21], 10, 15],
    [[12.5, 12.5], 10, 12.5],
    [[2, 3], 10, 3],
    [[-0.3, -0.5], 10, 0],
    [[-8, -8], 100, 0],
    [[12000, 12000], 10, 10000],
  ])('takes for the gaps %j the gap %3$d', (gaps, size, chosen) => {
    const nodes = rowOf(gaps, size);
    const target = editorOf(nodes);
    near(arrangement(target, idsOf(nodes)).gapsX, gaps);
    tidy(target, idsOf(nodes));
    near(
      arrangement(target, idsOf(nodes)).gapsX,
      gaps.map(() => chosen),
    );
    expect(frameIn(target, 'a')).toEqual(box(0, 0, size, 10));
  });

  it('keeps an even gap that is not whole, and a second tidy of that grid moves nothing', () => {
    const nodes = rects(
      ...[0, 1, 2, 3].map(
        (at) => [(at % 2) * 22.5, Math.floor(at / 2) * 22.5 + at, 10, 10] as const,
      ),
    );
    const target = editorOf(nodes);
    tidy(target, idsOf(nodes));
    expect(arrangement(target, idsOf(nodes)).gapsX).toEqual([12.5]);
    const held = documentIn(target);
    tidy(target, idsOf(nodes));
    expect(documentIn(target)).toBe(held);
    expect(depths(target)).toEqual([1, 0]);
  });

  it('moves the roots only, also locked and hidden ones, and each in its own parent', () => {
    const target = editorOf([
      group('g', 'p1', box(0, 5, 60, 40), ['ga', 'gb']),
      rect('ga', 'g', box(0, 0, 10, 10)),
      rect('gb', 'g', box(40, 30, 20, 10)),
      rect('l', 'p1', box(80, 0, 10, 10), { locked: true }),
      rect('h', 'p1', box(120, 4, 10, 10), { visible: false }),
    ]);
    tidy(target, ['ga', 'g', 'l', 'h']);
    // The gaps are 20 and 30.
    expect(frameIn(target, 'g')).toEqual(box(0, 0, 60, 40));
    expect(frameIn(target, 'ga')).toEqual(box(0, 0, 10, 10));
    expect(frameIn(target, 'l')).toEqual(box(85, 0, 10, 10));
    expect(frameIn(target, 'h')).toEqual(box(120, 0, 10, 10));

    const mixed = editorOf(TURNED);
    ok(mixed, { type: 'nudgeNodes', ids: ['out'], dx: 0.5, dy: 0 });
    tidy(mixed, ['inner', 'out']);
    // One row, whose top is that of `out`; the column gap of 169.5 is even.
    near(corners(mixed, ['out', 'inner']), [0.5, 100, 190, 100]);
    near([frameIn(mixed, 'inner').x, frameIn(mixed, 'inner').y], [0, 0]);
  });

  it('moves a rotated layer, a line, a group, a curve and a boolean by their boxes', () => {
    const { target, line, arch, cut } = kinds();
    tidy(target, ['turned', line!, 'g', arch!, cut!]);
    // The gaps 20, 20, 40 and 215 give 74. The boolean, at 90 to 100, is a second row, and the
    // first, from -40, is as high as its highest layer, 100.
    near(
      corners(target, ['turned', line!, 'g', arch!, cut!]),
      [40, -40, 134, -40, 208, -40, 342, -40, 491, 60],
    );
    near([pageBox(target, arch!).width, pageBox(target, cut!).width], [75, 10]);
  });

  it('does nothing for one column and one row', () => {
    const target = editorOf(CARD);
    const held = documentIn(target);
    tidy(target, ['a', 'b']);
    expect(documentIn(target)).toBe(held);
    expect(depths(target)).toEqual([0, 0]);
  });
});

describe('V151-A03 spaceNodes (C1)', () => {
  const AXES = [
    ['horizontal', 'x', 'width'],
    ['vertical', 'y', 'height'],
  ] as const;

  it.each([24, 0, -30, 7.3, 10000, -10000])('sets the gap to %d on either axis', (spacing) => {
    // Two columns of a pile and a pair, and a third; the same turned over for the rows.
    const boxes = [
      [0, 0, 200, 100],
      [20, 40, 100, 20],
      [230, 7, 50, 50],
      [234, 300, 60, 40],
      [400, 11, 31, 20],
    ] as const;
    for (const [axis, low, size] of AXES) {
      const across = low === 'x' ? 'y' : 'x';
      const nodes = rects(
        ...boxes.map(
          ([x, y, w, h]) => (low === 'x' ? [x, y, w, h] : [y, x, h, w]) as (typeof boxes)[0],
        ),
      );
      const target = editorOf(nodes);
      const ids = idsOf(nodes);
      const before = arrangement(target, ids);
      const bands = low === 'x' ? before.columns : before.rows;
      expect(bands).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
      const start = new Map(ids.map((id) => [id, pageBox(target, id)]));
      space(target, ids, axis, spacing);
      const now = new Map(ids.map((id) => [id, pageBox(target, id)]));
      const extents = bands.map((band) => [
        Math.min(...band.map((id) => now.get(id)![low])),
        Math.max(...band.map((id) => now.get(id)![low] + now.get(id)![size])),
      ]);
      near(
        [extents[1]![0]! - extents[0]![1]!, extents[2]![0]! - extents[1]![1]!],
        [spacing, spacing],
      );
      for (const id of ['a', 'b']) expect(now.get(id)).toEqual(start.get(id));
      near([now.get('d')![low] - now.get('c')![low]], [4]);
      for (const id of ids) {
        expect(now.get(id)![across], id).toBe(start.get(id)![across]);
        const { x, y } = frameIn(target, id);
        expect(Object.is(x, -0) || Object.is(y, -0), id).toBe(false);
      }
      expect(depths(target)).toEqual([1, 0]);
    }
  });

  it('writes no -0, also in a turned parent', () => {
    const target = editorOf(TURNED);
    space(target, ['inner', 'out'], 'horizontal', 170);
    space(target, ['inner', 'out'], 'horizontal', 180);
    const { x, y } = frameIn(target, 'inner');
    near([x, y], [10, -10]);
    space(target, ['inner', 'out'], 'horizontal', 170);
    expect(Object.is(frameIn(target, 'inner').y, -0)).toBe(false);
    near([pageBox(target, 'inner').x], [190]);
  });

  it('records no step for one band and for the gap that the layers have', () => {
    const card = editorOf(CARD);
    const held = documentIn(card);
    space(card, ['a', 'b'], 'horizontal', 50);
    space(card, ['a', 'b'], 'vertical', 50);
    expect(documentIn(card)).toBe(held);

    const target = editorOf(rects([0.1, 0, 10.2, 10], [20.7, 0, 10.1, 10], [77.3, 0, 9.9, 10]));
    space(target, ['a', 'b', 'c'], 'horizontal', 0.7);
    const spaced = documentIn(target);
    space(target, ['a', 'b', 'c'], 'horizontal', 0.7);
    expect(documentIn(target)).toBe(spaced);
    expect(depths(target)).toEqual([1, 0]);
  });

  it('keeps the columns where rounding parts two equal centres', () => {
    const target = editorOf(
      rects([0, 0, 100, 10], [200.4, 0, 200, 10], [270.2, 20, 60.4, 10], [345.4, 40, 60, 10]),
    );
    const ids = ['a', 'b', 'c', 'd'];
    const columns = [['a'], ['b', 'c', 'd']];
    expect(arrangement(target, ids).columns).toEqual(columns);
    near(arrangement(target, ids).gapsX, [100.4]);
    space(target, ids, 'horizontal', 0.3);
    expect(arrangement(target, ids).columns).toEqual(columns);
    near(arrangement(target, ids).gapsX, [0.3]);
  });

  it('evens three layers that stand a hair beside whole numbers', () => {
    const target = editorOf(
      rects([-340.0000008, 0, 5, 5], [-360, 0, 5, 5], [-369.9999993, 0, 5, 5]),
    );
    space(target, ['a', 'b', 'c'], 'horizontal', 5);
    near(arrangement(target, ['a', 'b', 'c']).gapsX, [5, 5]);
    select(target, 'a', 'b', 'c');
    near([target.query({ type: 'selectionSpacing' })!.horizontal!], [5]);
  });
});

const PLACED: readonly Loose[] = [
  frame('f', 'p1', box(200, 0, 300, 100), ['x', 'y', 'z'], { autoLayout: autoLayout({ gap: 5 }) }),
  rect('x', 'f', box(0, 0, 10, 10)),
  rect('y', 'f', box(15, 0, 10, 10)),
  rect('z', 'f', box(30, 0, 10, 10)),
  rect('a', 'p1', box(0, 0, 10, 10)),
];

describe('V151-A04 checks (section 4)', () => {
  const makes: readonly [string, (ids: unknown, more?: object) => Command][] = [
    ['tidyNodes', (ids) => ({ type: 'tidyNodes', ids }) as Command],
    [
      'spaceNodes',
      (ids, more) =>
        ({
          type: 'spaceNodes',
          ids,
          axis: 'horizontal',
          spacing: 9,
          ...more,
        }) as unknown as Command,
    ],
  ];
  const invalid = (path: string) => ({ ok: false, code: 'editor.invalid-command', path });
  const start = () => {
    const target = editorOf([
      ...rects([0, 0, 10, 10], [30, 5, 10, 10], [80, 0, 10, 10]),
      group('g', 'p1', box(100, 0, 60, 40), ['ga', 'gb']),
      rect('ga', 'g', box(0, 0, 10, 10)),
      rect('gb', 'g', box(40, 30, 20, 10)),
    ]);
    const [page] = ok(target, { type: 'addPage', name: 'Second' });
    ok(target, { type: 'setActivePage', id: page! });
    const [other] = ok(target, { type: 'createRectangle', frame: box(0, 0, 10, 10) });
    ok(target, { type: 'setActivePage', id: 'p1' });
    return { target, other: other! };
  };

  it.each(makes)('%s: /ids, its fields, the nodes, then their number', (_, make) => {
    const { target, other } = start();
    const held = documentIn(target);
    for (const ids of ['a', [], ['a', 'a', 'b'], undefined, [1, 'a']]) {
      expect(target.execute(make(ids, { axis: 'x' }))).toEqual(invalid('/ids'));
    }
    const unknown = { ok: false, code: 'editor.unknown-node' };
    expect(target.execute(make(['missing']))).toEqual(unknown);
    expect(target.execute(make(['a', 'b', other]))).toEqual(unknown);
    const few = { ok: false, code: 'editor.too-few-nodes' };
    expect(target.execute(make(['a']))).toEqual(few);
    expect(target.execute(make(['ga', 'g', 'gb']))).toEqual(few);
    expect(documentIn(target)).toBe(held);
  });

  it('spaceNodes: /axis before /spacing, both before the nodes', () => {
    const { target } = start();
    const make = makes[1]![1];
    for (const axis of ['x', undefined]) {
      expect(target.execute(make(['missing'], { axis, spacing: 'x' }))).toEqual(invalid('/axis'));
    }
    for (const spacing of ['5', Number.NaN, Infinity, -Infinity, 10001, -10001, undefined, null]) {
      expect(target.execute(make(['missing'], { spacing }))).toEqual(invalid('/spacing'));
    }
  });

  it('leaves children of an auto layout frame to the layout', () => {
    const nodes = PLACED.map((node) => {
      if (node.id === 'f') {
        return { ...node, autoLayout: autoLayout({ gap: 5, counterAlign: 'center' }) };
      }
      return node.id === 'y' ? { ...node, frame: box(15, 0, 10, 30) } : node;
    });
    const ids = ['x', 'y', 'z'];
    const rows = [box(0, 45, 10, 10), box(15, 35, 10, 30), box(30, 45, 10, 10)];
    const order = (target: Editor) =>
      (documentIn(target).nodes.f as unknown as { children: string[] }).children;
    const target = editorOf(nodes);
    // Lays the frame out; a tidy then wants equal tops, which the layout takes back.
    ok(target, { type: 'setLayout', ids: ['f'], autoLayout: { gap: 5 } });
    ok(target, { type: 'nudgeNodes', ids: ['x'], dx: 0, dy: 1 });
    expect(ids.map((id) => frameIn(target, id))).toEqual(rows);
    const held = documentIn(target);
    expect(tidy(target, ids)).toEqual([]);
    expect(documentIn(target)).not.toBe(held);
    expect(ids.map((id) => frameIn(target, id))).toEqual(rows);
    space(target, ids, 'horizontal', 9);
    expect(ids.map((id) => frameIn(target, id))).toEqual(rows);
    // The first column stays, and the others are dropped before it, in their order.
    space(target, ids, 'horizontal', -100);
    expect(order(target)).toEqual(['y', 'z', 'x']);
    expect(frameIn(target, 'y').x).toBe(0);
  });

  it.each(makes)('%s goes through replace in a gesture', (_, make) => {
    const { target } = start();
    const { gesture } = internalsOf(target);
    const held = documentIn(target);
    const command = make(['a', 'b', 'c']) as Parameters<typeof gesture.update>[0];
    expect(gesture.begin()).toBe(true);
    expect(gesture.update(command)).toEqual(invalid('/type'));
    expect(documentIn(target)).toBe(held);
    expect(gesture.replace([command]).ok).toBe(true);
    expect(documentIn(target)).not.toBe(held);
    gesture.commit();
  });
});

const spacing = (target: Editor) => target.query({ type: 'selectionSpacing' });
const T = { key: 'T', code: 'KeyT' };
const chord = (target: Editor, more: object = {}) =>
  press(target, { ...T, ...more }, 'ctrl', 'alt', 'shift');

describe('V151-A06 the query (Q0)', () => {
  it.each([
    ['an even row', rowOf([12, 12]), [3, 1, 12, null]],
    ['an uneven row', rowOf([12, 20]), [3, 1, null, null]],
    ['a column', rects([0, 0, 10, 10], [0, 17, 10, 10]), [1, 2, null, 7]],
    ['a rough grid', GRID, [3, 3, -20, null]],
    ['the grid with a hole', GRID.filter(({ id }) => id !== 'e'), [3, 3, -20, null]],
    ['two layers', rowOf([5]), [2, 1, 5, null]],
    ['one cell', CARD, [1, 1, null, null]],
    ['a negative gap', rowOf([-8, -8], 100), [3, 1, -8, null]],
  ] as const)('%s', (_, nodes, [columns, rows, horizontal, vertical]) => {
    const target = editorOf(nodes);
    select(target, ...idsOf(nodes));
    expect(spacing(target)).toEqual({ columns, rows, horizontal, vertical });
  });

  it('is null where a tidy means nothing', () => {
    const target = editorOf(PLACED);
    for (const ids of [[], ['a'], ['x', 'y'], ['a', 'x'], ['f', 'x']]) {
      select(target, ...ids);
      expect(spacing(target), ids.join()).toBeNull();
      expect(canTidy(documentIn(target), ids), ids.join()).toBe(false);
    }
    select(target, 'f', 'a');
    expect(spacing(target)).toEqual({ columns: 2, rows: 1, horizontal: 190, vertical: null });
  });

  it('is null above 500 layers, where the command still works', () => {
    const nodes = Array.from({ length: 501 }, (_, at) =>
      rect(`r${at}`, 'p1', box((at % 25) * 20, Math.floor(at / 25) * 20 + (at % 2), 10, 10)),
    );
    const ids = idsOf(nodes);
    const target = editorOf(nodes);
    select(target, ...ids.slice(0, 500));
    expect(spacing(target)).toMatchObject({ columns: 25, rows: 20, horizontal: 10 });
    select(target, ...ids);
    expect(spacing(target)).toBeNull();
    expect(chord(target)).toEqual(noop);
    expect(frameIn(target, 'r1')).toEqual(box(20, 0, 10, 10));
  });

  it('is one frozen object until the document or the selection changes', () => {
    const target = editorOf(rowOf([12, 12]));
    select(target, 'a', 'b', 'c');
    const first = spacing(target);
    expect(Object.isFrozen(first)).toBe(true);
    ok(target, { type: 'setTool', tool: 'ellipse' });
    ok(target, { type: 'setTool', tool: 'select' });
    expect(spacing(target)).toBe(first);
    space(target, ['a', 'b', 'c'], 'horizontal', 20);
    expect(spacing(target)).toMatchObject({ horizontal: 20 });
    ok(target, { type: 'nudgeNodes', ids: ['c'], dx: 3, dy: 0 });
    expect(spacing(target)).toMatchObject({ horizontal: null });
    ok(target, { type: 'undo' });
    expect(spacing(target)).toMatchObject({ horizontal: 20 });
    select(target, 'a', 'c');
    expect(spacing(target)).toMatchObject({ columns: 2, horizontal: 50 });
    select(target, 'a');
    expect(spacing(target)).toBeNull();
  });
});

describe('V151-A06 the key (K1)', () => {
  const run = (target: Editor) => target.execute({ type: 'runAction', action: 'tidy' });

  it('tidies by the chord, on a Mac too, and by runAction, in one step', () => {
    for (const [platform, act] of [
      ['other', (target: Editor) => chord(target)],
      ['other', (target: Editor) => chord(target, { key: 'ㅆ' })],
      ['mac', (target: Editor) => press(target, { ...T, key: 'ˇ' }, 'meta', 'alt', 'shift')],
      ['other', (target: Editor) => run(target)],
    ] as const) {
      const target = editorOf(rects([0, 0, 10, 10], [30, 4, 10, 10]), platform);
      select(target, 'a', 'b');
      expect(act(target)).toMatchObject({ ok: true, ids: [] });
      expect(frameIn(target, 'b')).toEqual(box(30, 0, 10, 10));
      expect(depths(target)).toEqual([1, 0]);
      expect(selection(target)).toEqual(['a', 'b']);
    }
  });

  it('acts once for a held key', () => {
    const target = editorOf(rects([0, 0, 10, 10], [30, 4, 10, 10]));
    select(target, 'a', 'b');
    expect(chord(target, { repeat: true })).toEqual(noop);
    expect(depths(target)).toEqual([0, 0]);
  });

  it('is a consumed no-op elsewhere', () => {
    const idle = (target: Editor) => {
      const before = target.getSnapshot();
      const seen = eventsOf(target, () => {
        expect(chord(target)).toEqual(noop);
        expect(run(target)).toEqual({ ok: true, ids: [] });
      });
      expect(seen).toEqual([]);
      expect(target.getSnapshot()).toBe(before);
    };
    const target = editorOf(PLACED);
    for (const ids of [[], ['a'], ['x', 'y', 'z']]) {
      select(target, ...ids);
      idle(target);
    }
    const [path] = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 50, 0, 50, 50],
      fill: RED,
    });
    ok(target, { type: 'enterPathEdit', id: path! });
    idle(target);
    const stops = [
      { offset: 0, color: RED },
      { offset: 1, color: { ...RED, r: 0 } },
    ];
    const [blend] = ok(target, {
      type: 'createRectangle',
      frame: box(0, 0, 50, 50),
      fill: { kind: 'linear', transform: [1, 0, 0, 1, 0, 0], spread: 'pad', stops },
    } as never);
    ok(target, { type: 'enterGradientEdit', id: blend!, paint: { kind: 'fill', index: 0 } });
    idle(target);
    ok(target, { type: 'setImageFill', ids: [blend!], asset: makeAsset(1, 200, 100) });
    ok(target, { type: 'enterImageCrop', id: blend! });
    expect(target.query({ type: 'imageCrop' })?.id).toBe(blend);
    idle(target);
  });

  it('is in the shortcut list and the command search as "Tidy up"', () => {
    const target = editorOf(rowOf([5, 9]));
    const rows = shortcutGroups(target.query({ type: 'keymap' })).find(
      ({ title }) => title === 'Arrange',
    )!.rows;
    const at = rows.findIndex(({ label }) => label === 'Tidy up');
    expect(rows[at]).toEqual({ label: 'Tidy up', chords: ['Ctrl+Alt+Shift+T'] });
    expect(rows[at - 1]!.label).toBe('Distribute vertical spacing');
    const entry = () => commandEntries(target.getSnapshot()).find(({ id }) => id === 'tidy')!;
    expect(entry()).toMatchObject({
      ...{ label: 'Tidy up', group: 'Arrange', shortcut: 'Ctrl+Alt+Shift+T', disabled: true },
    });
    select(target, 'a', 'b', 'c');
    expect(entry().disabled).toBe(false);
    expect(entry().run((command) => target.execute(command))).toEqual({ ok: true, ids: [] });
    near(arrangement(target, ['a', 'b', 'c']).gapsX, [7, 7]);
  });
});
