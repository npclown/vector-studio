import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type Gradient,
  type GradientKind,
  type GradientSlot,
  type PagePoint,
  type TextNodeV8,
} from '@vector-studio/editor-core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SelectionOverlay } from '../../apps/next-host/src/overlay.js';
import { gradientCursorAt } from '../../apps/next-host/src/v91-gradient-handles.js';
import { paintColorAt } from '../../packages/editor-core/src/eyedropper.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { gradient, textRun } from '../support/v133-gradients.js';

// V-133 contract (docs/plans/viz-v133-angular-diamond-gradients-contract.md), section 8 (V133-A11):
// angular and diamond gradients in gradient edit mode, their drags and what the host draws.

const NONE = { shift: false, alt: false, meta: false, ctrl: false };
const SHIFT = { ...NONE, shift: true };
const FILL: GradientSlot = { kind: 'fill', index: 0 };
/** Turned, with axes of two lengths that are not at a right angle in a 200 × 100 box. */
const SHEARED: Gradient['transform'] = [0.3, 0.2, -0.1, 0.5, 0.45, 0.55];
/** As the preset, but running counter-clockwise. */
const MIRRORED: Gradient['transform'] = [0.5, 0, 0, -0.5, 0.5, 0.5];

const make = (): Editor =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout() });
const doc = (target: Editor) => target.query({ type: 'document' });
const overlay = (target: Editor) => target.query({ type: 'gradientOverlay' })!;
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const stopsAt = (...offsets: number[]) =>
  offsets.map((offset, index) => ({ offset, color: { r: index / 10, g: 0, b: 0, a: 1 } }));

/** The mode on the fill of a rectangle at (100, 200), 200 × 100 or as `frame` says. */
function edited(paint: Gradient, frame = {}): Readonly<{ target: Editor; id: string }> {
  const target = make();
  const [id] = ok(target, {
    type: 'createRectangle',
    frame: { x: 100, y: 200, width: 200, height: 100, ...frame },
  });
  ok(target, { type: 'setStyle', ids: [id!], style: { fill: paint } });
  ok(target, { type: 'enterGradientEdit', id: id!, paint: FILL });
  return { target, id: id! };
}
const paintOf = (target: Editor, id: string): Gradient => {
  const node = doc(target).nodes[id]!;
  if (!('fills' in node)) throw new Error('no fills');
  return node.fills[0]!.paint as Gradient;
};
const offsetsOf = (target: Editor, id: string) =>
  paintOf(target, id).stops.map((stop) => +stop.offset.toFixed(9));

function pointer(target: Editor, kind: string, point: PagePoint, modifiers = NONE): void {
  const button = kind === 'pointerdown' ? { button: 0 } : {};
  target.execute({ type: 'input', event: { kind, point, modifiers, ...button } as never });
}
function drag(target: Editor, points: readonly PagePoint[], modifiers = NONE): void {
  pointer(target, 'pointerdown', points[0]!, modifiers);
  for (const point of points.slice(1)) pointer(target, 'pointermove', point, modifiers);
  pointer(target, 'pointerup', points.at(-1)!, modifiers);
}
const plus = (p: PagePoint, x: number, y: number) => ({ x: p.x + x, y: p.y + y });
const close = (a: PagePoint, b: PagePoint) => {
  expect(a.x).toBeCloseTo(b.x, 8);
  expect(a.y).toBeCloseTo(b.y, 8);
};
/** Where the square of stop `index` is. */
const square = (target: Editor, index: number, zoom = 1) => {
  const { stops, stopDistance } = overlay(target);
  const { point, normal } = stops[index]!;
  return plus(point, (normal.x * stopDistance) / zoom, (normal.y * stopDistance) / zoom);
};
/** The page point of a round gradient of radius 100 about (200, 200), `turns` from its line. */
const round = (turns: number, radius = 116): PagePoint => ({
  x: 200 + radius * Math.cos(2 * Math.PI * turns),
  y: 200 + radius * Math.sin(2 * Math.PI * turns),
});
/** A circle of radius 100 about (200, 200). */
const circle = (...offsets: number[]) =>
  edited(gradient('angular', { stops: stopsAt(...offsets) }), { y: 100, height: 200 });
