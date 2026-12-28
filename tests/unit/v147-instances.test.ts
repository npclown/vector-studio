import {
  overridePath,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeV8,
} from '@vector-studio/model';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentCommand } from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { hitsAt } from '../../packages/editor-core/src/hit-test.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import {
  autoLayout,
  box,
  frame,
  rect,
  sizing,
  text,
  type Loose,
} from '../support/v78-layout-documents.js';
import {
  arrivingFont,
  freshCache,
  settled,
  fresh,
  stageOf,
  type Stage,
} from '../support/v147-instances.js';
import {
  bound,
  boxOf,
  comfy,
  doc,
  editorOf,
  instance,
  nodeOf,
  numberOf,
  once,
  ok,
  raw,
  refsOf,
  run,
  sizeOf,
  symbol,
  valid,
  variables,
} from '../support/v147-numbers.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U3: V147-A07 (what
// an instance shows and how large it is) and V147-A08 (the cache and the canvas follow every
// change). `settled` compares every instance with the oracle of X1 and the editor's cache and scene
// with fresh ones; the fake layouter gives a character half its size and a line its size.

const page = 'p1';
const noCustom = () => null;
const hug = { layoutSizing: sizing('hug', 'hug') };
const typed = (id: string, type: string, compact: unknown, inComfy: unknown) => ({
  ...numberOf(id, compact, inComfy),
  type,
});
const TABLES = variables([
  numberOf('space', 4, 16),
  numberOf('side', 40, 80),
  numberOf('type', 10, 20),
  typed('label', 'string', 'ab', 'abcdef'),
  typed('shown', 'boolean', true, false),
]);

const words = (id: string, parent: string, at: ReturnType<typeof box>, extra: object = {}) => ({
  ...text(id, parent, at, 'ab'),
  runs: [{ text: 'ab', family: 'Inter', size: 10, color: { r: 0, g: 0, b: 0, a: 1 } }],
  ...extra,
});

/**
 * A button that hugs: an icon shown in Compact, a label and a bar. In Compact it is 74 by 14
 * (4 + 10 + 4 + 10 + 4 + 40 + 2), in Comfortable 174 by 24 (16 + 60 + 16 + 80 + 2).
 */
const button = (extra: object = {}): Loose[] => [
  symbol('btn', box(0, 0, 74, 14), ['icon', 'word', 'bar'], {
    autoLayout: autoLayout({ gap: 4, padding: [2, 2, 2, 4] }),
    ...hug,
    ...bound({ gap: 'space', paddingLeft: 'space' }),
    ...extra,
  }),
  rect('icon', 'btn', box(4, 2, 10, 10), bound({ visible: 'shown' })),
  words('word', 'btn', box(18, 2, 10, 10), bound({ fontSize: 'type', characters: 'label' })),
  rect('bar', 'btn', box(32, 2, 40, 10), bound({ width: 'side' })),
];
const small = { icon: [4, 2, 10, 10], word: [18, 2, 10, 10], bar: [32, 2, 40, 10] };
const large = { word: [16, 2, 60, 20], bar: [92, 2, 80, 10] };

const mode = (ids: string[], to: string | null): DocumentCommand => ({
  type: 'setNodeVariableMode',
  ids,
  mode: to,
});
const values = (id: string, to: object): DocumentCommand =>
  ({ type: 'updateVariable', id, values: to }) as DocumentCommand;

const at = (document: DocumentV8, id: string, path: readonly string[], cache = freshCache()) => {
  const result = cache.expand(document, id);
  if (result?.ok !== true) throw new Error(`no expansion of ${id}`);
  let { expansion } = result;
  for (const key of path) expansion = expansion.nested.get(key)!;
  return expansion;
};
/** The layer `key`, a path for a nested one, as instance `id` shows it. */
const layer = ({ editor }: Stage, id: string, ...path: string[]): NodeV8 =>
  at(doc(editor), id, path.slice(0, -1)).nodes.get(path.at(-1)!)!;
const boxIn = (stage: Stage, id: string, ...path: string[]) => {
  const { x, y, width, height } = layer(stage, id, ...path).frame;
  return [x, y, width, height];
};
const boxes = (stage: Stage, id: string, keys: readonly string[], ...path: string[]) =>
  Object.fromEntries(keys.map((key) => [key, boxIn(stage, id, ...path, key)]));
const said = (stage: Stage, id: string, ...path: string[]) => {
  const node = layer(stage, id, ...path);
  return node.type === 'text' ? node.runs.map((run) => [run.text, run.size]) : null;
};

/** One undo step, after which, and after its undo and redo, everything is `settled`. */
function step(
  stage: Stage,
  command: unknown,
  hold: (stage: Stage, what: string) => void = settled,
) {
  const { editor } = stage;
  const { type } = command as DocumentCommand;
  const ids = once(editor, () => ok(editor, command));
  hold(stage, type);
  ok(editor, { type: 'undo' });
  hold(stage, `undo of ${type}`);
  ok(editor, { type: 'redo' });
  hold(stage, `redo of ${type}`);
  return ids;
}

const relabel = (id: string, node: string, value: string, size: number, more: object = {}) => ({
  type: 'setInstanceText',
  id,
  node,
  runs: [{ text: value, family: 'Inter', size, color: { r: 0, g: 0, b: 0, a: 1 }, ...more }],
});

