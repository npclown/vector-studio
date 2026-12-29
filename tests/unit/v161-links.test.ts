import {
  FORMAT_REVISION,
  isTextLink,
  parseDocument,
  serializeDocument,
  type DocumentV8,
  type InstanceNodeV8,
  type TextNodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createEditor,
  svgToFragment,
  type Command,
  type Editor,
  type ExportScene,
  type TextStylePatch,
} from '../../packages/editor-core/src/index.js';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { textRunStyle, typedLink } from '../../packages/ui/src/property-model.js';
import { layerTextCommand } from '../../packages/ui/src/variant-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { parseSvg } from '../support/svg-parse.js';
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
import { base, box, run, text } from '../support/v122-properties.js';

// V-161 contract (docs/plans/viz-v161-text-justify-links-spacing-contract.md), unit U2: the
// address rule and the format (V161-A02), what keeps and what drops a link (A06), the CSS note
// (A14), other documents, instances and the export scene (A15). The panel and the SVG in a
// browser are A07, `tests/v161-text/v161-links.spec.ts`.

const A = 'https://a.example/x';
const B = 'mailto:b@b.example';
const linked = (words: string, link = A, more: object = {}) => run(words, { link, ...more });

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const editorOn = (document: DocumentV8): Editor => {
  let count = 0;
  return createEditor({
    document: copy(document),
    ids: () => `n${++count}`,
    textLayout: createFakeTextLayout(),
  });
};
const docOf = (...runs: object[]) => copy(build({ t: text(runs) }));
const one = (...runs: object[]) => editorOn(docOf(...runs));
const textNode = (editor: Editor, id = 't') => nodeOf(editor, id) as TextNodeV8;
/** The runs as `[words, link]`. */
const held = (editor: Editor, id = 't') =>
  textNode(editor, id).runs.map(({ text: words, link }) => [words, link]);
const style = (start: number, end: number, patch: TextStylePatch): Command => ({
  type: 'setTextStyle',
  id: 't',
  start,
  end,
  style: patch,
});

const VALID = [
  'http://a',
  'https://example.com/a?b=1&c="2"#d',
  'HTTPS://A.B',
  'MailTo:a@b.c',
  'mailto:?subject=x',
  'https://한글.example/경로/😀',
  `https://${'a'.repeat(2040)}`,
];
/** What no run may hold: other schemes, scheme tricks, characters a URL parser drops, lengths. */
const INVALID: readonly unknown[] = [
  ...['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', 'vbscript:x'],
  ...['file:///etc/passwd', 'blob:https://a.b/c', 'ftp://a.b', 'tel:119', 'sms:119', 'about:blank'],
  ...['//a.b', '/a', 'a.b', 'https', 'https:', 'https:/a.b', 'https:a.b', '#a', '?a'],
  // Nothing after the start.
  ...['', 'http://', 'https://', 'mailto:'],
  // Spaces, controls and what stands before the start.
  ...[' https://a.b', 'https://a.b ', 'https://a b', 'https://a\tb', 'https://a\nb', '\0https://a'],
  ...['java\nscript:alert(1)', '\u0001javascript:alert(1)', 'https://a\u007f', 'x https://a.b'],
  ...['javascript:alert(1)\nhttps://a.b', 'javascript://https://a.b', '\ufeffhttps://a.b'],
  // Letters that only Unicode case folding makes `s`, `k` or `i`.
  ...['http\u017f://a.b', 'ma\u0130lto:a@b', 'ma\u0131lto:a@b', '\uff48ttps://a.b'],
  ...['https://\ufffe', 'https://\uffff', 'https://\ud800', 'https://\udc00a', 'https://a\ud83d'],
  `https://${'a'.repeat(2041)}`,
  ...[null, 1, true, {}, [A]],
];

