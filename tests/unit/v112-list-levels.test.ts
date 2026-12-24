import type { TextLayoutResult } from '@vector-studio/contracts';
import { SCENE_TEXT_MAX_CLUSTERS } from '@vector-studio/contracts';
import type {
  Color,
  DocumentV8,
  InstanceNodeV8,
  TextNodeV8,
  TextParagraph,
  TextRun,
} from '@vector-studio/model';
import { parseDocument, serializeDocument } from '@vector-studio/model';
import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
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
import { textKeyRoute } from '../../packages/editor-core/src/text-input.js';
import {
  layoutMarkers,
  listMarkers,
  numberMarker,
} from '../../packages/editor-core/src/text-lists.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { v8Node } from '../support/schema-v7.js';

// V-112 contract (docs/plans/viz-v112-list-levels-contract.md): the document keys (V112-A1),
// numbers, levels and markers in the layout (A2) and the scene (A4), the commands and keys (A5),
// the panel and the lists of commands (A6). Layouts come from the fake port: a letter, a digit, a
// full stop and a bullet advance 0.5 em, a line is 1.2 times its size. At size 10 a level is 15
// wide, a number's gap 4, and "1." 10 wide.

const black: Color = { r: 0, g: 0, b: 0, a: 1 };
const red: Color = { r: 1, g: 0, b: 0, a: 1 };
const P: TextParagraph = {};
const B = (level?: 2 | 3 | 4 | 5): TextParagraph =>
  level === undefined ? { list: 'bullet' } : { list: 'bullet', level };
const N = (level?: 2 | 3 | 4 | 5): TextParagraph =>
  level === undefined ? { list: 'number' } : { list: 'number', level };

const run = (text: string, extra: Partial<TextRun> = {}): TextRun => ({
  text,
  family: 'Test',
  size: 10,
  color: black,
  ...extra,
});

function node(
  runs: readonly TextRun[] | string,
  paragraphs: readonly unknown[] | null,
  props: Record<string, unknown> = {},
  id = 't',
): TextNodeV8 {
  return v8Node({
    id,
    name: id,
    parent: 'p1',
    frame: { x: 0, y: 0, width: 100, height: 100 },
    rotation: 0,
    constraints: { horizontal: 'start', vertical: 'start' },
    opacity: 1,
    visible: true,
    type: 'text',
    runs: typeof runs === 'string' ? [run(runs)] : runs,
    sizing: 'autoWidth',
    align: 'left',
    letterSpacing: 0,
    lineHeight: 1.2,
    ...(paragraphs === null ? {} : { paragraphs }),
    ...props,
  }) as unknown as TextNodeV8;
}

const doc = (nodes: readonly TextNodeV8[]) =>
  ({
    schemaVersion: 8,
    id: 'doc',
    pages: [{ id: 'p1', name: 'Page 1', children: nodes.map((n) => n.id) }],
    nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
  }) as unknown as DocumentV8;

const fixed = (width: number, height = 100) => ({
  sizing: 'fixed',
  frame: { x: 0, y: 0, width, height },
});
const layoutOf = (text: TextNodeV8) => new TextLayoutCache(createFakeTextLayout()).layout(text);
/** Each marker as [its text, the x of its first cluster]. */
const markersOf = (layout: TextLayoutResult) =>
  layoutMarkers(layout).map(({ clusters }) => [
    clusters.map((cluster) => cluster.text).join(''),
    clusters[0]!.x,
  ]);
const lefts = (layout: TextLayoutResult) => layout.lines.map((line) => line.left);
const items = (count: number, text = 'a') => Array.from({ length: count }, () => text).join('\n');

