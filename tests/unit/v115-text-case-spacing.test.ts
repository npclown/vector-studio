import type { TextLayoutResult } from '@vector-studio/contracts';
import type { Color, DocumentV8, InstanceNodeV8, TextNodeV8, TextRun } from '@vector-studio/model';
import { parseDocument, sameTextStyle, serializeDocument } from '@vector-studio/model';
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
import { displayRuns, displayText } from '../../packages/editor-core/src/text-case.js';
import { createCaretModel, textStops } from '../../packages/editor-core/src/text-caret.js';
import { layoutMarkers } from '../../packages/editor-core/src/text-lists.js';
import { layoutRequest, refitFrame, TextLayoutCache } from '../../packages/editor-core/src/text.js';
import {
  textPropsCommand,
  textRunStyle,
  textStyleCommand,
} from '../../packages/ui/src/property-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { v8Node } from '../support/schema-v7.js';

// V-115 contract (docs/plans/viz-v115-text-case-spacing-contract.md), stage 1: the document keys
// (V115-A1), the display text (A2), layout and scene (A3), the commands (A5) and the panel (A6).
// A4 is `v115-main-texts.test.ts`. Layouts come from the fake port: a letter advances 0.5 em and
// a line is 1.2 times its size, so at size 10 a line is 12 high.

const black: Color = { r: 0, g: 0, b: 0, a: 1 };

const run = (text: string, extra: Partial<TextRun> = {}): TextRun => ({
  text,
  family: 'Test',
  size: 10,
  color: black,
  ...extra,
});

const BASE = {
  parent: 'p1',
  rotation: 0,
  constraints: { horizontal: 'start', vertical: 'start' },
  opacity: 1,
  visible: true,
};

function node(
  runs: readonly unknown[] | string,
  props: Record<string, unknown> = {},
  id = 't',
): TextNodeV8 {
  return v8Node({
    ...BASE,
    id,
    name: id,
    frame: { x: 0, y: 0, width: 100, height: 100 },
    type: 'text',
    runs: typeof runs === 'string' ? [run(runs)] : runs,
    sizing: 'autoWidth',
    align: 'left',
    letterSpacing: 0,
    lineHeight: 1.2,
    ...props,
  }) as unknown as TextNodeV8;
}

const doc = (nodes: readonly { id: string; parent?: string }[]) =>
  ({
    schemaVersion: 8,
    id: 'doc',
    pages: [
      {
        id: 'p1',
        name: 'Page 1',
        children: nodes.filter((n) => n.parent === 'p1').map((n) => n.id),
      },
    ],
    nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
  }) as unknown as DocumentV8;

const fixed = (width: number, height = 100) => ({
  sizing: 'fixed',
  frame: { x: 0, y: 0, width, height },
});
const autoHeight = (width: number) => ({
  sizing: 'autoHeight',
  frame: { x: 0, y: 0, width, height: 10 },
});
const layoutOf = (text: TextNodeV8) => new TextLayoutCache(createFakeTextLayout()).layout(text);
const tops = (layout: TextLayoutResult) => layout.lines.map((line) => line.top);
const shown = (text: TextNodeV8) =>
  textContent(text, layoutOf(text))
    .runs.map((r) => r.clusters.map((c) => c.text).join(''))
    .join('|');

