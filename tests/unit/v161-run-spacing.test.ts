import type { TextLayoutRequest } from '@vector-studio/contracts';
import {
  FORMAT_REVISION,
  parseDocument,
  serializeDocument,
  type DocumentV8,
  type InstanceNodeV8,
  type TextNodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createEditor,
  overridePath,
  type Command,
  type Editor,
  type TextStylePatch,
} from '../../packages/editor-core/src/index.js';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { extentBound } from '../../packages/text-dom/src/scale.js';
import { runSpan } from '../../packages/text-dom/src/tree.js';
import { checkRequest } from '../../packages/text-dom/src/validate.js';
import { letterSpacingScope } from '../../packages/ui/src/property-model.js';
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

// V-161 contract (docs/plans/viz-v161-text-justify-links-spacing-contract.md), unit U3: a letter
// spacing of a run's own: the format (V161-A02), the rules (A09), the CSS (A14), other documents and
// instances (A15). The real port is A08 and the panel A10, `tests/v161-text/v161-run-spacing.spec.ts`.

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const spaced = (words: string, letterSpacing: number, more: object = {}) =>
  run(words, { letterSpacing, ...more });
const docOf = (...runs: object[]) => copy(build({ t: text(runs) }));

/** An editor on `document`, and the requests its layout port gets. */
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
const one = (...runs: object[]) => editorOn(docOf(...runs));
const textNode = (editor: Editor, id = 't') => nodeOf(editor, id) as TextNodeV8;
/** The node's letter spacing, then each run's words and own value. */
const held = (editor: Editor, id = 't') => {
  const { runs, letterSpacing } = textNode(editor, id);
  return [
    letterSpacing,
    ...runs.map((own) =>
      own.letterSpacing === undefined ? own.text : [own.text, own.letterSpacing],
    ),
  ];
};
const style = (start: number, end: number, patch: TextStylePatch): Command => ({
  type: 'setTextStyle',
  id: 't',
  start,
  end,
  style: patch,
});
const INVALID: readonly unknown[] = [-1.001, 10.001, '1', true, {}, [], undefined];

describe('V161-A02 the key `letterSpacing` of a run', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-161 letter spacing of a run')!;
  const OWN = docOf(run('a'), spaced('b', 0.5, { weight: 700, link: 'https://a.b' }), run('c'));
  const OVERRIDDEN = copy(
    build({
      s: symbol({ t: text([run('a')]) }),
      i: instance('s', { textOverrides: { t: { runs: [spaced('b', 0.5)] } } }),
    }),
  );

  it('is written with its revision after `link` and read back', () => {
    expect(rule.revision).toBe(18);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
    const before = REVISION_RULES.filter(({ revision }) => revision < rule.revision);
    for (const document of [docOf(spaced('b', 0)), OVERRIDDEN]) {
      const bytes = serializeDocument(document);
      expect(JSON.parse(bytes)).toMatchObject({ formatRevision: 18 });
      const read = parseDocument(bytes);
      expect(read.ok && serializeDocument(read.document)).toBe(bytes);
      expect(requiredRevision(document, before)).toBe(1);
    }
    const stored = JSON.parse(serializeDocument(OWN)) as DocumentV8;
    expect(Object.keys((stored.nodes.t as TextNodeV8).runs[1]!)).toEqual([
      ...['text', 'family', 'size', 'color', 'weight', 'link', 'letterSpacing'],
    ]);
    // The text's own value alone needs no revision.
    const plain = build({ t: text([run('ab')], { letterSpacing: 0.5 }) });
    expect(serializeDocument(plain)).not.toContain('formatRevision');
    const newer = JSON.stringify({ ...OWN, formatRevision: FORMAT_REVISION + 1 });
    expect(parseDocument(newer)).toMatchObject({ ok: false, code: 'document.newer-version' });
  });

  it('takes -1 to 10, the value of the text among them, and nothing else', () => {
    for (const value of [-1, 0, 0.03, 10]) {
      expect(parseDocument(JSON.stringify(docOf(spaced('a', value)))).ok, `${value}`).toBe(true);
    }
    for (const value of [...INVALID.slice(0, -1), null]) {
      const code = 'document.invalid-field';
      const own = docOf(run('a'), run('b', { letterSpacing: value }));
      expect(parseDocument(JSON.stringify(own)), String(value)).toMatchObject({
        ...{ ok: false, code, path: '/nodes/t/runs/1/letterSpacing' },
      });
      const other = copy(OVERRIDDEN) as unknown as { nodes: Record<string, InstanceNodeV8> };
      const runs = [run('b', { letterSpacing: value })] as never;
      other.nodes.i = { ...other.nodes.i!, textOverrides: { t: { runs } } };
      expect(parseDocument(JSON.stringify(other)), String(value)).toMatchObject({
        ...{ ok: false, code, path: '/nodes/i/textOverrides/t/runs/0/letterSpacing' },
      });
    }
  });

  it('keeps runs apart, an absent key from the value of the text too', () => {
    const parsed = (...runs: object[]) => parseDocument(JSON.stringify(docOf(...runs)));
    expect(parsed(run('a'), spaced('b', 0))).toMatchObject({ ok: true });
    expect(parsed(spaced('a', 1), spaced('b', 0))).toMatchObject({ ok: true });
    expect(parsed(spaced('a', 1), spaced('b', 1))).toMatchObject({
      ok: false,
      path: '/nodes/t/runs/1',
    });
  });

  it('is refused in a document and a copied layer of an older schema', () => {
    const { nodes, pages } = docOf(spaced('ab', 0.5));
    const { fills: _fills, blendMode: _mode, ...t } = nodes.t as unknown as Record<string, unknown>;
    void [_fills, _mode];
    const old = JSON.stringify({ schemaVersion: 7, id: 'old', pages, nodes: { t } });
    const code = 'document.invalid-field';
    const path = '/nodes/t/runs/0/letterSpacing';
    expect(parseDocument(old)).toMatchObject({ ok: false, code, path });
    const source = one(spaced('ab', 0.5));
    ok(source, { type: 'copy', ids: ['t'] });
    const written = source.query({ type: 'clipboard' })!;
    const at = written.indexOf('{');
    const body = JSON.parse(written.slice(at)) as object;
    const paste = written.slice(0, at) + JSON.stringify({ ...body, schemaVersion: 7 });
    const refused = editorOn(build({ x: {} })).execute({ type: 'paste', text: paste });
    expect(!refused.ok && refused.path).toMatch(/\/runs\/0\/letterSpacing$/);
  });
});

