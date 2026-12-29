import type { Frame, Gradient, NodeV8 } from '@vector-studio/model';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type EditorOptions,
} from '@vector-studio/editor-core';
import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import { contextMenuItems } from '../../packages/ui/src/context-menu-model.js';
import { flipActions, keepsDirection } from '../../packages/ui/src/flip-model.js';
import { hasIcon } from '../../packages/ui/src/icons.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';

// V-53 (docs/plans/viz-v53-flip-contract.md): `flipNodes`, V53-A01 to A05. The failure order and
// the refusal in a gesture update are in m2-arrange.test.ts with the other arrange commands.

const red = { r: 1, g: 0, b: 0, a: 1 };
const none = { shift: false, alt: false, meta: false, ctrl: false };
const shift = { ...none, shift: true };

const editor = (options: Partial<EditorOptions> = {}): Editor =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout(), ...options });

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

const doc = (target: Editor) => target.getSnapshot().document;
const depth = (target: Editor) => target.getSnapshot().history.undoDepth;
const f = (x: number, y: number, width: number, height: number): Frame => ({ x, y, width, height });

function node<T extends NodeV8['type']>(target: Editor, id: string, type: T) {
  const found = doc(target).nodes[id]!;
  if (found.type !== type) throw new Error(`${id} is a ${found.type}`);
  return found as Extract<NodeV8, { type: T }>;
}
const frameOf = (target: Editor, id: string) => doc(target).nodes[id]!.frame;

function rect(target: Editor, frame: Frame, parent?: string): string {
  return ok(target, {
    type: 'createRectangle',
    frame,
    fill: red,
    stroke: null,
    ...(parent === undefined ? {} : { parent }),
  })[0]!;
}

function path(target: Editor, points: number[], curve = false, parent?: string): string {
  return ok(target, {
    type: 'createPath',
    verbs: curve ? ['move', 'cubic'] : ['move', 'line', 'line', 'close'],
    points,
    fill: red,
    ...(parent === undefined ? {} : { parent }),
  })[0]!;
}

const triangle = (target: Editor, x = 0, parent?: string) =>
  path(target, [x, 0, x + 10, 0, x + 10, 10], false, parent);

const flip = (target: Editor, ids: readonly string[], axis: 'horizontal' | 'vertical') =>
  ok(target, { type: 'flipNodes', ids, axis });

const rotate = (target: Editor, id: string, angle: number) =>
  ok(target, { type: 'rotateNodes', ids: [id], angle });

/** Every number of `actual` within 1e-9 of `expected`, and all else equal. */
function near(actual: unknown, expected: unknown) {
  if (typeof expected === 'number') expect(actual).toBeCloseTo(expected, 9);
  else if (typeof expected === 'object' && expected !== null) {
    expect(Object.keys(actual as object)).toEqual(Object.keys(expected));
    for (const [key, value] of Object.entries(expected)) {
      near((actual as Record<string, unknown>)[key], value);
    }
  } else expect(actual).toBe(expected);
}

const gradient: Gradient = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: red },
    { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
  ],
  spread: 'pad',
};
const fillOf = (target: Editor, id: string) =>
  node(target, id, 'rectangle').fills[0]!.paint as Gradient;

