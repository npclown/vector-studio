import {
  createCounterIdSource,
  createEditor,
  shownArc,
  type Command,
  type Editor,
  type Modifiers,
  type NodeV8,
  type PagePoint,
  type ShapeRecipe,
} from '@vector-studio/editor-core';
import {
  EditorProvider,
  PropertyPanel,
  PropertySections,
  setInstanceFocus,
} from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { polygonPath } from '../../packages/editor-core/src/freehand.js';
import { inStep, withShownArc } from '../../packages/editor-core/src/shape-recipe.js';
import { layerRows, layerTypeName } from '../../packages/ui/src/layer-model.js';
import { makeAsset } from '../support/v32-images.js';
import { NUMBERS, readNumberText, stepNumber } from '../../packages/ui/src/number-input.js';
import {
  ARC_FIELDS,
  arcFieldRule,
  arcFieldText,
  shapeEdit,
  shapeTarget,
  type ArcField,
  type ShapeTarget,
} from '../../packages/ui/src/shape-model.js';

// V-131 unit U2 (docs/plans/viz-v131-editable-polygons-arcs-contract.md), criteria V131-A10 (the
// polygon tool, T1) and the model half of V131-A11 (L1, L2). The fields themselves are pressed and
// typed in by tests/v131-shapes.

const FRAME = { x: 10, y: 20, width: 90, height: 60 };
const NONE: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };

function newEditor(): Editor {
  return createEditor({ ids: createCounterIdSource('n'), adoptIntoFrames: true });
}
function ok(editor: Editor, command: Command): readonly string[] {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const nodeOf = (editor: Editor, id: string): NodeV8 => editor.getSnapshot().document.nodes[id]!;
const shapeOf = (editor: Editor, id: string) => {
  const node = nodeOf(editor, id);
  if (node.type !== 'path' || node.shape === undefined) throw new Error(`${id}: no shape`);
  expect(inStep(node.path, node.shape)).toBe(true);
  return node.shape;
};
const depth = (editor: Editor) => editor.getSnapshot().history.undoDepth;

describe('V131-A10 the polygon tool draws recipe paths (T1)', () => {
  function draw(editor: Editor, from: PagePoint, to: PagePoint): string {
    ok(editor, { type: 'setSnapping', enabled: false });
    ok(editor, { type: 'setTool', tool: 'polygon' });
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    for (const [kind, point] of [
      ['pointerdown', from],
      ['pointermove', middle],
      ['pointerup', to],
    ] as const) {
      ok(editor, { type: 'input', event: { kind, point, modifiers: NONE } });
    }
    return editor.query({ type: 'selection' })[0]!;
  }
  /** The points of a path in its parent's space. */
  function placed(node: NodeV8): readonly (readonly [number, number])[] {
    if (node.type !== 'path') throw new Error(node.type);
    const { frame, rotation, path } = node;
    const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)];
    return Array.from({ length: path.points.length / 2 }, (_, i) => {
      const x = (path.points[2 * i]! - 0.5) * frame.width;
      const y = (path.points[2 * i + 1]! - 0.5) * frame.height;
      return [
        frame.x + frame.width / 2 + x * cos - y * sin,
        frame.y + frame.height / 2 + x * sin + y * cos,
      ] as const;
    });
  }

  it.each([3, 4, 5, 6, 7, 12, 60])('a polygon of %d sides, where V-40 drew it', (sides) => {
    for (const rotation of [null, 0.5]) {
      const editor = newEditor();
      ok(editor, { type: 'setPolygonSides', sides });
      const owner =
        rotation === null
          ? {}
          : {
              parent: ok(editor, {
                type: 'createFrame',
                frame: { x: -200, y: -200, width: 900, height: 900 },
                rotation,
              })[0]!,
            };
      const before = depth(editor);
      const [from, to] = [
        { x: 10.123456789, y: 20.3 },
        { x: 111.7, y: 87.000123 },
      ];
      const id = draw(editor, from, to);
      expect(depth(editor)).toBe(before + 1);
      expect(shapeOf(editor, id)).toEqual({ kind: 'polygon', sides });
      const node = nodeOf(editor, id);
      expect(node).toMatchObject({ name: 'Polygon', stroke: null });
      if (rotation !== null) expect(node.parent).toBe(owner.parent);

      // What the tool sent before V-131.
      const frame = { ...from, width: to.x - from.x, height: to.y - from.y };
      const data = polygonPath(frame, sides)!;
      const [old] = ok(editor, { type: 'createPath', ...data, ...owner });
      const limit = 2 ** -16 + 1e-9 * Math.hypot(frame.width, frame.height);
      const [now, then] = [placed(node), placed(nodeOf(editor, old!))];
      expect(now).toHaveLength(then.length);
      now.forEach(([x, y], i) => {
        expect(Math.abs(x - then[i]![0])).toBeLessThanOrEqual(limit);
        expect(Math.abs(y - then[i]![1])).toBeLessThanOrEqual(limit);
      });
    }
  });

  it('draws nothing for a box without area', () => {
    const editor = newEditor();
    for (const to of [
      { x: 0, y: 50 },
      { x: 50, y: 0 },
    ]) {
      expect(draw(editor, { x: 0, y: 0 }, to)).toBeUndefined();
    }
    expect(depth(editor)).toBe(0);
  });
});

