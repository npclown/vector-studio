import {
  FORMAT_REVISION,
  parseDocument,
  serializeDocument,
  validateDocument,
  type DocumentV8,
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

// V-166 contract (docs/plans/viz-v166-aspect-lock-contract.md), unit U1: the format (V166-A01), the
// command `setAspectLock` (A02), and who keeps the key (A03). The handles (A05) have their own file.

const RED = solid(1, 0, 0);
const LINE = {
  ...{ width: 4, cap: 'butt', join: 'miter', miterLimit: 4, color: { r: 0, g: 0, b: 1, a: 1 } },
  dash: null,
};
const LOCK = { aspectLock: true } as const;
/** A value as a load gives it, without undefined fields. */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const docOf = (...args: Parameters<typeof build>) => copy(build(...args));
const editorOf = (...args: Parameters<typeof build>) => editorOn(docOf(...args));
/** Whether `id` is locked in ratio; a free node must not have the key at all. */
const locked = (editor: Editor, id: string): boolean => {
  const node = nodeOf(editor, id);
  if (Object.hasOwn(node, 'aspectLock')) expect(node.aspectLock).toBe(true);
  return Object.hasOwn(node, 'aspectLock');
};
const childrenOf = (editor: Editor, id: string): readonly string[] => {
  const node = nodeOf(editor, id);
  return 'children' in node ? node.children : [];
};
const set = (ids: unknown, lock: unknown) =>
  ({ type: 'setAspectLock', ids, lock }) as unknown as Command;

describe('V166-A01 the key `aspectLock`', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-166 aspect lock')!;
  const all = docOf({
    r: { locked: true, exportSettings: [{ format: 'png' }], ...LOCK },
    l: { type: 'line', points: [0, 0, 1, 1], startArrow: 'none', endArrow: 'none', ...LOCK },
    t: text([run('ab')], { flipX: true, ...LOCK }),
    g: { type: 'group', children: { x: {} }, ...LOCK },
    f: { type: 'frame', children: {}, ...LOCK },
    c: symbol({ y: {} }, LOCK),
    i: instance('c', { flipY: true, ...LOCK }),
    b: { type: 'boolean', op: 'union', blendMode: 'normal', children: { p: {}, q: {} }, ...LOCK },
  });
  for (const id of ['l']) delete (all.nodes[id] as unknown as Record<string, unknown>).fills;

  it('is written after `locked` and before the flips, on every kind of layer', () => {
    const read = validateDocument(all);
    if (!read.ok) throw new Error(`${read.code} ${read.path}`);
    const written = serializeDocument(read.document);
    const { nodes } = JSON.parse(written) as DocumentV8;
    for (const id of ['r', 'l', 't', 'g', 'f', 'c', 'i', 'b']) {
      expect(nodes[id]!.aspectLock, id).toBe(true);
    }
    const around = (id: string) => {
      const keys = Object.keys(nodes[id]!);
      const index = keys.indexOf('aspectLock');
      return [keys[index - 1], keys[index + 1]];
    };
    expect(around('r')).toEqual(['locked', 'exportSettings']);
    expect(around('t')[1]).toBe('flipX');
    expect(around('i')[1]).toBe('flipY');
    const again = parseDocument(written);
    expect(again.ok && again.document).toEqual(read.document);
    expect(again.ok && serializeDocument(again.document)).toBe(written);
  });

  it('drops `false`, and refuses every other value at its place', () => {
    const parsed = (value: unknown) => validateDocument(docOf({ r: { aspectLock: value } }));
    const free = parsed(false);
    expect(free.ok && free.document.nodes.r).not.toHaveProperty('aspectLock');
    expect(free.ok && serializeDocument(free.document)).toBe(serializeDocument(docOf({ r: {} })));
    for (const value of [1, 0, null, 'true', {}, []]) {
      expect(parsed(value), JSON.stringify(value)).toMatchObject({
        ...{ ok: false, code: 'document.invalid-field', path: '/nodes/r/aspectLock' },
      });
    }
  });

  it('is an unknown key of an older schema version', () => {
    const { nodes, pages } = docOf({ r: LOCK });
    const { fills, blendMode, ...rest } = nodes.r as unknown as Record<string, unknown>;
    void [fills, blendMode];
    const old = (node: object) =>
      JSON.stringify({
        ...{ schemaVersion: 7, id: 'old', pages },
        nodes: { r: { ...node, fill: null } },
      });
    expect(parseDocument(old(rest))).toMatchObject({
      ...{ ok: false, code: 'document.invalid-field', path: '/nodes/r/aspectLock' },
    });
    const { aspectLock: _lock, ...plain } = rest;
    void _lock;
    expect(parseDocument(old(plain)).ok).toBe(true);
  });

  it('raises the format revision, and only where a layer is locked in ratio', () => {
    expect(rule.revision).toBe(21);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
    const document = docOf({ f: { type: 'frame', children: { r: LOCK } } });
    const written = serializeDocument(document);
    expect(JSON.parse(written)).toMatchObject({ formatRevision: 21 });
    const before = REVISION_RULES.filter(({ revision }) => revision < rule.revision);
    expect(requiredRevision(document, before)).toBe(1);
    expect(serializeDocument(docOf({ r: {} }))).not.toContain('formatRevision');
    // A document without the key keeps the stamp it had.
    const rows = docOf({ r: { exportSettings: [{ format: 'png' }] } });
    expect(JSON.parse(serializeDocument(rows))).toMatchObject({ formatRevision: 20 });
    expect(parseDocumentAt(written, rule.revision - 1)).toMatchObject({
      ...{ ok: false, code: 'document.newer-version' },
    });
    const newer = JSON.stringify({ ...document, formatRevision: FORMAT_REVISION + 1 });
    expect(parseDocument(newer)).toMatchObject({ ok: false, code: 'document.newer-version' });
    for (const name of ['three-levels.json', 'styled-levels.json']) {
      const bytes = fixtureText(name);
      const read = parseDocument(bytes);
      expect(read.ok && serializeDocument(read.document), name).toBe(bytes);
    }
  });
});