/** The way round from `from` to `to`, in steps of at most a tenth of a turn. */
const around = (from: number, to: number): PagePoint[] => {
  const steps = Math.ceil(Math.abs(to - from) * 10);
  return Array.from({ length: steps + 1 }, (_, i) => round(from + ((to - from) * i) / steps));
};

describe('V133-H1 to H4 the overlay', () => {
  it('has a diamond gradient as a radial one', () => {
    for (const transform of [undefined, SHEARED, MIRRORED]) {
      const over = { stops: stopsAt(0, 0.3, 1), ...(transform === undefined ? {} : { transform }) };
      const [diamond, radial] = (['diamond', 'radial'] as const).map((kind) =>
        overlay(edited(gradient(kind, over)).target),
      );
      expect(diamond).toEqual({ ...radial, kind: 'diamond' });
      expect(diamond!.stops.map((stop) => stop.normal)).toEqual(
        Array(3).fill(diamond!.normal) as PagePoint[],
      );
    }
  });

  it('has the stops of an angular gradient around the ring in a wide box', () => {
    const { target, id } = edited(gradient('angular', { stops: stopsAt(0, 0.125, 0.25, 0.75, 1) }));
    const { kind, start, end, second, normal, stops, stopDistance } = overlay(target);
    expect({ id: overlay(target).id, kind, start, end, second, normal, stopDistance }).toEqual({
      id,
      kind: 'angular',
      start: { x: 200, y: 250 },
      end: { x: 300, y: 250 },
      second: { x: 200, y: 300 },
      normal: { x: 0, y: -1 },
      stopDistance: 16,
    });
    const diagonal = Math.SQRT1_2;
    const at = [
      [
        { x: 300, y: 250 },
        { x: 1, y: 0 },
      ],
      [
        { x: 200 + 100 * diagonal, y: 250 + 50 * diagonal },
        { x: 2 / Math.sqrt(5), y: 1 / Math.sqrt(5) },
      ],
      [
        { x: 200, y: 300 },
        { x: 0, y: 1 },
      ],
      [
        { x: 200, y: 200 },
        { x: 0, y: -1 },
      ],
      [
        { x: 300, y: 250 },
        { x: 1, y: 0 },
      ],
    ] as const;
    stops.forEach((stop, index) => {
      close(stop.point, at[index]![0]);
      close(stop.normal, at[index]![1]);
    });
    // Offsets 0 and 1 share their place exactly, so that the later one is picked.
    expect(stops[4]!.point).toEqual(stops[0]!.point);
  });

  it.each([
    ['sheared', SHEARED],
    ['mirrored', MIRRORED],
  ] as const)(
    'has each stop where its colour is drawn, %s and in a turned node',
    (_, transform) => {
      const stops = [0, 0.1, 0.3, 0.55, 0.8].map((offset) => ({
        offset,
        color: { r: offset, g: 1 - offset, b: 0, a: 1 },
      }));
      const paint = gradient('angular', { transform, stops });
      const { target, id } = edited(paint);
      ok(target, { type: 'rotateNodes', ids: [id], angle: 0.7, pivot: { x: 0, y: 0 } } as never);
      const [origin, right, , below] = overlay(target).box;
      const { start, stops: placed } = overlay(target);
      for (const { point, normal, color } of placed) {
        // Straight out from the centre.
        const [x, y] = [point.x - start.x, point.y - start.y];
        expect(Math.hypot(normal.x, normal.y)).toBeCloseTo(1, 12);
        expect(normal.x * y - normal.y * x).toBeCloseTo(0, 9);
        expect(normal.x * x + normal.y * y).toBeGreaterThan(0);
        const unit = (corner: PagePoint) => {
          const [u, v] = [corner.x - origin.x, corner.y - origin.y];
          return ((point.x - origin.x) * u + (point.y - origin.y) * v) / (u * u + v * v);
        };
        // Just past the ray, where the stop's own colour begins at the seam too.
        const read = paintColorAt(paint, { x: unit(right), y: unit(below) });
        for (const lane of ['r', 'g'] as const) {
          if (color.r > 0) expect(read[lane]).toBeCloseTo(color[lane], 6);
        }
      }
    },
  );

  it.each(['horizontal', 'vertical'] as const)('is mirrored in a text flipped %s', (axis) => {
    const across = axis === 'horizontal';
    const target = make();
    const [id] = ok(target, {
      type: 'createText',
      frame: { x: 10, y: 20, width: 0, height: 0 },
      runs: [textRun(gradient('angular', { stops: stopsAt(0, 0.25) }))],
      sizing: 'autoWidth',
    });
    ok(target, { type: 'flipNodes', ids: [id!], axis });
    ok(target, { type: 'enterGradientEdit', id: id!, paint: { kind: 'text', start: 0, end: 4 } });
    const { frame } = doc(target).nodes[id!] as TextNodeV8;
    const [x, y] = [frame.x + frame.width / 2, frame.y + frame.height / 2];
    const { start, end, second, stops } = overlay(target);
    close(start, { x, y });
    close(end, { x: x + ((across ? -1 : 1) * frame.width) / 2, y });
    close(second, { x, y: y + ((across ? 1 : -1) * frame.height) / 2 });
    close(stops[0]!.point, end);
    close(stops[1]!.point, second);
    close(stops[1]!.normal, { x: 0, y: across ? 1 : -1 });
    // A drag follows the pointer in the mirror too: an eighth of a turn on, past the bottom.
    const from = square(target, 1);
    const eighth = { x: x + (end.x - x) * -Math.SQRT1_2, y: y + (second.y - y) * Math.SQRT1_2 };
    drag(target, [from, eighth]);
    const { runs } = doc(target).nodes[id!] as TextNodeV8;
    // The press is on the ray of a quarter turn.
    expect((runs[0]!.color as Gradient).stops[1]!.offset).toBeCloseTo(0.375, 9);
  });
});