describe('V161-K1 the address rule', () => {
  it('takes http, https and mailto, and nothing else', () => {
    for (const value of VALID) expect(isTextLink(value), String(value)).toBe(true);
    for (const value of INVALID) expect(isTextLink(value), JSON.stringify(value)).toBe(false);
    expect(VALID.at(-1)).toHaveLength(2048);
  });

  it('takes only what a browser opens as one of the three', () => {
    for (const value of VALID) {
      expect(['http:', 'https:', 'mailto:']).toContain(new URL(value).protocol);
    }
    // Every ASCII character at every place of a script address: none makes it a link.
    for (let code = 0; code < 128; code += 1) {
      for (let at = 0; at <= 'javascript:'.length; at += 1) {
        const value = `${'javascript:'.slice(0, at)}${String.fromCharCode(code)}${'javascript:'.slice(at)}//https://a`;
        expect(isTextLink(value), JSON.stringify(value)).toBe(false);
      }
    }
  });
});

describe('V161-A02 the key `link`', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-161 text links')!;
  const LINKED = docOf(run('a'), linked('b', A, { weight: 700, case: 'upper' }), run('c'));
  const OVERRIDDEN = copy(
    build({
      s: symbol({ t: text([run('a')]) }),
      i: instance('s', { textOverrides: { t: { runs: [linked('b')] } } }),
    }),
  );

  it('is written with its revision after `case` and read back', () => {
    expect(rule.revision).toBe(17);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
    for (const document of [LINKED, OVERRIDDEN]) {
      const bytes = serializeDocument(document);
      expect(JSON.parse(bytes)).toMatchObject({ formatRevision: rule.revision });
      const read = parseDocument(bytes);
      expect(read.ok && serializeDocument(read.document)).toBe(bytes);
      const before = REVISION_RULES.filter(({ revision }) => revision < rule.revision);
      expect(requiredRevision(document, before)).toBe(1);
    }
    const stored = JSON.parse(serializeDocument(LINKED)) as DocumentV8;
    const { runs } = stored.nodes.t as TextNodeV8;
    expect(Object.keys(runs[1]!)).toEqual([
      ...['text', 'family', 'size', 'color', 'weight', 'case', 'link'],
    ]);
    expect(serializeDocument(docOf(run('abc')))).not.toMatch(/formatRevision|link/);
    // What a build one revision lower answers for such a document.
    const newer = JSON.stringify({ ...LINKED, formatRevision: FORMAT_REVISION + 1 });
    expect(parseDocument(newer)).toMatchObject({ ok: false, code: 'document.newer-version' });
  });

  it('refuses every other value, and any on a text without words', () => {
    const code = 'document.invalid-field';
    for (const link of INVALID) {
      const label = JSON.stringify(link);
      const own = parseDocument(JSON.stringify(docOf(run('a'), run('b', { link }))));
      // A lone surrogate is refused at the same place as any other.
      expect(own, label).toMatchObject({ ok: false, code, path: '/nodes/t/runs/1/link' });
      const document = copy(OVERRIDDEN) as unknown as { nodes: Record<string, object> };
      document.nodes.i = {
        ...document.nodes.i,
        textOverrides: { t: { runs: [run('b', { link })] } },
      };
      expect(parseDocument(JSON.stringify(document)), label).toMatchObject({
        ok: false,
        code,
        path: '/nodes/i/textOverrides/t/runs/0/link',
      });
    }
    expect(parseDocument(JSON.stringify(docOf(linked(''))))).toMatchObject({
      ok: false,
      code,
      path: '/nodes/t/runs/0/link',
    });
  });

  it('is refused in a document and a copied layer of an older schema', () => {
    const { nodes, pages } = docOf(linked('ab'));
    const { fills: _fills, blendMode: _mode, ...t } = nodes.t as unknown as Record<string, unknown>;
    void [_fills, _mode];
    const old = JSON.stringify({ schemaVersion: 7, id: 'old', pages, nodes: { t } });
    const code = 'document.invalid-field';
    expect(parseDocument(old)).toMatchObject({ ok: false, code, path: '/nodes/t/runs/0/link' });
    expect(parseDocument(old.replace(`,"link":"${A}"`, ''))).toMatchObject({ ok: true });
    const source = one(linked('ab'));
    ok(source, { type: 'copy', ids: ['t'] });
    const written = source.query({ type: 'clipboard' })!;
    const at = written.indexOf('{');
    const body = JSON.parse(written.slice(at)) as object;
    const target = editorOn(build({ x: {} }));
    const paste = written.slice(0, at) + JSON.stringify({ ...body, schemaVersion: 7 });
    const refused = target.execute({ type: 'paste', text: paste });
    expect(!refused.ok && [refused.code, refused.path?.slice(-12)]).toEqual([code, '/runs/0/link']);
    expect(Object.keys(documentOf(target).nodes)).toEqual(['x']);
  });

  it('keeps runs apart by their link, and refuses two alike', () => {
    for (const runs of [
      [linked('a'), linked('b', B)],
      [linked('a'), run('b')],
    ]) {
      expect(parseDocument(JSON.stringify(docOf(...runs)))).toMatchObject({ ok: true });
    }
    expect(parseDocument(JSON.stringify(docOf(linked('a'), linked('b'))))).toMatchObject({
      ok: false,
      path: '/nodes/t/runs/1',
    });
  });
});

