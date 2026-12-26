import {
  createCounterIdSource,
  createEditor,
  type Color,
  type Command,
  type Editor,
  type Gradient,
  type GradientSlot,
  type NodeV8,
  type PagePoint,
  type TextNodeV8,
} from '@vector-studio/editor-core';
import { describe, expect, it } from 'vitest';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';

// V-91 contract (docs/plans/viz-v91-gradient-handles-contract.md), V91-A01 to A04.

const none = { shift: false, alt: false, meta: false, ctrl: false };
const shift = { ...none, shift: true };
const RED: Color = { r: 1, g: 0, b: 0, a: 1 };
const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 };
const FILL: GradientSlot = { kind: 'fill', index: 0 };

const linear = (over: Partial<Gradient> = {}): Gradient => ({
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: BLUE },
  ],
  spread: 'pad',
  ...over,
});
const radial = (over: Partial<Gradient> = {}) =>
  linear({ kind: 'radial', transform: [0.5, 0, 0, 0.5, 0.5, 0.5], ...over });
const stopsAt = (...offsets: number[]) =>
  offsets.map((offset, index) => ({ offset, color: { r: index / 10, g: 0, b: 0, a: 1 } }));

const make = (): Editor =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout() });
const node = <T extends NodeV8 = NodeV8>(target: Editor, id: string) =>
  target.query({ type: 'document' }).nodes[id] as T;
const mode = (target: Editor) => target.query({ type: 'gradientEdit' });
const overlay = (target: Editor) => target.query({ type: 'gradientOverlay' })!;
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
const selection = (target: Editor) => target.query({ type: 'selection' });

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
function refusal(target: Editor, command: unknown): string {
  const before = target.getSnapshot();
  const result = target.execute(command as Command);
  expect(target.getSnapshot()).toBe(before);
  return result.ok ? 'ok' : `${result.code} ${result.path ?? ''}`.trim();
}

/** A rectangle at (100, 200), 200 × 100, with `paint` as its fill. */
function shape(target: Editor, paint: Gradient = linear(), frame = {}): string {
  const [id] = ok(target, {
    type: 'createRectangle',
    frame: { x: 100, y: 200, width: 200, height: 100, ...frame },
  });
  ok(target, { type: 'setStyle', ids: [id!], style: { fill: paint } });
  return id!;
}
const enter = (target: Editor, id: string, paint: GradientSlot = FILL) =>
  ok(target, { type: 'enterGradientEdit', id, paint });
const fillOf = (target: Editor, id: string, index = 0) =>
  node<Extract<NodeV8, { type: 'rectangle' }>>(target, id).fills[index]!.paint as Gradient;

function pointer(target: Editor, kind: string, point: PagePoint, modifiers = none): void {
  const button = kind === 'pointerdown' ? { button: 0 } : {};
  target.execute({ type: 'input', event: { kind, point, modifiers, ...button } as never });
}
function drag(target: Editor, points: readonly PagePoint[], modifiers = none): void {
  pointer(target, 'pointerdown', points[0]!, modifiers);
  for (const point of points.slice(1)) pointer(target, 'pointermove', point, modifiers);
  pointer(target, 'pointerup', points.at(-1)!, modifiers);
}
const key = (target: Editor, name: string, modifiers = none, kind = 'keydown') =>
  target.execute({ type: 'input', event: { kind, key: name, code: name, modifiers } as never });
const plus = (p: PagePoint, x: number, y: number) => ({ x: p.x + x, y: p.y + y });
/** Where the square of stop `index` is at zoom 1. */
const square = (target: Editor, index: number) => {
  const { stops, normal, stopDistance } = overlay(target);
  return plus(stops[index]!.point, normal.x * stopDistance, normal.y * stopDistance);
};
const close = (a: PagePoint, b: PagePoint) => {
  expect(a.x).toBeCloseTo(b.x, 8);
  expect(a.y).toBeCloseTo(b.y, 8);
};
/** The axes of a gradient in a box of the given size, in its units. */
const axes = ({ transform: [a, b, c, d] }: Gradient, width: number, height: number) => ({
  first: { x: a * width, y: b * height },
  second: { x: c * width, y: d * height },
});
const angle = (p: PagePoint) => Math.atan2(p.y, p.x);
const size = (p: PagePoint) => Math.hypot(p.x, p.y);

