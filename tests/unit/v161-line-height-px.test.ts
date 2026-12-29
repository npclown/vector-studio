import type { TextLayoutRequest } from '@vector-studio/contracts';
import {
  FORMAT_REVISION,
  MAX_LINE_HEIGHT_PX,
  parseDocument,
  serializeDocument,
  LINE_HEIGHT_PX_RANGE as MODEL_RANGE,
  type DocumentV8,
  type NamedTextStyle,
  type TextNodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createEditor,
  type Command,
  type Editor,
  type TypographyInput,
} from '../../packages/editor-core/src/index.js';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { assembleLayout } from '../../packages/text-dom/src/assemble.js';
import {
  extentBound,
  measurementScale,
  scaleRequest,
  unscaleResult,
} from '../../packages/text-dom/src/scale.js';
import { referenceStyle } from '../../packages/text-dom/src/style.js';
import { runSpan } from '../../packages/text-dom/src/tree.js';
import { checkRequest } from '../../packages/text-dom/src/validate.js';
import { LINE_HEIGHT_PX_RANGE, lineHeightScope } from '../../packages/ui/src/property-model.js';
import { sameKey } from '../../packages/ui/src/select-same-model.js';
import { textStyleActions } from '../../packages/ui/src/styles-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import {
  build,
  documentOf,
  fails,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
} from '../support/v122-nested.js';
import { box, run, text } from '../support/v122-properties.js';

// V-161 contract (docs/plans/viz-v161-text-justify-links-spacing-contract.md), unit U4: a line
// height in page units: the format (V161-A02), the arithmetic of the port (A11), the rules (A12), the
// CSS (A14), other documents and instances (A15). The real port and the panel (A11, A13) are
// `tests/v161-text/v161-line-height.spec.ts`.

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const PX = { lineHeightPx: 30 };
const BIG: NamedTextStyle = {
  ...{ id: 'big', name: 'Big', family: 'Inter', size: 10, letterSpacing: 0, lineHeight: 1.2 },
};
const styled = (nodes: Parameters<typeof build>[0], style: object = {}) =>
  copy({ ...build(nodes), textStyles: [{ ...BIG, ...style }] }) as DocumentV8;
const bound = { bindings: { textStyle: { style: 'big' } } };
const docOf = (more: object = {}, ...runs: object[]) =>
  copy(build({ t: text(runs.length === 0 ? [run('ab cd')] : runs, more) }));

function setup(document: DocumentV8) {
  let count = 0;
  const requests: TextLayoutRequest[] = [];
  const port = createFakeTextLayout();
  const layout = port.layout.bind(port);
  port.layout = (request) => {
    requests.push(request);
    return layout(request);
  };
  const editor = createEditor({
    document: copy(document),
    ids: () => `n${++count}`,
    textLayout: port,
  });
  return { editor, requests };
}
const editorOn = (document: DocumentV8): Editor => setup(document).editor;
const textNode = (editor: Editor, id = 't') => nodeOf(editor, id) as TextNodeV8;
/** The multiple and the px value a text holds. */
const held = (editor: Editor, id = 't') => {
  const node = textNode(editor, id);
  return [node.lineHeight, node.lineHeightPx];
};
const styleOf = (editor: Editor) => documentOf(editor).textStyles![0]!;
const props = (patch: object, id = 't') =>
  ({ type: 'setTextProps', id, ...patch }) as unknown as Command;
const INVALID: readonly unknown[] = [0, 0.09, 40_960.1, -1, '30', true, {}, []];

