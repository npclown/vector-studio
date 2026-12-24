import type { RenderNodeSnapshot, SceneAffine, SceneTextRun } from '@vector-studio/contracts';
import {
  parseDocument,
  sameTextStyle,
  serializeDocument,
  type Color,
  type DocumentV8,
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
  type CommandResult,
  type Editor,
  type Modifiers,
} from '../../packages/editor-core/src/index.js';
import { svgToFragment } from '../../packages/editor-core/src/svg-import.js';
import { textContent } from '../../packages/editor-core/src/projector.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import {
  getTextLocalBounds,
  GlyphAtlasPlan,
  planTextFrame,
  TEXT_INSTANCE_FLOATS,
} from '../../packages/renderer-core/src/text-atlas.js';
import { ascentKey } from '../../packages/text-dom/src/tree.js';
import { runDeclarations } from '../../packages/text-dom/src/style.js';
import { checkRequest } from '../../packages/text-dom/src/validate.js';
import { textRunStyle } from '../../packages/ui/src/property-model.js';
import { FakeRaster, textNode } from '../support/e28-text-harness.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { v6Node, v8Node } from '../support/schema-v7.js';

// V-49 contract (docs/plans/viz-v49-text-styles-contract.md), V49-A1 to A6: bold, italic and
// underline runs in the model, the layout request, the scene, the atlas plan, the editor's
// commands and keys, SVG export and import, and the panel model. Layouts come from the fake port:
// `a` to `z` advance 0.5 em, a space 0.25 em, Hangul 1 em; flags do not change an advance.

const black: Color = { r: 0, g: 0, b: 0, a: 1 };
const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const ctrl: Modifiers = { ...none, ctrl: true };
type Flags = { weight?: TextWeight; italic?: boolean; underline?: boolean };