describe('V112-A1 document', () => {
  const parse = (paragraphs: readonly unknown[], text = 'a\nb') =>
    parseDocument(JSON.stringify(doc([node(text, paragraphs)])));
  const stored = (paragraphs: readonly unknown[], text = 'a\nb') => {
    const result = parse(paragraphs, text);
    if (!result.ok) throw new Error(`${result.code} ${result.path}`);
    const bytes = serializeDocument(result.document);
    const again = parseDocument(bytes);
    expect(again.ok && serializeDocument(again.document)).toBe(bytes);
    const kept = (JSON.parse(bytes) as DocumentV8).nodes.t as TextNodeV8;
    return kept.paragraphs === undefined ? undefined : JSON.stringify(kept.paragraphs);
  };

  it('keeps kind and level in key order and drops the first level', () => {
    expect(
      stored([
        { level: 3, list: 'number' },
        { list: 'bullet', level: 5 },
      ]),
    ).toBe('[{"list":"number","level":3},{"list":"bullet","level":5}]');
    expect(stored([{ list: 'number', level: 1 }, {}])).toBe('[{"list":"number"},{}]');
    expect(stored([{}, {}])).toBeUndefined();
  });

  it('refuses a bad kind first, then a bad level and a level without a list', () => {
    const at = (entry: unknown, path: string) =>
      expect(parse([{}, entry]), path).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path: `/nodes/t/paragraphs/1${path}`,
      });
    at({ list: 'x', level: 9 }, '/list');
    at({ list: 'letters' }, '/list');
    for (const level of [0, 6, 2.5, '2', null]) at({ list: 'number', level }, '/level');
    at({ level: 2 }, '/level');
    at({ level: 1 }, '/level');
    at({ list: 'number', start: 3 }, '/start');
  });

  it('refuses the new values in a v7 document and in a fragment below v8', () => {
    const { blendMode: _blend, ...old } = node('a', [N(2)]) as unknown as Record<string, unknown>;
    void _blend;
    const seven = {
      schemaVersion: 7,
      id: 'doc',
      pages: [{ id: 'p1', name: 'Page 1', children: ['t'] }],
      nodes: { t: old },
    };
    expect(parseDocument(JSON.stringify(seven))).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: '/nodes/t/paragraphs',
    });

    const source = editor([node('a\nb', [N(), B(3)])]);
    source.execute({ type: 'copy', ids: ['t'] });
    const written = String(source.query({ type: 'clipboard' }));
    const target = editor([]);
    ok(target, { type: 'paste', text: written });
    const pasted = Object.values(target.getSnapshot().document.nodes).find(
      (n): n is TextNodeV8 => n.type === 'text',
    )!;
    expect(pasted.paragraphs).toEqual([N(), B(3)]);
    const split = written.indexOf('\n') + 1;
    const body = JSON.parse(written.slice(split)) as Record<string, unknown>;
    const refused = editor([]).execute({
      type: 'paste',
      text: written.slice(0, split) + JSON.stringify({ ...body, schemaVersion: 7 }),
    });
    expect(refused).toMatchObject({ ok: false, code: 'document.invalid-field' });
    expect(!refused.ok && refused.path?.endsWith('/paragraphs')).toBe(true);
  });

  it('gives an instance text the kinds and levels of its source, shorter or longer', () => {
    const target = editor([node('a\nb\nc', [N(), N(2), N()])]);
    const symbol = ok(target, { type: 'createSymbol', ids: ['t'] })[0]!;
    const instance = ok(target, {
      type: 'createInstance',
      symbol,
      parent: 'p1',
      x: 200,
      y: 200,
    } as unknown as Command)[0]!;
    const listsOf = (text: string) => {
      ok(target, { type: 'setInstanceText', id: instance, node: 't', runs: [run(text)] });
      const kept = target.query({ type: 'node', id: instance }) as InstanceNodeV8;
      expect(Object.keys(kept.textOverrides.t!)).toEqual(['runs']);
      ok(target, { type: 'detachInstances', ids: [instance] });
      const copy = Object.values(target.getSnapshot().document.nodes).find(
        (n): n is TextNodeV8 => n.type === 'text' && n.id !== 't',
      )!;
      target.execute({ type: 'undo' });
      return [copy.paragraphs, markersOf(layoutOf(copy)).map(([text]) => text)];
    };
    expect(listsOf('x\ny')).toEqual([
      [N(), N(2)],
      ['1.', 'a.'],
    ]);
    // The last entry repeats, so the numbering goes on.
    expect(listsOf('x\ny\nz\nw\nv')).toEqual([
      [N(), N(2), N(), N(), N()],
      ['1.', 'a.', '2.', '3.', '4.'],
    ]);
  });
});