describe('V161-A02 the key `lineHeightPx`', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-161 line height in px')!;

  it('is written with its revision after `lineHeight` and read back', () => {
    expect(rule.revision).toBe(19);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
    const before = REVISION_RULES.filter(({ revision }) => revision < rule.revision);
    const inStyle = styled({ x: {} }, PX);
    for (const document of [docOf(PX), inStyle]) {
      const bytes = serializeDocument(document);
      expect(JSON.parse(bytes)).toMatchObject({ formatRevision: 19 });
      const read = parseDocument(bytes);
      expect(read.ok && serializeDocument(read.document)).toBe(bytes);
      expect(requiredRevision(document, before)).toBe(1);
    }
    const node = JSON.parse(
      serializeDocument(docOf({ ...PX, sizing: 'fixed', verticalAlign: 'bottom' })),
    ) as DocumentV8;
    const keys = Object.keys(node.nodes.t!);
    expect(keys.slice(keys.indexOf('lineHeight'), keys.indexOf('lineHeight') + 3)).toEqual([
      ...['lineHeight', 'lineHeightPx', 'verticalAlign'],
    ]);
    const table = (JSON.parse(serializeDocument(inStyle)) as DocumentV8).textStyles![0]!;
    expect(Object.keys(table).slice(-2)).toEqual(['lineHeight', 'lineHeightPx']);
    for (const plain of [docOf(), styled({ t: text([run('ab')], bound) })]) {
      expect(serializeDocument(plain)).not.toContain('formatRevision');
    }
    // A build whose highest revision is one lower.
    const older = parseDocumentAt(serializeDocument(docOf(PX)), rule.revision - 1);
    expect(older).toMatchObject({ ok: false, code: 'document.newer-version' });
    const newer = JSON.stringify({ ...docOf(PX), formatRevision: FORMAT_REVISION + 1 });
    expect(parseDocument(newer)).toMatchObject({ ok: false, code: 'document.newer-version' });
  });

  it('takes 0.1 to 40,960 and nothing else, on a text and on a style', () => {
    expect(MAX_LINE_HEIGHT_PX).toBe(40_960);
    expect(LINE_HEIGHT_PX_RANGE).toEqual(MODEL_RANGE);
    const parsed = (document: DocumentV8) => parseDocument(JSON.stringify(document));
    for (const value of [0.1, 30, 40_960]) {
      expect(parsed(docOf({ lineHeightPx: value })).ok, `${value}`).toBe(true);
      expect(parsed(styled({ x: {} }, { lineHeightPx: value })).ok, `${value}`).toBe(true);
    }
    const code = 'document.invalid-field';
    for (const value of [...INVALID, null]) {
      expect(parsed(docOf({ lineHeightPx: value })), String(value)).toMatchObject({
        ...{ ok: false, code, path: '/nodes/t/lineHeightPx' },
      });
      expect(parsed(styled({ x: {} }, { lineHeightPx: value })), String(value)).toMatchObject({
        ...{ ok: false, code, path: '/textStyles/0/lineHeightPx' },
      });
    }
    // The multiple stays required.
    const { lineHeight: _multiple, ...rest } = docOf(PX).nodes.t as TextNodeV8;
    void _multiple;
    expect(parsed({ ...docOf(PX), nodes: { t: rest as never } }).ok).toBe(false);
  });

  it('is refused in a document and a copied layer of an older schema', () => {
    const { nodes, pages } = docOf(PX);
    const { fills: _fills, blendMode: _mode, ...t } = nodes.t as unknown as Record<string, unknown>;
    void [_fills, _mode];
    const old = JSON.stringify({ schemaVersion: 7, id: 'old', pages, nodes: { t } });
    expect(parseDocument(old).ok).toBe(false);
    const source = editorOn(docOf(PX));
    ok(source, { type: 'copy', ids: ['t'] });
    const written = source.query({ type: 'clipboard' })!;
    const at = written.indexOf('{');
    const body = JSON.parse(written.slice(at)) as object;
    const paste = written.slice(0, at) + JSON.stringify({ ...body, schemaVersion: 7 });
    const refused = editorOn(build({ x: {} })).execute({ type: 'paste', text: paste });
    expect(!refused.ok && refused.path).toMatch(/\/lineHeightPx$/);
  });
});

