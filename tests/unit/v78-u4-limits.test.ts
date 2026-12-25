import {
  parseDocument,
  serializeDocument,
  validateDocument,
  type AutoLayout,
  type LayoutLimits,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { DocumentCommand, Editor, Modifiers } from '../../packages/editor-core/src/index.js';
import { layoutFrame } from '../../packages/editor-core/src/auto-layout.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { apply, localTransform } from '../../packages/editor-core/src/geometry.js';
import { limitCommand, limitFields } from '../../packages/ui/src/layout-model.js';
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
  type Box,
  type Loose,
} from '../support/v78-layout-documents.js';
import { HOLDERS, useHolder } from '../support/v125-holders.js';

// V-78 U4 (docs/plans/viz-v78-auto-layout-options-contract.md): minimum and maximum sizes.
// V78-A01, A02, A04 to A07 and A09 for `layoutLimits`.

const limits = (value: LayoutLimits) => ({ layoutLimits: value });
const FILL_W = { layoutSizing: sizing('fill', 'fixed') };
const FILL_H = { layoutSizing: sizing('fixed', 'fill') };
const HUG = { layoutSizing: sizing('hug', 'hug') };

/** A frame `f` with rectangles `a`, `b`, … of 40 × 20, each with its own extra fields. */
function row(
  width: number,
  layout: Partial<AutoLayout>,
  each: readonly Record<string, unknown>[],
  extra: Record<string, unknown> = {},
  height = 50,
): Loose[] {
  const ids = each.map((_, i) => 'abcdegh'[i]!);
  return [
    frame('f', 'p1', box(0, 0, width, height), ids, { autoLayout: autoLayout(layout), ...extra }),
    ...each.map((own, i) => rect(ids[i]!, 'f', box(0, 0, 40, 20), own)),
  ];
}

const size = (id: string, frameBox: Box): DocumentCommand => ({
  type: 'setFrames',
  frames: [{ id, frame: frameBox }],
});
const limitsIn = (target: Editor, id: string) =>
  (nodeIn(target, id) as { layoutLimits?: LayoutLimits }).layoutLimits;
const widths = (frames: Record<string, Box>, ids: string) =>
  [...ids].map((id) => frames[id]!.width);
const xs = (frames: Record<string, Box>, ids: string) => [...ids].map((id) => frames[id]!.x);

describe('V78-A01 layoutLimits in the document', () => {
  const read = (value: unknown) =>
    validateDocument(rawDocument([rect('a', 'p1', box(0, 0, 9, 9), { layoutLimits: value })]));

  it('round-trips in its key order after layoutPosition, a minimum above a maximum too', () => {
    const document = documentOf([
      rect('a', 'p1', box(0, 0, 9, 9), {
        layoutPosition: 'absolute',
        ...limits({ maxHeight: 1, minHeight: 100000, minWidth: 0 }),
      }),
    ]);
    const value = serializeDocument(document);
    const compact = value.replace(/\s/g, '');
    expect(compact).toContain(
      '"layoutPosition":"absolute","layoutLimits":{"minWidth":0,"minHeight":100000,"maxHeight":1}',
    );
    const parsed = parseDocument(value);
    expect(parsed.ok && serializeDocument(parsed.document)).toBe(value);
  });

  it('drops an empty object and reads −0 as 0', () => {
    const empty = read({});
    expect(empty.ok && 'layoutLimits' in empty.document.nodes.a!).toBe(false);
    const zero = read({ minWidth: -0 });
    const value = zero.ok
      ? (zero.document.nodes.a as { layoutLimits?: LayoutLimits }).layoutLimits!.minWidth
      : undefined;
    expect(Object.is(value, 0)).toBe(true);
  });

  it.each([
    [{ minWidth: -1 }, '/minWidth'],
    [{ maxWidth: 0.5 }, '/maxWidth'],
    [{ maxHeight: 100001 }, '/maxHeight'],
    [{ minHeight: '5' }, '/minHeight'],
    [{ minHeight: null }, '/minHeight'],
    [{ depth: 3 }, '/depth'],
    [null, ''],
    [[], ''],
    [5, ''],
  ])('refuses %j', (value, path) => {
    expect(read(value)).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: `/nodes/a/layoutLimits${path}`,
    });
  });

  it('is refused in a document and a clipboard fragment before v8', () => {
    const node = rect('a', 'p1', box(0, 0, 9, 9), limits({ minWidth: 5 }));
    expect(validateDocument({ ...rawDocument([node]), schemaVersion: 7 }).ok).toBe(false);
    const target = editorOf([node]);
    ok(target, { type: 'copy', ids: ['a'] });
    const copied = target.query({ type: 'clipboard' }) as string;
    const older = copied.replace('"schemaVersion":8,', '"schemaVersion":7,');
    expect(target.execute({ type: 'paste', text: older })).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
    });
  });
});

