import {
  FORMAT_REVISION,
  MAX_EXPORT_SETTINGS,
  parseDocument,
  serializeDocument,
  validateDocument,
  type DocumentV8,
  type ExportSetting,
  type NodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createEditor,
  starExtension,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import {
  build,
  documentOf,
  editorOn,
  fails,
  fixtureText,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
  textOf,
} from '../support/v122-nested.js';
import { box, drawn, run, solid, text } from '../support/v122-properties.js';

// V-165 contract (docs/plans/viz-v165-export-settings-contract.md), unit U1: the format
// (V165-A01), the command `setExportSettings` (A02), and who keeps the rows (A03).

const ROWS: readonly ExportSetting[] = [
  { format: 'png' },
  { format: 'png', scale: 2, suffix: '@2x' },
  { format: 'svg' },
];
const OTHER: readonly ExportSetting[] = [{ format: 'pdf', suffix: '-print' }];
const LINE = {
  ...{ width: 4, cap: 'butt', join: 'miter', miterLimit: 4, color: { r: 0, g: 0, b: 1, a: 1 } },
  dash: null,
};
const RED = solid(1, 0, 0);
const rows = (value: unknown = ROWS) => ({ exportSettings: value });
/** A value as a load gives it, without undefined fields. */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const docOf = (...args: Parameters<typeof build>) => copy(build(...args));
const editorOf = (...args: Parameters<typeof build>) => editorOn(docOf(...args));
const rowsOf = (editor: Editor, id: string) => nodeOf(editor, id).exportSettings;
const childrenOf = (editor: Editor, id: string): readonly string[] => {
  const node = nodeOf(editor, id);
  return 'children' in node ? node.children : [];
};
/** The nodes below `id`. */
const below = (editor: Editor, id: string): string[] =>
  childrenOf(editor, id).flatMap((child) => [child, ...below(editor, child)]);
const set = (ids: unknown, settings: unknown) =>
  ({ type: 'setExportSettings', ids, settings }) as unknown as Command;

describe('V165-A01 the key `exportSettings`', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-165 export settings')!;
  /** Read as a value, since JSON has no NaN. */
  const parsed = (value: unknown) => validateDocument(build({ r: rows(value) }));
  const at = (value: unknown, where: string) =>
    expect(parsed(value), JSON.stringify(value)).toMatchObject({
      ...{ ok: false, code: 'document.invalid-field', path: `/nodes/r/exportSettings${where}` },
    });

  it('is written before `variableMode` and `bindings`, rows in key order, and read back', () => {
    const variables = {
      modes: [{ id: 'm', name: 'M' }],
      mode: 'm',
      items: [{ id: 'v', name: 'V', type: 'number' as const, values: { m: 1 } }],
    };
    const more = { ...rows([{ suffix: '@2x', scale: 2, format: 'png' }]) };
    const bound = { ...more, bindings: { opacity: { variable: 'v' } } };
    const document: DocumentV8 = copy({
      ...docOf({
        r: { ...bound, locked: true },
        t: text([run('ab')], { ...more, flipX: true }),
        f: { type: 'frame', children: {}, ...bound, variableMode: 'm' },
        c: symbol({ x: {} }, more),
        i: instance('c', { ...more, variableMode: 'm', overrides: { x: { opacity: 0.5 } } }),
        b: {
          type: 'boolean',
          op: 'union',
          children: { p: {}, q: {} },
          blendMode: 'normal',
          ...more,
        },
      }),
      variables,
    });
    const written = serializeDocument(document);
    const nodes = (JSON.parse(written) as DocumentV8).nodes;
    for (const id of ['r', 't', 'f', 'c', 'i', 'b']) {
      const row = nodes[id]!.exportSettings![0]!;
      expect(Object.entries(row), id).toEqual([
        ['format', 'png'],
        ['scale', 2],
        ['suffix', '@2x'],
      ]);
    }
    /** The keys before and after `exportSettings`. */
    const around = (id: string) => {
      const keys = Object.keys(nodes[id]!);
      const index = keys.indexOf('exportSettings');
      return [keys[index - 1], keys[index + 1]];
    };
    expect(around('r')).toEqual(['locked', 'bindings']);
    expect(around('t')[0]).toBe('flipX');
    expect(around('f')[1]).toBe('variableMode');
    expect(around('i')[1]).toBe('variableMode');
    const read = parseDocument(written);
    expect(read.ok ? null : `${read.code} ${read.path}`).toBeNull();
    expect(read.ok && serializeDocument(read.document)).toBe(written);
  });

  it('drops the defaults and an empty list', () => {
    const kept = (value: unknown) => {
      const read = parsed(value);
      if (!read.ok) throw new Error(`${read.code} ${read.path}`);
      return read.document.nodes.r!;
    };
    expect(kept([{ format: 'jpg', scale: 1, suffix: '' }]).exportSettings).toEqual([
      { format: 'jpg' },
    ]);
    expect(kept([])).not.toHaveProperty('exportSettings');
    const full = Array.from({ length: MAX_EXPORT_SETTINGS }, () => ({ format: 'png' }));
    expect(MAX_EXPORT_SETTINGS).toBe(16);
    expect(kept(full).exportSettings).toEqual(full);
    for (const row of [
      { format: 'png', scale: 0.001 },
      { format: 'svg', scale: 16 },
      { format: 'pdf', suffix: 'é/😀 ' },
      { format: 'pdf', suffix: 'x'.repeat(64) },
    ]) {
      expect(kept([row]).exportSettings).toEqual([row]);
    }
  });

  it('refuses everything else at its place', () => {
    for (const value of [null, {}, 'png', 1]) at(value, '');
    at(
      Array.from({ length: 17 }, () => ({ format: 'png' })),
      '',
    );
    for (const row of [null, 'png', []]) at([{ format: 'png' }, row], '/1');
    at([{}], '/0/format');
    for (const format of ['jpeg', 'PNG', 1, null]) at([{ format }], '/0/format');
    at([{ format: 'png', width: 5 }], '/0/width');
    for (const scale of [0, -1, 16.5, '2', null, Number.NaN]) {
      at([{ format: 'png' }, { format: 'png', scale }], '/1/scale');
    }
    for (const suffix of [
      'x'.repeat(65),
      'a\u0007',
      '\u001f',
      '\u007f',
      'a\ud83d',
      '\ude00b',
      2,
      null,
    ]) {
      at([{ format: 'png', suffix }], '/0/suffix');
    }
  });

  it('is an unknown key of an older schema version', () => {
    const { nodes, pages } = docOf({ r: rows() });
    const {
      fills: _fills,
      blendMode: _mode,
      ...rest
    } = nodes.r as unknown as Record<string, unknown>;
    void [_fills, _mode];
    const old = { schemaVersion: 7, id: 'old', pages };
    const text = (node: object) =>
      JSON.stringify({ ...old, nodes: { r: { ...node, fill: null } } });
    expect(parseDocument(text(rest))).toMatchObject({
      ...{ ok: false, code: 'document.invalid-field', path: '/nodes/r/exportSettings' },
    });
    const { exportSettings: _rows, ...plain } = rest;
    void _rows;
    expect(parseDocument(text(plain)).ok).toBe(true);
  });

  it('raises the format revision, and only where a node has rows', () => {
    expect(rule.revision).toBe(20);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
    const document = docOf({ f: { type: 'frame', children: { r: rows() } } });
    const written = serializeDocument(document);
    expect(JSON.parse(written)).toMatchObject({ formatRevision: 20 });
    const before = REVISION_RULES.filter(({ revision }) => revision < rule.revision);
    expect(requiredRevision(document, before)).toBe(1);
    expect(serializeDocument(docOf({ r: {} }))).not.toContain('formatRevision');
    expect(parseDocumentAt(written, rule.revision - 1)).toMatchObject({
      ...{ ok: false, code: 'document.newer-version' },
    });
    const newer = JSON.stringify({ ...document, formatRevision: FORMAT_REVISION + 1 });
    expect(parseDocument(newer)).toMatchObject({ ok: false, code: 'document.newer-version' });
    // Committed documents without the key keep their bytes and their stamp.
    for (const name of ['three-levels.json', 'styled-levels.json']) {
      const bytes = fixtureText(name);
      const read = parseDocument(bytes);
      expect(read.ok && serializeDocument(read.document), name).toBe(bytes);
    }
  });
});