const run = (text: string, flags: Flags = {}, size = 10): TextRun => ({
  text,
  family: 'Test',
  size,
  color: black,
  ...flags,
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

describe('V49-A1 model', () => {
  it('round trips the flags after color and drops false', () => {
    const result = parse(
      doc([node('t', [run('a', { underline: true, weight: 700, italic: false }), run('b')])]),
    );
    if (!result.ok) throw new Error(`${result.code} ${result.path}`);
    const [first, second] = (result.document.nodes.t as TextNodeV8).runs;
    expect(Object.keys(first!)).toEqual(['text', 'family', 'size', 'color', 'weight', 'underline']);
    expect(Object.keys(second!)).toEqual(['text', 'family', 'size', 'color']);
    const text = serializeDocument(result.document);
    expect(text).not.toContain('italic');
    const again = parseDocument(text);
    expect(again.ok && serializeDocument(again.document)).toBe(text);
  });

  it('rejects a value that is not a boolean, at the field', () => {
    for (const field of ['italic', 'underline']) {
      for (const value of [null, 1, 'true']) {
        expect(parse(doc([node('t', [run('a'), { ...run('b'), [field]: value }])]))).toMatchObject({
          ok: false,
          code: 'document.invalid-field',
          path: `/nodes/t/runs/1/${field}`,
        });
      }
    }
  });

  it('rejects the keys before v8', () => {
    const old = (flags: Flags) => {
      const v6 = v6Node(node('t', [run('a', flags)]));
      return parse({
        ...doc([]),
        schemaVersion: 6,
        pages: [{ id: 'p1', name: 'P', children: ['t'] }],
        nodes: { t: v6 },
      });
    };
    expect(old({}).ok).toBe(true);
    expect(old({ weight: 700 })).toMatchObject({ ok: false });
  });

  it('merges adjacent runs of one style only: absent equals false', () => {
    expect(sameTextStyle(run('a'), run('b', { weight: 400 }))).toBe(true);
    for (const flags of [{ weight: 700 }, { italic: true }, { underline: true }] as const) {
      expect(sameTextStyle(run('a'), run('b', flags))).toBe(false);
    }
  });
});

describe('V49-A2 layout', () => {
  it('sets the declarations and the ascent key only for a set flag', () => {
    const style = { fontList: '"A"', size: 10, letterSpacing: 0, lineHeight: 1.2 };
    const names = (flags: Omit<Flags, 'weight'> & { weight?: 700 }) =>
      runDeclarations({ ...style, ...flags });
    const plain = names({});
    const extra = (flags: Parameters<typeof names>[0]) =>
      names(flags).filter((entry) => !plain.some((p) => p[0] === entry[0] && p[1] === entry[1]));
    expect(extra({ weight: 700 })).toEqual([['font-weight', '700']]);
    expect(extra({ italic: true })).toEqual([['font-style', 'italic']]);
    expect(extra({ italic: false })).toEqual([]);
    const keys = [
      ascentKey('"A"', 10),
      ascentKey('"A"', 10, 700),
      ascentKey('"A"', 10, 400, true),
      ascentKey('"A"', 10, 700, true),
    ];
    expect(new Set(keys).size).toBe(4);
  });

  it('rejects a flag that is not a boolean', () => {
    const request = (italic: unknown) =>
      ({
        runs: [{ text: 'a', family: 'A', size: 10, italic }],
        width: null,
        align: 'left',
        letterSpacing: 0,
        lineHeight: 1.2,
      }) as Parameters<typeof checkRequest>[0];
    expect(() => checkRequest(request(true))).not.toThrow();
    expect(() => checkRequest(request(1))).toThrow(TypeError);
  });

  it('asks the port for a new layout per face, not per underline', () => {
    const port = createFakeTextLayout();
    const cache = new TextLayoutCache(port);
    const layout = (flags: Flags) =>
      cache.layout(node('t', [run('a', flags)]) as unknown as TextNodeV8);
    layout({});
    layout({ underline: true });
    expect(port.layoutCalls).toBe(1);
    layout({ weight: 700 });
    layout({ italic: true });
    layout({ weight: 700, italic: true });
    expect(port.layoutCalls).toBe(4);
  });
});

function scene(runs: readonly TextRun[], props: Record<string, unknown> = {}) {
  const text = node('t', runs, props) as unknown as TextNodeV8;
  return textContent(text, new TextLayoutCache(createFakeTextLayout()).layout(text)).runs;
}

describe('V49-A3 scene', () => {
  it('emits face flags and underline spans per run and line, without trailing spaces', () => {
    const runs = scene([
      run('ab ', { underline: true, weight: 700 }),
      run('cd ', { underline: true }),
    ]);
    // "ab " is 5 + 5 + 2.5 and inside the line; "cd " ends the line, whose content ends at 22.5.
    expect(runs.map(({ weight, italic, underline }) => ({ weight, italic, underline }))).toEqual([
      { weight: 700, italic: undefined, underline: { x: 0, width: 12.5 } },
      { weight: undefined, italic: undefined, underline: { x: 12.5, width: 10 } },
    ]);
    const lines = scene([run('ab cd', { underline: true })], {
      sizing: 'fixed',
      frame: { x: 0, y: 0, width: 12, height: 40 },
    });
    expect(lines.map((r) => r.underline)).toEqual([
      { x: 0, width: 10 },
      { x: 0, width: 10 },
    ]);
    // Only spaces: nothing to underline.
    expect(scene([run('  ', { underline: true })])[0]!.underline).toBeUndefined();
  });

  it('covers a cut long grapheme and negative letter spacing', () => {
    const long = `e${'\u0301'.repeat(40)}`;
    const [cut] = scene([run(long, { underline: true })]);
    expect(cut!.clusters.length).toBeGreaterThan(1);
    expect(cut!.underline).toEqual({ x: 0, width: 5 });
    // Spacing −0.2 em: advances 3, 3.
    expect(scene([run('ab', { underline: true })], { letterSpacing: -0.2 })[0]!.underline).toEqual({
      x: 0,
      width: 6,
    });
  });

  const mirror = (runs: unknown) => {
    const text = { ...textNode('t', []), runs } as unknown as RenderNodeSnapshot;
    return new RetainedSceneMirror(undefined, {
      pathNodes: 'unsupported',
      textNodes: 'supported',
    }).replaceSnapshot({
      identity: { documentId: 'd', pageId: 'p' },
      revision: 1,
      nodes: [text],
      rootOrder: ['t'],
    }).status;
  };
  const sceneRun: SceneTextRun = {
    fontList: '"A"',
    size: 10,
    color: black,
    clusters: [{ text: 'a', x: 0, y: 8, advance: 5 }],
  };

  it('validates the optional fields', () => {
    const good = { weight: 700, italic: true, underline: { x: 0, width: 5 } };
    expect(mirror([{ ...sceneRun, ...good }])).toBe('applied');
    for (const bad of [
      { weight: 400 },
      { italic: 1 },
      { underline: null },
      { underline: { x: 0, width: 0 } },
      { underline: { x: Number.NaN, width: 1 } },
      { underline: { x: 0, width: 1, y: 0 } },
      { underline: { x: 0, width: 5 }, clusters: [] },
      { strike: true },
    ]) {
      expect(mirror([{ ...sceneRun, ...bad }]), JSON.stringify(bad)).not.toBe('applied');
    }
  });

  it('includes the bar in the text bound', () => {
    const bound = (r: SceneTextRun) =>
      getTextLocalBounds({ ...textNode('t', []), runs: [r] } as Parameters<
        typeof getTextLocalBounds
      >[0])!;
    const wide = bound({ ...sceneRun, underline: { x: -50, width: 200 } });
    expect([wide.minX, wide.maxX]).toEqual([-50, 150]);
  });
});

describe('V49-A4 atlas plan', () => {
  const target = { generation: 1, width: 640, height: 360, devicePixelRatio: 1 };
  const camera = { position: { x: 0, y: 0 }, zoom: 1 };
  const IDENTITY: SceneAffine = [1, 0, 0, 1, 0, 0];
  function plan(flags: Partial<SceneTextRun>, world: SceneAffine = IDENTITY, text = 'a') {
    const port = new FakeRaster();
    const base = textNode('t', [[text, 10]], { size: 20, color: { r: 1, g: 0, b: 0, a: 1 } });
    if (base.kind !== 'text') throw new Error('text');
    const leaf = { ...base, runs: [{ ...base.runs[0]!, ...flags }] };
    const atlas = new GlyphAtlasPlan(port);
    const frame = planTextFrame(atlas, [{ id: 't', node: leaf, world }], true, camera, target);
    const records = Array.from(
      { length: frame.instances.length / TEXT_INSTANCE_FLOATS },
      (_, i) => [
        ...frame.instances.subarray(i * TEXT_INSTANCE_FLOATS, (i + 1) * TEXT_INSTANCE_FLOATS),
      ],
    );
    return { port, frame, records };
  }

  it('snapped: whole-pixel bar, outset by 1, under the glyph, with no raster call', () => {
    const { port, frame, records } = plan({ underline: { x: 10.4, width: 20.2 } });
    // Baseline 20; offset 1.6 -> 2, thickness 1.2 -> 1; ends 10.4 -> 10, 30.6 -> 31.
    expect(records[0]).toEqual([9, 21, 23, 0, 0, 3, 0, 0, 23, 3, 0, 2, 1, 0, 0, 1]);
    expect(records).toHaveLength(2);
    expect(records[1]![11]).toBe(0);
    expect(port.requests).toHaveLength(1);
    expect(frame.draws[0]).toEqual([{ first: 0, count: 2, page: 0 }]);
  });

  it('general: the mapped bar under a rotation', () => {
    const { records } = plan({ underline: { x: 0, width: 10 } }, [0, 1, -1, 0, 100, 0]);
    // The top-left (0, 21.6) maps to (78.4, 0); width along +y, height 1.2 along −x.
    const record = records[0]!;
    [79.4, -1, 0, 12, -3.2, 0, 0, 0, 12, 3.2, 0, 2].forEach((value, lane) => {
      expect(record[lane], `lane ${lane}`).toBeCloseTo(value, 4);
    });
  });

  it('repeats a frame with an underline without a raster call', () => {
    const port = new FakeRaster();
    const atlas = new GlyphAtlasPlan(port);
    const base = textNode('t', [['a', 10]]);
    if (base.kind !== 'text') throw new Error('text');
    const leaf = { ...base, runs: [{ ...base.runs[0]!, underline: { x: 10, width: 8 } }] };
    const frame = () =>
      planTextFrame(atlas, [{ id: 't', node: leaf, world: IDENTITY }], true, camera, target);
    const first = frame();
    atlas.acknowledge(first.atlas, { pages: [Symbol('page')], clears: 0, uploads: 1 });
    const second = frame();
    expect(second.instances).toEqual(first.instances);
    expect(second.draws).toEqual(first.draws);
    expect(port.requests).toHaveLength(1);
  });

  it('draws nothing for a bar inside one pixel, and none without an atlas page', () => {
    expect(plan({ underline: { x: 10.1, width: 0.2 } }).records).toHaveLength(1);
    expect(plan({ underline: { x: 0, width: 10 } }, undefined, ' ').records).toEqual([]);
  });

  it('asks the port for the face and keeps the four faces apart', () => {
    const port = new FakeRaster();
    const atlas = new GlyphAtlasPlan(port);
    const base = textNode('t', [['a', 10]]);
    if (base.kind !== 'text') throw new Error('text');
    const faces = [{}, { weight: 700 }, { italic: true }, { weight: 700, italic: true }] as const;
    const leaf = { ...base, runs: faces.map((face) => ({ ...base.runs[0]!, ...face })) };
    planTextFrame(atlas, [{ id: 't', node: leaf, world: IDENTITY }], true, camera, target);
    expect(port.requests.map(({ weight, italic }) => ({ weight, italic }))).toEqual(
      faces.map((face) => ({ weight: undefined, italic: undefined, ...face })),
    );
  });
});

function editor(nodes = [node('t', [run('ab cd')])]): Editor {
  return createEditor({
    document: doc(nodes),
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
}
const input = (target: Editor, event: unknown) =>
  target.execute({ type: 'input', event } as Command);
const type = (target: Editor, text: string) => input(target, { kind: 'textinput', text });
const press = (target: Editor, key: string, extra: Record<string, unknown> = {}) =>
  input(target, { kind: 'keydown', key, modifiers: ctrl, ...extra });
const toggle = (target: Editor, key: string) =>
  target.execute({ type: 'toggleTextStyle', key } as Command);
const edit = (target: Editor, anchor: number, focus = anchor, id = 't') =>
  target.execute({ type: 'enterTextEdit', id, anchor, focus });
/** The runs as [text, flags]: `b`, `i` and `u` for the flags set. */
const runsOf = (target: Editor, id = 't') =>
  (target.query({ type: 'node', id }) as TextNodeV8).runs.map((r) => [
    r.text,
    `${r.weight === 700 ? 'b' : ''}${r.italic === true ? 'i' : ''}${r.underline === true ? 'u' : ''}`,
  ]);
const depth = (target: Editor) => target.getSnapshot().history.undoDepth;
const typing = (target: Editor) => target.getSnapshot().textEdit?.typing;
const done: CommandResult = { ok: true, ids: [], consumed: true };

describe('V49-A5 commands and keys', () => {
  it('toggles a selection: on when mixed, then off, one step each, selection kept', () => {
    const target = editor([node('t', [run('ab', { weight: 700 }), run(' cd')])]);
    edit(target, 0, 5);
    expect(toggle(target, 'bold').ok).toBe(true);
    expect(runsOf(target)).toEqual([['ab cd', 'b']]);
    expect(target.getSnapshot().textEdit).toMatchObject({ anchor: 0, focus: 5 });
    toggle(target, 'bold');
    expect(runsOf(target)).toEqual([['ab cd', '']]);
    expect(depth(target)).toBe(2);
    target.execute({ type: 'undo' });
    target.execute({ type: 'undo' });
    expect(runsOf(target)).toEqual([
      ['ab', 'b'],
      [' cd', ''],
    ]);
  });

  it('rejects an unknown key', () => {
    expect(toggle(editor(), 'strike')).toMatchObject({
      ok: false,
      code: 'editor.invalid-command',
      path: '/key',
    });
  });

  it('a caret sets a typing style: no step, used by the next text, then inherited', () => {
    const target = editor();
    edit(target, 5);
    toggle(target, 'bold');
    toggle(target, 'underline');
    expect(typing(target)).toEqual({ weight: 700, underline: true });
    toggle(target, 'underline');
    expect(typing(target)).toEqual({ weight: 700 });
    expect(depth(target)).toBe(0);
    type(target, 'x');
    type(target, 'y');
    expect(typing(target)).toBeUndefined();
    expect(runsOf(target)).toEqual([
      ['ab cd', ''],
      ['xy', 'b'],
    ]);
    toggle(target, 'bold');
    expect(typing(target)).toEqual({ weight: 400 });
    type(target, 'z');
    expect(runsOf(target).at(-1)).toEqual(['z', '']);
  });

  it('breaks the undo merge of typing', () => {
    const target = editor();
    edit(target, 5);
    type(target, 'x');
    toggle(target, 'italic');
    type(target, 'y');
    expect(depth(target)).toBe(2);
  });

  it('drops the typing style when the caret moves or edit mode ends', () => {
    const target = editor();
    edit(target, 5);
    toggle(target, 'bold');
    target.execute({ type: 'setTextSelection', anchor: 2, focus: 2 });
    expect(typing(target)).toBeUndefined();
    toggle(target, 'bold');
    target.execute({ type: 'exitTextEdit' });
    edit(target, 2);
    expect(typing(target)).toBeUndefined();
  });

  it('composes Korean in the typing style; a cancelled composition gives it back', () => {
    const target = editor();
    edit(target, 5);
    toggle(target, 'bold');
    input(target, { kind: 'compositionstart' });
    input(target, { kind: 'compositionupdate', data: 'ㄱ' });
    expect(runsOf(target)).toEqual([
      ['ab cd', ''],
      ['ㄱ', 'b'],
    ]);
    input(target, { kind: 'compositionend', data: '' });
    expect(runsOf(target)).toEqual([['ab cd', '']]);
    expect(typing(target)).toEqual({ weight: 700 });
    input(target, { kind: 'compositionstart' });
    input(target, { kind: 'compositionupdate', data: '가' });
    input(target, { kind: 'compositionupdate', data: '각' });
    input(target, { kind: 'compositionend', data: '각' });
    expect(runsOf(target).at(-1)).toEqual(['각', 'b']);
    expect(typing(target)).toBeUndefined();
  });

  it('commits an active composition first', () => {
    const target = editor();
    edit(target, 5);
    input(target, { kind: 'compositionstart' });
    input(target, { kind: 'compositionupdate', data: '가' });
    expect(press(target, 'b', { code: 'KeyB', composing: true })).toEqual(done);
    expect(runsOf(target)).toEqual([['ab cd가', '']]);
    expect(typing(target)).toEqual({ weight: 700 });
  });

  it('a pending node takes the style; the text tool style stays', () => {
    const target = editor();
    target.execute({ type: 'setViewportSize', width: 800, height: 600 });
    target.execute({ type: 'setTool', tool: 'text' });
    const at = { x: 300, y: 300 };
    for (const kind of ['pointerdown', 'pointerup']) {
      input(target, { kind, point: at, modifiers: none });
    }
    const before = target.getSnapshot().textEdit;
    expect(before?.pending).toBeTruthy();
    toggle(target, 'italic');
    expect(target.getSnapshot().textEdit!.pending!.style.italic).toBe(true);
    expect(target.getSnapshot().textEdit!.pending!.frame).toEqual(before!.pending!.frame);
    type(target, 'hi');
    const id = target.getSnapshot().textEdit!.id!;
    expect(runsOf(target, id)).toEqual([['hi', 'i']]);
    target.execute({ type: 'exitTextEdit' });
    const pasted = target.execute({ type: 'paste', text: 'plain' });
    if (!pasted.ok) throw new Error(pasted.code);
    expect(runsOf(target, pasted.ids[0])).toEqual([['plain', '']]);
  });

  it('outside edit mode: every selected unlocked text, one step; a no-op without text', () => {
    const target = editor([
      node('t', [run('ab')]),
      node('u', [run('cd', { weight: 700 })]),
      node('l', [run('ef')], { locked: true }),
    ]);
    expect(toggle(target, 'bold')).toEqual({ ok: true, ids: [] });
    expect(depth(target)).toBe(0);
    target.execute({ type: 'setSelection', ids: ['t', 'u', 'l'] });
    expect(press(target, 'b')).toMatchObject({ ok: true, consumed: true });
    expect([runsOf(target), runsOf(target, 'u'), runsOf(target, 'l')]).toEqual([
      [['ab', 'b']],
      [['cd', 'b']],
      [['ef', '']],
    ]);
    expect(depth(target)).toBe(1);
    press(target, 'b');
    expect([runsOf(target), runsOf(target, 'u')]).toEqual([[['ab', '']], [['cd', '']]]);
  });

  it('a held key outside edit mode toggles once', () => {
    const target = editor();
    target.execute({ type: 'setSelection', ids: ['t'] });
    press(target, 'b');
    expect(press(target, 'b', { repeat: true })).toEqual(done);
    expect(press(target, 'b', { repeat: true })).toEqual(done);
    expect(runsOf(target)).toEqual([['ab cd', 'b']]);
    expect(depth(target)).toBe(1);
  });

  it('a bare key a host binds to the action still types in edit mode', () => {
    const target = createEditor({
      document: doc([node('t', [run('ab')])]),
      ids: createCounterIdSource('n'),
      textLayout: createFakeTextLayout(),
      keymap: [
        { chord: 'B', action: 'toggleTextStyle', args: { key: 'bold' } },
        { chord: 'F2', action: 'toggleTextStyle', args: { key: 'italic' } },
      ],
    });
    edit(target, 0, 2);
    expect(press(target, 'b', { modifiers: none })).toMatchObject({ passThrough: true });
    expect(
      press(target, 'Process', { modifiers: none, code: 'KeyB', composing: true }),
    ).toMatchObject({ passThrough: true });
    expect(runsOf(target)).toEqual([['ab', '']]);
    // A key that types nothing acts.
    expect(press(target, 'F2', { modifiers: none })).toEqual(done);
    expect(runsOf(target)).toEqual([['ab', 'i']]);
  });

  it('drops typing flags that a document change makes redundant', () => {
    const target = editor([node('t', [run('a'), run('bc', { weight: 700 })])]);
    edit(target, 0);
    toggle(target, 'bold');
    toggle(target, 'italic');
    // Deleting "a" leaves the caret at 0, now before bold text.
    input(target, { kind: 'keydown', key: 'Delete', modifiers: none });
    expect(runsOf(target)).toEqual([['bc', 'b']]);
    expect(typing(target)).toEqual({ italic: true });

    const undone = editor([node('t', [run('abcd')])]);
    undone.execute({ type: 'setTextStyle', id: 't', start: 0, end: 4, style: { weight: 700 } });
    edit(undone, 3);
    toggle(undone, 'bold');
    expect(typing(undone)).toEqual({ weight: 400 });
    undone.execute({ type: 'undo' });
    expect(typing(undone)).toBeUndefined();
  });

  it('a composition cancelled at the start of the text gives the typing style back', () => {
    const target = editor();
    edit(target, 0);
    toggle(target, 'bold');
    input(target, { kind: 'compositionstart' });
    input(target, { kind: 'compositionupdate', data: 'ㄱ' });
    input(target, { kind: 'compositionend', data: '' });
    expect(typing(target)).toEqual({ weight: 700 });
  });

  it('the text tool style, a plain paste and copied text carry the flags', () => {
    const target = editor([node('t', [run('ab', { weight: 700, underline: true }), run('cd')])]);
    const style = { family: 'Test', size: 10, color: black, italic: true };
    expect(target.execute({ type: 'setTextToolStyle', style }).ok).toBe(true);
    target.execute({ type: 'setViewportSize', width: 800, height: 600 });
    const pasted = target.execute({ type: 'paste', text: 'plain' });
    if (!pasted.ok) throw new Error(pasted.code);
    expect(runsOf(target, pasted.ids[0])).toEqual([['plain', 'i']]);
    target.execute({ type: 'setSelection', ids: ['t'] });
    target.execute({ type: 'copy' });
    const copied = target.execute({ type: 'paste' });
    if (!copied.ok) throw new Error(copied.code);
    expect(runsOf(target, copied.ids[0])).toEqual([
      ['ab', 'bu'],
      ['cd', ''],
    ]);
  });

  it('an instance override that differs only in a flag is kept, and survives a round trip', () => {
    const target = editor();
    const make = (command: unknown) => {
      const result = target.execute(command as Command);
      if (!result.ok) throw new Error(`${result.code} ${result.path ?? ''}`);
      return result.ids[0]!;
    };
    const symbol = make({ type: 'createSymbol', ids: ['t'] });
    const instance = make({ type: 'createInstance', symbol, parent: 'p1', x: 200, y: 200 });
    make({
      type: 'setInstanceText',
      id: instance,
      node: 't',
      runs: [run('ab cd', { weight: 700 })],
    });
    const parsed = parseDocument(serializeDocument(target.getSnapshot().document));
    if (!parsed.ok) throw new Error(parsed.code);
    expect(parsed.document.nodes[instance]).toMatchObject({
      textOverrides: { t: { runs: [{ text: 'ab cd', weight: 700 }] } },
    });
  });

  it('keys act in edit mode, consume a repeat, and match a non-Latin layout by code', () => {
    const target = editor();
    edit(target, 0, 2);
    expect(press(target, 'u')).toMatchObject({ ok: true, consumed: true });
    expect(press(target, 'u', { repeat: true })).toEqual(done);
    expect(runsOf(target)[0]).toEqual(['ab', 'u']);
    expect(press(target, 'ㅠ', { code: 'KeyB' })).toMatchObject({ ok: true, consumed: true });
    expect(runsOf(target)[0]).toEqual(['ab', 'bu']);
  });

  it('setText takes a partial style with setTextStyle checks', () => {
    const target = editor();
    const set = (style: unknown, text = 'x') =>
      target.execute({ type: 'setText', id: 't', start: 1, end: 1, text, style } as Command);
    expect(set({})).toMatchObject({ code: 'editor.invalid-command', path: '/style' });
    expect(set({ weight: 1 })).toMatchObject({
      code: 'editor.invalid-command',
      path: '/style/weight',
    });
    expect(set({ size: 0.1 }).ok).toBe(false);
    expect(set({ weight: 1 }, '').ok).toBe(false);
    expect(set({ weight: 700 }).ok).toBe(true);
    expect(runsOf(target)).toEqual([
      ['a', ''],
      ['x', 'b'],
      ['b cd', ''],
    ]);
  });
});

describe('V49-A6 SVG and panel', () => {
  it('exports the face and the underline bar before the text', () => {
    const target = editor([node('t', [run('ab', { weight: 700, italic: true, underline: true })])]);
    const svg = JSON.stringify(target.query({ type: 'exportSvg', ids: ['t'] })).replace(
      /\\"/g,
      '"',
    );
    expect(svg).toMatch(
      /<rect x="0" y="[\d.]+" width="10" height="0\.6"[^>]*\/><text [^>]*font-weight="700" font-style="italic"/u,
    );
  });

  const convert = (source: string) => {
    const result = svgToFragment(source, {});
    if (!('fragment' in result)) throw new Error(result.code);
    const body = JSON.parse(result.fragment.slice(result.fragment.indexOf('\n') + 1)) as {
      nodes: Record<string, TextNodeV8>;
    };
    const text = Object.values(body.nodes).find((n) => n.type === 'text')!;
    return {
      skipped: result.skipped,
      runs: text.runs.map((r) => [
        r.text,
        r.weight === 700,
        r.italic === true,
        r.underline === true,
      ]),
    };
  };
  const wrap = (body: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">${body}</svg>`;

  it('imports weights, slants and propagated underlines', () => {
    expect(
      convert(
        wrap(
          '<g text-decoration="underline"><text font-weight="700" y="9">a<tspan font-weight="400" font-style="oblique" text-decoration="none">b</tspan></text></g>',
        ),
      ),
    ).toEqual({
      skipped: [],
      runs: [
        ['a', true, false, true],
        ['b', false, true, true],
      ],
    });
    const one = (attributes: string) => convert(wrap(`<text ${attributes}>a</text>`));
    // V70-E8: numeric weights are kept as they are.
    expect(one('font-weight="600"').skipped).toEqual([]);
    expect(one('font-weight="lighter"')).toEqual({
      skipped: ['font-weight'],
      runs: [['a', false, false, false]],
    });
    expect(one('style="text-decoration: underline; text-decoration-line: none"')).toEqual({
      skipped: [],
      runs: [['a', false, false, false]],
    });
    for (const style of [
      'text-decoration: underline solid currentColor',
      'text-decoration-line: underline',
    ]) {
      expect(one(`style="${style}"`), style).toEqual({
        skipped: [],
        runs: [['a', false, false, true]],
      });
    }
    expect(one('text-decoration="underline overline"')).toEqual({
      skipped: ['text-decoration'],
      runs: [['a', false, false, true]],
    });
  });

  const markup = (target: Editor) =>
    renderToString(
      createElement(
        EditorProvider as ComponentType<{ editor: Editor }>,
        { editor: target },
        createElement(PropertySections),
      ),
    );
  const pressed = (target: Editor) => {
    const html = markup(target);
    return ['bold', 'italic', 'underline'].map((key) => {
      const tag = html.match(new RegExp(`<button[^>]*data-testid="text-${key}"[^>]*>`, 'u'))?.[0];
      return tag?.match(/aria-pressed="(\w+)"/u)?.[1];
    });
  };

  it('the panel draws the three buttons, also on a pending node', () => {
    const target = editor([
      node('t', [run('ab', { weight: 700 }), run('cd', { underline: true })]),
    ]);
    target.execute({ type: 'setSelection', ids: ['t'] });
    expect(pressed(target)).toEqual(['mixed', 'false', 'mixed']);
    target.execute({ type: 'setSelection', ids: [] });
    expect(pressed(target)).toEqual([undefined, undefined, undefined]);
    target.execute({ type: 'setViewportSize', width: 800, height: 600 });
    target.execute({ type: 'setTool', tool: 'text' });
    for (const kind of ['pointerdown', 'pointerup']) {
      input(target, { kind, point: { x: 300, y: 300 }, modifiers: none });
    }
    expect(pressed(target)).toEqual(['false', 'false', 'false']);
    toggle(target, 'italic');
    expect(pressed(target)).toEqual(['false', 'true', 'false']);
  });

  it('the panel shows the selection, a mix and the typing style', () => {
    const target = editor([node('t', [run('ab', { weight: 700 }), run('cd')])]);
    const shown = () => {
      const { bold, italic } = textRunStyle(
        [target.query({ type: 'node', id: 't' }) as TextNodeV8],
        target.getSnapshot().textEdit,
      );
      return [bold, italic];
    };
    const off = { state: 'one', value: false };
    expect(shown()).toEqual([{ state: 'mixed' }, off]);
    edit(target, 0, 2);
    expect(shown()).toEqual([{ state: 'one', value: true }, off]);
    target.execute({ type: 'setTextSelection', anchor: 4, focus: 4 });
    expect(shown()).toEqual([off, off]);
    toggle(target, 'italic');
    expect(shown()).toEqual([off, { state: 'one', value: true }]);
  });
});