describe('V112-A2 numbers, levels and markers', () => {
  const texts = (paragraphs: readonly TextParagraph[]) =>
    listMarkers(paragraphs).map((marker) => marker?.text ?? '-');

  it('writes a number by its level, past z and from 4,000 on', () => {
    expect([1, 2, 3, 4, 5].map((level) => numberMarker(3, level))).toEqual([
      '3.',
      'c.',
      'iii.',
      '3.',
      'c.',
    ]);
    expect([26, 27, 52, 53, 702, 703].map((n) => numberMarker(n, 2))).toEqual([
      'z.',
      'aa.',
      'az.',
      'ba.',
      'zz.',
      'aaa.',
    ]);
    expect([4, 9, 14, 40, 90, 400, 1994, 3999, 4000].map((n) => numberMarker(n, 3))).toEqual([
      'iv.',
      'ix.',
      'xiv.',
      'xl.',
      'xc.',
      'cd.',
      'mcmxciv.',
      'mmmcmxcix.',
      '4000.',
    ]);
  });

  it('counts along a run: nested lists restart, an outer list goes on', () => {
    expect(texts([N(), N(2), N(2), N(), N(2), N(3), N(2), N()])).toEqual([
      '1.',
      'a.',
      'b.',
      '2.',
      'a.',
      'i.',
      'b.',
      '3.',
    ]);
    // A plain paragraph, a bullet at the level and a shallower paragraph end a run; a deeper
    // bullet does not.
    expect(texts([N(), P, N(), B(), N(), B(2), N(), N(3), N(2), N(3)])).toEqual([
      '1.',
      '-',
      '1.',
      '•',
      '1.',
      '◦',
      '2.',
      'i.',
      'a.',
      'i.',
    ]);
    expect(texts([N(3), N(), N(3), B(3), N(3)])).toEqual(['i.', '1.', 'i.', '▪', 'i.']);
    expect(texts([B(), B(2), B(3), B(4), B(5)])).toEqual(['•', '◦', '▪', '•', '◦']);
  });

  it('indents by level, with the marker in the last slot', () => {
    const layout = layoutOf(node('a\nb\nc\nd', [N(), N(2), B(3), B(5)]));
    expect(lefts(layout)).toEqual([15, 30, 45, 75]);
    // A number ends 4 before the text; a bullet is centred in its 15 (the fake port's `▪` is 10
    // wide, its `◦` 5).
    expect(markersOf(layout)).toEqual([
      ['1.', 1],
      ['a.', 16],
      ['▪', 32.5],
      ['◦', 65],
    ]);
    expect(layout.width).toBe(80);
    for (const [index, marker] of layoutMarkers(layout).entries()) {
      expect(marker.y).toBe(layout.lines[index]!.baseline);
      expect(marker.clusters.length).toBe(index < 2 ? 2 : 1);
    }
  });

  it('shares one slot along a numbered run, wider from 10 and from 100 items', () => {
    const nine = layoutOf(
      node(
        items(9),
        Array.from({ length: 9 }, () => N()),
      ),
    );
    expect(new Set(lefts(nine))).toEqual(new Set([15]));
    const ten = layoutOf(
      node(
        items(10),
        Array.from({ length: 10 }, () => N()),
      ),
    );
    expect(new Set(lefts(ten))).toEqual(new Set([22]));
    // "1." ends 4 before the text, and so does "10.", 15 wide, with 3 to spare.
    expect([markersOf(ten)[0], markersOf(ten)[9]]).toEqual([
      ['1.', 8],
      ['10.', 3],
    ]);
    const hundred = layoutOf(
      node(
        items(100),
        Array.from({ length: 100 }, () => N()),
      ),
    );
    expect(new Set(lefts(hundred))).toEqual(new Set([29]));
    expect(markersOf(hundred)[99]).toEqual(['100.', 5]);
    // A nested run has a slot of its own, after the levels above it: `aa.` and `iii.`.
    const letters = layoutOf(node(items(28), [N(), ...Array.from({ length: 27 }, () => N(2))]));
    expect(lefts(letters).slice(0, 3)).toEqual([15, 37, 37]);
    const roman = layoutOf(node(items(3), [N(3), N(3), N(3)]));
    expect(lefts(roman)).toEqual([59, 59, 59]);
  });

  /** A port whose marker texts (`12.`, `ab.`) advance `em` a character in place of 0.5. */
  const widePort = (em: number) => {
    const base = createFakeTextLayout();
    const port = Object.create(base) as typeof base;
    port.layout = (request) => {
      const result = base.layout(request);
      const text = request.runs.map((r) => r.text).join('');
      if (!/^[\da-z]+\.$/u.test(text)) return result;
      const k = em / 0.5;
      return {
        ...result,
        lines: result.lines.map((line) => ({ ...line, width: line.width * k })),
        clusters: result.clusters.map((c) => ({ ...c, x: c.x * k, advance: c.advance * k })),
      };
    };
    return port;
  };
  const numbered = (count: number, level?: 2 | 3) =>
    node(
      items(count, 'X'),
      Array.from({ length: count }, () => N(level)),
    );

  it('keeps every number inside the box with characters 0.7 em wide, at its slot with wider', () => {
    for (const [count, level] of [
      [10, undefined],
      [100, undefined],
      [1000, undefined],
      [30, 2],
      [40, 3],
    ] as const) {
      const text = numbered(count, level);
      const layout = new TextLayoutCache(widePort(0.7)).layout(text);
      const starts = layoutMarkers(layout).map(({ clusters }) => clusters[0]!.x);
      expect(starts).toHaveLength(count);
      // The levels above take 15 each; the number never starts left of its own slot.
      const edge = ((level ?? 1) - 1) * 15;
      for (const x of starts) expect(x).toBeGreaterThanOrEqual(edge - 1e-9);
      // The longest number fills its slot; a short one still ends the gap of 4 before the text.
      expect(Math.min(...starts)).toBeLessThan(edge + 4);
      const first = layoutMarkers(layout)[0]!.clusters;
      expect(first.at(-1)!.x + first.at(-1)!.advance).toBeCloseTo(layout.lines[0]!.left - 4, 9);
    }
    // Characters wider than the slot allows: the number starts at the slot and reaches the text.
    const wide = new TextLayoutCache(widePort(1)).layout(numbered(10));
    expect(layoutMarkers(wide)[9]!.clusters.map(({ x }) => x)).toEqual([0, 10, 20]);
    expect(wide.lines[9]!.left).toBe(22);
  });

  it('puts a nested item further right than the item it stands under', () => {
    const under = (paragraphs: readonly TextParagraph[]) => {
      const layout = layoutOf(node(items(paragraphs.length), paragraphs));
      return [lefts(layout).at(-2), lefts(layout).at(-1)];
    };
    const many = (count: number, entry: TextParagraph) =>
      Array.from({ length: count }, () => entry);
    // Ten items share the slot of 22; the next level adds its own 15.
    expect(under([...many(10, N()), N(2)])).toEqual([22, 37]);
    expect(under([...many(10, N()), B(2)])).toEqual([22, 37]);
    // `viii.` at level 3 has a slot of 36 after two levels of 15.
    expect(under([...many(8, N(3)), B(4)])).toEqual([66, 81]);
    expect(under([...many(1000, N()), N(2)])).toEqual([36, 51]);
    // The wider slot is the nested item's while it stands under that list only.
    const layout = layoutOf(node(items(13), [...many(10, N()), N(2), P, B(2)]));
    expect(lefts(layout).slice(-3)).toEqual([37, 0, 30]);
    const skipped = layoutOf(node(items(3), [N(2), N(), B(3)]));
    expect(lefts(skipped)).toEqual([30, 15, 45]);
    // Every marker of a nested number starts right of where its parent's text starts.
    const nested = layoutOf(node(items(11), [...many(10, N()), N(2)]));
    expect(markersOf(nested).at(-1)).toEqual(['a.', 23]);
  });

  it('places a number with each alignment and with a vertical alignment', () => {
    for (const [align, left] of [
      ['left', 15],
      ['center', 35],
      ['right', 55],
    ] as const) {
      const layout = layoutOf(node('a', [N()], { ...fixed(60), align }));
      expect([lefts(layout)[0], markersOf(layout)[0]]).toEqual([left, ['1.', left - 14]]);
    }
    const bottom = layoutOf(
      node('a\nb', [N(), N()], { ...fixed(60, 100), verticalAlign: 'bottom' }),
    );
    expect(layoutMarkers(bottom).map((marker) => marker.y)).toEqual(
      bottom.lines.map((line) => line.baseline),
    );
    expect(bottom.lines[0]!.top).toBe(76);
  });

  it('hangs wrapped lines under the text at level 3, and sizes an automatic width', () => {
    // 70 wide leaves 25 beside three levels: "aaa " and "bbb".
    const layout = layoutOf(node('aaa bbb', [N(3)], fixed(70)));
    expect(lefts(layout)).toEqual([45, 45]);
    expect(markersOf(layout)).toEqual([['i.', 31]]);
    const auto = layoutOf(node('ab\nabcd', [B(2), N(4)]));
    expect(auto.width).toBe(80);
  });

  it('scales the levels and the gap with the size of the paragraph start', () => {
    const layout = layoutOf(node([run('a\n'), run('b', { size: 20 })], [N(2), N(2)]));
    expect(lefts(layout)).toEqual([30, 60]);
    expect(markersOf(layout)).toEqual([
      ['a.', 16],
      ['b.', 32],
    ]);
  });
});

