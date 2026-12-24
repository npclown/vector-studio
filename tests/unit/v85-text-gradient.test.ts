import type { SceneGradient, SceneTextRun } from '@vector-studio/contracts';
import {
  parseDocument,
  serializeDocument,
  validateDocument,
  type Color,
  type DocumentV8,
  type Fill,
  type Gradient,
  type InstanceNodeV8,
  type Paint,
  type TextNodeV8,
  type TextRun,
} from '@vector-studio/model';
import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  svgToFragment,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { composePaint } from '../../packages/editor-core/src/projector.js';
import { exportPng } from '../../packages/react/src/export-image.js';
import { textRunStyle } from '../../packages/ui/src/property-model.js';
import {
  canvasTextStyle,
  readableTextStyle,
} from '../../apps/next-host/src/v25-text-colour-default.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-85 contract (docs/plans/viz-v85-text-gradient-contract.md), V85-A1, A2 (the projector), A5
// and A6. The fake layout port advances `a` to `z` by 0.5 em and a space by 0.25 em.

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access -- fixtures are edited as untyped JSON */
type Loose = Record<string, any>;

const RED: Color = { r: 1, g: 0, b: 0, a: 1 };
const GREEN: Color = { r: 0, g: 1, b: 0, a: 1 };
const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 };
const stops = (first = RED, last = BLUE) => [
  { offset: 0, color: first },
  { offset: 1, color: last },
];
/** Along x; its offset 0.1 does not survive `1 - (1 - e)`. */
const LINEAR: Gradient = {
  kind: 'linear',
  transform: [0.8, 0, 0, 1, 0.1, 0.3],
  stops: stops(),
  spread: 'pad',
};
const RADIAL: Gradient = { ...LINEAR, kind: 'radial', transform: [0.5, 0, 0, 0.5, 0.5, 0.5] };
const IMAGE = { kind: 'image', image: 'k', scaleMode: 'fill', scale: 1 };
const MIRRORED = [-0.8, 0, 0, 1, 0.9, 0.3];

const run = (text: string, color: Paint = LINEAR, more: Partial<TextRun> = {}): TextRun => ({
  text,
  family: 'Test',
  size: 10,
  color,
  ...more,
});

function editor(): Editor {
  const target = createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
  target.execute({ type: 'setViewportSize', width: 800, height: 600 });
  return target;
}
const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });

