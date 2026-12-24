import { MIN_IMAGE_SCALE, type DocumentV8, type Frame, type NodeV8 } from '@vector-studio/model';
import {
  createCounterIdSource,
  type Command,
  type Editor,
  type EditorOptions,
} from '@vector-studio/editor-core';
import { describe, expect, it } from 'vitest';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import { createEditor, internalsOf } from '../../packages/editor-core/src/editor.js';
import { starExtension } from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';

// V-108 (docs/plans/viz-v108-scale-tool-contract.md), section 2: `scaleNodes`, V108-A01 to A04.

const red = { r: 1, g: 0, b: 0, a: 1 };
const black = { r: 0, g: 0, b: 0, a: 1 };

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
const at = (target: Editor, id: string) => doc(target).nodes[id]!;
const frameOf = (target: Editor, id: string) => at(target, id).frame;
const field = (target: Editor, id: string, key: string) =>
  (at(target, id) as unknown as Record<string, unknown>)[key];

/** Merges `fields` into node `id` through a document load, for fields no single command sets. */
function patch(target: Editor, id: string, fields: Record<string, unknown>): void {
  const document = doc(target);
  const next = {
    ...document,
    nodes: { ...document.nodes, [id]: { ...at(target, id), ...fields } },
  };
  ok(target, { type: 'loadDocument', document: next });
}

function rect(target: Editor, frame: Frame, parent?: string): string {
  return ok(target, {
    type: 'createRectangle',
    frame,
    fill: red,
    stroke: null,
    ...(parent === undefined ? {} : { parent }),
  })[0]!;
}

function frame(target: Editor, box: Frame, parent?: string): string {
  return ok(target, {
    type: 'createFrame',
    frame: box,
    fill: null,
    stroke: null,
    ...(parent === undefined ? {} : { parent }),
  })[0]!;
}

function text(target: Editor, box: Frame, sizing: 'fixed' | 'autoWidth', parent?: string): string {
  return ok(target, {
    type: 'createText',
    frame: box,
    runs: [{ text: 'abcd', family: 'Inter', size: 10, color: black }],
    sizing,
    ...(parent === undefined ? {} : { parent }),
  })[0]!;
}

const scale = (
  target: Editor,
  ids: readonly string[],
  factor: number,
  origin?: { x: number; y: number },
) => ok(target, { type: 'scaleNodes', ids, factor, ...(origin === undefined ? {} : { origin }) });

const stroke = (width: number, dash: { pattern: number[]; phase: number } | null = null) => ({
  color: black,
  width,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash,
});

const shadow = {
  kind: 'dropShadow',
  visible: true,
  color: black,
  offsetX: 2,
  offsetY: -3,
  radius: 4,
};

function close(a: unknown, b: unknown, path = ''): void {
  if (typeof a === 'number' && typeof b === 'number') {
    expect(Math.abs(a - b), path).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(b)));
  } else if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      close(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
        `${path}/${key}`,
      );
    }
  } else {
    expect(a, path).toEqual(b);
  }
}

