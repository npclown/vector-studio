import type { DocumentV8, Gradient, NodeV8, Stroke } from '@vector-studio/model';
import {
  createCounterIdSource,
  createEditor,
  starExtension,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { describe, expect, it } from 'vitest';
import { outlineContours } from '../../packages/editor-core/src/boolean-command.js';
import { invertRigid, localTransform, multiply } from '../../packages/editor-core/src/geometry.js';
import { ellipseOutline, rectangleOutline } from '../../packages/editor-core/src/projector.js';
import { windingAt } from '../../packages/editor-core/src/stroke-outline.js';
import { documentTree, spaceOf } from '../../packages/editor-core/src/tree.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { inStroke, subpaths, type P } from '../support/v75-stroke-oracle.js';

// V-75 (docs/plans/viz-v75-outline-simplify-contract.md), V75-A04: `outlineStrokes`.

const red = { r: 1, g: 0, b: 0, a: 1 };
const blue = { r: 0, g: 0, b: 1, a: 1 };
const stroke = (over: Partial<Stroke> = {}): Stroke => ({
  color: blue,
  width: 4,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
  ...over,
});
const gradient: Gradient = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: red },
    { offset: 1, color: blue },
  ],
  spread: 'pad',
};
const shadow = {
  kind: 'dropShadow',
  visible: true,
  color: red,
  offsetX: 4,
  offsetY: 6,
  radius: 3,
} as const;

let drawn = 0;
function editor(): Editor {
  drawn = 0;
  const ids = createCounterIdSource('n');
  return createEditor({
    ids: () => {
      drawn += 1;
      return ids();
    },
    textLayout: createFakeTextLayout(),
    extensions: [starExtension],
  });
}

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const doc = (target: Editor): DocumentV8 => target.getSnapshot().document;
const get = (target: Editor, id: string): NodeV8 => doc(target).nodes[id]!;
const kids = (node: NodeV8 | undefined): readonly string[] =>
  node !== undefined && 'children' in node ? node.children : [];
const page = (target: Editor) => doc(target).pages[0]!.children;
const box = (x = 10, y = 20, width = 100, height = 60) => ({ x, y, width, height });

function rect(target: Editor, over: Record<string, unknown> = {}): string {
  return ok(target, {
    type: 'createRectangle',
    frame: box(),
    fill: red,
    stroke: stroke(),
    ...over,
  })[0]!;
}
const outline = (target: Editor, ...ids: string[]) => ok(target, { type: 'outlineStrokes', ids });
const props = (target: Editor, id: string, value: Record<string, unknown>) =>
  ok(target, { type: 'setNodeProps', id, props: value } as unknown as Command);

function pathOf(node: NodeV8) {
  if (node.type !== 'path') throw new Error(node.type);
  return node;
}

/** Whether the page point `p` is in the fill of the path `id`. */
function filled(target: Editor, id: string, p: P): boolean {
  const node = pathOf(get(target, id));
  const { matrix } = spaceOf(documentTree(doc(target)), node.parent);
  const { width, height } = node.frame;
  const local = multiply(localTransform(node.frame, node.rotation), [width, 0, 0, height, 0, 0]);
  return windingAt(outlineContours(node.path, multiply(matrix, local)), p) !== 0;
}

/** Whether the page point `p` is in the stroke of the shape `id` of `document` (the oracle). */
function stroked(document: DocumentV8, id: string, p: P): boolean {
  const node = document.nodes[id]!;
  if (!('stroke' in node) || node.stroke === null) throw new Error('no stroke');
  const { matrix } = spaceOf(documentTree(document), node.parent);
  const [a, b, c, d, e, f] = invertRigid(
    multiply(matrix, localTransform(node.frame, node.rotation)),
  );
  const { width, height } = node.frame;
  const geometry =
    node.type === 'ellipse'
      ? ellipseOutline(width, height)
      : node.type === 'rectangle'
        ? rectangleOutline(width, height, node.cornerRadii)
        : null;
  if (geometry === null) throw new Error(node.type);
  const local = { x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f };
  const { align, width: w } = node.stroke;
  const drawn = { ...node.stroke, width: align === undefined ? w : 2 * w };
  if (!inStroke(local, subpaths(geometry.verbs, geometry.points), drawn, [])) return false;
  if (align === undefined) return true;
  const inShape = windingAt(outlineContours(geometry, [1, 0, 0, 1, 0, 0]), local) !== 0;
  return inShape === (align === 'inside');
}

