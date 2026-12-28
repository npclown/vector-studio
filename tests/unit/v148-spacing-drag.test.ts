import { describe, expect, it } from 'vitest';
import type { Editor, Modifiers, PagePoint } from '../../packages/editor-core/src/index.js';
import { box, frame, rect, sizing, type Loose } from '../support/v78-layout-documents.js';
import {
  boxOf,
  bound,
  depth,
  doc,
  instance,
  numberOf,
  ok,
  refsOf,
  sizeOf,
  variables,
} from '../support/v147-numbers.js';
import {
  alt,
  at,
  both,
  ctrl,
  drag,
  fillX,
  gapOf,
  gapPoint,
  hug,
  key,
  laid,
  none,
  paddingOf,
  parts,
  plus,
  row,
  send,
  shift,
  spacing,
  stack,
  zoomTo,
} from '../support/v148-spacing.js';

// V-148 contract (docs/plans/viz-v148-spacing-handles-contract.md), V148-A02 to A06: the press,
// the drag of a padding and of a gap, a click, and a value bound to a variable.

const selected = (target: Editor) => target.query({ type: 'selection' });
const select = (target: Editor, ...ids: string[]) => ok(target, { type: 'setSelection', ids });
const committed = (target: Editor) => target.query({ type: 'committedDocument' });
const paddingPoint = (target: Editor, side: number) => spacing(target)!.padding[side]!.point;
const WHITE = { fill: { r: 1, g: 1, b: 1, a: 1 } };
/** `row` whose child `a` covers the frame, under every handle. */
const covered = (): Loose[] => [
  ...row({}, WHITE).map((node) =>
    node.id === 'f' ? { ...node, children: ['a', 'b', 'k'] } : node,
  ),
  rect('k', 'f', box(0, 0, 300, 200), { layoutPosition: 'absolute' }),
];

/** A left padding as large as the box, whose handle is in its middle, and a gap back over it. */
const overlapping = (gap: number): Loose[] =>
  stack(
    200,
    200,
    { gap, padding: [0, 0, 0, 200], counterAlign: 'center' },
    parts([
      [40, 40],
      [240, 40],
    ]),
  );