describe('V165-A02 setExportSettings', () => {
  const page = () =>
    editorOf(
      { r: {}, s: rows(OTHER), f: { type: 'frame', children: { x: { locked: true } } } },
      { away: {} },
    );

  it('replaces the whole list of each layer in one step, and keeps the selection', () => {
    const editor = page();
    ok(editor, { type: 'setSelection', ids: ['f'] });
    expect(oneStep(editor, set(['r', 's', 'x'], ROWS))).toEqual([]);
    for (const id of ['r', 's', 'x']) expect(rowsOf(editor, id), id).toEqual(ROWS);
    expect(rowsOf(editor, 'f')).toBeUndefined();
    expect(editor.getSnapshot().selection).toEqual(['f']);
    const read = parseDocument(textOf(editor));
    expect(read.ok && read.document).toEqual(documentOf(editor));
  });

  it('removes the key by null and by an empty list', () => {
    for (const none of [null, []]) {
      const editor = page();
      oneStep(editor, set(['s'], none));
      expect(nodeOf(editor, 's')).not.toHaveProperty('exportSettings');
      expect(textOf(editor)).not.toContain('formatRevision');
    }
  });

  it('stores the rows without their defaults, apart from the list it was given', () => {
    const editor = page();
    const given = [{ suffix: '', scale: 1, format: 'png' as const }];
    ok(editor, set(['r'], given));
    given[0]!.scale = 3;
    expect(rowsOf(editor, 'r')).toEqual([{ format: 'png' }]);
  });

  it('is no step where every layer has equal rows', () => {
    const editor = page();
    ok(editor, set(['r'], ROWS));
    const before = documentOf(editor);
    const depth = editor.getSnapshot().history.undoDepth;
    const same = [{ format: 'png', scale: 1, suffix: '' }, ...ROWS.slice(1)];
    expect(ok(editor, set(['r'], same))).toEqual([]);
    ok(editor, set(['f'], null));
    ok(editor, set(['f'], []));
    expect(documentOf(editor)).toBe(before);
    expect(editor.getSnapshot().history.undoDepth).toBe(depth);
    // A list that is longer, shorter or in another order is not equal.
    for (const other of [[...ROWS, ...OTHER], ROWS.slice(0, 2), [...ROWS].reverse()]) {
      oneStep(editor, set(['r'], other));
      expect(rowsOf(editor, 'r')).toEqual(other);
    }
  });

  it('asks a custom node’s extension about the changed node', () => {
    let accepts = true;
    const { nodeTypes } = starExtension;
    const type = { ...nodeTypes![0]!, validate: () => accepts };
    const editor = createEditor({ extensions: [{ id: 'ext.star', nodeTypes: [type] }] });
    const create = { type: 'createCustomNode', customType: 'ext.star' } as const;
    const [k] = ok(editor, { ...create, frame: box(0, 0, 20, 20) }) as [string];
    const [r] = ok(editor, { type: 'createRectangle', frame: box(0, 0, 9, 9) }) as [string];
    oneStep(editor, set([k], OTHER));
    expect(rowsOf(editor, k)).toEqual(OTHER);
    accepts = false;
    fails(editor, set([r, k], ROWS), 'document.invalid-custom-data', `/nodes/${k}/data`);
  });

  it('refuses what is no list of rows and no layer of the page, and changes nothing', () => {
    const editor = page();
    const bad = (settings: unknown, at: string) =>
      fails(editor, set(['r', 's'], settings), 'editor.invalid-command', `/settings${at}`);
    for (const value of [undefined, 'png', {}, 3]) bad(value, '');
    bad(new Array(17).fill({ format: 'png' }), '');
    bad([{ format: 'png' }, 'svg'], '/1');
    bad([{}], '/0/format');
    bad([{ format: 'png' }, { format: 'gif' }], '/1/format');
    for (const scale of [0, 17, Number.NaN, '1']) bad([{ format: 'png', scale }], '/0/scale');
    bad([{ format: 'png', suffix: 'x'.repeat(65) }], '/0/suffix');
    bad([{ format: 'png', 'a/b': 1 }], '/0/a~1b');
    for (const ids of [[], 'r', ['r', 'r', 3]]) {
      fails(editor, set(ids, ROWS), 'editor.invalid-command', '/ids');
    }
    for (const ids of [['r', 'nope'], ['away'], ['page-1']]) {
      expect(editor.execute(set(ids, ROWS))).toEqual({ ok: false, code: 'editor.unknown-node' });
    }
    expect(rowsOf(editor, 'r')).toBeUndefined();
  });
});