describe('V53-A01 and A02 the command and its placement', () => {
  it.each([
    ['horizontal', [1, 0, 0, 0, 0, 1]],
    ['vertical', [0, 1, 1, 1, 1, 0]],
  ] as const)('%s mirrors one path in its box, as one undo step', (axis, points) => {
    const target = editor();
    const id = triangle(target, 41.7);
    ok(target, { type: 'setSelection', ids: [id] });
    const before = doc(target);
    const steps = depth(target);
    expect(flip(target, [id], axis)).toEqual([]);
    expect(node(target, id, 'path').path.points).toEqual(points);
    // Exactly, although 41.7 rounds in the mirror formula.
    expect(frameOf(target, id)).toEqual(before.nodes[id]!.frame);
    expect(depth(target)).toBe(steps + 1);
    expect(target.getSnapshot().selection).toEqual([id]);
    ok(target, { type: 'undo' });
    expect(doc(target)).toEqual(before);
    flip(target, [id], axis);
    flip(target, [id], axis);
    expect(doc(target)).toEqual(before);
  });

  it('mirrors several nodes about the centre of their union', () => {
    const target = editor();
    const ids = [rect(target, f(0, 0, 20, 10)), rect(target, f(30, 40, 10, 10))];
    const before = doc(target);
    flip(target, ids, 'horizontal');
    expect(ids.map((id) => frameOf(target, id))).toEqual([f(20, 0, 20, 10), f(0, 40, 10, 10)]);
    flip(target, ids, 'horizontal');
    expect(doc(target)).toEqual(before);
    flip(target, ids, 'vertical');
    expect(ids.map((id) => frameOf(target, id))).toEqual([f(0, 40, 20, 10), f(30, 0, 10, 10)]);
  });

  it('turns the angle θ of a rotated node into −θ and keeps its frame', () => {
    for (const axis of ['horizontal', 'vertical'] as const) {
      const target = editor();
      const id = triangle(target);
      rotate(target, id, 0.5);
      const before = doc(target).nodes[id]!;
      flip(target, [id], axis);
      const after = node(target, id, 'path');
      expect(after.rotation).toBeCloseTo(-0.5, 12);
      expect(after.frame).toEqual(before.frame);
      expect(after.path.points).toEqual(
        axis === 'horizontal' ? [1, 0, 0, 0, 0, 1] : [0, 1, 1, 1, 1, 0],
      );
    }
  });

  it('mirrors in page space through rotated and different parents', () => {
    const target = editor();
    const inside = triangle(target, 20);
    const other = rect(target, f(60, 30, 10, 10));
    const [group] = ok(target, { type: 'groupNodes', ids: [inside, other], kind: 'group' });
    rotate(target, group!, 0.7);
    const free = triangle(target, 200);
    const boxes = () => [inside, free].map((id) => boundsOf(doc(target), [id])!);
    const [a, b] = boxes();
    const before = doc(target);
    flip(target, [inside, free], 'horizontal');
    const [left, right] = boxes();
    const low = Math.min(a!.x, b!.x);
    const high = Math.max(a!.x + a!.width, b!.x + b!.width);
    near([left!.x, left!.y], [low + high - a!.x - a!.width, a!.y]);
    near([right!.x, right!.y], [low + high - b!.x - b!.width, b!.y]);
    // The page angle 0.7 became −0.7 inside a parent at 0.7.
    expect(doc(target).nodes[inside]!.rotation).toBeCloseTo(-1.4, 9);
    flip(target, [inside, free], 'horizontal');
    near(doc(target).nodes, before.nodes);
  });

  it('turns a curve over inside its visible box, not inside its handles', () => {
    const target = editor();
    const id = path(target, [0, 0, 100, 0, 100, 10, 0, 30], true);
    const box = boundsOf(doc(target), [id])!;
    expect(box.width).toBeLessThan(frameOf(target, id).width);
    flip(target, [id], 'horizontal');
    near(boundsOf(doc(target), [id]), box);
    expect(frameOf(target, id).x).toBeLessThan(-20);
  });

  it('ignores a listed descendant of a listed node', () => {
    const target = editor();
    const child = triangle(target);
    const sibling = rect(target, f(30, 0, 10, 10));
    const [group] = ok(target, { type: 'groupNodes', ids: [child, sibling], kind: 'group' });
    flip(target, [child, group!], 'horizontal');
    expect(frameOf(target, group!)).toEqual(f(0, 0, 40, 10));
    expect(frameOf(target, child)).toEqual(f(30, 0, 10, 10));
    expect(node(target, child, 'path').path.points).toEqual([1, 0, 0, 0, 0, 1]);
  });

  it('flips a locked node', () => {
    const target = editor();
    const id = triangle(target);
    ok(target, { type: 'setLayerState', ids: [id], locked: true });
    flip(target, [id], 'horizontal');
    expect(node(target, id, 'path').path.points).toEqual([1, 0, 0, 0, 0, 1]);
  });
});