describe('V133-H1, H2 the ends', () => {
  it('drags a diamond gradient as a radial one', () => {
    for (const modifiers of [NONE, SHIFT]) {
      for (const [handle, x, y] of [
        ['start', 31, 17],
        ['end', -20, 45],
      ] as const) {
        const [diamond, radial] = (['diamond', 'radial'] as const).map((kind) => {
          const { target, id } = edited(gradient(kind));
          const from = overlay(target)[handle];
          drag(target, [from, plus(from, x, y)], modifiers);
          return paintOf(target, id);
        });
        expect(diamond).toEqual({ ...radial, kind: 'diamond' });
        expect(diamond!.transform).not.toEqual(gradient('diamond').transform);
      }
    }
    const [diamond, radial] = (['diamond', 'radial'] as const).map((kind) => {
      const { target, id } = edited(gradient(kind));
      drag(target, [square(target, 1), plus(square(target, 1), -30, 9)]);
      return paintOf(target, id).stops;
    });
    expect(diamond).toEqual(radial);
    expect(diamond![1]!.offset).toBeCloseTo(0.7, 9);
  });

  it('moves an angular gradient by its start, and turns and sizes the ring by its end', () => {
    const { target, id } = circle(0, 0.25);
    drag(target, [round(0, 0), plus(round(0, 0), 31, 17)], SHIFT);
    close(overlay(target).start, { x: 231, y: 217 });
    close(overlay(target).stops[1]!.point, { x: 231, y: 317 });
    expect(paintOf(target, id).transform.slice(0, 4)).toEqual([0.5, 0, 0, 0.5]);
    ok(target, { type: 'undo' });
    // A quarter turn and half the size.
    drag(target, [round(0, 100), { x: 200, y: 250 }]);
    const { end, second, stops } = overlay(target);
    close(end, { x: 200, y: 250 });
    close(second, { x: 150, y: 200 });
    close(stops[1]!.point, { x: 150, y: 200 });
    // Shift keeps the line on 45 degree steps.
    drag(target, [end, { x: 262, y: 250 }], SHIFT);
    const { x, y } = overlay(target).end;
    expect(x - 200).toBeCloseTo(y - 200, 9);
  });
});