/** Runs a command; the document round trips after it, whatever the result. */
function execute(target: Editor, command: Command) {
  const result = target.execute(command);
  const text = serializeDocument(doc(target));
  const read = parseDocument(text);
  if (!read.ok) throw new Error(`${command.type}: ${read.code} ${read.path}`);
  expect(serializeDocument(read.document)).toBe(text);
  return result;
}
function ok(target: Editor, command: Command): readonly string[] {
  const result = execute(target, command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const failure = (target: Editor, command: Command) => {
  const result = execute(target, command);
  return result.ok ? null : { code: result.code, path: result.path };
};

const FRAME = { x: 0, y: 0, width: 80, height: 20 };
const text = (target: Editor, runs: readonly TextRun[] = [run('ab')], more: object = {}) =>
  ok(target, { type: 'createText', frame: FRAME, sizing: 'fixed', runs, ...more })[0]!;
const rect = (target: Editor, fill: Paint = GREEN) =>
  ok(target, { type: 'createRectangle', frame: { ...FRAME, y: 50 }, fill })[0]!;
const textOf = (target: Editor, id: string) => doc(target).nodes[id] as TextNodeV8;
const colors = (target: Editor, id: string) => textOf(target, id).runs.map(({ color }) => color);
const fillsOf = (target: Editor, id: string) => (doc(target).nodes[id] as Loose).fills as Fill[];
const flip = (target: Editor, id: string, axis: 'horizontal' | 'vertical' = 'horizontal') =>
  ok(target, { type: 'flipNodes', ids: [id], axis });
const style = (target: Editor, paint: Paint) =>
  ok(target, { type: 'createColorStyle', name: 'Style', paint })[0]!;
const bind = (target: Editor, id: string, ref: string, key: 'text' | 'fill' = 'text') =>
  ok(target, { type: 'bindProperty', ids: [id], key, ref: { style: ref } });
const transfer = (target: Editor, from: string, to: string) => {
  ok(target, { type: 'copyStyle', id: from });
  ok(target, { type: 'pasteStyle', ids: [to] });
};
/** An 80 by 40 symbol that holds one gradient text, and an instance of it. */
function instanced() {
  const target = editor();
  const [box] = ok(target, { type: 'createFrame', frame: { ...FRAME, height: 40 } });
  const label = text(target, [run('ab')]);
  ok(target, { type: 'moveNodes', ids: [label], parent: box!, index: 0 });
  ok(target, { type: 'createSymbol', ids: [box!] });
  const [instance] = ok(target, { type: 'createInstance', symbol: box! });
  return { target, instance: instance!, label };
}
const json = (target: Editor) => JSON.parse(serializeDocument(doc(target))) as Loose;

describe('V85-A1 the document', () => {
  it('writes a gradient run in one key order and reads it back', () => {
    const target = editor();
    const id = text(target);
    const source = serializeDocument(doc(target));
    expect(source.replaceAll(/\s+/g, '')).toContain(
      '"color":{"kind":"linear","transform":[0.8,0,0,1,0.1,0.3],"stops":[{"offset":0,"color":{"r":1,',
    );
    const value = JSON.parse(source) as Loose;
    value.nodes[id].runs[0].color = Object.fromEntries(
      Object.entries(value.nodes[id].runs[0].color as object).reverse(),
    );
    const read = validateDocument(value);
    expect(read.ok && serializeDocument(read.document)).toBe(source);
  });

  it('refuses an image and each malformed gradient at its path', () => {
    const target = editor();
    const id = text(target);
    const failing = (color: unknown) => {
      const value = json(target);
      value.nodes[id].runs[0].color = color;
      const read = validateDocument(value);
      return read.ok ? null : `${read.code} ${read.path.slice(`/nodes/${id}/runs/0`.length)}`;
    };
    const cases: [unknown, string][] = [
      [IMAGE, '/color'],
      [{ ...LINEAR, extra: 1 }, '/color'],
      [{ ...LINEAR, kind: 'conic' }, '/color/kind'],
      [{ ...LINEAR, spread: 'none' }, '/color/spread'],
      [{ ...LINEAR, stops: [] }, '/color/stops'],
      [{ ...LINEAR, stops: [{ offset: 2, color: RED }] }, '/color/stops/0/offset'],
      [{ ...LINEAR, transform: [0, 0, 0, 0, 0, 0] }, '/color/transform'],
      // A malformed colour keeps today's paths.
      [{ r: 1, g: 0, b: 0 }, '/color/a'],
      [{ ...RED, r: 2 }, '/color/r'],
      [null, '/color'],
    ];
    for (const [color, path] of cases) {
      expect(failing(color), JSON.stringify(color)).toBe(`document.invalid-field ${path}`);
    }
  });

  it('refuses a gradient in a fragment below v8', () => {
    const target = editor();
    const id = text(target);
    ok(target, { type: 'copy', ids: [id] });
    const written = String(target.query({ type: 'clipboard' }));
    const split = written.indexOf('\n') + 1;
    const paste = (change: (value: Loose) => void) => {
      const value = JSON.parse(written.slice(split)) as Loose;
      change(value);
      return failure(target, {
        type: 'paste',
        text: written.slice(0, split) + JSON.stringify(value),
      });
    };
    expect(paste(() => {})).toBeNull();
    const refused = paste((value) => {
      value.schemaVersion = 7;
      for (const node of Object.values<Loose>(value.nodes as Record<string, Loose>))
        delete node.blendMode;
    });
    expect(refused).toEqual({
      code: 'document.invalid-field',
      path: `/nodes/${id}/runs/0/color/r`,
    });
  });

  it('holds an override to the same rules: key order, paths and v8', () => {
    const { target, instance, label } = instanced();
    ok(target, { type: 'setInstanceText', id: instance, node: label, runs: [run('cd', RADIAL)] });
    const source = serializeDocument(doc(target));
    const value = JSON.parse(source) as Loose;
    const held = value.nodes[instance].textOverrides[label].runs[0] as Loose;
    held.color = Object.fromEntries(Object.entries(held.color as object).reverse());
    const read = validateDocument(value);
    expect(read.ok && serializeDocument(read.document)).toBe(source);
    held.color = { ...RADIAL, stops: [] };
    const path = `/nodes/${instance}/textOverrides/${label}/runs/0/color`;
    expect(validateDocument(value)).toMatchObject({ ok: false, path: `${path}/stops` });
    // Below v8 only the override's gradient is left to refuse.
    ok(target, { type: 'setTextStyle', id: label, start: 0, end: 2, style: { color: RED } });
    ok(target, { type: 'copy', ids: [instance] });
    const written = String(target.query({ type: 'clipboard' }));
    const split = written.indexOf('\n') + 1;
    const fragment = JSON.parse(written.slice(split)) as Loose;
    fragment.schemaVersion = 7;
    for (const node of Object.values<Loose>(fragment.nodes as Record<string, Loose>)) {
      delete node.blendMode;
      if ('fills' in node) {
        delete node.fills;
        node.fill = null;
      }
    }
    expect(
      failure(target, { type: 'paste', text: written.slice(0, split) + JSON.stringify(fragment) }),
    ).toEqual({ code: 'document.invalid-field', path: `${path}/r` });
  });

  it('merges adjacent runs with equal gradients', () => {
    const target = editor();
    const id = text(target, [run('ab', RED), run('cd', LINEAR)]);
    ok(target, { type: 'setTextStyle', id, start: 0, end: 2, style: { color: { ...LINEAR } } });
    expect(textOf(target, id).runs).toEqual([run('abcd')]);
    ok(target, {
      type: 'setTextStyle',
      id,
      start: 1,
      end: 2,
      style: { color: { ...LINEAR, spread: 'repeat' } },
    });
    expect(textOf(target, id).runs.map((entry) => entry.text)).toEqual(['a', 'b', 'cd']);
  });

  it('binds a gradient style to a text, resyncs, detaches and removes it', () => {
    const target = editor();
    const id = text(target, [run('ab', RED), run('cd', GREEN)]);
    const s = style(target, LINEAR);
    bind(target, id, s);
    expect(textOf(target, id).runs).toEqual([run('abcd')]);
    expect(textOf(target, id).bindings).toEqual({ text: { style: s } });
    for (const paint of [BLUE, RADIAL, LINEAR]) {
      ok(target, { type: 'updateColorStyle', id: s, paint });
      expect(colors(target, id)).toEqual([paint]);
      expect(textOf(target, id).bindings).toEqual({ text: { style: s } });
    }
    ok(target, { type: 'setTextStyle', id, start: 0, end: 1, style: { color: RED } });
    expect(textOf(target, id).bindings).toBeUndefined();
    ok(target, { type: 'undo' });
    ok(target, { type: 'removeColorStyle', id: s });
    expect(colors(target, id)).toEqual([LINEAR]);
    expect(textOf(target, id).bindings).toBeUndefined();
  });
});

/** The scene text runs the export scene holds for `id` (the projector's). */
function sceneRuns(target: Editor, id: string): readonly SceneTextRun[] {
  const scene = target.query({ type: 'exportScene', ids: [id] })!;
  return [...scene.nodes.values()].flatMap((node) => (node.kind === 'text' ? node.runs : []));
}

describe('V85-A2 the projector', () => {
  it("composes a run's gradient into the frame, one object for its runs and markers", () => {
    const target = editor();
    const id = text(target, [run('ab\ncd'), run('ef', RED)]);
    ok(target, { type: 'setSelection', ids: [id] });
    ok(target, { type: 'toggleTextList', list: 'bullet' });
    const { width, height } = textOf(target, id).frame;
    const gradients = sceneRuns(target, id).filter((entry) => 'kind' in entry.color);
    // Two markers and two lines.
    expect(gradients.length).toBeGreaterThanOrEqual(3);
    expect(new Set(gradients.map((entry) => entry.color)).size).toBe(1);
    expect(gradients[0]!.color).toEqual(composePaint(LINEAR, width, height));
    expect((gradients[0]!.color as SceneGradient).transform).toEqual([
      0.8 * width,
      0,
      0,
      height,
      0.1 * width,
      0.3 * height,
    ]);
  });

  it('takes the measured box of an automatic text', () => {
    const target = editor();
    const id = text(target, [run('abcd')], { sizing: 'autoWidth' });
    expect(textOf(target, id).frame.width).toBe(20);
    expect((sceneRuns(target, id)[0]!.color as SceneGradient).transform[0]).toBe(16);
  });

  it('takes a box without a width as 1 wide', () => {
    const target = editor();
    const id = text(target, [run('ab')], { frame: { ...FRAME, width: 0 } });
    expect(textOf(target, id).frame.width).toBe(0);
    expect(sceneRuns(target, id)[0]!.color).toEqual(composePaint(LINEAR, 1, FRAME.height));
  });

  it('leaves the gradient of a flipped text to its mirrored transform', () => {
    const target = editor();
    const id = text(target);
    const before = sceneRuns(target, id)[0]!.color;
    flip(target, id);
    expect(sceneRuns(target, id)[0]!.color).toEqual(before);
  });

  it('composes into the box a stretched instance gives its text', () => {
    const { target, instance, label } = instanced();
    ok(target, {
      type: 'setNodeProps',
      id: label,
      props: { constraints: { horizontal: 'startEnd', vertical: 'start' } },
    });
    const frame = doc(target).nodes[instance]!.frame;
    ok(target, {
      type: 'setFrames',
      frames: [{ id: instance, frame: { ...frame, width: 2 * frame.width } }],
    });
    expect(sceneRuns(target, instance)[0]!.color).toEqual(
      composePaint(LINEAR, 2 * FRAME.width, FRAME.height),
    );
  });

  it('draws the gradient of an instance and of its text override', () => {
    const { target, instance, label } = instanced();
    const kind = () =>
      sceneRuns(target, instance).map(({ color }) => 'kind' in color && color.kind);
    expect(kind()).toEqual(['linear']);
    ok(target, {
      type: 'setInstanceText',
      id: instance,
      node: label,
      runs: [run('cd', RADIAL)],
    });
    expect(kind()).toEqual(['radial']);
    expect(JSON.stringify((doc(target).nodes[instance] as InstanceNodeV8).textOverrides)).toContain(
      '"radial"',
    );
  });
});

describe('V85-A5 commands', () => {
  it('takes a gradient in every command with a run colour and refuses an image', () => {
    const target = editor();
    const id = text(target, [run('ab', RED)]);
    ok(target, { type: 'setText', id, start: 0, end: 2, text: 'abc', style: { color: RADIAL } });
    expect(colors(target, id)).toEqual([RADIAL]);
    expect(
      failure(target, {
        type: 'setTextStyle',
        id,
        start: 0,
        end: 1,
        style: { color: IMAGE as unknown as Paint },
      }),
    ).toMatchObject({ path: expect.stringContaining('/color') as string });
    const tool = { family: 'Test', size: 10, color: LINEAR };
    ok(target, { type: 'setTextToolStyle', style: tool });
    expect(target.getSnapshot().textStyle).toEqual(tool);
    const bad = { ...tool, color: { ...LINEAR, stops: [] } };
    expect(failure(target, { type: 'setTextToolStyle', style: bad })).toMatchObject({
      path: '/style/color/stops',
    });
    const { target: other, instance, label } = instanced();
    expect(
      failure(other, {
        type: 'setInstanceText',
        id: instance,
        node: label,
        runs: [run('x', bad.color)],
      }),
    ).toMatchObject({ path: expect.stringMatching(/\/runs\/0\/color\/stops$/u) as string });
    const start = (textStyle: typeof tool) =>
      createEditor({ textStyle, textLayout: createFakeTextLayout() });
    expect(start(tool).getSnapshot().textStyle).toEqual(tool);
    expect(() => start(bad)).toThrow(/color\/stops/u);
  });

  it('types in the gradient of the text before the caret', () => {
    const target = editor();
    const id = text(target, [run('ab'), run('cd', RED)]);
    ok(target, { type: 'enterTextEdit', id, anchor: 2, focus: 2 });
    ok(target, { type: 'input', event: { kind: 'textinput', text: 'x' } });
    expect(textOf(target, id).runs).toEqual([run('abx'), run('cd', RED)]);
  });

  it('samples the drawn gradient, a flipped text mirrored', () => {
    const target = editor();
    const id = text(target, [run('ab')]);
    const at = (x: number) => target.query({ type: 'sampleColor', point: { x, y: 10 } })!;
    // t = (x / 80 − 0.1) / 0.8.
    expect(at(24).b).toBeCloseTo(0.25, 6);
    flip(target, id);
    expect(textOf(target, id).flipX).toBe(true);
    expect(at(24).b).toBeCloseTo(0.75, 6);
    // Down the box: t = (y / 20 − 0.1) / 0.8, and from the other side once flipped vertically.
    const down = text(target, [run('ab', { ...LINEAR, transform: [0, 0.8, 1, 0, 0, 0.1] })]);
    ok(target, { type: 'setFrames', frames: [{ id: down, frame: { ...FRAME, y: 100 } }] });
    const below = (y: number) =>
      target.query({ type: 'sampleColor', point: { x: 40, y: 100 + y } })!.b;
    expect(below(6)).toBeCloseTo(0.25, 6);
    flip(target, down, 'vertical');
    expect(below(6)).toBeCloseTo(0.75, 6);
  });
});

describe('V85-A5 copy style', () => {
  it('goes from text to shape and from shape to text', () => {
    const target = editor();
    const a = text(target, [run('ab'), run('cd', RED)]);
    const b = rect(target);
    transfer(target, a, b);
    expect(fillsOf(target, b).map((entry) => entry.paint)).toEqual([LINEAR]);
    ok(target, { type: 'setFill', ids: [b], index: 0, patch: { paint: RADIAL, opacity: 0.5 } });
    transfer(target, b, a);
    const half = (color: Color) => ({ ...color, a: 0.5 });
    expect(colors(target, a)).toEqual([{ ...RADIAL, stops: stops(half(RED), half(BLUE)) }]);
  });

  it('mirrors for a flipped text, both ways', () => {
    const target = editor();
    const a = text(target);
    flip(target, a);
    const shape = rect(target);
    transfer(target, a, shape);
    const drawn = fillsOf(target, shape)[0]!.paint as Gradient;
    drawn.transform.forEach((lane, i) => expect(lane).toBeCloseTo(MIRRORED[i]!, 12));
    const b = text(target, [run('cd', RED)]);
    flip(target, b);
    transfer(target, shape, b);
    const back = colors(target, b)[0] as Gradient;
    back.transform.forEach((lane, i) => expect(lane).toBeCloseTo(LINEAR.transform[i]!, 12));
    flip(target, b, 'vertical');
    const c = text(target, [run('ef', RED)]);
    transfer(target, b, c);
    expect((colors(target, c)[0] as Gradient).transform[3]).toBeCloseTo(-1, 12);
  });

  it('keeps the colours and the binding of a flipped text pasted onto itself', () => {
    const target = editor();
    const s = style(target, LINEAR);
    const a = text(target, [run('ab', RED)]);
    bind(target, a, s);
    flip(target, a);
    const before = textOf(target, a);
    transfer(target, a, a);
    expect(textOf(target, a)).toEqual(before);
    expect(before.bindings).toEqual({ text: { style: s } });
  });

  it('carries a solid binding, or its absence, onto a flipped text of the same colour', () => {
    const target = editor();
    const s = style(target, RED);
    const bound = text(target, [run('ab', RED)]);
    bind(target, bound, s);
    const plain = text(target, [run('ab', RED)]);
    const mirrored = text(target, [run('x', RED)]);
    flip(target, mirrored);
    transfer(target, bound, mirrored);
    expect(textOf(target, mirrored).bindings).toEqual({ text: { style: s } });
    transfer(target, plain, mirrored);
    expect(textOf(target, mirrored).bindings).toBeUndefined();
  });

  it('leaves a text style (V-81) bound beside a gradient, also when pasted onto a flipped text', () => {
    const target = editor();
    const [named] = ok(target, {
      type: 'createTextStyle',
      name: 'Title',
      style: { family: 'Test', size: 30, weight: 700, letterSpacing: 1, lineHeight: 1.5 },
    });
    const a = text(target, [run('ab', RED)]);
    ok(target, { type: 'bindProperty', ids: [a], key: 'textStyle', ref: { style: named! } });
    ok(target, { type: 'setTextStyle', id: a, start: 0, end: 2, style: { color: LINEAR } });
    expect(textOf(target, a).bindings).toEqual({ textStyle: { style: named } });
    const b = text(target, [run('cd', RED)]);
    flip(target, b);
    transfer(target, a, b);
    expect(textOf(target, b).bindings).toEqual({ textStyle: { style: named } });
    expect(textOf(target, b).runs[0]).toMatchObject({ size: 30, weight: 700 });
    const { transform } = colors(target, b)[0] as Gradient;
    transform.forEach((lane, i) => expect(lane).toBeCloseTo(MIRRORED[i]!, 12));
  });

  it('carries a gradient style and a text style together', () => {
    const target = editor();
    const typography = { family: 'Test', size: 30, letterSpacing: 1, lineHeight: 1.5 };
    const [named] = ok(target, { type: 'createTextStyle', name: 'Title', style: typography });
    const s = style(target, LINEAR);
    const a = text(target, [run('ab', RED)]);
    bind(target, a, s);
    ok(target, { type: 'bindProperty', ids: [a], key: 'textStyle', ref: { style: named! } });
    ok(target, { type: 'copyStyle', id: a });
    // Both styles change between the copy and the paste.
    ok(target, { type: 'updateColorStyle', id: s, paint: RADIAL });
    ok(target, { type: 'updateTextStyle', id: named!, style: { size: 40 } });
    const b = text(target, [run('cd', RED)]);
    ok(target, { type: 'pasteStyle', ids: [b] });
    for (const id of [a, b]) {
      expect(textOf(target, id).bindings).toEqual({
        text: { style: s },
        textStyle: { style: named },
      });
      expect(textOf(target, id).runs[0]).toMatchObject({ size: 40, color: RADIAL });
    }
  });

  it("keeps an instance text's gradients when it follows a text style", () => {
    const { target, instance, label } = instanced();
    ok(target, {
      type: 'setInstanceText',
      id: instance,
      node: label,
      runs: [run('c', RADIAL), run('d', RED)],
    });
    const typography = { family: 'Test', size: 30, letterSpacing: 0, lineHeight: 1.2 };
    const [named] = ok(target, { type: 'createTextStyle', name: 'Title', style: typography });
    ok(target, { type: 'bindProperty', ids: [label], key: 'textStyle', ref: { style: named! } });
    const held = (doc(target).nodes[instance] as InstanceNodeV8).textOverrides[label]!.runs;
    expect(held.map(({ size, color }) => [size, color])).toEqual([
      [30, RADIAL],
      [30, RED],
    ]);
  });

  it('carries a binding only where the stored paint is the style', () => {
    const target = editor();
    const s = style(target, LINEAR);
    const bound = text(target);
    bind(target, bound, s);
    const plain = text(target, [run('x', RED)]);
    transfer(target, bound, plain);
    expect(textOf(target, plain).bindings).toEqual({ text: { style: s } });
    const mirrored = text(target, [run('x', RED)]);
    flip(target, mirrored);
    transfer(target, bound, mirrored);
    expect(textOf(target, mirrored).bindings).toBeUndefined();
    expect(colors(target, mirrored)[0]).not.toEqual(LINEAR);
    // From a flipped, bound text the copy holds a mirrored paint and no binding.
    flip(target, bound);
    const shape = rect(target);
    transfer(target, bound, shape);
    expect(doc(target).nodes[shape]!.bindings).toBeUndefined();
    // A solid style is the same on both sides.
    const solid = style(target, BLUE);
    bind(target, bound, solid);
    transfer(target, bound, mirrored);
    expect(textOf(target, mirrored).bindings).toEqual({ text: { style: solid } });
    // A bound shape fill reaches a text with its binding.
    bind(target, shape, s, 'fill');
    transfer(target, shape, plain);
    expect(textOf(target, plain).bindings).toEqual({ text: { style: s } });
  });
});

const exportSvg = (target: Editor, id: string) =>
  target.query({ type: 'exportSvg', ids: [id] }) as unknown as string;
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
const DEFS =
  '<linearGradient id="u" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="30" y2="0"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>' +
  '<linearGradient id="b" gradientTransform="translate(0.5 0)"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>' +
  '<linearGradient id="flat" x1="0" x2="0" y1="0" y2="0"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>';
/** Pastes SVG text into a fresh editor and returns its text nodes. */
function imported(source: string): TextNodeV8[] {
  const target = editor();
  ok(target, { type: 'paste', text: source });
  return Object.values(doc(target).nodes).filter((node) => node.type === 'text');
}

describe('V85-A5 SVG', () => {
  it('shares one gradient element between the runs and bars of one gradient', () => {
    const target = editor();
    const id = text(target, [run('ab\ncd', LINEAR, { underline: true }), run('e', RADIAL)]);
    const out = exportSvg(target, id);
    expect(out.match(/<linearGradient/g)).toHaveLength(1);
    expect(out.match(/<radialGradient/g)).toHaveLength(1);
    const [name] = /url\(#g\d+\)/.exec(out)!;
    // Two lines, each with its text and its underline.
    expect(out.split(`fill="${name}"`)).toHaveLength(5);
  });

  it('imports both gradient units into the unit box', () => {
    const at = (attributes: string) => {
      const [node] = imported(svg(`${DEFS}<text font-size="10" ${attributes}>abcd</text>`));
      return { node: node!, color: node!.runs[0]!.color as Gradient };
    };
    // The text is 20 wide from x 10, and the gradient runs from 10 to 30.
    const user = at('x="10" y="20" fill="url(#u)"');
    expect(user.node.frame.width).toBe(20);
    const height = user.node.frame.height;
    [1, 0, 0].forEach((lane, i) => expect(user.color.transform[i]).toBeCloseTo(lane, 9));
    expect(user.color.transform[3]).toBeCloseTo(20 / height, 9);
    expect(user.color.transform[4]).toBeCloseTo(0, 9);
    // The same under a transform of the text.
    const moved = at('x="10" y="20" fill="url(#u)" transform="translate(7 9) rotate(30) scale(2)"');
    moved.color.transform.forEach((lane, i) =>
      expect(lane).toBeCloseTo(user.color.transform[i]!, 6),
    );
    const box = at('x="10" y="20" fill="url(#b)" fill-opacity="0.5"');
    expect(box.color.transform).toEqual([1, 0, 0, 1, 0.5, 0]);
    expect(box.color.stops[0]!.color.a).toBe(0.5);
    expect(at('fill="url(#flat)"').color).toEqual(BLUE);
  });

  it('keeps tspan fills apart and merges runs that become equal', () => {
    const fills = (body: string) => imported(svg(DEFS + body))[0]!.runs;
    const mixed = fills('<text fill="red">a<tspan fill="url(#b)">b</tspan>c</text>');
    expect(mixed.map(({ text: value }) => value)).toEqual(['a', 'b', 'c']);
    expect(mixed.map(({ color }) => 'kind' in color)).toEqual([false, true, false]);
    // The two gradients are equal once both are in the unit box of the 10 by 12 frame at (0, −8).
    const equal =
      '<linearGradient id="p" gradientUnits="userSpaceOnUse" gradientTransform="matrix(10 0 0 12 0 -8)" x1="0" x2="1" y1="0" y2="0"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>' +
      '<linearGradient id="q"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>';
    const convert = (body: string) => {
      const result = svgToFragment(svg(equal + body), {
        layout: () => ({ width: 10, height: 12, baseline: 8 }),
      });
      if (!result.ok) throw new Error(result.code);
      const value = JSON.parse(result.fragment.slice(result.fragment.indexOf('\n') + 1)) as Loose;
      return Object.values<Loose>(value.nodes as Record<string, Loose>)[0]!.runs as TextRun[];
    };
    const merged = convert('<text fill="url(#p)">a<tspan fill="url(#q)">b</tspan></text>');
    expect(merged.map(({ text: value }) => value)).toEqual(['ab']);
  });

  it('does not merge a page-space gradient with a unit-box one of the same numbers', () => {
    const same =
      '<linearGradient id="p" gradientUnits="userSpaceOnUse" x1="0" x2="1" y1="0" y2="0"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>' +
      '<linearGradient id="q"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>';
    const [node] = imported(
      svg(`${same}<text font-size="10" fill="url(#p)">a<tspan fill="url(#q)">b</tspan></text>`),
    );
    expect(node!.runs.map(({ color }) => (color as Gradient).transform[0])).toEqual([
      expect.closeTo(0.1, 9),
      1,
    ]);
  });

  it('pastes bold text, gradient text and shapes together', () => {
    const [bold, colored] = imported(
      svg(
        `${DEFS}<rect width="10" height="10" fill="url(#b)"/><text y="20" font-weight="bold" text-decoration="underline">a</text><text y="40" fill="url(#u)">b</text>`,
      ),
    );
    expect(bold!.runs[0]).toMatchObject({ weight: 700, underline: true });
    expect(colored!.runs[0]!.color).toMatchObject({ kind: 'linear' });
  });

  it("reads back the export's own gradient text", () => {
    const target = editor();
    const id = text(target, [run('abcd')], { sizing: 'autoWidth' });
    const [node] = imported(exportSvg(target, id));
    const { transform } = node!.runs[0]!.color as Gradient;
    LINEAR.transform.forEach((lane, i) => expect(transform[i]).toBeCloseTo(lane, 4));
  });
});

describe('V85-E4 PNG', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('paints consecutive runs of one gradient through one mask, solid runs directly', async () => {
    const log: [canvas: number, name: string, ...rest: unknown[]][] = [];
    let canvases = 0;
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        readonly id = (canvases += 1);
        constructor(
          readonly width: number,
          readonly height: number,
        ) {}
        getContext() {
          const held: Loose = { canvas: this };
          return new Proxy(held, {
            get: (_, name: string) =>
              name in held
                ? (held[name] as unknown)
                : (...args: unknown[]) => {
                    log.push([this.id, name, ...args]);
                    return name.startsWith('create') ? { addColorStop: () => {} } : undefined;
                  },
          });
        }
        convertToBlob() {
          return Promise.resolve(new Blob(['png'], { type: 'image/png' }));
        }
      },
    );
    const target = editor();
    const id = text(target, [run('ab\ncd', LINEAR, { underline: true }), run('e', RED)]);
    await exportPng(target, { ids: [id] });
    const glyphs = log.filter(([, name]) => name === 'fillText');
    expect(glyphs.map(([, , value]) => value)).toEqual(['a', 'b', 'c', 'd', 'e']);
    const [mask] = glyphs[0]!;
    expect(glyphs.map(([canvas]) => canvas === mask)).toEqual([true, true, true, true, false]);
    expect(log.filter(([, name]) => name === 'createLinearGradient')).toHaveLength(1);
  });
});

