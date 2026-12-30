import {
  overridePath,
  type DocumentV8,
  type InstanceNodeV8,
  type OverrideTypography,
  type TextNodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Expansion } from '../../packages/editor-core/src/expansion.js';
import { foldInto, nodesOf } from '../../packages/editor-core/src/override-paths.js';
import { layerTypography } from '../../packages/editor-core/src/index.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { fixtureText } from '../support/v122-nested.js';
import {
  expansionOf,
  frameIn,
  loaded as read,
  newCache,
  runsOf,
  SOURCES,
  withNodes,
  withProbe,
  type Change,
} from '../support/v124-layout.js';
import { editorOn } from '../support/v147-instances.js';
import { bound, doc, instance, ok, run as send, symbol } from '../support/v147-numbers.js';
import { autoLayout, box, frame, sizing, text } from '../support/v78-layout-documents.js';
import {
  boundTo,
  button,
  document,
  HEAD,
  loaded,
  nodesShown,
  oracle,
  records,
  run,
  stripped,
  TALL,
} from '../support/v172-typography.js';

// V-172 contract (docs/plans/viz-v172-instance-text-style-overrides-contract.md), unit U1: what an
// instance shows (A03), over variables (A04) and how it is measured (A05).

type Of = Record<string, OverrideTypography>;
const key = (...ids: string[]) => overridePath(ids);

/** The expanded text at `at`. */
function textIn(expansion: Expansion, ...at: string[]): TextNodeV8 {
  let inner = expansion;
  for (const id of at.slice(0, -1)) inner = inner.nested.get(id)!;
  return inner.nodes.get(at.at(-1)!) as TextNodeV8;
}
const shownText = (of: DocumentV8, id: string, ...at: string[]) =>
  textIn(expansionOf(of, undefined, id), ...at);
const matches = (of: DocumentV8, id: string, what: string) =>
  expect(nodesShown(expansionOf(of, undefined, id)), what).toEqual(
    nodesShown(expansionOf(oracle(of, id), undefined, id)),
  );

/** V-122's three levels with a text in each, whose words come from a property and a variable too. */
function levels(changes: Record<string, object> = {}): DocumentV8 {
  const value = JSON.parse(fixtureText('three-levels.json')) as {
    nodes: Record<string, { children?: string[] }>;
  };
  const three = [
    run('One ', { letterSpacing: 0.3, underline: true }),
    run('two ', { size: 30, weight: 700, strikethrough: true, link: 'https://example.com/' }),
    run('three', { italic: true, case: 'upper' }),
  ];
  const added = [
    text('word', 'icon', box(0, 0, 20, 10), 'Icon'),
    text('label', 'button', box(5, 5, 60, 20), '', { runs: three, lineHeight: 1.3 }),
    text('title', 'card', box(0, 0, 90, 20), 'Title', {
      propertyRefs: { text: 't' },
      lineHeightPx: 31,
    }),
    text('said', 'card', box(0, 30, 90, 20), 'Said', bound({ characters: 'words' })),
  ];
  for (const node of added) {
    value.nodes[node.id] = node as never;
    value.nodes[node.parent]!.children!.push(node.id);
  }
  Object.assign(value.nodes.card!, { properties: [{ id: 't', name: 'Title', type: 'text' }] });
  for (const [id, more] of Object.entries(changes)) Object.assign(value.nodes[id]!, more);
  const words = { id: 'words', name: 'Words', type: 'string', values: { m: 'Said' } };
  return read({
    ...value,
    textStyles: [HEAD, TALL],
    variables: { modes: [{ id: 'm', name: 'M' }], mode: 'm', items: [words] },
  });
}
const PAGE_KEYS = [
  ['title'],
  ['said'],
  ['card-button', 'label'],
  ['card-button', 'button-icon', 'word'],
  ['card-button', 'button-badge', 'word'],
];
const BUTTON_KEYS = [['label'], ['button-icon', 'word'], ['button-badge', 'word']];
const ON_PAGE = ['equal', 'double', 'wide', 'mirror-x', 'mirror-y'];