function editor(nodes: readonly { id: string; parent?: string }[] = [node('ab\ncd\nef')]): Editor {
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
const textNode = (target: Editor, id = 't') => target.query({ type: 'node', id }) as TextNodeV8;
const depth = (target: Editor) => target.getSnapshot().history.undoDepth;
/** Each run as `text` or `text/case`. */
const runsOf = (target: Editor, id = 't') =>
  textNode(target, id).runs.map((r) => (r.case === undefined ? r.text : `${r.text}/${r.case}`));
const restyle = (target: Editor, start: number, end: number, style: object) =>
  target.execute({ type: 'setTextStyle', id: 't', start, end, style });

describe('V115-A1 document', () => {
  const parse = (text: TextNodeV8) => parseDocument(JSON.stringify(doc([text])));
  const stored = (text: TextNodeV8) => {
    const result = parse(text);
    if (!result.ok) throw new Error(`${result.code} ${result.path}`);
    const bytes = serializeDocument(result.document);
    const again = parseDocument(bytes);
    expect(again.ok && serializeDocument(again.document)).toBe(bytes);
    return (JSON.parse(bytes) as DocumentV8).nodes.t as TextNodeV8;
  };

  it('keeps case after strikethrough and the spacing after paragraphs, and drops the defaults', () => {
    const kept = stored(
      node(
        [
          { case: 'upper', strikethrough: true, ...run('ab\n'), weight: 700 },
          { ...run('cd'), case: 'title' },
        ],
        { paragraphSpacing: 8, paragraphs: [{ list: 'bullet' }, {}], verticalAlign: 'middle' },
      ),
    );
    expect(Object.keys(kept.runs[0]!)).toEqual([
      'text',
      'family',
      'size',
      'color',
      'weight',
      'strikethrough',
      'case',
    ]);
    expect(kept.runs.map((r) => r.case)).toEqual(['upper', 'title']);
    const keys = Object.keys(kept);
    expect(keys.slice(keys.indexOf('lineHeight'), keys.indexOf('lineHeight') + 4)).toEqual([
      'lineHeight',
      'verticalAlign',
      'paragraphs',
      'paragraphSpacing',
    ]);
    expect(kept.paragraphSpacing).toBe(8);
    const plain = stored(node([{ ...run('ab'), case: 'none' }], { paragraphSpacing: 0 }));
    expect(plain.runs[0]).not.toHaveProperty('case');
    expect(plain).not.toHaveProperty('paragraphSpacing');
    expect(stored(node('ab', { paragraphSpacing: 4096 })).paragraphSpacing).toBe(4096);
    expect(stored(node([{ ...run('ab'), case: 'lower' }])).runs[0]!.case).toBe('lower');
  });

  it('refuses each bad value at its path', () => {
    for (const value of ['UPPER', 'capitalize', '', 1, null, true]) {
      expect(parse(node([{ ...run('ab'), case: value }])), String(value)).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path: '/nodes/t/runs/0/case',
      });
    }
    for (const value of [-1, 4096.5, '8', null, Number.NaN]) {
      const text = JSON.stringify(doc([node('ab', { paragraphSpacing: 'X' })])).replace(
        '"X"',
        typeof value === 'number' && Number.isNaN(value) ? '1e999' : JSON.stringify(value),
      );
      expect(parseDocument(text), String(value)).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path: '/nodes/t/paragraphSpacing',
      });
    }
  });

  it('holds runs that differ only in case apart, and refuses equal neighbours', () => {
    expect(sameTextStyle(run('a'), run('b', { case: 'none' }))).toBe(true);
    expect(sameTextStyle(run('a', { case: 'upper' }), run('b'))).toBe(false);
    expect(sameTextStyle(run('a', { case: 'upper' }), run('b', { case: 'title' }))).toBe(false);
    expect(stored(node([run('ab', { case: 'upper' }), run('cd')])).runs).toHaveLength(2);
    for (const pair of [
      [run('ab', { case: 'upper' }), run('cd', { case: 'upper' })],
      [run('ab', { case: 'none' }), run('cd')],
    ]) {
      expect(parse(node(pair))).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path: '/nodes/t/runs/1',
      });
    }
  });

  it('refuses both keys in a v7 document and in a fragment below v8', () => {
    const seven = (text: TextNodeV8) => {
      const { blendMode: _blend, ...old } = text as unknown as Record<string, unknown>;
      void _blend;
      return parseDocument(
        JSON.stringify({
          schemaVersion: 7,
          id: 'doc',
          pages: [{ id: 'p1', name: 'Page 1', children: ['t'] }],
          nodes: { t: old },
        }),
      );
    };
    expect(seven(node('ab')).ok).toBe(true);
    expect(seven(node([run('ab', { case: 'upper' })]))).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: '/nodes/t/runs/0/case',
    });
    expect(seven(node('ab', { paragraphSpacing: 4 }))).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: '/nodes/t/paragraphSpacing',
    });

    for (const [text, tail] of [
      [node([run('ab', { case: 'upper' })]), '/runs/0/case'],
      [node('a\nb', { paragraphSpacing: 4 }), '/paragraphSpacing'],
    ] as const) {
      const source = editor([text]);
      source.execute({ type: 'copy', ids: ['t'] });
      const written = String(source.query({ type: 'clipboard' }));
      const target = editor([]);
      ok(target, { type: 'paste', text: written });
      const pasted = Object.values(target.getSnapshot().document.nodes).find(
        (n): n is TextNodeV8 => n.type === 'text',
      )!;
      expect([pasted.runs[0]!.case, pasted.paragraphSpacing]).toEqual([
        text.runs[0]!.case,
        text.paragraphSpacing,
      ]);
      const split = written.indexOf('\n') + 1;
      const body = JSON.parse(written.slice(split)) as Record<string, unknown>;
      const refused = editor([]).execute({
        type: 'paste',
        text: written.slice(0, split) + JSON.stringify({ ...body, schemaVersion: 7 }),
      });
      expect(refused).toMatchObject({ ok: false, code: 'document.invalid-field' });
      expect(!refused.ok && refused.path?.endsWith(tail), tail).toBe(true);
    }
  });
});