describe('V78-A02 limits in the layout', () => {
  // Two boxes of 40 with a gap of 10 are 90 wide.
  it.each([
    ['start', { minWidth: 120 }, 120, [0, 50]],
    ['center', { minWidth: 120 }, 120, [15, 65]],
    ['end', { minWidth: 120 }, 120, [30, 80]],
    ['spaceBetween', { minWidth: 120 }, 120, [0, 80]],
    ['start', { maxWidth: 60 }, 60, [0, 50]],
    ['center', { maxWidth: 60 }, 60, [-15, 35]],
    ['end', { maxWidth: 60 }, 60, [-30, 20]],
    ['spaceBetween', { maxWidth: 60 }, 60, [0, 20]],
    ['start', { minWidth: 120, maxWidth: 60 }, 120, [0, 50]],
  ] as const)('holds a hugging frame, %s %j', (primaryAlign, own, width, at) => {
    const frames = laidOut(row(1, { gap: 10, primaryAlign }, [{}, {}], { ...HUG, ...limits(own) }));
    expect(frames.f!.width).toBe(width);
    expect(xs(frames, 'ab')).toEqual(at);
  });

  it('holds the cross size of a hugging frame and centres in it', () => {
    const frames = laidOut(
      row(1, { counterAlign: 'center' }, [{}], { ...HUG, ...limits({ minHeight: 60 }) }),
    );
    expect(frames.f!.height).toBe(60);
    expect(frames.a!.y).toBe(20);
  });

  it.each([
    ['none', [{}, {}, {}], [100, 100, 100]],
    ['a maximum', [{ maxWidth: 50 }, {}, {}], [50, 125, 125]],
    ['a minimum', [{ minWidth: 200 }, {}, {}], [200, 50, 50]],
    // 100 each: 50 and 130; the maximum weighs more and freezes first, then 125 is below 130.
    ['both, in two rounds', [{ maxWidth: 50 }, { minWidth: 130 }, {}], [50, 130, 120]],
    // 100 each: 130 + 130 weigh more than 50; then all 40 left go to the first.
    ['minimums first', [{ maxWidth: 50 }, { minWidth: 130 }, { minWidth: 130 }], [40, 130, 130]],
    ['a minimum above the maximum', [{ minWidth: 80, maxWidth: 20 }, {}, {}], [80, 110, 110]],
  ] as const)('shares the free space: %s', (_name, own, expected) => {
    const each = own.map((value) => ({ ...FILL_W, ...limits(value) }));
    expect(widths(laidOut(row(300, {}, each)), 'abc')).toEqual(expected);
  });

  it('shares a width that does not divide, and none at all', () => {
    const six = (own: LayoutLimits) =>
      Array.from({ length: 6 }, () => ({ ...FILL_W, ...limits(own) }));
    expect(widths(laidOut(row(8, {}, six({ maxWidth: 90 }))), 'abcdeg')).toEqual(
      Array.from({ length: 6 }, () => 8 / 6),
    );
    expect(widths(laidOut(row(8, { gap: 10 }, six({ minWidth: 3 }))), 'abcdeg')).toEqual(
      Array.from({ length: 6 }, () => 3),
    );
    expect(widths(laidOut(row(8, { gap: 10 }, six({ maxWidth: 3 }))), 'abcdeg')).toEqual(
      Array.from({ length: 6 }, () => 1),
    );
  });

  it('holds a cross fill, a fixed child and a fill that hugging makes inert', () => {
    const cross = laidOut(
      row(100, { counterAlign: 'center' }, [{ ...FILL_H, ...limits({ maxHeight: 30 }) }]),
    );
    expect(cross.a).toEqual(box(0, 10, 40, 30));
    const fixed = laidOut(row(100, {}, [limits({ minWidth: 60, maxHeight: 10 }), {}]));
    expect(fixed.a).toEqual(box(0, 0, 60, 10));
    expect(fixed.b!.x).toBe(60);
    const inert = laidOut(row(1, {}, [{ ...FILL_W, ...limits({ minWidth: 60 }) }, {}], HUG));
    expect(inert.f!.width).toBe(100);
  });

  it('holds a fixed frame, with and without children, and a nested one', () => {
    expect(laidOut(row(30, {}, [], limits({ minWidth: 80 }))).f!.width).toBe(80);
    expect(laidOut(row(30, {}, [{}], limits({ minWidth: 80 }))).f!.width).toBe(80);
    const nested = laidOut(
      [
        frame('g', 'p1', box(0, 0, 300, 50), ['f', 'z'], { autoLayout: autoLayout() }),
        ...row(10, { primaryAlign: 'end' }, [{}], { ...FILL_W, ...limits({ maxWidth: 100 }) }).map(
          (node) => (node.id === 'f' ? { ...node, parent: 'g' } : node),
        ),
        rect('z', 'g', box(0, 0, 40, 20), FILL_W),
      ],
      'g',
    );
    expect([nested.f!.width, nested.a!.x, nested.z!.x, nested.z!.width]).toEqual([
      100, 60, 100, 200,
    ]);
  });

  // The fake layouter gives 10 units a character and lines of 20.
  it.each([
    ['autoWidth', {}, limits({ minWidth: 150, maxHeight: 5 }), [100, 20]],
    ['autoHeight', {}, limits({ maxWidth: 50, maxHeight: 5 }), [50, 40]],
    ['fixed', {}, limits({ maxWidth: 50, maxHeight: 5 }), [50, 5]],
    ['autoWidth', FILL_W, limits({ maxWidth: 50 }), [50, 40]],
  ] as const)('a text sized %s %j', (mode, own, held, expected) => {
    const frames = laidOut([
      frame('f', 'p1', box(0, 0, 300, 100), ['t'], { autoLayout: autoLayout() }),
      text('t', 'f', box(0, 0, 100, 20), 'abcdefghij', { sizing: mode, ...own, ...held }),
    ]);
    expect([frames.t!.width, frames.t!.height]).toEqual(expected);
  });

  it('does not hold rotated and flat layers, or absolute ones without auto layout', () => {
    const held = limits({ minWidth: 90, minHeight: 90 });
    const line = { ...rect('b', 'f', box(0, 0, 40, 0), held) } as Record<string, unknown>;
    delete line.cornerRadii;
    delete line.fill;
    const nodes = [
      frame('f', 'p1', box(0, 0, 300, 100), ['a', 'b', 'c', 'd'], { autoLayout: autoLayout() }),
      rect('a', 'f', box(0, 0, 40, 20), { ...held, rotation: 0.5 }),
      {
        ...line,
        type: 'line',
        points: [0, 0, 1, 0],
        stroke: {
          color: { r: 0, g: 0, b: 0, a: 1 },
          width: 1,
          cap: 'butt',
          join: 'miter',
          miterLimit: 4,
          dash: null,
        },
        startArrow: 'none',
        endArrow: 'none',
      } as unknown as Loose,
      rect('c', 'f', box(0, 0, 40, 20), { ...held, layoutPosition: 'absolute' }),
      frame('d', 'f', box(0, 0, 40, 20), [], {
        ...held,
        layoutPosition: 'absolute',
        autoLayout: autoLayout(),
      }),
    ];
    const target = editorOf(nodes);
    ok(target, size('f', box(0, 0, 310, 100)));
    expect(frameIn(target, 'a').width).toBe(40);
    // Its flat height stays flat; its width can fill, so it is held.
    expect([frameIn(target, 'b').width, frameIn(target, 'b').height]).toEqual([90, 0]);
    expect(frameIn(target, 'c').width).toBe(40);
    ok(target, { type: 'setLayout', ids: ['d'], autoLayout: { gap: 1 } });
    expect(frameIn(target, 'd')).toEqual(box(0, 0, 90, 90));
  });

  it('breaks lines by the minimum widths of filling children', () => {
    const each = Array.from({ length: 3 }, () => ({ ...FILL_W, ...limits({ minWidth: 100 }) }));
    const at = (width: number) => laidOut(row(width, { gap: 10, wrap: true }, each));
    expect(widths(at(320), 'abc')).toEqual([100, 100, 100]);
    expect(widths(at(319), 'abc')).toEqual([154.5, 154.5, 319]);
    expect(widths(at(200), 'abc')).toEqual([200, 200, 200]);
    expect([...'abc'].map((id) => at(200)[id]!.y)).toEqual([0, 30, 60]);
  });

  it('breaks lines of a hugging frame at its maximum', () => {
    const frames = laidOut(
      row(1, { gap: 10, wrap: true }, [{}, {}, {}], { ...HUG, ...limits({ maxWidth: 100 }) }),
    );
    expect(frames.f).toEqual(box(0, 0, 90, 50));
    expect(xs(frames, 'abc')).toEqual([0, 50, 0]);
  });

  it('holds height fills in lines', () => {
    const wrapped = { gap: 0, wrap: true } as const;
    const beside = laidOut(row(100, wrapped, [{ ...FILL_H, ...limits({ maxHeight: 15 }) }, {}]));
    expect([beside.a!.height, beside.b!.height]).toEqual([15, 20]);
    const taller = laidOut(
      row(100, wrapped, [{ ...FILL_H, ...limits({ minHeight: 35 }) }, {}, {}]),
    );
    expect([taller.a!.height, taller.c!.y]).toEqual([35, 35]);
    const alone = laidOut(row(100, wrapped, [{ ...FILL_H, ...limits({ maxHeight: 12 }) }]));
    expect(alone.a!.height).toBe(12);
  });

  it('holds the width of an automatic text that fills the height', () => {
    // `laidOut` checks that a second pass changes nothing.
    const frames = laidOut([
      frame('f', 'p1', box(0, 0, 245, 87), ['t', 'a'], {
        autoLayout: autoLayout({ direction: 'vertical' }),
      }),
      text('t', 'f', box(0, 0, 106, 20), 'abcdefghij', { ...FILL_H, ...limits({ maxWidth: 80 }) }),
      rect('a', 'f', box(0, 0, 40, 20)),
    ]);
    expect(frames.t).toEqual(box(0, 0, 80, 67));
  });

  it('holds an automatic text that fills in a wrapping frame', () => {
    const frames = laidOut([
      frame('f', 'p1', box(0, 0, 100, 100), ['a', 't'], {
        autoLayout: autoLayout({ wrap: true }),
      }),
      rect('a', 'f', box(0, 0, 40, 20)),
      text('t', 'f', box(0, 0, 100, 20), 'abcdefghij', {
        ...FILL_W,
        ...limits({ minWidth: 70, maxWidth: 80 }),
      }),
    ]);
    // 40 + 70 does not fit 100, so the text has a line of its own.
    expect(frames.t).toEqual(box(0, 20, 80, 40));
  });
});

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };

