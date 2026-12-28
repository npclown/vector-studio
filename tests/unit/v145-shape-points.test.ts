import { validateDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Editor, PathNodeV8 } from '../../packages/editor-core/src/index.js';
import {
  clampedRadii,
  ellipseOutline,
  rectangleOutline,
} from '../../packages/editor-core/src/projector.js';
import { makeAsset } from '../support/v32-images.js';
import {
  at,
  depths,
  documentIn,
  drag,
  editorOf,
  eventsOf,
  press,
  select,
  selection,
  send,
} from '../support/v145-input.js';
import {
  box,
  frame,
  frameIn,
  nodeIn,
  ok,
  rect,
  text,
  type Box,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-145 contract (docs/plans/viz-v145-component-words-keys-contract.md), V145-A05.

function ellipse(id: string, parent: string, bounds: Box, extra: object = {}): Loose {
  const { cornerRadii: _radii, ...rest } = rect(id, parent, bounds);
  void _radii;
  return { ...rest, type: 'ellipse', ...extra };
}
const round = (id: string, x: number, radii: readonly number[]) =>
  rect(id, 'p1', box(x, 0, 100, 60), { cornerRadii: radii });
const pathOf = (target: Editor, id: string) => nodeIn(target, id) as unknown as PathNodeV8;
const convert = (target: Editor, id: string) => target.execute({ type: 'convertToPath', id });
const mode = (target: Editor) => target.getSnapshot().pathEdit?.id ?? null;

describe('V145-A05 convertToPath (P1)', () => {
  it.each([
    ['square', [0, 0, 0, 0]],
    ['rounded', [5, 10, 0, 20]],
    ['clamped', [80, 80, 40, 10]],
  ])('keeps the outline of a %s rectangle, and everything else', (_, radii) => {
    const target = editorOf([
      { ...round('r', 10, radii), rotation: 0.3, opacity: 0.5, name: 'Card' },
    ]);
    const before = nodeIn(target, 'r');
    expect(convert(target, 'r').ok).toBe(true);
    const { path, ...rest } = pathOf(target, 'r');
    const drawn = rectangleOutline(100, 60, clampedRadii(radii as never, 100, 60));
    expect(path.verbs).toEqual(drawn.verbs);
    path.points.forEach((value, i) =>
      expect(value * (i % 2 === 0 ? 100 : 60)).toBeCloseTo(drawn.points[i]!, 9),
    );
    const { cornerRadii: _corners, ...kept } = before as unknown as Record<string, unknown>;
    void _corners;
    expect(rest).toEqual({ ...kept, type: 'path' });
    expect(validateDocument(documentIn(target)).ok).toBe(true);
    ok(target, { type: 'undo' });
    expect(nodeIn(target, 'r')).toEqual(before);
  });

  it('puts one anchor where two full corners meet', () => {
    // 100 / (2 * 999) times 999 is not exactly 50, nor 73.1 / 2 half of the width.
    const target = editorOf([
      rect('r', 'p1', box(0, 0, 73.1, 21.7), { cornerRadii: [999, 999, 999, 999] }),
      rect('s', 'p1', box(0, 50, 33.3, 33.3), { cornerRadii: [777, 777, 777, 777] }),
    ]);
    convert(target, 'r');
    expect(pathOf(target, 'r').path.verbs.filter((verb) => verb === 'line')).toHaveLength(2);
    convert(target, 's');
    expect(pathOf(target, 's').path.verbs).toEqual([
      'move',
      ...Array.from({ length: 4 }, () => 'cubic'),
      'close',
    ]);
  });

  it('keeps the outline of an ellipse, and gives an empty box square corners', () => {
    const target = editorOf([
      ellipse('e', 'p1', box(0, 0, 40, 20)),
      rect('w', 'p1', box(0, 50, 0, 20), { cornerRadii: [5, 5, 5, 5] }),
      ellipse('h', 'p1', box(0, 50, 20, 0)),
    ]);
    for (const id of ['e', 'w', 'h']) expect(convert(target, id).ok, id).toBe(true);
    const unit = ellipseOutline(1, 1);
    expect(pathOf(target, 'e').path).toEqual({
      verbs: unit.verbs,
      points: unit.points,
      fillRule: 'nonzero',
    });
    expect(pathOf(target, 'e').shape).toBeUndefined();
    expect(pathOf(target, 'w').path.points).toEqual([0, 0, 1, 0, 1, 1, 0, 1]);
    expect(frameIn(target, 'w')).toEqual(box(0, 50, 0, 20));
  });

  it('drops the corner radius binding and keeps the others', () => {
    const target = editorOf([round('r', 0, [5, 5, 5, 5])]);
    const [radius] = ok(target, { type: 'createVariable', name: 'r', kind: 'number', value: 8 });
    const [fade] = ok(target, { type: 'createVariable', name: 'o', kind: 'number', value: 0.5 });
    ok(target, {
      type: 'bindProperty',
      ids: ['r'],
      key: 'cornerRadius',
      ref: { variable: radius! },
    });
    ok(target, { type: 'bindProperty', ids: ['r'], key: 'opacity', ref: { variable: fade! } });
    convert(target, 'r');
    expect(pathOf(target, 'r').bindings).toEqual({ opacity: { variable: fade! } });
  });

  it('refuses what it cannot convert', () => {
    const target = editorOf([
      rect('r', 'p1', box(0, 0, 10, 10)),
      text('t', 'p1', box(0, 50, 10, 20), 'a'),
    ]);
    const code = (id: unknown) => {
      const result = convert(target, id as string);
      return result.ok ? null : result.code;
    };
    expect(code('t')).toBe('editor.not-a-shape');
    expect(code('nope')).toBe('editor.unknown-node');
    expect(code(7)).toBe('editor.invalid-command');
    ok(target, { type: 'addPage' });
    ok(target, { type: 'setActivePage', id: documentIn(target).pages[1]!.id });
    expect(code('r')).toBe('editor.unknown-node');
  });

  it('keeps an instance valid, also at another size', () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 100, 60), ['r']),
      rect('r', 'f', box(0, 0, 100, 60), {
        cornerRadii: [9, 9, 9, 9],
        constraints: { horizontal: 'scale', vertical: 'scale' },
      }),
    ]);
    ok(target, { type: 'createSymbol', ids: ['f'] });
    const [instance] = ok(target, {
      type: 'createInstance',
      symbol: 'f',
      frame: box(200, 0, 300, 90),
    });
    ok(target, { type: 'setInstanceOverride', id: instance!, node: 'r', props: { opacity: 0.4 } });
    ok(target, { type: 'convertToPath', id: 'r' });
    expect(validateDocument(documentIn(target)).ok).toBe(true);
    expect(nodeIn(target, instance!)).toMatchObject({ type: 'instance' });
  });
});