describe('V161-A06 the commands', () => {
  it('sets and removes a link over a range in one step', () => {
    const editor = one(run('abcdef'));
    oneStep(editor, style(1, 4, { link: A, underline: true }));
    expect(held(editor)).toEqual([
      ['a', undefined],
      ['bcd', A],
      ['ef', undefined],
    ]);
    oneStep(editor, style(2, 3, { link: null }));
    expect(held(editor)).toEqual([
      ['a', undefined],
      ['b', A],
      ['c', undefined],
      ['d', A],
      ['ef', undefined],
    ]);
    oneStep(editor, style(0, 6, { link: null, underline: false }));
    expect(textNode(editor).runs).toEqual([run('abcdef')]);
    // Without the field the link stays; `null` where none is held changes nothing.
    oneStep(editor, style(0, 6, { link: B }));
    oneStep(editor, style(0, 6, { size: 20 }));
    expect(textNode(editor).runs).toEqual([linked('abcdef', B, { size: 20 })]);
  });

  it('refuses what is no address in every command that takes runs or a style', () => {
    const source = build({
      t: text([run('ab')]),
      s: symbol({ u: text([run('cd')]) }),
      i: instance('s'),
    });
    const editor = editorOn(source);
    const code = 'editor.invalid-command';
    const frame = box(0, 0, 40, 20);
    const create = (runs: object[]) =>
      ({ type: 'createText', frame, runs, sizing: 'fixed' }) as unknown as Command;
    const override = (runs: object[]) =>
      ({ type: 'setInstanceText', id: 'i', node: 'u', runs }) as unknown as Command;
    for (const link of INVALID) {
      const patch = { link } as TextStylePatch;
      if (link !== null) {
        fails(editor, style(0, 1, patch), code, '/style/link');
        const typed = { type: 'setText', id: 't', start: 0, end: 0, text: 'x', style: patch };
        fails(editor, typed as Command, code, '/style/link');
      }
      const runs = [run('a'), run('b', { link })];
      fails(editor, create(runs), code, '/runs/1/link');
      fails(editor, override(runs), code, '/runs/1/link');
    }
    const field = 'document.invalid-field';
    expect(editor.execute(create([linked('')]))).toMatchObject({ ok: false, code: field });
    fails(editor, override([linked('')]), field, '/runs/0/link');
    const [id] = oneStep(editor, create([linked('a'), run('b')]));
    expect(held(editor, id)).toEqual([
      ['a', A],
      ['b', undefined],
    ]);
    oneStep(editor, override([run('a'), linked('b')]));
    expect((nodeOf(editor, 'i') as InstanceNodeV8).textOverrides.u!.runs[1]!.link).toBe(A);
  });

  it('stores the address it checked, whatever the object answers next', () => {
    for (let good = 1; good <= 8; good += 1) {
      let reads = 0;
      const sly = Object.defineProperty(run('ab'), 'link', {
        enumerable: true,
        get: () => ((reads += 1) <= good ? A : 'javascript:alert(1)'),
      });
      const frame = box(0, 0, 40, 20);
      const editor = one(run('x'));
      editor.execute({ type: 'createText', frame, runs: [sly] as never, sizing: 'fixed' });
      reads = 0;
      const typed = { type: 'setText', id: 't', start: 0, end: 0, text: 'y', style: sly };
      editor.execute(typed as unknown as Command);
      expect(JSON.stringify(documentOf(editor)), String(good)).not.toContain('javascript');
    }
  });

  it('gives an empty text none', () => {
    const editor = one(run(''));
    const code = 'editor.invalid-command';
    fails(editor, style(0, 0, { link: A }), code, '/style/link');
    const nothing = { type: 'setText', id: 't', start: 0, end: 0, text: '' } as const;
    fails(editor, { ...nothing, style: { link: A } }, code, '/style/link');
    ok(editor, { ...nothing, style: { link: null } });
    ok(editor, style(0, 0, { link: null, size: 12 }));
    // Words with an address of their own do take it.
    oneStep(editor, { ...nothing, text: 'ab', style: { link: A } });
    expect(held(editor)).toEqual([['ab', A]]);
  });

  it('is not taken by the style of the next typed words or by the toggles', () => {
    const editor = one(run('ab'));
    ok(editor, { type: 'enterTextEdit', id: 't', anchor: 1 });
    const typing = { type: 'setTextToolStyle', style: { link: A } } as unknown as Command;
    expect(editor.execute(typing)).toMatchObject({ ok: false, code: 'editor.invalid-command' });
    const toggle = { type: 'toggleTextStyle', key: 'link' } as unknown as Command;
    expect(editor.execute(toggle)).toMatchObject({ ok: false, code: 'editor.invalid-command' });
    expect(textNode(editor).runs).toEqual([run('ab')]);
  });

  it('links typed words only inside a link', () => {
    const editor = one(run('aa'), linked('bbbb'), run('cc'));
    const cases: readonly [string, number, number, string[][]][] = [
      ['before', 2, 2, [['aaX'], ['bbbb', A], ['cc']]],
      ['after', 6, 6, [['aa'], ['bbbb', A], ['Xcc']]],
      ['inside', 4, 4, [['aa'], ['bbXbb', A], ['cc']]],
      ['over the whole', 2, 6, [['aaXcc']]],
      ['over a part to the end', 4, 6, [['aa'], ['bb', A], ['Xcc']]],
      ['over a part from the start', 2, 4, [['aaX'], ['bb', A], ['cc']]],
      ['over a part in the middle', 3, 5, [['aa'], ['bXb', A], ['cc']]],
    ];
    for (const [label, start, end, runs] of cases) {
      oneStep(editor, { type: 'setText', id: 't', start, end, text: 'X' });
      const now = held(editor).map(([words, link]) =>
        link === undefined ? [words] : [words, link],
      );
      expect(now, label).toEqual(runs);
      ok(editor, { type: 'undo' });
    }
    // Between two links, and where a link is the start or the end of the text.
    for (const [runs, at, result] of [
      [[linked('aa'), linked('bb', B)], 2, ['aa', 'X', 'bb']],
      [[linked('aa')], 0, ['X', 'aa']],
      [[linked('aa')], 2, ['aa', 'X']],
    ] as const) {
      const other = one(...runs);
      ok(other, { type: 'setText', id: 't', start: at, end: at, text: 'X' });
      expect(held(other).map(([words]) => words)).toEqual(result);
      expect(held(other).find(([words]) => words === 'X')![1]).toBeUndefined();
    }
    // Two pieces of one link, whose middle is typed over.
    const apart = one(linked('aa'), run('b'), linked('cc'));
    ok(apart, { type: 'setText', id: 't', start: 2, end: 3, text: 'X' });
    expect(held(apart)).toEqual([['aaXcc', A]]);
  });

  it('leaves no link on a text that was emptied', () => {
    for (const range of [
      { start: 0, end: 2 },
      { start: 0, end: 2, style: { size: 20 } },
    ]) {
      const editor = one(linked('ab', A, { underline: true }));
      oneStep(editor, { type: 'setText', id: 't', text: '', ...range });
      expect(textNode(editor).runs).toEqual([run('', { underline: true })]);
      oneStep(editor, { type: 'setText', id: 't', start: 0, end: 0, text: 'cd' });
      expect(held(editor)).toEqual([['cd', undefined]]);
    }
    // An address among typed or pasted words is only words.
    const editor = one(run(''));
    ok(editor, { type: 'enterTextEdit', id: 't', anchor: 0 });
    ok(editor, { type: 'input', event: { kind: 'textinput', text: `see ${A} ` } });
    ok(editor, { type: 'paste', text: A });
    expect(held(editor)).toEqual([[`see ${A} ${A}`, undefined]]);
  });

  it('replaces found words with the link of their first character', () => {
    const editor = one(run('one '), linked('one'), run(' o'), linked('ne', B));
    oneStep(editor, { type: 'replaceText', find: 'one', with: 'two' });
    expect(held(editor)).toEqual([
      ['two ', undefined],
      ['two', A],
      [' two', undefined],
    ]);
    const gone = one(linked('ab'));
    oneStep(gone, { type: 'replaceText', find: 'ab', with: '' });
    expect(held(gone)).toEqual([['', undefined]]);
  });

  it('is kept by the text style, the weight, the case and the font size variable', () => {
    const tables = {
      textStyles: [
        { id: 'big', name: 'Big', family: 'Arial', size: 30, letterSpacing: 0, lineHeight: 1.2 },
      ],
      variables: {
        modes: [{ id: 'm', name: 'M' }],
        mode: 'm',
        items: [{ id: 'v', name: 'V', type: 'number', values: { m: 24 } }],
      },
    };
    const source = { ...docOf(run('a'), linked('b'), linked('c', B)), ...tables } as DocumentV8;
    const links = [
      ['a', undefined],
      ['b', A],
      ['c', B],
    ];
    const commands: unknown[] = [
      { type: 'bindProperty', ids: ['t'], key: 'textStyle', ref: { style: 'big' } },
      { type: 'bindProperty', ids: ['t'], key: 'fontSize', ref: { variable: 'v' } },
      style(0, 3, { weight: 700 }),
      style(0, 3, { case: 'upper' }),
      { type: 'setTextProps', id: 't', align: 'center' },
    ];
    for (const command of commands) {
      const editor = editorOn(source);
      const before = JSON.stringify(textNode(editor));
      oneStep(editor, command as Command);
      expect(JSON.stringify(textNode(editor))).not.toBe(before);
      expect(held(editor), JSON.stringify(command)).toEqual(links);
    }
  });

  it('is not copied with a style, and stays where one is pasted', () => {
    const source = build({
      t: text([linked('ab', A, { size: 30 })]),
      u: text([run('c'), linked('d', B)]),
      v: text([run('e')]),
    });
    const editor = editorOn(copy(source));
    ok(editor, { type: 'copyStyle', id: 't' });
    oneStep(editor, { type: 'pasteStyle', ids: ['u', 'v'] });
    expect(textNode(editor, 'u').runs).toEqual([
      run('c', { size: 30 }),
      linked('d', B, { size: 30 }),
    ]);
    expect(textNode(editor, 'v').runs).toEqual([run('e', { size: 30 })]);
  });
});