describe('V147-A07 a button in the mode of its place (X1, X2)', () => {
  const nodes = [
    ...button(),
    symbol('card', box(0, 100, 200, 50), ['inner'], comfy),
    instance('inner', 'card', 'btn', box(5, 5, 174, 24), hug),
    symbol('sheet', box(0, 200, 300, 100), ['sub'], {}),
    symbol('mid', box(400, 200, 300, 100), ['deep'], {}),
    instance('sub', 'sheet', 'mid', box(0, 0, 300, 100)),
    instance('deep', 'mid', 'btn', box(10, 10, 74, 14), hug),
    instance('stored', 'p1', 'btn', box(0, 400, 74, 14), hug),
    instance('own', 'p1', 'btn', box(0, 450, 174, 24), { ...hug, ...comfy }),
    instance('keyed', 'p1', 'card', box(0, 500, 200, 50)),
    frame('f', 'p1', box(500, 0, 400, 400), ['hugs', 'fixed', 'pulled', 'far'], comfy),
    instance('hugs', 'f', 'btn', box(0, 0, 174, 24), hug),
    instance('fixed', 'f', 'btn', box(0, 50, 74, 14)),
    instance('pulled', 'f', 'btn', box(0, 100, 300, 40)),
    instance('far', 'f', 'sheet', box(0, 200, 300, 100)),
  ];
  const stage = () => stageOf(nodes, TABLES);

  it('shows the values of the place, its own key and the key of the component around it', () => {
    const it = stage();
    settled(it, 'load');
    const keys = ['icon', 'word', 'bar'];
    expect(boxes(it, 'stored', keys)).toEqual(small);
    expect([layer(it, 'stored', 'icon').visible, said(it, 'stored', 'word')]).toEqual([
      true,
      [['ab', 10]],
    ]);
    for (const id of ['own', 'hugs', 'fixed', 'pulled']) {
      expect(boxes(it, id, ['word', 'bar']), id).toEqual(large);
      expect([layer(it, id, 'icon').visible, said(it, id, 'word')], id).toEqual([
        false,
        [['abcdef', 20]],
      ]);
    }
    for (const [id, ...path] of [
      ['keyed', 'inner'],
      ['far', 'sub', 'deep'],
    ] as const) {
      expect(boxes(it, id, ['word', 'bar'], ...path), id).toEqual(large);
    }
    // The nested instance that hugs has the size of what it shows there.
    expect(boxIn(it, 'far', 'sub', 'deep')).toEqual([10, 10, 174, 24]);
  });

  it('keeps the size of an instance that hugs, and of no other', () => {
    const it = stage();
    const sizes = () =>
      ['stored', 'own', 'hugs', 'fixed', 'pulled'].map((id) => sizeOf(it.editor, id));
    const now = [
      [74, 14],
      [174, 24],
      [174, 24],
      [74, 14],
      [300, 40],
    ];
    expect(sizes()).toEqual(now);
    step(it, mode(['f'], null));
    expect(sizes()).toEqual([now[0], now[1], now[0], now[3], now[4]]);
    step(it, mode(['f'], 'comfy'));
    expect(sizes()).toEqual(now);
    step(it, { type: 'setVariableMode', id: 'comfy' });
    expect(sizes()).toEqual([now[1], now[1], now[1], now[3], now[4]]);
  });

  it('a value of a mode that the component does not store resizes what shows it', () => {
    const it = stage();
    const stored = doc(it.editor).nodes.btn;
    step(it, values('side', { comfy: 100 }));
    expect(doc(it.editor).nodes.btn).toEqual(stored);
    expect(['stored', 'own', 'hugs'].map((id) => sizeOf(it.editor, id)[0])).toEqual([74, 194, 194]);
    step(it, values('label', { comfy: 'abcd' }));
    expect(['stored', 'own', 'hugs'].map((id) => sizeOf(it.editor, id)[0])).toEqual([74, 174, 174]);
    step(it, values('shown', { comfy: true }));
    expect(['stored', 'own', 'hugs'].map((id) => sizeOf(it.editor, id)[0])).toEqual([74, 200, 200]);
    // Through an alias, and with the removed mode everything is Compact.
    step(it, values('side', { comfy: { alias: 'space' } }));
    expect(sizeOf(it.editor, 'own')[0]).toBe(116);
    step(it, { type: 'removeVariableMode', id: 'comfy' });
    expect(['stored', 'own', 'hugs'].map((id) => sizeOf(it.editor, id)[0])).toEqual([74, 74, 74]);
  });

  it.each([
    ['gap', { type: 'setLayout', ids: ['btn'], autoLayout: { gap: 9 } }, 'btn', 167, 84],
    [
      'the font size',
      { type: 'setTextStyle', id: 'word', start: 0, end: 2, style: { size: 30 } },
      'word',
      204,
      94,
    ],
    ['the words', { type: 'setText', id: 'word', start: 2, end: 2, text: 'c' }, 'word', 144, 79],
    [
      'the visibility',
      { type: 'setNodeProps', id: 'icon', props: { visible: false } },
      'icon',
      174,
      60,
    ],
  ])(
    'a direct edit of %s in the component is what each instance then shows',
    (_, command, id, wide, narrow) => {
      const it = stage();
      const refs = refsOf(it.editor, id);
      step(it, command);
      expect(refsOf(it.editor, id).length).toBe(refs.length - 1);
      expect(['stored', 'own', 'hugs'].map((key) => sizeOf(it.editor, key)[0])).toEqual([
        narrow,
        wide,
        wide,
      ]);
      // The rest still follows the place.
      expect(boxIn(it, 'hugs', 'bar')[2]).toBe(80);
    },
  );

  it('its own key resizes an instance whose component has a key, where the place has that mode', () => {
    const it = stageOf(
      [
        ...button({ variableMode: 'compact' }),
        frame('row', 'p1', box(500, 0, 400, 400), ['i', 'next'], {
          ...comfy,
          autoLayout: autoLayout({ gap: 6 }),
        }),
        instance('i', 'row', 'btn', box(0, 0, 74, 14), hug),
        rect('next', 'row', box(80, 0, 10, 10)),
      ],
      TABLES,
    );
    settled(it, 'load');
    const now = () => [...sizeOf(it.editor, 'i'), boxOf(it.editor, 'next')[0]];
    step(it, mode(['i'], 'comfy'));
    expect(now()).toEqual([174, 24, 180]);
    step(it, mode(['i'], null));
    expect(now()).toEqual([74, 14, 80]);
    const { gesture } = internalsOf(it.editor);
    gesture.begin();
    expect(gesture.update(mode(['btn'], null)).ok).toBe(true);
    fresh(it, 'update');
    expect(now()).toEqual([174, 24, 180]);
    gesture.commit();
    settled(it, 'commit');
    expect(now()).toEqual([174, 24, 180]);
  });

  it('a direct edit of the font size measures changed words as they then show', () => {
    const it = stage();
    step(it, relabel('hugs', 'word', 'Own', 10));
    expect([said(it, 'hugs', 'word'), sizeOf(it.editor, 'hugs')]).toEqual([
      [['Own', 20]],
      [144, 24],
    ]);
    step(it, { type: 'setTextStyle', id: 'word', start: 0, end: 2, style: { size: 30 } });
    expect([said(it, 'hugs', 'word'), sizeOf(it.editor, 'hugs')]).toEqual([
      [['Own', 10]],
      [129, 14],
    ]);
  });

  it('changed words two levels down follow, are carried along and go when typed back', () => {
    const it = stage();
    const key = overridePath(['sub', 'deep', 'word']);
    const shown = () => [
      said(it, 'far', 'sub', 'deep', 'word'),
      boxIn(it, 'far', 'sub', 'deep').slice(2),
    ];
    // The oracle holds no key that is a path.
    step(it, relabel('far', key, 'Own', 10), fresh);
    expect(shown()).toEqual([[['Own', 20]], [144, 24]]);
    step(it, values('type', { compact: 12, comfy: 30 }), fresh);
    expect(shown()).toEqual([[['Own', 30]], [159, 34]]);
    step(it, mode(['f'], null), fresh);
    expect(said(it, 'far', 'sub', 'deep', 'word')).toEqual([['Own', 12]]);
    step(it, mode(['f'], 'comfy'), fresh);
    step(it, relabel('far', key, 'abcdef', 30), fresh);
    expect(nodeOf(it.editor, 'far')).toMatchObject({ textOverrides: {} });
  });

  it('without a text layouter an instance that hugs refuses a mode, and a fixed one takes it', () => {
    const editorWith = (inner: Loose[], id: string, size: ReturnType<typeof box>, more: object) =>
      editorOf(
        [
          ...button(),
          ...inner,
          frame('f', 'p1', box(500, 0, 400, 400), ['i'], {}),
          instance('i', 'f', id, size, more),
        ],
        TABLES,
        { measured: false },
      );
    const refused = { ok: false, code: 'editor.no-text-layout' };
    const at74 = box(0, 0, 74, 14);
    expect(run(editorWith([], 'btn', at74, hug), mode(['f'], 'comfy'))).toEqual(refused);
    expect(run(editorWith([], 'btn', at74, {}), mode(['f'], 'comfy')).ok).toBe(true);
    const outer = [
      symbol('o', box(0, 100, 74, 14), ['n'], { autoLayout: autoLayout({ gap: 0 }), ...hug }),
      instance('n', 'o', 'btn', at74, hug),
    ];
    expect(run(editorWith(outer, 'o', at74, hug), mode(['f'], 'comfy'))).toEqual(refused);
  });

  it('a gesture measures the instances whose place mode it changed, and no others', () => {
    const it = stage();
    const { gesture, expansions } = internalsOf(it.editor);
    const measured = vi.spyOn(expansions, 'sized');
    const update = (command: object, ids: string[]) => {
      measured.mockClear();
      expect(gesture.update(command as DocumentCommand).ok).toBe(true);
      expect([...new Set(measured.mock.calls.map(([, node]) => node.id))]).toEqual(ids);
      fresh(it, 'update');
    };
    const into = (parent: string) => ({ type: 'moveNodes', ids: ['hugs'], parent, index: 0 });
    const width = (id: string) => sizeOf(it.editor, id)[0];
    const updates = () => {
      gesture.begin();
      update(into('p1'), ['hugs']);
      expect(width('hugs')).toBe(74);
      update(into('f'), ['hugs']);
      expect(width('hugs')).toBe(174);
      // Other values of a mode wait for the commit (V125-Q6).
      update(values('side', { comfy: 100 }), []);
      expect(width('hugs')).toBe(174);
      update(mode(['hugs'], 'compact'), ['hugs']);
      expect(width('hugs')).toBe(74);
    };
    updates();
    gesture.cancel();
    settled(it, 'cancel');
    expect(width('hugs')).toBe(174);
    updates();
    update(values('side', { comfy: 100 }), []);
    gesture.commit();
    settled(it, 'commit');
    expect(['stored', 'own', 'hugs'].map(width)).toEqual([74, 194, 74]);
    ok(it.editor, { type: 'undo' });
    settled(it, 'undo');
    ok(it.editor, { type: 'redo' });
    settled(it, 'redo');
  });

  it('a hidden root hides no instance', () => {
    const it = stageOf(
      [
        ...button({ ...bound({ gap: 'space', paddingLeft: 'space', visible: 'shown' }) }),
        frame('f', 'p1', box(500, 0, 400, 400), ['hugs'], comfy),
        instance('hugs', 'f', 'btn', box(0, 0, 174, 24), hug),
      ],
      TABLES,
    );
    settled(it, 'load');
    expect(at(doc(it.editor), 'hugs', []).root?.visible ?? true).toBe(true);
    const cached = internalsOf(it.editor).expansions;
    const before = cached.expand(doc(it.editor), 'hugs');
    step(it, values('shown', { compact: false }));
    expect([nodeOf(it.editor, 'btn').visible, nodeOf(it.editor, 'hugs').visible]).toEqual([
      false,
      true,
    ]);
    expect(before?.ok).toBe(true);
    expect(it.renderer.mirror.readRetainedScene()!.nodes.some(({ id }) => id.includes('bar'))).toBe(
      true,
    );
  });
});