describe('V148-A02 the press', () => {
  it('starts no move, over a child and with the deep key', () => {
    for (const modifiers of [none, ctrl]) {
      const target = laid(covered());
      drag(target, [at(125, 200), at(145, 210)], modifiers);
      expect(paddingOf(target)).toEqual([20, 30, 40, 70]);
      expect(boxOf(target, 'f')).toEqual([100, 100, 300, 200]);
      expect(boxOf(target, 'k')).toEqual([0, 0, 300, 200]);
      expect(selected(target)).toEqual(['f']);
      const other = laid(covered());
      drag(other, [at(210, 150), at(230, 150)], modifiers);
      expect(gapOf(other)).toBe(60);
    }
  });

  it('leaves the resize handles, the corner handles, the rotate zones and the rest alone', () => {
    const target = laid(covered());
    drag(target, [at(400, 200), at(420, 200)]);
    expect(sizeOf(target, 'f')).toEqual([320, 200]);
    ok(target, { type: 'undo' });
    drag(target, [at(116, 116), at(126, 126)]);
    expect(doc(target).nodes.f).toMatchObject({ cornerRadii: [10, 10, 10, 10] });
    ok(target, { type: 'undo' });
    drag(target, [at(90, 90), at(90, 110)]);
    expect(doc(target).nodes.f!.rotation).not.toBe(0);
    ok(target, { type: 'undo' });
    drag(target, [at(300, 230), at(320, 240)]);
    expect(boxOf(target, 'f')).toEqual([120, 110, 300, 200]);
    expect(paddingOf(target)).toEqual([20, 30, 40, 50]);
    expect(gapOf(target)).toBe(40);
  });

  it('reaches 8 screen pixels', () => {
    for (const [zoom, reach] of [
      [1, 8],
      [2, 4],
    ] as const) {
      const target = laid(row({}, WHITE));
      zoomTo(target, zoom);
      drag(target, [at(125 + reach, 200), at(145 + reach, 200)]);
      expect(paddingOf(target)[3]).toBe(70);
      ok(target, { type: 'undo' });
      drag(target, [at(125 + reach + 0.1, 200), at(145 + reach + 0.1, 200)]);
      expect(paddingOf(target)[3]).toBe(50);
      expect(boxOf(target, 'f')).toEqual([120, 100, 300, 200]);
    }
  });

  it('takes the nearer of two handles', () => {
    // The handles of the top and left paddings, at (132, 124) and (124, 132).
    for (const [from, expected] of [
      [at(129, 127), [58, 0, 0, 48]],
      [at(127, 129), [48, 0, 0, 58]],
    ] as const) {
      const target = laid(stack(64, 64, { padding: [48, 0, 0, 48] }, []));
      expect([paddingPoint(target, 0), paddingPoint(target, 3)]).toEqual([
        at(132, 124),
        at(124, 132),
      ]);
      drag(target, [from, plus(from, 10, 10)]);
      expect(paddingOf(target)).toEqual(expected);
    }
    // A gap's handle at (195, 200) beside the left padding's at (200, 200).
    for (const [x, gap, left] of [
      [196, -280, 200],
      [199, -290, 210],
    ] as const) {
      const target = laid(overlapping(-290));
      expect([gapPoint(target, 0), paddingPoint(target, 3)]).toEqual([at(195, 200), at(200, 200)]);
      drag(target, [at(x, 200), at(x + 10, 200)]);
      expect([gapOf(target), paddingOf(target)[3]]).toEqual([gap, left]);
    }
  });

  it('takes, at one distance, a padding before a gap and the earlier of a kind', () => {
    // All four paddings meet in the middle: the top one is taken.
    const middle = laid(stack(200, 200, { padding: [200, 200, 200, 200] }, []));
    drag(middle, [at(200, 200), at(190, 180)]);
    expect(paddingOf(middle)).toEqual([180, 200, 200, 200]);
    // A gap at the place of the left padding.
    const shared = laid(overlapping(-280));
    expect(gapPoint(shared, 0)).toEqual(paddingPoint(shared, 3));
    drag(shared, [at(200, 200), at(210, 200)]);
    expect([gapOf(shared), paddingOf(shared)[3]]).toEqual([-280, 210]);
    // Two spaces that are not neighbours at one place.
    const spaces = laid(
      stack(
        200,
        200,
        { gap: -40, counterAlign: 'center' },
        parts([
          [80, 40],
          [60, 40],
          [20, 40],
          [40, 40],
        ]),
      ),
    );
    expect(gapPoint(spaces, 0)).toEqual(at(160, 200));
    expect(gapPoint(spaces, 2)).toEqual(at(160, 200));
    send(spaces, 'pointerdown', at(160, 200));
    expect(spacing(spaces)!.drag).toMatchObject({ kind: 'gap', index: 0 });
  });

  it('acts as today outside the box and on its edge', () => {
    // The first space's handle lies on the bottom edge: a column that runs out there.
    const nodes = [
      ...stack(
        200,
        100,
        { direction: 'vertical', gap: 20 },
        parts([
          [40, 90],
          [40, 60],
        ]),
        WHITE,
      ),
      rect('under', 'p1', box(0, 180, 400, 100)),
    ];
    const target = laid(nodes);
    expect(gapPoint(target, 0)).toEqual(at(120, 200));
    const before = doc(target);
    // Seven pixels below the edge there is only the layer `under`; no spacing drag starts.
    send(target, 'pointerdown', at(120, 207));
    expect(spacing(target)?.drag ?? null).toBeNull();
    send(target, 'pointerup', at(120, 207));
    expect(selected(target)).toEqual(['under']);
    // On the edge the press is a resize's, and a click there changes nothing and ends.
    select(target, 'f');
    drag(target, [at(125, 200)]);
    expect(doc(target)).toBe(before);
    expect(spacing(target)?.drag ?? null).toBeNull();
    select(target, 'f');
    drag(target, [at(125, 200), at(125, 220)]);
    expect(sizeOf(target, 'f')).toEqual([200, 120]);
    // Inside it a press takes the handle.
    ok(target, { type: 'undo' });
    drag(target, [at(120, 199), at(120, 189)]);
    expect(gapOf(target)).toBe(10);
  });

  it('takes no handle for the spaces of children that run out of the frame', () => {
    const nodes = [
      ...stack(
        100,
        100,
        { gap: 40 },
        parts([
          [80, 40],
          [80, 40],
        ]),
      ),
      rect('beside', 'p1', box(210, 90, 60, 60)),
    ];
    const target = laid(nodes);
    // The space is from 180 to 220, its middle on the edge at 200; the next one would be outside.
    expect(spacing(target)!.gaps.map(({ index }) => index)).toEqual([0]);
    const out = laid(
      nodes.map((node) => (node.id === 'a' ? { ...node, frame: box(0, 0, 100, 40) } : node)),
    );
    expect(spacing(out)!.gaps).toEqual([]);
    drag(out, [at(222, 118), at(242, 118)]);
    expect(gapOf(out)).toBe(40);
    expect(boxOf(out, 'beside')).toEqual([230, 90, 60, 60]);
  });

  it('starts a marquee or a rotation at the place of a space outside the frame', () => {
    // The space is from 200 to 220, its middle at (210, 105): outside the box, near its corner.
    const nodes = (gap: number) =>
      stack(
        100,
        100,
        { gap },
        parts([
          [100, 10],
          [80, 10],
        ]),
      );
    const turned = laid(nodes(20));
    expect(spacing(turned)!.gaps).toEqual([]);
    drag(turned, [at(210, 105), at(210, 135)]);
    expect(doc(turned).nodes.f!.rotation).not.toBe(0);
    expect(gapOf(turned)).toBe(20);
    // With a gap of 80 the middle, (240, 105), is beyond the rotate zone.
    const wide = laid(nodes(80));
    expect(spacing(wide)!.gaps).toEqual([]);
    const before = doc(wide);
    send(wide, 'pointerdown', at(240, 105));
    send(wide, 'pointermove', at(260, 125));
    expect(JSON.stringify(wide.query({ type: 'overlay' }))).toContain('"kind":"marquee"');
    expect(spacing(wide)?.drag ?? null).toBeNull();
    send(wide, 'pointerup', at(260, 125));
    expect(doc(wide)).toBe(before);
    expect(depth(wide)).toBe(0);
  });

  it('takes no handle with the scale tool', () => {
    const target = laid(row({}, WHITE));
    ok(target, { type: 'setTool', tool: 'scale' });
    drag(target, [at(125, 200), at(145, 210)]);
    expect(paddingOf(target)).toEqual([20, 30, 40, 50]);
    expect(boxOf(target, 'f')).toEqual([120, 110, 300, 200]);
  });

  it('names the sides of keys that changed without a movement', () => {
    const target = laid(row());
    const from = paddingPoint(target, 3);
    send(target, 'pointerdown', from);
    send(target, 'pointermove', from, alt);
    expect(spacing(target)!.drag!.sides).toEqual([1, 3]);
    send(target, 'pointerup', from);
    expect(depth(target)).toBe(0);
  });

  it('changes a gap that is not whole only from half a unit on', () => {
    const target = laid(row({ gap: 40.4 }));
    const from = gapPoint(target, 0);
    send(target, 'pointerdown', from);
    send(target, 'pointermove', plus(from, 10, 0));
    expect(gapOf(target)).toBe(50);
    send(target, 'pointermove', plus(from, 0.6, 0));
    expect(gapOf(target)).toBe(41);
    send(target, 'pointermove', plus(from, 0.4, 0));
    expect(doc(target)).toBe(committed(target));
    send(target, 'pointerup', from);
  });
});