describe('V172-A03 what an instance shows', () => {
  it('equals the oracle with random records on one, two and three holders', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = mulberry32(seed);
      const pick = <T>(of: readonly T[]): T => of[Math.floor(random() * of.length)]!;
      const record = (): OverrideTypography => {
        if (random() < 0.25) return boundTo(pick([HEAD, TALL]));
        const all = {
          family: pick(['Inter', 'Lora']),
          size: pick([20, 24, 30]),
          weight: pick([400, 700] as const),
          italic: random() < 0.5,
          letterSpacing: pick([0, 0.3]),
          lineHeight: pick([1, 1.3, 2]),
          lineHeightPx: pick([31, 44]),
        };
        const kept = Object.entries(all).filter(() => random() < 0.35);
        return kept.length === 0 ? { size: 24 } : Object.fromEntries(kept);
      };
      const holder = (keys: readonly string[][], share: number) => {
        const typed = keys.filter(() => random() < share);
        const worded = keys.filter(() => random() < 0.25);
        return {
          ...(typed.length === 0
            ? {}
            : records(Object.fromEntries(typed.map((at) => [key(...at), record()])))),
          textOverrides: Object.fromEntries(
            worded.map((at) => [
              key(...at),
              { runs: [run('Own ', { letterSpacing: 0.2 }), run('words', { size: 24 })] },
            ]),
          ),
        };
      };
      const of = levels({
        ...Object.fromEntries(
          ON_PAGE.map((id) => [
            id,
            {
              ...holder(PAGE_KEYS, 0.5),
              ...(random() < 0.4 ? { properties: { t: 'Property' } } : {}),
            },
          ]),
        ),
        'card-button': holder(BUTTON_KEYS, 0.5),
        'button-icon': holder([['word']], 0.6),
      });
      for (const id of ON_PAGE) {
        matches(of, id, `seed ${seed}, ${id}`);
        const at = ['card-button', 'button-icon', 'word'];
        const holders = [id, 'card-button', 'button-icon'].filter((one, index) => {
          const own = (of.nodes[one] as InstanceNodeV8).overrides;
          return own?.[key(...at.slice(index))]?.typography !== undefined;
        });
        seen.add(String(holders.length));
      }
    }
    expect([...seen].sort()).toEqual(['0', '1', '2', '3']);
  });

  it('sets every run, and drops the spacing of the runs', () => {
    const at = ['card-button', 'label'];
    const of = levels({ equal: records({ [key(...at)]: { size: 24, letterSpacing: 0 } }) });
    const { runs, letterSpacing, lineHeight } = shownText(of, 'equal', ...at);
    expect(runs).toEqual([
      run('One ', { size: 24, underline: true }),
      run('two ', { size: 24, weight: 700, strikethrough: true, link: 'https://example.com/' }),
      run('three', { size: 24, italic: true, case: 'upper' }),
    ]);
    expect([letterSpacing, lineHeight]).toEqual([0, 1.3]);
    // Runs that become equal are one, and a stored 400 and false are values.
    const three = [
      run('One ', { letterSpacing: 0.3, underline: true }),
      run('two ', { size: 30, weight: 700 }),
      run('three', { italic: true }),
    ];
    const plain = levels({
      equal: records({ [key(...at)]: { size: 24, weight: 400, italic: false } }),
      label: { runs: three },
    });
    expect(shownText(plain, 'equal', ...at).runs).toEqual([
      run('One ', { size: 24, underline: true, letterSpacing: 0.3 }),
      run('two three', { size: 24 }),
    ]);
    // An instance of twice the size shows twice the sizes.
    const twice = levels({ double: records({ title: { size: 24, lineHeightPx: 30 } }) });
    const shown = shownText(twice, 'double', 'title');
    expect([shown.runs[0]!.size, shown.lineHeightPx]).toEqual([48, 60]);
  });

  it('reads the line height as one value', () => {
    const heights = (changes: Record<string, object>, ...at: string[]) => {
      const { lineHeight, lineHeightPx } = shownText(levels(changes), 'equal', ...at);
      return [lineHeight, lineHeightPx];
    };
    expect(heights({ equal: records({ title: { lineHeight: 2 } }) }, 'title')).toEqual([
      2,
      undefined,
    ]);
    expect(heights({ equal: records({ title: { lineHeightPx: 44 } }) }, 'title')).toEqual([1, 44]);
    const at = ['card-button', 'label'];
    expect(
      heights(
        {
          equal: records({ [key(...at)]: { lineHeight: 2 } }),
          'card-button': records({ label: { lineHeightPx: 44 } }),
        },
        ...at,
      ),
    ).toEqual([2, undefined]);
  });

  it('two records merge into one that shows what both show', () => {
    const nested = (inner: OverrideTypography, outer: OverrideTypography) => {
      const of = levels({ 'card-button': records({ label: inner }) });
      const node = of.nodes['card-button'] as InstanceNodeV8;
      const below = { text: {}, props: { label: { typography: outer } } };
      return foldInto(node, undefined, below, nodesOf(of)).overrides!.label!.typography;
    };
    const { style: _style, ...values } = boundTo(TALL);
    void _style;
    expect(nested(boundTo(TALL), { size: 50 })).toEqual({ ...values, size: 50 });
    expect(nested({ size: 50 }, boundTo(HEAD))).toEqual(boundTo(HEAD));
    expect(nested(boundTo(TALL), boundTo(HEAD))).toEqual(boundTo(HEAD));
    expect(nested({ lineHeightPx: 44 }, { lineHeight: 2 })).toEqual({ lineHeight: 2 });
    expect(nested({ lineHeight: 2 }, { lineHeightPx: 44 })).toEqual({
      lineHeight: 2,
      lineHeightPx: 44,
    });
    // The style's other values stay under an outer size, and the text has no style.
    const at = ['card-button', 'label'];
    const of = levels({
      equal: records({ [key(...at)]: { size: 50 } }),
      'card-button': records({ label: boundTo(HEAD) }),
    });
    const shown = shownText(of, 'equal', ...at);
    expect(shown.runs[0]).toMatchObject({ family: 'Lora', size: 50, weight: 700, italic: true });
    expect(shown.bindings).toBeUndefined();
  });

  it('refuses a size that is above the limit when drawn', () => {
    const nodes = (size: number) => [
      ...button().slice(0, 2),
      instance('one', 'p1', 'button', box(0, 100, 200, 80), records({ label: { size } })),
    ];
    expect(newCache().expand(loaded(nodes(2048)), 'one')?.ok).toBe(true);
    expect(newCache().expand(loaded(nodes(2049)), 'one')?.ok).toBe(false);
    const editor = editorOn(loaded(button()));
    const result = editor.execute({ type: 'loadDocument', document: document(nodes(2049)) });
    expect(result).toMatchObject({ ok: false, code: 'editor.invalid-expansion' });
  });
});