describe('V112-A4 markers in the scene', () => {
  const content = (text: TextNodeV8) => textContent(text, layoutOf(text));

  it('emits a number as one run of its clusters, in the style of its paragraph start', () => {
    const styled = run('ab', { weight: 700, italic: true, color: red, underline: true });
    const { runs } = content(node([run('x\n'), styled], [N(), N()]));
    expect(runs.map((r) => r.clusters.map((c) => c.text).join(''))).toEqual([
      '1.',
      'x',
      '2.',
      'ab',
    ]);
    expect(runs[2]).toMatchObject({ weight: 700, italic: true, color: red, size: 10 });
    expect(runs[2]).not.toHaveProperty('underline');
    expect(runs[2]!.clusters.map((c) => c.x)).toEqual([1, 6]);
    expect(new Set(runs[2]!.clusters.map((c) => c.y))).toEqual(new Set([runs[3]!.clusters[0]!.y]));
  });

  it('keeps the longest prefix of whole markers at the cluster bound', () => {
    // Three clusters of room: "1." fits, "2." does not, and the bullet after it is left out too.
    const text = `a\nb\n${'c'.repeat(SCENE_TEXT_MAX_CLUSTERS - 5)}`;
    const { runs } = content(node(text, [N(), N(), B()]));
    expect(
      runs.map((r) =>
        r.clusters
          .map((c) => c.text)
          .join('')
          .slice(0, 2),
      ),
    ).toEqual(['1.', 'a', 'b', 'cc']);
    expect(runs.reduce((total, r) => total + r.clusters.length, 0)).toBeLessThanOrEqual(
      SCENE_TEXT_MAX_CLUSTERS,
    );
  });
});