describe('V148-A03 a padding', () => {
  it('follows the drag of each side by the inward movement', () => {
    for (const [side, dx, dy] of [
      [0, 0, 1],
      [1, -1, 0],
      [2, 0, -1],
      [3, 1, 0],
    ] as const) {
      const target = laid(row());
      const from = paddingPoint(target, side);
      const across = (n: number) => plus(from, dx * n + dy * 9, dy * n + dx * 9);
      send(target, 'pointerdown', from);
      for (const [move, by] of [
        [12, 12],
        [-7, -7],
        [12.4, 12],
        [12.6, 13],
      ] as const) {
        send(target, 'pointermove', across(move));
        const expected = [20, 30, 40, 50];
        expected[side]! += by;
        expect(paddingOf(target)).toEqual(expected);
      }
      send(target, 'pointerup', across(10));
      expect(paddingOf(target)[side]).toBe([20, 30, 40, 50][side]! + 10);
      expect(depth(target)).toBe(1);
      ok(target, { type: 'undo' });
      expect(paddingOf(target)).toEqual([20, 30, 40, 50]);
    }
  });

  it('works in the axes of a rotated frame in a rotated parent', () => {
    const [f, ...children] = row();
    const nodes = [
      frame('g', 'p1', box(50, 60, 600, 500), ['f'], { rotation: 0.5 }),
      { ...f!, parent: 'g', rotation: 0.3 },
      ...children,
    ];
    const [c, s] = [Math.cos(0.8), Math.sin(0.8)];
    const target = laid(nodes);
    const left = paddingPoint(target, 3);
    drag(target, [left, plus(left, 15 * c, 15 * s)]);
    expect(paddingOf(target)).toEqual([20, 30, 40, 65]);
    const bottom = paddingPoint(target, 2);
    drag(target, [bottom, plus(bottom, 15 * s, -15 * c)]);
    expect(paddingOf(target)).toEqual([20, 30, 55, 65]);
    const gap = gapPoint(target, 0);
    drag(target, [gap, plus(gap, 15 * c, 15 * s)]);
    expect(gapOf(target)).toBe(55);
  });

  it('changes nothing within 4 screen pixels of the press', () => {
    const target = laid(row());
    const before = doc(target);
    send(target, 'pointerdown', at(125, 200));
    send(target, 'pointermove', at(128.9, 200));
    expect(doc(target)).toBe(before);
    send(target, 'pointermove', at(129, 200));
    expect(paddingOf(target)[3]).toBe(54);
    // Then the movement since the press counts, however small.
    send(target, 'pointermove', at(126, 200));
    expect(paddingOf(target)[3]).toBe(51);
    send(target, 'pointerup', at(126, 200));
    zoomTo(target, 4);
    send(target, 'pointerdown', at(125.5, 200));
    send(target, 'pointermove', at(126.5, 200));
    expect(paddingOf(target)[3]).toBe(52);
    send(target, 'pointerup', at(126.5, 200));
  });

  it('rounds from a value that is not whole, and stays within the limits', () => {
    const target = laid(row({ padding: [20, 30, 40, 50.4] }));
    const from = paddingPoint(target, 3);
    send(target, 'pointerdown', from);
    send(target, 'pointermove', plus(from, 10, 0));
    expect(paddingOf(target)[3]).toBe(60);
    send(target, 'pointermove', plus(from, 0.6, 0));
    expect(paddingOf(target)[3]).toBe(51);
    // Under half a unit nothing changes, whatever the value rounds to.
    send(target, 'pointermove', plus(from, 0.4, 0));
    expect(doc(target)).toBe(committed(target));
    send(target, 'pointermove', plus(from, -500, 0));
    expect(Object.is(paddingOf(target)[3], 0)).toBe(true);
    send(target, 'pointermove', plus(from, 50000, 0));
    expect(paddingOf(target)[3]).toBe(10000);
    send(target, 'pointerup', plus(from, -50.6, 0));
    expect(Object.is(paddingOf(target)[3], 0)).toBe(true);
  });

  it('changes the opposite side with Alt and all with Alt and Shift, during the drag too', () => {
    const target = laid(row());
    const left = at(125, 200);
    send(target, 'pointerdown', left);
    send(target, 'pointermove', plus(left, 13, 0));
    expect(paddingOf(target)).toEqual([20, 30, 40, 63]);
    key(target, 'keydown', 'Alt', alt);
    expect(paddingOf(target)).toEqual([20, 63, 40, 63]);
    key(target, 'keydown', 'Shift', both);
    expect(paddingOf(target)).toEqual([63, 63, 63, 63]);
    key(target, 'keyup', 'Alt', shift);
    expect(paddingOf(target)).toEqual([20, 30, 40, 60]);
    key(target, 'keyup', 'Shift', none);
    expect(paddingOf(target)).toEqual([20, 30, 40, 63]);
    send(target, 'pointerup', plus(left, 13, 0), alt);
    expect(paddingOf(target)).toEqual([20, 63, 40, 63]);
    expect(depth(target)).toBe(1);
    // Vertical sides.
    drag(target, [at(250, 116), at(250, 126)], alt);
    expect(paddingOf(target)).toEqual([30, 63, 30, 63]);
  });

  it('takes multiples of 10 with Shift', () => {
    const target = laid(row({ padding: [20, 30, 40, 52] }));
    const left = at(126, 200);
    send(target, 'pointerdown', left, shift);
    for (const [move, value] of [
      [4, 60],
      [13, 70],
      [2, 50],
      [-60, 0],
    ] as const) {
      send(target, 'pointermove', plus(left, move, 0), shift);
      expect(paddingOf(target)[3]).toBe(value);
    }
    expect(Object.is(paddingOf(target)[3], 0)).toBe(true);
  });

  it('moves the children of a fixed frame, and grows one that hugs from its corner', () => {
    const target = laid(row());
    drag(target, [at(125, 200), at(145, 200)]);
    expect(boxOf(target, 'f')).toEqual([100, 100, 300, 200]);
    expect(boxOf(target, 'a')).toEqual([70, 20, 40, 60]);
    const hugging = laid(row({}, hug));
    expect(boxOf(hugging, 'f')).toEqual([100, 100, 210, 120]);
    const right = paddingPoint(hugging, 1);
    drag(hugging, [right, plus(right, -20, 0)]);
    expect(boxOf(hugging, 'f')).toEqual([100, 100, 230, 120]);
    expect(boxOf(hugging, 'a')).toEqual([50, 20, 40, 60]);
  });

  it('carries the instances of a dragged component along', () => {
    const [f, ...children] = row({}, hug);
    const target = laid([
      { ...f!, type: 'symbol' },
      ...children,
      instance('i', 'p1', 'f', box(600, 100, 210, 120), hug),
    ]);
    drag(target, [at(125, 160), at(145, 160)]);
    expect(paddingOf(target)[3]).toBe(70);
    expect(sizeOf(target, 'i')).toEqual([230, 120]);
  });

  it('records no step for a drag out and back or a click, and Escape restores', () => {
    const target = laid(row({ padding: [20, 30, 40, 50.4] }));
    const before = doc(target);
    const left = paddingPoint(target, 3);
    for (const modifiers of [none, alt, shift]) {
      drag(target, [left, plus(left, 30, 0), left], modifiers);
      expect(doc(target)).toBe(before);
    }
    drag(target, [left]);
    expect(depth(target)).toBe(0);
    select(target, 'f');
    send(target, 'pointerdown', left);
    send(target, 'pointermove', plus(left, 30, 0));
    key(target, 'keydown', 'Escape');
    expect(doc(target)).toBe(before);
    send(target, 'pointerup', plus(left, 30, 0));
    expect(depth(target)).toBe(0);
    expect(spacing(target)!.drag).toBeNull();
  });

  it('keeps the handles of a frame that shrinks under 64 pixels until the release', () => {
    const target = laid(stack(90, 90, { padding: [20, 20, 20, 50] }, parts([[20, 50]]), hug));
    const left = paddingPoint(target, 3);
    send(target, 'pointerdown', left);
    send(target, 'pointermove', plus(left, -45, 0));
    expect(sizeOf(target, 'f')).toEqual([45, 90]);
    expect(spacing(target)).toMatchObject({ id: 'f', drag: { index: 3, value: 5 } });
    expect(spacing(target)!.padding).toHaveLength(4);
    send(target, 'pointerup', plus(left, -45, 0));
    expect(spacing(target)).toBeNull();
    expect(sizeOf(target, 'f')).toEqual([45, 90]);
  });
});