describe('V161-A09 the commands (R5)', () => {
  it('set and remove a value over a range, in one step each', () => {
    const editor = one(run('abcdef'));
    oneStep(editor, style(1, 4, { letterSpacing: 0.5 }));
    expect(held(editor)).toEqual([0, 'a', ['bcd', 0.5], 'ef']);
    oneStep(editor, style(2, 3, { letterSpacing: null }));
    expect(held(editor)).toEqual([0, 'a', ['b', 0.5], 'c', ['d', 0.5], 'ef']);
    // Another field of the style leaves the values.
    oneStep(editor, style(0, 6, { size: 20 }));
    expect(held(editor)).toEqual([0, 'a', ['b', 0.5], 'c', ['d', 0.5], 'ef']);
    oneStep(editor, style(0, 6, { letterSpacing: null }));
    expect(textNode(editor).runs).toEqual([run('abcdef', { size: 20 })]);
  });

  it('give the text one value that all of its characters hold', () => {
    const whole = one(run('ab'), run('cd', { weight: 700 }));
    oneStep(whole, style(0, 4, { letterSpacing: 0.5 }));
    expect(held(whole)).toEqual([0.5, 'ab', 'cd']);
    // The last part to take it: the runs, alike now, are one.
    const parts = one(run('ab'), spaced('cd', 0.5));
    oneStep(parts, style(0, 2, { letterSpacing: 0.5 }));
    expect(held(parts)).toEqual([0.5, 'abcd']);
    // Only a command that gives the field does so, and only for one value.
    const other = one(spaced('ab', 0.5), spaced('cd', 0.5, { size: 20 }));
    oneStep(other, style(0, 1, { weight: 700 }));
    expect(held(other)).toEqual([0, ['a', 0.5], ['b', 0.5], ['cd', 0.5]]);
    oneStep(other, style(0, 1, { letterSpacing: 0.25 }));
    expect(held(other)).toEqual([0, ['a', 0.25], ['b', 0.5], ['cd', 0.5]]);
    const empty = one(run(''));
    oneStep(empty, style(0, 0, { letterSpacing: 0.5 }));
    expect(held(empty)).toEqual([0.5, '']);
  });

  it('take the parts back when the whole text is set', () => {
    const editor = one(run('ab'), spaced('cd', 0.5), run('ef', { weight: 700 }));
    oneStep(editor, { type: 'setTextProps', id: 't', letterSpacing: 0.1 });
    expect(held(editor)).toEqual([0.1, 'abcd', 'ef']);
    ok(editor, { type: 'undo' });
    // The value it has already, too; another field leaves the parts.
    oneStep(editor, { type: 'setTextProps', id: 't', letterSpacing: 0 });
    expect(held(editor)).toEqual([0, 'abcd', 'ef']);
    ok(editor, { type: 'undo' });
    oneStep(editor, { type: 'setTextProps', id: 't', lineHeight: 2 });
    expect(held(editor)).toEqual([0, 'ab', ['cd', 0.5], 'ef']);
  });

  it('give inserted words the style before them, or their own', () => {
    const editor = one(run('ab'), spaced('cd', 0.5));
    const insert = (at: number, patch?: TextStylePatch) =>
      oneStep(editor, {
        type: 'setText',
        id: 't',
        start: at,
        end: at,
        text: 'X',
        ...(patch === undefined ? {} : { style: patch }),
      });
    insert(3);
    expect(held(editor)).toEqual([0, 'ab', ['cXd', 0.5]]);
    insert(3, { letterSpacing: null });
    expect(held(editor)).toEqual([0, 'ab', ['c', 0.5], 'X', ['Xd', 0.5]]);
    insert(0, { letterSpacing: 1 });
    expect(held(editor)).toEqual([0, ['X', 1], 'ab', ['c', 0.5], 'X', ['Xd', 0.5]]);
    // With no words the style is only checked.
    const nothing = { type: 'setText', id: 't', start: 0, end: 0, text: '' } as const;
    ok(editor, { ...nothing, style: { letterSpacing: null } });
    ok(editor, { ...nothing, style: { letterSpacing: 2 } });
    expect(held(editor)).toHaveLength(6);
    oneStep(editor, { type: 'replaceText', find: 'cX', with: 'y' });
    expect(held(editor)).toEqual([0, ['X', 1], 'ab', ['yXd', 0.5]]);
  });

  it('refuse what is no letter spacing', () => {
    const editor = editorOn(
      build({ t: text([run('ab')]), s: symbol({ u: text([run('cd')]) }), i: instance('s') }),
    );
    const code = 'editor.invalid-command';
    for (const value of [...INVALID, Number.NaN, Infinity]) {
      const patch = { letterSpacing: value } as TextStylePatch;
      fails(editor, style(0, 1, patch), code, '/style/letterSpacing');
      for (const typed of ['', 'x']) {
        const command: Command = {
          ...{ type: 'setText', id: 't', start: 0, end: 0, text: typed, style: patch },
        };
        fails(editor, command, code, '/style/letterSpacing');
      }
    }
    const runs = [run('a'), spaced('b', 11)] as never;
    const field = 'document.invalid-field';
    const path = '/runs/1/letterSpacing';
    fails(editor, { type: 'setInstanceText', id: 'i', node: 'u', runs }, field, path);
    const create = { type: 'createText', frame: box(0, 0, 40, 20), sizing: 'fixed' } as const;
    expect(editor.execute({ ...create, runs })).toMatchObject({ ok: false, code: field });
    const good = [run('a'), spaced('b', 1)] as never;
    const [id] = oneStep(editor, { ...create, runs: good });
    expect(held(editor, id)).toEqual([0, 'a', ['b', 1]]);
    oneStep(editor, { type: 'setInstanceText', id: 'i', node: 'u', runs: good });
    expect((nodeOf(editor, 'i') as InstanceNodeV8).textOverrides.u!.runs[1]!.letterSpacing).toBe(1);
    ok(editor, { type: 'enterTextEdit', id: 't', anchor: 1 });
    const tool = { type: 'setTextToolStyle', style: { letterSpacing: 1 } } as unknown as Command;
    expect(editor.execute(tool)).toMatchObject({ ok: false, code });
  });

  it('keep the value where the sizes are scaled', () => {
    const editor = one(run('ab'), spaced('cd', 0.5));
    oneStep(editor, { type: 'scaleNodes', ids: ['t'], factor: 2 } as unknown as Command);
    expect(held(editor)).toEqual([0, 'ab', ['cd', 0.5]]);
    expect(textNode(editor).runs.map(({ size }) => size)).toEqual([20, 20]);
  });
});