describe('V133-H6 an angular stop', () => {
  it('follows the pointer round, whatever its distance', () => {
    const { target, id } = circle(0, 0.25, 1);
    const before = depth(target);
    drag(target, [round(0.25), round(0.35), round(0.5, 20)]);
    expect(offsetsOf(target, id)).toEqual([0, 0.5, 1]);
    expect(depth(target)).toBe(before + 1);
    ok(target, { type: 'undo' });
    expect(offsetsOf(target, id)).toEqual([0, 0.25, 1]);
  });

  it('counts whole turns, clamped at 0 and 1 without losing count', () => {
    const { target, id } = circle(0.25);
    const press = round(0.25);
    pointer(target, 'pointerdown', press);
    const to = (points: PagePoint[]) => {
      for (const point of points) pointer(target, 'pointermove', point);
      return offsetsOf(target, id)[0];
    };
    // One and a half turns forward, over the seam twice.
    expect(to(around(0.25, 1.75))).toBe(1);
    expect(to(around(1.75, 1.05))).toBe(1);
    expect(to(around(1.05, 0.9))).toBe(0.9);
    // And as far back.
    expect(to(around(0.9, -1.25))).toBe(0);
    expect(to(around(-1.25, 0.1))).toBe(0.1);
    pointer(target, 'pointerup', round(0.1));
    expect(offsetsOf(target, id)).toEqual([0.1]);
  });

  it('stops at the seam in both directions', () => {
    for (const [from, over, end] of [
      [0.9, 1.1, 1],
      [0.1, -0.1, 0],
    ] as const) {
      const { target, id } = circle(from);
      drag(target, around(from, over));
      expect(offsetsOf(target, id)).toEqual([end]);
    }
  });

  it('takes its place in the list past another stop, and gives it back', () => {
    const { target, id } = circle(0.1, 0.3, 0.5);
    const reds = () => paintOf(target, id).stops.map((stop) => stop.color.r);
    pointer(target, 'pointerdown', round(0.1));
    for (const point of around(0.1, 0.4)) pointer(target, 'pointermove', point);
    expect([offsetsOf(target, id), reds()]).toEqual([
      [0.3, 0.4, 0.5],
      [0.1, 0, 0.2],
    ]);
    for (const point of around(0.4, 0.2)) pointer(target, 'pointermove', point);
    expect([offsetsOf(target, id), reds()]).toEqual([
      [0.2, 0.3, 0.5],
      [0, 0.1, 0.2],
    ]);
    pointer(target, 'pointerup', round(0.2));
  });

  it('counts a half turn as forward and skips the centre', () => {
    for (const between of [
      [],
      [{ x: 200, y: 200 }],
      [
        { x: 200.5, y: 200.6 },
        { x: 199.4, y: 200.1 },
      ],
    ]) {
      for (const turn of [0, 0.3, 2.2]) {
        const { target, id } = circle(0.2);
        ok(target, {
          type: 'rotateNodes',
          ids: [id],
          angle: turn,
          pivot: { x: 200, y: 200 },
        } as never);
        const from = square(target, 0);
        drag(target, [from, ...between, { x: 400 - from.x, y: 400 - from.y }]);
        expect(offsetsOf(target, id)).toEqual([0.7]);
      }
    }
    // Outside one screen pixel the pointer counts again.
    const { target, id } = circle(0.2);
    drag(target, [round(0.2), round(0.5, 1.1), round(0.3, 1.1)]);
    expect(offsetsOf(target, id)).toEqual([0.3]);
  });

  it('counts a half turn as forward whatever rounding makes of it', () => {
    // The raw difference of the angles is about a half to either side.
    for (const offset of [0.2, 0.45, 0.6, 0.8]) {
      const { target, id } = circle(offset);
      for (let turn = 0; turn < 200; turn += 1) {
        const pivot = { x: 200, y: 200 };
        ok(target, { type: 'rotateNodes', ids: [id], angle: 0.0314, pivot } as never);
        const from = square(target, 0);
        drag(target, [from, { x: 400 - from.x, y: 400 - from.y }]);
        expect(offsetsOf(target, id), `${turn}`).toEqual([Math.min(1, offset + 0.5)]);
        ok(target, { type: 'undo' });
      }
    }
  });

  it('measures the way to the centre in screen pixels', () => {
    const { target, id } = circle(0.2);
    ok(target, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 8 } });
    // Half a page unit is 4 pixels here.
    drag(target, [round(0.2, 102), round(0.4, 0.5)]);
    expect(offsetsOf(target, id)).toEqual([0.4]);
  });

  it('runs with a mirrored gradient', () => {
    const { target, id } = edited(
      gradient('angular', { transform: MIRRORED, stops: stopsAt(0.25) }),
      { y: 100, height: 200 },
    );
    close(overlay(target).stops[0]!.point, { x: 200, y: 100 });
    drag(target, [round(-0.25), round(-0.35)]);
    expect(offsetsOf(target, id)).toEqual([0.35]);
  });

  it('picks the later of the stops at 0 and 1', () => {
    const { target, id } = circle(0, 1);
    drag(target, [round(0), round(-0.2)]);
    expect(offsetsOf(target, id)).toEqual([0, 0.8]);
    drag(target, [round(0), round(0.1)]);
    expect(offsetsOf(target, id)).toEqual([0.1, 0.8]);
  });

  it('records no step for a click, a drag out and back, or Escape', () => {
    const { target, id } = circle(0.2, 0.6);
    const [before, steps] = [paintOf(target, id), depth(target)];
    drag(target, [round(0.2)]);
    drag(target, [...around(0.2, 0.5), ...around(0.5, 0.2)]);
    expect([paintOf(target, id), depth(target)]).toEqual([before, steps]);
    pointer(target, 'pointerdown', round(0.2));
    pointer(target, 'pointermove', round(0.4));
    expect(offsetsOf(target, id)).toEqual([0.4, 0.6]);
    const key = { kind: 'keydown', key: 'Escape', code: 'Escape', modifiers: NONE };
    target.execute({ type: 'input', event: key as never });
    pointer(target, 'pointerup', round(0.4));
    expect([paintOf(target, id), depth(target)]).toEqual([before, steps]);
  });

  it('ignores Shift, also pressed at the last position', () => {
    const { target, id } = circle(0.2);
    pointer(target, 'pointerdown', round(0.2));
    pointer(target, 'pointermove', round(0.33));
    const key = { key: 'Shift', code: 'ShiftLeft' };
    target.execute({
      type: 'input',
      event: { ...key, kind: 'keydown', modifiers: SHIFT } as never,
    });
    target.execute({ type: 'input', event: { ...key, kind: 'keyup', modifiers: NONE } as never });
    pointer(target, 'pointerup', round(0.33));
    expect(offsetsOf(target, id)).toEqual([0.33]);
  });
});