describe('V108-A01: the command', () => {
  it('fails in the order ids, factor, origin, unknown node', () => {
    const e = editor();
    const a = rect(e, f(0, 0, 10, 10));
    const run = (command: Record<string, unknown>) =>
      e.execute({ type: 'scaleNodes', ...command } as Command);
    expect(run({ ids: [], factor: 0, origin: 1 })).toMatchObject({ ok: false, path: '/ids' });
    expect(run({ ids: ['zz'], factor: 0, origin: 1 })).toMatchObject({
      ok: false,
      path: '/factor',
    });
    for (const factor of [0.009, 100.5, Number.NaN, Infinity, '2', undefined]) {
      expect(run({ ids: [a], factor })).toMatchObject({ ok: false, path: '/factor' });
    }
    expect(run({ ids: ['zz'], factor: 2, origin: { x: 0 } })).toMatchObject({
      ok: false,
      path: '/origin',
    });
    expect(run({ ids: ['zz'], factor: 2 })).toMatchObject({
      ok: false,
      code: 'editor.unknown-node',
    });
    expect(run({ ids: [a], factor: 0.01 }).ok).toBe(true);
    expect(run({ ids: [a], factor: 100 }).ok).toBe(true);
  });

  it('is one undo step that undo takes back, and returns no IDs', () => {
    const e = editor();
    const a = rect(e, f(10, 10, 20, 20));
    const before = doc(e);
    const steps = depth(e);
    expect(scale(e, [a], 2)).toEqual([]);
    expect(depth(e)).toBe(steps + 1);
    ok(e, { type: 'undo' });
    expect(doc(e)).toBe(before);
  });

  it('records nothing for factor 1', () => {
    const e = editor();
    const a = rect(e, f(10, 10, 20, 20));
    const before = doc(e);
    const steps = depth(e);
    scale(e, [a], 1);
    expect(doc(e)).toBe(before);
    expect(depth(e)).toBe(steps);
  });

  it('ignores a listed descendant of a listed node', () => {
    const e = editor();
    const outer = frame(e, f(0, 0, 100, 100));
    const inner = rect(e, f(10, 10, 20, 20), outer);
    scale(e, [inner, outer], 2, { x: 0, y: 0 });
    expect(frameOf(e, outer)).toEqual(f(0, 0, 200, 200));
    expect(frameOf(e, inner)).toEqual(f(20, 20, 40, 40));
  });

  it('is refused in a gesture update and runs in a replace', () => {
    const e = editor();
    const a = rect(e, f(0, 0, 10, 10));
    const { gesture } = internalsOf(e);
    expect(gesture.begin()).toBe(true);
    const command = { type: 'scaleNodes', ids: [a], factor: 2 } as const;
    expect(gesture.update(command)).toEqual({
      ok: false,
      code: 'editor.invalid-command',
      path: '/type',
    });
    expect(gesture.replace([command]).ok).toBe(true);
    gesture.cancel();
    expect(frameOf(e, a)).toEqual(f(0, 0, 10, 10));
  });

  it('changes nothing when a self-sizing text has no layout port', () => {
    const e = editor();
    const t = text(e, f(0, 0, 20, 12), 'autoWidth');
    const loaded = doc(e);
    const bare = createEditor({ ids: createCounterIdSource('m') });
    ok(bare, { type: 'loadDocument', document: loaded });
    const before = doc(bare);
    expect(bare.execute({ type: 'scaleNodes', ids: [t], factor: 2 })).toMatchObject({
      ok: false,
      code: 'editor.no-text-layout',
    });
    expect(doc(bare)).toBe(before);
  });
});

describe('V108-A02: placement', () => {
  it('scales one node about the default origin, its centre', () => {
    const e = editor();
    const a = rect(e, f(10, 20, 20, 40));
    scale(e, [a], 2);
    expect(frameOf(e, a)).toEqual(f(0, 0, 40, 80));
  });

  it('keeps the origin in place', () => {
    const e = editor();
    const a = rect(e, f(10, 20, 20, 40));
    scale(e, [a], 0.5, { x: 10, y: 20 });
    expect(frameOf(e, a)).toEqual(f(10, 20, 10, 20));
  });

  it('keeps the rotation of a rotated node and maps its centre', () => {
    const e = editor();
    const a = rect(e, f(10, 20, 20, 40));
    ok(e, { type: 'rotateNodes', ids: [a], angle: Math.PI / 6 });
    const before = at(e, a);
    scale(e, [a], 3, { x: 0, y: 0 });
    const after = at(e, a);
    expect(after.rotation).toBe(before.rotation);
    close(after.frame.width, 60);
    close(after.frame.height, 120);
    close(after.frame.x + 30, 3 * (before.frame.x + 10));
    close(after.frame.y + 60, 3 * (before.frame.y + 20));
  });

  it('maps the origin into a rotated parent', () => {
    const e = editor();
    const outer = frame(e, f(100, 100, 100, 100));
    const inner = rect(e, f(110, 110, 20, 20), outer);
    ok(e, { type: 'rotateNodes', ids: [outer], angle: Math.PI / 2 });
    const box = () => boundsOf(doc(e), [inner])!;
    const centre = { x: box().x + box().width / 2, y: box().y + box().height / 2 };
    const local = frameOf(e, inner);
    scale(e, [inner], 2, centre);
    close(frameOf(e, inner), f(local.x - 10, local.y - 10, 40, 40));
    const after = box();
    close(after.x + after.width / 2, centre.x);
    close(after.y + after.height / 2, centre.y);
    expect(frameOf(e, outer)).toEqual(f(100, 100, 100, 100));
  });

  it('scales several nodes about the centre of their union', () => {
    const e = editor();
    const a = rect(e, f(0, 0, 10, 10));
    const b = rect(e, f(30, 10, 10, 10));
    scale(e, [a, b], 2);
    // The union is 0..40 by 0..20, its centre (20, 10).
    expect(frameOf(e, a)).toEqual(f(-20, -10, 20, 20));
    expect(frameOf(e, b)).toEqual(f(40, 10, 20, 20));
  });

  it("scales a frame's children whatever their constraints", () => {
    const e = editor();
    const outer = frame(e, f(0, 0, 100, 100));
    const pinned = rect(e, f(80, 80, 10, 10), outer);
    ok(e, {
      type: 'setNodeProps',
      id: pinned,
      props: { constraints: { horizontal: 'end', vertical: 'center' } },
    });
    scale(e, [outer], 2, { x: 0, y: 0 });
    expect(frameOf(e, pinned)).toEqual(f(160, 160, 20, 20));
  });

  it('scales a group, a mask group and refits a group above a root', () => {
    const e = editor();
    const a = rect(e, f(0, 0, 10, 10));
    const b = rect(e, f(20, 0, 10, 10));
    const group = ok(e, { type: 'groupNodes', ids: [a, b], kind: 'group' })[0]!;
    scale(e, [group], 2, { x: 0, y: 0 });
    expect(frameOf(e, group)).toEqual(f(0, 0, 60, 20));
    expect(frameOf(e, b)).toEqual(f(40, 0, 20, 20));
    // A root inside the group: the group refits to its children.
    scale(e, [b], 2, { x: 40, y: 0 });
    expect(frameOf(e, b)).toEqual(f(40, 0, 40, 40));
    expect(frameOf(e, group)).toEqual(f(0, 0, 80, 40));

    const m = editor();
    const shape = ok(m, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 10, 0, 10, 10],
      fill: red,
    })[0]!;
    const content = rect(m, f(0, 0, 20, 20));
    const mask = ok(m, { type: 'groupNodes', ids: [shape, content], kind: 'maskGroup' })[0]!;
    const before = doc(m);
    scale(m, [mask], 3, { x: 0, y: 0 });
    for (const id of [mask, shape, content]) {
      const old = before.nodes[id]!.frame;
      close(frameOf(m, id), f(old.x * 3, old.y * 3, old.width * 3, old.height * 3));
    }
  });
});