describe('V115-A2 display text', () => {
  const as = (mode: NonNullable<TextRun['case']>, text: string) =>
    displayText([run(text, { case: mode })]);

  it('maps each case, and leaves a run without one alone', () => {
    expect(as('upper', 'Hello wORLD é 한글 1a')).toBe('HELLO WORLD É 한글 1A');
    expect(as('lower', 'Hello wORLD É ΑΣ')).toBe('hello world é ασ');
    expect(as('title', 'hello wORLD éa')).toBe('Hello WORLD Éa');
    expect(as('none', 'Hello')).toBe('Hello');
    const plain = [run('Hello'), run('x', { size: 4 })];
    expect(displayRuns(plain)).toBe(plain);
    const mixed = [run('ab', { case: 'upper' }), run('cd')];
    expect(displayRuns(mixed)[1]).toBe(mixed[1]);
    expect(displayRuns(mixed)[0]).toEqual({ ...mixed[0], text: 'AB' });
  });

  it('keeps a code point whose mapping has another length, and every mark', () => {
    expect(as('upper', 'straße ŉ ﬁ ﬂ ǰ և')).toBe('STRAßE ŉ ﬁ ﬂ ǰ և');
    expect(as('lower', 'İI')).toBe('İi');
    // Deseret: surrogate pairs map to pairs.
    expect(as('upper', '\u{10428}\u{10429}')).toBe('\u{10400}\u{10401}');
    expect(as('lower', '\u{10400}')).toBe('\u{10428}');
    expect(as('title', '\u{10428}\u{10429}')).toBe('\u{10400}\u{10429}');
    // U+0345 would become the letter U+0399.
    expect(as('upper', 'α\u0345')).toBe('Α\u0345');
    expect(as('title', '\u0345α')).toBe('\u0345α');
  });

  it('starts a word after spaces, LF and punctuation, not after digits, marks or inner apostrophes', () => {
    expect(as('title', 'one two\nthree-four (five) "six"')).toBe(
      'One Two\nThree-Four (Five) "Six"',
    );
    expect(as('title', "don't o'neil rock\u2019n 3rd x1y")).toBe(
      "Don't O'neil Rock\u2019n 3rd X1y",
    );
    expect(as('title', "'hello world' \u2018quoted\u2019")).toBe(
      "'Hello World' \u2018Quoted\u2019",
    );
    expect(as('title', 'e\u0301a b\u0301c')).toBe('E\u0301a B\u0301c');
    expect(as('title', 'co\u00ADoperate zero\u200Djoin')).toBe('Co\u00ADoperate Zero\u200Djoin');
    expect(as('title', '\u00ADab')).toBe('\u00ADAb');
    expect(as('title', 'iPhone')).toBe('IPhone');
  });

  it('leaves Georgian alone and gives the digraphs their title form', () => {
    expect(as('title', 'აბგ დე')).toBe('აბგ დე');
    expect(as('title', 'ǆa ǉb ǌc ǳd')).toBe('ǅa ǈb ǋc ǲd');
    expect(as('upper', 'ǆ')).toBe('Ǆ');
    // A letter typed in its title form stays.
    expect(as('title', 'ǅa ǲb')).toBe('ǅa ǲb');
  });

  it('looks at the code point before a run boundary', () => {
    const runs = [run('ab', { size: 4, case: 'title' }), run('cd e', { case: 'title' })];
    expect(displayText(runs)).toBe('Abcd E');
    expect(displayText([run('ab '), run('cd', { case: 'title' })])).toBe('ab Cd');
    expect(displayText([run("it'"), run('s', { case: 'title' })])).toBe("it's");
  });

  it('has the length and the grapheme stops of the node text, for every code point with a case form', () => {
    const contexts = (c: string) => [c, `a${c}`, `${c}a`, `a${c}b`, ` ${c} `, `\u0301${c}\u0301`];
    const bad: string[] = [];
    for (let value = 0; value <= 0x10ffff; value += 1) {
      if (value >= 0xd800 && value <= 0xdfff) continue;
      const c = String.fromCodePoint(value);
      // A code point without a case form is never replaced.
      if (c.toUpperCase() === c && c.toLowerCase() === c) continue;
      for (const mode of ['upper', 'lower', 'title'] as const) {
        for (const text of contexts(c)) {
          const runs = [run(text, { case: mode })];
          const out = displayRuns(runs);
          if (out[0]!.text === text) continue;
          if (
            out[0]!.text.length !== text.length ||
            [...textStops(out)].join() !== [...textStops(runs)].join()
          ) {
            bad.push(`${value.toString(16)} ${mode}`);
          }
        }
      }
    }
    expect(bad).toEqual([]);
  }, 60_000);

  it('has the length of the node text for random strings over mixed runs', () => {
    let seed = 115;
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const pool = ['a', 'B', ' ', "'", 'ß', 'İ', 'ǆ', 'ა', '1', '\u0301', '\u0345', '\u00AD'];
    pool.push('\u{10428}', '한', '\n', 'ﬁ', 'σ', '-');
    const modes = ['none', 'upper', 'lower', 'title'] as const;
    for (let round = 0; round < 2000; round += 1) {
      const runs = Array.from({ length: 1 + next(3) }, (_, k) =>
        run(Array.from({ length: next(8) }, () => pool[next(pool.length)]!).join(''), {
          case: modes[next(4)]!,
          size: 10 + k,
        }),
      );
      const out = displayRuns(runs);
      expect(out.map((r) => r.text.length)).toEqual(runs.map((r) => r.text.length));
      expect([...textStops(out)]).toEqual([...textStops(runs)]);
    }
  });
});