describe('V161-A09 text styles (R4)', () => {
  const BIG = {
    ...{ id: 'big', name: 'Big', family: 'Inter', size: 10, letterSpacing: 0, lineHeight: 1.2 },
  };
  const bound = { bindings: { textStyle: { style: 'big' } } };
  const styled = (nodes: Parameters<typeof build>[0]) =>
    copy({ ...build(nodes), textStyles: [BIG] }) as DocumentV8;
  const bindingOf = (editor: Editor, id = 't') => textNode(editor, id).bindings?.textStyle;

  it('end on a text whose part takes a value, even the style’s own', () => {
    for (const value of [0.5, 0]) {
      const editor = editorOn(styled({ t: text([run('abcd')], bound) }));
      oneStep(editor, style(0, 2, { letterSpacing: value }));
      expect(held(editor)).toEqual([0, ['ab', value], 'cd']);
      expect(bindingOf(editor)).toBeUndefined();
    }
    // A command that gives the whole text the style's value leaves the binding.
    const editor = editorOn(styled({ t: text([run('abcd')], bound) }));
    ok(editor, style(0, 4, { letterSpacing: 0 }));
    expect(bindingOf(editor)).toEqual({ style: 'big' });
  });

  it('are refused in a document on a text with such a part', () => {
    const parsed = (...runs: object[]) =>
      parseDocument(JSON.stringify(styled({ t: text(runs, bound) })));
    expect(parsed(run('ab'))).toMatchObject({ ok: true });
    const differs = parsed(run('a'), run('b', { size: 20 }));
    expect(differs.ok).toBe(false);
    expect(parsed(run('a'), spaced('b', 0))).toEqual(differs);
  });

  it('take the values of the text and of an instance that follows it', () => {
    const editor = editorOn(
      styled({
        s: symbol({
          t: text([run('ab'), spaced('cd', 0.5)], { sizing: 'autoWidth' }),
        }),
        i: instance('s', { textOverrides: { t: { runs: [spaced('own', 0.5), run('!')] } } }),
      }),
    );
    // Only the parts' values differ from the style, and still the text is fitted again.
    oneStep(editor, {
      ...{ type: 'bindProperty', ids: ['t'], key: 'textStyle', ref: { style: 'big' } },
    });
    expect(held(editor)).toEqual([0, 'abcd']);
    expect(textNode(editor).frame.width).toBe(20);
    const { textOverrides } = nodeOf(editor, 'i') as InstanceNodeV8;
    expect(textOverrides.t!.runs).toEqual([run('own!')]);
  });

  it('are made from the first part’s value and leave the text without parts', () => {
    const editor = one(spaced('ab', 0.5), run('cd'));
    const actions = textStyleActions({}, [textNode(editor)]);
    expect(actions.create).toMatchObject({ style: { letterSpacing: 0.5 } });
    const [id] = ok(editor, actions.create!);
    expect(actions.update!.command(id!)).toMatchObject({ style: { letterSpacing: 0.5 } });
    oneStep(editor, {
      ...{ type: 'bindProperty', ids: ['t'], key: 'textStyle', ref: { style: id! } },
    });
    expect(held(editor)).toEqual([0.5, 'abcd']);
    expect(bindingOf(editor)).toEqual({ style: id });
    oneStep(editor, style(0, 2, { letterSpacing: 0.25 }));
    oneStep(editor, actions.update!.command(id!));
    expect(held(editor)).toEqual([0.5, 'abcd']);
  });

  it('are copied as the first part’s value, and a paste fits the text again', () => {
    const editor = editorOn(
      build({
        t: text([spaced('ab', 0.5), run('cd')]),
        u: text([run('ef'), spaced('gh', 2)], { sizing: 'autoWidth', frame: box(0, 0, 60, 12) }),
        v: text([run('ef')], { sizing: 'autoWidth', frame: box(0, 0, 10, 12) }),
      }),
    );
    ok(editor, { type: 'copyStyle', id: 't' });
    oneStep(editor, { type: 'pasteStyle', ids: ['u', 'v'] });
    expect(held(editor, 'u')).toEqual([0.5, 'efgh']);
    // 0.5 em a letter and 0.5 em of spacing, at size 10.
    expect(textNode(editor, 'u').frame.width).toBe(40);
    expect(textNode(editor, 'v').frame.width).toBe(20);
    // Where only the parts' values differ.
    const same = editorOn(
      build({
        t: text([run('ab')]),
        u: text([run('ef'), spaced('gh', 2)], { sizing: 'autoWidth', frame: box(0, 0, 60, 12) }),
      }),
    );
    ok(same, { type: 'copyStyle', id: 't' });
    oneStep(same, { type: 'pasteStyle', ids: ['u'] });
    expect(held(same, 'u')).toEqual([0, 'efgh']);
    expect(textNode(same, 'u').frame.width).toBe(20);
  });
});

