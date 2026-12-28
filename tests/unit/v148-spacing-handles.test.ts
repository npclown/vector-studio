import { describe, expect, it } from 'vitest';
import type { Editor, EditorEvent, SpacingHandles } from '../../packages/editor-core/src/index.js';
import { frame, box, rect, text, type Loose } from '../support/v78-layout-documents.js';
import { depth, doc, instance, ok } from '../support/v147-numbers.js';
import { makeAsset } from '../support/v32-images.js';
import {
  alt,
  at,
  both,
  ctrl,
  drag,
  fillX,
  gapPoint,
  hug,
  key,
  laid,
  none,
  parts,
  plus,
  row,
  send,
  shift,
  spacing,
  stack,
  zoomTo,
} from '../support/v148-spacing.js';

// V-148 contract (docs/plans/viz-v148-spacing-handles-contract.md), V148-A01: which handles a
// selected auto-layout frame has, where they lie, and what the query says during a drag.

const points = (handles: SpacingHandles) => ({
  padding: handles.padding.map(({ point }) => point),
  gaps: handles.gaps.map(({ index, point }) => [index, point]),
});
const indices = (target: Editor) => spacing(target)!.gaps.map(({ index }) => index);
const corners = (x: number, y: number, x2: number, y2: number) => [
  at(x, y),
  at(x2, y),
  at(x2, y2),
  at(x, y2),
];
const select = (target: Editor, ...ids: string[]) => ok(target, { type: 'setSelection', ids });

describe('V148-A01 the padding handles', () => {
  it('lie in the middle of each padding, at least 16 screen pixels inside', () => {
    const target = laid(row());
    expect(spacing(target)).toEqual({
      id: 'f',
      direction: 'horizontal',
      gap: 40,
      padding: [
        { value: 20, point: at(250, 116), band: corners(100, 100, 400, 120) },
        { value: 30, point: at(384, 200), band: corners(370, 100, 400, 300) },
        { value: 40, point: at(250, 280), band: corners(100, 260, 400, 300) },
        { value: 50, point: at(125, 200), band: corners(100, 100, 150, 300) },
      ],
      gaps: [{ index: 0, point: at(210, 150), band: corners(190, 120, 230, 180) }],
      drag: null,
    });
    // At twice the zoom the least distance is half as many units.
    zoomTo(target, 2);
    expect(points(spacing(target)!).padding).toEqual([
      at(250, 110),
      at(385, 200),
      at(250, 280),
      at(125, 200),
    ]);
  });

  it('stay for paddings of 0, of 10 and above half the box, which meet in the middle', () => {
    const target = laid(row({ padding: [0, 10, 390, 900] }));
    const { padding } = spacing(target)!;
    expect(padding.map(({ point }) => point)).toEqual([
      at(250, 116),
      at(384, 200),
      at(250, 200),
      at(250, 200),
    ]);
    // No band for a padding of 0, and none beyond the box.
    expect(padding.map(({ band }) => band)).toEqual([
      corners(100, 100, 400, 100),
      corners(390, 100, 400, 300),
      corners(100, 100, 400, 300),
      corners(100, 100, 400, 300),
    ]);
  });

  it('exist for one child, for none, and for a component', () => {
    expect(points(spacing(laid(stack(300, 200, {}, parts([[40, 40]]))))!).gaps).toEqual([]);
    const empty = spacing(laid(stack(300, 200, { padding: [8, 8, 8, 8] }, [])))!;
    expect(empty.padding.map(({ value }) => value)).toEqual([8, 8, 8, 8]);
    expect(empty.gaps).toEqual([]);
    const [f, ...children] = row();
    const component = laid([{ ...f!, type: 'symbol' }, ...children]);
    expect(spacing(component)).toEqual(spacing(laid(row())));
  });
});