describe('V147-A07 components without auto layout', () => {
  const start = { constraints: { horizontal: 'startEnd', vertical: 'start' } };
  const end = { constraints: { horizontal: 'end', vertical: 'start' } };
  const wide = bound({ width: 'side' });

  it('a scaled instance multiplies a bound size, but not below a plain frame (S3)', () => {
    const it = stageOf(
      [
        symbol('s', box(0, 0, 100, 60), ['r', 'pl'], {}),
        rect('r', 's', box(0, 0, 40, 10), wide),
        frame('pl', 's', box(0, 20, 100, 20), ['q'], {}),
        rect('q', 'pl', box(0, 0, 40, 10), { ...start, ...wide }),
        frame('f', 'p1', box(300, 0, 400, 400), ['i'], comfy),
        instance('i', 'f', 's', box(0, 0, 200, 60)),
      ],
      TABLES,
    );
    settled(it, 'load');
    expect([boxIn(it, 'i', 'r')[2], boxIn(it, 'i', 'q')[2]]).toEqual([160, 80]);
    step(it, mode(['f'], null));
    expect([boxIn(it, 'i', 'r')[2], boxIn(it, 'i', 'q')[2]]).toEqual([80, 40]);
  });

  it('a bound frame width moves the child pinned to its end, a font size sizes the text', () => {
    const it = stageOf(
      [
        symbol('s', box(0, 0, 200, 60), ['g', 't'], {}),
        frame('g', 's', box(0, 0, 40, 20), ['pin'], wide),
        rect('pin', 'g', box(28, 2, 10, 10), end),
        words('t', 's', box(0, 30, 10, 10), bound({ fontSize: 'type' })),
        frame('f', 'p1', box(300, 0, 400, 400), ['i'], comfy),
        instance('i', 'f', 's', box(0, 0, 200, 60)),
      ],
      TABLES,
    );
    settled(it, 'load');
    expect(boxes(it, 'i', ['g', 'pin', 't'])).toEqual({
      g: [0, 0, 80, 20],
      pin: [68, 2, 10, 10],
      t: [0, 30, 20, 20],
    });
    step(it, values('type', { comfy: 40 }));
    expect(boxIn(it, 'i', 't')).toEqual([0, 30, 40, 40]);
  });

  it('an absolute child with a bound width keeps it', () => {
    const it = stageOf(
      [
        symbol('s', box(0, 0, 14, 10), ['a', 'b'], {
          autoLayout: autoLayout({ gap: 4, padding: [0, 4, 0, 0] }),
          ...hug,
          ...bound({ paddingRight: 'space' }),
        }),
        rect('a', 's', box(0, 0, 10, 10)),
        rect('b', 's', box(2, 0, 40, 4), { ...start, layoutPosition: 'absolute', ...wide }),
        frame('f', 'p1', box(300, 0, 400, 400), ['i'], comfy),
        instance('i', 'f', 's', box(0, 0, 26, 10), hug),
      ],
      TABLES,
    );
    settled(it, 'load');
    expect(boxIn(it, 'i', 'b')).toEqual([2, 0, 80, 4]);
    step(it, mode(['f'], null));
    expect([boxIn(it, 'i', 'b'), sizeOf(it.editor, 'i')]).toEqual([
      [2, 0, 40, 4],
      [14, 10],
    ]);
  });
});