describe('V161-A09 the port requests (R3)', () => {
  const layoutOf = (editor: Editor) => editor.query({ type: 'textLayout', id: 't' })!;

  it('name a run’s value only where it holds one, and the layout has it', () => {
    const { editor, requests } = setup(docOf(run('ab'), spaced('cd', 0.5)));
    const { clusters } = layoutOf(editor);
    expect(clusters.map(({ advance }) => advance)).toEqual([5, 5, 10, 10]);
    expect(requests.at(-1)!.runs).toEqual([
      { text: 'ab', family: 'Inter', size: 10 },
      { text: 'cd', family: 'Inter', size: 10, letterSpacing: 0.5 },
    ]);
  });

  it('measure an ellipsis with its run’s value and a list marker without one', () => {
    const { editor, requests } = setup(
      copy(
        build({
          t: text([spaced('aaaa bbbb cccc dddd', 0.1)], {
            frame: box(0, 0, 45, 60),
            paragraphs: [{ list: 'bullet' }],
            letterSpacing: 0.3,
            truncate: true,
            maxLines: 2,
          }),
        }),
      ),
    );
    layoutOf(editor);
    const of = (words: string) => requests.filter(({ runs }) => runs[0]!.text === words);
    expect(of('…').length).toBeGreaterThan(0);
    for (const { runs } of of('…')) expect(runs[0]!.letterSpacing).toBe(0.1);
    expect(of('•').length).toBeGreaterThan(0);
    for (const { runs, letterSpacing } of of('•')) {
      expect(runs[0]).not.toHaveProperty('letterSpacing');
      expect(letterSpacing).toBe(0);
    }
  });

  it('are bounded, checked and styled by a run’s value in text-dom', () => {
    const request = (...own: (number | undefined)[]): TextLayoutRequest => ({
      runs: own.map((letterSpacing) => ({
        text: 'ab',
        family: 'Inter',
        size: 10,
        ...(letterSpacing === undefined ? {} : { letterSpacing }),
      })),
      width: null,
      align: 'left',
      letterSpacing: 1,
      lineHeight: 1.2,
    });
    // Size, UTF-16 units and the sentinel, em per unit.
    expect(extentBound(request(undefined, 10))).toBe(10 * 5 * 12);
    expect(extentBound(request(undefined, 0))).toBe(10 * 5 * 3);
    expect(extentBound(request(0, -1))).toBe(10 * 5 * 2);
    expect(() => checkRequest(request(undefined, 10, -1))).not.toThrow();
    for (const bad of [Number.NaN, Infinity, '1', null]) {
      expect(() => checkRequest(request(bad as number)), String(bad)).toThrow(TypeError);
    }
    const spacingOf = (index: number) => {
      const set = new Map<string, string>();
      const span = {
        style: { setProperty: (name: string, value: string) => set.set(name, value) },
      };
      const document = { createElement: () => span } as unknown as Document;
      runSpan(document, request(undefined, 0.5), ['a', 'a'], index, 'ko');
      return set.get('letter-spacing');
    };
    expect([spacingOf(0), spacingOf(1)]).toEqual(['1em', '0.5em']);
  });
});