/**
 * The gap after a drag of the space `index` by 10 along the main axis, and the way its handle
 * really moves when the gap grows by one (0 when it stays), read from another editor.
 */
function directionOf(nodes: readonly Loose[], index: number) {
  const target = laid(nodes);
  const { direction, gap } = spacing(target)!;
  const main = (p: PagePoint) => (direction === 'horizontal' ? p.x : p.y);
  const from = gapPoint(target, index);
  const steps = depth(target);
  drag(target, [from, direction === 'horizontal' ? plus(from, 10, 0) : plus(from, 0, 10)]);
  expect(depth(target)).toBe(steps + 1);
  const other = laid(nodes);
  ok(other, { type: 'setLayout', ids: ['f'], autoLayout: { gap: gap + 1 } });
  const moved = main(gapPoint(other, index)) - main(from);
  return { sign: Math.sign(gapOf(target) - gap), moved: Math.abs(moved) < 1e-6 ? 0 : moved };
}

describe('V148-A04 a gap', () => {
  const two = parts([
    [60, 40],
    [60, 40],
  ]);
  const three = parts([
    [60, 40],
    [60, 40],
    [60, 40],
  ]);
  const fills = (id: string, extra = {}) =>
    parts(
      [
        [60, 40],
        [60, 40],
        [60, 40],
      ],
      { [id]: { ...fillX, ...extra } },
    );
  const cases: readonly (readonly [string, Loose[], readonly number[]])[] = [
    ['start, two', stack(300, 200, { gap: 20 }, two), [1]],
    ['start, three', stack(300, 200, { gap: 20 }, three), [1, 1]],
    ['centre, two', stack(300, 200, { gap: 20, primaryAlign: 'center' }, two), [0]],
    ['centre, three', stack(300, 200, { gap: 20, primaryAlign: 'center' }, three), [-1, 1]],
    ['end, two', stack(300, 200, { gap: 20, primaryAlign: 'end' }, two), [-1]],
    ['end, three', stack(300, 200, { gap: 20, primaryAlign: 'end' }, three), [-1, -1]],
    ['a filling part first', stack(300, 200, { gap: 20 }, fills('a')), [-1, -1]],
    ['a filling part last', stack(300, 200, { gap: 20 }, fills('c')), [1, 1]],
    ['a filling part between', stack(300, 200, { gap: 20 }, fills('b')), [1, -1]],
    [
      'a filling part held by its limit',
      stack(300, 200, { gap: 20 }, fills('a', { layoutLimits: { maxWidth: 40 } })),
      [1, 1],
    ],
    [
      'hug',
      stack(300, 200, { gap: 20, primaryAlign: 'end' }, three, {
        layoutSizing: sizing('hug', 'fixed'),
      }),
      [1, 1],
    ],
    [
      'hug held by minWidth, end',
      stack(300, 200, { gap: 20, primaryAlign: 'end' }, two, {
        layoutSizing: sizing('hug', 'fixed'),
        layoutLimits: { minWidth: 300 },
      }),
      [-1],
    ],
    [
      'a column at the end',
      stack(200, 300, { direction: 'vertical', gap: 20, primaryAlign: 'end' }, two),
      [-1],
    ],
  ];

  it.each(cases)('drags the way its handle moves: %s', (_, nodes, expected) => {
    expected.forEach((moves, index) => {
      const { sign, moved } = directionOf(nodes, index);
      expect(Math.sign(moved)).toBe(moves);
      expect(sign).toBe(moves === 0 ? 1 : moves);
    });
  });

  it('drags the way it moves on the shorter line of a wrapping frame that hugs', () => {
    const nodes = stack(
      240,
      200,
      { gap: 20, wrap: true, primaryAlign: 'end' },
      parts([
        [100, 40],
        [100, 40],
        [60, 40],
        [60, 40],
      ]),
      { layoutSizing: sizing('hug', 'fixed'), layoutLimits: { maxWidth: 240 } },
    );
    // The frame grows with its first line by 1, and the space of the second is half of that behind.
    expect(sizeOf(laid(nodes), 'f')).toEqual([220, 200]);
    expect(directionOf(nodes, 2)).toEqual({ sign: 1, moved: 0.5 });
  });

  const dragged = (nodes: readonly Loose[], index: number, by = 10) => {
    const target = laid(nodes);
    const from = gapPoint(target, index);
    const before = gapOf(target);
    drag(target, [from, plus(from, by, 0)]);
    return Math.sign(gapOf(target) - before);
  };

  it('tries a smaller gap where one more unit breaks the line or lets a part join it', () => {
    const full = stack(
      300,
      200,
      { gap: 15, wrap: true, primaryAlign: 'end' },
      parts([
        [90, 40],
        [90, 40],
        [90, 40],
      ]),
    );
    expect([dragged(full, 0), dragged(full, 1)]).toEqual([-1, -1]);
    const joins = stack(
      300,
      200,
      { gap: 15, wrap: true, primaryAlign: 'center' },
      parts([
        [90, 40],
        [90, 40],
        [90, 40],
        [40, 40],
        [40, 40],
        [40, 40],
      ]),
    );
    expect(spacing(laid(joins))!.gaps.map(({ index }) => index)).toEqual([0, 1, 3, 4]);
    expect(dragged(joins, 3)).toBe(-1);
  });

  it('tries a smaller gap at the largest one', () => {
    const wide = stack(20300, 200, { gap: 10000, primaryAlign: 'end' }, two);
    const target = laid(wide);
    const from = gapPoint(target, 0);
    drag(target, [from, plus(from, 10, 0)]);
    expect(gapOf(target)).toBe(9990);
  });

  it('changes nothing by its trial', () => {
    const target = laid(cases[5]![1]);
    const before = doc(target);
    const seen: unknown[] = [];
    target.subscribe((event) => seen.push(event));
    send(target, 'pointerdown', gapPoint(target, 0));
    expect(doc(target)).toBe(before);
    expect(target.query({ type: 'history' })).toEqual({ undoDepth: 0, redoDepth: 0 });
    expect(seen).toEqual([{ type: 'session', field: 'spacing' }]);
  });

  it('goes below 0, keeps to the limits and writes no -0', () => {
    const target = laid(stack(300, 200, { gap: 20 }, two));
    const from = gapPoint(target, 0);
    send(target, 'pointerdown', from);
    for (const [by, value] of [
      [-30, -10],
      [-20, 0],
      [-20.4, 0],
      [-99999, -10000],
      [99999, 10000],
    ] as const) {
      send(target, 'pointermove', plus(from, by, 5));
      expect(Object.is(gapOf(target), value)).toBe(true);
      expect(Object.is(spacing(target)!.drag!.value, value)).toBe(true);
    }
    send(target, 'pointermove', plus(from, -23, 0), shift);
    expect(Object.is(gapOf(target), 0)).toBe(true);
    send(target, 'pointermove', plus(from, 17, 0), shift);
    expect(gapOf(target)).toBe(40);
    // Alt does nothing, with Shift or without.
    send(target, 'pointermove', plus(from, 17, 0), both);
    expect(gapOf(target)).toBe(40);
    send(target, 'pointermove', plus(from, 17, 0), alt);
    expect(gapOf(target)).toBe(37);
  });

  it('keeps the space of the press when a child moves to another line', () => {
    const target = laid(
      stack(
        300,
        300,
        { gap: 20, wrap: true },
        parts([
          [80, 40],
          [80, 40],
          [80, 40],
          [80, 40],
          [80, 40],
        ]),
      ),
    );
    const from = gapPoint(target, 1);
    send(target, 'pointerdown', from);
    send(target, 'pointermove', plus(from, 30, 0));
    expect(gapOf(target)).toBe(50);
    // Now c starts the second line: the space from b names no entry.
    expect(spacing(target)!.drag).toMatchObject({ kind: 'gap', index: 1, value: 50 });
    expect(spacing(target)!.gaps.map(({ index }) => index)).toEqual([0, 2]);
    send(target, 'pointermove', plus(from, 5, 0));
    expect(spacing(target)!.gaps.map(({ index }) => index)).toEqual([0, 1, 3]);
    send(target, 'pointermove', plus(from, 40, 0));
    send(target, 'pointerup', plus(from, 40, 0));
    expect(gapOf(target)).toBe(60);
    expect(depth(target)).toBe(1);
  });

  it('records no step for a drag out and back or a click, and Escape restores', () => {
    const target = laid(stack(300, 200, { gap: 20 }, two));
    const before = doc(target);
    const from = gapPoint(target, 0);
    drag(target, [from, plus(from, 30, 0), from]);
    expect(doc(target)).toBe(before);
    drag(target, [from]);
    select(target, 'f');
    send(target, 'pointerdown', from);
    send(target, 'pointermove', plus(from, 30, 0));
    expect(gapOf(target)).toBe(50);
    key(target, 'keydown', 'Escape');
    expect(doc(target)).toBe(before);
    send(target, 'pointerup', plus(from, 30, 0));
    expect(depth(target)).toBe(0);
  });
});