describe('V166-A02 setAspectLock', () => {
  const page = () =>
    editorOf(
      { r: {}, s: LOCK, f: { type: 'frame', children: { x: { locked: true } } } },
      { away: {} },
    );

  it('locks and frees layers at any depth in one step, and changes nothing else', () => {
    const editor = page();
    const before = documentOf(editor);
    ok(editor, { type: 'setSelection', ids: ['f'] });
    // `s` is locked already, and `x` has the layer lock.
    expect(oneStep(editor, set(['r', 's', 'x'], true))).toEqual([]);
    for (const id of ['r', 's', 'x']) {
      expect(nodeOf(editor, id), id).toEqual({ ...before.nodes[id], aspectLock: true });
    }
    expect(locked(editor, 'f')).toBe(false);
    expect(editor.getSnapshot().selection).toEqual(['f']);
    const read = parseDocument(textOf(editor));
    expect(read.ok && read.document).toEqual(documentOf(editor));
    oneStep(editor, set(['r', 's', 'x', 'f'], false));
    for (const id of ['r', 's', 'x', 'f']) expect(locked(editor, id), id).toBe(false);
    expect(textOf(editor)).not.toContain('formatRevision');
  });

  it('is no step where every layer has that state', () => {
    const editor = page();
    const before = documentOf(editor);
    const depth = editor.getSnapshot().history.undoDepth;
    expect(ok(editor, set(['s'], true))).toEqual([]);
    expect(ok(editor, set(['r', 'f'], false))).toEqual([]);
    expect(documentOf(editor)).toBe(before);
    expect(editor.getSnapshot().history.undoDepth).toBe(depth);
  });

  it('refuses a lock that is no boolean and what is no layer of the page', () => {
    const editor = page();
    const before = documentOf(editor);
    for (const lock of [undefined, null, 1, 'true']) {
      fails(editor, set(['r', 's'], lock), 'editor.invalid-command', '/lock');
    }
    for (const ids of [[], 'r', ['r', 3], undefined]) {
      fails(editor, set(ids, true), 'editor.invalid-command', '/ids');
    }
    for (const ids of [['r', 'nope'], ['away'], ['page-1']]) {
      expect(editor.execute(set(ids, true))).toEqual({ ok: false, code: 'editor.unknown-node' });
    }
    expect(documentOf(editor)).toBe(before);
  });

  it('asks a custom node’s extension about the changed node', () => {
    let accepts = true;
    const { nodeTypes } = starExtension;
    const type = { ...nodeTypes![0]!, validate: () => accepts };
    const editor = createEditor({ extensions: [{ id: 'ext.star', nodeTypes: [type] }] });
    const create = { type: 'createCustomNode', customType: 'ext.star' } as const;
    const [k] = ok(editor, { ...create, frame: box(0, 0, 20, 20) }) as [string];
    const [r] = ok(editor, { type: 'createRectangle', frame: box(0, 0, 9, 9) }) as [string];
    oneStep(editor, set([k], true));
    expect(locked(editor, k)).toBe(true);
    accepts = false;
    fails(editor, set([r, k], false), 'document.invalid-custom-data', `/nodes/${k}/data`);
  });

  it('is the only command that sets the key', () => {
    const editor = page();
    const props = { aspectLock: true } as unknown as { name: string };
    const before = documentOf(editor);
    expect(editor.execute({ type: 'setNodeProps', id: 'r', props })).toMatchObject({ ok: false });
    expect(documentOf(editor)).toBe(before);
  });
});