describe('V147-A07 what an instance supplies (X4, X5)', () => {
  const nodes = [
    symbol('s', box(0, 0, 40, 20), ['t', 'r'], {
      autoLayout: autoLayout({ gap: 0 }),
      properties: [
        { id: 'pt', name: 'Words', type: 'text' },
        { id: 'pv', name: 'Shown', type: 'boolean' },
      ],
    }),
    words('t', 's', box(0, 0, 10, 10), {
      propertyRefs: { text: 'pt' },
      ...bound({ fontSize: 'type', characters: 'label' }),
    }),
    rect('r', 's', box(10, 0, 10, 10), {
      propertyRefs: { visible: 'pv' },
      ...bound({ visible: 'shown' }),
    }),
    frame('f', 'p1', box(300, 0, 400, 400), ['i'], comfy),
    instance('i', 'f', 's', box(0, 0, 40, 20)),
  ];
  const property = (id: string, value: unknown) => ({
    type: 'setInstanceProperty',
    id: 'i',
    property: id,
    value,
  });

  it('words: the override, the property, the variable, the stored text', () => {
    const it = stageOf(nodes, TABLES);
    settled(it, 'load');
    const shown = () => said(it, 'i', 't');
    expect(shown()).toEqual([['abcdef', 20]]);
    step(it, property('pt', 'New'));
    expect(shown()).toEqual([['New', 20]]);
    step(it, relabel('i', 't', 'Own', 20));
    expect(shown()).toEqual([['Own', 20]]);
    step(it, { type: 'resetInstanceOverrides', id: 'i' });
    expect(shown()).toEqual([['New', 20]]);
    step(it, property('pt', null));
    expect(shown()).toEqual([['abcdef', 20]]);
    step(it, { type: 'bindProperty', ids: ['t'], key: 'characters', ref: null });
    expect(shown()).toEqual([['ab', 20]]);
  });

  it('visibility: the override, the property, the variable, the stored value', () => {
    const it = stageOf(nodes, TABLES);
    const shown = () => layer(it, 'i', 'r').visible;
    const override = (visible: boolean) => ({
      type: 'setInstanceOverride',
      id: 'i',
      node: 'r',
      props: { visible },
    });
    expect(shown()).toBe(false);
    step(it, property('pv', true));
    expect(shown()).toBe(true);
    step(it, override(false));
    expect(shown()).toBe(false);
    // The shown value typed back removes the override: here the property's, then the variable's.
    step(it, override(true));
    expect(nodeOf(it.editor, 'i')).not.toHaveProperty('overrides');
    step(it, property('pv', null));
    step(it, override(true));
    expect(shown()).toBe(true);
    step(it, override(false));
    expect(nodeOf(it.editor, 'i')).not.toHaveProperty('overrides');
    step(it, { type: 'bindProperty', ids: ['r'], key: 'visible', ref: null });
    expect(shown()).toBe(true);
  });

  it('the shown words typed back remove the override', () => {
    const it = stageOf(nodes, TABLES);
    step(it, relabel('i', 't', 'Own', 20));
    expect(nodeOf(it.editor, 'i')).toMatchObject({ textOverrides: { t: {} } });
    step(it, relabel('i', 't', 'abcdef', 20));
    expect(nodeOf(it.editor, 'i')).toMatchObject({ textOverrides: {} });
    // The stored words are other words than the shown ones here.
    step(it, relabel('i', 't', 'ab', 20));
    expect(said(it, 'i', 't')).toEqual([['ab', 20]]);
  });

  it('changed words take the size of the place, and a size of their own stays', () => {
    const it = stageOf(nodes, TABLES);
    step(it, relabel('i', 't', 'Own', 10));
    expect([said(it, 'i', 't'), boxIn(it, 'i', 't')]).toEqual([[['Own', 20]], [0, 0, 30, 20]]);
    // Its stored size is no value of the variable any more, so it goes along.
    step(it, values('type', { compact: 12, comfy: 24 }));
    expect(said(it, 'i', 't')).toEqual([['Own', 24]]);
    step(it, mode(['f'], null));
    expect(said(it, 'i', 't')).toEqual([['Own', 12]]);
    step(it, mode(['f'], 'comfy'));
    step(it, relabel('i', 't', 'Own', 13));
    expect(said(it, 'i', 't')).toEqual([['Own', 13]]);
    step(it, values('type', { comfy: 30 }));
    expect(said(it, 'i', 't')).toEqual([['Own', 13]]);
    step(it, relabel('i', 't', 'Own', 30));
    step(it, { type: 'removeVariableMode', id: 'comfy' });
    expect(said(it, 'i', 't')).toEqual([['Own', 12]]);
    expect(nodeOf(it.editor, 'i')).toMatchObject({
      textOverrides: { t: { runs: [{ size: 12 }] } },
    });
  });
});