describe('V133-H5 a press near the ring', () => {
  it('is consumed within 8 screen pixels, and ends the mode beyond', () => {
    for (const zoom of [0.5, 1, 6]) {
      for (const transform of [
        // Beyond the box: about its middle, and its corner.
        [1.5, 0, 0, 1.5, 0.5, 0.5],
        [2, 0.4, -0.3, 0.9, 0, 0],
      ] as Gradient['transform'][]) {
        for (const turns of [0.13, 0.35, 0.62, 0.9]) {
          const paint = gradient('angular', { transform, stops: stopsAt(0) });
          const { target } = edited(paint);
          ok(target, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom } });
          const { start, end, second } = overlay(target);
          const [cos, sin] = [Math.cos(2 * Math.PI * turns), Math.sin(2 * Math.PI * turns)];
          const on = (c: number, s: number) => ({
            x: c * (end.x - start.x) + s * (second.x - start.x),
            y: c * (end.y - start.y) + s * (second.y - start.y),
          });
          const at = on(cos, sin);
          // Across the ring, outwards.
          const along = on(-sin, cos);
          const length = Math.hypot(along.x, along.y);
          const out = { x: along.y / length, y: -along.x / length };
          const press = (distance: number) => {
            const point = plus(
              start,
              at.x + (out.x * distance) / zoom,
              at.y + (out.y * distance) / zoom,
            );
            const before = doc(target);
            drag(target, [point, plus(point, 40, 30)]);
            expect(doc(target)).toBe(before);
            return target.query({ type: 'gradientEdit' }) !== null;
          };
          const what = `${zoom} ${transform.join(' ')} at ${turns}`;
          expect([press(0), press(7.4)], what).toEqual([true, true]);
          expect(press(9.1), what).toBe(false);
        }
      }
    }
  });

  it('does not count for a diamond gradient', () => {
    const { target } = edited(gradient('diamond', { transform: [1.5, 0, 0, 1.5, 0.5, 0.5] }));
    drag(target, [{ x: 200, y: 400 }]);
    expect(target.query({ type: 'gradientEdit' })).toBeNull();
  });

  it('gives a stop a direction where rounding has lost the second axis', () => {
    const { target } = edited(
      gradient('angular', { transform: [0.5, 0, 0, 1e-17, 0.5, 0.5], stops: stopsAt(0.25) }),
    );
    expect(overlay(target).stops[0]!.normal).toEqual({ x: 0, y: -1 });
  });

  it('answers at once for a ring of any size', () => {
    for (const size of [1e-6, 1e6, 1e12, 1e40, 1e120]) {
      const { target } = edited(
        gradient('angular', { transform: [size, 0, 0, size, 0.5, 0.5], stops: stopsAt(0) }),
      );
      drag(target, [{ x: 150, y: 700 }]);
      expect(target.query({ type: 'gradientEdit' })).toBeNull();
    }
  });
});

