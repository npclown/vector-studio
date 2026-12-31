import {
  MAX_TEXT_STYLES,
  overridePath,
  serializeDocument,
  type InstanceNodeV8,
  type NamedTextStyle,
  type NodeV8,
  type TextNodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createEditor,
  layerTypography,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { editorOn, fresh, onStage } from '../support/v147-instances.js';
import {
  bound as boundBy,
  comfy,
  doc,
  instance,
  numberOf,
  ok,
  run as send,
  step,
  symbol,
  TOKENS,
  valid,
  variables,
} from '../support/v147-numbers.js';
import { box, frame, text, type Loose } from '../support/v78-layout-documents.js';
import { read, write, type Json } from '../support/v157-variables.js';
import {
  boundTo,
  button,
  freed,
  HEAD,
  inStyle,
  loaded,
  records,
  run,
  TALL,
} from '../support/v172-typography.js';

// V-172 contract (docs/plans/viz-v172-instance-text-style-overrides-contract.md), unit U2, A08: a
// record goes where its override goes (K1), into a detached text (K3) and into another document
// with its text style (K4).

const editorOf = (nodes: readonly Loose[], styles: readonly NamedTextStyle[] = [HEAD, TALL]) =>
  editorOn(loaded(nodes, styles));
const at = (editor: Editor, id: string) => doc(editor).nodes[id]!;
const overridesOf = (editor: Editor, id: string) => (at(editor, id) as InstanceNodeV8).overrides;
const saves = (editor: Editor) => {
  const now = doc(editor);
  expect(valid(JSON.parse(serializeDocument(now)))).toEqual(now);
};
const DEEP = overridePath(['btn', 'label']);
const GONE = overridePath(['btn', 'gone']);
const words = { textOverrides: { label: { runs: [run('Own', { size: 11 })] } } };

/** A button, a card that holds one, and an instance of the card. */
const card = (inner: object = {}, outer: object = {}): Loose[] => [
  ...button(),
  symbol('card', box(200, 0, 100, 80), ['btn']),
  instance('btn', 'card', 'button', box(0, 40, 100, 40), inner),
  instance('two', 'p1', 'card', box(200, 100, 100, 80), outer),
];

describe('V172-A08 K1 copies in one document', () => {
  const record = { opacity: 0.5, typography: boundTo(HEAD) };
  it('a duplicate, alone and with its component', () => {
    const editor = editorOf(button({ overrides: { label: record } }));
    const [copy] = step(editor, { type: 'duplicateNodes', ids: ['one'] });
    expect(overridesOf(editor, copy!)).toEqual({ label: record });
    const ids = step(editor, { type: 'duplicateNodes', ids: ['button', 'one'] });
    const made = ids.map((id) => at(editor, id));
    const source = made.find(({ type }) => type === 'symbol') as NodeV8 & { children: string[] };
    const one = made.find(({ type }) => type === 'instance')!;
    expect(overridesOf(editor, one.id)).toEqual({ [source.children[0]!]: record });
    saves(editor);
  });

  it('a duplicated page and a pasted component', () => {
    const editor = editorOf(button({ overrides: { label: record } }));
    step(editor, { type: 'duplicatePage', id: 'p1' });
    const copies = Object.values(doc(editor).nodes).filter(({ type }) => type === 'instance');
    expect(copies).toHaveLength(2);
    for (const { id } of copies) {
      expect(Object.values(overridesOf(editor, id)!)).toEqual([record]);
    }
    ok(editor, { type: 'copy', ids: ['button', 'one'] });
    const pasted = step(editor, { type: 'paste' });
    const one = pasted.find((id) => at(editor, id).type === 'instance')!;
    expect(Object.values(overridesOf(editor, one)!)).toEqual([record]);
    saves(editor);
  });

  it('goes with its text, and with a reset', () => {
    const held = { overrides: { label: record }, ...words };
    const editor = editorOf(button(held));
    ok(editor, { type: 'clearInstanceText', id: 'one' });
    expect(overridesOf(editor, 'one')).toEqual({ label: record });
    ok(editor, { type: 'setInstanceText', id: 'one', node: 'label', runs: [run('New')] });
    expect(overridesOf(editor, 'one')).toEqual({ label: record });
    step(editor, { type: 'resetInstanceOverrides', id: 'one', node: 'label' });
    expect(at(editor, 'one')).not.toHaveProperty('overrides');
    ok(editor, { type: 'undo' });
    step(editor, { type: 'deleteNodes', ids: ['label'] });
    expect(at(editor, 'one')).not.toHaveProperty('overrides');
    saves(editor);
  });
});

describe('V172-A08 K1 another component', () => {
  /** An instance `one` of `button`, a component `other` with a text `text2` of the same name. */
  const two = (held: object, label: object, name = 'label'): Loose[] => [
    ...button(held),
    symbol('other', box(300, 0, 100, 40), ['text2']),
    { ...text('text2', 'other', box(10, 10, 50, 20), 'Label', label as Json), name },
  ];
  /** The same change by a swap and by a variant switch, and what `one` then stores. */
  const switched = (nodes: readonly Loose[]) =>
    ([true, false] as const).map((variants) => {
      const stage = onStage(editorOf(nodes));
      const { editor } = stage;
      if (variants) {
        ok(editor, { type: 'combineAsVariants', ids: ['button', 'other'] });
        const { variant } = at(editor, 'other') as NodeV8 & { variant: object };
        step(editor, { type: 'setInstanceVariant', id: 'one', values: variant });
      } else step(editor, { type: 'swapInstance', id: 'one', symbol: 'other' });
      expect((at(editor, 'one') as InstanceNodeV8).symbol).toBe('other');
      saves(editor);
      fresh(stage, 'switched');
      return overridesOf(editor, 'one');
    });

  it('keeps the record on the text of the same path, without what that has', () => {
    const typography = { family: 'Lora', size: 24, lineHeight: 1.2 };
    const label = { runs: [run('Label', { size: 24 })], lineHeight: 1.2, lineHeightPx: 30 };
    for (const now of switched(two(records({ label: typography }), label))) {
      // The line height takes the px value of the text away.
      expect(now).toEqual({ text2: { typography: { family: 'Lora', lineHeight: 1.2 } } });
    }
    const equal = { runs: [run('Label', { size: 24 })] };
    for (const now of switched(two(records({ label: { size: 24 } }), equal))) {
      expect(now).toBeUndefined();
    }
  });

  it('drops it without such a text', () => {
    for (const now of switched(two(records({ label: { size: 24 } }), {}, 'Caption'))) {
      expect(now).toBeUndefined();
    }
  });

  it('keeps a style that the text has only beneath words of another look', () => {
    const bound = records({ label: boundTo(HEAD) });
    for (const now of switched(two({ ...bound, ...words }, inStyle(HEAD)))) {
      expect(now).toEqual({ text2: { typography: boundTo(HEAD) } });
    }
    for (const now of switched(two(bound, inStyle(HEAD)))) expect(now).toBeUndefined();
    for (const now of switched(two(bound, inStyle(TALL)))) {
      expect(now).toEqual({ text2: { typography: boundTo(HEAD) } });
    }
  });

  it('carries keys below a nested instance, also one that names nothing', () => {
    const held = { [DEEP]: { size: 9 }, [GONE]: boundTo(HEAD) };
    const editor = editorOf([
      ...card({}, records(held)),
      symbol('card2', box(400, 0, 100, 80), ['btn2']),
      { ...instance('btn2', 'card2', 'button', box(0, 40, 100, 40)), name: 'btn' },
    ]);
    step(editor, { type: 'swapInstance', id: 'two', symbol: 'card2' });
    expect(overridesOf(editor, 'two')).toEqual(
      records({
        [overridePath(['btn2', 'label'])]: { size: 9 },
        [overridePath(['btn2', 'gone'])]: boundTo(HEAD),
      }).overrides,
    );
    saves(editor);
  });

  it('carries to the component that an override shows in a nested instance', () => {
    const more = two({}, { runs: [run('Label', { size: 24 })] }).slice(-2);
    const held = records({ [DEEP]: { size: 24, weight: 700 } });
    const editor = editorOf([...card({}, held), ...more]);
    const props = { symbol: 'other' };
    step(editor, { type: 'setInstanceOverride', id: 'two', node: 'btn', props });
    const now = overridePath(['btn', 'text2']);
    expect(overridesOf(editor, 'two')).toEqual({
      btn: props,
      [now]: { typography: { weight: 700 } },
    });
    saves(editor);
  });
});

describe('V172-A08 K3 detach', () => {
  const nodes = () => card(records({ label: boundTo(HEAD) }), records({ [DEEP]: { size: 9 } }));
  it('gives a text the look and the style it showed', () => {
    const editor = editorOf(button(records({ label: boundTo(HEAD) })));
    step(editor, { type: 'detachInstances', ids: ['one'] });
    const [label] = (at(editor, 'one') as NodeV8 & { children: string[] }).children;
    expect(at(editor, label!)).toMatchObject(inStyle(HEAD));
    saves(editor);
  });

  it('leaves a nested instance the folded record', () => {
    const editor = editorOf(nodes());
    step(editor, { type: 'detachInstances', ids: ['two'] });
    const [inner] = (at(editor, 'two') as NodeV8 & { children: string[] }).children;
    expect(overridesOf(editor, inner!)).toEqual(
      records({ label: { ...freed(boundTo(HEAD)), size: 9 } }).overrides,
    );
    saves(editor);
  });
});

describe('V172-A08 K4 another document', () => {
  const copied = (nodes: readonly Loose[], ids: string[], styles = [TALL, HEAD]) => {
    const editor = editorOf(nodes, styles);
    ok(editor, { type: 'copy', ids });
    return editor.query({ type: 'clipboard' }) as string;
  };
  const bound = () => button(records({ label: boundTo(HEAD) }));
  const both = ['button', 'one'];
  /** The one record of the pasted instances, and the text styles after the paste. */
  const pasted = (target: Editor, text: string) => {
    const before = doc(target);
    step(target, { type: 'paste', text });
    saves(target);
    const now = doc(target);
    const added = Object.values(now.nodes).filter(({ id }) => !Object.hasOwn(before.nodes, id));
    const found = added.flatMap((node) =>
      node.type !== 'instance'
        ? []
        : Object.values(node.overrides ?? {}).flatMap(({ typography }) => typography ?? []),
    );
    return { added, found, styles: now.textStyles ?? [] };
  };

  it('brings the style that only a record names, and stays bound', () => {
    const text = copied(bound(), both);
    expect(read(text).tables).toEqual({ textStyles: [HEAD] });
    const { found, styles } = pasted(editorOf([], []), text);
    expect(styles).toEqual([{ ...HEAD, id: styles[0]!.id }]);
    expect(found).toEqual([boundTo(styles[0]!)]);
  });

  it('binds to an equal style, and adds one beside a style of another look', () => {
    const text = copied(bound(), both);
    const mine = { ...HEAD, id: 'mine' };
    const equal = pasted(editorOf([], [mine]), text);
    expect(equal.styles).toEqual([mine]);
    expect(equal.found).toEqual([boundTo(mine)]);
    const other = { ...HEAD, size: 31 };
    const added = pasted(editorOf([], [other]), text);
    expect(added.styles).toHaveLength(2);
    expect(added.found).toEqual([boundTo({ ...HEAD, id: added.styles[1]!.id })]);
    expect(added.styles[1]!.id).not.toBe('head');
  });

  it('is refused by a full table, as a layer with a style is (V157-Q6)', () => {
    const full = Array.from({ length: MAX_TEXT_STYLES }, (_, n) => ({
      ...{ ...TALL, id: `s${n}`, name: `S${n}` },
    }));
    const target = editorOf([], full);
    const before = doc(target);
    expect(send(target, { type: 'paste', text: copied(bound(), both) })).toEqual({
      ...{ ok: false, code: 'editor.table-limit', path: '/tables/textStyles' },
    });
    expect(doc(target)).toBe(before);
    // An equal style in it takes the record.
    const held = editorOf([], [...full.slice(1), HEAD]);
    expect(pasted(held, copied(bound(), both)).found).toEqual([boundTo(HEAD)]);
  });

  it('keeps the values free where the fragment carries no such style', () => {
    const { tables: _tables, ...rest } = read(copied(bound(), both));
    void _tables;
    // With another style of that ID in the target too.
    for (const styles of [[], [{ ...HEAD, size: 31 }]]) {
      const { found, styles: now } = pasted(editorOf([], styles), write(rest));
      expect(found).toEqual([freed(boundTo(HEAD))]);
      expect(now).toEqual(styles);
    }
  });

  it('goes with a nested instance of a copied component', () => {
    const nodes = card(records({ label: boundTo(HEAD) }), records({ [DEEP]: boundTo(TALL) }));
    const { found, styles } = pasted(editorOf([], []), copied(nodes, ['button', 'card', 'two']));
    expect(styles.map(({ name }) => name).sort()).toEqual(['Head', 'Tall']);
    const [head, tall] = ['Head', 'Tall'].map((name) => styles.find((one) => one.name === name)!);
    expect(found).toHaveLength(2);
    expect(found).toEqual(expect.arrayContaining([boundTo(head!), boundTo(tall!)]));
  });

  it('gives a text bound to the style where the component is missing', () => {
    const { added, styles } = pasted(editorOf([], []), copied(bound(), ['one']));
    expect(added.map(({ type }) => type).sort()).toEqual(['frame', 'text']);
    expect(styles).toEqual([{ ...HEAD, id: styles[0]!.id }]);
    const label = added.find((node): node is TextNodeV8 => node.type === 'text');
    expect(label).toMatchObject({ ...inStyle({ ...HEAD, id: styles[0]!.id }) });
  });

  it('a detached instance keeps the style of a nested instance that stays one', () => {
    const nodes = card(records({ label: { size: 9 } }), records({ [DEEP]: boundTo(HEAD) }));
    // The target has the button and no card.
    const { added, found, styles } = pasted(editorOf(button(), []), copied(nodes, ['two']));
    expect(added.map(({ type }) => type).sort()).toEqual(['frame', 'instance']);
    expect(styles).toEqual([{ ...HEAD, id: styles[0]!.id }]);
    expect(found).toEqual([boundTo(styles[0]!)]);
  });

  it('adds no style for a record on a component that stays behind', () => {
    // The target has the same card, so its copy is linked and nothing is written for it.
    const source = card(records({ label: boundTo(HEAD) }));
    const target = editorOf(source, [HEAD]);
    const { styles, found } = pasted(target, copied(source, ['two'], [HEAD]));
    expect(styles).toEqual([HEAD]);
    expect(found).toEqual([]);
  });

  it('leaves out a style whose record no longer equals it', () => {
    const fragment = read(copied(bound(), both));
    const one = fragment.nodes.one as unknown as { overrides: Record<string, Json> };
    (one.overrides.label!.typography as Json).size = 31;
    const { found, styles } = pasted(editorOf([], []), write(fragment));
    expect(found).toEqual([{ ...freed(boundTo(HEAD)), size: 31 }]);
    expect(styles).toEqual([]);
  });

  it('gives the style of a trial no ID that only a record writes', () => {
    const nodes = [
      ...bound(),
      instance('odd', 'p1', 'button', box(0, 200, 100, 40), records({ label: boundTo(HEAD) })),
    ];
    const fragment = read(copied(nodes, ['button', 'one', 'odd']));
    const recordIn = (id: string) =>
      (fragment.nodes[id] as unknown as { overrides: Record<string, { typography: Json }> })
        .overrides.label!.typography;
    // The style is carried for a record that does not equal it, so nothing keeps it.
    recordIn('one').size = 31;
    recordIn('odd').style = 'pending-entry-1';
    let drawn = 0;
    const target = createEditor({ document: loaded([]), ids: () => `n${(drawn += 1)}` });
    const { found, styles } = pasted(target, write(fragment));
    expect(styles).toEqual([]);
    expect(found).toHaveLength(2);
    for (const { style } of found) expect(style).toBeUndefined();
    // Four layers and no style.
    expect(drawn).toBe(4);
  });

  it('refuses a fragment with a style that nothing names', () => {
    const fragment = read(copied(button(records({ label: { size: 9 } })), both));
    const target = editorOf([], []);
    const text = write({ ...fragment, tables: { textStyles: [HEAD] } });
    expect(send(target, { type: 'paste', text })).toMatchObject({
      ...{ ok: false, code: 'document.invalid-field', path: '/tables/textStyles/0' },
    });
  });
});

describe('V172-A08 K1 under a variable mode', () => {
  // The label has 10 where the button is and shows 20 in the mode `comfy`.
  const nodes = (size: number, inFrame: boolean): Loose[] => [
    ...button({}, { runs: [run('Label', { size: 10 })], ...boundBy({ fontSize: 'type' }) }),
    symbol('other', box(300, 0, 100, 40), ['text2']),
    { ...text('text2', 'other', box(10, 10, 50, 20), 'Label'), name: 'label' },
    symbol('card', box(200, 0, 100, 80), ['btn']),
    instance('btn', 'card', 'button', box(0, 40, 100, 40)),
    frame('in', 'p1', box(200, 100, 200, 200), ['two'], inFrame ? comfy : {}),
    instance('two', 'in', 'card', box(0, 0, 100, 80), {
      ...(inFrame ? {} : comfy),
      overrides: {
        btn: { symbol: 'other' },
        [overridePath(['btn', 'text2'])]: { typography: { size } },
      },
    }),
  ];
  const editorAt = (size: number, inFrame: boolean) =>
    editorOn(loaded(nodes(size, inFrame), [], TOKENS));
  /** What the size becomes where the label shows 20: kept unless it is that. */
  const left = (size: number) =>
    size === 20 ? undefined : records({ [DEEP]: { size } }).overrides;
  const cases = [10, 20, 31].flatMap((size) => [true, false].map((held) => [size, held] as const));

  it.each(cases)('a removed component, size %d, mode on the frame %s', (size, inFrame) => {
    const editor = editorAt(size, inFrame);
    step(editor, { type: 'deleteNodes', ids: ['other'] });
    expect(overridesOf(editor, 'two')).toEqual(left(size));
    saves(editor);
  });

  it.each(cases)(
    'a paste without that component, size %d, mode on the frame %s',
    (size, inFrame) => {
      const editor = editorAt(size, inFrame);
      ok(editor, { type: 'copy', ids: ['two'] });
      step(editor, { type: 'deleteNodes', ids: ['other'] });
      ok(editor, { type: 'setSelection', ids: ['in'] });
      const [copy] = step(editor, { type: 'paste' });
      expect(at(editor, copy!).parent).toBe('in');
      expect(overridesOf(editor, copy!)).toEqual(left(size));
      saves(editor);
    },
  );

  it.each([10, 20])('a paste outside the frame with the mode, size %d', (size) => {
    const editor = editorAt(size, true);
    ok(editor, { type: 'copy', ids: ['two'] });
    step(editor, { type: 'deleteNodes', ids: ['other'] });
    // The label shows 10 on the page.
    const [copy] = step(editor, { type: 'paste' });
    expect(at(editor, copy!).parent).toBe('p1');
    const kept = size === 10 ? undefined : records({ [DEEP]: { size } }).overrides;
    expect(overridesOf(editor, copy!)).toEqual(kept);
    saves(editor);
  });

  it.each([10, 20])('a paste into a frame of a document with other mode IDs, size %d', (size) => {
    const source = editorAt(size, true);
    ok(source, { type: 'copy', ids: ['two'] });
    const text = source.query({ type: 'clipboard' }) as string;
    const ids = (value: string) =>
      value.replaceAll('"comfy"', '"m2"').replaceAll('"compact"', '"m1"');
    const of = loaded(nodes(31, true), [], TOKENS);
    const target = editorOn(JSON.parse(ids(JSON.stringify(of))) as object);
    step(target, { type: 'deleteNodes', ids: ['other'] });
    ok(target, { type: 'setSelection', ids: ['in'] });
    const [copy] = step(target, { type: 'paste', text });
    expect(at(target, copy!).parent).toBe('in');
    expect(overridesOf(target, copy!)).toEqual(left(size));
    saves(target);
  });

  /** The text of a copy of `two`, whose record is of `size`, and a document without `other`. */
  const across = (size: number, edit: (of: Loose[]) => Loose[], tokens: object, inFrame = true) => {
    const source = editorAt(size, inFrame);
    ok(source, { type: 'copy', ids: ['two'] });
    const target = editorOn(loaded(edit(nodes(31, true)), [], tokens));
    step(target, { type: 'deleteNodes', ids: ['other'] });
    ok(target, { type: 'setSelection', ids: ['in'] });
    const text = source.query({ type: 'clipboard' }) as string;
    const [copy] = step(target, { type: 'paste', text });
    expect(at(target, copy!).parent).toBe('in');
    saves(target);
    return overridesOf(target, copy!);
  };
  const kept = (size: number) => records({ [DEEP]: { size } }).overrides;
  const type = (compact: number, large: number) => variables([numberOf('type', compact, large)]);

  it('a paste in place compares with the values of now, not of the copy', () => {
    for (const [size, left] of [
      [20, kept(20)],
      [25, undefined],
    ] as const) {
      const editor = editorAt(size, true);
      ok(editor, { type: 'copy', ids: ['two'] });
      const change = { type: 'updateVariable', id: 'type', values: { comfy: 25 } };
      step(editor, change);
      step(editor, { type: 'deleteNodes', ids: ['other'] });
      ok(editor, { type: 'setSelection', ids: ['in'] });
      const [copy] = step(editor, { type: 'paste' });
      expect(overridesOf(editor, copy!)).toEqual(left);
      saves(editor);
    }
  });

  it('a paste after the variable changed shows what was set, whatever was copied', () => {
    const at2 = (size: number, inFrame: boolean) =>
      nodes(size, inFrame).map((node) =>
        node.id === 'label'
          ? { ...node, opacity: 0.5, ...boundBy({ fontSize: 'type', opacity: 'dim' }) }
          : node,
      );
    const tokens = variables([numberOf('type', 10, 20), numberOf('dim', 0.5, 0.6)]);
    const values = [
      ...[
        [10, 20],
        [12, 20],
        [12, 25],
        [25, 10],
        [20, 10],
      ],
    ] as const;
    let [kept, dropped] = [0, 0];
    for (const [compact, large] of values) {
      for (const ids of [['two'], ['button', 'two'], ['button', 'card', 'two'], ['button', 'in']]) {
        for (const size of [10, 12, 20, 25]) {
          for (const inFrame of [true, false]) {
            const editor = editorOn(loaded(at2(size, inFrame), [], tokens));
            const own = overridePath(['btn', 'text2']);
            const set = { type: 'setInstanceOverride', id: 'two', node: own };
            step(editor, { ...set, props: { opacity: compact / 50 } });
            ok(editor, { type: 'copy', ids });
            ok(editor, { type: 'updateVariable', id: 'type', values: { compact, comfy: large } });
            const dim = { compact: compact / 50, comfy: large / 50 };
            ok(editor, { type: 'updateVariable', id: 'dim', values: dim });
            step(editor, { type: 'deleteNodes', ids: ['other'] });
            const before = doc(editor).nodes;
            step(editor, { type: 'paste' });
            const added = Object.values(doc(editor).nodes).filter(({ id }) => !(id in before));
            const what = `${compact} ${large} ${ids.join()} ${size} ${inFrame}`;
            const copy = added.find(
              (node): node is InstanceNodeV8 =>
                node.type === 'instance' && doc(editor).nodes[node.parent]?.type !== 'symbol',
            );
            if (copy === undefined) {
              // A component edited since the copy: the copy is detached, with the look it had.
              const text = added.find(
                (node): node is TextNodeV8 =>
                  node.type === 'text' && doc(editor).nodes[node.parent]?.type !== 'symbol',
              )!;
              expect(text.runs[0]!.size, what).toBe(size);
              expect(text.opacity, what).toBeCloseTo(compact / 50);
              continue;
            }
            const [btn] = (at(editor, copy.symbol) as NodeV8 & { children: string[] }).children;
            const button = at(editor, btn!) as InstanceNodeV8;
            const [label] = (at(editor, button.symbol) as NodeV8 & { children: string[] }).children;
            const key = overridePath([btn!, label!]);
            const shown = () => layerTypography(doc(editor), copy.id, key)!.text;
            const held = overridesOf(editor, copy.id)?.[key];
            expect(shown().runs[0]!.size, what).toBe(size);
            // The answer's text is without the opacity of the override.
            expect(held?.opacity ?? shown().opacity, what).toBeCloseTo(compact / 50);
            if (held !== undefined) {
              step(editor, { type: 'resetInstanceOverrides', id: copy.id, node: key });
              if (held.typography !== undefined) {
                expect(shown().runs[0]!.size, what).not.toBe(size);
                kept += 1;
              } else dropped += 1;
              if (held.opacity !== undefined) {
                expect(shown().opacity, what).not.toBeCloseTo(compact / 50);
              }
            } else dropped += 1;
            saves(editor);
          }
        }
      }
    }
    expect(Math.min(kept, dropped)).toBeGreaterThan(5);
  });

  it('a linked component shows the variable of the target', () => {
    expect(across(20, (of) => of, type(10, 30))).toEqual(kept(20));
    expect(across(30, (of) => of, type(10, 30))).toBeUndefined();
  });

  it('names that another file crosses, on a layer beside it and on the instance', () => {
    // `type` of the copy is `space` of the target, whose own `type` has other values.
    const crossed = variables([
      { ...numberOf('type', 10, 40), name: 'space' },
      { ...numberOf('space', 10, 20), name: 'type' },
      { ...numberOf('dim', 0.7, 0.7), name: 'dim2' },
      { ...numberOf('dim2', 0.5, 0.5), name: 'dim' },
    ]);
    for (const size of [10, 20, 40]) {
      const more = nodes(size, true).map((node) =>
        node.id === 'two' ? { ...node, opacity: 0.5, ...boundBy({ opacity: 'dim' }) } : node,
      );
      const loose = {
        opacity: 0.7,
        runs: [run('Loose', { size: 10 })],
        ...boundBy({ fontSize: 'type', opacity: 'dim2' }),
      };
      const source = editorOn(
        loaded(
          [...more, text('loose', 'p1', box(0, 300, 50, 20), 'Loose', loose)],
          [],
          variables([
            numberOf('type', 10, 20),
            numberOf('dim', 0.5, 0.5),
            numberOf('dim2', 0.7, 0.7),
          ]),
        ),
      );
      ok(source, { type: 'copy', ids: ['two', 'loose'] });
      const target = editorOn(loaded(nodes(31, true), [], crossed));
      step(target, { type: 'deleteNodes', ids: ['other'] });
      ok(target, { type: 'setSelection', ids: ['in'] });
      const pasted = source.query({ type: 'clipboard' }) as string;
      const [copy, beside] = step(target, { type: 'paste', text: pasted });
      // The linked button keeps the target's `type`, which is 40 here.
      expect(overridesOf(target, copy!)).toEqual(size === 40 ? undefined : kept(size));
      expect(at(target, copy!).bindings).toEqual({ opacity: { variable: 'dim2' } });
      expect(at(target, beside!).bindings).toEqual({
        fontSize: { variable: 'space' },
        opacity: { variable: 'dim' },
      });
      saves(target);
    }
  });

  it('a linked component keeps its own nested one, also beside a copy of that', () => {
    const given = (size: number): Loose[] => [
      ...nodes(size, true),
      symbol('case', box(500, 0, 100, 80), ['nest']),
      instance('nest', 'case', 'card', box(0, 0, 100, 80)),
      instance('three', 'in', 'case', box(0, 0, 100, 80), {
        overrides: {
          [overridePath(['nest', 'btn'])]: { symbol: 'other' },
          [overridePath(['nest', 'btn', 'text2'])]: { typography: { size } },
        },
      }),
    ];
    const both = (size: number) =>
      given(size).map((node) =>
        node.id === 'in' ? { ...node, children: ['two', 'three'] } : node,
      );
    const far = overridePath(['nest', 'btn', 'label']);
    for (const size of [10, 20, 30]) {
      const source = editorOn(loaded(both(size), [], TOKENS));
      ok(source, { type: 'copy', ids: ['button', 'two', 'three'] });
      const text = source.query({ type: 'clipboard' }) as string;
      const target = editorOn(loaded(both(31), [], type(10, 30)));
      step(target, { type: 'deleteNodes', ids: ['other'] });
      ok(target, { type: 'setSelection', ids: ['in'] });
      const made = step(target, { type: 'paste', text }).map((id) => at(target, id));
      const now = (symbol: string) =>
        (made.find((node) => node.type === 'instance' && node.symbol === symbol) as InstanceNodeV8)
          .overrides;
      // The document's button is shown, where the label is 30.
      expect(now('card')).toEqual(size === 30 ? undefined : kept(size));
      expect(now('case')).toEqual(size === 30 ? undefined : records({ [far]: { size } }).overrides);
      saves(target);
    }
  });

  it('a component that the copied instance names itself is the copy', () => {
    // `two` shows a copied button in place of `plain`, and in it the missing one.
    for (const size of [10, 20, 30]) {
      const given = [
        ...nodes(size, true).filter(({ id }) => id !== 'btn' && id !== 'card' && id !== 'two'),
        symbol('mid', box(500, 0, 100, 40), ['slot']),
        instance('slot', 'mid', 'button', box(0, 0, 100, 40)),
        symbol('plain', box(700, 0, 100, 40), []),
        symbol('card', box(200, 0, 100, 80), ['btn']),
        instance('btn', 'card', 'plain', box(0, 40, 100, 40)),
        instance('two', 'in', 'card', box(0, 0, 100, 80), {
          overrides: {
            btn: { symbol: 'mid' },
            [overridePath(['btn', 'slot'])]: { symbol: 'other' },
            [overridePath(['btn', 'slot', 'text2'])]: { typography: { size } },
          },
        }),
      ];
      const source = editorOn(loaded(given, [], TOKENS));
      ok(source, { type: 'copy', ids: ['button', 'mid', 'two'] });
      const text = source.query({ type: 'clipboard' }) as string;
      const target = editorOn(loaded(given, [], type(10, 30)));
      step(target, { type: 'deleteNodes', ids: ['other'] });
      ok(target, { type: 'setSelection', ids: ['in'] });
      const made = step(target, { type: 'paste', text }).map((id) => at(target, id));
      const two = made.find((node) => node.type === 'instance')!;
      const records2 = Object.values(overridesOf(target, two.id)!).filter((one) => one.typography);
      // The copies bring their own variable, which is 20 here.
      expect(records2).toEqual(size === 20 ? [] : [{ typography: { size } }]);
      saves(target);
    }
  });

  it('an instance detached inside a detached one leaves the mode around it', () => {
    const modes = [...TOKENS.modes, { id: 'large', name: 'Large' }];
    const values = { compact: 10, comfy: 20, large: 40 };
    for (const size of [10, 20]) {
      const base = nodes(size, true).filter(({ id }) => id !== 'in' && id !== 'two');
      const source = editorOn(
        loaded(
          [
            ...base,
            symbol('wrap', box(500, 0, 100, 80), ['nest']),
            instance('nest', 'wrap', 'card', box(0, 0, 100, 80), { variableMode: 'large' }),
            symbol('outer', box(700, 0, 100, 80), ['mid'], comfy),
            instance('mid', 'outer', 'wrap', box(0, 0, 100, 80), { variableMode: 'large' }),
            instance('two', 'p1', 'outer', box(200, 100, 100, 80), {
              overrides: {
                [overridePath(['mid', 'nest', 'btn'])]: { symbol: 'other' },
                [overridePath(['mid', 'nest', 'btn', 'text2'])]: { typography: { size } },
              },
            }),
          ],
          [],
          { ...TOKENS, modes, items: [{ ...numberOf('type', 10, 20), values }] },
        ),
      );
      ok(source, { type: 'copy', ids: ['two'] });
      const text = source.query({ type: 'clipboard' }) as string;
      const known = base.filter(({ id }) => id !== 'other' && id !== 'text2');
      const target = editorOn(loaded(known, [], type(10, 20)));
      const before = doc(target).nodes;
      step(target, { type: 'paste', text });
      const added = Object.values(doc(target).nodes).filter(({ id }) => !(id in before));
      const inner = added.find((node) => node.type === 'instance')!;
      expect(overridesOf(target, inner.id)).toEqual(left(size));
      saves(target);
    }
  });

  it('two missing components, one shown in the other', () => {
    const label = (id: string, parent: string, more: object): Loose => ({
      ...text(id, parent, box(10, 10, 50, 20), 'Label', {
        ...{ opacity: 0.5, runs: [run('Label', { size: 10 })] },
        ...more,
      }),
      name: 'label',
    });
    const nested = (id: string, parent: string, of: string): Loose => ({
      ...instance(id, parent, of, box(0, 0, 100, 40)),
      name: 'inner',
    });
    const given = (opacity: number, size: number, words: boolean): Loose[] => [
      symbol('plain', box(0, 0, 100, 40), ['tp']),
      label('tp', 'plain', {}),
      symbol('lost0', box(150, 0, 100, 40), ['tl']),
      label('tl', 'lost0', boundBy({ fontSize: 'type', opacity: 'dim' })),
      symbol('card', box(300, 0, 100, 40), ['sc']),
      nested('sc', 'card', 'plain'),
      symbol('lost1', box(450, 0, 100, 40), ['sl']),
      nested('sl', 'lost1', 'plain'),
      symbol('case', box(600, 0, 100, 40), ['sk']),
      instance('sk', 'case', 'card', box(0, 0, 100, 40)),
      frame('in', 'p1', box(0, 300, 200, 200), [], comfy),
      instance('two', 'p1', 'case', box(0, 100, 100, 40), {
        overrides: {
          sk: { symbol: 'lost1' },
          [overridePath(['sk', 'sl'])]: { symbol: 'lost0' },
          [overridePath(['sk', 'sl', 'tl'])]: { opacity, typography: { size } },
        },
        textOverrides: words
          ? { [overridePath(['sk', 'sl', 'tl'])]: { runs: [run('Label', { size: 20 })] } }
          : {},
      }),
    ];
    const tokens = variables([numberOf('type', 10, 20), numberOf('dim', 0.5, 0.6)]);
    // 0.6 and 20 are what `lost0` shows in the frame, 0.5 what `plain` does.
    for (const [opacity, size, words] of [
      [0.6, 31, true],
      [0.5, 31, true],
      [0.65, 20, true],
      [0.6, 10, true],
      [0.6, 20, false],
      [0.6, 10, false],
    ] as const) {
      const editor = editorOn(loaded(given(opacity, size, words), [], tokens));
      ok(editor, { type: 'copy', ids: ['two'] });
      step(editor, { type: 'deleteNodes', ids: ['lost1', 'lost0'] });
      ok(editor, { type: 'setSelection', ids: ['in'] });
      const [copy] = step(editor, { type: 'paste' });
      const key = overridePath(['sk', 'sc', 'tp']);
      const copied = at(editor, copy!) as InstanceNodeV8;
      // The words of size 20 are kept too, so a record of 20 says nothing over them.
      const runs = { runs: [run('Label', { size: 20 })] };
      expect(copied.textOverrides).toEqual(words ? { [key]: runs } : {});
      const over = {
        ...(opacity === 0.5 ? {} : { opacity }),
        ...(size === (words ? 20 : 10) ? {} : { typography: { size } }),
      };
      expect(copied.overrides).toEqual({ [key]: over });
      saves(editor);
    }
  });

  it('a component that stays, inside a missing one', () => {
    const inner = (id: string, parent: string, of: string, more: object = {}): Loose => ({
      ...instance(id, parent, of, box(0, 0, 100, 40), more),
      name: 'inner',
    });
    const holding = (id: string, of: string, more: object = {}, own: object = {}): Loose[] => [
      symbol(id, box(0, 0, 100, 40), [`${id}-in`], own as Record<string, unknown>),
      inner(`${id}-in`, id, of, more),
    ];
    const mine = { opacity: 0.6, typography: { size: 20 } };
    const words = { runs: [run('Own', { size: 31 })] };
    const cases = [
      // `lost2` shows 0.6 and 20 by its mode, or what the instance in it stores.
      { lost2: comfy, stored: {}, override: mine, text: {} },
      { lost2: {}, stored: { overrides: { tp: mine } }, override: mine, text: {} },
      {
        ...{ lost2: {}, stored: { textOverrides: { tp: words } } },
        ...{ override: { opacity: 0.6 }, text: words },
      },
    ];
    for (const { lost2, stored, override, text: own } of cases) {
      const key = overridePath(['hull-in', 'lost1-in', 'lost2-in', 'tp']);
      const label = {
        ...{ opacity: 0.5, runs: [run('Label', { size: 10 })] },
        ...boundBy({ fontSize: 'type', opacity: 'dim' }),
      };
      const given = [
        symbol('plain', box(0, 0, 100, 40), ['tp']),
        text('tp', 'plain', box(10, 10, 50, 20), 'Label', label),
        ...holding('card', 'plain'),
        ...holding('case', 'card'),
        ...holding('hull', 'case'),
        ...holding('lost1', 'card'),
        ...holding('lost2', 'plain', stored, lost2),
        instance('two', 'p1', 'hull', box(0, 100, 100, 40), {
          overrides: {
            'hull-in': { symbol: 'lost1' },
            [overridePath(['hull-in', 'lost1-in'])]: { symbol: 'lost2' },
            [key]: override,
          },
          textOverrides: 'runs' in own ? { [key]: own } : {},
        }),
      ];
      const tokens = variables([numberOf('type', 10, 20), numberOf('dim', 0.5, 0.6)]);
      const editor = editorOn(loaded(given, [], tokens));
      ok(editor, { type: 'copy', ids: ['two'] });
      step(editor, { type: 'deleteNodes', ids: ['lost1', 'lost2'] });
      const [copy] = step(editor, { type: 'paste' });
      const now = overridePath(['hull-in', 'case-in', 'card-in', 'tp']);
      for (const id of ['two', copy!]) {
        const node = at(editor, id) as InstanceNodeV8;
        expect(node.overrides, id).toEqual({ [now]: override });
        expect(node.textOverrides, id).toEqual('runs' in own ? { [now]: own } : {});
      }
      saves(editor);
    }
  });

  it('goes where the other fields go when a nested instance has values of its own there', () => {
    // A limit of the carry of V-122: the outer instance is compared before the nested one is carried,
    // or with keys that a copied component does not take. V172-K1 gives the record the same way.
    const nested = (id: string, parent: string, of: string, more: object = {}): Loose =>
      instance(id, parent, of, box(0, 0, 100, 40), more);
    const label = (id: string, parent: string): Loose => ({
      ...text(id, parent, box(10, 10, 50, 20), 'Label', { runs: [run('Label', { size: 20 })] }),
      name: 'label',
    });
    const value = (opacity: number, size: number) => ({ opacity, typography: { size } });
    const base = [
      symbol('plain', box(0, 0, 100, 40), ['tp']),
      label('tp', 'plain'),
      symbol('lost', box(0, 0, 100, 40), ['tl']),
      label('tl', 'lost'),
      symbol('mid', box(0, 0, 100, 40), ['m']),
      { ...nested('m', 'mid', 'plain'), name: 'inner' },
      symbol('card', box(0, 0, 100, 40), ['c']),
    ];
    const deleted = editorOf([
      ...base,
      symbol('lost2', box(0, 0, 100, 40), ['l']),
      { ...nested('l', 'lost2', 'plain'), name: 'inner' },
      nested('c', 'card', 'mid', {
        overrides: { m: { symbol: 'lost' }, [overridePath(['m', 'tl'])]: value(0.3, 9) },
      }),
      nested('two', 'p1', 'card', {
        overrides: { c: { symbol: 'lost2' }, [overridePath(['c', 'l', 'tp'])]: value(1, 20) },
      }),
    ]);
    step(deleted, { type: 'deleteNodes', ids: ['lost', 'lost2'] });
    expect(overridesOf(deleted, 'c')).toEqual({ [overridePath(['m', 'tp'])]: value(0.3, 9) });
    expect(overridesOf(deleted, 'two')).toBeUndefined();

    const pasted = editorOf([
      ...base,
      nested('c', 'card', 'mid', { overrides: { [overridePath(['m', 'tp'])]: value(0.5, 9) } }),
      nested('two', 'p1', 'card', {
        overrides: {
          c: { symbol: 'mid' },
          [overridePath(['c', 'm'])]: { symbol: 'lost' },
          [overridePath(['c', 'm', 'tl'])]: value(0.5, 9),
        },
      }),
    ]);
    ok(pasted, { type: 'copy', ids: ['mid', 'two'] });
    step(pasted, { type: 'deleteNodes', ids: ['lost'] });
    const two = step(pasted, { type: 'paste' }).find((id) => at(pasted, id).type === 'instance')!;
    const left = Object.values(overridesOf(pasted, two)!);
    expect(left.map((one) => Object.keys(one))).toEqual([['symbol']]);
    saves(pasted);
  });

  it('is compared with a linked component as it was copied', () => {
    // A limit of the carry of V-122 for every field, as the test above. Only an editor that draws
    // its own IDs links a component edited since the copy.
    const label = (id: string, parent: string, size: number): Loose => ({
      ...text(id, parent, box(10, 10, 50, 20), 'Label', { runs: [run('Label', { size })] }),
      name: 'label',
    });
    const value = { opacity: 0.5, typography: { size: 22 } };
    const given = [
      symbol('plain', box(0, 0, 100, 40), ['tp']),
      { ...label('tp', 'plain', 22), opacity: 0.5 },
      symbol('lost', box(0, 0, 100, 40), ['tl']),
      label('tl', 'lost', 10),
      symbol('card', box(0, 0, 100, 40), ['c']),
      instance('c', 'card', 'plain', box(0, 0, 100, 40)),
      instance('two', 'p1', 'card', box(0, 100, 100, 40), {
        overrides: { c: { symbol: 'lost' }, [overridePath(['c', 'tl'])]: value },
      }),
    ];
    const editor = createEditor({ document: loaded(given), textLayout: createFakeTextLayout() });
    ok(editor, { type: 'copy', ids: ['two'] });
    step(editor, { type: 'setTextStyle', id: 'tp', start: 0, end: 5, style: { size: 20 } });
    step(editor, { type: 'setNodeProps', id: 'tp', props: { opacity: 1 } });
    step(editor, { type: 'deleteNodes', ids: ['lost'] });
    const [copy] = step(editor, { type: 'paste' });
    expect(overridesOf(editor, 'two')).toEqual({ [overridePath(['c', 'tp'])]: value });
    expect((at(editor, copy!) as InstanceNodeV8).symbol).toBe('card');
    expect(overridesOf(editor, copy!)).toBeUndefined();
    saves(editor);
  });

  it('stays under a key that names nothing where a nested instance named the missing one', () => {
    // The last limit of the contract's section 12, for every field.
    const label = (id: string, parent: string): Loose => ({
      ...text(id, parent, box(10, 10, 50, 20), 'Label'),
      name: 'label',
    });
    const value = { opacity: 0.7, typography: { size: 13 } };
    const editor = editorOf([
      ...['A', 'B', 'C'].flatMap((id) => [
        symbol(id, box(0, 0, 100, 40), [`t${id}`]),
        label(`t${id}`, id),
      ]),
      symbol('mid', box(0, 0, 100, 40), ['i']),
      instance('i', 'mid', 'A', box(0, 0, 100, 40)),
      symbol('card', box(0, 0, 100, 40), ['b']),
      instance('b', 'card', 'mid', box(0, 0, 100, 40), { overrides: { i: { symbol: 'B' } } }),
      instance('two', 'p1', 'card', box(0, 100, 100, 40), {
        overrides: {
          [overridePath(['b', 'i'])]: { symbol: 'C' },
          [overridePath(['b', 'i', 'tC'])]: value,
        },
      }),
    ]);
    step(editor, { type: 'deleteNodes', ids: ['B', 'C'] });
    expect(overridesOf(editor, 'two')).toEqual({ [overridePath(['b', 'i', 'tB'])]: value });
    const shown = layerTypography(doc(editor), 'two', overridePath(['b', 'i', 'tA']))!;
    expect(shown.record).toBeNull();
    saves(editor);
  });

  it('a mode that the target lacks goes, and the place decides', () => {
    const named = (mode: string) => ({
      ...TOKENS,
      modes: TOKENS.modes.map((one) => (one.id === mode ? { ...one, name: 'Large' } : one)),
    });
    const compact = (of: Loose[]) =>
      of.map((node) => (node.id === 'in' ? { ...node, variableMode: 'compact' } : node));
    expect(across(20, compact, named('comfy'), false)).toEqual(kept(20));
    expect(across(10, compact, named('comfy'), false)).toBeUndefined();
  });

  it('a place in a mode that only the target has', () => {
    const extra = {
      ...{ mode: 'compact', modes: [...TOKENS.modes, { id: 'extra', name: 'Extra' }] },
      items: TOKENS.items.map((item) => {
        const { values, ...rest } = item as { values: object };
        return { ...rest, values: { ...values, extra: 40 } };
      }),
    };
    const inExtra = (of: Loose[]) =>
      of.map((node) => (node.id === 'in' ? { ...node, variableMode: 'extra' } : node));
    expect(across(10, inExtra, extra)).toEqual(kept(10));
    expect(across(40, inExtra, extra)).toBeUndefined();
  });

  it('a copied component brings its variable, its mode and that of a copied frame', () => {
    for (const [size, left] of [
      [10, true],
      [20, false],
    ] as const) {
      const source = editorAt(size, true);
      ok(source, { type: 'copy', ids: ['button', 'card', 'in'] });
      const text = source.query({ type: 'clipboard' }) as string;
      // Neither has `other`; the second has other modes and a variable of the same ID.
      const more = {
        ...type(1, 2),
        modes: [
          { id: 'comfy', name: 'A' },
          { id: 'compact', name: 'B' },
        ],
      };
      for (const tokens of [null, more]) {
        const target = editorOn(loaded([], [], tokens));
        const made = step(target, { type: 'paste', text });
        const holder = made.map((id) => at(target, id)).find((node) => node.type === 'frame')!;
        const [two] = (holder as NodeV8 & { children: string[] }).children;
        const now = Object.values(overridesOf(target, two!) ?? {});
        expect(now).toEqual(left ? [{ typography: { size } }] : []);
        saves(target);
      }
    }
  });

  it('a nested instance that stays one in a detached one', () => {
    for (const where of ['in', 'two', 'wrap', 'inside', 'nest']) {
      for (const size of [10, 20]) {
        const made = (id: string) => (id === where ? comfy : {});
        const base = nodes(size, true).filter(({ id }) => id !== 'in' && id !== 'two');
        const source = editorOn(
          loaded(
            [
              ...base,
              symbol('wrap', box(500, 0, 100, 80), ['inside'], made('wrap')),
              frame('inside', 'wrap', box(0, 0, 100, 80), ['nest'], made('inside')),
              instance('nest', 'inside', 'card', box(0, 0, 100, 80), made('nest')),
              frame('in', 'p1', box(200, 100, 200, 200), ['two'], made('in')),
              instance('two', 'in', 'wrap', box(0, 0, 100, 80), {
                ...made('two'),
                overrides: {
                  [overridePath(['nest', 'btn'])]: { symbol: 'other' },
                  [overridePath(['nest', 'btn', 'text2'])]: { typography: { size } },
                },
              }),
            ],
            [],
            TOKENS,
          ),
        );
        ok(source, { type: 'copy', ids: ['in'] });
        const text = source.query({ type: 'clipboard' }) as string;
        // The target has the button and the card, so the instance of the card stays one.
        const target = editorOn(
          loaded(
            base.filter(({ id }) => id !== 'other' && id !== 'text2'),
            [],
            TOKENS,
          ),
        );
        const before = doc(target).nodes;
        step(target, { type: 'paste', text });
        const added = Object.values(doc(target).nodes).filter(({ id }) => !(id in before));
        const inner = added.find((node) => node.type === 'instance')!;
        expect(overridesOf(target, inner.id), `${where} ${size}`).toEqual(left(size));
        saves(target);
      }
    }
  });

  it('a mode that goes inside a detached one leaves the mode around it', () => {
    for (const size of [10, 20]) {
      const base = nodes(size, true).filter(({ id }) => id !== 'in' && id !== 'two');
      const large = {
        ...TOKENS,
        modes: [...TOKENS.modes, { id: 'large', name: 'Large' }],
        items: [{ ...numberOf('type', 10, 20), values: { compact: 10, comfy: 20, large: 40 } }],
      };
      const source = editorOn(
        loaded(
          [
            ...base,
            symbol('wrap', box(500, 0, 100, 80), ['inside'], comfy),
            frame('inside', 'wrap', box(0, 0, 100, 80), ['nest'], { variableMode: 'large' }),
            instance('nest', 'inside', 'card', box(0, 0, 100, 80)),
            instance('two', 'p1', 'wrap', box(200, 100, 100, 80), {
              overrides: {
                [overridePath(['nest', 'btn'])]: { symbol: 'other' },
                [overridePath(['nest', 'btn', 'text2'])]: { typography: { size } },
              },
            }),
          ],
          [],
          large,
        ),
      );
      ok(source, { type: 'copy', ids: ['two'] });
      const text = source.query({ type: 'clipboard' }) as string;
      const known = base.filter(({ id }) => id !== 'other' && id !== 'text2');
      const target = editorOn(loaded(known, [], type(10, 20)));
      const before = doc(target).nodes;
      step(target, { type: 'paste', text });
      const added = Object.values(doc(target).nodes).filter(({ id }) => !(id in before));
      const inner = added.find((node) => node.type === 'instance')!;
      // The detached frame keeps `comfy`, where the label shows 20.
      expect(overridesOf(target, inner.id)).toEqual(left(size));
      saves(target);
    }
  });

  it('a replaced layer gives the mode of its place', () => {
    for (const size of [10, 20]) {
      const editor = editorOn(
        loaded(
          [...nodes(size, true), frame('spot', 'in', box(100, 0, 20, 20), [])].map((node) =>
            node.id === 'in' ? { ...node, children: ['two', 'spot'] } : node,
          ),
          [],
          TOKENS,
        ),
      );
      ok(editor, { type: 'copy', ids: ['two'] });
      step(editor, { type: 'deleteNodes', ids: ['other'] });
      const [copy] = step(editor, { type: 'pasteReplace', ids: ['spot'] });
      expect(overridesOf(editor, copy!)).toEqual(left(size));
      saves(editor);
    }
  });
});

describe('V172-A08 random commands', () => {
  it('leave a document that saves, and a scene as a fresh one', { timeout: 30_000 }, () => {
    const seen = new Map<string, number>();
    for (let seed = 1; seed <= 25; seed += 1) {
      const random = mulberry32(seed);
      const pick = <T>(of: readonly T[]): T => of[Math.floor(random() * of.length)]!;
      const more = [
        symbol('other', box(300, 0, 100, 40), ['text2']),
        { ...text('text2', 'other', box(10, 10, 50, 20), 'Label', inStyle(HEAD)), name: 'label' },
      ];
      const nodes = [...card(records({ label: boundTo(HEAD) })), ...more];
      const stages = [onStage(editorOf(nodes)), onStage(editorOf(button(), [TALL]))];
      for (let turn = 0; turn < 30; turn += 1) {
        const stage = pick([stages[0]!, stages[0]!, stages[1]!]);
        const { editor } = stage;
        const of = Object.values(doc(editor).nodes);
        const ofType = (type: string) => of.filter((node) => node.type === type);
        if (ofType('instance').length === 0) {
          ok(editor, { type: 'createInstance', symbol: pick(ofType('symbol')).id });
          continue;
        }
        const target = pick(ofType('instance'));
        const texts = ofType('text').map(({ id }) => id);
        const keys = [
          ...texts,
          ...ofType('instance').flatMap(({ id }) => texts.map((one) => overridePath([id, one]))),
        ].filter((key) => layerTypography(doc(editor), target.id, key) !== null);
        const place = { id: target.id, node: pick(keys) ?? 'none' };
        const style = pick(doc(editor).textStyles ?? [])?.id ?? 'none';
        const roots = doc(editor).pages[0]!.children;
        const command = pick<() => object>([
          () => ({ type: 'setInstanceTypography', ...place, typography: { style } }),
          () => ({
            ...{ type: 'setInstanceTypography', ...place },
            typography: pick([null, { size: pick([9, 20, 30]) }, { weight: 400 }, { style: null }]),
          }),
          () => ({ type: 'setInstanceOverride', ...place, props: { opacity: random() } }),
          () => ({ type: 'setInstanceText', ...place, runs: [run('New', { size: 12 })] }),
          () => ({ type: 'clearInstanceText', ...place }),
          () => ({ type: 'swapInstance', id: target.id, symbol: pick(ofType('symbol')).id }),
          () => ({ type: 'duplicateNodes', ids: [pick(roots)] }),
          () => ({ type: 'detachInstances', ids: [target.id] }),
          () => ({ type: 'updateTextStyle', id: style, style: { size: pick([10, 30, 44]) } }),
          () => ({ type: 'removeTextStyle', id: style }),
          () => ({ type: 'createTextStyle', name: 'New', style: freed(boundTo(HEAD)) }),
          () => ({ type: 'undo' }),
          () => {
            const from = pick(stages).editor;
            ok(from, { type: 'copy', ids: [pick(doc(from).pages[0]!.children)] });
            return { type: 'paste', text: from.query({ type: 'clipboard' }) as string };
          },
        ])() as { type: string };
        if (of.length > 60 && ['duplicateNodes', 'paste'].includes(command.type)) continue;
        const what = `${seed}.${turn} ${JSON.stringify(command).slice(0, 200)}`;
        if (send(editor, command).ok) seen.set(command.type, (seen.get(command.type) ?? 0) + 1);
        saves(editor);
        fresh(stage, what);
      }
    }
    expect(seen.size).toBe(12);
    expect(Math.min(...seen.values())).toBeGreaterThan(5);
  });
});