/**
 * Drags from `from` to `to` in five moves, the last one twice; the live frame before the release
 * must be the final one.
 */
function drag(
  target: Editor,
  id: string,
  from: readonly [number, number],
  to: readonly [number, number],
  modifiers: Partial<Modifiers> = {},
): Box {
  ok(target, { type: 'setSnapping', enabled: false });
  ok(target, { type: 'setSelection', ids: [id] });
  const send = (
    kind: 'pointerdown' | 'pointermove' | 'pointerup',
    [x, y]: readonly [number, number],
  ) =>
    ok(target, {
      type: 'input',
      event: { kind, point: { x, y }, modifiers: { ...none, ...modifiers } },
    });
  send('pointerdown', from);
  for (const t of [0.25, 0.5, 0.75, 1, 1]) {
    send('pointermove', [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
  }
  const live = frameIn(target, id);
  send('pointerup', to);
  expect(frameIn(target, id)).toEqual(live);
  return live;
}

describe.each(HOLDERS)('V78-A05 resizing by hand, on a %s', (holder) => {
  useHolder(holder);
  /** A frame of 100 × 50 at (100, 100), from 60 × 30 to 150 × 80. */
  const card = (extra: Record<string, unknown> = {}) =>
    editorOf([
      frame('f', 'p1', box(100, 100, 100, 50), ['a'], {
        autoLayout: autoLayout(),
        ...limits({ minWidth: 60, maxWidth: 150, minHeight: 30, maxHeight: 80 }),
        ...extra,
      }),
      rect('a', 'f', box(0, 0, 40, 20)),
    ]);

  it.each([
    ['right', [200, 125], [120, 125], {}, box(100, 100, 60, 50)],
    ['right, out', [200, 125], [300, 125], {}, box(100, 100, 150, 50)],
    ['left', [100, 125], [190, 125], {}, box(140, 100, 60, 50)],
    ['left, out', [100, 125], [0, 125], {}, box(50, 100, 150, 50)],
    ['top', [150, 100], [150, 145], {}, box(100, 120, 100, 30)],
    ['bottom', [150, 150], [150, 250], {}, box(100, 100, 100, 80)],
    ['a corner', [200, 150], [110, 300], {}, box(100, 100, 60, 80)],
    ['Alt', [200, 125], [160, 125], { alt: true }, box(120, 100, 60, 50)],
    ['Shift at both limits', [200, 150], [400, 250], { shift: true }, box(100, 100, 150, 80)],
    ['Shift, one limit', [200, 150], [256, 178], { shift: true }, box(100, 100, 150, 78)],
    ['past the fixed edge', [200, 125], [90, 125], {}, box(40, 100, 60, 50)],
    ['far past it', [200, 125], [-200, 125], {}, box(-50, 100, 150, 50)],
    ['inside the limits', [200, 125], [225, 125], {}, box(100, 100, 125, 50)],
  ] as const)('%s', (_name, from, to, modifiers, expected) => {
    expect(drag(card(), 'f', from, to, modifiers)).toEqual(expected);
  });

  it('keeps the opposite edge of a rotated frame', () => {
    const target = card({ rotation: Math.PI / 6 });
    const edge = (fx: number) => {
      const own = frameIn(target, 'f');
      return apply(localTransform(own, Math.PI / 6), fx * own.width, own.height / 2);
    };
    const left = edge(0);
    const right = edge(1);
    const to = [left.x + (right.x - left.x) * 0.2, left.y + (right.y - left.y) * 0.2] as const;
    expect(drag(target, 'f', [right.x, right.y], to).width).toBeCloseTo(60, 9);
    expect(edge(0).x).toBeCloseTo(left.x, 9);
    expect(edge(0).y).toBeCloseTo(left.y, 9);
  });

  it('holds a child of the layout, and not a layer elsewhere', () => {
    const held = limits({ minWidth: 30 });
    const inside = editorOf(row(100, {}, [held, {}]));
    expect(drag(inside, 'a', [40, 10], [5, 10]).width).toBe(30);
    const outside = editorOf([rect('a', 'p1', box(0, 0, 40, 20), held)]);
    expect(drag(outside, 'a', [40, 10], [5, 10]).width).toBe(5);
  });

  // `b` lies from 40 to 80 or, 60 wide, from 40 to 100.
  it.each([
    ['right handle, flipped', 60, { minWidth: 60 }, [100, 10], [10, 10], 60],
    ['left handle, flipped', 60, { maxWidth: 60 }, [40, 10], [200, 10], 60],
    ['left handle, in', 40, { minWidth: 30 }, [40, 10], [70, 10], 30],
    ['left handle, out', 40, { maxWidth: 60 }, [40, 10], [-20, 10], 60],
  ] as const)('keeps a held child in its slot: %s', (_name, width, own, from, to, expected) => {
    for (const extra of [{}, HUG]) {
      const nodes = row(300, {}, [{}, limits(own), {}], extra);
      nodes[2] = { ...nodes[2]!, frame: box(40, 0, width, 20) };
      const target = editorOf(nodes);
      ok(target, { type: 'setLayout', ids: ['f'], autoLayout: { gap: 1 } });
      ok(target, { type: 'setLayout', ids: ['f'], autoLayout: { gap: 0 } });
      expect(frameIn(target, 'b')).toEqual(box(40, 0, width, 20));
      expect(drag(target, 'b', from, to)).toEqual(box(40, 0, expected, 20));
      expect(nodeIn(target, 'f').children).toEqual(['a', 'b', 'c']);
    }
  });

  // A sizing that a later step of the gesture sets is not undone by the earlier resize.
  it('commits the sizing that the last update of a gesture left', () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 200, 20), ['a'], { autoLayout: autoLayout() }),
      rect('a', 'f', box(0, 0, 40, 20)),
    ]);
    const { gesture } = internalsOf(target);
    gesture.begin();
    gesture.update(size('f', box(0, 0, 100, 20)));
    gesture.update({ type: 'setLayout', ids: ['f'], layoutSizing: { horizontal: 'hug' } });
    gesture.commit();
    expect(nodeIn(target, 'f').layoutSizing).toEqual(sizing('hug', 'fixed'));
    expect(frameIn(target, 'f')).toEqual(box(0, 0, 40, 20));
  });

  // V-34 4.2: the height that the layout gave during the drag is not a change by the user.
  it('keeps the hug height of a frame whose width is dragged', () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 200, 20), ['t'], {
        autoLayout: autoLayout(),
        layoutSizing: sizing('fixed', 'hug'),
      }),
      text('t', 'f', box(0, 0, 200, 20), 'abcdefghijabcde', {
        sizing: 'autoHeight',
        layoutSizing: sizing('fill', 'fixed'),
      }),
    ]);
    expect(drag(target, 'f', [200, 10], [100, 10])).toEqual(box(0, 0, 100, 40));
    expect(nodeIn(target, 'f').layoutSizing).toEqual(sizing('fixed', 'hug'));
  });

  it('ends the automatic height of a text whose height a limit holds', () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 300, 100), ['t'], { autoLayout: autoLayout() }),
      text('t', 'f', box(0, 0, 100, 40), 'abcdefghijabcdefghij', {
        sizing: 'autoHeight',
        ...limits({ maxHeight: 40 }),
      }),
    ]);
    const dragged = drag(target, 't', [100, 40], [50, 100]);
    expect(dragged).toEqual(box(0, 0, 50, 40));
    expect(nodeIn(target, 't')).toMatchObject({ sizing: 'fixed' });
  });

  it('holds a typed size from the top-left corner and makes the axis fixed', () => {
    const target = card({ layoutSizing: sizing('hug', 'hug') });
    ok(target, size('f', box(100, 100, 10, 500)));
    expect(frameIn(target, 'f')).toEqual(box(100, 100, 60, 80));
    expect(nodeIn(target, 'f').layoutSizing).toBeUndefined();
    ok(target, { type: 'undo' });
    expect(nodeIn(target, 'f').layoutSizing).toEqual(sizing('hug', 'hug'));
  });

  it('lets a minimum above the maximum win', () => {
    const target = card(limits({ minWidth: 120, maxWidth: 80 }));
    expect(drag(target, 'f', [200, 125], [150, 125]).width).toBe(120);
  });
});