describe('V161-A11 the arithmetic of text-dom (H3)', () => {
  const request = (more: Partial<TextLayoutRequest> = {}): TextLayoutRequest => ({
    runs: [{ text: 'ab', family: 'Inter', size: 10 }],
    ...{ width: null, align: 'left', letterSpacing: 0, lineHeight: 1.2 },
    ...more,
  });
  const base = { generation: 1, lang: 'ko', fontLists: ['a'] };
  const grapheme = (start: number, top: number, height: number) => ({
    ...{ start, end: start + 1, run: 0, lf: false, space: false },
    rect: { left: 0, top, width: 5, height },
  });
  const slot = (start: number, end: number, ...graphemes: number[]) => ({ start, end, graphemes });

  it('sets the tops and heights and keeps a baseline’s distance from the middle', () => {
    const { lines, clusters, height } = assembleLayout({
      ...base,
      request: request(PX),
      graphemes: [grapheme(0, 0, 12), grapheme(1, 40, 12)],
      lines: [slot(0, 1, 0), slot(1, 2, 1)],
      // Lines of 40 and 34 with the baseline 6 below and 1 above the middle.
      metrics: [
        { top: 0, baseline: 26 },
        { top: 40, baseline: 56 },
      ],
      blockHeight: 74,
    });
    expect(lines.map((line) => [line.top, line.height, line.baseline])).toEqual([
      [0, 30, 21],
      [30, 30, 44],
    ]);
    expect(clusters.map(({ y }) => y)).toEqual([21, 44]);
    expect(height).toBe(60);
  });

  it('does so without probes, where an empty line is as high as said', () => {
    const { lines } = assembleLayout({
      ...base,
      request: request({ runs: [{ text: 'a\n', family: 'Inter', size: 10 }], ...PX }),
      graphemes: [grapheme(0, 0, 12), { ...grapheme(1, 0, 0), lf: true, rect: null }],
      lines: [slot(0, 1, 0), slot(2, 2)],
      metrics: null,
      blockHeight: 0,
    });
    // 0.8 of 12 is 3.6 below the middle of 12, and 0.8 of 30 is 9 below that of 30.
    expect(lines.map(({ top, height }) => [top, height])).toEqual([
      [0, 30],
      [30, 30],
    ]);
    expect(lines[0]!.baseline).toBeCloseTo(18.6, 10);
    expect(lines[1]!.baseline).toBeCloseTo(54, 10);
  });

  it('bounds, scales, checks and styles by it', () => {
    // Size 10, three units with the sentinel, a line of 30 or 2 em wide.
    expect(extentBound(request(PX))).toBe(3 * 40);
    expect(extentBound(request({ lineHeightPx: 1 }))).toBe(3 * 20);
    const many = request({
      runs: [{ text: 'a\n'.repeat(300), family: 'Inter', size: 10 }],
      lineHeightPx: 2000,
    });
    const scale = measurementScale(many);
    expect(scale).toBeLessThan(64);
    expect(300 * 2000 * scale).toBeLessThanOrEqual(2 ** 24);
    expect(scaleRequest(request(PX), 64).lineHeightPx).toBe(30 * 64);
    expect(scaleRequest(request(), 64)).not.toHaveProperty('lineHeightPx');
    // An odd value comes back as it was.
    const odd = request({ lineHeightPx: 33.3 });
    const measured = assembleLayout({
      ...base,
      request: scaleRequest(odd, 64),
      graphemes: [grapheme(0, 0, 640), grapheme(1, 700, 640)],
      lines: [slot(0, 1, 0), slot(1, 2, 1)],
      metrics: null,
      blockHeight: 0,
    });
    expect(unscaleResult(measured, odd, 64).lines.map(({ top, height }) => [top, height])).toEqual([
      [0, 33.3],
      [33.3, 33.3],
    ]);
    expect(() => checkRequest(request(PX))).not.toThrow();
    for (const bad of [0, -1, Number.NaN, Infinity, '30', null]) {
      const wrong = { lineHeightPx: bad as number };
      expect(() => checkRequest(request(wrong)), String(bad)).toThrow(TypeError);
    }
    const input = {
      ...{ lang: 'ko', nodeText: 'a', fontList: 'a', size: 10, letterSpacing: 0, lineHeight: 1.2 },
    };
    expect(referenceStyle({ ...input, ...PX }).run).toContainEqual(['line-height', '30px']);
    expect(referenceStyle(input).run).toContainEqual(['line-height', '1.2']);
    expect(() => referenceStyle({ ...input, lineHeightPx: 0 })).toThrow(TypeError);
    const set = new Map<string, string>();
    const span = { style: { setProperty: (name: string, value: string) => set.set(name, value) } };
    const document = { createElement: () => span } as unknown as Document;
    runSpan(document, request(PX), ['a'], 0, 'ko');
    expect(set.get('line-height')).toBe('30px');
  });
});

