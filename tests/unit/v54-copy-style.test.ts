import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type EditorEvent,
  type EditorOptions,
  type Modifiers,
} from '@vector-studio/editor-core';
import {
  serializeDocument,
  validateDocument,
  type BindingKey,
  type BindingRef,
  type DocumentV8,
  type Effect,
  type Fill,
  type InstanceNodeV8,
  type NodeV8,
  type Paint,
  type Stroke,
  type TextNodeV8,
  type TextRun,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { contextMenuItems } from '../../packages/ui/src/context-menu-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';

// V-54 contract (docs/plans/viz-v54-copy-style-contract.md), V54-A01 to A06.

const color = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a });
const RED = color(1, 0, 0);
const GREEN = color(0, 1, 0);
const BLUE = color(0, 0, 1);
const GRADIENT: Paint = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: BLUE },
  ],
  spread: 'pad',
};
const fill = (paint: Fill['paint'], more: Partial<Fill> = {}): Fill => ({
  paint,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
  ...more,
});
const STROKE: Stroke = {
  color: GREEN,
  width: 3,
  cap: 'round',
  join: 'bevel',
  miterLimit: 4,
  dash: { pattern: [4, 2], phase: 1 },
};
const SHADOW: Effect = {
  kind: 'dropShadow',
  visible: true,
  color: color(0, 0, 0, 0.5),
  offsetX: 1,
  offsetY: 2,
  radius: 3,
};
const LOOK = {
  fills: [fill(RED), fill(BLUE, { opacity: 0.5, blendMode: 'multiply' })],
  stroke: STROKE,
  opacity: 0.6,
  cornerRadii: [1, 2, 3, 4],
  blendMode: 'screen',
} as const;

const editor = (options: Partial<EditorOptions> = {}) =>
  createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    ...options,
  });

const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const undoDepth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
/** A node with every field readable, whatever its type. */
const node = (target: Editor, id: string) =>
  doc(target).nodes[id]! as NodeV8 & {
    fills: readonly Fill[];
    stroke: Stroke | null;
    cornerRadii: readonly number[];
    runs: readonly TextRun[];
  };

