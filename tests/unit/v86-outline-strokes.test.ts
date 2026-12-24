import {
  createCounterIdSource,
  createEditor,
  starExtension,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import type { Fill, Gradient, NodeOverride, NodeV8, Stroke } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { outlineContours } from '../../packages/editor-core/src/boolean-command.js';
import { localTransform, multiply } from '../../packages/editor-core/src/geometry.js';
import { windingAt } from '../../packages/editor-core/src/stroke-outline.js';
import { documentTree, spaceOf } from '../../packages/editor-core/src/tree.js';

// V-86 contract (docs/plans/viz-v86-multiple-strokes-contract.md), V86-A05: `outlineStrokes` of
// layers with several strokes (E5).

const RED = { r: 1, g: 0, b: 0, a: 1 };
const GREEN = { r: 0, g: 1, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const S = (color: Stroke['color'], width: number, extra: Partial<Stroke> = {}): Stroke => ({
  color,
  width,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
  ...extra,
});
const LINEAR: Gradient = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: BLUE },
  ],
  spread: 'pad',
};
const BOX = { x: 10, y: 20, width: 100, height: 60 };
const fill = (paint: Fill['paint']): Fill => ({
  paint,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
});

const editor = () => createEditor({ ids: createCounterIdSource('n'), extensions: [starExtension] });
function ok(target: Editor, command: Command): string {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids[0] ?? '';
}
const doc = (target: Editor) => target.getSnapshot().document;
const get = (target: Editor, id: string): NodeV8 => doc(target).nodes[id]!;
const kids = (target: Editor, id: string) => {
  const node = get(target, id);
  return 'children' in node ? node.children : [];
};
const names = (target: Editor, id: string) =>
  kids(target, id).map((child) => get(target, child).name);
const fillsOf = (target: Editor, id: string) => {
  const node = get(target, id);
  return 'fills' in node ? node.fills : null;
};
function rect(target: Editor, strokes: readonly Stroke[], paint: typeof RED | null = RED) {
  const id = ok(target, { type: 'createRectangle', frame: BOX, fill: paint, name: 'box' });
  ok(target, { type: 'setStyle', ids: [id], style: { strokes } });
  return id;
}
const outline = (target: Editor, id: string) => ok(target, { type: 'outlineStrokes', ids: [id] });

/** Whether the page point `(x, y)` is in the fill of the path `id`. */
function filled(target: Editor, id: string, x: number, y: number): boolean {
  const node = get(target, id);
  if (node.type !== 'path') throw new Error(node.type);
  const { matrix } = spaceOf(documentTree(doc(target)), node.parent);
  const { width, height } = node.frame;
  const local = multiply(localTransform(node.frame, node.rotation), [width, 0, 0, height, 0, 0]);
  return windingAt(outlineContours(node.path, multiply(matrix, local)), { x, y }) !== 0;
}