/** Points where the stroke of `id` in `before` and the outline `path` disagree by over 0.1. */
function strays(before: DocumentV8, id: string, target: Editor, path: string): number {
  let count = 0;
  for (let i = 0; i < 60; i += 1) {
    for (let j = 0; j < 60; j += 1) {
      const p = { x: -60 + i * 4.37, y: -60 + j * 4.21 };
      const now = filled(target, path, p);
      if (now === stroked(before, id, p)) continue;
      const beside = Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4).some(
        (a) =>
          stroked(before, id, { x: p.x + 0.1 * Math.cos(a), y: p.y + 0.1 * Math.sin(a) }) === now,
      );
      if (!beside) count += 1;
    }
  }
  return count;
}

describe('V75-A04: checks', () => {
  it('fail in the contract order and draw no ID', () => {
    const target = editor();
    const bare = rect(target, { stroke: null });
    const before = doc(target);
    const count = drawn;
    const run = (ids: unknown) => target.execute({ type: 'outlineStrokes', ids } as Command);
    const invalid = { ok: false, code: 'editor.invalid-command', path: '/ids' };
    for (const ids of [undefined, 'a', [], [bare, bare], [1]]) expect(run(ids)).toEqual(invalid);
    expect(run([bare, 'gone'])).toEqual({ ok: false, code: 'editor.unknown-node' });
    expect(run([bare])).toEqual({ ok: false, code: 'editor.no-stroke' });
    expect(doc(target)).toBe(before);
    expect(drawn).toBe(count);
  });

  it('skip strokes that cover nothing, borders and mask sources', () => {
    const target = editor();
    const flat = rect(target, { frame: box(0, 0, 40, 0) });
    const thin = rect(target, { stroke: stroke({ width: 0 }) });
    const frame = ok(target, { type: 'createFrame', frame: box(), stroke: stroke() })[0]!;
    const source = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 50, 0, 50, 50],
      stroke: stroke(),
    })[0]!;
    const above = rect(target);
    const mask = ok(target, {
      type: 'groupNodes',
      ids: [source, above],
      kind: 'maskGroup',
    })[0]!;
    for (const id of [flat, thin, frame, source]) {
      const result = target.execute({ type: 'outlineStrokes', ids: [id] });
      expect(result).toEqual({ ok: false, code: 'editor.no-stroke' });
    }
    const sourceNode = get(target, source);
    expect(outline(target, mask)).toEqual([mask]);
    expect(get(target, source)).toBe(sourceNode);
    expect(get(target, kids(get(target, mask))[1]!).type).toBe('group');
  });

  it('report a stroke with too many dashes and change nothing', () => {
    const target = editor();
    const id = rect(target, {
      frame: box(0, 0, 9000, 10),
      stroke: stroke({ dash: { pattern: [1, 1], phase: 0 } }),
    });
    const before = doc(target);
    expect(target.execute({ type: 'outlineStrokes', ids: [id] })).toEqual({
      ok: false,
      code: 'editor.outline-too-large',
      path: `/nodes/${id}`,
    });
    expect(doc(target)).toBe(before);
  });
});