describe('V53-A03 content', () => {
  it('mirrors corner radii, gradients and lines', () => {
    const target = editor();
    const id = rect(target, f(0, 0, 40, 20));
    ok(target, { type: 'setNodeProps', id, props: { cornerRadii: [1, 2, 3, 4] } });
    ok(target, { type: 'setStyle', ids: [id], style: { fill: gradient } });
    flip(target, [id], 'horizontal');
    expect(node(target, id, 'rectangle').cornerRadii).toEqual([2, 1, 4, 3]);
    near(fillOf(target, id).transform, [-1, 0, 0, 1, 1, 0]);
    flip(target, [id], 'vertical');
    expect(node(target, id, 'rectangle').cornerRadii).toEqual([3, 4, 1, 2]);
    const [line] = ok(target, {
      type: 'createLine',
      start: { x: 0, y: 0 },
      end: { x: 10, y: 20 },
    });
    flip(target, [line!], 'horizontal');
    expect(node(target, line!, 'line').points).toEqual([1, 0, 0, 1]);
  });

  it('records no step when nothing changes: a solid rectangle, a straight line across', () => {
    const target = editor();
    const id = rect(target, f(41.7, 0.1, 33.3, 10));
    const [line] = ok(target, { type: 'createLine', start: { x: 0, y: 5 }, end: { x: 9, y: 5 } });
    const before = doc(target);
    const steps = depth(target);
    flip(target, [id], 'horizontal');
    flip(target, [id], 'vertical');
    flip(target, [line!], 'vertical');
    expect(doc(target)).toBe(before);
    expect(depth(target)).toBe(steps);
    flip(target, [line!], 'horizontal');
    expect(node(target, line!, 'line').points).toEqual([1, 0, 0, 0]);
  });

  it('detaches a gradient style, as an edit of the paint does', () => {
    const target = editor();
    const id = rect(target, f(0, 0, 10, 10));
    const [style] = ok(target, { type: 'createColorStyle', name: 'G', paint: gradient });
    // A flip across a straight line changes nothing, its stroke's style included.
    const [line] = ok(target, { type: 'createLine', start: { x: 0, y: 5 }, end: { x: 9, y: 5 } });
    ok(target, { type: 'bindProperty', ids: [line!], key: 'stroke', ref: { style: style! } });
    const before = doc(target);
    flip(target, [line!], 'vertical');
    expect(doc(target)).toBe(before);
    ok(target, { type: 'bindProperty', ids: [id], key: 'fill', ref: { style: style! } });
    expect(doc(target).nodes[id]!.bindings).toBeDefined();
    flip(target, [id], 'horizontal');
    expect(doc(target).nodes[id]!.bindings).toBeUndefined();
  });

  it('swaps the constraints of a flipped frame’s children', () => {
    const target = editor();
    const [frame] = ok(target, { type: 'createFrame', frame: f(0, 0, 100, 50) });
    const child = rect(target, f(5, 5, 10, 10), frame);
    flip(target, [frame!], 'horizontal');
    expect(frameOf(target, frame!)).toEqual(f(0, 0, 100, 50));
    expect(frameOf(target, child)).toEqual(f(85, 5, 10, 10));
    expect(doc(target).nodes[child]!.constraints).toEqual({ horizontal: 'end', vertical: 'start' });
  });

  it('mirrors a variant flipped itself, and only moves the variants of a flipped set', () => {
    const target = editor();
    const symbols = [0, 100].map((x) => {
      const shapes = [triangle(target, x), rect(target, f(x + 20, 0, 10, 10))];
      return ok(target, { type: 'createSymbol', ids: shapes })[0]!;
    });
    const [set] = ok(target, { type: 'combineAsVariants', ids: symbols });
    const inner = node(target, symbols[0]!, 'symbol').children[0]!;
    const at = frameOf(target, symbols[0]!);
    flip(target, [symbols[0]!], 'horizontal');
    expect(node(target, inner, 'path').path.points).toEqual([1, 0, 0, 0, 0, 1]);
    expect(frameOf(target, inner).x).toBe(20);
    expect(frameOf(target, symbols[0]!)).toEqual(at);
    const content = doc(target).nodes[inner];
    flip(target, [set!], 'horizontal');
    expect(doc(target).nodes[inner]).toEqual(content);
    expect(frameOf(target, symbols[0]!)).not.toEqual(at);
  });

  it('mirrors an image, a text and an instance in their boxes (V-67), and moves them', () => {
    const target = editor();
    const [picture] = ok(target, {
      type: 'insertImages',
      assets: [makeAsset(1, 64, 32)],
      at: { x: 0, y: 0 },
    });
    const [text] = ok(target, {
      type: 'createText',
      frame: f(50, 0, 40, 20),
      sizing: 'fixed',
      runs: [{ text: 'ab', family: 'Test', size: 10, color: red }],
    });
    const [symbol] = ok(target, { type: 'createSymbol', ids: [triangle(target, 200)] });
    const [instance] = ok(target, { type: 'createInstance', symbol: symbol! });
    for (const id of [picture!, text!, instance!]) {
      const before = doc(target);
      flip(target, [id], 'horizontal');
      expect(doc(target)).not.toEqual(before);
      expect(frameOf(target, id)).toEqual(before.nodes[id]!.frame);
      expect(keepsDirection(before, [id])).toBe(false);
      flip(target, [id], 'horizontal');
      expect(doc(target)).toEqual(before);
    }
    const marker = rect(target, f(400, 0, 10, 10));
    const { x, width } = frameOf(target, text!);
    const runs = node(target, text!, 'text').runs;
    flip(target, [text!, marker], 'horizontal');
    expect(frameOf(target, text!).x).toBe(410 + x - x - width);
    expect(node(target, text!, 'text')).toMatchObject({ runs, flipX: true });
  });

  describe('auto layout', () => {
    /** An auto-layout frame of a triangle, a rectangle and a group of two; and a free triangle. */
    function laidOut() {
      const target = editor();
      const [frame] = ok(target, { type: 'createFrame', frame: f(0, 0, 200, 50) });
      const a = triangle(target, 0, frame);
      const b = rect(target, f(20, 0, 10, 10), frame);
      const inside = [triangle(target, 40, frame), rect(target, f(70, 0, 10, 10), frame)];
      ok(target, { type: 'groupNodes', ids: inside, kind: 'group' });
      ok(target, { type: 'addAutoLayout', ids: [frame!] });
      return { target, frame: frame!, a, b, inside, free: triangle(target, 300) };
    }
    const flipped = [1, 0, 0, 0, 0, 1];

    it('keeps the order and mirrors the content of flipped children and of a flipped frame', () => {
      const { target, frame, a, b } = laidOut();
      const { children } = node(target, frame, 'frame');
      const at = [a, b].map((id) => frameOf(target, id));
      flip(target, [a, b], 'horizontal');
      expect(node(target, a, 'path').path.points).toEqual(flipped);
      expect([a, b].map((id) => frameOf(target, id))).toEqual(at);
      flip(target, [frame], 'horizontal');
      expect(node(target, a, 'path').path.points).toEqual([0, 0, 1, 0, 1, 1]);
      expect([a, b].map((id) => frameOf(target, id))).toEqual(at);
      expect(node(target, frame, 'frame').children).toEqual(children);
    });

    it('does not pull a free layer across when laid-out layers are selected with it', () => {
      const { target, a, inside, free } = laidOut();
      const before = doc(target);
      const at = [a, free].map((id) => frameOf(target, id));
      flip(target, [a, inside[0]!, free], 'horizontal');
      expect([a, free].map((id) => frameOf(target, id))).toEqual(at);
      for (const id of [a, inside[0]!, free]) {
        expect(node(target, id, 'path').path.points).toEqual(flipped);
      }
      flip(target, [a, inside[0]!, free], 'horizontal');
      near(doc(target).nodes, before.nodes);
      // Two layers of one laid-out group trade places inside it.
      const [x, y] = inside.map((id) => frameOf(target, id).x);
      flip(target, inside, 'horizontal');
      expect(inside.map((id) => frameOf(target, id).x)).toEqual([y, x]);
    });
  });
});