describe('V115-A3 layout and scene', () => {
  it('asks the port for the display text and emits it at the same offsets', () => {
    const text = node([run('ab ', { case: 'upper' }), run('cd'), run(' ef', { case: 'title' })]);
    expect(layoutRequest(text).runs.map((r) => r.text)).toEqual(['AB ', 'cd', ' Ef']);
    const layout = layoutOf(text);
    expect(layout.clusters.map((c) => [c.start, c.end])).toEqual(
      layoutOf(node('ab cd ef')).clusters.map((c) => [c.start, c.end]),
    );
    expect(shown(text)).toBe('AB |cd| Ef');
    // The caret model reads the request: its stops are the node text's.
    const model = createCaretModel(layoutRequest(text), layout);
    expect(model.stops).toEqual([...textStops(text.runs)].sort((a, b) => a - b));
  });

  it('leaves list markers alone and cases the list items', () => {
    const text = node([run('ab\ncd', { case: 'upper' })], {
      paragraphs: [{ list: 'number' }, { list: 'number', level: 2 }],
    });
    const layout = layoutOf(text);
    expect(layoutMarkers(layout).map((m) => m.clusters.map((c) => c.text).join(''))).toEqual([
      '1.',
      'a.',
    ]);
    expect(shown(text)).toBe('1.|AB|a.|CD');
  });

  it('moves the lines after each paragraph down, and grows the height', () => {
    expect(tops(layoutOf(node('ab\ncd\nef', { paragraphSpacing: 5 })))).toEqual([0, 17, 34]);
    expect(layoutOf(node('ab\ncd\nef', { paragraphSpacing: 5 })).height).toBe(46);
    // One paragraph: the port's own result.
    const single = node('ab cd', { paragraphSpacing: 5 });
    expect(layoutOf(single)).toEqual(layoutOf(node('ab cd')));
    // Empty paragraphs count, a closing LF makes one more.
    const empties = layoutOf(node('a\n\nb\n', { paragraphSpacing: 3 }));
    expect([tops(empties), empties.height]).toEqual([[0, 15, 30, 45], 57]);
    // Wrapped lines of one paragraph stay together.
    const wrapped = layoutOf(node('ab cd ef\ngh', { ...autoHeight(15), paragraphSpacing: 4 }));
    expect([tops(wrapped), wrapped.height]).toEqual([[0, 12, 24, 40], 52]);
    const lines = wrapped.lines.map((line) => line.baseline - line.top);
    expect(new Set(lines).size).toBe(1);
    expect(wrapped.clusters.map((c) => c.y)).toEqual(
      wrapped.clusters.map((c) => wrapped.lines[c.line]!.baseline),
    );
    expect(wrapped.lines.map((line) => line.height)).toEqual([12, 12, 12, 12]);
  });

  it('keeps the alignments, and places the spaced text by its vertical alignment', () => {
    for (const align of ['left', 'center', 'right'] as const) {
      const spaced = layoutOf(node('abcd\nab', { ...fixed(60), align, paragraphSpacing: 6 }));
      const plain = layoutOf(node('abcd\nab', { ...fixed(60), align }));
      expect(spaced.lines.map((line) => line.left)).toEqual(plain.lines.map((line) => line.left));
      expect(tops(spaced)).toEqual([0, 18]);
    }
    const at = (verticalAlign: string) =>
      tops(layoutOf(node('ab\ncd', { ...fixed(60, 100), verticalAlign, paragraphSpacing: 6 })));
    expect(at('bottom')).toEqual([70, 88]);
    expect(at('middle')).toEqual([35, 53]);
  });

  it('moves list markers with their lines', () => {
    const text = node('ab\ncd\nef', {
      paragraphs: [{ list: 'bullet' }, {}, { list: 'number' }],
      paragraphSpacing: 10,
    });
    const layout = layoutOf(text);
    expect(tops(layout)).toEqual([0, 22, 44]);
    expect(layoutMarkers(layout).map((m) => [m.line, m.y])).toEqual([
      [0, layout.lines[0]!.baseline],
      [2, layout.lines[2]!.baseline],
    ]);
    expect(layout.height).toBe(56);
  });

  it('sizes the automatic modes with the spacing', () => {
    const wide = node('ab\ncd', { paragraphSpacing: 8 });
    expect(refitFrame(wide, layoutOf(wide))).toMatchObject({ width: 10, height: 32 });
    const tall = node('ab cd\nef', { ...autoHeight(15), paragraphSpacing: 8 });
    expect(refitFrame(tall, layoutOf(tall))).toMatchObject({ width: 15, height: 44 });
  });

  it('gives a point in a gap to the line below, and carets their line height', () => {
    const text = node('ab\ncd', { paragraphSpacing: 20 });
    const layout = layoutOf(text);
    const model = createCaretModel(layoutRequest(text), layout);
    expect(model.pointToOffset({ x: 0, y: 11 }).offset).toBe(0);
    expect(model.pointToOffset({ x: 0, y: 20 }).offset).toBe(3);
    expect(model.pointToOffset({ x: 0, y: 33 }).offset).toBe(3);
    const segment = model.caretSegment({ offset: 3, affinity: 'downstream' });
    expect(segment.map((point) => point.y)).toEqual([32, 44]);
    expect(model.selectionRects(0, 5).map((rect) => [rect.y, rect.height])).toEqual([
      [0, 12],
      [32, 12],
    ]);
  });

  it('draws an instance text with the source spacing and the override case', () => {
    const target = editor([node('ab\ncd', { paragraphSpacing: 6 })]);
    const symbol = ok(target, { type: 'createSymbol', ids: ['t'] })[0]!;
    const instance = ok(target, {
      type: 'createInstance',
      symbol,
      parent: 'p1',
      x: 200,
      y: 200,
    } as unknown as Command)[0]!;
    ok(target, {
      type: 'setInstanceText',
      id: instance,
      node: 't',
      runs: [run('x\ny', { case: 'upper' })],
    });
    const kept = target.query({ type: 'node', id: instance }) as InstanceNodeV8;
    expect(kept.textOverrides.t!.runs[0]!.case).toBe('upper');
    ok(target, { type: 'detachInstances', ids: [instance] });
    const copy = Object.values(target.getSnapshot().document.nodes).find(
      (n): n is TextNodeV8 => n.type === 'text' && n.id !== 't',
    )!;
    expect([copy.paragraphSpacing, shown(copy), layoutOf(copy).height]).toEqual([6, 'X|Y', 30]);
  });
});