describe.each(HOLDERS)('V78-A04 with limits, on a %s', (holder) => {
  useHolder(holder);
  it('maps an absolute child from the start to the held size, not through the typed one', () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 100, 50), ['z'], {
        autoLayout: autoLayout(),
        ...limits({ minWidth: 60 }),
      }),
      rect('z', 'f', box(20, 0, 60, 10), {
        layoutPosition: 'absolute',
        constraints: { horizontal: 'startEnd', vertical: 'start' },
      }),
    ]);
    ok(target, size('f', box(0, 0, 10, 50)));
    expect(frameIn(target, 'f').width).toBe(60);
    // Through 10 the child would be 0 wide and grow back to 50.
    expect(frameIn(target, 'z')).toEqual(box(20, 0, 20, 10));
  });

  it('lays out the frame and its parent when limits change', () => {
    const target = editorOf(row(90, { gap: 10 }, [{}, {}], HUG));
    ok(target, { type: 'setLayout', ids: ['a'], layoutLimits: { minWidth: 70 } });
    expect([frameIn(target, 'a').width, frameIn(target, 'f').width]).toEqual([70, 120]);
    ok(target, { type: 'setLayout', ids: ['f'], layoutLimits: { maxWidth: 100 } });
    expect(frameIn(target, 'f').width).toBe(100);
    ok(target, { type: 'setLayout', ids: ['f'], layoutLimits: { maxWidth: null } });
    expect(frameIn(target, 'f').width).toBe(120);
  });

  it('holds an instance and keeps its limits when it is detached', () => {
    const target = editorOf([...row(300, {}, [{}]), rect('s', 'p1', box(0, 300, 50, 20))]);
    const [symbol] = ok(target, { type: 'createSymbol', ids: ['s'] });
    const [instance] = ok(target, { type: 'createInstance', symbol: symbol! });
    ok(target, { type: 'moveNodes', ids: [instance!], parent: 'f', index: 1 });
    ok(target, { type: 'setLayout', ids: [instance!], layoutLimits: { minWidth: 80 } });
    expect(frameIn(target, instance!).width).toBe(80);
    ok(target, { type: 'detachInstances', ids: [instance!] });
    expect(nodeIn(target, instance!).type).toBe('frame');
    expect(limitsIn(target, instance!)).toEqual({ minWidth: 80 });
    expect(frameIn(target, instance!).width).toBe(80);
  });

  it('gives one result for several updates of a gesture and for one', () => {
    const run = (steps: readonly number[]) => {
      const each = Array.from({ length: 3 }, () => ({ ...FILL_W, ...limits({ minWidth: 100 }) }));
      const target = editorOf(row(400, { gap: 10, wrap: true }, each));
      const { gesture } = internalsOf(target);
      gesture.begin();
      for (const width of steps) gesture.update(size('f', box(0, 0, width, 50)));
      const live = [...'fabc'].map((id) => frameIn(target, id));
      gesture.commit();
      expect([...'fabc'].map((id) => frameIn(target, id))).toEqual(live);
      return live;
    };
    expect(run([90, 500, 250])).toEqual(run([250]));
  });
});