/** The variables of a document with the text variable `v`, of two modes. */
const words = (m: string, n: string) => ({
  modes: [
    { id: 'm', name: 'M' },
    { id: 'n', name: 'N' },
  ],
  mode: 'm',
  items: [{ id: 'v', name: 'V', type: 'string', values: { m, n } }],
});
const scene = (editor: Editor, ...ids: string[]): ExportScene =>
  editor.query({ type: 'exportScene', ids })!;
/** Each exported text as its scene runs' words and links. */
const drawnLinks = (editor: Editor, ...ids: string[]) =>
  [...scene(editor, ...ids).nodes.values()].flatMap((node) =>
    node.kind === 'text'
      ? [
          node.runs.map(({ clusters }, k) => [
            clusters.map((cluster) => cluster.text).join(''),
            node.links === undefined ? 'absent' : node.links[k],
          ]),
        ]
      : [],
  );

describe('V161-K5, A15 words of a variable or a property', () => {
  const bindings = { characters: { variable: 'v' } };

  it('are whole in the first run, its link included, and hold none when empty', () => {
    const source = {
      ...build({
        t: text([linked('old')], { bindings }),
        f: {
          type: 'frame',
          frame: box(0, 0, 100, 100),
          children: { w: text([linked('old')], { bindings }) },
        },
        s: symbol({ u: text([linked('old')], { bindings }) }),
        i: instance('s', { frame: box(0, 0, 100, 40) }),
      }),
      variables: words('old', ''),
    };
    const editor = editorOn(copy(source) as DocumentV8);
    expect(drawnLinks(editor, 'i')).toEqual([[['old', A]]]);
    // Another mode for a frame writes its words; for an instance only what it shows.
    oneStep(editor, { type: 'setNodeVariableMode', ids: ['f'], mode: 'n' });
    expect(held(editor, 'w')).toEqual([['', undefined]]);
    oneStep(editor, { type: 'setNodeVariableMode', ids: ['i'], mode: 'n' });
    expect(drawnLinks(editor, 'i').flat()).toEqual([]);
    expect(parseDocument(serializeDocument(documentOf(editor)))).toMatchObject({ ok: true });
    oneStep(editor, { type: 'updateVariable', id: 'v', values: { n: 'new' } });
    // The words come back without the link that the empty text could not hold.
    expect(held(editor, 'w')).toEqual([['new', undefined]]);
    expect(drawnLinks(editor, 'i')).toEqual([[['new', A]]]);
    oneStep(editor, { type: 'updateVariable', id: 'v', values: { m: 'newer' } });
    expect(held(editor)).toEqual([['newer', A]]);
  });

  it('take a text property the same way', () => {
    const source = base({
      label: { runs: [linked('Go'), run('!')] },
      one: { properties: { t: 'Set' } },
      two: { properties: { t: '' } },
    });
    const editor = editorOn(source);
    expect(drawnLinks(editor, 'one')[0]).toEqual([['Set', A]]);
    expect(drawnLinks(editor, 'two').flat()).toEqual([]);
  });
});