describe('V161-H3 the port requests of the editor', () => {
  const MIXED = [run('ab cd ', { size: 12 }), run('ef gh ij kl', { size: 48 })];

  it('all carry it: the text, its lists’ segments and markers, the ellipsis', () => {
    const { editor, requests } = setup(
      docOf(
        {
          ...{ ...PX, frame: box(0, 0, 120, 200), paragraphs: [{ list: 'bullet' }] },
          ...{ truncate: true, maxLines: 2 },
        },
        ...MIXED,
      ),
    );
    const { lines } = editor.query({ type: 'textLayout', id: 't' })!;
    expect(lines.map(({ top, height }) => [top, height])).toEqual([
      [0, 30],
      [30, 30],
    ]);
    const words = requests.map(({ runs }) => runs[0]!.text);
    expect(words).toContain('…');
    expect(words).toContain('•');
    for (const request of requests) expect(request.lineHeightPx).toBe(30);
    const plain = setup(docOf());
    plain.editor.query({ type: 'textLayout', id: 't' });
    for (const request of plain.requests) expect(request).not.toHaveProperty('lineHeightPx');
  });

  it('keep the line tops when a part changes its size', () => {
    const editor = editorOn(docOf({ ...PX, sizing: 'autoWidth' }, run('ab\ncd\nef')));
    const tops = () => editor.query({ type: 'textLayout', id: 't' })!.lines.map(({ top }) => top);
    expect(tops()).toEqual([0, 30, 60]);
    oneStep(editor, { type: 'setTextStyle', id: 't', start: 3, end: 5, style: { size: 48 } });
    expect(tops()).toEqual([0, 30, 60]);
    expect(textNode(editor).frame.height).toBe(90);
  });
});

describe('V161-A12 the commands (H4)', () => {
  it('set it, remove it by null and by a multiple alone, and refit', () => {
    const editor = editorOn(docOf({ sizing: 'autoHeight' }));
    oneStep(editor, props(PX));
    expect(held(editor)).toEqual([1.2, 30]);
    expect(textNode(editor).frame.height).toBe(30);
    // Another prop leaves it.
    oneStep(editor, props({ letterSpacing: 0.01 }));
    expect(held(editor)).toEqual([1.2, 30]);
    oneStep(editor, props({ lineHeightPx: null }));
    expect(held(editor)).toEqual([1.2, undefined]);
    expect(textNode(editor).frame.height).toBe(12);
    expect(textNode(editor)).not.toHaveProperty('lineHeightPx');
    oneStep(editor, props(PX));
    // The multiple it has already, too.
    oneStep(editor, props({ lineHeight: 1.2 }));
    expect(held(editor)).toEqual([1.2, undefined]);
    oneStep(editor, props({ lineHeight: 2, lineHeightPx: 40 }));
    expect(held(editor)).toEqual([2, 40]);
    oneStep(editor, props({ lineHeight: 3, lineHeightPx: null }));
    expect(held(editor)).toEqual([3, undefined]);
  });

  it('take it in a new text and refuse what is none', () => {
    const editor = editorOn(docOf());
    const create = { type: 'createText', frame: box(0, 0, 0, 0), runs: [run('a\nb')] } as const;
    const [id] = oneStep(editor, { ...create, ...PX });
    expect(held(editor, id)).toEqual([1.2, 30]);
    expect(textNode(editor, id).frame.height).toBe(60);
    const code = 'document.invalid-field';
    for (const value of [...INVALID, Number.NaN]) {
      fails(editor, props({ lineHeightPx: value }), code, '/nodes/t/lineHeightPx');
      const command = { ...create, lineHeightPx: value } as unknown as Command;
      expect(editor.execute(command), String(value)).toMatchObject({ ok: false, code });
    }
    expect(editor.execute(props({ lineHeightPx: undefined }))).toMatchObject({
      ...{ ok: false, code: 'editor.invalid-command' },
    });
  });

  it('scale it with the sizes, held in its range', () => {
    const scaled = (value: number, factor: number) => {
      const editor = editorOn(docOf({ lineHeightPx: value }));
      oneStep(editor, { type: 'scaleNodes', ids: ['t'], factor } as unknown as Command);
      return held(editor);
    };
    expect(scaled(30, 2)).toEqual([1.2, 60]);
    expect(scaled(30_000, 2)).toEqual([1.2, 40_960]);
    expect(scaled(0.15, 0.5)).toEqual([1.2, 0.1]);
    // A group resized by hand scales its texts.
    const editor = editorOn(
      build({
        g: {
          ...{ type: 'group', frame: box(0, 0, 100, 40) },
          children: { t: text([run('ab')], { frame: box(0, 0, 100, 40), ...PX }) },
        },
      }),
    );
    oneStep(editor, { type: 'setFrames', frames: [{ id: 'g', frame: box(0, 0, 200, 80) }] });
    expect(textNode(editor).runs[0]!.size).toBe(20);
    expect(held(editor)).toEqual([1.2, 60]);
  });

  it('leave it where a variable gives the font size', () => {
    const variables = {
      ...{ modes: [{ id: 'm', name: 'M' }], mode: 'm' },
      items: [{ id: 'v', name: 'V', type: 'number', values: { m: 10 } }],
    };
    const more = { ...PX, sizing: 'autoWidth', bindings: { fontSize: { variable: 'v' } } };
    const editor = editorOn({ ...docOf(more), variables } as unknown as DocumentV8);
    oneStep(editor, { type: 'updateVariable', id: 'v', values: { m: 20 } });
    expect(textNode(editor).runs[0]!.size).toBe(20);
    expect(held(editor)).toEqual([1.2, 30]);
    expect(textNode(editor).frame.height).toBe(30);
  });
});