describe('V147-A07 limits and readers', () => {
  it('a swapped nested instance takes the stored size of its component (V122-X2)', () => {
    const swapped = (extra: object) =>
      stageOf(
        [
          ...button(extra),
          symbol('dot', box(200, 0, 12, 12), ['d'], {}),
          rect('d', 'dot', box(0, 0, 12, 12)),
          symbol('host', box(0, 100, 300, 50), ['n'], {}),
          instance('n', 'host', 'dot', box(0, 0, 12, 12)),
          frame('f', 'p1', box(500, 0, 400, 400), ['i'], comfy),
          instance('i', 'f', 'host', box(0, 0, 300, 50), { overrides: { n: { symbol: 'btn' } } }),
        ],
        TABLES,
      );
    // The oracle copies no component that an override names, so only `fresh` holds here.
    const it = swapped({ layoutSizing: sizing('fixed', 'fixed') });
    expect(boxIn(it, 'i', 'n').slice(2)).toEqual([74, 14]);
    expect(boxes(it, 'i', ['word', 'bar'], 'n')).toEqual(large);
    step(it, mode(['f'], null), fresh);
    expect(boxes(it, 'i', ['icon', 'word', 'bar'], 'n')).toEqual(small);
    // One that comes to hug (V125-H9) has the size of what it shows.
    const hugging = swapped({});
    expect(boxIn(hugging, 'i', 'n').slice(2)).toEqual([174, 24]);
    step(hugging, mode(['f'], null), fresh);
    expect(boxIn(hugging, 'i', 'n').slice(2)).toEqual([74, 14]);
  });

  it('a place mode whose result is invalid shows the plain result, with its paints', () => {
    const colour = (r: number, b: number) => ({ r, g: 0, b, a: 1 });
    const tables = variables([
      numberOf('side', 40, 1.5e308),
      typed('ink', 'color', colour(1, 0), colour(0, 1)),
    ]);
    const it = stageOf(
      [
        symbol('s', box(0, 0, 80, 10), ['a', 'b'], { autoLayout: autoLayout({ gap: 0 }), ...hug }),
        rect('a', 's', box(0, 0, 40, 10), {
          fill: colour(1, 0),
          ...bound({ width: 'side', fill: 'ink' }),
        }),
        rect('b', 's', box(40, 0, 40, 10), bound({ width: 'side' })),
        frame('f', 'p1', box(500, 0, 400, 400), ['i'], comfy),
        instance('i', 'f', 's', box(0, 0, 80, 10), hug),
      ],
      tables,
    );
    fresh(it, 'load');
    expect(boxes(it, 'i', ['a', 'b'])).toEqual({ a: [0, 0, 40, 10], b: [40, 0, 40, 10] });
    expect(layer(it, 'i', 'a')).toMatchObject({ fills: [{ paint: colour(0, 1) }] });
    step(it, values('side', { comfy: 50 }), fresh);
    expect(boxes(it, 'i', ['a', 'b'])).toEqual({ a: [0, 0, 50, 10], b: [50, 0, 50, 10] });
    expect(sizeOf(it.editor, 'i')).toEqual([100, 10]);
    step(it, values('side', { comfy: 1.5e308 }), fresh);
    expect([boxIn(it, 'i', 'b'), sizeOf(it.editor, 'i')]).toEqual([
      [40, 0, 40, 10],
      [80, 10],
    ]);
  });

  it('so does one that an override of the instance makes invalid', () => {
    const wide = bound({ width: 'side' });
    const document = valid(
      raw(
        [
          symbol('s', box(0, 0, 100, 10), ['a', 'b', 'c'], { autoLayout: autoLayout({ gap: 0 }) }),
          rect('a', 's', box(0, 0, 40, 10), wide),
          rect('b', 's', box(40, 0, 40, 10), { visible: false, ...wide }),
          rect('c', 's', box(40, 0, 10, 10)),
          frame('f', 'p1', box(500, 0, 400, 400), ['i', 'j'], comfy),
          instance('i', 'f', 's', box(0, 0, 100, 10), { overrides: { b: { visible: true } } }),
          instance('j', 'f', 's', box(0, 50, 100, 10)),
        ],
        variables([numberOf('side', 40, 1.5e308)]),
      ),
    );
    const cache = freshCache();
    expect(at(document, 'j', [], cache).nodes.get('c')!.frame.x).toBe(1.5e308);
    // The third layer would start past the largest number.
    const { nodes } = at(document, 'i', [], cache);
    expect(cache.fallbacks).toBeGreaterThan(0);
    expect(['a', 'b', 'c'].map((id) => nodes.get(id)!.frame)).toEqual(
      ['a', 'b', 'c'].map((id) => document.nodes[id]!.frame),
    );
    expect(nodes.get('b')!.visible).toBe(true);
  });

  it('a hugging instance in a row grows with the mode, and its neighbour moves', () => {
    const it = stageOf(
      [
        ...button(),
        frame('row', 'p1', box(0, 100, 300, 50), ['i', 'next'], {
          autoLayout: autoLayout({ gap: 6 }),
        }),
        instance('i', 'row', 'btn', box(0, 0, 74, 14), hug),
        rect('next', 'row', box(80, 0, 10, 10)),
      ],
      TABLES,
    );
    settled(it, 'load');
    step(it, mode(['row'], 'comfy'));
    expect([boxOf(it.editor, 'i'), boxOf(it.editor, 'next')]).toEqual([
      [0, 0, 174, 24],
      [180, 0, 10, 10],
    ]);
    step(it, values('side', { comfy: 100 }));
    expect(boxOf(it.editor, 'next')).toEqual([200, 0, 10, 10]);
    // A move into and out of the mode.
    step(it, { type: 'moveNodes', ids: ['i'], parent: 'p1', index: 0 });
    expect([sizeOf(it.editor, 'i'), boxOf(it.editor, 'next')[0]]).toEqual([[74, 14], 0]);
    step(it, { type: 'moveNodes', ids: ['i'], parent: 'row', index: 0, order: 'index' });
    expect([sizeOf(it.editor, 'i'), boxOf(it.editor, 'next')[0]]).toEqual([[194, 24], 200]);
  });

  const placed = () =>
    stageOf(
      [
        ...button(),
        frame('f', 'p1', box(500, 0, 400, 400), ['i'], { ...comfy, clipContent: false }),
        instance('i', 'f', 'btn', box(10, 10, 74, 14)),
      ],
      TABLES,
    );

  it('a hit and the visual bounds read the laid-out boxes', () => {
    const it = placed();
    step(it, { type: 'setNodeProps', id: 'btn', props: { clipContent: false } });
    const document = doc(it.editor);
    const cache = freshCache();
    const hits = (x: number, y: number) =>
      hitsAt(document, page, { x, y }, 1, noCustom, cache).includes('i');
    // The bar lies from 92 to 172 in the instance at 510, past its box of 74.
    expect([hits(670, 15), hits(690, 15)]).toEqual([true, false]);
    expect(visualBounds(document, document.nodes.i!, cache)).toMatchObject({ width: 172 });
  });

  it('detach keeps every box and value, and the bindings that hold (X6)', () => {
    const it = placed();
    const keys = ['icon', 'word', 'bar'];
    const shown = keys.map((key) => layer(it, 'i', key));
    step(it, { type: 'detachInstances', ids: ['i'] });
    const { children } = nodeOf(it.editor, 'i');
    const copies = children!.map((id) => nodeOf(it.editor, id));
    copies.forEach((copy, index) => {
      const { id, parent, ...rest } = shown[index]!;
      void [id, parent];
      expect(copy).toMatchObject(rest);
    });
    expect(copies.map(({ id }) => refsOf(it.editor, id))).toEqual([
      ['visible'],
      ['fontSize', 'characters'],
      ['width'],
    ]);
    expect(nodeOf(it.editor, 'i')).toMatchObject({
      type: 'frame',
      autoLayout: { gap: 16, padding: [2, 2, 2, 16] },
    });
    expect(refsOf(it.editor, 'i')).toEqual(['gap', 'paddingLeft']);
    // The frame follows its place on.
    step(it, mode(['f'], null));
    expect(boxOf(it.editor, copies[2]!.id)).toEqual(small.bar);
  });

  it('detach of a scaled instance drops the binding of a multiplied size (X6)', () => {
    const it = stageOf(
      [
        symbol('s', box(0, 0, 100, 60), ['r'], {}),
        rect('r', 's', box(0, 0, 40, 10), bound({ width: 'side' })),
        frame('f', 'p1', box(300, 0, 400, 400), ['i'], comfy),
        instance('i', 'f', 's', box(0, 0, 200, 60)),
      ],
      TABLES,
    );
    step(it, { type: 'detachInstances', ids: ['i'] });
    const [r] = nodeOf(it.editor, 'i').children!;
    expect([sizeOf(it.editor, r!)[0], refsOf(it.editor, r!)]).toEqual([160, []]);
  });
});