describe('V148-A05 a click on a handle', () => {
  const after = (point: PagePoint, modifiers: Modifiers) => {
    const target = laid(covered());
    drag(target, [point], modifiers);
    return [selected(target), target.query({ type: 'scope' }), depth(target)];
  };

  it('selects the child under it, also when the pointer slips, as beside the handle', () => {
    for (const point of [at(125, 200), at(210, 150)]) {
      const target = laid(covered());
      send(target, 'pointerdown', point);
      send(target, 'pointermove', plus(point, 2, 2));
      send(target, 'pointerup', plus(point, 3, 0));
      expect(selected(target)).toEqual(['k']);
      expect(depth(target)).toBe(0);
      expect(target.query({ type: 'document' }).nodes.f).toEqual(
        laid(covered()).query({ type: 'document' }).nodes.f,
      );
    }
    for (const modifiers of [{ ...none, shift: true }, ctrl, alt]) {
      expect(after(at(125, 200), modifiers)).toEqual(after(at(300, 240), modifiers));
    }
  });

  it('ends where a corner radius handle and a padding handle overlap', () => {
    const nodes = [
      frame('f', 'p1', box(100, 100, 300, 128), ['k'], {
        ...WHITE,
        cornerRadii: [64, 64, 64, 64],
        autoLayout: {
          direction: 'horizontal',
          gap: 0,
          padding: [0, 0, 0, 128],
          primaryAlign: 'start',
          counterAlign: 'start',
        },
      }),
      rect('k', 'f', box(0, 0, 300, 128), { layoutPosition: 'absolute' }),
    ];
    const target = laid(nodes);
    expect(paddingPoint(target, 3)).toEqual(at(164, 164));
    expect(target.query({ type: 'cornerHandles' })!.points[0]).toEqual(at(164, 164));
    drag(target, [at(164, 164)]);
    expect(selected(target)).toEqual(['k']);
    expect(depth(target)).toBe(0);
    // A drag there rounds the corner.
    select(target, 'f');
    drag(target, [at(164, 164), at(154, 154)]);
    expect(doc(target).nodes.f).toMatchObject({ cornerRadii: [54, 54, 54, 54] });
    expect(paddingOf(target)[3]).toBe(128);
  });
});