describe('V91-A01 the line', () => {
  it('lies on the page where the gradient does', () => {
    const target = make();
    const id = shape(target, linear({ stops: stopsAt(0, 0.25, 1) }));
    enter(target, id);
    // Above a line that runs to the right.
    const normal = { x: 0, y: -1 };
    expect(overlay(target)).toEqual({
      id,
      kind: 'linear',
      start: { x: 100, y: 200 },
      end: { x: 300, y: 200 },
      second: { x: 100, y: 300 },
      stops: [
        { offset: 0, color: stopsAt(0)[0]!.color, point: { x: 100, y: 200 }, normal },
        { offset: 0.25, color: { r: 0.1, g: 0, b: 0, a: 1 }, point: { x: 150, y: 200 }, normal },
        { offset: 1, color: { r: 0.2, g: 0, b: 0, a: 1 }, point: { x: 300, y: 200 }, normal },
      ],
      normal,
      stopDistance: 16,
      box: [
        { x: 100, y: 200 },
        { x: 300, y: 200 },
        { x: 300, y: 300 },
        { x: 100, y: 300 },
      ],
    });
  });

  it('counts a side of 0 as 1', () => {
    const target = make();
    const [id] = ok(target, {
      type: 'createLine',
      start: { x: 0, y: 50 },
      end: { x: 80, y: 50 },
    } as never);
    ok(target, { type: 'setStroke', ids: [id!], index: 0, patch: { color: linear() } });
    enter(target, id!, { kind: 'stroke', index: 0 });
    close(overlay(target).end, { x: 80, y: 50 });
    drag(target, [
      { x: 80, y: 50 },
      { x: 0, y: 90 },
    ]);
    close(overlay(target).end, { x: 0, y: 90 });
    close(overlay(target).start, { x: 0, y: 50 });
  });

  it('turns with the node and its parents', () => {
    const target = make();
    const id = shape(target);
    ok(target, { type: 'rotateNodes', ids: [id], angle: 0.4, pivot: { x: 0, y: 0 } } as never);
    const [group] = ok(target, { type: 'groupNodes', ids: [id], kind: 'group' });
    ok(target, { type: 'rotateNodes', ids: [group!], angle: 0.3, pivot: { x: 9, y: 9 } } as never);
    enter(target, id);
    const { start, end, normal, box } = overlay(target);
    close(start, box[0]);
    close(end, box[1]);
    expect(Math.atan2(end.y - start.y, end.x - start.x)).toBeCloseTo(0.7, 9);
    expect(normal.x * (end.x - start.x) + normal.y * (end.y - start.y)).toBeCloseTo(0, 9);
    drag(target, [end, plus(end, -30, 55)]);
    close(overlay(target).end, plus(end, -30, 55));
    close(overlay(target).start, start);
  });

  it.each(['horizontal', 'vertical'] as const)('is mirrored in a text flipped %s', (axis) => {
    const across = axis === 'horizontal';
    const target = make();
    const id = text(target, 'abcd', linear());
    ok(target, { type: 'flipNodes', ids: [id], axis });
    const { frame, flipX, flipY } = node<TextNodeV8>(target, id);
    expect([flipX, flipY]).toEqual(across ? [true, undefined] : [undefined, true]);
    enter(target, id, { kind: 'text', start: 0, end: 4 });
    const { start, end } = overlay(target);
    const y = across ? frame.y : frame.y + frame.height;
    const [left, right] = [frame.x, frame.x + frame.width];
    close(start, { x: across ? right : left, y });
    close(end, { x: across ? left : right, y });
    drag(target, [end, plus(end, 5, 30)]);
    close(overlay(target).end, plus(end, 5, 30));
    close(overlay(target).start, start);
  });

  it('keeps right angles, slants and proportions in the box', () => {
    const slanted: Gradient['transform'] = [0.6, 0.2, 0.3, 0.9, 0.1, 0.1];
    for (const paint of [linear(), linear({ transform: slanted }), radial()]) {
      for (const handle of ['start', 'end'] as const) {
        if (paint.kind === 'radial' && handle === 'start') continue;
        const target = make();
        const id = shape(target, paint);
        enter(target, id);
        const before = overlay(target);
        const other = handle === 'start' ? 'end' : 'start';
        // The offset of the press from the handle's centre stays.
        drag(target, [plus(before[handle], 2, 3), plus(before[handle], 42, 73)]);
        close(overlay(target)[handle], plus(before[handle], 40, 70));
        close(overlay(target)[other], before[other]);
        const old = axes(paint, 200, 100);
        const now = axes(fillOf(target, id), 200, 100);
        expect(size(now.second) / size(now.first)).toBeCloseTo(size(old.second) / size(old.first));
        const turn = (a: number) => Math.cos(a);
        expect(turn(angle(now.second) - angle(now.first))).toBeCloseTo(
          turn(angle(old.second) - angle(old.first)),
        );
      }
    }
  });

  it('writes no line under a screen pixel, but moves a radial gradient that short', () => {
    for (const zoom of [1, 4]) {
      const target = make();
      const id = shape(target);
      ok(target, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom } });
      enter(target, id);
      drag(target, [
        { x: 300, y: 200 },
        { x: 150, y: 200 },
        { x: 100 + 0.9 / zoom, y: 200 },
      ]);
      close(overlay(target).end, { x: 150, y: 200 });
      drag(target, [
        { x: 150, y: 200 },
        { x: 100 + 1.1 / zoom, y: 200 },
      ]);
      close(overlay(target).end, { x: 100 + 1.1 / zoom, y: 200 });
    }
    const target = make();
    const id = shape(target, radial({ transform: [0.001, 0, 0, 0.001, 0.5, 0.5] }));
    enter(target, id);
    // Both ends are under the press: the end is taken first, and the start with it away.
    ok(target, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 0.5 } });
    const center = overlay(target).start;
    drag(target, [plus(center, -12, 0), plus(center, 28, 10)]);
    close(overlay(target).start, plus(center, 40, 10));
    expect(fillOf(target, id).transform.slice(0, 4)).toEqual([0.001, 0, 0, 0.001]);
  });
});