describe('V161-K7, A15 the exports', () => {
  const source = () =>
    build({
      s: symbol(
        { u: text([run('a '), linked('link')], { frame: box(0, 0, 80, 20) }) },
        { frame: box(0, 0, 80, 20) },
      ),
      card: symbol(
        { in: instance('s', { frame: box(0, 0, 80, 20) }) },
        { frame: box(0, 0, 80, 20) },
      ),
      i: instance('s', { frame: box(0, 40, 80, 20) }),
      o: instance('s', {
        frame: box(0, 80, 80, 20),
        textOverrides: { u: { runs: [linked('own', B), run(' b')] } },
      }),
      c: instance('card', { frame: box(0, 120, 80, 20) }),
      plain: text([run('plain')]),
    });

  it('names the link of each drawn run, in instances too', () => {
    const editor = editorOn(source());
    const own = [
      ['a ', null],
      ['link', A],
    ];
    expect(drawnLinks(editor, 'i')).toEqual([own]);
    expect(drawnLinks(editor, 'c')).toEqual([own]);
    expect(drawnLinks(editor, 'o')).toEqual([
      [
        ['own', B],
        [' b', null],
      ],
    ]);
    expect(drawnLinks(editor, 'plain')).toEqual([[['plain', 'absent']]]);
  });

  it('gives none to list markers and the ellipsis, and one entry per line', () => {
    const editor = editorOn(
      build({
        t: text([linked('aaaa bbbb cccc dddd')], {
          frame: box(0, 0, 45, 60),
          paragraphs: [{ list: 'bullet' }],
          truncate: true,
          maxLines: 2,
        }),
      }),
    );
    const [runs] = drawnLinks(editor, 't');
    const without = runs!.filter(([, link]) => link === null).map(([drawn]) => drawn);
    expect(without).toEqual(['•', '…']);
    expect(runs!.filter(([, link]) => link === A).length).toBe(2);
    expect(runs).toHaveLength(4);
  });

  it('wraps each linked run of an SVG with its bars, the address escaped', () => {
    const address = 'https://a.example/?a=1&b="2"<3>\'';
    const bars = { underline: true, strikethrough: true };
    const editor = one(run('a '), linked('bb', address, bars), run(' c'));
    const svg = editor.query({ type: 'exportSvg', ids: ['t'] })!;
    const links = parseSvg(svg).filter(({ name }) => name === 'a');
    expect(links.map(({ attributes }) => attributes)).toEqual([
      { href: address, target: '_blank', rel: 'noopener noreferrer' },
    ]);
    const inside = /<a [^>]*>(.*)<\/a>/su.exec(svg)![1]!;
    expect(inside.match(/<rect /g)).toHaveLength(2);
    expect(inside.match(/<text /g)).toHaveLength(1);
    // Without the elements it is the SVG of the same text without a link.
    const plain = one(run('a '), run('bb', bars), run(' c'));
    expect(svg.replace(/<\/?a(?: [^>]*)?>/g, '')).toBe(
      plain.query({ type: 'exportSvg', ids: ['t'] }),
    );
  });
});