describe('V115-A3 the layout cache and lists in a box', () => {
  it('gives texts that differ only in spacing their own layouts, with and without lists', () => {
    for (const paragraphs of [undefined, [{ list: 'bullet' }, {}]]) {
      const cache = new TextLayoutCache(createFakeTextLayout());
      const at = (paragraphSpacing: number) =>
        tops(cache.layout(node('ab\ncd', { paragraphSpacing, paragraphs })));
      expect([at(8), at(16), at(8), at(0)]).toEqual([
        [0, 20],
        [0, 28],
        [0, 20],
        [0, 12],
      ]);
    }
    const target = editor([node('ab\ncd')]);
    ok(target, { type: 'setTextProps', id: 't', paragraphSpacing: 8 });
    ok(target, { type: 'setTextProps', id: 't', paragraphSpacing: 16 });
    expect(textNode(target).frame.height).toBe(40);
    target.execute({ type: 'undo' });
    expect(textNode(target)).toMatchObject({ paragraphSpacing: 8, frame: { height: 32 } });
  });

  it('places a spaced list with levels by its vertical alignment', () => {
    const at = (verticalAlign: string) => {
      const layout = layoutOf(
        node('ab\ncd\nef', {
          ...fixed(60, 100),
          verticalAlign,
          paragraphSpacing: 5,
          paragraphs: [{ list: 'number' }, { list: 'bullet', level: 2 }, {}],
        }),
      );
      return [tops(layout), layoutMarkers(layout).map((m) => m.y - layout.lines[m.line]!.baseline)];
    };
    // 36 of lines and 10 of spacing in a box of 100.
    expect(at('bottom')).toEqual([
      [54, 71, 88],
      [0, 0],
    ]);
    expect(at('middle')).toEqual([
      [27, 44, 61],
      [0, 0],
    ]);
  });
});

describe('V115-A3 an instance drawn larger', () => {
  it('exports an instance with the override case and the scaled sizes, without detaching', () => {
    const target = editor([
      node('ab\ncd', {
        paragraphSpacing: 6,
        frame: { x: 0, y: 0, width: 10, height: 30 },
        constraints: { horizontal: 'scale', vertical: 'scale' },
      }),
    ]);
    const symbol = ok(target, { type: 'createSymbol', ids: ['t'] })[0]!;
    const instance = ok(target, {
      type: 'createInstance',
      symbol,
      parent: 'p1',
      x: 200,
      y: 200,
    } as unknown as Command)[0]!;
    const { frame } = target.query({ type: 'node', id: instance }) as InstanceNodeV8;
    ok(target, {
      type: 'setFrames',
      frames: [
        { id: instance, frame: { ...frame, width: frame.width * 2, height: frame.height * 2 } },
      ],
    });
    ok(target, {
      type: 'setInstanceText',
      id: instance,
      node: 't',
      runs: [run('x\ny', { case: 'upper' })],
    });
    const svg = JSON.stringify(target.query({ type: 'exportSvg', ids: [instance] }));
    expect(svg).toMatch(/font-size=\\"20\\"/u);
    expect(svg).toMatch(/>X<\/tspan>/u);
    expect(svg).toMatch(/>Y<\/tspan>/u);
    expect(svg).not.toMatch(/>[xy]<\/tspan>/u);
    // The second line stands a doubled line and a doubled spacing below the first.
    const ys = [...svg.matchAll(/<tspan x=\\"0\\" y=\\"([\d.]+)\\"/gu)].map((m) => Number(m[1]));
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(24 + 12, 6);

    // A1: the override's case in the stored bytes, and refused in a fragment below v8.
    const bytes = serializeDocument(target.getSnapshot().document);
    const read = parseDocument(bytes);
    expect(read.ok && serializeDocument(read.document)).toBe(bytes);
    expect(bytes).toContain('"case": "upper"');
    target.execute({ type: 'copy', ids: [instance] });
    const written = String(target.query({ type: 'clipboard' }));
    const split = written.indexOf('\n') + 1;
    const body = JSON.parse(written.slice(split)) as Record<string, unknown>;
    const refused = editor([]).execute({
      type: 'paste',
      text: written.slice(0, split) + JSON.stringify({ ...body, schemaVersion: 7 }),
    });
    expect(refused).toMatchObject({ ok: false, code: 'document.invalid-field' });
    expect(!refused.ok && refused.path?.endsWith('/textOverrides/t/runs/0/case')).toBe(true);
    expect(
      target.execute({
        type: 'setInstanceText',
        id: instance,
        node: 't',
        runs: [{ ...run('x'), case: 'big' }],
      } as unknown as Command),
    ).toMatchObject({ ok: false, code: 'document.invalid-field', path: '/runs/0/case' });
  });

  it('scales the source spacing with the sizes where the expansion scales them', () => {
    const target = editor([
      node('ab\ncd', {
        paragraphSpacing: 6,
        frame: { x: 0, y: 0, width: 10, height: 30 },
        constraints: { horizontal: 'scale', vertical: 'scale' },
      }),
    ]);
    const symbol = ok(target, { type: 'createSymbol', ids: ['t'] })[0]!;
    const instance = ok(target, {
      type: 'createInstance',
      symbol,
      parent: 'p1',
      x: 200,
      y: 200,
    } as unknown as Command)[0]!;
    const { frame } = target.query({ type: 'node', id: instance }) as InstanceNodeV8;
    ok(target, {
      type: 'setFrames',
      frames: [
        { id: instance, frame: { ...frame, width: frame.width * 2, height: frame.height * 2 } },
      ],
    });
    ok(target, { type: 'detachInstances', ids: [instance] });
    const copy = Object.values(target.getSnapshot().document.nodes).find(
      (n): n is TextNodeV8 => n.type === 'text' && n.id !== 't',
    )!;
    expect(copy).toMatchObject({ paragraphSpacing: 12, runs: [{ size: 20 }] });
  });
});