/** An auto-width text at (10, 20) with `paint` on all its letters. */
function text(target: Editor, value: string, paint: Color | Gradient): string {
  const [id] = ok(target, {
    type: 'createText',
    frame: { x: 10, y: 20, width: 0, height: 0 },
    runs: [{ text: value, family: 'Arial', size: 40, color: paint }],
    sizing: 'autoWidth',
  });
  return id!;
}

describe('V91-A02 the mode', () => {
  it('starts on a fill, a lower fill, each stroke and letters', () => {
    const target = make();
    const id = shape(target);
    ok(target, { type: 'addFill', ids: [id] });
    ok(target, { type: 'setFill', ids: [id], index: 1, patch: { paint: radial() } });
    ok(target, { type: 'addStroke', ids: [id] });
    ok(target, { type: 'addStroke', ids: [id] });
    for (const index of [0, 1]) {
      ok(target, { type: 'setStroke', ids: [id], index, patch: { color: linear() } });
    }
    const slots = (['fill', 'stroke'] as const).flatMap((kind) =>
      [0, 1].map((index): GradientSlot => ({ kind, index })),
    );
    ok(target, { type: 'setSelection', ids: [] });
    ok(target, { type: 'setTool', tool: 'rectangle' });
    const fields: string[] = [];
    target.subscribe((event) => {
      if (event.type === 'session') fields.push(event.field);
    });
    for (const paint of slots) {
      enter(target, id, paint);
      expect(mode(target)).toEqual({ id, paint });
      expect(target.getSnapshot().gradientEdit).toBe(mode(target));
      expect(overlay(target).kind).toBe(
        paint.kind === 'fill' && paint.index === 1 ? 'radial' : 'linear',
      );
    }
    expect(selection(target)).toEqual([id]);
    expect(target.query({ type: 'tool' })).toBe('select');
    expect(fields.filter((field) => field === 'gradientEdit').length).toBeGreaterThanOrEqual(4);
    const before = target.getSnapshot();
    enter(target, id, slots.at(-1));
    expect(target.getSnapshot()).toBe(before);
    ok(target, { type: 'exitGradientEdit' });
    expect([mode(target), selection(target)]).toEqual([null, [id]]);

    const letters = text(target, 'abcd', RED);
    ok(target, { type: 'setTextStyle', id: letters, start: 1, end: 3, style: { color: linear() } });
    enter(target, letters, { kind: 'text', start: 1, end: 3 });
    expect(mode(target)?.id).toBe(letters);
  });

  it('refuses with a code and a path', () => {
    const target = make();
    const id = shape(target);
    const paint = FILL;
    const go = (over: object) => refusal(target, { type: 'enterGradientEdit', id, paint, ...over });
    expect(go({ id: 4 })).toBe('editor.invalid-command /id');
    for (const wrong of [
      undefined,
      null,
      'fill',
      { kind: 'fill' },
      { kind: 'toString', index: 0 },
      { kind: 'fill', index: -1 },
      { kind: 'fill', index: 0.5 },
      { kind: 'fill', index: 0, more: 1 },
      { kind: 'text', start: 2, end: 2 },
      { kind: 'text', index: 0 },
    ]) {
      expect(go({ paint: wrong }), JSON.stringify(wrong)).toBe('editor.invalid-command /paint');
    }
    expect(go({ id: 'nope' })).toBe('editor.unknown-node');
    const no = 'editor.gradient-no-target /paint';
    expect(go({ paint: { kind: 'fill', index: 1 } })).toBe(no);
    expect(go({ paint: { kind: 'stroke', index: 0 } })).toBe(no);
    expect(go({ paint: { kind: 'text', start: 0, end: 1 } })).toBe(no);
    const changes: Command[] = [
      { type: 'setLayerState', ids: [id], locked: true },
      { type: 'setLayerState', ids: [id], visible: false },
      { type: 'setFill', ids: [id], index: 0, patch: { visible: false } },
      { type: 'setFill', ids: [id], index: 0, patch: { paint: RED } },
      { type: 'setImageFill', ids: [id], asset: makeAsset(1, 10, 10) },
    ];
    for (const change of changes) {
      ok(target, change);
      expect(go({}), JSON.stringify(change)).toBe(no);
      ok(target, { type: 'undo' });
    }
    const [group] = ok(target, { type: 'groupNodes', ids: [id], kind: 'group' });
    ok(target, { type: 'setLayerState', ids: [group!], visible: false });
    expect(go({})).toBe(no);

    const letters = text(target, 'a😀d', linear());
    const range = (start: number, end: number) =>
      go({ id: letters, paint: { kind: 'text', start, end } });
    expect([range(0, 2), range(2, 4), range(0, 5)]).toEqual([no, no, no]);
    ok(target, { type: 'setTextStyle', id: letters, start: 0, end: 1, style: { color: radial() } });
    expect(range(0, 4)).toBe(no);
    enter(target, letters, { kind: 'text', start: 0, end: 1 });
  });

  it('ends by itself, also during a drag, and the cause wins', () => {
    const causes: ((target: Editor, id: string, other: string) => void)[] = [
      (t, _, other) => ok(t, { type: 'setSelection', ids: [other] }),
      (t) => ok(t, { type: 'setTool', tool: 'rectangle' }),
      (t, id) => ok(t, { type: 'setFill', ids: [id], index: 0, patch: { paint: RED } }),
      (t, id) => ok(t, { type: 'setLayerState', ids: [id], locked: true }),
      (t, id) => ok(t, { type: 'deleteNodes', ids: [id] }),
      (t) => ok(t, { type: 'loadDocument', document: t.query({ type: 'document' }) } as never),
      (t) => ok(t, { type: 'exitGradientEdit' }),
      (t, id) => {
        const [group] = ok(t, { type: 'groupNodes', ids: [id], kind: 'group' });
        ok(t, { type: 'setScope', id: group! });
      },
      (t) => {
        const page = ok(t, { type: 'addPage' } as never)[0]!;
        ok(t, { type: 'setActivePage', id: page } as never);
      },
    ];
    causes.forEach((cause, index) => {
      for (const dragging of [false, true]) {
        const target = make();
        const id = shape(target);
        const other = shape(target, linear(), { x: 600 });
        enter(target, id);
        const before = fillOf(target, id);
        if (dragging) {
          pointer(target, 'pointerdown', { x: 300, y: 200 });
          pointer(target, 'pointermove', { x: 250, y: 260 });
          expect(fillOf(target, id)).not.toEqual(before);
        }
        cause(target, id, other);
        expect(mode(target), `${index}`).toBeNull();
        expect(overlay(target)).toBeNull();
        if (index === 0) expect(selection(target)).toEqual([other]);
        if ([0, 1, 3, 6].includes(index)) expect(fillOf(target, id)).toEqual(before);
        pointer(target, 'pointerup', { x: 250, y: 260 });
        if ([0, 1, 3, 6].includes(index)) expect(fillOf(target, id)).toEqual(before);
      }
    });
  });

  it('takes turns with crop, path edit and text edit mode', () => {
    const target = make();
    const id = shape(target);
    ok(target, { type: 'setImageFill', ids: [id], asset: makeAsset(1, 20, 10) });
    ok(target, { type: 'addStroke', ids: [id] });
    ok(target, { type: 'setStroke', ids: [id], index: 0, patch: { color: linear() } });
    const stroke: GradientSlot = { kind: 'stroke', index: 0 };
    ok(target, { type: 'enterImageCrop', id });
    enter(target, id, stroke);
    expect(target.query({ type: 'imageCrop' })).toBeNull();
    ok(target, { type: 'enterImageCrop', id });
    expect(mode(target)).toBeNull();

    const [path] = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 50, 0, 50, 50],
    });
    ok(target, { type: 'setStyle', ids: [path!], style: { fill: linear() } });
    ok(target, { type: 'enterPathEdit', id: path! });
    enter(target, path!);
    expect(target.query({ type: 'pathEdit' })).toBeNull();
    ok(target, { type: 'enterPathEdit', id: path! });
    expect(mode(target)).toBeNull();

    const letters = text(target, 'abcd', linear());
    const range: GradientSlot = { kind: 'text', start: 0, end: 2 };
    ok(target, { type: 'enterTextEdit', id: letters, anchor: 0, focus: 2 });
    enter(target, letters, range);
    expect([target.query({ type: 'textEdit' }), mode(target)?.paint]).toEqual([null, range]);
    ok(target, { type: 'enterTextEdit', id: letters });
    expect(mode(target)).toBeNull();
    // A composition is committed first, so the range is that of the committed text.
    ok(target, { type: 'setTextSelection', anchor: 4, focus: 4 });
    target.execute({ type: 'input', event: { kind: 'compositionstart' } });
    target.execute({ type: 'input', event: { kind: 'compositionupdate', data: 'xy' } });
    enter(target, letters, { kind: 'text', start: 0, end: 6 });
    expect(node<TextNodeV8>(target, letters).runs.map((run) => run.text)).toEqual(['abcdxy']);
    expect(mode(target)?.paint).toEqual({ kind: 'text', start: 0, end: 6 });
  });

  it('keeps to the letters and paints it was started on', () => {
    // Undo and redo of typing before, inside and after the range.
    for (const at of [0, 2, 4]) {
      const target = make();
      const id = text(target, 'abcd', linear());
      ok(target, { type: 'setText', id, start: at, end: at, text: 'xyz' });
      enter(target, id, { kind: 'text', start: 1, end: 3 });
      ok(target, { type: 'undo' });
      expect(node<TextNodeV8>(target, id).runs[0]!.text).toBe('abcd');
      expect(mode(target), `undo at ${at}`).toBeNull();
      enter(target, id, { kind: 'text', start: 1, end: 3 });
      ok(target, { type: 'redo' });
      expect(mode(target), `redo at ${at}`).toBeNull();
    }
    const changes: ((id: string) => Command)[] = [
      (id) => ({ type: 'moveFill', ids: [id], from: 0, to: 1 }),
      (id) => ({ type: 'addFill', ids: [id] }),
      (id) => ({ type: 'removeFill', ids: [id], index: 0 }),
      (id) => ({ type: 'flipNodes', ids: [id], axis: 'horizontal' }) as never,
    ];
    for (const change of changes) {
      const target = make();
      const id = shape(target);
      ok(target, { type: 'addFill', ids: [id] });
      ok(target, { type: 'setFill', ids: [id], index: 1, patch: { paint: radial() } });
      enter(target, id);
      ok(target, change(id));
      expect(mode(target)).toBeNull();
      enter(target, id);
      ok(target, { type: 'undo' });
      expect(mode(target)).toBeNull();
    }
    const target = make();
    const id = shape(target);
    enter(target, id);
    ok(target, { type: 'flipNodes', ids: [id], axis: 'horizontal' } as never);
    ok(target, { type: 'undo' });
    expect(mode(target)).not.toBeNull();
    for (const color of [linear(), radial()]) {
      ok(target, { type: 'addStroke', ids: [id] });
      const index = color.kind === 'linear' ? 0 : 1;
      ok(target, { type: 'setStroke', ids: [id], index, patch: { color } });
    }
    expect(mode(target)?.paint).toEqual(FILL);
    enter(target, id, { kind: 'stroke', index: 0 });
    ok(target, { type: 'moveStroke', ids: [id], from: 0, to: 1 });
    expect(mode(target)).toBeNull();
  });

  it('stays through edits in place, undo and redo', () => {
    const target = make();
    const id = shape(target);
    ok(target, { type: 'addFill', ids: [id] });
    enter(target, id);
    ok(target, { type: 'setFill', ids: [id], index: 1, patch: { opacity: 0.5 } });
    drag(target, [
      { x: 300, y: 200 },
      { x: 250, y: 260 },
    ]);
    const moved = fillOf(target, id);
    ok(target, { type: 'undo' });
    expect(fillOf(target, id)).toEqual(linear());
    ok(target, { type: 'redo' });
    expect(fillOf(target, id)).toEqual(moved);
    expect(mode(target)).toEqual({ id, paint: FILL });
  });
});