describe('V148-A06 a value bound to a variable', () => {
  const tables = variables([numberOf('g', 40, 60), numberOf('p', 50, 80), numberOf('q', 60, 60)]);

  it('ends the binding of the gap in the step of the drag', () => {
    const target = laid(row({}, bound({ gap: 'g' })), tables);
    const from = gapPoint(target, 0);
    const before = doc(target);
    drag(target, [from, plus(from, 30, 0), from]);
    expect(doc(target)).toBe(before);
    expect(refsOf(target, 'f')).toEqual(['gap']);
    drag(target, [from, plus(from, 15, 0)]);
    expect(gapOf(target)).toBe(55);
    expect(refsOf(target, 'f')).toEqual([]);
    expect(depth(target)).toBe(1);
    ok(target, { type: 'undo' });
    expect(gapOf(target)).toBe(40);
    expect(refsOf(target, 'f')).toEqual(['gap']);
  });

  it('ends only the bindings of paddings whose value changes', () => {
    // The left side goes from 50 to 60, which the right side has.
    const target = laid(
      row({ padding: [20, 60, 40, 50] }, bound({ paddingLeft: 'p', paddingRight: 'q' })),
      tables,
    );
    drag(target, [at(125, 200), at(145, 200), at(135, 200)], alt);
    expect(paddingOf(target)).toEqual([20, 60, 40, 60]);
    expect(refsOf(target, 'f')).toEqual(['paddingRight']);
    ok(target, { type: 'undo' });
    expect(refsOf(target, 'f').sort()).toEqual(['paddingLeft', 'paddingRight']);
  });

  it('leaves an instance in a frame of another mode with the stored value', () => {
    const [f, ...children] = row({}, { ...bound({ gap: 'g' }), ...hug });
    const target = laid(
      [
        { ...f!, type: 'symbol' },
        ...children,
        frame('m', 'p1', box(600, 100, 400, 300), ['i'], { variableMode: 'comfy' }),
        instance('i', 'm', 'f', box(0, 0, 210, 120), hug),
      ],
      tables,
    );
    const from = gapPoint(target, 0);
    drag(target, [from, plus(from, 15, 0)]);
    expect(gapOf(target)).toBe(55);
    expect(refsOf(target, 'f')).toEqual([]);
    // 40 + 50 for the children, 80 for the paddings, 55 for the gap.
    expect(sizeOf(target, 'i')).toEqual([225, 120]);
  });
});