describe('V147-A07 a component swapped two levels down', () => {
  /** `card` holds `mid`, which binds nothing and holds `plain`, which an override swaps. */
  const nodes = (overrides: object) => {
    const rows = { autoLayout: autoLayout({ gap: 0 }), ...hug };
    const forty = box(0, 0, 40, 10);
    return [
      symbol('plain', forty, ['p'], rows),
      rect('p', 'plain', forty),
      symbol('bnd', box(0, 50, 40, 10), ['b'], rows),
      rect('b', 'bnd', forty, bound({ width: 'side' })),
      symbol('says', box(0, 100, 10, 10), ['w'], rows),
      words('w', 'says', box(0, 0, 10, 10), bound({ fontSize: 'type', characters: 'label' })),
      symbol('mid', box(0, 150, 40, 10), ['n'], {
        ...rows,
        properties: [{ id: 'k', name: 'Kind', type: 'instanceSwap' }],
      }),
      instance('n', 'mid', 'plain', forty, { ...hug, propertyRefs: { symbol: 'k' } }),
      symbol('card', box(0, 200, 60, 10), ['cn', 'cz'], rows),
      instance('cn', 'card', 'mid', forty, hug),
      rect('cz', 'card', box(40, 0, 20, 10)),
      frame('row', 'p1', box(300, 0, 400, 50), ['i', 'next'], {
        autoLayout: autoLayout({ gap: 6 }),
      }),
      instance('i', 'row', 'card', box(0, 0, 60, 10), { ...hug, overrides }),
      rect('next', 'row', box(66, 0, 10, 10)),
      frame('g', 'p1', box(300, 100, 400, 50), ['j'], {}),
      instance('j', 'g', 'card', box(0, 0, 60, 10), { overrides }),
    ];
  };
  const byProperty = (to: string) => ({ cn: { properties: { k: { symbol: to } } } });
  const byPath = (to: string) => ({ [overridePath(['cn', 'n'])]: { symbol: to } });

  it.each([
    ['a property value', byProperty('bnd')],
    ['a path key', byPath('bnd')],
  ])('by %s follows every change of a mode and a value', (_name, overrides) => {
    const it = stageOf(nodes(overrides), TABLES);
    const now = () => [
      sizeOf(it.editor, 'i')[0],
      boxOf(it.editor, 'next')[0],
      boxIn(it, 'i', 'cn')[2],
      boxIn(it, 'j', 'cn')[2],
    ];
    expect(now()).toEqual([60, 66, 40, 40]);
    // The oracle copies no component that an override names.
    step(it, mode(['row', 'g'], 'comfy'), fresh);
    expect(now()).toEqual([100, 106, 80, 80]);
    step(it, mode(['row', 'g'], null), fresh);
    expect(now()).toEqual([60, 66, 40, 40]);
    step(it, mode(['row', 'g'], 'comfy'), fresh);
    step(it, values('side', { comfy: 100 }), fresh);
    expect(now()).toEqual([120, 126, 100, 100]);
  });

  it.each([
    ['a property value', byProperty('says')],
    ['a path key', byPath('says')],
  ])('by %s follows a font that arrives', (_name, overrides) => {
    const { editor } = stageOf(nodes(overrides), TABLES);
    ok(editor, mode(['row', 'g'], 'comfy'));
    const document = doc(editor);
    const { text, arrive } = arrivingFont();
    const kept = new ExpansionCache(undefined, text);
    const both = (cache: ExpansionCache) =>
      ['i', 'j'].map((id) => [
        cache.expand(document, id),
        cache.sized(document, document.nodes[id] as InstanceNodeV8),
      ]);
    const before = both(kept);
    arrive();
    const after = both(kept);
    expect(after).toEqual(both(new ExpansionCache(undefined, text)));
    expect(after).not.toEqual(before);
  });
});