describe('V91-A02 more', () => {
  it('ends when letters are replaced by as many others', () => {
    const target = make();
    const id = text(target, 'abcd', linear());
    const range: GradientSlot = { kind: 'text', start: 1, end: 4 };
    enter(target, id, range);
    ok(target, { type: 'setText', id, start: 2, end: 3, text: 'X' });
    expect(mode(target)).toBeNull();
    enter(target, id, range);
    ok(target, { type: 'undo' });
    expect(mode(target)).toBeNull();
  });

  it('cancels a drag when another mode starts', () => {
    const starts: ((target: Editor) => readonly [string, GradientSlot, Command])[] = [
      (t) => {
        const id = shape(t);
        ok(t, { type: 'setImageFill', ids: [id], asset: makeAsset(1, 20, 10) });
        ok(t, { type: 'addStroke', ids: [id] });
        ok(t, { type: 'setStroke', ids: [id], index: 0, patch: { color: linear() } });
        return [id, { kind: 'stroke', index: 0 }, { type: 'enterImageCrop', id }];
      },
      (t) => {
        const [id] = ok(t, {
          type: 'createPath',
          verbs: ['move', 'line', 'line', 'close'],
          points: [0, 0, 50, 0, 50, 50],
          fill: linear(),
        });
        return [id!, FILL, { type: 'enterPathEdit', id: id! }];
      },
      (t) => {
        const id = text(t, 'abcd', linear());
        return [id, { kind: 'text', start: 0, end: 4 }, { type: 'enterTextEdit', id }];
      },
    ];
    for (const start of starts) {
      const target = make();
      const [id, slot, command] = start(target);
      enter(target, id, slot);
      const before = node(target, id);
      const { end } = overlay(target);
      pointer(target, 'pointerdown', end);
      pointer(target, 'pointermove', plus(end, 20, 30));
      expect(node(target, id)).not.toEqual(before);
      ok(target, command);
      expect(mode(target)).toBeNull();
      expect(node(target, id)).toEqual(before);
    }
  });
});