describe('V108-A03: values', () => {
  function styled(): { e: Editor; outer: string; box: string; label: string } {
    const e = editor();
    const outer = frame(e, f(0, 0, 200, 100));
    const box = rect(e, f(10, 10, 40, 40), outer);
    const label = text(e, f(60, 10, 100, 20), 'fixed', outer);
    patch(e, box, {
      stroke: stroke(2, { pattern: [4, 2], phase: 1 }),
      moreStrokes: [stroke(6)],
      cornerRadii: [1, 2, 3, 4],
      effects: [shadow, { kind: 'layerBlur', visible: false, radius: 8 }],
      layoutLimits: { minWidth: 5, maxHeight: 80 },
    });
    patch(e, outer, {
      cornerRadii: [5, 5, 0, 0],
      stroke: stroke(1),
      effects: [
        { ...shadow, kind: 'innerShadow' },
        { kind: 'backgroundBlur', visible: true, radius: 6 },
      ],
      layoutGrids: [
        { type: 'grid', size: 8, color: black, visible: true },
        {
          type: 'columns',
          count: 3,
          align: 'start',
          size: 20,
          gutter: 4,
          offset: 6,
          color: black,
          visible: true,
        },
      ],
    });
    return { e, outer, box, label };
  }

  it('scales every field of the table', () => {
    const { e, outer, box, label } = styled();
    scale(e, [outer], 2, { x: 0, y: 0 });
    expect(field(e, box, 'stroke')).toEqual(stroke(4, { pattern: [8, 4], phase: 2 }));
    expect(field(e, box, 'moreStrokes')).toEqual([stroke(12)]);
    expect(field(e, box, 'cornerRadii')).toEqual([2, 4, 6, 8]);
    expect(field(e, box, 'effects')).toEqual([
      { ...shadow, offsetX: 4, offsetY: -6, radius: 8 },
      { kind: 'layerBlur', visible: false, radius: 16 },
    ]);
    expect(field(e, box, 'layoutLimits')).toEqual({ minWidth: 10, maxHeight: 160 });
    expect(field(e, outer, 'cornerRadii')).toEqual([10, 10, 0, 0]);
    expect(field(e, outer, 'stroke')).toEqual(stroke(2));
    expect(field(e, outer, 'effects')).toEqual([
      { ...shadow, kind: 'innerShadow', offsetX: 4, offsetY: -6, radius: 8 },
      { kind: 'backgroundBlur', visible: true, radius: 12 },
    ]);
    expect(field(e, outer, 'layoutGrids')).toMatchObject([
      { type: 'grid', size: 16 },
      { type: 'columns', count: 3, size: 40, gutter: 8, offset: 12 },
    ]);
    const scaled = at(e, label) as Extract<NodeV8, { type: 'text' }>;
    expect(scaled.runs.map((run) => run.size)).toEqual([20]);
    expect(scaled.frame).toEqual(f(120, 20, 200, 40));
  });

  it('leaves ratios, unit-box values and colours as they are', () => {
    const e = editor();
    const line = ok(e, {
      type: 'createLine',
      start: { x: 0, y: 0 },
      end: { x: 10, y: 20 },
      stroke: stroke(2) as never,
    })[0]!;
    const t = text(e, f(0, 40, 100, 20), 'fixed');
    ok(e, { type: 'setTextProps', id: t, letterSpacing: 0.1, lineHeight: 1.5 });
    const before = doc(e);
    scale(e, [line, t], 2);
    const points = (d: DocumentV8) => (d.nodes[line] as Extract<NodeV8, { type: 'line' }>).points;
    expect(points(doc(e))).toEqual(points(before));
    expect(field(e, line, 'stroke')).toMatchObject({ width: 4, miterLimit: 4 });
    expect(at(e, line).opacity).toBe(before.nodes[line]!.opacity);
    expect(field(e, t, 'letterSpacing')).toBe(0.1);
    expect(field(e, t, 'lineHeight')).toBe(1.5);
  });

  it("scales the stroke of an ellipse, a path and a component, and a component's corners", () => {
    const e = editor();
    const round = ok(e, {
      type: 'createEllipse',
      frame: f(0, 0, 20, 20),
      fill: red,
      stroke: stroke(2) as never,
    })[0]!;
    const curve = ok(e, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 40, 20, 40, 20, 60],
      fill: red,
      stroke: stroke(2) as never,
    })[0]!;
    const symbol = ok(e, { type: 'createSymbol', ids: [rect(e, f(40, 0, 20, 20))] })[0]!;
    patch(e, symbol, { stroke: stroke(2), cornerRadii: [1, 1, 1, 1] });
    const points = field(e, curve, 'points');
    scale(e, [round, curve, symbol], 3);
    for (const id of [round, curve, symbol]) {
      expect(field(e, id, 'stroke'), id).toMatchObject({ width: 6 });
    }
    expect(field(e, symbol, 'cornerRadii')).toEqual([3, 3, 3, 3]);
    expect(field(e, curve, 'points')).toEqual(points);
  });

  it('leaves a gradient, an image crop, the page guides and the page grid as they are', () => {
    const e = editor();
    const a = rect(e, f(0, 0, 40, 40));
    const b = rect(e, f(60, 0, 40, 40));
    ok(e, { type: 'setImageFill', ids: [b], asset: makeAsset(1) });
    const fills = (id: string) => field(e, id, 'fills') as { paint: object }[];
    patch(e, a, {
      fills: [
        {
          ...fills(a)[0]!,
          paint: {
            kind: 'linear',
            transform: [0.5, 0, 0, 0.5, 0.25, 0.25],
            stops: [
              { offset: 0, color: red },
              { offset: 1, color: black },
            ],
            spread: 'pad',
          },
        },
      ],
    });
    patch(e, b, {
      fills: [
        { ...fills(b)[0]!, paint: { ...fills(b)[0]!.paint, crop: { x: 0.2, y: 0.3, zoom: 2 } } },
      ],
    });
    const page = doc(e).pages[0]!.id;
    ok(e, { type: 'setGuides', page, guides: [{ axis: 'x', value: 15 }] });
    ok(e, { type: 'setPageCanvas', page, grid: { size: 8, color: black } });
    const before = doc(e);
    expect((before.pages[0] as { grid?: unknown }).grid).toBeDefined();
    scale(e, [a, b], 2, { x: 0, y: 0 });
    expect(frameOf(e, b)).toEqual(f(120, 0, 80, 80));
    expect(fills(a)).toEqual(before.nodes[a]!['fills' as never]);
    expect((fills(b)[0]!.paint as { crop?: unknown }).crop).toEqual({ x: 0.2, y: 0.3, zoom: 2 });
    expect(doc(e).pages).toEqual(before.pages);
  });

  it('scales the box and effects of a custom node and leaves its data', () => {
    const e = editor({ extensions: [starExtension] });
    const id = ok(e, {
      type: 'runCommand',
      id: 'ext.star.create',
      args: { frame: f(0, 0, 100, 100), points: 6 },
    })[0]!;
    patch(e, id, { effects: [shadow], stroke: stroke(2) });
    const data = field(e, id, 'data');
    scale(e, [id], 2, { x: 0, y: 0 });
    expect(frameOf(e, id)).toEqual(f(0, 0, 200, 200));
    expect(field(e, id, 'effects')).toMatchObject([{ offsetX: 4, offsetY: -6, radius: 8 }]);
    expect(field(e, id, 'stroke')).toMatchObject({ width: 4 });
    expect(field(e, id, 'data')).toEqual(data);
    expect(data).toMatchObject({ points: 6 });
  });

  it('holds values at the bounds of their fields and merges runs made equal', () => {
    const e = editor();
    const a = rect(e, f(0, 0, 10, 10));
    patch(e, a, {
      effects: [{ ...shadow, offsetX: 9000, offsetY: -9000, radius: 900 }],
      layoutLimits: { maxWidth: 90000, minHeight: 90000 },
    });
    const outer = frame(e, f(0, 20, 100, 100));
    patch(e, outer, {
      autoLayout: {
        direction: 'horizontal',
        gap: -9000,
        padding: [9000, 0, 1, 2],
        primaryAlign: 'start',
        counterAlign: 'start',
        wrap: true,
        counterGap: 9000,
      },
      layoutGrids: [
        { type: 'grid', size: 9000, color: black, visible: true },
        {
          type: 'rows',
          count: 2,
          align: 'start',
          size: 9e6,
          gutter: 9e6,
          offset: 9e6,
          color: black,
          visible: true,
        },
      ],
    });
    const t = text(e, f(0, 200, 100, 20), 'fixed');
    patch(e, t, {
      runs: [
        { text: 'ab', family: 'Inter', size: 3000, color: black },
        { text: 'cd', family: 'Inter', size: 4000, color: black },
      ],
    });
    scale(e, [a, outer, t], 2);
    expect(field(e, a, 'effects')).toMatchObject([
      { offsetX: 10000, offsetY: -10000, radius: 1000 },
    ]);
    expect(field(e, a, 'layoutLimits')).toEqual({ maxWidth: 100000, minHeight: 100000 });
    expect(field(e, outer, 'autoLayout')).toMatchObject({
      gap: -10000,
      padding: [10000, 0, 2, 4],
      counterGap: 10000,
    });
    expect(field(e, outer, 'layoutGrids')).toMatchObject([
      { size: 10000 },
      { size: 1e7, gutter: 1e7, offset: 1e7 },
    ]);
    expect(field(e, t, 'runs')).toEqual([
      { text: 'abcd', family: 'Inter', size: 4096, color: black },
    ]);
    // A maximum is at least 1, and a text size may go below the authored floor.
    scale(e, [a, t], 0.01);
    scale(e, [a, t], 0.01);
    scale(e, [a, t], 0.01);
    expect((field(e, a, 'layoutLimits') as { maxWidth: number }).maxWidth).toBe(1);
    expect((at(e, t) as Extract<NodeV8, { type: 'text' }>).runs[0]!.size).toBeLessThan(0.5);
  });

  it("scales a shadow's spread (V-109), holds it in its range and adds none", () => {
    const e = editor();
    const a = rect(e, f(0, 0, 10, 10));
    patch(e, a, {
      effects: [{ ...shadow, spread: 3 }, { ...shadow, kind: 'innerShadow', spread: -600 }, shadow],
    });
    scale(e, [a], 2);
    const effects = () => field(e, a, 'effects') as { spread?: number }[];
    expect(effects().map((effect) => effect.spread)).toEqual([6, -1000, undefined]);
    expect(effects()[2]).not.toHaveProperty('spread');
    scale(e, [a], 0.5);
    expect(effects().map((effect) => effect.spread)).toEqual([3, -500, undefined]);
    scale(e, [a], 100);
    expect(effects().map((effect) => effect.spread)).toEqual([300, -1000, undefined]);
    scale(e, [a], 100);
    expect(effects().map((effect) => effect.spread)).toEqual([1000, -1000, undefined]);
  });

  it('holds an image scale in its range', () => {
    const e = editor();
    const a = rect(e, f(0, 0, 10, 10));
    ok(e, { type: 'setImageFill', ids: [a], asset: makeAsset(1), scaleMode: 'tile' });
    ok(e, { type: 'setImagePaint', ids: [a], scale: 60 });
    const scaleOf = () =>
      (at(e, a) as Extract<NodeV8, { type: 'rectangle' }>).fills.map((fill) =>
        'kind' in fill.paint && fill.paint.kind === 'image' ? fill.paint.scale : null,
      );
    expect(scaleOf()).toEqual([60]);
    scale(e, [a], 2);
    expect(scaleOf()).toEqual([100]);
    scale(e, [a], 0.5);
    expect(scaleOf()).toEqual([50]);
    // The lower bound of the field.
    scale(e, [a], 0.01);
    scale(e, [a], 0.01);
    expect(scaleOf()).toEqual([MIN_IMAGE_SCALE]);
  });

  it('lays a self-sizing text out again at its new size', () => {
    const e = editor();
    const t = text(e, f(0, 0, 1, 1), 'autoWidth');
    const before = frameOf(e, t);
    scale(e, [t], 2, { x: 0, y: 0 });
    const after = at(e, t) as Extract<NodeV8, { type: 'text' }>;
    expect(after.sizing).toBe('autoWidth');
    expect(after.runs[0]!.size).toBe(20);
    close(after.frame.width, before.width * 2);
    close(after.frame.height, before.height * 2);
  });

  it('drops the binding of a value that changes and keeps one on 0', () => {
    const e = editor();
    const a = rect(e, f(0, 0, 10, 10));
    const b = rect(e, f(20, 0, 10, 10));
    for (const id of [a, b])
      ok(e, { type: 'setStyle', ids: [id], style: { stroke: stroke(2) } } as Command);
    const two = ok(e, { type: 'createVariable', name: 'two', kind: 'number', value: 2 })[0]!;
    const zero = ok(e, { type: 'createVariable', name: 'zero', kind: 'number', value: 0 })[0]!;
    ok(e, { type: 'bindProperty', ids: [a], key: 'strokeWidth', ref: { variable: two } });
    ok(e, { type: 'bindProperty', ids: [a], key: 'cornerRadius', ref: { variable: two } });
    ok(e, { type: 'bindProperty', ids: [b], key: 'cornerRadius', ref: { variable: zero } });
    const effects = ok(e, {
      type: 'createEffectStyle',
      name: 'soft',
      effects: [shadow],
    } as Command)[0]!;
    ok(e, { type: 'bindProperty', ids: [a], key: 'effectStyle', ref: { style: effects } });
    const t = text(e, f(0, 40, 100, 20), 'fixed');
    const typo = ok(e, {
      type: 'createTextStyle',
      name: 'body',
      style: { family: 'Inter', size: 10, letterSpacing: 0, lineHeight: 1.2 },
    })[0]!;
    ok(e, { type: 'bindProperty', ids: [t], key: 'textStyle', ref: { style: typo } });
    expect(Object.keys(at(e, a).bindings ?? {}).sort()).toEqual([
      'cornerRadius',
      'effectStyle',
      'strokeWidth',
    ]);
    expect(at(e, t).bindings).toEqual({ textStyle: { style: typo } });
    scale(e, [a, b, t], 2);
    expect(at(e, a).bindings).toBeUndefined();
    expect(at(e, t).bindings).toBeUndefined();
    expect(at(e, b).bindings).toEqual({ cornerRadius: { variable: zero } });
  });

  it('is undone by the inverse factor to 1e-9', () => {
    const { e, outer } = styled();
    const loose = rect(e, f(300, 7, 13, 11));
    ok(e, { type: 'rotateNodes', ids: [loose], angle: 0.3 });
    const before = doc(e);
    scale(e, [outer, loose], 3, { x: 17, y: -5 });
    scale(e, [outer, loose], 1 / 3, { x: 17, y: -5 });
    close(doc(e).nodes, before.nodes);
  });
});