describe.each(HOLDERS)('V78-A06 setLayout.layoutLimits, on a %s', (holder) => {
  useHolder(holder);
  const plain = () => editorOf(row(300, {}, [{}, limits({ maxWidth: 90 })]));

  it('patches every listed node in one step and removes with null', () => {
    const target = plain();
    ok(target, { type: 'setLayout', ids: ['a', 'b'], layoutLimits: { minWidth: 50 } });
    expect(limitsIn(target, 'a')).toEqual({ minWidth: 50 });
    expect(limitsIn(target, 'b')).toEqual({ minWidth: 50, maxWidth: 90 });
    ok(target, { type: 'undo' });
    expect(limitsIn(target, 'a')).toBeUndefined();
    ok(target, { type: 'setLayout', ids: ['b'], layoutLimits: { maxWidth: null } });
    expect('layoutLimits' in nodeIn(target, 'b')).toBe(false);
  });

  it('records no step without a change', () => {
    const target = plain();
    const before = target.getSnapshot().document;
    ok(target, { type: 'setLayout', ids: ['a'], layoutLimits: { maxWidth: null } });
    ok(target, { type: 'setLayout', ids: ['b'], layoutLimits: { maxWidth: 90 } });
    expect(target.getSnapshot().document).toBe(before);
  });

  it.each([
    [{}, 'editor.invalid-command', '/layoutLimits'],
    [null, 'editor.invalid-command', '/layoutLimits'],
    [{ width: 5 }, 'editor.invalid-command', '/layoutLimits/width'],
    [{ maxWidth: 0 }, 'document.invalid-field', '/nodes/a/layoutLimits/maxWidth'],
    [{ minWidth: 'x' }, 'document.invalid-field', '/nodes/a/layoutLimits/minWidth'],
  ])('refuses %j', (value, code, path) => {
    const command = { type: 'setLayout', ids: ['a'], layoutLimits: value };
    expect(plain().execute(command as unknown as DocumentCommand)).toMatchObject({
      ok: false,
      code,
      path,
    });
  });
});