describe('V53-A04 shortcuts', () => {
  const press = (target: Editor, key: string, extra: object = {}) =>
    target.execute({
      type: 'input',
      event: { kind: 'keydown', key, modifiers: shift, ...extra },
    });
  const consumed = { ok: true, ids: [], consumed: true };
  const points = (target: Editor, id: string) => node(target, id, 'path').path.points;

  it('Shift+H and Shift+V flip the selection, also on a Korean layout, once per press', () => {
    const target = editor();
    const id = triangle(target);
    expect(press(target, 'H')).toEqual(consumed);
    expect(points(target, id)).toEqual([0, 0, 1, 0, 1, 1]);
    ok(target, { type: 'setSelection', ids: [id] });
    press(target, 'H');
    expect(points(target, id)).toEqual([1, 0, 0, 0, 0, 1]);
    expect(press(target, 'H', { repeat: true })).toEqual(consumed);
    expect(points(target, id)).toEqual([1, 0, 0, 0, 0, 1]);
    press(target, 'ㅗ', { code: 'KeyH' });
    expect(points(target, id)).toEqual([0, 0, 1, 0, 1, 1]);
    press(target, 'V');
    expect(points(target, id)).toEqual([0, 1, 1, 1, 1, 0]);
    expect(target.getSnapshot().tool).toBe('select');
  });

  it('flips the whole path in path editing and keeps the mode and the selected points', () => {
    const target = editor();
    const id = triangle(target);
    ok(target, { type: 'setSelection', ids: [id] });
    ok(target, { type: 'enterPathEdit', id });
    const pointer = { point: { x: 10, y: 0 }, modifiers: none };
    ok(target, { type: 'input', event: { kind: 'pointerdown', ...pointer } });
    ok(target, { type: 'input', event: { kind: 'pointerup', ...pointer } });
    const edit = target.getSnapshot().pathEdit;
    expect(edit!.anchors).toEqual([{ subpath: 0, anchor: 1 }]);
    press(target, 'H');
    expect(points(target, id)).toEqual([1, 0, 0, 0, 0, 1]);
    expect(target.getSnapshot().pathEdit).toMatchObject({ id, anchors: edit!.anchors });
  });

  it('does not flip in text editing', () => {
    const target = editor();
    const [id] = ok(target, {
      type: 'createText',
      frame: f(0, 0, 40, 20),
      runs: [{ text: 'ab', family: 'Test', size: 10, color: red }],
    });
    ok(target, { type: 'setSelection', ids: [id!] });
    rotate(target, id!, 0.5);
    ok(target, { type: 'enterTextEdit', id: id! });
    press(target, 'H');
    expect(doc(target).nodes[id!]!.rotation).toBeCloseTo(0.5, 12);
  });

  it('takes a host binding, and refuses one without an axis', () => {
    const target = editor({
      keymap: [
        { chord: 'Shift+H', action: null },
        { chord: 'Shift+M', action: 'flip', args: { axis: 'horizontal' } },
      ],
    });
    const id = triangle(target);
    ok(target, { type: 'setSelection', ids: [id] });
    press(target, 'H');
    expect(points(target, id)).toEqual([0, 0, 1, 0, 1, 1]);
    press(target, 'M');
    expect(points(target, id)).toEqual([1, 0, 0, 0, 0, 1]);
    expect(
      target.execute({ type: 'setKeymap', bindings: [{ chord: 'Shift+M', action: 'flip' }] }),
    ).toMatchObject({ ok: false, code: 'editor.invalid-keymap' });
  });
});