describe('V165-A03 a layer that keeps its ID keeps its rows', () => {
  const shape = { frame: box(0, 0, 20, 20), fills: RED, ...rows() };
  const document = docOf({
    r: shape,
    e: { ...shape, type: 'ellipse' },
    f: { type: 'frame', children: { x: {} }, ...rows() },
    g: { type: 'group', children: { y: {} } },
    b: {
      ...{ type: 'boolean', op: 'union', frame: box(0, 0, 30, 20), fills: RED, ...rows() },
      blendMode: 'normal',
      children: { p: shape, q: { ...shape, frame: box(10, 0, 20, 20) } },
    },
    c: symbol({ d: {} }, { variant: undefined }),
    c2: symbol({ d2: {} }, { frame: box(50, 0, 10, 10) }),
    i: instance('c', rows()),
  });
  const cases: readonly (readonly [string, Command])[] = [
    ['r', { type: 'setFrames', frames: [{ id: 'r', frame: box(5, 5, 40, 40), rotation: 10 }] }],
    ['r', { type: 'convertToPath', id: 'r' }],
    ['e', { type: 'convertToPath', id: 'e' }],
    ['r', { type: 'moveNodes', ids: ['r'], parent: 'g', index: 0 }],
    ['r', { type: 'swapFillStroke', ids: ['r'] }],
    ['r', { type: 'setLayerState', ids: ['r'], locked: true, visible: false }],
    ['b', { type: 'flattenNodes', ids: ['b'] }],
    ['f', { type: 'createSymbol', ids: ['f'] }],
    ['i', { type: 'swapInstance', id: 'i', symbol: 'c2' }],
    ['i', { type: 'detachInstances', ids: ['i'] }],
  ];
  it.each(cases.map(([id, command]) => [command.type, id, command] as const))(
    '%s of %s',
    (_type, id, command) => {
      const editor = editorOn(document);
      oneStep(editor, command);
      expect(rowsOf(editor, id)).toEqual(ROWS);
    },
  );
});