describe('V166-A03 a layer that keeps its ID keeps its lock', () => {
  const shape = { frame: box(0, 0, 20, 20), fills: RED, ...LOCK };
  const TRIANGLE = {
    ...{ verbs: ['move', 'line', 'line', 'close'], points: [0, 0, 1, 0, 1, 1] },
    fillRule: 'nonzero',
  };
  const document = docOf({
    r: { ...shape, type: 'path', path: TRIANGLE },
    k: shape,
    e: { ...shape, type: 'ellipse' },
    f: { type: 'frame', children: { x: {} }, ...LOCK },
    g: { type: 'group', children: { y: {} } },
    w: {
      ...{ type: 'frame', children: { v: {}, u: {} }, ...LOCK },
      autoLayout: {
        ...{ direction: 'horizontal', gap: 0, padding: [0, 0, 0, 0] },
        ...{ primaryAlign: 'start', counterAlign: 'start' },
      },
    },
    b: {
      ...{ type: 'boolean', op: 'union', frame: box(0, 0, 30, 20), fills: RED, ...LOCK },
      blendMode: 'normal',
      children: { p: shape, q: { ...shape, frame: box(10, 0, 20, 20) } },
    },
    c: symbol({ d: {} }),
    c2: symbol({ d2: {} }, { frame: box(50, 0, 25, 10) }),
    i: instance('c', LOCK),
  });
  const cases: readonly (readonly [string, Command])[] = [
    ['r', { type: 'setFrames', frames: [{ id: 'r', frame: box(5, 5, 40, 90), rotation: 10 }] }],
    ['r', { type: 'scaleNodes', ids: ['r'], factor: 2 }],
    ['r', { type: 'flipNodes', ids: ['r'], axis: 'horizontal' }],
    ['k', { type: 'convertToPath', id: 'k' }],
    ['e', { type: 'convertToPath', id: 'e' }],
    ['r', { type: 'moveNodes', ids: ['r'], parent: 'g', index: 0 }],
    ['r', { type: 'setLayerState', ids: ['r'], locked: true, visible: false }],
    ['b', { type: 'flattenNodes', ids: ['b'] }],
    ['f', { type: 'createSymbol', ids: ['f'] }],
    ['f', { type: 'addAutoLayout', ids: ['f'] }],
    ['w', { type: 'setLayout', ids: ['w'], autoLayout: { direction: 'horizontal', gap: 4 } }],
    ['f', { type: 'fitFrames', ids: ['f'] }],
    ['i', { type: 'swapInstance', id: 'i', symbol: 'c2' }],
    ['i', { type: 'detachInstances', ids: ['i'] }],
  ];
  it.each(cases.map(([id, command]) => [command.type, id, command] as const))(
    '%s of %s',
    (_type, id, command) => {
      const editor = editorOn(
        // `fitFrames` needs a frame that does not fit yet.
        command.type === 'fitFrames'
          ? {
              ...document,
              nodes: { ...document.nodes, f: { ...document.nodes.f, frame: box(0, 0, 50, 60) } },
            }
          : document,
      );
      oneStep(editor, command);
      expect(locked(editor, id)).toBe(true);
    },
  );
});