describe('V172 the helper for the panel', () => {
  it('answers the look in the component’s space, the record and the style', () => {
    const at = key('card-button', 'label');
    const of = levels({
      double: records({ [at]: { size: 24 } }),
      equal: records({ title: boundTo(HEAD) }),
      'card-button': records({ label: boundTo(HEAD) }),
      said: { bindings: { characters: { variable: 'words' } } },
    });
    const outer = layerTypography(of, 'double', at)!;
    const { style: _style, ...values } = boundTo(HEAD);
    void _style;
    expect(outer.record).toEqual({ ...values, size: 24 });
    expect(outer.style).toBeNull();
    expect(outer.text.runs[0]).toMatchObject({ text: 'One ', family: 'Lora', size: 24 });
    expect(outer.text.letterSpacing).toBe(0.1);
    expect(layerTypography(of, 'equal', at)).toMatchObject({
      style: 'head',
      record: boundTo(HEAD),
    });
    expect(layerTypography(of, 'equal', 'title')!.style).toBe('head');
    expect(layerTypography(of, 'equal', 'said')).toMatchObject({ style: null, record: null });
    for (const [id, name] of [
      ['equal', 'card-photo'],
      ['equal', 'gone'],
      ['card', 'title'],
      ['gone', 'title'],
    ] as const) {
      expect(layerTypography(of, id, name), `${id} ${name}`).toBeNull();
    }
    // Without a record, the component text's own style.
    const { style: _own, weight: _w, italic: _i, ...look } = boundTo(TALL);
    void [_own, _w, _i];
    const { family, size, ...fields } = look;
    const styled = loaded(
      button(
        {},
        {
          runs: [run('Label', { family: family!, size: size! })],
          ...fields,
          bindings: { textStyle: { style: 'tall' } },
        },
      ),
      [TALL],
    );
    expect(layerTypography(styled, 'one', 'label')).toMatchObject({ style: 'tall', record: null });
  });
});