describe('V115-A5 commands', () => {
  it('setTextStyle sets and clears the case over a range; halves merge back', () => {
    const target = editor([node('abcd')]);
    expect(restyle(target, 0, 4, { case: 'upper' }).ok).toBe(true);
    expect(runsOf(target)).toEqual(['abcd/upper']);
    expect(restyle(target, 2, 4, { case: 'none' }).ok).toBe(true);
    expect(runsOf(target)).toEqual(['ab/upper', 'cd']);
    expect(restyle(target, 0, 2, { case: 'none' }).ok).toBe(true);
    expect(runsOf(target)).toEqual(['abcd']);
    expect(restyle(target, 1, 3, { case: 'title', weight: 700 }).ok).toBe(true);
    expect(runsOf(target)).toEqual(['a', 'bc/title', 'd']);
    expect(depth(target)).toBe(4);
    target.execute({ type: 'undo' });
    expect(runsOf(target)).toEqual(['abcd']);
    for (const value of ['UPPER', true, null, 0]) {
      expect(restyle(target, 0, 4, { case: value })).toMatchObject({
        ok: false,
        code: 'editor.invalid-command',
        path: '/style/case',
      });
    }
  });

  it('refits an automatic text after a case change', () => {
    // The stored frame is not the layout's until a command refits it.
    const target = editor([node('ab')]);
    expect(textNode(target).frame.width).toBe(100);
    ok(target, { type: 'setTextStyle', id: 't', start: 0, end: 2, style: { case: 'upper' } });
    expect(textNode(target).frame).toMatchObject({ width: 10, height: 12 });
  });

  it('typed and inserted text takes the case before it; setText takes one in its style', () => {
    const target = editor([node([run('ab', { case: 'upper' }), run('cd')])]);
    ok(target, { type: 'setText', id: 't', start: 2, end: 2, text: 'x' });
    expect(runsOf(target)).toEqual(['abx/upper', 'cd']);
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 1 });
    target.execute({ type: 'input', event: { kind: 'textinput', text: 'q' } });
    expect(runsOf(target)).toEqual(['aqbx/upper', 'cd']);
    ok(target, { type: 'exitTextEdit' });
    ok(target, {
      type: 'setText',
      id: 't',
      start: 6,
      end: 6,
      text: 'z',
      style: { case: 'lower' },
    });
    expect(runsOf(target)).toEqual(['aqbx/upper', 'cd', 'z/lower']);
    expect(
      target.execute({
        type: 'setText',
        id: 't',
        start: 0,
        end: 0,
        text: 'z',
        style: { case: 'big' },
      } as unknown as Command),
    ).toMatchObject({ ok: false, code: 'editor.invalid-command', path: '/style/case' });
  });

  it('the tool style and the toggles do not take a case', () => {
    const target = editor();
    expect(
      target.execute({
        type: 'setTextToolStyle',
        style: { family: 'Test', size: 10, color: black, case: 'upper' },
      } as unknown as Command),
    ).toMatchObject({ ok: false, code: 'editor.invalid-command', path: '/style/case' });
    expect(target.execute({ type: 'toggleTextStyle', key: 'case' } as unknown as Command).ok).toBe(
      false,
    );
  });

  it('setTextProps and createText take the spacing, refit, and refuse a bad one', () => {
    const target = editor([node('ab\ncd')]);
    ok(target, { type: 'setTextProps', id: 't', paragraphSpacing: 8 });
    expect(textNode(target)).toMatchObject({ paragraphSpacing: 8, frame: { height: 32 } });
    ok(target, { type: 'setTextProps', id: 't', paragraphSpacing: 0 });
    expect(textNode(target)).not.toHaveProperty('paragraphSpacing');
    expect(textNode(target).frame.height).toBe(24);
    expect(depth(target)).toBe(2);
    for (const value of [-1, 5000, '4']) {
      expect(
        target.execute({ type: 'setTextProps', id: 't', paragraphSpacing: value } as Command),
      ).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path: '/nodes/t/paragraphSpacing',
      });
    }
    const create = (paragraphSpacing: unknown) =>
      target.execute({
        type: 'createText',
        parent: 'p1',
        frame: { x: 0, y: 0, width: 50, height: 20 },
        runs: [run('a\nb', { case: 'title' })],
        paragraphSpacing,
      } as unknown as Command);
    const made = create(3);
    expect(made.ok && textNode(target, made.ids[0])).toMatchObject({
      paragraphSpacing: 3,
      runs: [{ case: 'title' }],
      frame: { height: 27 },
    });
    expect(create(-3)).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: '/paragraphSpacing',
    });
  });

  const inGroup = (constraints?: object) => [
    v8Node({
      ...BASE,
      id: 'g',
      name: 'g',
      frame: { x: 0, y: 0, width: 100, height: 100 },
      type: constraints === undefined ? 'group' : 'frame',
      children: ['t'],
      ...(constraints === undefined ? {} : { fill: null, stroke: null }),
    }) as unknown as { id: string; parent: string },
    node('ab\ncd', {
      parent: 'g',
      paragraphSpacing: 6,
      frame: { x: 0, y: 0, width: 10, height: 30 },
      ...(constraints === undefined ? {} : { constraints }),
    }),
  ];
  const resizeGroup = (target: Editor, width: number, height: number) =>
    ok(target, {
      type: 'setFrames',
      frames: [{ id: 'g', frame: { x: 0, y: 0, width, height } }],
    });

  it('scales the spacing with the sizes: group resize, uniform or not, and the scale constraint', () => {
    const uniform = editor(inGroup());
    resizeGroup(uniform, 200, 200);
    expect(textNode(uniform)).toMatchObject({ paragraphSpacing: 12, runs: [{ size: 20 }] });
    expect(textNode(uniform).frame.height).toBe(60);
    const stretched = editor(inGroup());
    resizeGroup(stretched, 400, 100);
    expect(textNode(stretched)).toMatchObject({ paragraphSpacing: 12, runs: [{ size: 20 }] });
    const scaled = editor(inGroup({ horizontal: 'scale', vertical: 'scale' }));
    resizeGroup(scaled, 300, 300);
    expect(textNode(scaled)).toMatchObject({ paragraphSpacing: 18, runs: [{ size: 30 }] });
    // Held at the greatest spacing.
    const capped = editor(inGroup());
    ok(capped, { type: 'setTextProps', id: 't', paragraphSpacing: 3000 });
    const group = (capped.query({ type: 'node', id: 'g' }) as { frame: TextNodeV8['frame'] }).frame;
    resizeGroup(capped, group.width * 2, group.height * 2);
    expect(textNode(capped).runs[0]!.size).toBe(20);
    expect(textNode(capped).paragraphSpacing).toBe(4096);
    const pinned = editor(inGroup({ horizontal: 'start', vertical: 'start' }));
    resizeGroup(pinned, 300, 300);
    expect(textNode(pinned)).toMatchObject({ paragraphSpacing: 6, runs: [{ size: 10 }] });
  });

  it('a resize of the text itself leaves the spacing; the scale tool scales it, up to the cap', () => {
    const target = editor([node('ab\ncd', { paragraphSpacing: 6 })]);
    ok(target, {
      type: 'setFrames',
      frames: [{ id: 't', frame: { x: 0, y: 0, width: 40, height: 80 } }],
    });
    expect(textNode(target)).toMatchObject({ paragraphSpacing: 6, runs: [{ size: 10 }] });
    ok(target, { type: 'scaleNodes', ids: ['t'], factor: 2 });
    expect(textNode(target)).toMatchObject({ paragraphSpacing: 12, runs: [{ size: 20 }] });
    ok(target, { type: 'setTextProps', id: 't', paragraphSpacing: 4000 });
    ok(target, { type: 'scaleNodes', ids: ['t'], factor: 2 });
    expect(textNode(target).paragraphSpacing).toBe(4096);
    const plain = editor([node('ab\ncd')]);
    ok(plain, { type: 'scaleNodes', ids: ['t'], factor: 2 });
    expect(textNode(plain)).not.toHaveProperty('paragraphSpacing');
  });

  it('copy style carries case and spacing both ways, and refits the target', () => {
    const target = editor([
      node([run('ab\ncd', { case: 'upper' })], { paragraphSpacing: 8 }, 'from'),
      node('ｅｆ\nｇｈ', { ...autoHeight(40) }, 'to'),
      node('plain', {}, 'bare'),
    ]);
    ok(target, { type: 'copyStyle', id: 'from' });
    ok(target, { type: 'pasteStyle', ids: ['to'] });
    expect(textNode(target, 'to')).toMatchObject({
      paragraphSpacing: 8,
      runs: [{ case: 'upper' }],
      frame: { height: 32 },
    });
    ok(target, { type: 'copyStyle', id: 'bare' });
    ok(target, { type: 'pasteStyle', ids: ['to'] });
    const cleared = textNode(target, 'to');
    expect(cleared).not.toHaveProperty('paragraphSpacing');
    expect(cleared.runs[0]).not.toHaveProperty('case');
    expect(cleared.frame.height).toBe(24);
  });

  it('a paste that changes only the case, or only the spacing, refits', () => {
    const target = editor([
      node([run('ｅ\nｆ', { case: 'upper' })], {}, 'cased'),
      node('ab\ncd', { paragraphSpacing: 9 }, 'spaced'),
      node('ab\ncd', {}, 'to'),
    ]);
    ok(target, { type: 'setTextProps', id: 'to', align: 'left' });
    const width = () => textNode(target, 'to').frame;
    ok(target, { type: 'copyStyle', id: 'spaced' });
    ok(target, { type: 'pasteStyle', ids: ['to'] });
    expect(width()).toMatchObject({ width: 10, height: 33 });
    ok(target, { type: 'copyStyle', id: 'cased' });
    ok(target, { type: 'pasteStyle', ids: ['to'] });
    expect(textNode(target, 'to').runs).toMatchObject([{ text: 'ab\ncd', case: 'upper' }]);
    expect(width()).toMatchObject({ width: 10, height: 24 });
  });

  it('a text style keeps the case and the spacing, also through copy style', () => {
    const target = editor([
      node([run('ab\ncd', { case: 'title' })], { paragraphSpacing: 5 }),
      node('xy', {}, 'to'),
    ]);
    const style = ok(target, {
      type: 'createTextStyle',
      name: 'Body',
      style: { family: 'Other', size: 20, letterSpacing: 0, lineHeight: 1 },
    } as unknown as Command)[0]!;
    ok(target, { type: 'bindProperty', ids: ['t'], key: 'textStyle', ref: { style } });
    expect(textNode(target)).toMatchObject({
      paragraphSpacing: 5,
      runs: [{ case: 'title', family: 'Other', size: 20 }],
    });
    ok(target, {
      type: 'updateTextStyle',
      id: style,
      style: { size: 30 },
    } as unknown as Command);
    expect(textNode(target)).toMatchObject({
      paragraphSpacing: 5,
      runs: [{ case: 'title', size: 30 }],
    });
    ok(target, { type: 'copyStyle', id: 't' });
    ok(target, { type: 'pasteStyle', ids: ['to'] });
    expect(textNode(target, 'to')).toMatchObject({
      paragraphSpacing: 5,
      runs: [{ case: 'title', size: 30 }],
    });
  });

  it('exports the display text', () => {
    const target = editor([node([run('ab', { case: 'upper' })])]);
    const svg = JSON.stringify(target.query({ type: 'exportSvg', ids: ['t'] }));
    expect(svg).toMatch(/>A<\/tspan><tspan[^>]*>B<\/tspan>/u);
    expect(svg).not.toMatch(/>a<\/tspan>/u);
  });
});