describe('V166-A03 a copy of one layer has its lock', () => {
  const page = () =>
    editorOf({
      f: { type: 'frame', children: { x: LOCK, y: {} }, ...LOCK },
      r: {},
      z: {},
    });
  /** The copy of `f`, and the copies of its two children. */
  const holds = (editor: Editor, id: string) => {
    expect([id, ...childrenOf(editor, id)].map((each) => locked(editor, each))).toEqual([
      ...[true, true, false],
    ]);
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

  it('from pasteReplace, the lock of the pasted layer', () => {
    const editor = page();
    ok(editor, { type: 'copy', ids: ['f'] });
    holds(editor, oneStep(editor, { type: 'pasteReplace', ids: ['r'] })[0]!);
    ok(editor, { type: 'copy', ids: ['z'] });
    const [plain] = oneStep(editor, { type: 'pasteReplace', ids: ['f'] });
    expect(locked(editor, plain!)).toBe(false);
  });

  it('from duplicatePage', () => {
    const editor = page();
    oneStep(editor, { type: 'duplicatePage', id: 'page-1' });
    const added = documentOf(editor).pages.find(({ id }) => id !== 'page-1')!;
    holds(editor, added.children[0]!);
  });
});

describe('V166-A03 outlineStrokes', () => {
  const outlined = (more: object) => {
    const editor = editorOf({
      r: { frame: box(0, 0, 40, 40), stroke: LINE, ...LOCK, ...more },
    });
    const [id] = oneStep(editor, { type: 'outlineStrokes', ids: ['r'] });
    return { editor, id: id! };
  };

  it('gives it to the one path in the place of the layer (V75-O4)', () => {
    const { editor, id } = outlined({});
    expect(nodeOf(editor, id).type).toBe('path');
    expect(locked(editor, id)).toBe(true);
    const free = outlined({ aspectLock: false });
    expect(locked(free.editor, free.id)).toBe(false);
  });

  const two = { moreStrokes: [{ ...LINE, width: 2 }] };
  it.each([
    ['a filled shape (V75-O5)', { fills: RED }, ['rectangle', 'path']],
    ['several strokes (V86-E5)', two, ['path', 'path']],
    [
      'several strokes of a filled shape (V86-E5)',
      { fills: RED, ...two },
      ['rectangle', 'path', 'path'],
    ],
  ])('gives it to the group of %s; the shape keeps its own, the paths have none', (...row) => {
    const [, more, types] = row;
    const { editor, id } = outlined(more);
    expect(nodeOf(editor, id).type).toBe('group');
    expect(locked(editor, id)).toBe(true);
    const inside = childrenOf(editor, id);
    expect(inside.map((child) => nodeOf(editor, child).type)).toEqual(types);
    for (const child of inside) {
      expect(locked(editor, child), child).toBe(nodeOf(editor, child).type === 'rectangle');
    }
    const free = outlined({ ...more, aspectLock: false });
    for (const each of [free.id, ...childrenOf(free.editor, free.id)]) {
      expect(locked(free.editor, each)).toBe(false);
    }
  });
});

describe('V166-A03 a layer made around or from others starts free', () => {
  const page = () =>
    editorOf({
      m: {
        ...{ type: 'path', fills: RED, ...LOCK },
        path: {
          verbs: ['move', 'line', 'line', 'close'],
          points: [0, 0, 1, 0, 1, 1],
          fillRule: 'nonzero',
        },
      },
      a: { fills: RED, ...LOCK },
      b: { fills: RED, frame: box(5, 0, 10, 10), ...LOCK },
      c: symbol({ d: LOCK }, LOCK),
      c2: symbol({ d2: {} }, { frame: box(50, 0, 10, 10), ...LOCK }),
    });
  it.each<[string, Command, string]>([
    ['groupNodes', { type: 'groupNodes', ids: ['a', 'b'], kind: 'group' }, 'a'],
    ['groupNodes to a frame', { type: 'groupNodes', ids: ['a', 'b'], kind: 'frame' }, 'a'],
    ['groupNodes to a mask', { type: 'groupNodes', ids: ['m', 'a'], kind: 'maskGroup' }, 'a'],
    ['createSymbol', { type: 'createSymbol', ids: ['a', 'b'] }, 'a'],
    ['booleanNodes', { type: 'booleanNodes', ids: ['a', 'b'], op: 'union' }, 'a'],
    ['addAutoLayout', { type: 'addAutoLayout', ids: ['a', 'b'] }, 'a'],
    ['combineAsVariants', { type: 'combineAsVariants', ids: ['c', 'c2'] }, 'c'],
    ['createFrame', { type: 'createFrame', frame: box(0, 0, 9, 9) }, 'a'],
  ])('%s', (_name, command, inner) => {
    const editor = page();
    const [id] = oneStep(editor, command);
    expect(['a', 'b', 'c', 'c2']).not.toContain(id);
    expect(locked(editor, id!)).toBe(false);
    expect(locked(editor, inner)).toBe(true);
  });

  it('a rectangle drawn with the rectangle tool', () => {
    const editor = page();
    const known = new Set(Object.keys(documentOf(editor).nodes));
    const modifiers = { shift: true, alt: false, meta: false, ctrl: false };
    ok(editor, { type: 'setTool', tool: 'rectangle' });
    for (const [kind, x] of [
      ['pointerdown', 200],
      ['pointermove', 240],
      ['pointerup', 240],
    ] as const) {
      ok(editor, { type: 'input', event: { kind, point: { x, y: x }, modifiers } });
    }
    const made = Object.keys(documentOf(editor).nodes).filter((id) => !known.has(id));
    expect(made).toHaveLength(1);
    expect(locked(editor, made[0]!)).toBe(false);
  });
});

describe('V166-A03 instances', () => {
  it('a new instance takes the lock its component has at that moment, once', () => {
    const editor = editorOf({
      c: symbol({ d: {} }, LOCK),
      free: symbol({ e: LOCK }, { frame: box(50, 0, 10, 10) }),
    });
    const made = (of: string) => ok(editor, { type: 'createInstance', symbol: of })[0]!;
    const [one, two] = [made('c'), made('free')];
    expect([one, two].map((id) => locked(editor, id))).toEqual([true, false]);
    ok(editor, set(['c'], false));
    ok(editor, set(['free'], true));
    expect([one, two].map((id) => locked(editor, id))).toEqual([true, false]);
    expect([made('c'), made('free')].map((id) => locked(editor, id))).toEqual([false, true]);
  });

  /** A set of a small and a large variant. */
  const variants = (set: object, small: object, large: object) =>
    docOf({
      s: {
        type: 'symbolSet',
        frame: box(0, 0, 100, 100),
        ...set,
        children: {
          sm: symbol({ a: {} }, { variant: { Size: 'S' }, ...small }),
          lg: symbol({ b: {} }, { variant: { Size: 'L' }, frame: box(20, 0, 40, 15), ...large }),
        },
      },
    });

  it('of a set, the lock of the default variant and not the set’s own', () => {
    for (const [document, expected] of [
      [variants({}, LOCK, {}), true],
      [variants(LOCK, {}, LOCK), false],
    ] as const) {
      const editor = editorOn(document);
      const [id] = oneStep(editor, { type: 'createInstance', symbol: 's' });
      expect(locked(editor, id!)).toBe(expected);
    }
  });

  it('keeps its own through a change of variant and a swap that give it another size', () => {
    for (const lock of [true, false]) {
      const editor = editorOn(variants({}, { aspectLock: lock }, { aspectLock: !lock }));
      const [id] = ok(editor, { type: 'createInstance', symbol: 's' }) as [string];
      const { width, height } = nodeOf(editor, id).frame;
      expect([width, height]).toEqual([10, 10]);
      oneStep(editor, { type: 'setInstanceVariant', id, values: { Size: 'L' } });
      expect(nodeOf(editor, id)).toMatchObject({ symbol: 'lg', frame: { width: 40, height: 15 } });
      expect(locked(editor, id)).toBe(lock);
      oneStep(editor, { type: 'swapInstance', id, symbol: 'sm' });
      expect(nodeOf(editor, id)).toMatchObject({ symbol: 'sm', frame: { width: 10 } });
      expect(locked(editor, id)).toBe(lock);
    }
  });

  /** A button with a locked icon instance and a locked label, in a card, and instances. */
  const document = docOf({
    icon: symbol({ dot: { fills: RED, ...LOCK }, ring: {} }),
    button: symbol(
      { ico: instance('icon', LOCK), lab: { ...LOCK } },
      { frame: box(20, 0, 30, 30) },
    ),
    one: instance('button', { frame: box(0, 60, 30, 30), ...LOCK }),
    bare: instance('button', { frame: box(0, 120, 30, 30) }),
  });
  /** The locks of `id` and everything in it, in tree order. */
  const locks = (editor: Editor, id: string): (readonly [string, boolean])[] => [
    [nodeOf(editor, id).type, locked(editor, id)],
    ...childrenOf(editor, id).flatMap((child) => locks(editor, child)),
  ];

  it('a detach keeps the instance’s on the frame and each inner layer’s on its copy', () => {
    const editor = editorOn(document);
    oneStep(editor, { type: 'detachInstances', ids: ['one', 'bare'] });
    for (const [id, own] of [
      ['one', true],
      ['bare', false],
    ] as const) {
      expect(locks(editor, id), id).toEqual([
        ['frame', own],
        ['instance', true],
        ['rectangle', true],
      ]);
    }
  });

  it('a nested instance detached in turn gives its frame its own', () => {
    const inTurn = [
      ['frame', true],
      ['rectangle', true],
      ['rectangle', false],
      ['rectangle', true],
    ];
    const editor = editorOn(document);
    oneStep(editor, { type: 'deleteNodes', ids: ['icon', 'button'] });
    expect(locks(editor, 'one')).toEqual([['frame', true], ...inTurn]);
    expect(locks(editor, 'bare')).toEqual([['frame', false], ...inTurn]);
    // And so does a paste where the components are not.
    const source = editorOn(document);
    ok(source, { type: 'copy', ids: ['one', 'bare'] });
    const target = editorOf({ z: {} });
    const fragment = source.query({ type: 'clipboard' })!;
    const [one, bare] = oneStep(target, { type: 'paste', text: fragment });
    expect(locks(target, one!)).toEqual([['frame', true], ...inTurn]);
    expect(locks(target, bare!)).toEqual([['frame', false], ...inTurn]);
  });

  it('a copied instance still links after a lock changed on its component or inside it', () => {
    for (const ids of [['button'], ['lab'], ['dot', 'icon', 'ico', 'ring']]) {
      for (const lock of [true, false]) {
        // An editor whose host draws the IDs matches by content.
        const editor = editorOn(document);
        ok(editor, { type: 'copy', ids: ['one'] });
        ok(editor, set(ids, lock));
        const [id] = oneStep(editor, { type: 'paste' });
        expect(nodeOf(editor, id!), ids.join()).toMatchObject({
          ...{ type: 'instance', symbol: 'button', aspectLock: true },
        });
      }
    }
    // The match still compares: a changed colour detaches.
    const editor = editorOn(document);
    ok(editor, { type: 'copy', ids: ['one'] });
    ok(editor, { type: 'setStyle', ids: ['lab'], style: { fill: { r: 0, g: 1, b: 0, a: 1 } } });
    const [id] = oneStep(editor, { type: 'paste' });
    expect(nodeOf(editor, id!).type).toBe('frame');
  });

  it('draw and export the same with locks and without', () => {
    const plain = copy(document) as unknown as { nodes: Record<string, Record<string, unknown>> };
    for (const node of Object.values(plain.nodes)) delete node.aspectLock;
    const [withLocks, without] = [editorOn(document), editorOn(plain)];
    expect(textOf(without)).not.toContain('aspectLock');
    for (const id of documentOf(without).pages[0]!.children) {
      expect(drawn(documentOf(withLocks), id), id).toEqual(drawn(documentOf(without), id));
    }
    for (const type of ['exportScene', 'exportSvg'] as const) {
      expect(without.query({ type })).not.toBeNull();
      expect(withLocks.query({ type }), type).toEqual(without.query({ type }));
    }
  });
});

describe('V166-A03 the clipboard and the style', () => {
  it('a fragment of an older schema version refuses the key', () => {
    const source = editorOf({ r: { fills: RED, ...LOCK } });
    ok(source, { type: 'copy', ids: ['r'] });
    const written = source.query({ type: 'clipboard' })!;
    const at = written.indexOf('{');
    const body = JSON.parse(written.slice(at)) as object;
    const old = written.slice(0, at) + JSON.stringify({ ...body, schemaVersion: 7 });
    const paste = { type: 'paste', text: old } as const;
    fails(editorOf({ z: {} }), paste, 'document.invalid-field', '/nodes/r/aspectLock');
  });

  it('a pasted style neither brings nor takes the lock', () => {
    const editor = editorOf({ a: { fills: RED, ...LOCK }, b: {}, c: LOCK, d: { fills: RED } });
    ok(editor, { type: 'copyStyle', id: 'a' });
    oneStep(editor, { type: 'pasteStyle', ids: ['b'] });
    expect(nodeOf(editor, 'b')).toMatchObject({ fills: RED });
    expect(locked(editor, 'b')).toBe(false);
    ok(editor, { type: 'copyStyle', id: 'd' });
    oneStep(editor, { type: 'pasteStyle', ids: ['c'] });
    expect(locked(editor, 'c')).toBe(true);
  });
});