function editor(nodes: readonly TextNodeV8[] = [node('ab\ncd\nef', null)]): Editor {
  const target = createEditor({
    document: doc(nodes),
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
  target.execute({ type: 'setViewportSize', width: 800, height: 600 });
  return target;
}
function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const edit = (target: Editor, anchor: number, focus = anchor) =>
  ok(target, { type: 'enterTextEdit', id: 't', anchor, focus });
const textNode = (target: Editor, id = 't') => target.query({ type: 'node', id }) as TextNodeV8;
const textOf = (target: Editor, id = 't') =>
  textNode(target, id)
    .runs.map((r) => r.text)
    .join('');
/** `-` plain, `*` bullet, `#` number, each list followed by its level above the first. */
const lists = (target: Editor, id = 't') => {
  const { paragraphs } = textNode(target, id);
  return textOf(target, id)
    .split('\n')
    .map((_, k) => {
      const { list, level } = paragraphs?.[k] ?? {};
      return (list === undefined ? '-' : list === 'bullet' ? '*' : '#') + (level ?? '');
    })
    .join(' ');
};
const depth = (target: Editor) => target.getSnapshot().history.undoDepth;
const NONE = { shift: false, ctrl: false, alt: false, meta: false };
const key = (target: Editor, name: string, extra: Record<string, unknown> = {}) =>
  target.execute({
    type: 'input',
    event: { kind: 'keydown', key: name, modifiers: NONE, ...extra },
  });
const SHIFT = { modifiers: { ...NONE, shift: true } };
const CTRL_SHIFT = { modifiers: { ...NONE, shift: true, ctrl: true } };
const type = (target: Editor, text: string) =>
  target.execute({ type: 'input', event: { kind: 'textinput', text } });
const compose = (target: Editor, kind: string, data?: string) =>
  target.execute({ type: 'input', event: { kind, data } } as unknown as Command);
const toggle = (target: Editor, list: 'bullet' | 'number' = 'number') =>
  target.execute({ type: 'toggleTextList', list });
const shift = (target: Editor, by: 1 | -1) => target.execute({ type: 'shiftTextListLevel', by });

function pending(): Editor {
  const target = editor([]);
  ok(target, { type: 'setTool', tool: 'text' });
  for (const kind of ['pointerdown', 'pointerup']) {
    target.execute({
      type: 'input',
      event: { kind, point: { x: 300, y: 300 }, modifiers: NONE },
    } as Command);
  }
  return target;
}

describe('V112-A5 commands and keys', () => {
  it('setTextList takes numbers and keeps the level of a paragraph that is a list', () => {
    const target = editor([node('a\nb\nc', [B(3), P, N(2)])]);
    ok(target, { type: 'setTextList', id: 't', start: 0, end: 5, list: 'number' });
    expect(lists(target)).toBe('#3 # #2');
    expect(depth(target)).toBe(1);
    ok(target, { type: 'setTextList', id: 't', start: 0, end: 5, list: 'number' });
    expect(depth(target)).toBe(1);
    ok(target, { type: 'setTextList', id: 't', start: 0, end: 0, list: 'bullet' });
    expect(lists(target)).toBe('*3 # #2');
    ok(target, { type: 'setTextList', id: 't', start: 0, end: 5, list: null });
    expect(textNode(target)).not.toHaveProperty('paragraphs');
  });

  it('indentTextList moves the touched list paragraphs within five levels, plain ones never', () => {
    const target = editor([node('a\nb\nc\nd', [N(), P, B(5), N(2)])]);
    const indent = (start: number, end: number, by: 1 | -1) =>
      ok(target, { type: 'indentTextList', id: 't', start, end, by });
    indent(0, 4, 1);
    expect(lists(target)).toBe('#2 - *5 #2');
    indent(0, 7, -1);
    expect(lists(target)).toBe('# - *4 #');
    expect(depth(target)).toBe(2);
    // Nothing can move: no step.
    indent(0, 3, -1);
    indent(2, 2, 1);
    expect(depth(target)).toBe(2);
    target.execute({ type: 'undo' });
    expect(lists(target)).toBe('#2 - *5 #2');
    const plain = editor();
    ok(plain, { type: 'indentTextList', id: 't', start: 0, end: 8, by: 1 });
    expect([depth(plain), textNode(plain).paragraphs]).toEqual([0, undefined]);
  });

  it('refuses a bad step, range, node, toggle and binding', () => {
    const target = editor([node('a', [N()])]);
    const base = { type: 'indentTextList', id: 't', start: 0, end: 0, by: 1 };
    for (const [change, code, path] of [
      [{ by: 2 }, 'editor.invalid-command', '/by'],
      [{ by: '1' }, 'editor.invalid-command', '/by'],
      [{ start: '0' }, 'editor.invalid-command', '/start'],
      [{ end: 99 }, 'editor.invalid-text-range', '/end'],
      [{ id: 3 }, 'editor.invalid-command', '/id'],
    ] as const) {
      expect(target.execute({ ...base, ...change } as unknown as Command)).toMatchObject({
        ok: false,
        code,
        path,
      });
    }
    expect(target.execute({ ...base, id: 'x' } as Command)).toMatchObject({
      code: 'editor.unknown-node',
    });
    expect(
      target.execute({ type: 'shiftTextListLevel', by: 0 } as unknown as Command),
    ).toMatchObject({ ok: false, code: 'editor.invalid-command', path: '/by' });
    const bind = (action: string, args: unknown) =>
      target.execute({
        type: 'setKeymap',
        bindings: [{ chord: 'F2', action, args }],
      } as unknown as Command).ok;
    expect([
      bind('toggleTextList', { list: 'number' }),
      bind('shiftTextListLevel', { by: -1 }),
      bind('shiftTextListLevel', { by: 2 }),
      bind('shiftTextListLevel', undefined),
    ]).toEqual([true, true, false, false]);
  });

  it('toggles between the kinds, keeping levels, and off when all are of the kind', () => {
    const target = editor([node('a\nb\nc', [B(2), N(), P])]);
    edit(target, 0, 3);
    toggle(target, 'number');
    expect(lists(target)).toBe('#2 # -');
    expect(target.getSnapshot().textEdit).toMatchObject({ anchor: 0, focus: 3 });
    toggle(target, 'bullet');
    expect(lists(target)).toBe('*2 * -');
    toggle(target, 'bullet');
    expect(lists(target)).toBe('- - -');
    expect(depth(target)).toBe(3);
    // Outside edit mode: every selected unlocked text.
    const many = editor([node('a', [B()]), node('b', null, { locked: true }, 'l')]);
    ok(many, { type: 'setSelection', ids: ['t', 'l'] });
    toggle(many);
    expect([lists(many), lists(many, 'l'), depth(many)]).toEqual(['#', '-', 1]);
  });

  it('acts on Ctrl+Shift+7 in and out of edit mode, once while held, also while composing', () => {
    const target = editor();
    edit(target, 0);
    expect(key(target, '&', { ...CTRL_SHIFT, code: 'Digit7' })).toMatchObject({ consumed: true });
    expect(lists(target)).toBe('# - -');
    key(target, '&', { ...CTRL_SHIFT, code: 'Digit7', repeat: true });
    expect(lists(target)).toBe('# - -');
    compose(target, 'compositionstart');
    compose(target, 'compositionupdate', '가');
    expect(
      key(target, 'Process', { ...CTRL_SHIFT, code: 'Digit7', composing: true }),
    ).toMatchObject({ ok: true, consumed: true });
    expect([textOf(target), lists(target)]).toEqual(['가ab\ncd\nef', '- - -']);
    ok(target, { type: 'exitTextEdit' });
    key(target, '&', { ...CTRL_SHIFT, code: 'Digit7' });
    expect(lists(target)).toBe('# # #');
  });

  it('Tab and Shift+Tab move the caret item or the selected items, one step a press', () => {
    const target = editor([node('ab\ncd\nef\ngh', [N(), P, B(), N(5)])]);
    edit(target, 1);
    expect(key(target, 'Tab')).toMatchObject({ ok: true, consumed: true });
    expect(lists(target)).toBe('#2 - * #5');
    expect(target.getSnapshot().textEdit).toMatchObject({ anchor: 1, focus: 1 });
    // A selection over a list item, a plain paragraph, an item and one at the last level.
    edit(target, 1, 10);
    key(target, 'Tab');
    expect(lists(target)).toBe('#3 - *2 #5');
    expect(target.getSnapshot().textEdit).toMatchObject({ anchor: 1, focus: 10 });
    expect(depth(target)).toBe(2);
    // A range that ends at a paragraph's first offset does not touch it.
    edit(target, 0, 6);
    key(target, 'Tab', SHIFT);
    expect(lists(target)).toBe('#2 - *2 #5');
    // A held key goes on, and stops at the ends.
    edit(target, 6);
    for (let k = 0; k < 6; k += 1) key(target, 'Tab', { repeat: k > 0 });
    expect(lists(target)).toBe('#2 - *5 #5');
    for (let k = 0; k < 6; k += 1) key(target, 'Tab', { ...SHIFT, repeat: k > 0 });
    expect(lists(target)).toBe('#2 - * #5');
    const steps = depth(target);
    expect(key(target, 'Tab', SHIFT)).toMatchObject({ ok: true, consumed: true });
    expect(depth(target)).toBe(steps);
    target.execute({ type: 'undo' });
    expect(lists(target)).toBe('#2 - *2 #5');
  });

  it('Tab changes nothing in a text without lists, on a pending node and with other modifiers', () => {
    const target = editor();
    edit(target, 0);
    type(target, 'x');
    expect(key(target, 'Tab')).toMatchObject({ ok: true, consumed: true });
    expect(key(target, 'Tab', SHIFT)).toMatchObject({ ok: true, consumed: true });
    // No merge break: the next character joins the step of the first.
    type(target, 'y');
    expect([textOf(target), depth(target), textNode(target).paragraphs]).toEqual([
      'xyab\ncd\nef',
      1,
      undefined,
    ]);
    expect(target.getSnapshot().textEdit).not.toBeNull();
    const fresh = pending();
    toggle(fresh);
    expect(key(fresh, 'Tab')).toMatchObject({ ok: true, consumed: true });
    expect(shift(fresh, 1)).toEqual({ ok: true, ids: [] });
    expect(fresh.getSnapshot().textEdit!.pending).toMatchObject({ list: 'number' });
    type(fresh, 'hi');
    expect(lists(fresh, fresh.getSnapshot().textEdit!.id!)).toBe('#');
    expect(
      textKeyRoute(
        { kind: 'keydown', key: 'Tab', modifiers: { ...NONE, ctrl: true } },
        'other',
        () => undefined,
      ),
    ).toEqual({ type: 'ignore' });
  });

  it('a Tab that moves a level breaks the merge of typing', () => {
    const target = editor([node('a', [N()])]);
    edit(target, 1);
    type(target, 'x');
    key(target, 'Tab');
    type(target, 'y');
    expect([textOf(target), lists(target), depth(target)]).toEqual(['axy', '#2', 3]);
  });

  it('outside edit mode Tab stays the canvas key; the command moves whole selected texts', () => {
    const target = editor([
      node('a\nb', [N(), P]),
      node('x', [B(2)], {}, 'u'),
      node('y', [N()], { locked: true }, 'l'),
      node('z', null, {}, 'p'),
    ]);
    ok(target, { type: 'setSelection', ids: ['t'] });
    // A press on the canvas arms Tab for siblings (V93-K3); it selects the next layer.
    key(target, 'Tab');
    expect(target.getSnapshot().selection).not.toEqual(['t']);
    expect(target.getSnapshot().selection).toHaveLength(1);
    expect(lists(target)).toBe('# -');
    expect(shift(editor(), 1)).toEqual({ ok: true, ids: [] });
    ok(target, { type: 'setSelection', ids: ['t', 'u', 'l', 'p'] });
    ok(target, { type: 'shiftTextListLevel', by: 1 });
    expect([lists(target), lists(target, 'u'), lists(target, 'l'), lists(target, 'p')]).toEqual([
      '#2 -',
      '*3',
      '#',
      '-',
    ]);
    expect(depth(target)).toBe(1);
    ok(target, { type: 'shiftTextListLevel', by: -1 });
    ok(target, { type: 'shiftTextListLevel', by: -1 });
    expect([lists(target), lists(target, 'u'), depth(target)]).toEqual(['# -', '*', 3]);
    // Nothing left to move: no step.
    ok(target, { type: 'shiftTextListLevel', by: -1 });
    expect(depth(target)).toBe(3);
  });

  it('a chord a host binds to a level runs in edit mode and repeats while held', () => {
    const target = editor([node('a', [N()])]);
    ok(target, {
      type: 'setKeymap',
      bindings: [{ chord: 'F6', action: 'shiftTextListLevel', args: { by: 1 } }],
    });
    edit(target, 0);
    expect(key(target, 'F6')).toMatchObject({ ok: true, consumed: true });
    key(target, 'F6', { repeat: true });
    expect(lists(target)).toBe('#3');
    // Tab works whatever the keymap says.
    key(target, 'Tab', SHIFT);
    expect(lists(target)).toBe('#2');
    ok(target, { type: 'exitTextEdit' });
    key(target, 'F6');
    expect(lists(target)).toBe('#3');
  });

  it('Enter continues at the level, moves an empty item out, and ends the list at the first', () => {
    const target = editor([node('ab', [N(3)])]);
    edit(target, 2);
    key(target, 'Enter');
    expect([textOf(target), lists(target)]).toEqual(['ab\n', '#3 #3']);
    expect(key(target, 'Enter')).toMatchObject({ ok: true, consumed: true });
    expect([textOf(target), lists(target)]).toEqual(['ab\n', '#3 #2']);
    key(target, 'Enter');
    expect(lists(target)).toBe('#3 #');
    key(target, 'Enter');
    expect([textOf(target), lists(target)]).toEqual(['ab\n', '#3 -']);
    expect(target.getSnapshot().textEdit).toMatchObject({ anchor: 3, focus: 3 });
    expect(depth(target)).toBe(4);
    target.execute({ type: 'undo' });
    expect(lists(target)).toBe('#3 #');
    expect(target.getSnapshot().textEdit).toMatchObject({ anchor: 3, focus: 3 });
  });

  it('Backspace at the start of an item clears its list and level; elsewhere it deletes', () => {
    const target = editor([node('ab\ncd', [N(), N(4)])]);
    edit(target, 3);
    expect(key(target, 'Backspace')).toMatchObject({ ok: true, consumed: true });
    expect([textOf(target), lists(target), depth(target)]).toEqual(['ab\ncd', '# -', 1]);
    edit(target, 1);
    key(target, 'Backspace');
    expect([textOf(target), lists(target)]).toEqual(['b\ncd', '# -']);
  });

  it('keeps kind and level through edits, and renumbers', () => {
    const target = editor([node('a\nb\nc', [N(), N(2), N()])]);
    const numbers = () => markersOf(layoutOf(textNode(target))).map(([text]) => text);
    expect(numbers()).toEqual(['1.', 'a.', '2.']);
    ok(target, { type: 'setText', id: 't', start: 1, end: 1, text: '\nx' });
    expect([lists(target), numbers()]).toEqual(['# # #2 #', ['1.', '2.', 'a.', '3.']]);
    ok(target, { type: 'setText', id: 't', start: 0, end: 2, text: '' });
    expect([lists(target), numbers()]).toEqual(['# #2 #', ['1.', 'a.', '2.']]);
  });

  it('composes Korean in a numbered item; a 229 Tab changes nothing, a plain Tab after it moves', () => {
    const target = editor([node('a\n', [N(), N()])]);
    edit(target, 2);
    compose(target, 'compositionstart');
    compose(target, 'compositionupdate', 'ㄱ');
    compose(target, 'compositionupdate', '가');
    expect(key(target, 'Tab', { ime: true })).toMatchObject({ consumed: false, passThrough: true });
    expect(key(target, 'Process', { composing: true })).toMatchObject({ passThrough: true });
    expect(lists(target)).toBe('# #');
    expect(target.getSnapshot().textEdit!.composition).not.toBeNull();
    compose(target, 'compositionend', '가');
    expect([textOf(target), lists(target)]).toEqual(['a\n가', '# #']);
    key(target, 'Tab');
    expect([textOf(target), lists(target)]).toEqual(['a\n가', '# #2']);
    // The command during a composition commits it first.
    compose(target, 'compositionstart');
    compose(target, 'compositionupdate', '나');
    shift(target, -1);
    expect([textOf(target), lists(target)]).toEqual(['a\n가나', '# #']);
  });

  it('a pending node takes the kind; the other kind replaces it, the same turns it off', () => {
    const target = pending();
    toggle(target, 'bullet');
    toggle(target, 'number');
    expect(target.getSnapshot().textEdit!.pending!.list).toBe('number');
    toggle(target, 'number');
    expect(target.getSnapshot().textEdit!.pending).not.toHaveProperty('list');
    toggle(target, 'number');
    ok(target, { type: 'paste', text: 'a\nb' });
    expect(lists(target, target.getSnapshot().textEdit!.id!)).toBe('# #');
    expect(depth(target)).toBe(1);
  });

  it('createText takes kinds and levels; a bad level fails at the node', () => {
    const target = editor([]);
    const create = (paragraphs: unknown) =>
      target.execute({
        type: 'createText',
        parent: 'p1',
        frame: { x: 0, y: 0, width: 50, height: 20 },
        runs: [run('a\nb')],
        paragraphs,
      } as unknown as Command);
    const made = create([N(2), B()]);
    expect(made.ok && textNode(target, made.ids[0]).paragraphs).toEqual([N(2), B()]);
    expect(create([N(), { list: 'number', level: 7 }])).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
    });
  });

  it('exports a number as its own text before its item', () => {
    const target = editor([node('ab', [N()])]);
    const svg = JSON.stringify(target.query({ type: 'exportSvg', ids: ['t'] }));
    expect(svg.match(/<text /gu)).toHaveLength(2);
    expect(svg).toMatch(/>1<\/tspan><tspan[^>]*>\.<\/tspan><\/text><text /u);
  });
});