describe('V148-A01 the gap handles', () => {
  it('lie in the middle of a space of a column, over the extent of its children', () => {
    const target = laid(
      stack(200, 300, { direction: 'vertical', gap: 40, padding: [10, 20, 30, 40] }, [
        ...parts([
          [40, 60],
          [70, 30],
        ]),
      ]),
    );
    expect(spacing(target)).toMatchObject({
      direction: 'vertical',
      gap: 40,
      gaps: [{ index: 0, point: at(175, 190), band: corners(140, 170, 210, 210) }],
    });
  });

  it('span the overlap of a negative gap', () => {
    const target = laid(row({ gap: -10 }));
    expect(spacing(target)!.gaps).toEqual([
      { index: 0, point: at(185, 150), band: corners(180, 120, 190, 180) },
    ]);
  });

  it('follow the alignment', () => {
    // 130 wide, in the 220 between the paddings; 60 high in 140.
    for (const [primaryAlign, counterAlign, x, y] of [
      ['start', 'start', 210, 150],
      ['center', 'center', 255, 190],
      ['end', 'end', 300, 230],
    ] as const) {
      const target = laid(row({ primaryAlign, counterAlign }));
      expect(points(spacing(target)!).gaps).toEqual([[0, at(x, y)]]);
    }
  });

  it('name the lines of a wrapping frame by the first child of each space', () => {
    const target = laid(
      stack(300, 200, { wrap: true, gap: 40, counterGap: 10 }, [
        ...parts([
          [100, 40],
          [100, 40],
          [100, 40],
          [60, 20],
        ]),
      ]),
    );
    // Lines a b and c d: none between b and c, nor between the lines.
    expect(points(spacing(target)!).gaps).toEqual([
      [0, at(220, 120)],
      [2, at(220, 170)],
    ]);
  });

  it('leave out hidden and absolute children', () => {
    const target = laid(
      stack(300, 200, { gap: 40 }, [
        ...parts(
          [
            [40, 40],
            [40, 40],
            [40, 40],
            [40, 40],
          ],
          { b: { visible: false }, c: { layoutPosition: 'absolute' } },
        ),
      ]),
    );
    expect(points(spacing(target)!).gaps).toEqual([[0, at(160, 120)]]);
  });

  it('are absent on a line that space between spreads', () => {
    const between = { primaryAlign: 'spaceBetween', gap: 40 } as const;
    const two = parts([
      [40, 80],
      [40, 80],
    ]);
    expect(indices(laid(stack(300, 200, between, two)))).toEqual([]);
    // The leftover happens to equal the gap.
    expect(indices(laid(stack(120, 200, between, two)))).toEqual([]);
    // A hugging frame uses the gap, unless a limit holds it.
    expect(indices(laid(stack(120, 200, between, two, hug)))).toEqual([0]);
    for (const layoutLimits of [{ minWidth: 200 }, { maxWidth: 100 }]) {
      expect(indices(laid(stack(120, 200, between, two, { ...hug, layoutLimits })))).toEqual([]);
    }
    expect(
      indices(laid(stack(120, 200, between, two, { ...hug, layoutLimits: { maxWidth: 120 } }))),
    ).toEqual([0]);
    // A child that fills the line leaves the gap.
    expect(
      indices(
        laid(
          stack(
            300,
            200,
            between,
            parts(
              [
                [40, 80],
                [40, 80],
              ],
              { a: fillX },
            ),
          ),
        ),
      ),
    ).toEqual([0]);
    // The shorter line of a wrapping frame that hugs is spread, the longest is not.
    const lines = parts([
      [100, 40],
      [100, 40],
      [60, 40],
      [60, 40],
    ]);
    const wrapped = { ...hug, layoutLimits: { maxWidth: 250 } };
    expect(indices(laid(stack(240, 200, { ...between, wrap: true }, lines, wrapped)))).toEqual([0]);
  });

  it('are absent outside the box, while the others keep their index', () => {
    const four = parts([
      [60, 40],
      [60, 40],
      [60, 40],
      [60, 40],
    ]);
    expect(indices(laid(stack(200, 200, { gap: 20 }, four)))).toEqual([0, 1]);
    // Aligned to the end the first ones run out.
    expect(indices(laid(stack(200, 200, { gap: 20, primaryAlign: 'end' }, four)))).toEqual([1, 2]);
    // The edge belongs to the box: the middle of the third space is at 240.
    expect(indices(laid(stack(230, 200, { gap: 20 }, four)))).toEqual([0, 1, 2]);
  });

  it('are absent on a line whose handles are under 16 screen pixels apart', () => {
    const target = laid(
      stack(300, 200, { gap: 4 }, [
        ...parts([
          [20, 40],
          [20, 40],
          [20, 40],
        ]),
      ]),
    );
    expect(indices(target)).toEqual([0, 1]);
    // 24 units apart: 16 pixels at two thirds, and less below.
    zoomTo(target, 2 / 3);
    expect(indices(target)).toEqual([0, 1]);
    zoomTo(target, 0.6);
    expect(indices(target)).toEqual([]);
    zoomTo(target, 1);
    expect(indices(target)).toEqual([0, 1]);
    // A space outside the box counts.
    const out = laid(
      stack(70, 200, { gap: 2 }, [
        ...parts([
          [63, 40],
          [10, 40],
          [10, 40],
        ]),
      ]),
    );
    expect(indices(out)).toEqual([]);
  });

  it('follow a rotated frame in a rotated parent', () => {
    const [f, ...children] = row();
    const target = laid([
      frame('g', 'p1', box(50, 60, 600, 500), ['f'], { rotation: 0.5 }),
      { ...f!, parent: 'g', rotation: 0.3 },
      ...children,
    ]);
    const [tl, tr, , bl] = target.query({ type: 'handles' })!.corners;
    const page = (x: number, y: number) =>
      at(
        tl.x + ((tr.x - tl.x) * x) / 300 + ((bl.x - tl.x) * y) / 200,
        tl.y + ((tr.y - tl.y) * x) / 300 + ((bl.y - tl.y) * y) / 200,
      );
    const near = (point: { x: number; y: number }, x: number, y: number) => {
      expect(point.x).toBeCloseTo(page(x, y).x, 9);
      expect(point.y).toBeCloseTo(page(x, y).y, 9);
    };
    const { padding, gaps } = spacing(target)!;
    near(padding[0]!.point, 150, 16);
    near(padding[1]!.point, 284, 100);
    near(padding[3]!.band[1], 50, 0);
    near(gaps[0]!.point, 110, 50);
    near(gaps[0]!.band[2], 130, 80);
  });
});