/** `a` rounded at 0, `b` an ellipse at 200, `p` a line at 400; one undone step to redo. */
function scene(): Editor {
  const target = editorOf([
    round('a', 0, [10, 10, 10, 10]),
    ellipse('b', 'p1', box(200, 0, 100, 60)),
    rect('c', 'p1', box(400, 0, 100, 60)),
  ]);
  ok(target, { type: 'nudgeNodes', ids: ['c'], dx: 0, dy: 1 });
  ok(target, { type: 'nudgeNodes', ids: ['c'], dx: 0, dy: 1 });
  ok(target, { type: 'undo' });
  select(target, 'a');
  return target;
}
const enter = (target: Editor, id = 'a') => ok(target, { type: 'enterPathEdit', id });
const moveAnchor = (target: Editor, id = 'a') =>
  ok(target, {
    type: 'movePathAnchors',
    id,
    anchors: [{ subpath: 0, anchor: 0 }],
    dx: 5,
    dy: 0,
  });

describe('V145-A05 path edit mode of a shape (P2, P3)', () => {
  it('converts and enters as one step, with the events in order', () => {
    const target = scene();
    select(target);
    expect(eventsOf(target, () => enter(target))).toEqual([
      'document:command',
      'selection',
      'pathEdit',
    ]);
    expect(nodeIn(target, 'a').type).toBe('path');
    expect(selection(target)).toEqual(['a']);
    expect(mode(target)).toBe('a');
    expect(depths(target)).toEqual([2, 0]);
  });

  const leave: readonly (readonly [string, (target: Editor) => void, readonly string[]])[] = [
    ['Escape', (t) => press(t, { key: 'Escape' }), ['a']],
    ['Enter', (t) => press(t, { key: 'Enter' }), ['a']],
    ['exitPathEdit', (t) => ok(t, { type: 'exitPathEdit' }), ['a']],
    ['undo', (t) => press(t, { key: 'z' }, 'ctrl'), ['a']],
    ['another tool', (t) => press(t, { key: 'r', code: 'KeyR' }), ['a']],
    ['another selection', (t) => select(t, 'b'), ['b']],
    ['a click on another layer', (t) => drag(t, at(250, 30), at(250, 30)), ['b']],
    ['an empty click', (t) => drag(t, at(700, 500), at(700, 500)), []],
    ['the scope that is set already', (t) => ok(t, { type: 'setScope', id: null }), ['a']],
  ];
  it.each(leave)('takes an untouched conversion back: %s', (name, act, selected) => {
    const target = scene();
    const before = documentIn(target);
    enter(target);
    const seen = eventsOf(target, () => act(target));
    // Setting the scope that is set already ends nothing.
    if (name === 'the scope that is set already') {
      expect(mode(target)).toBe('a');
      return;
    }
    expect(documentIn(target)).toBe(before);
    expect(depths(target)).toEqual([1, 1]);
    expect(mode(target)).toBeNull();
    expect(selection(target)).toEqual(selected);
    const taken = seen.indexOf('document:undo');
    expect(taken).toBeGreaterThan(seen.indexOf('pathEdit'));
    expect(seen.filter((event) => event.startsWith('document'))).toEqual(['document:undo']);
    ok(target, { type: 'redo' });
    expect(frameIn(target, 'c').y).toBe(2);
    expect(nodeIn(target, 'a').type).toBe('rectangle');
  });

  it('takes it back on another page and in another scope', () => {
    const target = scene();
    const [group] = ok(target, { type: 'groupNodes', ids: ['c'], kind: 'group' });
    const [page] = ok(target, { type: 'addPage' });
    for (const command of [
      { type: 'setActivePage', id: page! },
      { type: 'setScope', id: group! },
    ] as const) {
      ok(target, { type: 'setActivePage', id: 'p1' });
      const before = documentIn(target);
      enter(target);
      ok(target, command);
      expect(documentIn(target), command.type).toBe(before);
      expect(mode(target)).toBeNull();
    }
  });

  it('moves another layer that a drag takes from the mode', () => {
    const target = scene();
    enter(target);
    drag(target, at(250, 30), at(260, 40));
    expect(nodeIn(target, 'a').type).toBe('rectangle');
    expect(frameIn(target, 'b')).toEqual(box(210, 10, 100, 60));
    expect(depths(target)).toEqual([2, 0]);
    ok(target, { type: 'undo' });
    expect(frameIn(target, 'b')).toEqual(box(200, 0, 100, 60));
    expect(nodeIn(target, 'a').type).toBe('rectangle');
  });

  it('goes from shape to shape', () => {
    const target = scene();
    enter(target);
    const seen = eventsOf(target, () => enter(target, 'b'));
    expect(seen).toEqual([
      'pathEdit',
      'document:undo',
      'document:command',
      'selection',
      'pathEdit',
    ]);
    expect([nodeIn(target, 'a').type, nodeIn(target, 'b').type]).toEqual(['rectangle', 'path']);
    expect(depths(target)).toEqual([2, 0]);
    // A refused entry leaves the mode and the conversion alone.
    expect(target.execute({ type: 'enterPathEdit', id: 'nope' }).ok).toBe(false);
    expect(mode(target)).toBe('b');
    ok(target, { type: 'exitPathEdit' });
    expect(nodeIn(target, 'b').type).toBe('ellipse');
    expect(depths(target)).toEqual([1, 1]);
  });

  it('keeps the path once it was edited, and undo then goes step by step', () => {
    const target = scene();
    const shape = documentIn(target);
    enter(target);
    moveAnchor(target);
    press(target, { key: 'Escape' });
    expect(nodeIn(target, 'a').type).toBe('path');
    expect(depths(target)).toEqual([3, 0]);
    ok(target, { type: 'undo' });
    expect(nodeIn(target, 'a').type).toBe('path');
    ok(target, { type: 'undo' });
    expect(documentIn(target)).toBe(shape);
    // Redone, the conversion is an ordinary step.
    ok(target, { type: 'redo' });
    enter(target);
    ok(target, { type: 'exitPathEdit' });
    expect(nodeIn(target, 'a').type).toBe('path');
    expect(depths(target)).toEqual([2, 1]);
  });

  it('counts an edit that was undone as an edit; undo past it gives the shape', () => {
    const target = scene();
    const shape = documentIn(target);
    enter(target);
    moveAnchor(target);
    ok(target, { type: 'undo' });
    expect(mode(target)).toBe('a');
    ok(target, { type: 'exitPathEdit' });
    expect(nodeIn(target, 'a').type).toBe('path');
    expect(depths(target)).toEqual([2, 1]);

    const past = scene();
    enter(past);
    moveAnchor(past);
    ok(past, { type: 'undo' });
    ok(past, { type: 'undo' });
    expect(nodeIn(past, 'a')).toEqual(shape.nodes.a);
    expect(mode(past)).toBeNull();
    expect(depths(past)).toEqual([1, 2]);
  });

  it('a drag that was cancelled or moved nothing is no edit; one that ends the mode keeps the path', () => {
    const target = scene();
    const shape = documentIn(target);
    enter(target);
    const anchor = at(10, 0);
    send(target, 'pointerdown', anchor);
    send(target, 'pointermove', at(30, 20));
    expect(documentIn(target)).not.toBe(shape);
    send(target, 'pointercancel', at(30, 20));
    drag(target, anchor, anchor);
    ok(target, { type: 'exitPathEdit' });
    expect(documentIn(target)).toBe(shape);

    enter(target);
    send(target, 'pointerdown', anchor);
    send(target, 'pointermove', at(30, 20));
    ok(target, { type: 'undo' });
    expect(documentIn(target)).toBe(shape);

    const [group] = ok(target, { type: 'groupNodes', ids: ['c'], kind: 'group' });
    for (const command of [
      { type: 'exitPathEdit' },
      { type: 'setSelection', ids: ['b'] },
      { type: 'setScope', id: group! },
    ] as const) {
      const [undo] = depths(target);
      enter(target);
      send(target, 'pointerdown', anchor);
      send(target, 'pointermove', at(30, 20));
      ok(target, command);
      send(target, 'pointerup', at(30, 20));
      expect(mode(target), command.type).toBeNull();
      expect(nodeIn(target, 'a').type, command.type).toBe('path');
      expect(depths(target)[0], command.type).toBeGreaterThan(undo!);
      while (depths(target)[0]! > undo!) ok(target, { type: 'undo' });
      expect(nodeIn(target, 'a').type).toBe('rectangle');
      ok(target, { type: 'setScope', id: null });
    }
  });

  it('opens the points once for a held Enter', () => {
    const target = scene();
    select(target, 'a');
    press(target, { key: 'Enter' });
    press(target, { key: 'Enter', repeat: true });
    expect(mode(target)).toBe('a');
  });

  it('gives way to crop, gradient and text edit mode with the shape back', () => {
    const target = editorOf([
      round('a', 0, [10, 10, 10, 10]),
      text('t', 'p1', box(300, 0, 10, 20), 'a'),
    ]);
    ok(target, { type: 'setImageFill', ids: ['a'], asset: makeAsset(1) });
    enter(target);
    ok(target, { type: 'enterImageCrop', id: 'a' });
    expect(nodeIn(target, 'a').type).toBe('rectangle');
    expect(target.getSnapshot()).toMatchObject({ imageCrop: { id: 'a' }, pathEdit: null });
    enter(target);
    expect(target.getSnapshot().imageCrop).toBeNull();
    ok(target, { type: 'enterTextEdit', id: 't' });
    expect(nodeIn(target, 'a').type).toBe('rectangle');
    expect(target.getSnapshot().textEdit?.id).toBe('t');
    const stop = (offset: number) => ({ offset, color: { r: offset, g: 0, b: 0, a: 1 } });
    ok(target, {
      type: 'setFill',
      ids: ['a'],
      index: 0,
      patch: {
        paint: {
          kind: 'linear',
          transform: [1, 0, 0, 1, 0, 0],
          stops: [stop(0), stop(1)],
          spread: 'pad',
        },
      },
    } as never);
    enter(target);
    ok(target, { type: 'enterGradientEdit', id: 'a', paint: { kind: 'fill', index: 0 } });
    expect(nodeIn(target, 'a').type).toBe('rectangle');
    expect(target.getSnapshot().gradientEdit?.id).toBe('a');
  });

  it('forgets on a load', () => {
    const target = scene();
    enter(target);
    const converted = documentIn(target);
    ok(target, { type: 'loadDocument', document: converted });
    expect(nodeIn(target, 'a').type).toBe('path');
    expect(depths(target)).toEqual([0, 0]);
  });
});