/** A label whose font size is a variable of 10 or 20, in a button shown in each mode. */
const sized = (record: OverrideTypography | null, runs: object | null, mode: string) => {
  const own = record === null ? {} : records({ label: record });
  const words = runs === null ? {} : { textOverrides: { label: { runs: [runs] } } };
  return [
    symbol('button', box(0, 0, 100, 40), ['label']),
    text('label', 'button', box(10, 10, 25, 10), 'Label', {
      runs: [run('Label', { size: 10 })],
      ...bound({ fontSize: 'type' }),
    }),
    instance('one', 'p1', 'button', box(0, 100, 100, 40), { ...own, ...words, variableMode: mode }),
    symbol('card', box(200, 0, 100, 40), ['btn']),
    instance('btn', 'card', 'button', box(0, 0, 100, 40), own),
    instance('two', 'p1', 'card', box(200, 100, 100, 40), { variableMode: mode }),
  ];
};
const TYPE = {
  modes: [
    { id: 'compact', name: 'Compact' },
    { id: 'comfy', name: 'Comfortable' },
  ],
  mode: 'compact',
  items: [{ id: 'type', name: 'type', type: 'number', values: { compact: 10, comfy: 20 } }],
};

describe('V172-A04 a size over a variable', () => {
  it('the size of a record stands in every mode and at every level', () => {
    for (const mode of ['compact', 'comfy']) {
      for (const words of [null, run('Mine', { size: 10 }), run('Mine', { size: 20 })]) {
        // 10 is the value of the first mode.
        for (const size of [10, 33]) {
          const of = loaded(sized({ size }, words, mode), [], TYPE);
          for (const node of [
            shownText(of, 'one', 'label'),
            shownText(of, 'two', 'btn', 'label'),
          ]) {
            expect(
              node.runs.map((one) => one.size),
              `${mode} ${size}`,
            ).toEqual([size]);
            expect(node.bindings).toBeUndefined();
          }
        }
        // Without a size the variable decides, as without a record.
        const of = loaded(sized({ italic: true }, words, mode), [], TYPE);
        const today = loaded(sized(null, words, mode), [], TYPE);
        const size = mode === 'compact' ? 10 : 20;
        const node = shownText(of, 'one', 'label');
        expect(node.runs[0]).toEqual({ ...shownText(today, 'one', 'label').runs[0], italic: true });
        expect(node.runs[0]!.size).toBe(size);
        expect(node.bindings).toEqual({ fontSize: { variable: 'type' } });
      }
    }
  });

  it('a text outside auto layout has the box that its place gives the component’s text', () => {
    const of = loaded(sized({ size: 33 }, null, 'comfy'), [], TYPE);
    const plain = shownText(stripped(of), 'one', 'label');
    expect(plain.frame).toMatchObject({ width: 50, height: 20 });
    expect(shownText(of, 'one', 'label').frame).toEqual(plain.frame);
  });
});

const write = (words: string, ...at: string[]): Change => ({ at, text: words });
/** Texts of V-124's sources that a layout frame reads, and one that none does. */
const READ: readonly (readonly [string, readonly Change[], readonly string[]])[] = [
  ['stack', [], ['label']],
  ['stack', [write('A longer label', 'label')], ['label']],
  ['column', [], ['para']],
  ['chips', [], ['c3']],
  ['shares', [], ['s3']],
  ['absolute', [], ['alabel']],
  ['turned', [], ['t2']],
  ['grouped', [], ['glabel']],
  ['plain', [], ['plabel']],
  ['card', [], ['btn', 'SLabel']],
  ['card', [{ at: ['btn'], symbol: 'bL' }], ['btn', 'LLabel']],
];
const withRecord = (of: DocumentV8, id: string, record: Of): DocumentV8 => {
  const node = of.nodes[id] as InstanceNodeV8;
  const overrides: Record<string, object> = { ...node.overrides };
  for (const [name, typography] of Object.entries(record)) {
    overrides[name] = { ...overrides[name], typography };
  }
  return read(withNodes(of, { [id]: { ...node, overrides } }));
};