describe('V78-A07 the limit fields', () => {
  const nodes = [
    ...row(300, {}, [
      limits({ minWidth: 10 }),
      { rotation: 1 },
      { layoutPosition: 'absolute' },
      { visible: false },
    ]),
    text('t', 'f', box(0, 0, 50, 20), 'abcde'),
    text('u', 'f', box(0, 0, 50, 20), 'abcde', { sizing: 'autoHeight' }),
    rect('q', 'p1', box(0, 200, 10, 10)),
  ];
  nodes[0] = { ...nodes[0]!, children: ['a', 'b', 'c', 'd', 't', 'u'] };
  const { document } = editorOf(nodes).getSnapshot();
  const fields = (ids: string) =>
    limitFields(
      document,
      [...ids].map((id) => document.nodes[id]!),
    );
  const enabled = (ids: string) => fields(ids)!.map((field) => field.enabled);

  it('shows for auto-layout frames and the layers they place', () => {
    expect(fields('a')!.map((field) => field.label)).toEqual([
      'Min width',
      'Max width',
      'Min height',
      'Max height',
    ]);
    expect(fields('fa')).not.toBeNull();
    expect(fields('c')).toBeNull();
    expect(fields('q')).toBeNull();
    expect(fields('aq')).toBeNull();
    expect(fields('')).toBeNull();
  });

  it('disables a field whose limit does not hold now', () => {
    expect(enabled('a')).toEqual([true, true, true, true]);
    expect(enabled('d')).toEqual([true, true, true, true]);
    expect(enabled('ab')).toEqual([false, false, false, false]);
    expect(enabled('t')).toEqual([false, false, false, false]);
    expect(enabled('u')).toEqual([true, true, false, false]);
  });

  it('shows the common value, none or mixed, and gives one command per edit', () => {
    expect(fields('a')![0]!.value).toEqual({ state: 'one', value: 10 });
    expect(fields('a')![1]!.value).toEqual({ state: 'one', value: null });
    expect(fields('af')![0]!.value).toEqual({ state: 'mixed' });
    const chosen = [document.nodes.a!, document.nodes.f!];
    const command = (value: number | null) => ({
      type: 'setLayout',
      ids: ['a', 'f'],
      layoutLimits: { maxWidth: value },
    });
    expect(limitCommand(chosen, 'maxWidth', '40')).toEqual(command(40));
    expect(limitCommand(chosen, 'maxWidth', ' ')).toEqual(command(null));
    expect(limitCommand(chosen, 'maxWidth', 'x')).toBeNull();
  });
});