describe('V115-A6 panel', () => {
  const panel = (target: Editor) =>
    renderToString(
      createElement(
        EditorProvider as ComponentType<{ editor: Editor }>,
        { editor: target },
        createElement(PropertyPanel),
      ),
    );

  it('reads the case of the covered runs and the spacing', () => {
    const text = node([run('ab', { case: 'upper' }), run('cd')], { paragraphSpacing: 7 });
    const editing = (anchor: number, focus: number) => ({ id: 't', anchor, focus });
    expect(textRunStyle([text], null).case).toEqual({ state: 'mixed' });
    expect(textRunStyle([text], editing(0, 2)).case).toEqual({ state: 'one', value: 'upper' });
    expect(textRunStyle([text], editing(2, 4)).case).toEqual({ state: 'one', value: 'none' });
    expect(textRunStyle([text], editing(1, 1)).case).toEqual({ state: 'one', value: 'upper' });
    // Several texts: the common value, or mixed.
    const lower = node([run('xy', { case: 'lower' })], {}, 'u');
    expect(textRunStyle([lower, lower], null).case).toEqual({ state: 'one', value: 'lower' });
    expect(textRunStyle([lower, node('zz', {}, 'v')], null).case).toEqual({ state: 'mixed' });
    expect(textStyleCommand(text, { start: 0, end: 2 }, { case: 'title' })).toEqual({
      type: 'setTextStyle',
      id: 't',
      start: 0,
      end: 2,
      style: { case: 'title' },
    });
    expect(textPropsCommand(text, { paragraphSpacing: 9 })).toEqual({
      type: 'setTextProps',
      id: 't',
      paragraphSpacing: 9,
    });
  });

  it('shows both controls for a selected text, the menu disabled at a caret', () => {
    const target = editor([node([run('ab\ncd', { case: 'lower' })], { paragraphSpacing: 7 })]);
    ok(target, { type: 'setSelection', ids: ['t'] });
    const html = panel(target);
    const menu = /<select[^>]*aria-label="[^"]*Letter case[^"]*"[^>]*>.*?<\/select>/su.exec(html);
    expect(menu?.[0]).toMatch(/<option[^>]*value="lower"[^>]*selected[^>]*>lowercase</u);
    for (const name of ['As typed', 'UPPERCASE', 'lowercase', 'Title Case']) {
      expect(menu?.[0]).toContain(`>${name}<`);
    }
    expect(menu?.[0]).not.toMatch(/<select[^>]*disabled/u);
    const field = /<input[^>]*aria-label="[^"]*Paragraph spacing[^"]*"[^>]*>/u.exec(html);
    expect(field?.[0]).toMatch(/value="7"/u);
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 1 });
    expect(
      /<select[^>]*aria-label="[^"]*Letter case[^"]*"[^>]*>/u.exec(panel(target))?.[0],
    ).toMatch(/disabled/u);
  });

  it('does not show the menu on a pending text', () => {
    const target = editor([]);
    ok(target, { type: 'setTool', tool: 'text' });
    const modifiers = { shift: false, ctrl: false, alt: false, meta: false };
    for (const kind of ['pointerdown', 'pointerup']) {
      target.execute({
        type: 'input',
        event: { kind, point: { x: 300, y: 300 }, modifiers },
      } as Command);
    }
    const html = panel(target);
    expect(html).toContain('Text formatting');
    expect(html).not.toContain('Letter case');
  });
});