describe('V86-A05 the outlines', () => {
  it('make a group of the shape and one path per stroke, in paint order', () => {
    const target = editor();
    const id = rect(target, [S(GREEN, 20), S(BLUE, 6, { align: 'inside' }), S(RED, 2)]);
    const page = doc(target).pages[0]!.children.length;
    const group = outline(target, id);
    expect(doc(target).pages[0]!.children).toHaveLength(page);
    expect(get(target, group)).toMatchObject({ type: 'group', name: 'box' });
    expect(names(target, group)).toEqual(['box', 'box stroke', 'box stroke 2', 'box stroke 3']);
    const [shape, ...paths] = kids(target, group);
    expect(shape).toBe(id);
    expect(get(target, id)).toMatchObject({ stroke: null });
    expect(Object.hasOwn(get(target, id), 'moreStrokes')).toBe(false);
    expect(paths.map((path) => fillsOf(target, path))).toEqual([
      [fill(GREEN)],
      [fill(BLUE)],
      [fill(RED)],
    ]);
    // Across the left edge, at x = 10.
    const covers = (path: string) => [1, 5, 10.5, 15, 19].map((x) => filled(target, path, x, 50));
    expect(covers(paths[0]!)).toEqual([true, true, true, true, true]);
    expect(covers(paths[1]!)).toEqual([false, false, true, true, false]);
    expect(covers(paths[2]!)).toEqual([false, false, true, false, false]);
    ok(target, { type: 'undo' });
    expect(get(target, id)).toMatchObject({ type: 'rectangle', stroke: { width: 20 } });
  });

  it('make a group without the shape when no fill draws, and for a line and a star', () => {
    const list = [S(GREEN, 20), S(BLUE, 6)];
    const target = editor();
    const bare = rect(target, list, null);
    const line = ok(target, {
      type: 'createLine',
      start: { x: 0, y: 0 },
      end: { x: 100, y: 0 },
      endArrow: 'triangle',
    });
    const star = ok(target, {
      type: 'createCustomNode',
      customType: 'ext.star',
      frame: BOX,
      fill: null,
    });
    ok(target, { type: 'setStyle', ids: [line, star], style: { strokes: list } });
    for (const id of [bare, line, star]) {
      const { name, frame } = get(target, id);
      const group = outline(target, id);
      expect(names(target, group)).toEqual([`${name} stroke`, `${name} stroke 2`]);
      expect(doc(target).nodes[id]).toBeUndefined();
      if (id === bare) {
        expect(get(target, group).frame).toEqual({ x: 0, y: 10, width: 120, height: 80 });
        expect(frame).toEqual(BOX);
      }
    }
  });

  it('pass over strokes that cover nothing, and one outline replaces the layer', () => {
    const target = editor();
    const id = rect(target, [S(GREEN, 0), S(BLUE, 6)], null);
    const path = outline(target, id);
    expect(get(target, path)).toMatchObject({ type: 'path', name: 'box', fills: [fill(BLUE)] });
    const none = rect(target, [S(GREEN, 0), S(BLUE, 0)]);
    expect(target.execute({ type: 'outlineStrokes', ids: [none] })).toMatchObject({
      ok: false,
      code: 'editor.no-stroke',
    });
  });

  it('give the colour binding to the outline of the bottom stroke only', () => {
    const target = editor();
    const bind = (id: string) => {
      const style = ok(target, { type: 'createColorStyle', name: `ink ${id}`, paint: GREEN });
      ok(target, { type: 'bindProperty', ids: [id], key: 'stroke', ref: { style } });
      return { fill: { style } };
    };
    const twins = rect(target, [S(GREEN, 20), S(GREEN, 6)]);
    const ref = bind(twins);
    const [, first, second] = kids(target, outline(target, twins));
    expect(get(target, first!).bindings).toEqual(ref);
    expect(get(target, second!).bindings).toBeUndefined();
    // The bottom stroke draws nothing, so its style goes with it.
    const thin = rect(target, [S(GREEN, 0), S(GREEN, 6)], null);
    bind(thin);
    expect(get(target, outline(target, thin)).bindings).toBeUndefined();
  });
});

describe('V86-A05 moved overrides', () => {
  /** The fills each outline of `source` gets from an instance's `props`, bottom first. */
  function moved(source: readonly Stroke[], props: NodeOverride) {
    const target = editor();
    const id = rect(target, source);
    const symbol = ok(target, { type: 'createSymbol', ids: [id] });
    const instance = ok(target, { type: 'createInstance', symbol });
    ok(target, { type: 'setInstanceOverride', id: instance, node: id, props });
    ok(target, { type: 'outlineStrokes', ids: [symbol] });
    const node = get(target, instance);
    const held = node.type === 'instance' ? (node.overrides ?? {}) : {};
    const [group] = kids(target, symbol);
    const [, ...paths] = kids(target, group!);
    expect(Object.keys(held).every((key) => paths.includes(key))).toBe(true);
    return paths.map((path) => held[path]?.fills);
  }
  const SOURCE = [S(GREEN, 20), S(BLUE, 6), S(RED, 2)];

  it('hide the outlines of strokes the instance does not draw', () => {
    expect(moved(SOURCE, { stroke: null })).toEqual([[], [], []]);
    expect(moved(SOURCE, { moreStrokes: [SOURCE[1]!] })).toEqual([undefined, undefined, []]);
    expect(moved(SOURCE, { moreStrokes: [] })).toEqual([undefined, [], []]);
    expect(moved(SOURCE, { moreStrokes: [S(BLUE, 0), SOURCE[2]!] })).toEqual([
      undefined,
      [],
      undefined,
    ]);
  });

  it('recolour each outline, and keep to the strokes of the source', () => {
    expect(moved(SOURCE, { stroke: S(RED, 20) })).toEqual([[fill(RED)], undefined, undefined]);
    const longer = [SOURCE[1]!, S(GREEN, 2), S(BLUE, 1)];
    expect(moved(SOURCE, { moreStrokes: longer })).toEqual([undefined, undefined, [fill(GREEN)]]);
    // The width of the outline is fixed, so a gradient keeps its place on the layer.
    const [, painted] = moved(SOURCE, { moreStrokes: [S(LINEAR, 6), SOURCE[2]!] });
    const { transform } = painted![0]!.paint as Gradient;
    // The layer is 100 wide in an outline of 106 that starts 3 before it.
    expect(transform[0]).toBeCloseTo(100 / 106, 9);
    expect(transform[4]).toBeCloseTo(3 / 106, 9);
  });

  it('follow the stroke, not the place, when a lower one draws nothing', () => {
    expect(
      moved([S(GREEN, 0), S(BLUE, 6), S(RED, 2)], { moreStrokes: [S(GREEN, 6), S(RED, 2)] }),
    ).toEqual([[fill(GREEN)], undefined]);
  });
});