describe('V133-H7 what the host draws', () => {
  type Shape = Readonly<Record<string, string>>;
  const drawn = (target: Editor): Shape[] => {
    const markup = renderToString(
      createElement(SelectionOverlay, {
        snapshot: target.getSnapshot(),
        handles: target.query({ type: 'handles' }),
        gradient: target.query({ type: 'gradientOverlay' }),
        width: 600,
        height: 400,
      }),
    ).replace(/<defs>.*<\/defs>/su, '');
    return [...markup.matchAll(/<(path|polygon|circle|rect) ([^>]*)>/gu)].map((match): Shape => ({
      tag: match[1]!,
      ...Object.fromEntries(
        [...match[2]!.matchAll(/([\w-]+)="([^"]*)"/gu)].map((a): [string, string] => [
          a[1]!,
          a[2]!,
        ]),
      ),
    }));
  };
  const lineOf = (target: Editor) =>
    drawn(target).find((shape) => shape['data-testid'] === 'gradient-line')!.d!;

  it('draws the ring with the line and the stems, white below blue, then the handles', () => {
    const { target } = circle(0, 0.25, 0.5);
    const shapes = drawn(target);
    expect(
      shapes.slice(0, 4).map((line) => [line.tag, line.stroke, line['stroke-width'] ?? '1']),
    ).toEqual([
      ['polygon', '#fff', '3'],
      ['path', '#fff', '4'],
      ['polygon', '#1e78ff', '1'],
      ['path', '#1e78ff', '2'],
    ]);
    expect(shapes[1]!.d).toBe(shapes[3]!.d);
    const numbers = shapes[3]!.d!.replaceAll(/-?\d[\d.e+-]*/gu, (text) =>
      String(+(+text).toFixed(6)),
    );
    expect(numbers).toBe(
      'M200 200L300 200' +
        'M300 200A100 100 0 0 1 200 300A100 100 0 0 1 100 200' +
        'A100 100 0 0 1 200 100A100 100 0 0 1 300 200' +
        'M300 200L316 200M200 300L200 316M100 200L84 200',
    );
    expect(
      shapes
        .slice(4)
        .map((shape) => shape['data-testid'])
        .filter(Boolean),
    ).toEqual(['gradient-start', 'gradient-end', ...(Array(3).fill('gradient-stop') as string[])]);
    const squares = shapes.filter((shape) => shape['data-testid'] === 'gradient-stop');
    expect(squares.map(({ x, y }) => [+x! + 4.5, +y! + 4.5].map(Math.round))).toEqual([
      [316, 200],
      [200, 316],
      [84, 200],
    ]);
  });

  it('draws the ring through every stop, sheared and mirrored', () => {
    for (const transform of [SHEARED, MIRRORED, [0.02, 0.4, 0.5, 0.1, 0.5, 0.5]] as const) {
      const offsets = [0, 0.1, 0.3, 0.45, 0.6, 0.9];
      const { target } = edited(gradient('angular', { transform, stops: stopsAt(...offsets) }));
      ok(target, { type: 'setViewport', camera: { position: { x: 20, y: 30 }, zoom: 2 } });
      const { start, stops } = overlay(target);
      const [, rx, ry, turn] = /A(\S+) (\S+) (\S+) /u.exec(lineOf(target))!.map(Number);
      const angle = (turn! * Math.PI) / 180;
      for (const { point } of stops) {
        const [x, y] = [2 * (point.x - start.x), 2 * (point.y - start.y)];
        const u = (x * Math.cos(angle) + y * Math.sin(angle)) / rx!;
        const v = (y * Math.cos(angle) - x * Math.sin(angle)) / ry!;
        expect(Math.hypot(u, v)).toBeCloseTo(1, 9);
      }
      // Four arcs of the one direction, from the line's end by the second axis' and back.
      const flags = [...lineOf(target).matchAll(/A\S+ \S+ \S+ (\d) (\d) /gu)].map((m) => m[2]);
      const [a, b, c, d] = transform;
      expect(flags).toEqual(Array(4).fill(a * d - b * c > 0 ? '1' : '0'));
    }
  });

  it('draws a diamond gradient as a radial one', () => {
    const [diamond, radial] = (['diamond', 'radial'] as const).map((kind: GradientKind) =>
      drawn(edited(gradient(kind)).target),
    );
    expect(diamond).toEqual(radial);
    // Neither has a ring.
    expect(lineOf(edited(gradient('radial')).target)).not.toContain('A');
  });

  it('shows the move cursor over an angular square, and not on the ring', () => {
    for (const zoom of [1, 3]) {
      const { target } = circle(0, 0.25, 0.6);
      ok(target, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom } });
      const at = (point: PagePoint) => gradientCursorAt(overlay(target), point, zoom)?.kind;
      for (const index of [0, 1, 2]) {
        const centre = square(target, index, zoom);
        expect(at(centre)).toBe('move');
        expect(at(plus(centre, 7.9 / zoom, 7.9 / zoom))).toBe('move');
        const outside = { x: 0.6 * (centre.x - 200), y: 0.6 * (centre.y - 200) };
        expect(at(plus(centre, outside.x, outside.y))).toBeUndefined();
      }
      expect(at(round(0.4, 100))).toBeUndefined();
      expect(at(round(0.25, 100 - 16 / zoom))).toBeUndefined();
    }
  });
});