describe('V78-A09 cost with limits', () => {
  const median = (times: readonly number[]) => [...times].sort((a, b) => a - b)[2]!;

  function timed(run: () => void): number {
    const start = performance.now();
    run();
    return performance.now() - start;
  }

  it('lays out 1,000 limited participants (100 fill) in lines, and a 10-deep nest', () => {
    const ids = Array.from({ length: 1000 }, (_, i) => `r${i}`);
    const lines = (minHeight: number) => {
      const document = documentOf([
        frame('f', 'p1', box(0, 0, 500, 50), ids, {
          autoLayout: autoLayout({ gap: 2, wrap: true }),
          layoutSizing: sizing('fixed', 'hug'),
        }),
        ...ids.map((id, i) =>
          rect(id, 'f', box(0, 0, 20, 20), {
            ...(i % 10 === 0 ? { layoutSizing: sizing('fill', 'fixed') } : {}),
            layoutLimits: { minWidth: 5 + (i % 8), maxWidth: 40, minHeight, maxHeight: 60 },
          }),
        ),
      ]);
      const times = Array.from({ length: 5 }, () => {
        const draft = new Draft(document);
        return timed(() => void layoutFrame({ tree: draft, measure: undefined }, 'f'));
      });
      return median(times);
    };

    const nest = [
      ...Array.from({ length: 10 }, (_, i) =>
        frame(`n${i}`, i === 0 ? 'p1' : `n${i - 1}`, box(0, 0, 30, 30), [`n${i + 1}`], {
          autoLayout: autoLayout({ padding: [1, 1, 1, 1] }),
          layoutSizing: sizing('hug', 'hug'),
          layoutLimits: { minWidth: 20, maxWidth: 200 },
        }),
      ),
      rect('n10', 'n9', box(0, 0, 10, 10), { layoutLimits: { minWidth: 30 } }),
    ];
    const nestTimes = Array.from({ length: 5 }, () => {
      const target = editorOf(nest);
      const time = timed(() => {
        ok(target, { type: 'setFrames', frames: [{ id: 'n10', frame: box(0, 0, 40, 10) }] });
      });
      expect(frameIn(target, 'n0').width).toBe(60);
      return time;
    });

    const cost = { lines: lines(5), nest: median(nestTimes) };
    // Without a bound: every child is below its minimum height, as only in a loaded document.
    const all = lines(22);
    console.log(
      `V78-A09 limits: lines ${cost.lines.toFixed(3)} ms (all held: ${all.toFixed(3)} ms), nest ${cost.nest.toFixed(3)} ms`,
    );
    // The medians have little room, so only the recorded sequential command (docs/evidence/v78)
    // sets V78_COST and checks the bounds; beside other work, as in the whole suite, this logs.
    if (process.env.V78_COST === '1') {
      expect(cost.lines).toBeLessThanOrEqual(5);
      expect(cost.nest).toBeLessThanOrEqual(1);
    }
  });
});