describe('V75-A04: limits', () => {
  it(
    'refuses more than 65,536 segments over all layers, and draws no ID',
    { timeout: 60_000 },
    () => {
      const target = editor();
      const dashed = () =>
        ok(target, {
          type: 'createLine',
          start: { x: 0, y: 0 },
          end: { x: 8190, y: 0 },
          stroke: stroke({ cap: 'butt', width: 0.5, dash: { pattern: [1, 1], phase: 0 } }),
        })[0]!;
      // Each has 4,095 dashes of four sides.
      const ids = [dashed(), dashed(), dashed(), dashed(), dashed()];
      const before = doc(target);
      const count = drawn;
      expect(target.execute({ type: 'outlineStrokes', ids })).toEqual({
        ok: false,
        code: 'editor.outline-too-large',
        path: `/nodes/${ids[4]!}`,
      });
      expect(doc(target)).toBe(before);
      expect(drawn).toBe(count);
      expect(target.execute({ type: 'outlineStrokes', ids: ids.slice(0, 4) }).ok).toBe(true);
    },
  );

  it('refuses a group past the tree depth, and draws no ID', { timeout: 60_000 }, () => {
    const target = editor();
    const id = rect(target);
    // Grouped once more each time until the document takes no deeper tree.
    let top = id;
    for (;;) {
      const result = target.execute({ type: 'groupNodes', ids: [top], kind: 'group' });
      if (!result.ok) break;
      top = result.ids[0]!;
    }
    const before = doc(target);
    const count = drawn;
    const steps = target.getSnapshot().history.undoDepth;
    expect(target.execute({ type: 'outlineStrokes', ids: [id] })).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
    });
    expect(doc(target)).toBe(before);
    expect(drawn).toBe(count);
    expect(target.getSnapshot().history.undoDepth).toBe(steps);
  });
});