describe('V161-R6 the scope of the Letter spacing field', () => {
  it('is the selection, else the whole text, also at a caret', () => {
    const node = textNode(one(run('aa'), spaced('bb', 0.5, { size: 20 })));
    const scope = (anchor: number, focus: number) =>
      letterSpacingScope([node], { id: 't', anchor, focus });
    expect(scope(4, 2)).toEqual({
      value: { state: 'one', value: 0.5 },
      size: { state: 'one', value: 20 },
      range: { start: 2, end: 4 },
    });
    expect(scope(0, 1).value).toEqual({ state: 'one', value: 0 });
    expect(scope(1, 3)).toMatchObject({ value: { state: 'mixed' }, size: { state: 'mixed' } });
    for (const whole of [scope(3, 3), letterSpacingScope([node], null)]) {
      expect(whole).toMatchObject({ value: { state: 'mixed' }, range: null });
    }
  });
});

describe('V161-R7 Select same text properties', () => {
  it('compares the effective value', () => {
    const key = (letterSpacing: number, ...runs: object[]) =>
      sameKey(textNode(editorOn(build({ t: text(runs, { letterSpacing }) }))), 'text');
    const plain = key(0.5, run('ab'));
    expect(plain).not.toBeNull();
    expect(key(0, spaced('ab', 0.5))).toBe(plain);
    expect(key(0.5, run('a'), spaced('b', 0.5))).toBe(plain);
    expect(key(0, run('ab'))).not.toBe(plain);
    expect(key(0, run('a'), spaced('b', 0.5))).toBeNull();
  });
});