describe('V172-A05 a text with a record is measured', () => {
  it('and the layout around it follows, as in the oracle', () => {
    const wider = { size: 32 };
    for (const [source, changes, at] of READ) {
      for (const record of [wider, { family: 'Lora' }, { letterSpacing: 0.5 }, boundTo(HEAD)]) {
        for (const place of [{}, { sx: 2, sy: 1.5, flipX: true } as const]) {
          const base = read({ ...withProbe(SOURCES, source, changes, place), textStyles: [HEAD] });
          const of = withRecord(base, 'probe', { [key(...at)]: record });
          matches(of, 'probe', `${source} ${at.join('/')} ${JSON.stringify([record, place])}`);
        }
      }
    }
    // The label of 5 characters is 80 wide in place of 50, and what follows it moves by 30.
    const base = withProbe(SOURCES, 'stack', []);
    const before = expansionOf(base);
    const after = expansionOf(withRecord(base, 'probe', { label: wider }));
    expect(frameIn(before, 'label')[2]).toBe(50);
    expect(frameIn(after, 'label')[2]).toBe(80);
    expect(frameIn(after, 'badge')[0]! - frameIn(before, 'badge')[0]!).toBe(30);
  });

  /** A label of 5 characters, stored 77 wide, in a button with and without auto layout. */
  const stale = (layout: Record<string, unknown>, more: object) =>
    loaded([
      symbol('button', box(0, 0, 100, 40), ['row']),
      frame('row', 'button', box(0, 0, 77, 20), ['label'], layout),
      text('label', 'row', box(0, 0, 77, 20), 'Label'),
      instance('one', 'p1', 'button', box(0, 100, 100, 40), more),
    ]);
  const same = { family: 'Inter', size: 20, weight: 400, italic: false, letterSpacing: 0 };

  it('also when no value differs, and only where a layout frame reads it', () => {
    const laid = { autoLayout: autoLayout() };
    const width = (of: DocumentV8) => frameIn(expansionOf(of, undefined, 'one'), 'label')[2];
    expect(width(stale(laid, {}))).toBe(77);
    expect(width(stale(laid, records({ label: same })))).toBe(50);
    expect(width(stale({}, records({ label: { size: 40 } })))).toBe(77);
  });

  it('an instance that hugs has the new box after an edit that measures it', () => {
    const hug = { autoLayout: autoLayout(), layoutSizing: sizing('hug', 'hug') };
    const editor = editorOn(
      loaded([
        symbol('button', box(0, 0, 70, 20), ['label', 'more'], hug),
        text('label', 'button', box(0, 0, 50, 20), 'Label'),
        text('more', 'button', box(50, 0, 20, 20), 'Hi'),
        instance('one', 'p1', 'button', box(0, 100, 70, 20), {
          layoutSizing: sizing('hug', 'hug'),
          ...records({ label: { size: 40 } }),
        }),
      ]),
    );
    ok(editor, { type: 'setInstanceText', id: 'one', node: 'more', runs: runsOf('Hello') });
    expect(doc(editor).nodes.one!.frame).toMatchObject({ width: 150, height: 40 });
    matches(doc(editor), 'one', 'hugs');
  });

  it('a second read of the same document measures nothing', () => {
    const of = withRecord(withProbe(SOURCES, 'card', []), 'probe', {
      [key('btn', 'SLabel')]: { size: 32 },
    });
    const cache = newCache();
    const first = expansionOf(of, cache);
    const { measures } = cache;
    expect(measures).toBeGreaterThan(0);
    expect(expansionOf(of, cache)).toBe(first);
    expect(cache.measures).toBe(measures);
  });
});

describe('V172-S6 a record stays valid through commands of today', () => {
  it('goes when its layer is no text of the component any more', () => {
    const editor = editorOn(
      loaded([
        symbol('button', box(0, 0, 100, 40), ['label', 'other']),
        text('label', 'button', box(10, 10, 50, 20), 'Label'),
        text('other', 'button', box(10, 10, 50, 20), 'Other'),
        instance('one', 'p1', 'button', box(0, 100, 100, 40), {
          overrides: { label: { opacity: 0.5, typography: { size: 9 } } },
        }),
      ]),
    );
    expect(send(editor, { type: 'deleteNodes', ids: ['label'] }).ok).toBe(true);
    expect((doc(editor).nodes.one as InstanceNodeV8).overrides).toBeUndefined();
  });
});