describe('V161-A14 Copy as CSS', () => {
  it('notes links once and does not take them for another style', () => {
    const css = (...runs: object[]) => one(...runs).query({ type: 'exportCss', ids: ['t'] })!;
    const plain = css(run('abc'));
    const { text: sheet, notes } = css(run('a'), linked('b'), linked('c', B));
    expect(plain.notes).toBe(0);
    expect(notes).toBe(1);
    expect(sheet).toContain('/* Not in CSS: links */');
    expect(sheet.replace(/\n[^\n]*Not in CSS: links[^\n]*/u, '')).toBe(plain.text);
  });
});

describe('V161-A15 section 7, copies and imports', () => {
  it('keeps the links of layers copied to another document', () => {
    const source = editorOn(
      build({
        t: text([run('a'), linked('b')]),
        s: symbol({ u: text([run('c')]) }),
        i: instance('s', { textOverrides: { u: { runs: [linked('d', B)] } } }),
      }),
    );
    ok(source, { type: 'copy', ids: ['t', 'i'] });
    const target = editorOn(build({ x: {} }));
    const [t, i] = oneStep(target, {
      type: 'paste',
      text: source.query({ type: 'clipboard' })!,
    });
    expect(held(target, t)).toEqual([
      ['a', undefined],
      ['b', A],
    ]);
    // The component is not in the other document: its layers come as an ordinary frame.
    const { nodes } = documentOf(target);
    const all = Object.values(nodes).flatMap((node) =>
      node.type === 'text'
        ? node.runs
        : node.type === 'instance'
          ? Object.values(node.textOverrides).flatMap(({ runs }) => runs)
          : [],
    );
    expect(nodes[i!]).toBeDefined();
    expect(all.filter(({ link }) => link === B).map(({ text: drawn }) => drawn)).toEqual(['d']);
  });

  it('refuses a pasted fragment whose address is none of the three', () => {
    const source = one(linked('ab'));
    ok(source, { type: 'copy', ids: ['t'] });
    const fragment = source.query({ type: 'clipboard' })!;
    expect(fragment).toContain(A);
    for (const link of ['javascript:alert(1)', 'data:text/html,x', '', 'https://a b']) {
      const target = editorOn(build({ x: {} }));
      const before = documentOf(target);
      const result = target.execute({ type: 'paste', text: fragment.replace(A, link) });
      expect(result.ok, link).toBe(false);
      expect(documentOf(target)).toBe(before);
    }
  });

  it('makes no link of an imported SVG, ours or another', () => {
    const own = one(run('a '), linked('bb')).query({ type: 'exportSvg', ids: ['t'] })!;
    const open = '<svg xmlns="http://www.w3.org/2000/svg" width="99" height="99">';
    const others = ['javascript:alert(1)', A].map(
      (href) => `${open}<a href="${href}"><text x="0" y="9" font-size="9">zz</text></a></svg>`,
    );
    for (const [svg, drawn] of [
      [own, 'bb'],
      ...others.map((other) => [other, 'zz'] as const),
    ] as const) {
      const result = svgToFragment(svg);
      const json = JSON.stringify(result);
      expect(json).toContain(drawn);
      expect(json).not.toMatch(/\\?"link\\?"|javascript|a\.example/);
    }
  });
});