describe('V161-A12 text styles (H2)', () => {
  const bind = (id = 't'): Command => ({
    ...{ type: 'bindProperty', ids: [id], key: 'textStyle', ref: { style: 'big' } },
  });
  const update = (style: Partial<TypographyInput>): Command => ({
    ...{ type: 'updateTextStyle', id: 'big', style },
  });
  const isBound = (editor: Editor) => textNode(editor).bindings?.textStyle !== undefined;

  it('give a text theirs, or none', () => {
    const withPx = editorOn(styled({ t: text([run('ab')], { sizing: 'autoWidth' }) }, PX));
    oneStep(withPx, bind());
    expect(held(withPx)).toEqual([1.2, 30]);
    expect(textNode(withPx).frame.height).toBe(30);
    const without = editorOn(styled({ t: text([run('ab')], { sizing: 'autoWidth', ...PX }) }));
    oneStep(without, bind());
    expect(held(without)).toEqual([1.2, undefined]);
    expect(textNode(without).frame.height).toBe(12);
    expect(isBound(without)).toBe(true);
  });

  it('are refused in a document on a text that differs in it', () => {
    const parsed = (own: object, style: object) =>
      parseDocument(JSON.stringify(styled({ t: text([run('ab')], { ...bound, ...own }) }, style)));
    expect(parsed(PX, PX).ok).toBe(true);
    for (const [own, style] of [
      [PX, {}],
      [{}, PX],
      [PX, { lineHeightPx: 31 }],
    ] as const) {
      expect(parsed(own, style).ok).toBe(false);
    }
  });

  it('end where a command changes it alone', () => {
    const editor = editorOn(styled({ t: text([run('ab')], { ...bound, ...PX }) }, PX));
    oneStep(editor, props({ lineHeightPx: 31 }));
    expect(isBound(editor)).toBe(false);
    ok(editor, { type: 'undo' });
    oneStep(editor, props({ lineHeightPx: null }));
    expect(isBound(editor)).toBe(false);
  });

  it('take it, keep it and lose it by their own command, and the texts follow', () => {
    const editor = editorOn(styled({ t: text([run('ab')], { ...bound, sizing: 'autoWidth' }) }));
    oneStep(editor, update(PX));
    expect(styleOf(editor)).toEqual({ ...BIG, ...PX });
    expect(held(editor)).toEqual([1.2, 30]);
    expect(textNode(editor).frame.height).toBe(30);
    oneStep(editor, update({ size: 20 }));
    expect(styleOf(editor)).toEqual({ ...BIG, ...PX, size: 20 });
    expect(textNode(editor).frame.height).toBe(30);
    oneStep(editor, update({ lineHeightPx: null }));
    expect(styleOf(editor)).toEqual({ ...BIG, size: 20 });
    expect(textNode(editor).frame.height).toBe(24);
    oneStep(editor, update(PX));
    oneStep(editor, update({ lineHeight: 2 }));
    expect(styleOf(editor)).toEqual({ ...BIG, size: 20, lineHeight: 2 });
    expect(held(editor)).toEqual([2, undefined]);
    const code = 'editor.invalid-command';
    for (const value of INVALID) {
      fails(editor, update({ lineHeightPx: value as number }), code, '/style/lineHeightPx');
    }
    const { id: _id, name, ...style } = BIG;
    void _id;
    const [plain] = oneStep(editor, {
      ...{ type: 'createTextStyle', name, style: { ...style, lineHeightPx: null } },
    });
    expect(documentOf(editor).textStyles!.find(({ id }) => id === plain)).toEqual({
      ...{ ...BIG, id: plain },
    });
  });

  it('are made and updated from a text with its value, or without one', () => {
    const editor = editorOn(build({ t: text([run('ab')], PX), u: text([run('ab')]) }));
    const [t, u] = ['t', 'u'].map((id) => textStyleActions({}, [textNode(editor, id)]));
    const [id] = ok(editor, t!.create!);
    expect(styleOf(editor).lineHeightPx).toBe(30);
    ok(editor, { type: 'bindProperty', ids: ['t'], key: 'textStyle', ref: { style: id! } });
    // From a text without one, the style and the text that follows it lose theirs.
    oneStep(editor, u!.update!.command(id!));
    expect(styleOf(editor)).not.toHaveProperty('lineHeightPx');
    expect(held(editor)).toEqual([1.2, undefined]);
    oneStep(editor, props(PX, 'u'));
    oneStep(editor, textStyleActions({}, [textNode(editor, 'u')]).update!.command(id!));
    expect(held(editor)).toEqual([1.2, 30]);
  });
});