function run(target: Editor, command: Command) {
  const result = target.execute(command);
  expect(validateDocument(JSON.parse(serializeDocument(doc(target)))).ok).toBe(true);
  return result;
}
function ok(target: Editor, command: Command): readonly string[] {
  const result = run(target, command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const FRAME = { x: 10, y: 20, width: 40, height: 30 };
const rect = (target: Editor, frame = FRAME) => ok(target, { type: 'createRectangle', frame })[0]!;
const text = (target: Editor, runs: readonly TextRun[], more: object = {}) =>
  ok(target, { type: 'createText', frame: FRAME, runs, ...more })[0]!;
const textRun = (value: string, more: Partial<TextRun> = {}): TextRun => ({
  text: value,
  family: 'sans-serif',
  size: 16,
  color: GREEN,
  ...more,
});
const styleOf = (target: Editor, id: string, style: object) =>
  ok(target, { type: 'setStyle', ids: [id], style });
const addShadow = (target: Editor, id: string) => {
  ok(target, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
  const { kind: _kind, ...patch } = SHADOW;
  void _kind;
  ok(target, { type: 'setEffect', ids: [id], index: 0, patch });
};
/** Copies the style of `from` and pastes it onto `to`. */
const transfer = (target: Editor, from: string, ...to: string[]) => {
  expect(ok(target, { type: 'copyStyle', id: from })).toEqual([from]);
  ok(target, { type: 'pasteStyle', ids: to });
};
/** One node of every type but text and instance. */
const shapes = (target: Editor) => {
  const make = (command: object) => ok(target, command as Command)[0]!;
  return {
    line: make({ type: 'createLine', start: { x: 0, y: 0 }, end: { x: 9, y: 9 } }),
    ellipse: make({ type: 'createEllipse', frame: FRAME }),
    frame: make({ type: 'createFrame', frame: FRAME }),
    path: make({
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 40, 0, 40, 30],
    }),
    group: make({ type: 'groupNodes', ids: [rect(target), rect(target)], kind: 'group' }),
  };
};

describe('V54-A01 shapes', () => {
  it('copies every part between rectangles and keeps the rest', () => {
    const target = editor();
    const a = rect(target);
    const b = rect(target, { x: 100, y: 5, width: 7, height: 8 });
    styleOf(target, a, LOOK);
    addShadow(target, a);
    ok(target, { type: 'setNodeProps', id: b, props: { name: 'B' } });
    ok(target, { type: 'rotateNodes', ids: [b], angle: 0.5 });
    ok(target, { type: 'setLayerState', ids: [b], locked: true, visible: false });
    const before = node(target, b);
    transfer(target, a, b);
    const { opacity, blendMode, effects, fills, stroke, cornerRadii } = node(target, a);
    expect(node(target, b)).toEqual({
      ...before,
      ...{ opacity, blendMode, effects, fills, stroke, cornerRadii },
    });
    expect(node(target, b)).toMatchObject({ ...LOOK, effects: [SHADOW], name: 'B', locked: true });
  });

  it('empties fills, stroke and effects', () => {
    const target = editor();
    const a = rect(target);
    const b = rect(target);
    styleOf(target, a, { fills: [], stroke: null });
    styleOf(target, b, LOOK);
    addShadow(target, b);
    transfer(target, a, b);
    expect(node(target, b)).toMatchObject({ fills: [], stroke: null, effects: [], opacity: 1 });
  });

  it('gives other types what they have, and keeps a line visible (S2)', () => {
    const target = editor();
    const a = rect(target);
    styleOf(target, a, { ...LOOK, blendMode: 'normal' });
    const s = shapes(target);
    transfer(target, a, ...Object.values(s));
    for (const id of [s.ellipse, s.frame, s.path]) {
      expect(node(target, id)).toMatchObject({ fills: LOOK.fills, stroke: STROKE, opacity: 0.6 });
    }
    // V87-E4: a frame takes a rectangle's radii.
    expect(node(target, s.frame).cornerRadii).toEqual(LOOK.cornerRadii);
    for (const id of [s.ellipse, s.path]) {
      expect(node(target, id)).not.toHaveProperty('cornerRadii');
    }
    expect(node(target, s.line)).toMatchObject({ stroke: STROKE, opacity: 0.6 });
    expect(node(target, s.line)).not.toHaveProperty('fills');
    expect(node(target, s.group)).toMatchObject({ opacity: 0.6, blendMode: 'passThrough' });
    expect(node(target, s.group)).not.toHaveProperty('stroke');

    styleOf(target, a, { stroke: null, opacity: 1 });
    transfer(target, a, s.line, s.path);
    expect(node(target, s.line)).toMatchObject({ stroke: STROKE, opacity: 1 });
    expect(node(target, s.path).stroke).toBeNull();
  });

  it('leaves what the source type lacks', () => {
    const target = editor();
    const a = rect(target);
    const s = shapes(target);
    styleOf(target, a, LOOK);
    styleOf(target, s.line, { stroke: { color: BLUE, width: 9 } });
    transfer(target, s.line, a);
    expect(node(target, a)).toMatchObject({
      fills: LOOK.fills,
      cornerRadii: LOOK.cornerRadii,
      stroke: node(target, s.line).stroke,
      opacity: 1,
    });
    transfer(target, s.group, a);
    expect(node(target, a)).toMatchObject({ fills: LOOK.fills, blendMode: 'normal' });
    transfer(target, s.ellipse, a);
    expect(node(target, a).cornerRadii).toEqual(LOOK.cornerRadii);
    for (const id of [s.path, s.frame, s.ellipse]) {
      styleOf(target, id, { fills: [fill(GREEN)], stroke: STROKE, opacity: 0.2 });
      const b = rect(target);
      styleOf(target, b, { cornerRadii: [5, 5, 5, 5] });
      transfer(target, id, b);
      expect(node(target, b)).toMatchObject({
        fills: [fill(GREEN)],
        stroke: STROKE,
        opacity: 0.2,
        // V87-E4: a square frame's style squares a rectangle.
        cornerRadii: id === s.frame ? [0, 0, 0, 0] : [5, 5, 5, 5],
      });
    }
  });

  it('copies arrows between lines only', () => {
    const target = editor();
    const { line } = shapes(target);
    const other = shapes(target).line;
    ok(target, {
      type: 'setNodeProps',
      id: line,
      props: { startArrow: 'line', endArrow: 'triangle' },
    });
    transfer(target, line, other);
    expect(node(target, other)).toMatchObject({ startArrow: 'line', endArrow: 'triangle' });
    transfer(target, rect(target), other);
    expect(node(target, other)).toMatchObject({ startArrow: 'line', endArrow: 'triangle' });
  });

  it('maps the blend mode by S3, component sets included', () => {
    const target = editor();
    const leaf = rect(target);
    const { frame, group } = shapes(target);
    const symbols = [rect(target), rect(target)].map(
      (id) => ok(target, { type: 'createSymbol', ids: [id] })[0]!,
    );
    const set = ok(target, { type: 'combineAsVariants', ids: symbols })[0]!;
    expect(node(target, set).blendMode).toBe('passThrough');
    const cases = [
      [set, 'passThrough', leaf, 'normal'],
      [set, 'passThrough', frame, 'passThrough'],
      [leaf, 'normal', frame, 'passThrough'],
      [leaf, 'normal', set, 'passThrough'],
      [leaf, 'multiply', set, 'multiply'],
      [frame, 'normal', leaf, 'normal'],
      [frame, 'normal', group, 'normal'],
      [frame, 'normal', set, 'normal'],
      [group, 'screen', leaf, 'screen'],
    ] as const;
    for (const [from, mode, to, expected] of cases) {
      if (node(target, from).blendMode !== mode) styleOf(target, from, { blendMode: mode });
      transfer(target, from, to);
      expect(node(target, to).blendMode, `${node(target, from).type} ${mode}`).toBe(expected);
    }
  });
});

describe('V54-A02 text', () => {
  it('colours a text by the topmost visible fill', () => {
    const target = editor();
    const a = rect(target);
    const cases: [readonly Fill[], object][] = [
      [[fill(RED)], RED],
      [[fill(GREEN), fill(color(0, 0, 1, 0.5), { opacity: 0.5 })], color(0, 0, 1, 0.25)],
      [[fill(RED), fill(BLUE, { visible: false })], RED],
      [[fill(RED), fill(GRADIENT)], GRADIENT],
      [[], GREEN],
    ];
    for (const [fills, expected] of cases) {
      const id = text(target, [textRun('ab'), textRun('cd', { size: 20 })]);
      const frame = node(target, id).frame;
      styleOf(target, a, { fills, opacity: 0.5 });
      transfer(target, a, id);
      expect(node(target, id).runs.map((entry) => entry.color)).toEqual([expected, expected]);
      expect(node(target, id).runs.map((entry) => entry.size)).toEqual([16, 20]);
      expect(node(target, id)).toMatchObject({ frame, opacity: 0.5 });
    }
  });

  it('fills a shape with the text colour', () => {
    const target = editor();
    const a = rect(target);
    styleOf(target, a, LOOK);
    transfer(target, text(target, [textRun('a', { color: BLUE }), textRun('b')]), a);
    expect(node(target, a)).toMatchObject({ fills: [fill(BLUE)], stroke: STROKE, opacity: 1 });
  });

  it('gives a text the first run style and the paragraph props, laid out again', () => {
    const target = editor();
    const from = text(target, [
      textRun('x', { family: 'serif', size: 40, color: BLUE, weight: 700 }),
      textRun('y', { italic: true }),
    ]);
    ok(target, {
      type: 'setTextProps',
      id: from,
      align: 'right',
      letterSpacing: 0.1,
      lineHeight: 2,
    });
    const to = text(target, [textRun('ab', { underline: true }), textRun('cd', { italic: true })]);
    const fixed = text(target, [textRun('ab')], { sizing: 'fixed' });
    const before = [node(target, to), node(target, fixed)];
    transfer(target, from, to, fixed);
    const restyled = { family: 'serif', size: 40, color: BLUE, weight: 700 };
    expect(node(target, to)).toMatchObject({
      align: 'right',
      letterSpacing: 0.1,
      lineHeight: 2,
      sizing: (before[0] as unknown as TextNodeV8).sizing,
    });
    expect(node(target, to).runs).toEqual([{ text: 'abcd', ...restyled }]);
    expect(node(target, to).frame.width).toBeGreaterThan(before[0]!.frame.width);
    expect(node(target, fixed).frame).toEqual(before[1]!.frame);
    expect(node(target, fixed).runs).toEqual([{ text: 'ab', ...restyled }]);
    ok(target, { type: 'undo' });
    expect(node(target, to)).toEqual(before[0]);
  });

  it('needs the port only for a new layout', () => {
    const source = editor();
    const from = text(source, [textRun('x', { size: 40 })]);
    const to = text(source, [textRun('ab')]);
    const recoloured = text(source, [textRun('x', { color: BLUE, underline: true })]);
    const shape = rect(source);
    const bare = createEditor({ document: doc(source) });
    ok(bare, { type: 'copyStyle', id: shape });
    ok(bare, { type: 'pasteStyle', ids: [to] });
    // Only the colour and the underline differ: no new layout.
    ok(bare, { type: 'copyStyle', id: recoloured });
    ok(bare, { type: 'pasteStyle', ids: [to] });
    expect(node(bare, to).runs).toEqual([textRun('ab', { color: BLUE, underline: true })]);
    // A new size needs one, and the failure refuses every target.
    ok(bare, { type: 'copyStyle', id: from });
    const before = doc(bare);
    expect(run(bare, { type: 'pasteStyle', ids: [shape, to] })).toMatchObject({
      ok: false,
      code: 'editor.no-text-layout',
    });
    expect(doc(bare)).toBe(before);
  });
});

/** A symbol with one inner rectangle, and `count` instances of it. */
function withInstances(target: Editor, count: number) {
  const inner = rect(target);
  const symbol = ok(target, { type: 'createSymbol', ids: [inner] })[0]!;
  const instances = Array.from(
    { length: count },
    () => ok(target, { type: 'createInstance', symbol })[0]!,
  );
  return { inner, symbol, instances };
}
const overrides = (target: Editor, id: string) =>
  (node(target, id) as unknown as InstanceNodeV8).overrides;

describe('V54-A03 instances', () => {
  it('reads what an instance draws and writes the root override', () => {
    const target = editor();
    const { inner, symbol, instances } = withInstances(target, 2);
    const [a, b] = instances as [string, string];
    const plain = rect(target);
    styleOf(target, symbol, { fills: [fill(RED)], stroke: STROKE });
    addShadow(target, symbol);
    transfer(target, a, plain);
    expect(node(target, plain)).toMatchObject({
      fills: [fill(RED)],
      stroke: STROKE,
      effects: [SHADOW],
      blendMode: 'normal',
    });

    ok(target, {
      type: 'setInstanceOverride',
      id: a,
      node: inner,
      props: { opacity: 0.3 },
    });
    styleOf(target, plain, { fills: [fill(BLUE)], opacity: 0.4 });
    transfer(target, plain, a);
    // The stroke equals the symbol's own, so only the fills are overridden.
    expect(overrides(target, a)).toEqual({
      [inner]: { opacity: 0.3 },
      [symbol]: { fills: [fill(BLUE)] },
    });
    // The same shadow as the symbol's: the instance keeps following it.
    expect(node(target, a)).toMatchObject({ opacity: 0.4, effects: [] });

    transfer(target, a, b);
    expect(overrides(target, b)).toEqual({ [symbol]: { fills: [fill(BLUE)] } });
    styleOf(target, plain, { fills: [fill(RED)] });
    transfer(target, plain, a, b);
    expect(overrides(target, a)).toEqual({ [inner]: { opacity: 0.3 } });
    expect(overrides(target, b)).toBeUndefined();
  });

  it("keeps following the symbol's effects", () => {
    const target = editor();
    const { symbol, instances } = withInstances(target, 2);
    const [a, b] = instances as [string, string];
    addShadow(target, symbol);
    const depth = undoDepth(target);
    transfer(target, a, a, b);
    expect(undoDepth(target)).toBe(depth);
    addShadow(target, a);
    ok(target, { type: 'setEffect', ids: [a], index: 0, patch: { radius: 9 } });
    transfer(target, a, b);
    expect(node(target, b).effects).toEqual(node(target, a).effects);
    transfer(target, symbol, b);
    expect(node(target, b).effects).toEqual([]);
  });

  it('compares with the symbol after the paste, in either order', () => {
    for (const flip of [false, true]) {
      const target = editor();
      const { symbol, instances } = withInstances(target, 1);
      const plain = rect(target);
      styleOf(target, plain, LOOK);
      const ids = [symbol, instances[0]!];
      transfer(target, plain, ...(flip ? ids.reverse() : ids));
      expect(node(target, symbol).fills).toEqual(LOOK.fills);
      expect(overrides(target, instances[0]!)).toBeUndefined();
    }
  });

  it("makes an image fill an instance's override (V-68)", () => {
    const target = editor();
    const { symbol, instances } = withInstances(target, 1);
    const [image] = ok(target, {
      type: 'insertImages',
      assets: [makeAsset(1, 8, 8)],
      at: { x: 0, y: 0 },
    });
    styleOf(target, image!, { stroke: STROKE });
    transfer(target, image!, instances[0]!);
    const { fills, stroke } = node(target, image!);
    expect(overrides(target, instances[0]!)).toEqual({ [symbol]: { fills, stroke } });
  });
});

describe('V54-A04 bindings and images', () => {
  const style = (target: Editor, paint: Paint, name = 'S') =>
    ok(target, { type: 'createColorStyle', name, paint })[0]!;
  const number = (target: Editor, value: number) =>
    ok(target, { type: 'createVariable', name: 'V', kind: 'number', value })[0]!;
  const bind = (target: Editor, id: string, key: BindingKey, ref: BindingRef | null) =>
    ok(target, { type: 'bindProperty', ids: [id], key, ref });

  it('keeps bindings, at the current value', () => {
    const target = editor();
    const a = rect(target);
    const b = rect(target);
    styleOf(target, a, { ...LOOK, blendMode: 'normal' });
    const brand = style(target, RED);
    const half = number(target, 0.5);
    bind(target, a, 'fill', { style: brand });
    bind(target, a, 'stroke', { style: brand });
    for (const key of ['opacity', 'strokeWidth', 'cornerRadius'] as const) {
      bind(target, a, key, { variable: half });
    }
    ok(target, { type: 'copyStyle', id: a });
    ok(target, { type: 'updateColorStyle', id: brand, paint: GREEN });
    ok(target, {
      type: 'updateVariable',
      id: half,
      values: { [doc(target).variables!.mode]: 0.25 },
    });
    ok(target, { type: 'pasteStyle', ids: [b] });
    expect(node(target, b).bindings).toEqual(node(target, a).bindings);
    expect(Object.keys(node(target, b).bindings!)).toHaveLength(5);
    expect(node(target, b)).toMatchObject({
      opacity: 0.25,
      cornerRadii: [0.25, 0.25, 0.25, 0.25],
      stroke: { width: 0.25, color: GREEN },
    });
    expect(node(target, b).fills).toEqual(node(target, a).fills);

    // Removed since: the copied value stays, unbound.
    ok(target, { type: 'removeColorStyle', id: brand });
    const c = rect(target);
    ok(target, { type: 'pasteStyle', ids: [c] });
    expect(node(target, c).fills.at(-1)!.paint).toEqual(RED);
    expect(Object.keys(node(target, c).bindings!)).toEqual([
      'opacity',
      'strokeWidth',
      'cornerRadius',
    ]);
  });

  it('crosses between text and fill, only for the paint as it is', () => {
    const target = editor();
    const brand = style(target, RED);
    const a = rect(target);
    bind(target, a, 'fill', { style: brand });
    const t = text(target, [textRun('ab')]);
    transfer(target, a, t);
    expect(node(target, t).bindings).toEqual({ text: { style: brand } });
    const b = rect(target);
    transfer(target, t, b);
    expect(node(target, b).bindings).toEqual({ fill: { style: brand } });

    ok(target, { type: 'setFill', ids: [a], index: 0, patch: { opacity: 0.5 } });
    transfer(target, a, t);
    expect(node(target, t).bindings).toBeUndefined();
    expect(node(target, t).runs[0]!.color).toEqual(color(1, 0, 0, 0.5));
  });

  it("removes the target's binding of a written part and keeps the others", () => {
    const target = editor();
    const brand = style(target, RED);
    const [a, b] = [rect(target), rect(target)];
    const { line } = shapes(target);
    bind(target, b, 'fill', { style: brand });
    bind(target, b, 'stroke', { style: brand });
    // An equal but unbound fill unbinds the target too.
    styleOf(target, a, { fills: [fill(RED)] });
    transfer(target, line, b);
    expect(node(target, b).bindings).toEqual({ fill: { style: brand } });
    transfer(target, a, b);
    expect(node(target, b).bindings).toBeUndefined();
  });

  it("copies a bound symbol's look from its instance", () => {
    const target = editor();
    const brand = style(target, RED);
    const { symbol, instances } = withInstances(target, 1);
    const a = instances[0]!;
    bind(target, symbol, 'fill', { style: brand });
    bind(target, symbol, 'stroke', { style: brand });
    const b = rect(target);
    transfer(target, a, b);
    expect(node(target, b).bindings).toEqual({ fill: { style: brand }, stroke: { style: brand } });
    ok(target, {
      type: 'setInstanceOverride',
      id: a,
      node: symbol,
      props: { fills: [fill(BLUE)] },
    });
    transfer(target, a, b);
    expect(node(target, b).bindings).toEqual({ stroke: { style: brand } });
    expect(node(target, b).fills).toEqual([fill(BLUE)]);
  });

  it('drops the bindings on a load, whatever the IDs', () => {
    const target = createEditor({});
    const a = rect(target);
    const brand = style(target, RED);
    bind(target, a, 'fill', { style: brand });
    const other = createEditor({});
    const b = rect(other);
    expect(style(other, BLUE)).toBe(brand);
    ok(target, { type: 'copyStyle', id: a });
    ok(target, { type: 'loadDocument', document: doc(other) });
    ok(target, { type: 'pasteStyle', ids: [b] });
    expect(node(target, b).fills.at(-1)!.paint).toEqual(RED);
    expect(node(target, b).bindings).toBeUndefined();
  });

  it('carries an image after its layer is deleted', () => {
    const target = editor();
    const asset = makeAsset(1, 8, 8);
    const [image] = ok(target, { type: 'insertImages', assets: [asset], at: { x: 0, y: 0 } });
    const b = rect(target);
    const t = text(target, [textRun('a')]);
    ok(target, { type: 'copyStyle', id: image! });
    const { fills } = node(target, image!);
    const images = doc(target).images;
    ok(target, { type: 'deleteNodes', ids: [image!] });
    expect(doc(target).images).toBeUndefined();
    ok(target, { type: 'pasteStyle', ids: [t] });
    expect(doc(target).images).toBeUndefined();
    ok(target, { type: 'pasteStyle', ids: [b] });
    expect(node(target, b).fills).toEqual(fills);
    expect(doc(target).images).toEqual(images);
  });
});

const none: Modifiers = { shift: false, ctrl: false, alt: false, meta: false };
const press = (target: Editor, key: string, code: string, modifiers: Partial<Modifiers>) =>
  target.execute({
    type: 'input',
    event: { kind: 'keydown', key, code, modifiers: { ...none, ...modifiers } },
  });

describe('V54-A05 commands and keys', () => {
  it('checks its arguments', () => {
    const target = editor();
    const a = rect(target);
    const fails = (command: object, code: string, path?: string) =>
      expect(run(target, command as Command)).toEqual({
        ok: false,
        code,
        ...(path === undefined ? {} : { path }),
      });
    fails({ type: 'pasteStyle', ids: 5 }, 'editor.empty-clipboard');
    fails({ type: 'copyStyle', id: 5 }, 'editor.invalid-command', '/id');
    fails({ type: 'copyStyle', id: 'none' }, 'editor.unknown-node');
    expect(target.query({ type: 'hasCopiedStyle' })).toBe(false);
    ok(target, { type: 'copyStyle', id: a });
    for (const ids of [5, null, [], [a, a]]) {
      fails({ type: 'pasteStyle', ids }, 'editor.invalid-command', '/ids');
    }
    fails({ type: 'pasteStyle', ids: [a, 'none'] }, 'editor.unknown-node');
    const page = ok(target, { type: 'addPage' })[0]!;
    ok(target, { type: 'setActivePage', id: page });
    fails({ type: 'copyStyle', id: a }, 'editor.unknown-node');
    fails({ type: 'pasteStyle', ids: [a] }, 'editor.unknown-node');
  });

  it('copies only from one selected node, and reports the first copy once', () => {
    const target = editor();
    const [a, b] = [rect(target), rect(target)];
    const events: EditorEvent[] = [];
    target.subscribe((event) => events.push(event));
    const depth = undoDepth(target);
    for (const ids of [[], [a, b]]) {
      ok(target, { type: 'setSelection', ids });
      expect(ok(target, { type: 'copyStyle' })).toEqual([]);
    }
    expect(target.getSnapshot().hasCopiedStyle).toBe(false);
    ok(target, { type: 'setSelection', ids: [a] });
    expect(ok(target, { type: 'copyStyle' })).toEqual([a]);
    expect(ok(target, { type: 'copyStyle' })).toEqual([a]);
    expect(target.getSnapshot().hasCopiedStyle).toBe(true);
    expect(
      events.filter((event) => event.type === 'session' && event.field === 'hasCopiedStyle'),
    ).toHaveLength(1);
    expect(undoDepth(target)).toBe(depth);
  });

  it('pastes onto the unlocked selection as one step, and none for no change', () => {
    const target = editor();
    const [a, b, c, d] = [rect(target), rect(target), rect(target), rect(target)];
    const group = ok(target, { type: 'groupNodes', ids: [d], kind: 'group' })[0]!;
    ok(target, { type: 'setLayerState', ids: [c, group], locked: true });
    styleOf(target, a, LOOK);
    ok(target, { type: 'copyStyle', id: a });
    // The copy is a value: a later edit of the source does not reach it.
    styleOf(target, a, { opacity: 1 });
    const before = doc(target);
    const depth = undoDepth(target);
    ok(target, { type: 'setSelection', ids: [b, c, d] });
    ok(target, { type: 'pasteStyle' });
    expect([b, c, d].map((id) => node(target, id).opacity)).toEqual([0.6, 1, 1]);
    expect(target.query({ type: 'selection' })).toEqual([b, c, d]);
    ok(target, { type: 'pasteStyle' });
    expect(undoDepth(target)).toBe(depth + 1);
    ok(target, { type: 'setSelection', ids: [c] });
    ok(target, { type: 'pasteStyle' });
    expect(undoDepth(target)).toBe(depth + 1);
    ok(target, { type: 'undo' });
    expect(doc(target)).toEqual(before);
    // Listed IDs apply to a locked node, and to several at once in one step.
    ok(target, { type: 'pasteStyle', ids: [b, c, d] });
    expect([b, c, d].map((id) => node(target, id).opacity)).toEqual([0.6, 0.6, 0.6]);
    expect(undoDepth(target)).toBe(depth + 1);
  });

  it('reads the live node during a drag, survives undo and leaves the drag alone', () => {
    const target = editor();
    const a = rect(target);
    styleOf(target, a, LOOK);
    const pointer = (kind: 'pointerdown' | 'pointermove' | 'pointerup', x: number) =>
      target.execute({ type: 'input', event: { kind, point: { x, y: 35 }, modifiers: none } });
    ok(target, { type: 'setSnapping', enabled: false });
    pointer('pointerdown', 30);
    pointer('pointermove', 50);
    expect(node(target, a).frame.x).toBe(30);
    ok(target, { type: 'copyStyle', id: a });
    pointer('pointermove', 60);
    pointer('pointerup', 60);
    expect(node(target, a).frame.x).toBe(40);
    ok(target, { type: 'undo' });
    expect(node(target, a).frame.x).toBe(10);
    expect(target.query({ type: 'hasCopiedStyle' })).toBe(true);
    const b = rect(target);
    ok(target, { type: 'pasteStyle', ids: [b] });
    expect(node(target, b)).toMatchObject(LOOK);
  });

  it('works on another page, beside the clipboard', () => {
    const target = editor();
    const a = rect(target);
    styleOf(target, a, LOOK);
    ok(target, { type: 'copyStyle', id: a });
    const plain = rect(target);
    ok(target, { type: 'copy', ids: [plain] });
    const clipboard = target.query({ type: 'clipboard' });
    ok(target, { type: 'copyStyle', id: a });
    expect(target.query({ type: 'clipboard' })).toBe(clipboard);
    ok(target, { type: 'setActivePage', id: ok(target, { type: 'addPage' })[0]! });
    const pasted = ok(target, { type: 'paste' });
    expect(node(target, pasted[0]!).opacity).toBe(1);
    ok(target, { type: 'pasteStyle' });
    expect(node(target, pasted[0]!)).toMatchObject(LOOK);
  });

  it.each([
    ['other', { ctrl: true, alt: true }, 'c', 'v'],
    ['mac', { meta: true, alt: true }, 'ç', '√'],
  ] as const)('runs from the default chords on %s', (platform, modifiers, copy, paste) => {
    const target = editor({ platform });
    const [a, b] = [rect(target), rect(target)];
    styleOf(target, a, LOOK);
    ok(target, { type: 'setSelection', ids: [b] });
    expect(press(target, paste, 'KeyV', modifiers)).toEqual({
      ok: false,
      code: 'editor.empty-clipboard',
      consumed: true,
    });
    ok(target, { type: 'setSelection', ids: [] });
    expect(press(target, copy, 'KeyC', modifiers)).toEqual({ ok: true, ids: [], consumed: true });
    ok(target, { type: 'setSelection', ids: [a] });
    expect(press(target, copy, 'KeyC', modifiers)).toEqual({ ok: true, ids: [a], consumed: true });
    ok(target, { type: 'setSelection', ids: [b] });
    expect(press(target, paste, 'KeyV', modifiers)).toMatchObject({ ok: true, consumed: true });
    expect(node(target, b)).toMatchObject(LOOK);
  });

  it.each([
    ['other', { ctrl: true, alt: true }],
    ['mac', { meta: true, alt: true }],
  ] as const)('does nothing in text edit mode on %s', (platform, modifiers) => {
    const target = editor({ platform });
    const id = text(target, [textRun('ab')]);
    ok(target, { type: 'enterTextEdit', id });
    press(target, 'c', 'KeyC', modifiers);
    expect(target.query({ type: 'hasCopiedStyle' })).toBe(false);
    ok(target, { type: 'copyStyle', id: rect(target) });
    ok(target, { type: 'enterTextEdit', id });
    const before = doc(target);
    press(target, 'v', 'KeyV', modifiers);
    expect(doc(target)).toBe(before);
  });

  it('can be unbound', () => {
    const target = editor({ keymap: [{ chord: 'Mod+Alt+C', action: null }] });
    ok(target, { type: 'setSelection', ids: [rect(target)] });
    expect(press(target, 'c', 'KeyC', { ctrl: true, alt: true }).consumed).toBe(false);
    expect(target.query({ type: 'hasCopiedStyle' })).toBe(false);
  });
});

describe('V54-A06 context menu', () => {
  const group = (target: Editor) =>
    // By its first item: V-104 put the "Copy as" group before it.
    contextMenuItems({ snapshot: target.getSnapshot(), point: { x: 0, y: 0 } }).find(
      ([entry]) => entry!.testId === 'context-copy-style',
    )!;
  const enabled = (target: Editor) =>
    group(target)
      .filter((entry) => entry.testId !== 'context-paste-replace')
      .map((entry) => !entry.disabled);

  it('offers both in their own group, with shortcuts and commands', () => {
    const target = editor();
    const [a, b, c] = [rect(target), rect(target), rect(target)];
    styleOf(target, a, LOOK);
    ok(target, { type: 'setSelection', ids: [a] });
    expect(group(target).map(({ testId, label, shortcut }) => [testId, label, shortcut])).toEqual([
      ['context-copy-style', 'Copy style', 'Ctrl+Alt+C'],
      ['context-paste-style', 'Paste style', 'Ctrl+Alt+V'],
      // V-156 contract, V156-M1: next to it, and without a shortcut.
      ['context-paste-replace', 'Paste to replace', null],
    ]);
    expect(enabled(target)).toEqual([true, false]);
    const execute = (command: Command) => target.execute(command);
    expect(group(target)[0]!.run!(execute)?.ok).toBe(true);
    ok(target, { type: 'setSelection', ids: [b, c] });
    expect(enabled(target)).toEqual([false, true]);
    expect(group(target)[1]!.run!(execute)?.ok).toBe(true);
    expect([b, c].map((id) => node(target, id).opacity)).toEqual([0.6, 0.6]);
  });

  it('disables paste when every selected node is locked', () => {
    const target = editor();
    const [a, b, c] = [rect(target), rect(target), rect(target)];
    const parent = ok(target, { type: 'groupNodes', ids: [c], kind: 'group' })[0]!;
    ok(target, { type: 'setLayerState', ids: [b, parent], locked: true });
    ok(target, { type: 'copyStyle', id: a });
    ok(target, { type: 'setSelection', ids: [b, c] });
    expect(enabled(target)).toEqual([false, false]);
    ok(target, { type: 'setSelection', ids: [a, b, c] });
    expect(enabled(target)).toEqual([false, true]);
  });
});