describe('V112-A6 panel and lists of commands', () => {
  const panel = (target: Editor) =>
    renderToString(
      createElement(
        EditorProvider as ComponentType<{ editor: Editor }>,
        { editor: target },
        createElement(PropertyPanel),
      ),
    );
  const pressed = (target: Editor, name: string) =>
    /aria-pressed="(\w+)"/u.exec(
      new RegExp(`<button[^>]*data-testid="text-${name}"[^>]*>`, 'u').exec(panel(target))?.[0] ??
        '',
    )?.[1];
  const both = (target: Editor) => [
    pressed(target, 'bullet-list'),
    pressed(target, 'numbered-list'),
  ];

  it('presses each list button for its own kind, mixed for a part', () => {
    const target = editor([node('ab\ncd\nef', [N(), N(2), B()])]);
    ok(target, { type: 'setSelection', ids: ['t'] });
    expect(both(target)).toEqual(['mixed', 'mixed']);
    edit(target, 0, 5);
    expect(both(target)).toEqual(['false', 'true']);
    edit(target, 7);
    expect(both(target)).toEqual(['true', 'false']);
    const fresh = pending();
    toggle(fresh, 'number');
    expect(both(fresh)).toEqual(['false', 'true']);
    expect(panel(fresh)).toContain('aria-label="Numbered list"');
  });

  it('names the new actions in the shortcut list, with Tab as a fixed key', () => {
    const target = editor();
    const keymap = target.query({ type: 'keymap' }) as Parameters<typeof shortcutGroups>[0];
    const text = shortcutGroups(keymap).find(({ title }) => title === 'Text')!;
    const row = (label: string) => text.rows.find((entry) => entry.label === label)?.chords;
    expect(row('Numbered list')).toEqual(['Ctrl+Shift+7']);
    expect(row('Increase list level')).toEqual(['Tab']);
    expect(row('Decrease list level')).toEqual(['Shift+Tab']);
    // A chord a host binds stands beside the fixed key.
    ok(target, {
      type: 'setKeymap',
      bindings: [{ chord: 'F6', action: 'shiftTextListLevel', args: { by: 1 } }],
    });
    const bound = shortcutGroups(
      target.query({ type: 'keymap' }) as Parameters<typeof shortcutGroups>[0],
    ).find(({ title }) => title === 'Text')!;
    expect(bound.rows.find((entry) => entry.label === 'Increase list level')?.chords).toEqual([
      'F6',
      'Tab',
    ]);
  });

  it('lists the three in the command search; the levels need a selection', () => {
    const target = editor([node('a', [N()])]);
    const entries = () => commandEntries(target.getSnapshot());
    const named = (label: string) => entries().find((entry) => entry.label === label)!;
    expect(named('Numbered list')).toMatchObject({ disabled: true, shortcut: 'Ctrl+Shift+7' });
    expect(named('Increase list level')).toMatchObject({ disabled: true });
    ok(target, { type: 'setSelection', ids: ['t'] });
    expect(named('Increase list level').disabled).toBe(false);
    expect(named('Decrease list level')).toMatchObject({ disabled: false });
    ok(target, { type: 'runAction', action: 'shiftTextListLevel', args: { by: 1 } });
    expect(lists(target)).toBe('#2');
  });
});