describe('V161-A12 copied styles and equal texts (H6)', () => {
  it('goes with a pasted style, or its absence does, and the text is fitted again', () => {
    const auto = { sizing: 'autoWidth' };
    const nodes = {
      a: text([run('ab')], PX),
      b: text([run('ab')], { ...auto, frame: box(0, 0, 10, 12) }),
      c: text([run('ab')], { ...auto, ...PX, frame: box(0, 0, 10, 30) }),
    };
    const editor = editorOn(build(nodes));
    ok(editor, { type: 'copyStyle', id: 'a' });
    oneStep(editor, { type: 'pasteStyle', ids: ['b'] });
    expect(held(editor, 'b')).toEqual([1.2, 30]);
    expect(textNode(editor, 'b').frame.height).toBe(30);
    ok(editor, { type: 'undo' });
    ok(editor, { type: 'copyStyle', id: 'b' });
    oneStep(editor, { type: 'pasteStyle', ids: ['c'] });
    expect(held(editor, 'c')).toEqual([1.2, undefined]);
    expect(textNode(editor, 'c').frame.height).toBe(12);
  });

  it('goes as the bound style has it when the paste comes later', () => {
    const editor = editorOn(
      styled({ t: text([run('ab')], { ...bound, ...PX }), u: text([run('ab')]) }, PX),
    );
    ok(editor, { type: 'copyStyle', id: 't' });
    const change = (style: Partial<TypographyInput>) =>
      ok(editor, { type: 'updateTextStyle', id: 'big', style });
    change({ lineHeightPx: 44 });
    ok(editor, { type: 'pasteStyle', ids: ['u'] });
    expect(held(editor, 'u')).toEqual([1.2, 44]);
    ok(editor, { type: 'undo' });
    change({ lineHeightPx: null });
    ok(editor, { type: 'pasteStyle', ids: ['u'] });
    expect(held(editor, 'u')).toEqual([1.2, undefined]);
    expect(textNode(editor, 'u').bindings).toEqual(bound.bindings);
  });

  it('is compared by Select same text properties, with the multiple', () => {
    const key = (more: object) => sameKey(textNode(editorOn(docOf(more))), 'text');
    expect(key(PX)).toBe(key(PX));
    expect(key(PX)).not.toBe(key({}));
    expect(key(PX)).not.toBe(key({ lineHeightPx: 31 }));
    expect(key(PX)).not.toBe(key({ ...PX, lineHeight: 2 }));
  });
});