describe('V165-A03 a copy of one layer has its rows', () => {
  const page = () =>
    editorOf({ f: { type: 'frame', children: { x: rows(OTHER) }, ...rows() }, r: {}, z: {} });
  /** The one copy and its one child have the rows of `f` and `x`. */
  const holds = (editor: Editor, id: string) => {
    expect(rowsOf(editor, id)).toEqual(ROWS);
    expect(rowsOf(editor, childrenOf(editor, id)[0]!)).toEqual(OTHER);
  };

  it('from duplicateNodes', () => {
    const editor = page();
    holds(editor, oneStep(editor, { type: 'duplicateNodes', ids: ['f'] })[0]!);
  });

  it('from paste, in this document and in another', () => {
    const editor = page();
    ok(editor, { type: 'copy', ids: ['f'] });
    holds(editor, oneStep(editor, { type: 'paste' })[0]!);
    const other = editorOf({ z: {} });
    const fragment = editor.query({ type: 'clipboard' })!;
    holds(other, oneStep(other, { type: 'paste', text: fragment })[0]!);
  });

  it('from pasteReplace, the rows of the pasted layer', () => {
    const editor = page();
    ok(editor, set(['r'], OTHER));
    ok(editor, { type: 'copy', ids: ['f'] });
    holds(editor, oneStep(editor, { type: 'pasteReplace', ids: ['r'] })[0]!);
    ok(editor, { type: 'copy', ids: ['z'] });
    const [plain] = oneStep(editor, { type: 'pasteReplace', ids: ['f'] });
    expect(rowsOf(editor, plain!)).toBeUndefined();
  });

  it('from duplicatePage', () => {
    const editor = page();
    oneStep(editor, { type: 'duplicatePage', id: 'page-1' });
    const added = documentOf(editor).pages.find(({ id }) => id !== 'page-1')!;
    holds(editor, added.children[0]!);
  });
});