describe('V85-A6 the panel', () => {
  const html = (target: Editor) =>
    renderToString(
      createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)),
    ).replaceAll('<!-- -->', '');
  const element = (page: string, label: string) =>
    new RegExp(`<(?:select|input|button)[^>]*aria-label="${label}"[^>]*>`, 'u').exec(page)?.[0] ??
    null;
  const shown = (
    runs: readonly TextRun[],
    more: (target: Editor, id: string) => void = () => {},
  ) => {
    const target = editor();
    const id = text(target, runs);
    ok(target, { type: 'setSelection', ids: [id] });
    more(target, id);
    return html(target);
  };
  const SOLID = ['Text colour', 'Text colour picker'];
  const GRADIENT = ['Text stop 1 colour', 'Text stop 2 offset', 'Text spread', 'Add text stop'];
  const present = (page: string, labels: readonly string[]) =>
    labels.map((label) => element(page, label) !== null);
  const all = [true, true, true, true];
  const nothing = [false, false, false, false];

  it('shows the controls of the type', () => {
    const solid = shown([run('ab', RED)]);
    expect(present(solid, SOLID)).toEqual([true, true]);
    expect(present(solid, GRADIENT)).toEqual(nothing);
    const linear = shown([run('ab')]);
    expect(present(linear, SOLID)).toEqual([false, false]);
    expect(present(linear, GRADIENT)).toEqual(all);
    expect(element(linear, 'Text angle')).not.toBeNull();
    expect(element(shown([run('ab', RADIAL)]), 'Text angle')).toBeNull();
    // Every control keeps the text edit selection while it has the focus (V85-U2).
    for (const label of [
      'Text type',
      'Text colour style',
      'Text angle',
      ...GRADIENT,
      'Remove text stop 1',
    ]) {
      expect(element(linear, label), label).toContain('data-text-edit-focus=""');
    }
  });

  it('shows mixed types, a selection, a caret, a bound text and several texts', () => {
    const mixed = shown([run('ab'), run('cd', RED)]);
    expect(element(mixed, 'Text type')).toContain('data-mixed="true"');
    expect(present(mixed, SOLID)).toEqual([false, false]);
    expect(present(mixed, GRADIENT)).toEqual(nothing);
    const edit = (anchor: number, focus: number) => (target: Editor, id: string) => {
      ok(target, { type: 'enterTextEdit', id, anchor, focus });
    };
    const selected = shown([run('ab'), run('cd', RED)], edit(0, 2));
    expect(present(selected, GRADIENT)).toEqual(all);
    expect(element(selected, 'Text spread')).not.toContain('disabled');
    const caret = shown([run('ab'), run('cd', RED)], edit(1, 1));
    for (const label of ['Text type', ...GRADIENT]) {
      expect(element(caret, label), label).toContain('disabled=""');
    }
    const bound = shown([run('ab', RED)], (target, id) => {
      bind(target, id, style(target, LINEAR));
    });
    expect(present(bound, GRADIENT)).toEqual(nothing);
    expect(bound).toContain('Style');
    const several = shown([run('ab')], (target, id) => {
      ok(target, { type: 'setSelection', ids: [id, text(target)] });
    });
    expect(element(several, 'Text type')).toContain('disabled=""');
    expect(present(several, GRADIENT)).toEqual(all);
  });

  it('shows the common fields of one type, and no stops when their numbers differ', () => {
    const three = [stops()[0]!, { offset: 0.5, color: GREEN }, stops()[1]!];
    const page = shown([run('ab'), run('cd', { ...LINEAR, stops: three })]);
    expect(element(page, 'Text type')).not.toContain('data-mixed');
    expect(present(page, ['Text stop 1 colour', 'Text stop 2 offset', 'Text spread'])).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('lists the paints of the runs', () => {
    const target = editor();
    const id = text(target, [run('ab'), run('cd', RED)]);
    expect(textRunStyle([textOf(target, id)], null).paints).toEqual([LINEAR, RED]);
  });

  it('leaves a gradient tool style alone (V85-U4)', () => {
    const target = editor();
    const tool = { family: 'Test', size: 10, color: LINEAR };
    const page = doc(target).pages[0]!.id;
    expect(readableTextStyle(doc(target), page, { x: 0, y: 0 }, tool)).toBeNull();
    expect(canvasTextStyle(tool)).toBeNull();
  });
});