describe('V148-A01 when there are handles', () => {
  const others: Loose[] = [
    frame('plain', 'p1', box(0, 600, 200, 200), []),
    rect('r', 'p1', box(300, 600, 200, 200)),
    text('t', 'p1', box(600, 600, 100, 100), 'word'),
  ];

  it('needs one unlocked frame or component with auto layout, 64 pixels on both sides', () => {
    const target = laid([...row(), ...others]);
    expect(spacing(target)).not.toBeNull();
    for (const ids of [[], ['plain'], ['r'], ['a'], ['f', 'r']]) {
      select(target, ...ids);
      expect(spacing(target)).toBeNull();
    }
    const side = (width: number) => laid(stack(width, 200, {}, []));
    expect(spacing(side(64))).not.toBeNull();
    expect(spacing(side(63.9))).toBeNull();
    const small = side(63.9);
    zoomTo(small, 64 / 63.9);
    expect(spacing(small)).not.toBeNull();
  });

  it('has them on a hidden frame, not on a locked one or in a locked layer', () => {
    const [f, ...children] = row();
    const target = laid([
      frame('g', 'p1', box(0, 0, 900, 900), ['f']),
      { ...f!, parent: 'g' },
      ...children,
    ]);
    ok(target, { type: 'setLayerState', ids: ['f'], visible: false });
    expect(spacing(target)).not.toBeNull();
    ok(target, { type: 'setLayerState', ids: ['f'], visible: true });
    for (const id of ['f', 'g']) {
      ok(target, { type: 'setLayerState', ids: [id], locked: true });
      select(target, 'f');
      expect(spacing(target)).toBeNull();
      ok(target, { type: 'setLayerState', ids: [id], locked: false });
      expect(spacing(target)).not.toBeNull();
    }
  });

  it('has none on an instance', () => {
    const [f, ...children] = row();
    const target = laid([
      { ...f!, type: 'symbol' },
      ...children,
      instance('i', 'p1', 'f', box(500, 100, 300, 200)),
    ]);
    select(target, 'i');
    expect(spacing(target)).toBeNull();
  });

  it('has none with another tool, or in an edit mode', () => {
    const paint = {
      kind: 'linear',
      transform: [1, 0, 0, 1, 0, 0],
      stops: [
        { offset: 0, color: { r: 1, g: 1, b: 1, a: 1 } },
        { offset: 1, color: { r: 0, g: 0, b: 0, a: 1 } },
      ],
      spread: 'pad',
    } as const;
    const target = laid([...row(), ...others]);
    for (const tool of ['rectangle', 'hand', 'scale']) {
      ok(target, { type: 'setTool', tool });
      expect(spacing(target)).toBeNull();
    }
    ok(target, { type: 'setTool', tool: 'select' });
    expect(spacing(target)).not.toBeNull();
    ok(target, { type: 'setStyle', ids: ['f'], style: { fill: paint } });
    ok(target, { type: 'enterGradientEdit', id: 'f', paint: { kind: 'fill', index: 0 } });
    expect(target.query({ type: 'selection' })).toEqual(['f']);
    expect(spacing(target)).toBeNull();
    ok(target, { type: 'exitGradientEdit' });
    expect(spacing(target)).not.toBeNull();
    ok(target, { type: 'setImageFill', ids: ['f'], asset: makeAsset(1, 200, 100) });
    ok(target, { type: 'enterImageCrop', id: 'f' });
    expect(target.query({ type: 'selection' })).toEqual(['f']);
    expect(spacing(target)).toBeNull();
    ok(target, { type: 'exitImageCrop' });
    expect(spacing(target)).not.toBeNull();
    ok(target, { type: 'enterTextEdit', id: 't' });
    expect(spacing(target)).toBeNull();
  });
});

