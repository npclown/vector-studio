import type { RenderNodeSnapshot, SceneAffine, SceneTextRun } from '@vector-studio/contracts';
import {
  parseDocument,
  sameTextStyle,
  serializeDocument,
  TEXT_WEIGHTS,
  type Color,
  type DocumentV8,
  type InstanceNodeV8,
  type TextNodeV8,
  type TextRun,
  type TextWeight,
} from '@vector-studio/model';
import { RetainedSceneMirror } from '@vector-studio/renderer-core';
import { EditorProvider, PropertySections } from '@vector-studio/ui';
import { createElement, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { textContent } from '../../packages/editor-core/src/projector.js';
import { svgToFragment } from '../../packages/editor-core/src/svg-import.js';
import { replaceParagraphs, TextLayoutCache } from '../../packages/editor-core/src/text.js';
import {
  getTextLocalBounds,
  GlyphAtlasPlan,
  planTextFrame,
  TEXT_INSTANCE_FLOATS,
} from '../../packages/renderer-core/src/text-atlas.js';
import { nodeEquals } from '../../packages/renderer-core/src/scene-validation.js';
import { ascentKey } from '../../packages/text-dom/src/tree.js';
import { runDeclarations } from '../../packages/text-dom/src/style.js';
import { checkRequest } from '../../packages/text-dom/src/validate.js';
import { textRunStyle } from '../../packages/ui/src/property-model.js';
import { FakeRaster, textNode } from '../support/e28-text-harness.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { v6Node, v8Node } from '../support/schema-v7.js';

// V-70 contract (docs/plans/viz-v70-text-formatting-contract.md): the document fields (V70-A1),
// font weights (A2) and the strikethrough (the R1 and R2 parts of A5, E1, E2, E6 and E8, U1, U2).
// Layouts come from the fake port: `a` to `z` advance 0.5 em; no style changes an advance.

const black: Color = { r: 0, g: 0, b: 0, a: 1 };
type Traits = {
  weight?: TextWeight;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
};
const bullet = { list: 'bullet' } as const;

const run = (text: string, traits: Record<string, unknown> & Traits = {}, size = 10): TextRun => ({
  text,
  family: 'Test',
  size,
  color: black,
  ...traits,
});

function node(id: string, runs: readonly TextRun[], props: Record<string, unknown> = {}) {
  return v8Node({
    id,
    name: id,
    parent: 'p1',
    frame: { x: 10, y: 20, width: 100, height: 12 },
    rotation: 0,
    constraints: { horizontal: 'start', vertical: 'start' },
    opacity: 1,
    visible: true,
    type: 'text',
    runs,
    sizing: 'autoWidth',
    align: 'left',
    letterSpacing: 0,
    lineHeight: 1.2,
    ...props,
  });
}

function doc(nodes: ReturnType<typeof node>[]): DocumentV8 {
  return {
    schemaVersion: 8,
    id: 'doc',
    pages: [{ id: 'p1', name: 'Page 1', children: nodes.map((n) => n.id) }],
    nodes: Object.fromEntries(nodes.map((n) => [n.id as string, n])),
  } as unknown as DocumentV8;
}

const parse = (value: unknown) => parseDocument(JSON.stringify(value));
function parsed(value: ReturnType<typeof node>): TextNodeV8 {
  const result = parse(doc([value]));
  if (!result.ok) throw new Error(`${result.code} ${result.path}`);
  const text = serializeDocument(result.document);
  const again = parseDocument(text);
  expect(again.ok && serializeDocument(again.document)).toBe(text);
  return result.document.nodes[value.id as string] as TextNodeV8;
}
const invalidAt = (value: ReturnType<typeof node>, path: string) =>
  expect(parse(doc([value])), path).toMatchObject({
    ok: false,
    code: 'document.invalid-field',
    path: `/nodes/t${path}`,
  });

describe('V70-A1 document', () => {
  it('keeps the weight and the strikethrough in key order and drops their defaults', () => {
    const [first, second] = parsed(
      node('t', [
        run('a', { strikethrough: true, underline: true, weight: 300 }),
        run('b', { weight: 400, strikethrough: false }),
      ]),
    ).runs;
    const keys = ['text', 'family', 'size', 'color'];
    expect(Object.keys(first!)).toEqual([...keys, 'weight', 'underline', 'strikethrough']);
    expect(Object.keys(second!)).toEqual(keys);
    for (const weight of TEXT_WEIGHTS) {
      const stored = parsed(node('t', [run('a', { weight })])).runs[0]!.weight;
      expect(stored).toBe(weight === 400 ? undefined : weight);
    }
  });

  it('reads the older bold as 700, never writes it, and refuses both keys', () => {
    expect(parsed(node('t', [run('a', { bold: true })])).runs).toEqual([run('a', { weight: 700 })]);
    expect(parsed(node('t', [run('a', { bold: false })])).runs).toEqual([run('a')]);
    for (const bold of [true, false]) {
      invalidAt(node('t', [run('a', { bold, weight: 700 })]), '/runs/0/bold');
    }
    invalidAt(node('t', [run('a', { bold: 1 })]), '/runs/0/bold');
  });

  it('refuses a bad weight or flag at its path', () => {
    for (const weight of [0, 450, 1000, '700', null]) {
      invalidAt(node('t', [run('a', { weight: weight as never })]), '/runs/0/weight');
    }
    invalidAt(node('t', [run('a', { strikethrough: 1 as never })]), '/runs/0/strikethrough');
  });

  it('keeps the vertical alignment after the line height and drops top', () => {
    const keys = Object.keys(parsed(node('t', [run('a')], { verticalAlign: 'middle' })));
    expect(keys.indexOf('verticalAlign')).toBe(keys.indexOf('lineHeight') + 1);
    expect(parsed(node('t', [run('a')], { verticalAlign: 'bottom' })).verticalAlign).toBe('bottom');
    expect(parsed(node('t', [run('a')], { verticalAlign: 'top' }))).not.toHaveProperty(
      'verticalAlign',
    );
    for (const value of ['center', null, 1]) {
      invalidAt(node('t', [run('a')], { verticalAlign: value }), '/verticalAlign');
    }
  });

  it('keeps one entry per paragraph, only when one has a list', () => {
    const text = [run('a\n'), run('b', { weight: 700 })];
    const kept = parsed(node('t', text, { verticalAlign: 'middle', paragraphs: [{}, bullet] }));
    expect(kept.paragraphs).toEqual([{}, bullet]);
    const keys = Object.keys(kept);
    expect(keys.indexOf('paragraphs')).toBe(keys.indexOf('verticalAlign') + 1);
    expect(parsed(node('t', text, { paragraphs: [{}, {}] }))).not.toHaveProperty('paragraphs');
    for (const value of [[], [bullet], [{}, {}, bullet], null, 'bullet', {}]) {
      invalidAt(node('t', text, { paragraphs: value }), '/paragraphs');
    }
    invalidAt(node('t', text, { paragraphs: [{}, null] }), '/paragraphs/1');
    invalidAt(node('t', text, { paragraphs: [{}, { list: 'numbers' }] }), '/paragraphs/1/list');
    expect(parse(doc([node('t', text, { paragraphs: [{}, { level: 1 }] })])).ok).toBe(false);
  });

  it('refuses the keys before v8', () => {
    const old = (value: ReturnType<typeof node>) =>
      parse({
        ...doc([]),
        schemaVersion: 6,
        pages: [{ id: 'p1', name: 'P', children: ['t'] }],
        nodes: { t: v6Node(value) },
      }).ok;
    expect(old(node('t', [run('a')]))).toBe(true);
    expect(old(node('t', [run('a', { weight: 300 })]))).toBe(false);
    expect(old(node('t', [run('a', { strikethrough: true })]))).toBe(false);
    expect(old(node('t', [run('a')], { verticalAlign: 'middle' }))).toBe(false);
    expect(old(node('t', [run('a')], { paragraphs: [bullet] }))).toBe(false);
  });

  it('refuses the keys in a v7 document and a fragment below v8, overrides included', () => {
    const source = editor([node('t', [run('a')])]);
    const symbol = done(source, { type: 'createSymbol', ids: ['t'] });
    const instance = done(source, {
      type: 'createInstance',
      symbol,
      parent: 'p1',
      x: 200,
      y: 200,
    } as unknown as Command);
    done(source, { type: 'setInstanceText', id: instance, node: 't', runs: [run('b')] });
    source.execute({ type: 'copy', ids: [instance] });
    const written = String(source.query({ type: 'clipboard' }));
    const split = written.indexOf('\n') + 1;
    type Loose = Record<string, unknown> & {
      type?: string;
      runs: object[];
      textOverrides: { t: { runs: object[] } };
    };
    type Change = (instance_: Loose, text: Loose) => void;
    const paste = (version: number, change: Change) => {
      const body = JSON.parse(written.slice(split)) as Record<string, Record<string, Loose>>;
      const all = Object.values(body)
        .flatMap((map) => (typeof map === 'object' ? Object.values(map) : []))
        .filter((value) => typeof value.type === 'string');
      if (version < 8) for (const value of all) delete value.blendMode;
      change(
        all.find((value) => value.type === 'instance')!,
        all.find((value) => value.type === 'text')!,
      );
      return editor([]).execute({
        type: 'paste',
        text: written.slice(0, split) + JSON.stringify({ ...body, schemaVersion: version }),
      });
    };
    expect(paste(7, () => undefined).ok).toBe(true);
    const onRun = (value: object): Change => {
      return (_, text) => void Object.assign(text.runs[0]!, value);
    };
    const changes: [string, Change][] = [
      ['/runs/0/weight', onRun({ weight: 300 })],
      ['/runs/0/bold', onRun({ bold: true })],
      ['/runs/0/italic', onRun({ italic: true })],
      ['/runs/0/strikethrough', onRun({ strikethrough: false })],
      ['/verticalAlign', (_, text) => (text.verticalAlign = 'middle')],
      ['/paragraphs', (_, text) => (text.paragraphs = [bullet])],
      [
        '/textOverrides/t/runs/0/weight',
        ({ textOverrides }) => void Object.assign(textOverrides.t.runs[0]!, { weight: 300 }),
      ],
    ];
    for (const [path, change] of changes) {
      expect(paste(8, change).ok, path).toBe(true);
      const refused = paste(7, change);
      expect(refused, path).toMatchObject({ ok: false, code: 'document.invalid-field' });
      expect(!refused.ok && refused.path?.endsWith(path), path).toBe(true);
    }
    const seven = (extra: Traits) => {
      const { blendMode: _blend, ...text } = node('t', [run('a', extra)]);
      void _blend;
      return parse({ ...doc([text]), schemaVersion: 7 }).ok;
    };
    expect(seven({})).toBe(true);
    expect(seven({ weight: 300 })).toBe(false);
  });

  it('compares styles by weight and strikethrough', () => {
    expect(sameTextStyle(run('a'), run('b', { weight: 400, strikethrough: false }))).toBe(true);
    expect(sameTextStyle(run('a', { weight: 500 }), run('b', { weight: 600 }))).toBe(false);
    expect(sameTextStyle(run('a'), run('b', { strikethrough: true }))).toBe(false);
  });

  it('gives an instance text the lists of its source, shorter or longer (V70-S5)', () => {
    const target = editor([node('t', [run('a\nb')], { paragraphs: [{}, bullet] })]);
    const symbol = done(target, { type: 'createSymbol', ids: ['t'] });
    const instance = done(target, {
      type: 'createInstance',
      symbol,
      parent: 'p1',
      x: 200,
      y: 200,
    } as unknown as Command);
    const listsOf = (text: string) => {
      done(target, { type: 'setInstanceText', id: instance, node: 't', runs: [run(text)] });
      const stored = target.query({ type: 'node', id: instance }) as InstanceNodeV8;
      expect(Object.keys(stored.textOverrides.t!)).toEqual(['runs']);
      ids(target.execute({ type: 'detachInstances', ids: [instance] }));
      const copy = Object.values(target.getSnapshot().document.nodes).find(
        (n): n is TextNodeV8 => n.type === 'text' && n.id !== 't',
      )!;
      expect(copy.runs[0]!.text).toBe(text);
      target.execute({ type: 'undo' });
      return copy.paragraphs;
    };
    expect(listsOf('x')).toBeUndefined();
    expect(listsOf('x\ny')).toEqual([{}, bullet]);
    expect(listsOf('x\ny\nz\n')).toEqual([{}, bullet, bullet, bullet]);
  });
});

describe('V70-A2 weights in layout and raster', () => {
  const others = TEXT_WEIGHTS.filter((weight) => weight !== 400);
  const request = (weight: unknown) =>
    ({
      runs: [{ text: 'a', family: 'A', size: 10, ...(weight === undefined ? {} : { weight }) }],
      width: null,
      align: 'left',
      letterSpacing: 0,
      lineHeight: 1.2,
    }) as unknown as Parameters<typeof checkRequest>[0];

  it('declares each weight but 400 and keeps the ascents apart', () => {
    const style = { fontList: '"A"', size: 10, letterSpacing: 0, lineHeight: 1.2 };
    const declared = (extra: object) =>
      runDeclarations({ ...style, ...extra }).find(([name]) => name === 'font-weight');
    expect(declared({})).toBeUndefined();
    for (const weight of others) expect(declared({ weight })).toEqual(['font-weight', `${weight}`]);
    expect(new Set(TEXT_WEIGHTS.map((weight) => ascentKey('"A"', 10, weight))).size).toBe(9);
  });

  it('refuses every other value in a request', () => {
    for (const weight of [undefined, ...others]) {
      expect(() => checkRequest(request(weight))).not.toThrow();
    }
    for (const weight of [400, 450, '700', null, true]) {
      expect(() => checkRequest(request(weight)), String(weight)).toThrow(TypeError);
    }
  });

  it('asks the port once per weight, not per strikethrough', () => {
    const port = createFakeTextLayout();
    const cache = new TextLayoutCache(port);
    const layout = (traits: Traits) =>
      cache.layout(node('t', [run('a', traits)]) as unknown as TextNodeV8);
    layout({});
    layout({ strikethrough: true });
    layout({ weight: 400 });
    expect(port.layoutCalls).toBe(1);
    for (const weight of others) layout({ weight });
    expect(port.layoutCalls).toBe(9);
  });

  it('keeps the atlas entries of each weight and slant apart', () => {
    const port = new FakeRaster();
    const base = textNode('t', [['a', 10]]);
    if (base.kind !== 'text') throw new Error('text');
    const faces = others.flatMap((weight) => [{ weight }, { weight, italic: true as const }]);
    const leaf = {
      ...base,
      runs: [{}, ...faces].map((face) => ({ ...base.runs[0]!, ...face })),
    };
    planTextFrame(new GlyphAtlasPlan(port), [{ id: 't', node: leaf, world }], true, camera, target);
    expect(port.requests).toHaveLength(17);
    expect(port.requests.map(({ weight }) => weight)).toEqual([
      undefined,
      ...others.flatMap((weight) => [weight, weight]),
    ]);
  });
});

const target = { generation: 1, width: 640, height: 360, devicePixelRatio: 1 };
const camera = { position: { x: 0, y: 0 }, zoom: 1 };
const world: SceneAffine = [1, 0, 0, 1, 0, 0];

describe('V70-A5 strikethrough in the scene', () => {
  const scene = (runs: readonly TextRun[]) => {
    const text = node('t', runs) as unknown as TextNodeV8;
    return textContent(text, new TextLayoutCache(createFakeTextLayout()).layout(text)).runs;
  };
  const mirror = (extra: object) =>
    new RetainedSceneMirror(undefined, {
      pathNodes: 'unsupported',
      textNodes: 'supported',
    }).replaceSnapshot({
      identity: { documentId: 'd', pageId: 'p' },
      revision: 1,
      nodes: [
        {
          ...textNode('t', []),
          runs: [
            {
              fontList: '"A"',
              size: 10,
              color: black,
              clusters: [{ text: 'a', x: 0, y: 8, advance: 5 }],
              ...extra,
            },
          ],
        } as unknown as RenderNodeSnapshot,
      ],
      rootOrder: ['t'],
    }).status;

  it('spans its run without the hanging spaces of the line', () => {
    const runs = scene([run('ab', { weight: 900 }), run('cd ', { strikethrough: true })]);
    expect(runs.map(({ weight, strikethrough }) => ({ weight, strikethrough }))).toEqual([
      { weight: 900, strikethrough: undefined },
      { weight: undefined, strikethrough: { x: 10, width: 10 } },
    ]);
    expect(scene([run('ab', { weight: 400 })])[0]).not.toHaveProperty('weight');
  });

  it('validates the weight and the bar', () => {
    expect(mirror({ weight: 300, strikethrough: { x: 0, width: 5 } })).toBe('applied');
    for (const bad of [
      { weight: 400 },
      { weight: 450 },
      { weight: '700' },
      { bold: true },
      { strikethrough: true },
      { strikethrough: { x: 0, width: 0 } },
      { strikethrough: { x: 0, width: 5 }, clusters: [] },
    ]) {
      expect(mirror(bad), JSON.stringify(bad)).not.toBe('applied');
    }
  });

  it('sees a change of the weight or the strikethrough alone', () => {
    const scene_ = (extra: Partial<SceneTextRun>) => {
      const base = textNode('t', [['a', 0]]);
      if (base.kind !== 'text') throw new Error('text');
      return { ...base, runs: [{ ...base.runs[0]!, ...extra }] };
    };
    const states: Partial<SceneTextRun>[] = [
      {},
      { weight: 500 },
      { weight: 600 },
      { strikethrough: { x: 0, width: 5 } },
      { strikethrough: { x: 0, width: 4 } },
      { strikethrough: { x: 1, width: 5 } },
    ];
    states.forEach((a, i) =>
      states.forEach((b, j) => expect(nodeEquals(scene_(a), scene_(b)), `${i} ${j}`).toBe(i === j)),
    );
  });

  function plan(extra: Partial<SceneTextRun>, matrix = world, size = 20) {
    const base = textNode('t', [['a', 10]], { size, color: { r: 1, g: 0, b: 0, a: 1 } });
    if (base.kind !== 'text') throw new Error('text');
    const leaf = { ...base, runs: [{ ...base.runs[0]!, ...extra }] };
    const { instances } = planTextFrame(
      new GlyphAtlasPlan(new FakeRaster()),
      [{ id: 't', node: leaf, world: matrix }],
      true,
      camera,
      target,
    );
    const records = Array.from({ length: instances.length / TEXT_INSTANCE_FLOATS }, (_, i) => [
      ...instances.subarray(i * TEXT_INSTANCE_FLOATS, (i + 1) * TEXT_INSTANCE_FLOATS),
    ]);
    return { records, bound: getTextLocalBounds(leaf)! };
  }

  it('draws the bar after the glyphs, the underline before them', () => {
    const bar = { x: 10, width: 20 };
    const { records } = plan({ underline: bar, strikethrough: bar });
    expect(records.map((record) => record[11])).toEqual([2, 0, 2]);
    // Baseline 20: the rise 6.6 rounds to 7, the thickness 1.2 to 1; the quad is 1 px larger.
    expect(records[2]!.slice(0, 6)).toEqual([9, 12, 22, 0, 0, 3]);
    // The rise is at least one pixel.
    expect(plan({ strikethrough: bar }, world, 1).records.at(-1)!.slice(0, 6)).toEqual([
      9, 18, 22, 0, 0, 3,
    ]);
  });

  it('maps the bar under a rotation and adds it to the bound', () => {
    const { records } = plan({ strikethrough: { x: 0, width: 10 } }, [0, 1, -1, 0, 100, 0]);
    // The top-left (0, 13.4) maps to (86.6, 0); the height 1.2 runs along −x.
    [87.6, -1, 0, 12, -3.2, 0, 0, 0, 12, 3.2, 0, 2].forEach((value, lane) => {
      expect(records.at(-1)![lane], `lane ${lane}`).toBeCloseTo(value, 4);
    });
    const { bound } = plan({ strikethrough: { x: -50, width: 200 } });
    expect([bound.minX, bound.maxX]).toEqual([-50, 150]);
  });
});

function editor(nodes = [node('t', [run('ab cd')])], options = {}): Editor {
  return createEditor({
    document: doc(nodes),
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    ...options,
  });
}
function ids(result: ReturnType<Editor['execute']>): readonly string[] {
  if (!result.ok) throw new Error(`${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const done = (target_: Editor, command: Command) => ids(target_.execute(command))[0]!;
const textOf = (target_: Editor, id = 't') => target_.query({ type: 'node', id }) as TextNodeV8;
const traitsOf = (target_: Editor) =>
  textOf(target_).runs.map(({ text, weight, strikethrough }) => [text, weight, strikethrough]);
const edit = (target_: Editor, anchor: number, focus = anchor) =>
  target_.execute({ type: 'enterTextEdit', id: 't', anchor, focus });
const press = (target_: Editor, key: string, extra: Record<string, unknown> = {}) =>
  target_.execute({
    type: 'input',
    event: {
      kind: 'keydown',
      key,
      modifiers: { shift: true, ctrl: true, alt: false, meta: false },
      ...extra,
    },
  });

describe('V70-A6 commands and keys', () => {
  it('sets and clears a weight and a strikethrough, one step each', () => {
    const target_ = editor();
    const set = (style: object) =>
      target_.execute({ type: 'setTextStyle', id: 't', start: 0, end: 2, style });
    expect(set({ weight: 300, strikethrough: true }).ok).toBe(true);
    expect(traitsOf(target_)).toEqual([
      ['ab', 300, true],
      [' cd', undefined, undefined],
    ]);
    expect(set({ weight: 400, strikethrough: false }).ok).toBe(true);
    expect(textOf(target_).runs).toEqual([run('ab cd')]);
    expect(target_.getSnapshot().history.undoDepth).toBe(2);
  });

  it('refuses bad values and bold wherever a style is given', () => {
    const cases = [
      [{ weight: 450 }, '/style/weight'],
      [{ weight: '700' }, '/style/weight'],
      [{ weight: null }, '/style/weight'],
      [{ weight: undefined }, '/style/weight'],
      [{ strikethrough: 1 }, '/style/strikethrough'],
      [{ bold: true }, '/style/bold'],
    ] as const;
    const target_ = editor();
    const whole = { family: 'Test', size: 10, color: black };
    for (const [style, path] of cases) {
      const failure = { ok: false, code: 'editor.invalid-command', path };
      const range = { id: 't', start: 0, end: 2, style };
      for (const command of [
        { type: 'setTextStyle', ...range },
        { type: 'setText', ...range, text: 'x' },
        { type: 'setTextToolStyle', style: { ...whole, ...style } },
      ]) {
        expect(target_.execute(command as unknown as Command), command.type).toMatchObject(failure);
      }
    }
    expect(() => editor(undefined, { textStyle: { ...whole, weight: 450 } })).toThrow();
    const create = (extra: object) =>
      target_.execute({
        type: 'createText',
        frame: { x: 0, y: 0, width: 10, height: 10 },
        runs: [{ ...run('a'), ...extra }],
      });
    expect(create({ weight: 450 })).toMatchObject({ ok: false, code: 'document.invalid-field' });
    expect(textOf(target_, ids(create({ bold: true }))[0]).runs[0]!.weight).toBe(700);
  });

  it('bold is a weight of 600 or more: on sets 700, off 400', () => {
    const target_ = editor([node('t', [run('ab', { weight: 600 }), run('cd', { weight: 900 })])]);
    edit(target_, 0, 4);
    const toggle = () => target_.execute({ type: 'toggleTextStyle', key: 'bold' });
    toggle();
    expect(traitsOf(target_)).toEqual([['abcd', undefined, undefined]]);
    toggle();
    expect(traitsOf(target_)).toEqual([['abcd', 700, undefined]]);
    const light = editor([node('t', [run('ab', { weight: 500 }), run('cd', { weight: 900 })])]);
    edit(light, 0, 4);
    light.execute({ type: 'toggleTextStyle', key: 'bold' });
    expect(traitsOf(light)).toEqual([['abcd', 700, undefined]]);
    // At a caret in semibold text the typing style turns bold off.
    const caret = editor([node('t', [run('ab', { weight: 600 })])]);
    edit(caret, 2);
    caret.execute({ type: 'toggleTextStyle', key: 'bold' });
    expect(caret.getSnapshot().textEdit!.typing).toEqual({ weight: 400 });
  });

  it('Mod+Shift+X strikes through, in and outside edit mode, also while composing', () => {
    const target_ = editor();
    edit(target_, 0, 2);
    expect(press(target_, 'X', { code: 'KeyX' })).toMatchObject({ ok: true, consumed: true });
    expect(traitsOf(target_)[0]).toEqual(['ab', undefined, true]);
    expect(press(target_, 'ㅌ', { code: 'KeyX' })).toMatchObject({ ok: true, consumed: true });
    expect(traitsOf(target_)).toEqual([['ab cd', undefined, undefined]]);
    target_.execute({ type: 'exitTextEdit' });
    target_.execute({ type: 'setSelection', ids: ['t'] });
    press(target_, 'X', { code: 'KeyX' });
    expect(traitsOf(target_)).toEqual([['ab cd', undefined, true]]);
  });

  it('at a caret in light text, a second Ctrl+B returns to its weight', () => {
    const target_ = editor([node('t', [run('ab', { weight: 300 })])]);
    edit(target_, 2);
    target_.execute({ type: 'toggleTextStyle', key: 'bold' });
    expect(target_.getSnapshot().textEdit!.typing).toEqual({ weight: 700 });
    target_.execute({ type: 'toggleTextStyle', key: 'bold' });
    expect(target_.getSnapshot().textEdit!.typing).toBeUndefined();
  });

  it('keeps one entry per paragraph through edits (V70-E6)', () => {
    const lists = [{}, bullet, bullet, {}];
    // "a\nbc\nd\ne": paragraphs start at 0, 2, 5 and 7.
    const cases: [number, number, string, readonly object[]][] = [
      [3, 3, 'x', lists],
      [3, 3, '\n', [{}, bullet, bullet, bullet, {}]],
      [1, 1, '\n\n', [{}, {}, {}, bullet, bullet, {}]],
      [1, 2, '', [{}, bullet, {}]],
      [6, 7, '', [{}, bullet, bullet]],
      [5, 7, '', [{}, bullet, {}]],
      [0, 2, '', [bullet, bullet, {}]],
      [0, 2, 'x', [{}, bullet, {}]],
      [3, 8, 'x\ny', [{}, bullet, bullet]],
      [0, 8, '', [{}]],
    ];
    for (const [start, end, text, expected] of cases) {
      const name = JSON.stringify([start, end, text]);
      expect(replaceParagraphs(lists, 'a\nbc\nd\ne', start, end, text), name).toEqual(expected);
    }
    const target_ = editor([node('t', [run('a\nb')], { paragraphs: [{}, bullet] })]);
    const set = (start: number, end: number, text: string) =>
      expect(target_.execute({ type: 'setText', id: 't', start, end, text }).ok).toBe(true);
    set(3, 3, '\nc');
    expect(textOf(target_).paragraphs).toEqual([{}, bullet, bullet]);
    set(1, 5, '');
    expect(textOf(target_)).not.toHaveProperty('paragraphs');
    target_.execute({ type: 'undo' });
    expect(textOf(target_).paragraphs).toEqual([{}, bullet, bullet]);
  });
});

describe('V70-A7 SVG and panel', () => {
  it('exports the weight and the bar after the text', () => {
    const target_ = editor([node('t', [run('ab', { weight: 300, strikethrough: true })])]);
    const svg = JSON.stringify(target_.query({ type: 'exportSvg', ids: ['t'] })).replaceAll(
      '\\"',
      '"',
    );
    const [, baseline] = svg.match(/<tspan [^>]*y="([\d.]+)"|<text [^>]*y="([\d.]+)"/u) ?? [];
    const bar = svg.match(
      /font-weight="300"[^>]*>.*<\/text><rect x="0" y="([\d.]+)" width="10" height="0\.6"/u,
    );
    expect(bar).not.toBeNull();
    if (baseline !== undefined) expect(Number(baseline) - Number(bar![1])).toBeCloseTo(3.3, 5);
    const plain = editor([node('t', [run('ab')])]);
    expect(JSON.stringify(plain.query({ type: 'exportSvg', ids: ['t'] }))).not.toContain(
      'font-weight',
    );
  });

  it('imports weights to the nearest hundred, and line-through', () => {
    const convert = (attributes: string, inner = 'a') => {
      const result = svgToFragment(
        `<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><text ${attributes}>${inner}</text></svg>`,
        {},
      );
      if (!('fragment' in result)) throw new Error(result.code);
      const body = JSON.parse(result.fragment.slice(result.fragment.indexOf('\n') + 1)) as {
        nodes: Record<string, TextNodeV8>;
      };
      const { runs } = Object.values(body.nodes).find((n) => n.type === 'text')!;
      return [result.skipped, ...runs.map((r) => [r.weight, r.underline, r.strikethrough])];
    };
    for (const [value, weight] of [
      ['1', 100],
      ['250', 300],
      ['349', 300],
      ['350', undefined],
      ['600', 600],
      ['1000', 900],
      ['bold', 700],
      ['bolder', 700],
      ['normal', undefined],
    ] as const) {
      expect(convert(`font-weight="${value}"`), value).toEqual([
        [],
        [weight, undefined, undefined],
      ]);
    }
    expect(convert('font-weight="lighter"')[0]).toEqual(['font-weight']);
    expect(
      convert(
        'text-decoration="line-through"',
        'a<tspan text-decoration="underline overline">b</tspan>',
      ),
    ).toEqual([['text-decoration'], [undefined, undefined, true], [undefined, true, true]]);
  });

  it('the panel shows the weight, a mix, and Bold pressed from 600', () => {
    const target_ = editor([node('t', [run('ab', { weight: 600 }), run('cd', { weight: 700 })])]);
    target_.execute({ type: 'setSelection', ids: ['t'] });
    const style = () => textRunStyle([textOf(target_)], target_.getSnapshot().textEdit);
    expect(style().weight).toEqual({ state: 'mixed' });
    expect(style().bold).toEqual({ state: 'one', value: true });
    const html = renderToString(
      createElement(
        EditorProvider as ComponentType<{ editor: Editor }>,
        { editor: target_ },
        createElement(PropertySections),
      ),
    );
    const tag = (id: string) => html.match(new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`))![0];
    expect(tag('text-bold')).toContain('aria-pressed="true"');
    expect(tag('text-strikethrough')).toContain('aria-pressed="false"');
    expect(html).toContain('Extra light 200');
    edit(target_, 0, 2);
    expect(style().weight).toEqual({ state: 'one', value: 600 });
  });
});