describe('V145-A05 double-click and Enter (P4)', () => {
  it('open the points of a rectangle and an ellipse, on a corner handle too', () => {
    const target = scene();
    send(target, 'doubleclick', at(50, 30));
    expect(mode(target)).toBe('a');
    press(target, { key: 'Escape' });
    select(target, 'b');
    press(target, { key: 'Enter' });
    expect(mode(target)).toBe('b');
    press(target, { key: 'Escape' });
    select(target, 'a');
    // Zoomed in, so that the box is large enough for the handles.
    ok(target, { type: 'setViewport', camera: { position: at(0, 0), zoom: 2 } });
    const [corner] = target.query({ type: 'cornerHandles' })!.points;
    drag(target, corner, corner);
    send(target, 'doubleclick', corner);
    expect(mode(target)).toBe('a');
  });

  it('leave a locked layer, an image fill and the scale tool as they were', () => {
    const target = scene();
    ok(target, { type: 'setLayerState', ids: ['a'], locked: true });
    select(target, 'a');
    press(target, { key: 'Enter' });
    send(target, 'doubleclick', at(50, 30));
    expect(mode(target)).toBeNull();
    ok(target, { type: 'setImageFill', ids: ['b'], asset: makeAsset(1) });
    send(target, 'doubleclick', at(250, 30));
    expect(target.getSnapshot()).toMatchObject({ imageCrop: { id: 'b' }, pathEdit: null });
    ok(target, { type: 'setTool', tool: 'scale' });
    send(target, 'doubleclick', at(450, 30));
    expect(mode(target)).toBeNull();
    expect(nodeIn(target, 'c').type).toBe('rectangle');
  });
});