describe('section 10, the words typed for a text of an instance', () => {
  it('are whole in the first run, its link included', () => {
    const typed = (...runs: object[]) => {
      const source = editorOn(build({ s: symbol({ u: text(runs) }), i: instance('s') }));
      ok(source, layerTextCommand(documentOf(source), 'i', 'u', 'New')!);
      return (nodeOf(source, 'i') as InstanceNodeV8).textOverrides.u!.runs;
    };
    expect(typed(linked('Read'), run(' more'))).toEqual([linked('New')]);
    expect(typed(run('See '), linked('guide'))).toEqual([run('New')]);
  });
});

describe('V161-K6 the Link field', () => {
  it('reads what is typed', () => {
    for (const [typed, link] of [
      ['example.com', 'https://example.com'],
      ['  example.com/a?b  ', 'https://example.com/a?b'],
      ['HTTPS://A.B', 'HTTPS://A.B'],
      ['http://a.b', 'http://a.b'],
      ['mailto:a@b.co', 'mailto:a@b.co'],
      ['a@b.co', 'mailto:a@b.co'],
      ['a@b.co?subject=x/y', 'mailto:a@b.co?subject=x/y'],
      ['a.b/@name', 'https://a.b/@name'],
      ['a.b?to=c@d', 'https://a.b?to=c@d'],
      ['localhost:3000', 'https://localhost:3000'],
      ['localhost:3000/a', 'https://localhost:3000/a'],
      ['example.com:80', 'https://example.com:80'],
      ['example.com:a', 'https://example.com:a'],
    ] as const) {
      expect(typedLink(typed), typed).toBe(link);
    }
    for (const typed of [
      ...['', ' ', '/a', '//a.b', 'javascript:alert(1)', ' JavaScript:alert(1)', 'data:,x'],
      ...['ftp://a.b', 'tel:010-1234-5678', 'tel:119', 'TEL:119', 'sms:119', 'file:///a'],
      ...['a b.c', 'http://', 'https://', 'mailto:', 'localhost:123456', 'java\nscript:x'],
      `${'a'.repeat(2041)}`,
    ]) {
      expect(typedLink(typed), typed).toBeNull();
    }
  });

  it('shows the link that the characters share', () => {
    const node = textNode(one(run('aa'), linked('bb')));
    const link = (start: number, end: number) =>
      textRunStyle([node], { id: 't', anchor: start, focus: end }).link;
    expect(link(2, 4)).toEqual({ state: 'one', value: A });
    expect(link(0, 2)).toEqual({ state: 'one', value: '' });
    expect(link(1, 3).state).toBe('mixed');
  });
});