describe('V108-A04: auto layout, components, locked and hidden layers', () => {
  function layout(sizing: Record<string, unknown> = {}) {
    const e = editor();
    const outer = frame(e, f(0, 0, 200, 60));
    const a = rect(e, f(0, 0, 40, 40), outer);
    const b = rect(e, f(0, 0, 40, 40), outer);
    ok(e, { type: 'addAutoLayout', ids: [outer] });
    ok(e, {
      type: 'setLayout',
      ids: [outer],
      autoLayout: { direction: 'horizontal', gap: 10, padding: [5, 5, 5, 5] },
      layoutSizing: { horizontal: 'fixed', vertical: 'fixed' },
      ...sizing,
    });
    return { e, outer, a, b };
  }

  it('keeps a laid-out root in its slot and makes its fill axis fixed', () => {
    const { e, outer, a, b } = layout();
    ok(e, { type: 'setLayout', ids: [a], layoutSizing: { horizontal: 'fill' } });
    const slot = frameOf(e, a);
    const whole = frameOf(e, outer);
    scale(e, [a], 0.5, { x: 1000, y: 1000 });
    expect(frameOf(e, a)).toEqual(f(slot.x, slot.y, slot.width / 2, 20));
    expect(field(e, a, 'layoutSizing')).toBeUndefined();
    expect(frameOf(e, b).x).toBe(slot.x + slot.width / 2 + 10);
    expect(frameOf(e, outer)).toEqual(whole);
  });

  it('scales an auto-layout frame with its spacing, and children keep their sizing', () => {
    const { e, outer, a, b } = layout();
    ok(e, { type: 'setLayout', ids: [outer], layoutSizing: { vertical: 'hug' } });
    ok(e, { type: 'setLayout', ids: [b], layoutSizing: { horizontal: 'fill' } });
    ok(e, { type: 'setLayout', ids: [a], layoutLimits: { minWidth: 10 } });
    const before = doc(e);
    scale(e, [outer], 2, { x: 0, y: 0 });
    expect(field(e, outer, 'autoLayout')).toMatchObject({ gap: 20, padding: [10, 10, 10, 10] });
    expect(field(e, outer, 'layoutSizing')).toEqual({ horizontal: 'fixed', vertical: 'hug' });
    expect(field(e, b, 'layoutSizing')).toEqual({ horizontal: 'fill', vertical: 'fixed' });
    expect(field(e, a, 'layoutLimits')).toEqual({ minWidth: 20 });
    for (const id of [outer, a, b]) {
      const old = before.nodes[id]!.frame;
      close(frameOf(e, id), f(old.x * 2, old.y * 2, old.width * 2, old.height * 2));
    }
  });

  it.each(['end', 'center', 'startEnd', 'scale'] as const)(
    'scales an absolute child with %s constraints once, by command and over gesture updates',
    (constraint) => {
      const { e, outer } = layout();
      const pin = rect(e, f(0, 0, 10, 10), outer);
      ok(e, { type: 'setLayout', ids: [pin], layoutPosition: 'absolute' });
      ok(e, { type: 'setFrames', frames: [{ id: pin, frame: f(150, 30, 10, 10) }] });
      ok(e, {
        type: 'setNodeProps',
        id: pin,
        props: { constraints: { horizontal: constraint, vertical: constraint } },
      });
      expect(frameOf(e, pin)).toEqual(f(150, 30, 10, 10));
      const { gesture } = internalsOf(e);
      expect(gesture.begin()).toBe(true);
      for (const factor of [1.5, 3, 2]) {
        expect(
          gesture.replace([{ type: 'scaleNodes', ids: [outer], factor, origin: { x: 0, y: 0 } }])
            .ok,
        ).toBe(true);
        expect(frameOf(e, pin)).toEqual(f(150 * factor, 30 * factor, 10 * factor, 10 * factor));
      }
      gesture.cancel();
      scale(e, [outer], 2, { x: 0, y: 0 });
      expect(frameOf(e, pin)).toEqual(f(300, 60, 20, 20));
    },
  );

  it('moves an absolute root about the origin like a free layer', () => {
    const { e, outer } = layout();
    const pin = rect(e, f(0, 0, 10, 10), outer);
    ok(e, { type: 'setLayout', ids: [pin], layoutPosition: 'absolute' });
    ok(e, { type: 'setFrames', frames: [{ id: pin, frame: f(100, 20, 10, 10) }] });
    const whole = frameOf(e, outer);
    scale(e, [pin], 2, { x: 0, y: 0 });
    expect(frameOf(e, pin)).toEqual(f(200, 40, 20, 20));
    expect(frameOf(e, outer)).toEqual(whole);
  });

  it('scales a component, and an instance only by its box', () => {
    const e = editor();
    const a = rect(e, f(0, 0, 40, 40));
    ok(e, { type: 'setStyle', ids: [a], style: { stroke: stroke(2) } } as Command);
    const symbol = ok(e, { type: 'createSymbol', ids: [a] })[0]!;
    const instance = ok(e, {
      type: 'createInstance',
      symbol,
      frame: f(100, 0, 40, 40),
    })[0]!;
    ok(e, {
      type: 'setInstanceOverride',
      id: instance,
      node: a,
      props: { stroke: stroke(3) },
    } as Command);
    patch(e, instance, { effects: [shadow] });
    const overrides = field(e, instance, 'overrides');
    scale(e, [instance], 2, { x: 100, y: 0 });
    expect(frameOf(e, instance)).toEqual(f(100, 0, 80, 80));
    expect(field(e, instance, 'overrides')).toEqual(overrides);
    expect(field(e, instance, 'effects')).toMatchObject([{ radius: 8 }]);
    expect(field(e, a, 'stroke')).toMatchObject({ width: 2 });
    // The source: its content scales, the instance's overrides stay.
    const inside = frameOf(e, a);
    scale(e, [symbol], 2, { x: 0, y: 0 });
    expect(field(e, a, 'stroke')).toMatchObject({ width: 4 });
    expect(frameOf(e, a)).toEqual(f(inside.x * 2, inside.y * 2, 80, 80));
    expect(field(e, instance, 'overrides')).toEqual(overrides);
  });

  it('keeps a hug child hugging, scales one variant, and an instance inside a scaled group', () => {
    const { e, outer, a } = layout();
    const inner = frame(e, f(0, 0, 30, 30), outer);
    const leaf = rect(e, f(0, 0, 20, 20), inner);
    ok(e, { type: 'addAutoLayout', ids: [inner] });
    ok(e, {
      type: 'setLayout',
      ids: [inner],
      layoutSizing: { horizontal: 'hug', vertical: 'hug' },
    });
    const hug = field(e, inner, 'layoutSizing');
    const slot = frameOf(e, inner);
    scale(e, [inner], 2, { x: 1000, y: 1000 });
    expect(field(e, inner, 'layoutSizing')).toEqual(hug);
    expect(frameOf(e, leaf)).toMatchObject({ width: 40, height: 40 });
    close(frameOf(e, inner), f(slot.x, slot.y, slot.width * 2, slot.height * 2));
    expect(frameOf(e, a).width).toBe(40);

    const v = editor();
    const one = ok(v, { type: 'createSymbol', ids: [rect(v, f(0, 0, 20, 20))] })[0]!;
    const two = ok(v, { type: 'createSymbol', ids: [rect(v, f(40, 0, 20, 20))] })[0]!;
    ok(v, { type: 'combineAsVariants', ids: [one, two] });
    const other = frameOf(v, two);
    const first = frameOf(v, one);
    scale(v, [one], 2, { x: first.x, y: first.y });
    expect(frameOf(v, one)).toMatchObject({ width: 40, height: 40 });
    expect(frameOf(v, two)).toMatchObject({ width: other.width, height: other.height });

    const g = editor();
    const label = text(g, f(0, 0, 40, 20), 'fixed');
    const symbol = ok(g, { type: 'createSymbol', ids: [label] })[0]!;
    const instance = ok(g, { type: 'createInstance', symbol, frame: f(100, 0, 40, 20) })[0]!;
    ok(g, {
      type: 'setInstanceText',
      id: instance,
      node: label,
      runs: [{ text: 'zz', family: 'Inter', size: 10, color: black }],
    });
    const group = ok(g, {
      type: 'groupNodes',
      ids: [instance, rect(g, f(160, 0, 20, 20))],
      kind: 'group',
    })[0]!;
    const kept = [field(g, instance, 'overrides'), field(g, instance, 'textOverrides')];
    expect(Object.keys(kept[1] as object)).toHaveLength(1);
    scale(g, [group], 2, { x: 100, y: 0 });
    expect(frameOf(g, instance)).toMatchObject({ width: 80, height: 40 });
    scale(g, [symbol], 2, { x: 0, y: 0 });
    expect([field(g, instance, 'overrides'), field(g, instance, 'textOverrides')]).toEqual(kept);
  });

  it('scales the variants of a component set', () => {
    const e = editor();
    const one = ok(e, { type: 'createSymbol', ids: [rect(e, f(0, 0, 20, 20))] })[0]!;
    const two = ok(e, { type: 'createSymbol', ids: [rect(e, f(40, 0, 20, 20))] })[0]!;
    const set = ok(e, { type: 'combineAsVariants', ids: [one, two] })[0]!;
    const before = doc(e);
    scale(e, [set], 2, { x: 0, y: 0 });
    for (const id of [one, two]) {
      const old = before.nodes[id]!.frame;
      close(frameOf(e, id), f(old.x * 2, old.y * 2, 40, 40));
      const child = (at(e, id) as Extract<NodeV8, { type: 'symbol' }>).children[0]!;
      expect(frameOf(e, child)).toMatchObject({ width: 40, height: 40 });
    }
    close(frameOf(e, set).width, before.nodes[set]!.frame.width * 2);
  });

  it('scales locked and hidden layers', () => {
    const e = editor();
    const a = rect(e, f(0, 0, 10, 10));
    const b = rect(e, f(20, 0, 10, 10));
    ok(e, { type: 'setLayerState', ids: [a], locked: true });
    ok(e, { type: 'setLayerState', ids: [b], visible: false });
    scale(e, [a, b], 2, { x: 0, y: 0 });
    expect(frameOf(e, a)).toEqual(f(0, 0, 20, 20));
    expect(frameOf(e, b)).toEqual(f(40, 0, 20, 20));
  });
});