describe('V75-A04: a shape without a drawing fill (O4)', () => {
  it('becomes one path in its place that covers its stroke', () => {
    const target = editor();
    const below = rect(target);
    const id = rect(target, { fill: null, name: 'Ring', frame: box(10, 20, 90, 40) });
    const above = rect(target);
    ok(target, { type: 'rotateNodes', ids: [id], angle: 0.4 });
    props(target, id, { opacity: 0.5 });
    ok(target, { type: 'setLayerState', ids: [id], locked: true, visible: false });
    ok(target, { type: 'setSelection', ids: [id] });
    const before = doc(target);
    const depth = target.getSnapshot().history.undoDepth;
    const [path] = outline(target, id);
    expect(page(target)).toEqual([below, path, above]);
    const node = pathOf(get(target, path!));
    expect(node).toMatchObject({
      name: 'Ring',
      rotation: before.nodes[id]!.rotation,
      constraints: before.nodes[id]!.constraints,
      opacity: 0.5,
      visible: false,
      locked: true,
      blendMode: 'normal',
      stroke: null,
      fills: [{ paint: blue, visible: true, opacity: 1, blendMode: 'normal' }],
    });
    expect(node.path.fillRule).toBe('nonzero');
    expect(strays(before, id, target, path!)).toBe(0);
    expect(target.getSnapshot().selection).toEqual([path]);
    expect(target.getSnapshot().history.undoDepth).toBe(depth + 1);
    const after = doc(target);
    ok(target, { type: 'undo' });
    expect(doc(target)).toEqual(before);
    expect(target.getSnapshot().selection).toEqual([id]);
    ok(target, { type: 'redo' });
    expect(doc(target)).toEqual(after);
    expect(target.getSnapshot().selection).toEqual([path]);
  });

  it('covers a stroke inside or outside the edge (V-71)', () => {
    for (const align of ['inside', 'outside'] as const) {
      const target = editor();
      const id = rect(target, { fill: null, stroke: stroke({ width: 12, align }) });
      ok(target, { type: 'rotateNodes', ids: [id], angle: 0.4 });
      const before = doc(target);
      const [path] = outline(target, id);
      expect(strays(before, id, target, path!), align).toBe(0);
    }
  });

  it('takes the position of closed paths and stars, and draws an open path centred (V-71)', () => {
    const target = editor();
    const wide = stroke({ align: 'outside' });
    const points = [0, 0, 100, 0, 100, 50, 0, 50];
    const path = (closed: boolean) =>
      ok(target, {
        type: 'createPath',
        verbs: ['move', 'line', 'line', 'line', ...(closed ? (['close'] as const) : [])],
        points,
        fill: null,
        stroke: wide,
      })[0]!;
    const star = (align?: 'inside') =>
      ok(target, {
        type: 'createCustomNode',
        customType: 'ext.star',
        frame: box(200, 0, 80, 80),
        fill: null,
        stroke: stroke({ width: 8, ...(align === undefined ? {} : { align }) }),
      })[0]!;
    const ids = outline(target, path(true), path(false), star('inside'), star());
    const frames = ids.map((id) => get(target, id).frame);
    expect(frames[0]).toEqual({ x: -4, y: -4, width: 108, height: 58 });
    expect(frames[1]).toEqual({ x: 0, y: -2, width: 102, height: 54 });
    expect(frames[2]!.width).toBeLessThanOrEqual(80);
    expect(frames[3]!.width).toBeGreaterThan(80);
  });

  it('takes paths, arrows and stars', () => {
    const target = editor();
    const path = ok(target, {
      type: 'createPath',
      verbs: ['move', 'cubic'],
      points: [0, 0, 40, 0, 60, 80, 100, 80],
      fill: null,
      stroke: stroke({ cap: 'round', dash: { pattern: [8, 6], phase: 0 } }),
    })[0]!;
    const arrow = ok(target, {
      type: 'createLine',
      start: { x: 0, y: 0 },
      end: { x: 100, y: 0 },
      stroke: stroke(),
      endArrow: 'triangle',
    })[0]!;
    const star = ok(target, {
      type: 'createCustomNode',
      customType: 'ext.star',
      frame: box(200, 0, 80, 80),
      fill: null,
      stroke: stroke(),
    })[0]!;
    const [a, b, c] = outline(target, path, arrow, star);
    expect(pathOf(get(target, a!)).path.verbs.filter((v) => v === 'move').length).toBeGreaterThan(
      5,
    );
    // The triangle is 4 widths long and 4 wide, its tip at the end.
    expect(get(target, b!).frame).toEqual({ x: 0, y: -8, width: 100, height: 16 });
    expect(pathOf(get(target, c!)).path.verbs.filter((v) => v === 'move')).toHaveLength(2);
  });

  it('keeps every pixel of a gradient, also on a flat line', () => {
    const target = editor();
    const line = ok(target, {
      type: 'createLine',
      start: { x: 10, y: 30 },
      end: { x: 110, y: 30 },
      stroke: stroke({ color: { ...gradient, transform: [0.5, 0, 0, 1, 0.25, 0] }, width: 10 }),
    })[0]!;
    const [path] = outline(target, line);
    const node = pathOf(get(target, path!));
    expect(node.frame).toEqual({ x: 10, y: 25, width: 100, height: 10 });
    const paint = node.fills[0]!.paint as Gradient;
    // Offset 0 at x = 35 and offset 1 at x = 85, as before.
    const [a, , , , e] = paint.transform;
    expect(node.frame.x + node.frame.width * e).toBeCloseTo(35, 9);
    expect(node.frame.x + node.frame.width * (a + e)).toBeCloseTo(85, 9);
  });

  it('treats fills that do not draw as none', () => {
    const target = editor();
    const id = rect(target);
    ok(target, { type: 'setFill', ids: [id], index: 0, patch: { visible: false } });
    const [path] = outline(target, id);
    expect(pathOf(get(target, path!)).fills).toHaveLength(1);
    expect(doc(target).nodes[id]).toBeUndefined();
  });
});