describe('V148-A01 the drag the query names', () => {
  /** The number of `spacing` session events that `act` raises. */
  const events = (target: Editor, act: () => void): number => {
    const seen: EditorEvent[] = [];
    const stop = target.subscribe((event) => seen.push(event));
    act();
    stop();
    return seen.filter((event) => event.type === 'session' && event.field === 'spacing').length;
  };
  const left = at(125, 200);
  const dragOf = (target: Editor) => spacing(target)?.drag ?? null;

  it('is set at the press, follows the updates, and ends with a commit', () => {
    const target = laid(row());
    expect(events(target, () => send(target, 'pointerdown', left))).toBe(1);
    const press = { kind: 'padding', index: 3, sides: [3], value: 50 };
    expect(dragOf(target)).toEqual(press);
    expect(events(target, () => send(target, 'pointermove', plus(left, 3, 0)))).toBe(0);
    send(target, 'pointermove', plus(left, 12, 0));
    expect(dragOf(target)).toEqual({ ...press, value: 62 });
    expect(spacing(target)!.padding[3]!.value).toBe(62);
    send(target, 'pointermove', left);
    expect(dragOf(target)).toEqual(press);
    send(target, 'pointermove', plus(left, 12, 0));
    expect(events(target, () => send(target, 'pointerup', plus(left, 12, 0)))).toBe(1);
    expect(dragOf(target)).toBeNull();
    expect(depth(target)).toBe(1);
  });

  it('raises one event at the press and one when a click ends', () => {
    const target = laid(row());
    expect(events(target, () => send(target, 'pointerdown', left))).toBe(1);
    expect(events(target, () => send(target, 'pointerup', left))).toBe(1);
    expect(spacing(target)).toBeNull();
  });

  it('names the sides of Alt and Shift before and after the first 4 pixels', () => {
    const target = laid(row());
    const sides = () => dragOf(target)!.sides;
    send(target, 'pointerdown', left, alt);
    expect(dragOf(target)).toEqual({ kind: 'padding', index: 3, sides: [1, 3], value: 50 });
    key(target, 'keydown', 'Shift', both);
    expect(sides()).toEqual([0, 1, 2, 3]);
    key(target, 'keyup', 'Alt', shift);
    expect(sides()).toEqual([3]);
    send(target, 'pointermove', plus(left, 1, 0), alt);
    expect(sides()).toEqual([1, 3]);
    expect(doc(target).nodes.f).toBe(target.query({ type: 'committedDocument' }).nodes.f);
    send(target, 'pointermove', plus(left, 12, 0), alt);
    expect(dragOf(target)).toEqual({ kind: 'padding', index: 3, sides: [1, 3], value: 62 });
    key(target, 'keydown', 'Shift', both);
    expect(sides()).toEqual([0, 1, 2, 3]);
    key(target, 'keyup', 'Shift', alt);
    key(target, 'keyup', 'Alt', none);
    expect(sides()).toEqual([3]);
    key(target, 'keydown', 'Escape');
    const gap = gapPoint(target, 0);
    send(target, 'pointerdown', gap, both);
    expect(dragOf(target)).toEqual({ kind: 'gap', index: 0, sides: [], value: 40 });
  });

  it('is cleared by Escape, pointercancel, a tool switch, a load and a cancel', () => {
    const ends: Record<string, (target: Editor) => unknown> = {
      Escape: (target) => key(target, 'keydown', 'Escape'),
      pointercancel: (target) =>
        ok(target, { type: 'input', event: { kind: 'pointercancel', modifiers: none } }),
      tool: (target) => {
        ok(target, { type: 'setTool', tool: 'hand' });
        ok(target, { type: 'setTool', tool: 'select' });
      },
      load: (target) => {
        ok(target, { type: 'loadDocument', document: structuredClone(doc(target)) });
        ok(target, { type: 'setSelection', ids: ['f'] });
      },
    };
    for (const [name, end] of Object.entries(ends)) {
      const target = laid(row());
      send(target, 'pointerdown', left);
      send(target, 'pointermove', plus(left, 20, 0));
      expect(dragOf(target), name).toMatchObject({ value: 70 });
      expect(
        events(target, () => void end(target)),
        name,
      ).toBe(1);
      expect(spacing(target), name).toMatchObject({ drag: null });
    }
  });

  it('stays with Ctrl and when snapping is switched, without an event', () => {
    const target = laid(row());
    ok(target, { type: 'setSnapping', enabled: true });
    send(target, 'pointerdown', left);
    send(target, 'pointermove', plus(left, 20, 0));
    expect(
      events(target, () => {
        key(target, 'keydown', 'Control', ctrl);
        key(target, 'keyup', 'Control', none);
        ok(target, { type: 'setSnapping', enabled: false });
      }),
    ).toBe(0);
    expect(dragOf(target)).toMatchObject({ value: 70 });
  });

  it('keeps the value of the last accepted update when one is refused', () => {
    // A text held at 100 wide needs no layout until the paddings leave it less, and there is none.
    const words = text('t', 'f', box(0, 0, 100, 20), 'word', {
      sizing: 'autoHeight',
      layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
      layoutLimits: { maxWidth: 100 },
    });
    const target = laid(
      stack(200, 200, { direction: 'vertical', padding: [0, 0, 0, 50] }, [words]),
      null,
      false,
    );
    send(target, 'pointerdown', left);
    send(target, 'pointermove', plus(left, 20, 0));
    expect(dragOf(target)).toMatchObject({ value: 70 });
    const held = doc(target);
    send(target, 'pointermove', plus(left, 90, 0));
    expect(doc(target)).toBe(held);
    expect(dragOf(target)).toMatchObject({ value: 70 });
    send(target, 'pointerup', plus(left, 40, 0));
    expect(spacing(target)).toMatchObject({ drag: null, padding: [{}, {}, {}, { value: 90 }] });
  });

  it('is null during and after another drag', () => {
    const target = laid(row());
    send(target, 'pointerdown', at(150, 230));
    send(target, 'pointermove', at(180, 230));
    expect(dragOf(target)).toBeNull();
    send(target, 'pointerup', at(180, 230));
    drag(target, [at(155, 200), at(175, 200)]);
    expect(dragOf(target)).toBeNull();
  });
});