describe('V131-A11 the fields of the panel (L1)', () => {
  /** Commits `text` in a field as `TextField` does; what `shapeEdit` answered. */
  function type(editor: Editor, id: string, field: 'sides' | ArcField, text: string) {
    const target = shapeTarget([nodeOf(editor, id)])!;
    const [shown, rule] =
      target.kind === 'polygon'
        ? [String(target.shape.sides), NUMBERS.polygonSides]
        : [
            arcFieldText(target.shown, field as ArcField),
            arcFieldRule(target.shown, field as ArcField),
          ];
    const value = text.trim() === '' ? text : readNumberText(text, Number(shown), rule.percent);
    if (value === null) return null;
    if (String(value) === shown) return 'unchanged';
    const edit = shapeEdit(target, field, String(value));
    if (edit !== null && edit !== 'unchanged') ok(editor, edit);
    return edit;
  }
  const texts = (editor: Editor, id: string) => {
    const target = shapeTarget([nodeOf(editor, id)]) as Extract<ShapeTarget, { kind: 'arc' }>;
    return ARC_FIELDS.map(({ field }) => arcFieldText(target.shown, field));
  };
  const make = (editor: Editor, shape: ShapeRecipe) =>
    ok(editor, { type: 'createShape', frame: FRAME, shape })[0]!;
  const ellipse = (editor: Editor) => ok(editor, { type: 'createEllipse', frame: FRAME })[0]!;

  it('changes the sides, one undo step each', () => {
    const editor = newEditor();
    const id = make(editor, { kind: 'polygon', sides: 5, flipY: true });
    const before = nodeOf(editor, id);
    type(editor, id, 'sides', '2*4');
    expect(shapeOf(editor, id)).toEqual({ kind: 'polygon', sides: 8, flipY: true });
    expect(nodeOf(editor, id)).toMatchObject({ frame: before.frame, name: 'Polygon' });
    expect(depth(editor)).toBe(2);
    for (const text of ['2', '61', '4.5', '', ' ', 'six', '-8', '1/0']) {
      expect(type(editor, id, 'sides', text), text).toBeNull();
    }
    for (const text of ['8', '4+4', ' 8.0 ', '100%']) {
      expect(type(editor, id, 'sides', text), text).toBe('unchanged');
    }
    expect(depth(editor)).toBe(2);
    ok(editor, { type: 'undo' });
    expect(nodeOf(editor, id)).toEqual(before);
  });

  it('shows 0, 360 and 0 on a plain ellipse and makes it a path on its first value', () => {
    for (const [field, text, shape] of [
      ['start', '45', { start: 45, sweep: 360, ratio: 0 }],
      ['sweep', '360/4', { start: 0, sweep: 90, ratio: 0 }],
      ['ratio', '50', { start: 0, sweep: 360, ratio: 0.5 }],
    ] as const) {
      const editor = newEditor();
      const id = ellipse(editor);
      expect(texts(editor, id)).toEqual(['0', '360', '0']);
      for (const [same, value] of [
        ['start', '360'],
        ['start', '-720'],
        ['sweep', '180*2'],
        ['ratio', '0%'],
        ['ratio', '-0'],
      ] as const) {
        expect(type(editor, id, same, value), `${same} ${value}`).toBe('unchanged');
      }
      expect([nodeOf(editor, id).type, depth(editor)]).toEqual(['ellipse', 1]);
      type(editor, id, field, text);
      expect(shapeOf(editor, id)).toEqual({ kind: 'arc', ...shape });
      expect(depth(editor)).toBe(2);
      ok(editor, { type: 'undo' });
      expect(nodeOf(editor, id).type).toBe('ellipse');
    }
  });

  it('takes any finite start, and refuses a sweep or ratio out of range', () => {
    const editor = newEditor();
    const id = make(editor, { kind: 'arc', start: 10, sweep: 90, ratio: 0.25 });
    for (const [text, start] of [
      ['-45', '315'],
      ['405', '45'],
      ['360', '0'],
      ['720+30', '30'],
      ['12.5', '12.5'],
      ['1e300', String((1e300 % 360) + 0)],
    ] as const) {
      type(editor, id, 'start', text);
      expect(texts(editor, id)[0], text).toBe(start);
    }
    const before = depth(editor);
    for (const [field, refused] of [
      ['start', ['', 'abc', '1/0']],
      ['sweep', ['0', '-1', '360.5', '', '90-90']],
      ['ratio', ['100', '-1', '100.5', '', '99.99999999999999']],
    ] as const) {
      for (const text of refused) expect(type(editor, id, field, text), text).toBeNull();
    }
    expect(depth(editor)).toBe(before);
    // In a percent field `n%` is n; in the others it is a part of the shown value.
    type(editor, id, 'ratio', '40%');
    type(editor, id, 'sweep', '50%');
    expect(texts(editor, id).slice(1)).toEqual(['45', '40']);
    expect(shapeOf(editor, id)).toMatchObject({ sweep: 45, ratio: 0.4 });
  });

  it('shows and takes the values of the drawn region on a flipped arc', () => {
    const editor = newEditor();
    const id = make(editor, { kind: 'arc', start: 30, sweep: 90, ratio: 0.4 });
    ok(editor, { type: 'flipNodes', ids: [id], axis: 'horizontal' });
    // The arc from 30 to 120 is mirrored to the one from 60 to 150.
    expect(shapeOf(editor, id)).toMatchObject({ start: 30, flipX: true });
    expect(texts(editor, id)).toEqual(['60', '90', '40']);
    // A new sweep keeps the shown start.
    type(editor, id, 'sweep', '45');
    expect(texts(editor, id)).toEqual(['60', '45', '40']);
    type(editor, id, 'start', '-10');
    expect(texts(editor, id)).toEqual(['350', '45', '40']);
    expect(shapeOf(editor, id)).toMatchObject({ kind: 'arc', flipX: true });
    ok(editor, { type: 'flipNodes', ids: [id], axis: 'vertical' });
    expect(texts(editor, id)).toEqual(['325', '45', '40']);
    const before = depth(editor);
    expect(type(editor, id, 'start', '325+360')).toBe('unchanged');
    expect(depth(editor)).toBe(before);
  });

  it('shows no noise of a flip, and compares starts around the circle', () => {
    for (const axes of [['horizontal'], ['vertical'], ['horizontal', 'vertical']] as const) {
      for (let tenths = 1; tenths < 3600; tenths += 7) {
        const editor = newEditor();
        const sweep = tenths / 10;
        const id = make(editor, { kind: 'arc', start: 30, sweep, ratio: 0 });
        for (const axis of axes) ok(editor, { type: 'flipNodes', ids: [id], axis });
        for (const start of ['0', '12.3', '0.001', '359.9']) {
          type(editor, id, 'start', start);
          expect(texts(editor, id), `${axes.join()} ${sweep}`).toEqual([start, `${sweep}`, '0']);
        }
      }
    }
    // Reached by flips and sweeps: a shown start of 359.99999999999994.
    const editor = newEditor();
    const near = { kind: 'arc', start: 42.700000000000045, sweep: 317.3, ratio: 0 } as const;
    const id = make(editor, { ...near, flipY: true });
    expect(texts(editor, id)[0]).toBe('0');
    expect(shapeEdit(shapeTarget([nodeOf(editor, id)])!, 'start', '0')).toBe('unchanged');
  });

  it('keeps crop mode when the ellipse becomes a path, and undo brings it back', () => {
    const editor = newEditor();
    const id = ellipse(editor);
    ok(editor, { type: 'setImageFill', ids: [id], asset: makeAsset(5), scaleMode: 'fill' });
    ok(editor, { type: 'setSelection', ids: [id] });
    ok(editor, { type: 'enterImageCrop', id });
    type(editor, id, 'ratio', '50');
    expect(editor.query({ type: 'imageCrop' })).toEqual({ id });
    expect(shapeOf(editor, id)).toMatchObject({ ratio: 0.5 });
    ok(editor, { type: 'undo' });
    expect(nodeOf(editor, id).type).toBe('ellipse');
  });

  it('keeps the other values exact, and shows at most 12 digits', () => {
    const editor = newEditor();
    const id = make(editor, { kind: 'arc', start: 100 / 3, sweep: 200 / 7, ratio: 1 / 3 });
    expect(texts(editor, id)).toEqual(['33.3333333333', '28.5714285714', '33.3333333333']);
    for (const { field } of ARC_FIELDS) {
      const shown = texts(editor, id)[ARC_FIELDS.findIndex((each) => each.field === field)]!;
      // Also when the text comes back from a calculation.
      const target = shapeTarget([nodeOf(editor, id)])!;
      expect(shapeEdit(target, field, shown), field).toBe('unchanged');
    }
    type(editor, id, 'start', '90');
    expect(shapeOf(editor, id)).toEqual({ kind: 'arc', start: 90, sweep: 200 / 7, ratio: 1 / 3 });
  });

  it('normalises the start of `withShownArc`, which hosts call too', () => {
    for (const flips of [
      {},
      { flipX: true },
      { flipY: true },
      { flipX: true, flipY: true },
    ] as const) {
      const shape = { kind: 'arc', start: 20, sweep: 100, ratio: 0, ...flips } as const;
      const next = withShownArc(shape, { start: -30, sweep: 100, ratio: 0 });
      expect(shownArc(next).start).toBe(330);
      expect(next.start).toBeGreaterThanOrEqual(0);
      expect(next.start).toBeLessThan(360);
    }
  });

  const step = (field: ArcField, value: number, press: number, shift = false) => {
    const shown = {
      start: 0,
      sweep: 360,
      ratio: 0,
      [field]: field === 'ratio' ? value / 100 : value,
    };
    const rule = arcFieldRule(shown, field);
    return stepNumber(value, press * (shift ? (rule.shiftSteps ?? 10) : 1), rule);
  };
  it.each<[ArcField, number, number, boolean, number]>([
    ['start', 10, 1, false, 11],
    ['start', 10, 1, true, 25],
    ['start', 350, 1, true, 359],
    ['start', 359, 1, false, 359],
    ['start', 0, -1, false, 0],
    ['start', 359.5, 1, false, 359.5],
    ['start', 359.5, -1, false, 358.5],
    ['sweep', 90, -1, true, 75],
    ['sweep', 350, 1, true, 360],
    ['sweep', 1, -1, false, 1],
    ['sweep', 0.5, -1, false, 0.5],
    ['sweep', 0.5, 1, false, 1.5],
    ['ratio', 50, 1, false, 51],
    ['ratio', 50, -1, true, 40],
    ['ratio', 95, 1, true, 99],
    ['ratio', 99.5, 1, false, 99.5],
    ['ratio', 0, -1, false, 0],
  ])('steps %s from %d by %d (Shift %s) to %d', (field, value, press, shift, next) => {
    expect(step(field, value, press, shift)).toBe(next);
  });
  it('steps the sides within 3 to 60', () => {
    expect(stepNumber(5, 1, NUMBERS.polygonSides)).toBe(6);
    expect(stepNumber(55, 10, NUMBERS.polygonSides)).toBe(60);
    expect(stepNumber(3, -1, NUMBERS.polygonSides)).toBe(3);
  });

  it('has a section for one ellipse, arc or polygon only', () => {
    const editor = newEditor();
    const legends = (ids: readonly string[]) => {
      ok(editor, { type: 'setSelection', ids: [...ids] });
      const html = renderToString(
        createElement(EditorProvider, { editor }, createElement(PropertyPanel)),
      );
      return ['Polygon', 'Arc'].filter((name) => html.includes(`<legend>${name}</legend>`));
    };
    const round = ellipse(editor);
    const slice = make(editor, { kind: 'arc', start: 0, sweep: 90, ratio: 0 });
    const five = make(editor, { kind: 'polygon', sides: 5 });
    const [plain] = ok(editor, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 50, 0, 0, 50],
    });
    const [square] = ok(editor, { type: 'createRectangle', frame: FRAME });
    expect(legends([round])).toEqual(['Arc']);
    expect(legends([slice])).toEqual(['Arc']);
    expect(legends([five])).toEqual(['Polygon']);
    for (const ids of [[plain!], [square!], [round, slice], [five, slice], []]) {
      expect(legends(ids)).toEqual([]);
    }
    // A layer inside an instance is edited through the instance, which has no such fields.
    const [symbol] = ok(editor, { type: 'createSymbol', ids: [slice] });
    const [copy] = ok(editor, { type: 'createInstance', symbol: symbol! });
    setInstanceFocus(editor, copy!, slice);
    expect(legends([copy!])).toEqual([]);
    expect(legends([slice])).toEqual(['Arc']);
    // An edit of the points ends the fields (E4), and undo brings them back.
    ok(editor, {
      type: 'movePathAnchors',
      id: five,
      anchors: [{ subpath: 0, anchor: 0 }],
      dx: 5,
      dy: 5,
    });
    expect(legends([five])).toEqual([]);
    ok(editor, { type: 'undo' });
    expect(legends([five])).toEqual(['Polygon']);
  });

  it('stands below Align and above the appearance, and not in PropertySections (V131-A15)', () => {
    const editor = newEditor();
    const legends = (component: typeof PropertyPanel | typeof PropertySections) =>
      [
        ...renderToString(
          createElement(EditorProvider, { editor }, createElement(component)),
        ).matchAll(/<legend[^>]*>([^<]*)<\/legend>/gu),
      ].map((match) => match[1]);
    for (const [name, id] of [
      ['Arc', ellipse(editor)],
      ['Arc', make(editor, { kind: 'arc', start: 0, sweep: 90, ratio: 0 })],
      ['Polygon', make(editor, { kind: 'polygon', sides: 5 })],
    ] as const) {
      ok(editor, { type: 'setSelection', ids: [id] });
      expect(legends(PropertyPanel).slice(0, 3)).toEqual(['Align', 'Transform', name]);
      expect(legends(PropertyPanel).indexOf('Fill')).toBeGreaterThan(2);
      expect(legends(PropertyPanel).filter((legend) => legend === name)).toHaveLength(1);
      expect(legends(PropertySections)).not.toContain(name);
    }
  });

  it('works while the points are edited, whose selection it clears', () => {
    const editor = newEditor();
    const id = make(editor, { kind: 'polygon', sides: 8 });
    ok(editor, { type: 'setTool', tool: 'select' });
    ok(editor, { type: 'enterPathEdit', id });
    ok(editor, { type: 'setPathSelection', anchors: [{ subpath: 0, anchor: 7 }] });
    type(editor, id, 'sides', '3');
    expect(editor.query({ type: 'pathEdit' })).toEqual({ id, anchors: [] });
    expect(shapeOf(editor, id)).toEqual({ kind: 'polygon', sides: 3 });
  });
});

describe('V131-A11 the type words of the layer list (L2)', () => {
  it('says polygon and ellipse, and path for a plain path', () => {
    const editor = newEditor();
    const add = (shape: ShapeRecipe) =>
      ok(editor, { type: 'createShape', frame: FRAME, shape })[0]!;
    const arc = add({ kind: 'arc', start: 0, sweep: 90, ratio: 0 });
    const five = add({ kind: 'polygon', sides: 5 });
    const { document, activePage } = editor.getSnapshot();
    const words = Object.fromEntries(
      layerRows(document, activePage, new Set(), []).map((row) => [row.id, row.typeName]),
    );
    expect(words).toEqual({ [arc]: 'ellipse', [five]: 'polygon' });
    const { shape: _shape, ...plain } = document.nodes[five] as Extract<NodeV8, { type: 'path' }>;
    void _shape;
    expect(layerTypeName(plain)).toBe('path');
  });
});