describe('V161-A14 Copy as CSS', () => {
  it('writes the effective value of the part that covers the most', () => {
    const css = (letterSpacing: number, ...runs: object[]) =>
      editorOn(copy(build({ t: text(runs, { letterSpacing }) }))).query({
        type: 'exportCss',
        ids: ['t'],
      })!;
    const mixed = css(0.1, run('a'), spaced('bcd', 0.5));
    expect(mixed.text).toContain('letter-spacing: 0.5em;');
    expect(mixed.text).toContain('some of the text has another style');
    expect(css(0.1, run('abc'), spaced('d', 0.5)).text).toContain('letter-spacing: 0.1em;');
    // A part that states the text's own value is no other style.
    const stated = css(0.1, run('ab'), spaced('cd', 0.1));
    expect(stated).toEqual(css(0.1, run('abcd')));
    expect(css(0.1, spaced('ab', 0)).text).not.toContain('letter-spacing');
  });
});

describe('V161-A15 copies, variables and instances', () => {
  it('keeps the values of layers copied to another document', () => {
    const source = one(run('a'), spaced('b', 0.5));
    ok(source, { type: 'copy', ids: ['t'] });
    const target = editorOn(build({ x: {} }));
    const [id] = oneStep(target, { type: 'paste', text: source.query({ type: 'clipboard' })! });
    expect(held(target, id)).toEqual([0, 'a', ['b', 0.5]]);
  });

  it('gives the words of a variable the first part’s value', () => {
    const variables = {
      modes: [{ id: 'm', name: 'M' }],
      mode: 'm',
      items: [{ id: 'v', name: 'V', type: 'string', values: { m: 'old' } }],
    };
    const bindings = { characters: { variable: 'v' } };
    const nodes = build({ t: text([spaced('old', 0.5)], { bindings }) });
    const editor = editorOn({ ...nodes, variables } as unknown as DocumentV8);
    oneStep(editor, { type: 'updateVariable', id: 'v', values: { m: 'new words' } });
    expect(held(editor)).toEqual([0, ['new words', 0.5]]);
    expect(textNode(editor).bindings).toEqual(bindings);
  });

  it('draws an instance’s own part, and the others as the component’s text', () => {
    const editor = editorOn(
      build({
        s: symbol(
          { t: text([run('ab')], { letterSpacing: 0.2, frame: box(0, 0, 80, 20) }) },
          { frame: box(0, 0, 80, 20) },
        ),
        card: symbol(
          { n: instance('s', { frame: box(0, 0, 80, 20) }) },
          { frame: box(0, 0, 80, 20) },
        ),
        i: instance('s', {
          frame: box(0, 40, 80, 20),
          textOverrides: { t: { runs: [run('cd'), spaced('ef', 0.5)] } },
        }),
        c: instance('card', {
          frame: box(0, 80, 80, 20),
          textOverrides: { [overridePath(['n', 't'])]: { runs: [spaced('gh', 1)] } },
        }),
      }),
    );
    const advances = (id: string) =>
      [...editor.query({ type: 'exportScene', ids: [id] })!.nodes.values()].flatMap((node) =>
        node.kind === 'text'
          ? node.runs.flatMap(({ clusters }) => clusters.map(({ advance }) => advance))
          : [],
      );
    expect(advances('i')).toEqual([7, 7, 10, 10]);
    expect(advances('c')).toEqual([15, 15]);
    expect(parseDocument(serializeDocument(documentOf(editor)))).toMatchObject({ ok: true });
  });
});