describe('V53-A05 controls', () => {
  it('shows two named buttons with their shortcuts beside the rotation field', () => {
    const target = editor();
    const ids = [triangle(target), rect(target, f(30, 0, 10, 10))];
    ok(target, { type: 'setSelection', ids });
    const html = renderToString(
      createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)),
    );
    for (const [id, title] of [
      ['flip-horizontal', 'Flip horizontal (Shift+H)'],
      ['flip-vertical', 'Flip vertical (Shift+V)'],
    ] as const) {
      const tag = new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`, 'u').exec(html)![0];
      expect(tag).toContain(`title="${title}"`);
      expect(tag).toContain(`aria-label="${title.slice(0, -10)}"`);
      expect(tag).not.toContain('disabled');
      expect(hasIcon(id)).toBe(true);
    }
    expect(html).not.toContain('flip-note');
    expect(flipActions(ids, []).map((action) => action.command)).toEqual([
      { type: 'flipNodes', ids, axis: 'horizontal' },
      { type: 'flipNodes', ids, axis: 'vertical' },
    ]);
  });

  it('puts both in the context menu after the reorder items', () => {
    const target = editor();
    const id = triangle(target);
    ok(target, { type: 'setSelection', ids: [id] });
    const menu = contextMenuItems({ snapshot: target.getSnapshot(), point: { x: 0, y: 0 } });
    const at = menu.findIndex((group) => group[0]!.testId === 'context-front');
    const group = menu[at + 1]!;
    expect(group.map(({ testId, label, shortcut }) => [testId, label, shortcut])).toEqual([
      ['context-flip-horizontal', 'Flip horizontal', 'Shift+H'],
      ['context-flip-vertical', 'Flip vertical', 'Shift+V'],
      // V-156 contract, V156-M1.
      ['context-rotate-right', 'Rotate 90° right', null],
      ['context-rotate-left', 'Rotate 90° left', null],
    ]);
    group[0]!.run!((command) => target.execute(command));
    expect(node(target, id, 'path').path.points).toEqual([1, 0, 0, 0, 0, 1]);
  });
});