describe('V91-A03 queries and writes', () => {
  it('has no selection handles', () => {
    const target = make();
    const id = shape(target);
    ok(target, { type: 'setSelection', ids: [id] });
    expect(target.query({ type: 'handles' })).not.toBeNull();
    enter(target, id);
    expect(target.query({ type: 'handles' })).toBeNull();
  });

  it('writes the named paint alone and detaches a bound one', () => {
    const target = make();
    const id = shape(target);
    const [style] = ok(target, { type: 'createColorStyle', name: 's', paint: linear() });
    ok(target, { type: 'bindProperty', ids: [id], key: 'fill', ref: { style } } as never);
    expect(node(target, id).bindings).toBeDefined();
    enter(target, id);
    const end = overlay(target).end;
    drag(target, [end, plus(end, 0, 40)]);
    expect(node(target, id).bindings).toBeUndefined();
    ok(target, { type: 'undo' });
    expect(node(target, id).bindings).toBeDefined();

    ok(target, { type: 'addFill', ids: [id] });
    ok(target, { type: 'setFill', ids: [id], index: 1, patch: { paint: radial() } });
    enter(target, id, { kind: 'fill', index: 1 });
    drag(target, [overlay(target).end, plus(overlay(target).end, 0, 30)]);
    expect(fillOf(target, id, 0)).toEqual(linear());
    expect(fillOf(target, id, 1)).not.toEqual(radial());

    const letters = text(target, 'abcd', linear());
    enter(target, letters, { kind: 'text', start: 1, end: 3 });
    const at = overlay(target).end;
    drag(target, [at, plus(at, 0, 30)]);
    const { runs } = node<TextNodeV8>(target, letters);
    expect(runs.map((run) => run.text)).toEqual(['a', 'bc', 'd']);
    expect([runs[0]!.color, runs[2]!.color]).toEqual([linear(), linear()]);
    expect(mode(target)).not.toBeNull();
  });

  it('writes the upper stroke', () => {
    const target = make();
    const id = shape(target);
    for (const index of [0, 1]) {
      ok(target, { type: 'addStroke', ids: [id] });
      ok(target, { type: 'setStroke', ids: [id], index, patch: { color: linear() } });
    }
    enter(target, id, { kind: 'stroke', index: 1 });
    drag(target, [overlay(target).end, plus(overlay(target).end, 0, 30)]);
    const { stroke, moreStrokes } = node<Extract<NodeV8, { type: 'rectangle' }>>(target, id);
    expect(stroke!.color).toEqual(linear());
    expect(moreStrokes![0]!.color).not.toEqual(linear());
  });
});