describe('V165-A03 outlineStrokes', () => {
  const outlined = (more: object) => {
    const editor = editorOf({
      r: { frame: box(0, 0, 40, 40), stroke: LINE, ...rows(), ...more },
    });
    const [id] = oneStep(editor, { type: 'outlineStrokes', ids: ['r'] });
    return { editor, id: id! };
  };

  it('gives them to the one path in the place of the layer (V75-O4)', () => {
    const { editor, id } = outlined({});
    expect(nodeOf(editor, id).type).toBe('path');
    expect(rowsOf(editor, id)).toEqual(ROWS);
  });

  it.each([
    ['a filled shape (V75-O5)', { fills: RED }, ['rectangle', 'path']],
    ['several strokes (V86-E5)', { moreStrokes: [{ ...LINE, width: 2 }] }, ['path', 'path']],
    [
      'several strokes of a filled shape (V86-E5)',
      { fills: RED, moreStrokes: [{ ...LINE, width: 2 }] },
      ['rectangle', 'path', 'path'],
    ],
  ])('gives them to the group of %s, and to nothing inside it', (_name, more, types) => {
    const { editor, id } = outlined(more);
    expect(nodeOf(editor, id).type).toBe('group');
    expect(rowsOf(editor, id)).toEqual(ROWS);
    expect(childrenOf(editor, id).map((child) => nodeOf(editor, child).type)).toEqual(types);
    for (const child of childrenOf(editor, id)) {
      expect(nodeOf(editor, child)).not.toHaveProperty('exportSettings');
    }
  });

  it('gives none where the layer has none', () => {
    const { editor, id } = outlined({ exportSettings: [], fills: RED });
    expect(nodeOf(editor, id)).not.toHaveProperty('exportSettings');
  });
});

describe('V165-A03 a layer made around or from others starts without rows', () => {
  const page = () =>
    editorOf({
      a: { fills: RED, ...rows() },
      b: { fills: RED, frame: box(5, 0, 10, 10), ...rows() },
      c: symbol({ d: rows() }, rows()),
      c2: symbol({ d2: {} }, { frame: box(50, 0, 10, 10), ...rows() }),
    });
  it.each<[string, Command, string]>([
    ['groupNodes', { type: 'groupNodes', ids: ['a', 'b'], kind: 'group' }, 'a'],
    ['groupNodes to a frame', { type: 'groupNodes', ids: ['a', 'b'], kind: 'frame' }, 'a'],
    ['createSymbol', { type: 'createSymbol', ids: ['a', 'b'] }, 'a'],
    ['booleanNodes', { type: 'booleanNodes', ids: ['a', 'b'], op: 'union' }, 'a'],
    ['addAutoLayout', { type: 'addAutoLayout', ids: ['a', 'b'] }, 'a'],
    ['combineAsVariants', { type: 'combineAsVariants', ids: ['c', 'c2'] }, 'c'],
    ['createFrame', { type: 'createFrame', frame: box(0, 0, 9, 9) }, 'a'],
    ['createInstance', { type: 'createInstance', symbol: 'c', frame: box(0, 60, 10, 10) }, 'c'],
  ])('%s', (_name, command, inner) => {
    const editor = page();
    const [id] = oneStep(editor, command);
    expect(['a', 'b', 'c', 'c2']).not.toContain(id);
    expect(nodeOf(editor, id!)).not.toHaveProperty('exportSettings');
    expect(rowsOf(editor, inner)).toEqual(ROWS);
  });
});