describe('V147-A08 the cache (X3)', () => {
  it('two instances of one component in two modes, in either order', () => {
    const it = stageOf(
      [
        ...button(),
        instance('a', 'p1', 'btn', box(0, 100, 74, 14), hug),
        frame('f', 'p1', box(500, 0, 400, 400), ['b'], comfy),
        instance('b', 'f', 'btn', box(0, 0, 174, 24), hug),
      ],
      TABLES,
    );
    const document = doc(it.editor);
    for (const order of [
      ['a', 'b'],
      ['b', 'a'],
    ]) {
      const cache = freshCache();
      for (const id of [...order, ...order]) {
        expect(cache.expand(document, id)).toEqual(freshCache().expand(document, id));
      }
      const [first, { computed, layouts, measures }] = [cache.expand(document, 'b'), cache];
      expect(cache.expand({ ...document }, 'b')).toBe(first);
      expect([cache.computed, cache.layouts, cache.measures]).toEqual([
        computed,
        layouts,
        measures,
      ]);
    }
  });

  it('a font that arrives lays out again what shows its texts, nested ones too', () => {
    const it = stageOf(
      [
        ...button(),
        symbol('o', box(0, 100, 74, 14), ['n'], { autoLayout: autoLayout({ gap: 0 }), ...hug }),
        instance('n', 'o', 'btn', box(0, 0, 74, 14), hug),
        frame('f', 'p1', box(500, 0, 400, 400), ['i', 'j'], comfy),
        instance('i', 'f', 'o', box(0, 0, 174, 24), hug),
        instance('j', 'f', 'btn', box(0, 50, 174, 24), hug),
      ],
      TABLES,
    );
    const document = doc(it.editor);
    const { text, arrive } = arrivingFont();
    const kept = new ExpansionCache(undefined, text);
    const all = (cache: ExpansionCache) => ['i', 'j'].map((id) => cache.expand(document, id));
    const before = all(kept);
    arrive();
    const after = all(kept);
    expect(after).toEqual(all(new ExpansionCache(undefined, text)));
    expect(after).not.toEqual(before);
    expect(at(document, 'i', [], kept).nodes.get('n')!.frame.width).toBe(294);
  });

  it.each([
    ['set back', values('side', { comfy: 40 })],
    ['undone', { type: 'undo' }],
  ])('an invalid value that is %s to the stored one shows the layout again', (_name, back) => {
    const it = stageOf(
      [
        symbol('s', box(0, 0, 90, 10), ['t', 'a', 'b'], {
          autoLayout: autoLayout({ gap: 0 }),
          ...hug,
        }),
        words('t', 's', box(0, 0, 10, 10)),
        rect('a', 's', box(10, 0, 40, 10), bound({ width: 'side' })),
        rect('b', 's', box(50, 0, 40, 10), bound({ width: 'side' })),
        frame('f', 'p1', box(500, 0, 400, 400), ['i'], comfy),
        instance('i', 'f', 's', box(0, 0, 90, 10), hug),
      ],
      variables([numberOf('side', 40, 40)]),
    );
    step(it, relabel('i', 't', 'Longer', 10));
    step(it, values('side', { comfy: 1.5e308 }), fresh);
    ok(it.editor, back);
    settled(it, 'back');
    expect(boxes(it, 'i', ['t', 'a', 'b'])).toEqual({
      t: [0, 0, 30, 10],
      a: [30, 0, 40, 10],
      b: [70, 0, 40, 10],
    });
  });

  it('a mode with the values of the last one is the mode that later lays out', () => {
    const three = (id: string, ...[a, b, c]: number[]) => ({
      ...numberOf(id, 0, 0),
      values: { a, b, c },
    });
    const nodes = [
      symbol('s', box(0, 0, 54, 20), ['t', 'r'], {
        autoLayout: autoLayout({ gap: 4 }),
        ...hug,
        ...bound({ gap: 'space' }),
      }),
      words('t', 's', box(0, 0, 20, 20), {
        runs: [{ text: 'ab', family: 'Inter', size: 20, color: { r: 0, g: 0, b: 0, a: 1 } }],
        ...bound({ fontSize: 'type' }),
      }),
      rect('r', 's', box(24, 0, 30, 10)),
      frame('f', 'p1', box(500, 0, 400, 400), ['i'], { variableMode: 'b' }),
      instance('i', 'f', 's', box(0, 0, 54, 20), hug),
    ];
    const tables = {
      modes: ['a', 'b', 'c'].map((id) => ({ id, name: id })),
      mode: 'c',
      items: [three('type', 10, 20, 20), three('space', 4, 4, 4)],
    };
    const { editor } = stageOf(nodes, tables);
    ok(editor, relabel('i', 't', 'Own', 10));
    const { text, arrive } = arrivingFont();
    const kept = new ExpansionCache(undefined, text);
    const holds = (what: string) =>
      expect(kept.expand(doc(editor), 'i'), what).toEqual(
        new ExpansionCache(undefined, text).expand(doc(editor), 'i'),
      );
    holds('mode b');
    ok(editor, mode(['f'], 'c'));
    holds('mode c');
    ok(editor, values('space', { b: 30 }));
    holds('another value of mode b');
    arrive();
    holds('the font');
  });

  it('where every value is the stored one, the expansion is the component’s nodes', () => {
    const it = stageOf([...button(), instance('a', 'p1', 'btn', box(0, 100, 74, 14), hug)], TABLES);
    const document = doc(it.editor);
    const expansion = at(document, 'a', [], new ExpansionCache());
    expect(expansion).not.toHaveProperty('root');
    for (const id of ['icon', 'word', 'bar']) {
      expect(expansion.nodes.get(id)).toBe(document.nodes[id]);
    }
  });
});