describe('V161-H5 what the Line height field shows', () => {
  it('is the unit that the texts store, and mixed for texts of both kinds', () => {
    const [plain, px, more] = [{}, PX, { lineHeightPx: 31 }].map((own) =>
      textNode(editorOn(docOf(own, run('ab', { size: 12 }), run('cd', { size: 48 })))),
    );
    const mixed = { state: 'mixed' };
    expect(lineHeightScope([plain!])).toMatchObject({ unit: '%', value: { value: 1.2 }, size: 12 });
    expect(lineHeightScope([px!, px!])).toMatchObject({ unit: 'px', value: { value: 30 } });
    expect(lineHeightScope([px!, more!])).toMatchObject({ unit: 'px', value: mixed });
    expect(lineHeightScope([px!, plain!])).toMatchObject({ unit: '%', value: mixed });
  });
});

describe('V161-A14 Copy as CSS', () => {
  it('writes px and counts the lines of a truncated text with it', () => {
    const css = (more: object) =>
      editorOn(docOf(more)).query({ type: 'exportCss', ids: ['t'] })!.text;
    expect(css(PX)).toContain('line-height: 30px;');
    expect(css({})).toContain('line-height: 1.2;');
    const cut = { truncate: true, frame: box(0, 0, 100, 95) };
    expect(css({ ...cut, ...PX })).toContain('-webkit-line-clamp: 3;');
    expect(css(cut)).toContain('-webkit-line-clamp: 7;');
  });
});

describe('V161-A15 copies and instances', () => {
  it('arrives in another document, in the text and in the style it is bound to', () => {
    const source = editorOn(styled({ t: text([run('ab')], { ...bound, ...PX }) }, PX));
    ok(source, { type: 'copy', ids: ['t'] });
    const pasted = source.query({ type: 'clipboard' })!;
    // A style of the target that differs in it alone is another style.
    const target = editorOn(styled({ x: {} }));
    const [id] = oneStep(target, { type: 'paste', text: pasted });
    expect(held(target, id)).toEqual([1.2, 30]);
    const styles = documentOf(target).textStyles!;
    expect(styles.map(({ lineHeightPx }) => lineHeightPx)).toEqual([undefined, 30]);
    expect(textNode(target, id).bindings).toEqual({ textStyle: { style: styles[1]!.id } });
    // One with the same value is that style.
    const equal = editorOn(styled({ x: {} }, PX));
    oneStep(equal, { type: 'paste', text: pasted });
    expect(documentOf(equal).textStyles).toHaveLength(1);
  });

  it('draws an instance’s own words with the lines of the component’s text', () => {
    const editor = editorOn(
      build({
        s: symbol(
          { t: text([run('ab')], { ...PX, frame: box(0, 0, 80, 90) }) },
          { frame: box(0, 0, 80, 90) },
        ),
        i: instance('s', {
          frame: box(0, 100, 80, 90),
          textOverrides: { t: { runs: [run('cd\n', { size: 20 }), run('ef')] } },
        }),
      }),
    );
    const { nodes } = editor.query({ type: 'exportScene', ids: ['i'] })!;
    const drawn = [...nodes.values()].flatMap((node) =>
      node.kind === 'text' ? node.runs.flatMap((own) => own.clusters.map(({ y }) => y)) : [],
    );
    // The fake port's baselines, 0.3 of the size below each line's middle.
    expect(drawn).toEqual([21, 21, 48, 48]);
  });
});