describe('V165-A03 instances', () => {
  /** Rows on every node: a button with an icon, in a card, and an instance of each. */
  const document = docOf({
    icon: symbol({ dot: { fills: RED, ...rows() } }, rows()),
    button: symbol(
      { ico: instance('icon', rows()), lab: { ...rows(), locked: true } },
      { frame: box(20, 0, 30, 30), ...rows() },
    ),
    card: symbol({ btn: instance('button', rows()) }, { frame: box(60, 0, 40, 40), ...rows() }),
    one: instance('button', { frame: box(0, 60, 30, 30), ...rows(OTHER) }),
    wide: instance('button', { frame: box(0, 90, 60, 30), ...rows(OTHER) }),
    bare: instance('button', { frame: box(0, 120, 30, 30) }),
  });
  /** The frame `id` holds `kept`, and nothing it was filled with has rows. */
  const expectDetached = (editor: Editor, id: string, kept: unknown, types: readonly string[]) => {
    expect(nodeOf(editor, id).type).toBe('frame');
    expect(rowsOf(editor, id), id).toEqual(kept);
    const inside = below(editor, id);
    expect(inside.map((each) => nodeOf(editor, each).type)).toEqual(types);
    for (const each of inside) {
      expect(nodeOf(editor, each), each).not.toHaveProperty('exportSettings');
    }
    const read = parseDocument(textOf(editor));
    expect(read.ok ? null : `${read.code} ${read.path}`).toBeNull();
  };

  it('detachInstances keeps the instance’s rows on the frame alone', () => {
    const editor = editorOn(document);
    oneStep(editor, { type: 'detachInstances', ids: ['one', 'wide', 'bare'] });
    for (const id of ['one', 'wide']) expectDetached(editor, id, OTHER, ['instance', 'rectangle']);
    expectDetached(editor, 'bare', undefined, ['instance', 'rectangle']);
    expect(rowsOf(editor, 'ico')).toEqual(ROWS);
  });

  it('so do instances left without their component, a nested one in turn', () => {
    const editor = editorOn(document);
    oneStep(editor, { type: 'deleteNodes', ids: ['icon', 'button'] });
    const types = ['frame', 'rectangle', 'rectangle'];
    for (const id of ['one', 'wide']) expectDetached(editor, id, OTHER, types);
    expectDetached(editor, 'bare', undefined, types);
    // The instance inside the card is a layer of the document, so it is an outermost frame.
    expectDetached(editor, 'btn', ROWS, types);
  });

  it('so does an instance pasted detached', () => {
    const source = editorOn(document);
    ok(source, { type: 'copy', ids: ['one', 'bare'] });
    const editor = editorOf({ z: {} });
    const fragment = source.query({ type: 'clipboard' })!;
    const [one, bare] = oneStep(editor, { type: 'paste', text: fragment });
    expectDetached(editor, one!, OTHER, ['frame', 'rectangle', 'rectangle']);
    expectDetached(editor, bare!, undefined, ['frame', 'rectangle', 'rectangle']);
  });

  it('a copied instance still links after rows changed on its component or inside it', () => {
    for (const ids of [['button'], ['lab'], ['dot', 'icon', 'ico']]) {
      for (const settings of [null, OTHER]) {
        // An editor whose host draws the IDs matches by content.
        const editor = editorOn(document);
        ok(editor, { type: 'copy', ids: ['one'] });
        ok(editor, set(ids, settings));
        const [id] = oneStep(editor, { type: 'paste' });
        expect(nodeOf(editor, id!), ids.join()).toMatchObject({
          type: 'instance',
          symbol: 'button',
        });
        expect(rowsOf(editor, id!)).toEqual(OTHER);
      }
    }
  });

  it('draw and export the same with rows and without', () => {
    const plain = copy(document) as unknown as { nodes: Record<string, Record<string, unknown>> };
    for (const node of Object.values(plain.nodes)) delete node.exportSettings;
    const [withRows, without] = [editorOn(document), editorOn(plain)];
    expect(textOf(without)).not.toContain('exportSettings');
    for (const id of documentOf(without).pages[0]!.children) {
      expect(drawn(documentOf(withRows), id), id).toEqual(drawn(documentOf(without), id));
      const query = { type: 'exportScene', ids: [id] } as const;
      expect(withRows.query(query), id).toEqual(without.query(query));
    }
    for (const type of ['exportScene', 'exportSvg'] as const) {
      expect(withRows.query({ type }), type).toEqual(without.query({ type }));
      expect(without.query({ type })).not.toBeNull();
    }
  });
});

describe('V165-A03 the clipboard and the style', () => {
  it('a fragment of an older schema version refuses the key', () => {
    const source = editorOf({ r: { fills: RED, ...rows() } });
    ok(source, { type: 'copy', ids: ['r'] });
    const written = source.query({ type: 'clipboard' })!;
    const at = written.indexOf('{');
    const body = JSON.parse(written.slice(at)) as object;
    const old = written.slice(0, at) + JSON.stringify({ ...body, schemaVersion: 7 });
    const editor = editorOf({ z: {} });
    fails(
      editor,
      { type: 'paste', text: old },
      'document.invalid-field',
      '/nodes/r/exportSettings',
    );
  });

  it('a pasted style neither brings nor takes rows', () => {
    const editor = editorOf({ a: { fills: RED, ...rows() }, b: {}, c: rows(OTHER) });
    ok(editor, { type: 'copyStyle', id: 'a' });
    oneStep(editor, { type: 'pasteStyle', ids: ['b', 'c'] });
    expect((nodeOf(editor, 'b') as Extract<NodeV8, { type: 'rectangle' }>).fills).toEqual(RED);
    expect(rowsOf(editor, 'b')).toBeUndefined();
    expect(rowsOf(editor, 'c')).toEqual(OTHER);
  });
});