describe('V75-A04: a shape with a drawing fill (O5)', () => {
  it('becomes a group of the shape and its outline', () => {
    const target = editor();
    const id = rect(target, { name: 'Card' });
    ok(target, { type: 'rotateNodes', ids: [id], angle: -0.7 });
    ok(target, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
    props(target, id, { opacity: 0.5 });
    ok(target, { type: 'setLayerState', ids: [id], locked: true });
    const before = doc(target);
    const old = before.nodes[id]!;
    const [group] = outline(target, id);
    const node = get(target, group!);
    expect(node).toMatchObject({
      type: 'group',
      name: 'Card',
      opacity: 0.5,
      locked: true,
      visible: true,
      blendMode: 'passThrough',
      effects: old.effects,
      constraints: old.constraints,
    });
    expect(node.rotation).toBe(old.rotation);
    const [shape, path] = kids(node);
    expect(shape).toBe(id);
    expect(get(target, id)).toMatchObject({
      type: 'rectangle',
      name: 'Card',
      parent: group,
      rotation: 0,
      opacity: 1,
      effects: [],
      stroke: null,
      fills: (old as { fills: unknown }).fills,
      frame: { x: 2, y: 2, width: 100, height: 60 },
    });
    expect('locked' in get(target, id)).toBe(false);
    expect(get(target, path!)).toMatchObject({ name: 'Card stroke', rotation: 0, opacity: 1 });
    expect(strays(before, id, target, path!)).toBe(0);
    // The shape has not moved on the page.
    const place = (document: DocumentV8) => {
      const it = document.nodes[id]!;
      const { matrix } = spaceOf(documentTree(document), it.parent);
      return multiply(matrix, localTransform(it.frame, it.rotation));
    };
    place(doc(target)).forEach((v, i) => expect(v).toBeCloseTo(place(before)[i]!, 9));
  });

  it('keeps a blend mode of its own and works at any depth', { timeout: 60_000 }, () => {
    const target = editor();
    const id = ok(target, {
      type: 'createEllipse',
      frame: box(),
      fill: red,
      stroke: stroke({ width: 9 }),
    })[0]!;
    ok(target, { type: 'setStyle', ids: [id], style: { blendMode: 'multiply' } });
    const inner = ok(target, { type: 'groupNodes', ids: [id], kind: 'group' })[0]!;
    ok(target, { type: 'rotateNodes', ids: [inner], angle: 1.1 });
    const outer = ok(target, { type: 'groupNodes', ids: [inner], kind: 'group' })[0]!;
    ok(target, { type: 'rotateNodes', ids: [outer], angle: 0.3 });
    const before = doc(target);
    // A listed descendant of a listed node is ignored (O1, O6).
    expect(outline(target, id, outer)).toEqual([outer]);
    const group = get(target, kids(get(target, inner))[0]!);
    expect(group).toMatchObject({ type: 'group', blendMode: 'multiply' });
    expect(get(target, id)).toMatchObject({ blendMode: 'normal' });
    expect(strays(before, id, target, kids(group)[1]!)).toBe(0);
    expect(target.getSnapshot().selection).toEqual([outer]);
  });

  it('draws IDs target by target in paint order, the group first', () => {
    const target = editor();
    const a = rect(target);
    const b = rect(target, { fill: null });
    const start = drawn;
    const ids = outline(target, b, a);
    expect(drawn - start).toBe(3);
    const number = (id: string) => Number(id.replace(/\D/gu, ''));
    const [path, group] = ids;
    expect(number(group!)).toBe(number(kids(get(target, group!))[1]!) - 1);
    expect(number(path!)).toBe(number(group!) + 2);
  });
});

describe('V75-A04: bindings (O5b)', () => {
  function bound(target: Editor, fill: boolean) {
    const id = rect(target, fill ? {} : { fill: null });
    const style = ok(target, { type: 'createColorStyle', name: 'Ink', paint: blue })[0]!;
    const paint = ok(target, { type: 'createColorStyle', name: 'Body', paint: red })[0]!;
    const number = (name: string, value: number) =>
      ok(target, { type: 'createVariable', name, kind: 'number', value })[0]!;
    const refs = {
      stroke: { style },
      opacity: { variable: number('o', 0.5) },
      strokeWidth: { variable: number('w', 4) },
      cornerRadius: { variable: number('r', 8) },
      ...(fill ? { fill: { style: paint } } : {}),
    };
    for (const [key, ref] of Object.entries(refs)) {
      ok(target, { type: 'bindProperty', ids: [id], key, ref } as Command);
    }
    return { id, refs };
  }

  it('move with what they bind', () => {
    const target = editor();
    const { id, refs } = bound(target, true);
    const [group] = outline(target, id);
    const [shape, path] = kids(get(target, group!));
    expect(get(target, group!).bindings).toEqual({ opacity: refs.opacity });
    expect(get(target, shape!).bindings).toEqual({
      fill: refs.fill,
      cornerRadius: refs.cornerRadius,
    });
    expect(get(target, path!).bindings).toEqual({ fill: refs.stroke });
  });

  it('move to the one path of a shape without a fill', () => {
    const target = editor();
    const { id, refs } = bound(target, false);
    const [path] = outline(target, id);
    expect(get(target, path!).bindings).toEqual({ fill: refs.stroke, opacity: refs.opacity });
  });
});

describe('V75-A04: instances (O7)', () => {
  const effects = [shadow];
  const all = {
    fills: [{ paint: blue, visible: true, opacity: 1, blendMode: 'normal' as const }],
    stroke: stroke({ color: red, width: 7 }),
    opacity: 0.25,
    visible: false,
    effects,
  };
  function build(target: Editor, over: Record<string, unknown> = {}) {
    const id = rect(target, over);
    const symbol = ok(target, { type: 'createSymbol', ids: [id] })[0]!;
    const instance = () => ok(target, { type: 'createInstance', symbol })[0]!;
    return { id, symbol, one: instance(), two: instance() };
  }
  const override = (target: Editor, id: string, node: string, value: unknown) =>
    ok(target, { type: 'setInstanceOverride', id, node, props: value } as Command);
  const overrides = (target: Editor, id: string) => {
    const node = get(target, id);
    return node.type === 'instance' ? node.overrides : null;
  };

  it('keep the look of a layer with a fill', () => {
    const target = editor();
    const { id, symbol, one, two } = build(target);
    override(target, one, id, all);
    override(target, two, id, { stroke: null });
    expect(outline(target, symbol)).toEqual([symbol]);
    const group = kids(get(target, symbol))[0]!;
    const path = kids(get(target, group))[1]!;
    expect(overrides(target, one)).toEqual({
      [group]: { opacity: 0.25, visible: false, effects },
      [id]: { fills: all.fills },
      [path]: { fills: [{ paint: red, visible: true, opacity: 1, blendMode: 'normal' }] },
    });
    expect(overrides(target, two)).toEqual({ [path]: { fills: [] } });
  });

  it('keep the look of a layer without one', () => {
    const target = editor();
    const { id, symbol, one, two } = build(target, { fill: null });
    override(target, one, id, all);
    override(target, two, id, { fills: all.fills });
    outline(target, symbol);
    const path = kids(get(target, symbol))[0]!;
    expect(overrides(target, one)).toEqual({
      [path]: {
        opacity: 0.25,
        visible: false,
        effects,
        fills: [{ paint: red, visible: true, opacity: 1, blendMode: 'normal' }],
      },
    });
    expect(overrides(target, two)).toBeUndefined();
  });
});

it('V75-A04: a rotated shape in an instance of another size still expands', () => {
  const target = editor();
  const id = rect(target);
  ok(target, { type: 'rotateNodes', ids: [id], angle: 0.5 });
  const symbol = ok(target, { type: 'createSymbol', ids: [id] })[0]!;
  const instance = ok(target, { type: 'createInstance', symbol, frame: box(300, 0, 260, 90) })[0]!;
  outline(target, id);
  expect(get(target, instance)).toMatchObject({ symbol, frame: { width: 260, height: 90 } });
  // Detaching shows what the instance draws: the group with both layers.
  ok(target, { type: 'detachInstances', ids: [instance] });
  const group = get(target, kids(get(target, instance))[0]!);
  expect(kids(group).map((child) => get(target, child).type)).toEqual(['rectangle', 'path']);
});

describe('V75-A04: auto layout (O8)', () => {
  it('keeps the order and makes room for the stroke', () => {
    const target = editor();
    const frame = ok(target, { type: 'createFrame', frame: box(0, 0, 400, 100) })[0]!;
    const make = (x: number, over = {}) =>
      rect(target, { parent: frame, frame: box(x, 10, 40, 40), ...over });
    const a = make(10);
    const hidden = make(60);
    const b = make(110, { fill: null });
    const c = make(160, { stroke: null });
    ok(target, { type: 'addAutoLayout', ids: [frame] });
    ok(target, { type: 'setLayerState', ids: [hidden], visible: false });
    const layout = (get(target, frame) as { autoLayout?: { gap: number } }).autoLayout!;
    const [group, path] = outline(target, a, b);
    expect(kids(get(target, frame))).toEqual([group, hidden, path, c]);
    const at = (id: string) => get(target, id).frame;
    expect(at(group!).width).toBe(44);
    expect(at(path!).x).toBeCloseTo(at(group!).x + 44 + layout.gap, 9);
    expect(at(c).x).toBeCloseTo(at(path!).x + 44 + layout.gap, 9);
  });

  it('gives the converted layer a fixed size', () => {
    const target = editor();
    const frame = ok(target, { type: 'createFrame', frame: box(0, 0, 400, 100) })[0]!;
    const id = rect(target, { parent: frame });
    ok(target, { type: 'addAutoLayout', ids: [frame] });
    ok(target, { type: 'setLayout', ids: [id], layoutSizing: { horizontal: 'fill' } });
    const [group] = outline(target, id);
    expect('layoutSizing' in get(target, group!)).toBe(false);
    expect('layoutSizing' in get(target, id)).toBe(false);
  });

  it('drops the size limits, which would squeeze the outline', () => {
    const target = editor();
    const frame = ok(target, { type: 'createFrame', frame: box(0, 0, 400, 100) })[0]!;
    const both = rect(target, { parent: frame, frame: box(0, 0, 40, 40) });
    const only = rect(target, { parent: frame, frame: box(50, 0, 40, 40), fill: null });
    ok(target, { type: 'addAutoLayout', ids: [frame] });
    ok(target, { type: 'setLayout', ids: [both, only], layoutLimits: { maxWidth: 40 } });
    const made = outline(target, both, only);
    for (const id of [...made, both]) expect('layoutLimits' in get(target, id)).toBe(false);
    expect(made.map((id) => get(target, id).frame.width)).toEqual([44, 44]);
  });

  it('keeps an absolute child absolute and leaves its siblings', () => {
    const target = editor();
    const frame = ok(target, { type: 'createFrame', frame: box(0, 0, 400, 100) })[0]!;
    const both = rect(target, { parent: frame });
    const only = rect(target, { parent: frame, fill: null });
    const other = rect(target, { parent: frame, stroke: null });
    ok(target, { type: 'addAutoLayout', ids: [frame] });
    ok(target, { type: 'setLayout', ids: [both, only], layoutPosition: 'absolute' });
    const before = get(target, other).frame;
    const [group, path] = outline(target, both, only);
    expect(get(target, group!).layoutPosition).toBe('absolute');
    expect(get(target, path!).layoutPosition).toBe('absolute');
    for (const id of kids(get(target, group!))) {
      expect('layoutPosition' in get(target, id)).toBe(false);
    }
    expect(get(target, other).frame).toEqual(before);
  });
});

it('V75-O6: works on a page that is not active, without selecting there', () => {
  const target = editor();
  const id = rect(target);
  const other = ok(target, { type: 'addPage' })[0]!;
  ok(target, { type: 'setActivePage', id: other });
  expect(outline(target, id)).toHaveLength(1);
  expect(target.getSnapshot().selection).toEqual([]);
});