describe('V91-A04 the select tool', () => {
  it('takes the nearest square, then an end, then nothing, then the page', () => {
    const target = make();
    const id = shape(target, linear({ stops: stopsAt(0, 0.05, 1, 1) }));
    const other = shape(target, linear(), { x: 600 });
    const offsets = () => fillOf(target, id).stops.map((stop) => +stop.offset.toFixed(9));
    enter(target, id);
    // Between the first two squares, 10 units apart: the nearer one, here the second.
    drag(target, [plus(square(target, 0), 6, 0), plus(square(target, 0), 26, 0)]);
    expect(offsets()).toEqual([0, 0.15, 1, 1]);
    // Of two at one place the later.
    drag(target, [square(target, 3), plus(square(target, 3), -100, 0)]);
    expect(offsets()).toEqual([0, 0.15, 0.5, 1]);
    expect(fillOf(target, id).stops.map(({ color }) => color.r)).toEqual([0, 0.1, 0.3, 0.2]);
    const before = target.query({ type: 'document' });
    // Near the line outside the box, and inside the box.
    for (const point of [
      { x: 200, y: 193 },
      { x: 200, y: 280 },
    ]) {
      drag(target, [point, plus(point, 30, 40)]);
      target.execute({ type: 'input', event: { kind: 'doubleclick', point, modifiers: none } });
    }
    expect(target.query({ type: 'document' })).toBe(before);
    expect(mode(target)).not.toBeNull();
    drag(target, [{ x: 650, y: 250 }]);
    expect([mode(target), selection(target)]).toEqual([null, [other]]);
  });

  it('finds the squares, whole, where they are drawn at any zoom', () => {
    for (const zoom of [0.5, 4]) {
      const target = make();
      const id = shape(target);
      ok(target, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom } });
      enter(target, id);
      const at = (dx: number, dy: number) => ({ x: 300 + dx / zoom, y: 200 + (dy - 16) / zoom });
      // By a corner of the square.
      drag(target, [at(7.5, -7.5), plus(at(7.5, -7.5), -50, 0)]);
      expect(fillOf(target, id).stops[1]!.offset).toBeCloseTo(0.75, 9);
      const next = { x: 250, y: 200 - 16 / zoom };
      drag(target, [plus(next, 8.5 / zoom, 0)]);
      expect(mode(target)).toBeNull();
    }
  });

  it('gives a press beside the layer no handles', () => {
    const target = make();
    const id = shape(target);
    enter(target, id);
    drag(target, [
      { x: 303, y: 303 },
      { x: 340, y: 340 },
    ]);
    expect([mode(target), selection(target)]).toEqual([null, []]);
    expect(node(target, id).frame).toMatchObject({ width: 200, height: 100 });
  });

  it('consumes a double-click on a text', () => {
    const target = make();
    const id = text(target, 'abcd', linear());
    enter(target, id, { kind: 'text', start: 0, end: 4 });
    const point = plus(node(target, id).frame, 10, 25);
    drag(target, [point]);
    drag(target, [point]);
    target.execute({ type: 'input', event: { kind: 'doubleclick', point, modifiers: none } });
    expect([mode(target)?.id, target.query({ type: 'textEdit' })]).toEqual([id, null]);
  });

  it('takes the end before the start at one place', () => {
    const target = make();
    const id = shape(target, linear({ transform: [0.01, 0, 0, 1, 0.5, 0.5] }));
    enter(target, id);
    const { start } = overlay(target);
    drag(target, [plus(start, 1, 0), plus(start, 61, 0)]);
    close(overlay(target).start, start);
  });

  it('moves a radial gradient by its start, and sizes it by its end', () => {
    const target = make();
    const id = shape(target, radial());
    enter(target, id);
    const { start, end } = overlay(target);
    // Shift does nothing here.
    drag(target, [start, plus(start, 31, 17)], shift);
    close(overlay(target).start, plus(start, 31, 17));
    close(overlay(target).end, plus(end, 31, 17));
    expect(fillOf(target, id).transform.slice(0, 4)).toEqual([0.5, 0, 0, 0.5]);
  });

  it('keeps the line on 45 degree steps with Shift, pressed or released in the drag', () => {
    const target = make();
    const id = shape(target);
    enter(target, id);
    const { start, end } = overlay(target);
    pointer(target, 'pointerdown', end);
    key(target, 'Shift', shift);
    expect(fillOf(target, id)).toEqual(linear());
    pointer(target, 'pointermove', plus(end, -110, 80));
    const free = plus(end, -110, 80);
    close(overlay(target).end, free);
    key(target, 'Shift', shift);
    const step = Math.hypot(90, 80) * Math.SQRT1_2;
    close(overlay(target).end, plus(start, step, step));
    key(target, 'Shift', none, 'keyup');
    close(overlay(target).end, free);
    pointer(target, 'pointerup', free);
    drag(target, [overlay(target).start, plus(free, -100, 12)], shift);
    close(overlay(target).start, plus(free, -Math.hypot(100, 12), 0));
    close(overlay(target).end, free);
  });

  it('moves a stop along the line, past others and back', () => {
    const target = make();
    const paint = linear({ stops: stopsAt(0.2, 0.4, 0.4, 0.8) });
    const id = shape(target, paint);
    enter(target, id);
    const order = () => fillOf(target, id).stops.map((stop) => Math.round(stop.color.r * 10));
    const offsets = () => fillOf(target, id).stops.map((stop) => +stop.offset.toFixed(6));
    const from = square(target, 0);
    pointer(target, 'pointerdown', from);
    // At an equal offset it stays on its side.
    pointer(target, 'pointermove', plus(from, 40, 25));
    expect([order(), offsets()]).toEqual([
      [0, 1, 2, 3],
      [0.4, 0.4, 0.4, 0.8],
    ]);
    pointer(target, 'pointermove', plus(from, 60, 0));
    expect([order(), offsets()]).toEqual([
      [1, 2, 0, 3],
      [0.4, 0.4, 0.5, 0.8],
    ]);
    pointer(target, 'pointermove', plus(from, 999, 0));
    expect([order(), offsets()]).toEqual([
      [1, 2, 3, 0],
      [0.4, 0.4, 0.8, 1],
    ]);
    pointer(target, 'pointermove', plus(from, -999, 0));
    expect(offsets()[0]).toBe(0);
    const steps = depth(target);
    pointer(target, 'pointermove', plus(from, 0, 30));
    pointer(target, 'pointerup', plus(from, 0, 30));
    expect(fillOf(target, id)).toEqual(paint);
    expect(depth(target)).toBe(steps);
    drag(target, [square(target, 3), plus(square(target, 3), -120, 0)]);
    expect([order(), offsets()]).toEqual([
      [0, 3, 1, 2],
      [0.2, 0.2, 0.4, 0.4],
    ]);
  });

  it('records one step per drag and none without a change', () => {
    const target = make();
    const id = shape(target, linear({ transform: [0.31, 0.17, -0.3, 0.9, 0.13, 0.07] }));
    ok(target, { type: 'rotateNodes', ids: [id], angle: 0.37, pivot: { x: 1, y: 2 } } as never);
    enter(target, id);
    const paint = fillOf(target, id);
    const { start, end, normal } = overlay(target);
    const steps = depth(target);
    for (const handle of [start, end, square(target, 0), square(target, 1)]) {
      drag(target, [handle]);
      drag(target, [handle, plus(handle, 31, 47), handle]);
    }
    const first = square(target, 0);
    drag(target, [first, plus(first, normal.x * 40, normal.y * 40)]);
    expect(depth(target)).toBe(steps);
    expect(fillOf(target, id)).toEqual(paint);
    drag(target, [end, plus(end, 5, 5), plus(end, 9, 20)]);
    expect(depth(target)).toBe(steps + 1);
    pointer(target, 'pointerdown', overlay(target).end);
    pointer(target, 'pointermove', plus(end, 60, 0));
    key(target, 'Escape');
    pointer(target, 'pointerup', plus(end, 60, 0));
    expect(depth(target)).toBe(steps + 1);
    expect(mode(target)).not.toBeNull();
    close(overlay(target).end, plus(end, 9, 20));
  });

  it('ends with Escape and Enter, keeps the layer on Delete, moves it with the arrows', () => {
    const target = make();
    const id = shape(target);
    for (const name of ['Escape', 'Enter']) {
      enter(target, id);
      key(target, name);
      expect([mode(target), selection(target)]).toEqual([null, [id]]);
    }
    enter(target, id);
    key(target, 'Delete');
    key(target, 'Backspace');
    expect(node(target, id)).toBeDefined();
    key(target, 'ArrowRight');
    expect(node(target, id).frame.x).toBe(101);
    expect([overlay(target).start.x, fillOf(target, id)]).toEqual([101, linear()]);
  });
});
