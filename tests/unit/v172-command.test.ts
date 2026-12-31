import {
  overridePath,
  serializeDocument,
  type InstanceNodeV8,
  type NamedTextStyle,
  type OverrideTypography,
  type TextNodeV8,
} from '@vector-studio/model';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  layerTypography,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { expansionOf } from '../support/v124-layout.js';
import { editorOn, fresh, onStage } from '../support/v147-instances.js';
import {
  bound,
  comfy,
  depth,
  doc,
  instance,
  ok,
  run as send,
  step,
  symbol,
  TOKENS,
} from '../support/v147-numbers.js';
import {
  autoLayout,
  box,
  frame,
  sizing,
  text,
  type Loose,
} from '../support/v78-layout-documents.js';
import {
  boundTo,
  button,
  freed,
  HEAD,
  inStyle,
  loaded,
  nodesShown,
  oracle,
  records,
  run,
  TALL,
} from '../support/v172-typography.js';

// V-172 contract (docs/plans/viz-v172-instance-text-style-overrides-contract.md), unit U2: the
// command `setInstanceTypography` (A07) and the layout around the text it changes (A05).

type Given = Extract<Command, { type: 'setInstanceTypography' }>['typography'];

const editorOf = (nodes: readonly Loose[], styles: readonly NamedTextStyle[] = [HEAD, TALL]) =>
  editorOn(loaded(nodes, styles));
const set = (typography: unknown, node = 'label', id = 'one') => ({
  type: 'setInstanceTypography',
  ...{ id, node, typography },
});
const stored = (editor: Editor, node = 'label', id = 'one') =>
  (doc(editor).nodes[id] as InstanceNodeV8).overrides?.[node];
const recordOf = (editor: Editor, node = 'label', id = 'one') =>
  stored(editor, node, id)?.typography;
const shown = (editor: Editor, node = 'label', id = 'one') =>
  layerTypography(doc(editor), id, node)!;
/** One undo step that leaves `record`, in a document that saves and loads as it is. */
function gives(editor: Editor, typography: unknown, record: OverrideTypography | undefined) {
  step(editor, set(typography));
  expect(recordOf(editor), JSON.stringify(typography)).toEqual(record);
  const now = doc(editor);
  expect(loadedAgain(now)).toEqual(now);
  if (record !== undefined) {
    // The key order of the format (S1).
    expect(Object.keys(recordOf(editor)!)).toEqual(
      Object.keys(recordOf(editorOn(JSON.parse(serializeDocument(now)) as object))!),
    );
  }
}
const loadedAgain = (now: ReturnType<typeof doc>) =>
  doc(editorOn(JSON.parse(serializeDocument(now)) as object));
function changesNothing(editor: Editor, command: unknown) {
  const [before, steps] = [doc(editor), depth(editor)];
  ok(editor, command);
  expect(doc(editor), JSON.stringify(command)).toBe(before);
  expect(depth(editor)).toBe(steps);
}
describe('V172-A07 values', () => {
  it('sets, changes and removes one key at a time', () => {
    const editor = editorOf(button());
    gives(editor, { size: 24 }, { size: 24 });
    gives(editor, { weight: 700 }, { size: 24, weight: 700 });
    gives(editor, { size: 30, family: 'Lora' }, { family: 'Lora', size: 30, weight: 700 });
    gives(editor, { family: null, weight: null }, { size: 30 });
    gives(editor, { size: null }, undefined);
    expect(doc(editor).nodes.one).not.toHaveProperty('overrides');
  });

  it('stores no value equal to what is beneath, and removes an emptied record', () => {
    const same = { family: 'Inter', size: 20, weight: 400, italic: false };
    const editor = editorOf(button());
    changesNothing(editor, set({ ...same, letterSpacing: 0, lineHeight: 1 }));
    changesNothing(editor, set({ size: null }));
    changesNothing(editor, set({ style: null }));
    changesNothing(editor, set(null));
    gives(editor, { ...same, italic: true }, { italic: true });
    gives(editor, { italic: false }, undefined);
    // Over a bold component 400 is a value of its own.
    const bold = editorOf(button({}, { runs: [run('Label', { weight: 700, italic: true })] }));
    gives(bold, { weight: 400, italic: false }, { weight: 400, italic: false });
    expect(shown(bold).text.runs[0]).not.toHaveProperty('weight');
  });

  it('keeps a value while one run beneath differs from it', () => {
    const runs = [run('One '), run('two', { size: 30 })];
    const editor = editorOf(button({}, { runs }));
    gives(editor, { size: 30, family: 'Inter' }, { size: 30 });
    expect(shown(editor).text.runs).toEqual([run('One two', { size: 30 })]);
  });

  it('a letter spacing of 0 stands over a run’s own', () => {
    const editor = editorOf(
      button({}, { runs: [run('One '), run('two', { letterSpacing: 0.1 })] }),
    );
    gives(editor, { letterSpacing: 0 }, { letterSpacing: 0 });
    expect(shown(editor).text.runs).toEqual([run('One two')]);
  });

  it('judges a line height and its px value as one', () => {
    const px = { lineHeight: 1.2, lineHeightPx: 24 };
    const editor = editorOf(button({}, px));
    gives(editor, { lineHeight: 1.2 }, { lineHeight: 1.2 });
    expect(shown(editor).text).toMatchObject({ lineHeight: 1.2 });
    expect(shown(editor).text).not.toHaveProperty('lineHeightPx');
    gives(editor, { lineHeight: 1.5, lineHeightPx: 24 }, { lineHeight: 1.5, lineHeightPx: 24 });
    // A bare line height takes the px value of the record away.
    gives(editor, { lineHeight: 1.6 }, { lineHeight: 1.6 });
    gives(editor, { lineHeightPx: 30 }, { lineHeight: 1.6, lineHeightPx: 30 });
    gives(editor, { lineHeight: null }, { lineHeightPx: 30 });
    gives(editor, px, undefined);
  });

  it('is typed: a value or null for each key', () => {
    expectTypeOf<{ size: null; weight: 700 }>().toExtend<Given>();
    expectTypeOf<{ size: string }>().not.toExtend<Given>();
    expectTypeOf<{ typography: object }>().not.toExtend<
      Extract<Command, { type: 'setInstanceOverride' }>['props']
    >();
  });
});

describe('V172-A07 a text style', () => {
  it('binds with all its values, and is let go with them', () => {
    const editor = editorOf(button());
    gives(editor, { style: 'head' }, boundTo(HEAD));
    expect(shown(editor).style).toBe('head');
    changesNothing(editor, set({ style: 'head' }));
    gives(editor, { style: 'tall' }, boundTo(TALL));
    // The family and the letter spacing of the style are the component's.
    gives(editor, { style: null }, { size: 14, lineHeight: 1.2, lineHeightPx: 24 });
    expect(shown(editor).style).toBeNull();
  });

  it('a value set on a bound record frees it and keeps the others', () => {
    const editor = editorOf(button());
    ok(editor, set({ style: 'head' }));
    gives(editor, { size: 44 }, { ...freed(boundTo(HEAD)), size: 44 });
    ok(editor, set({ style: 'head' }));
    const { family: _family, ...others } = freed(boundTo(HEAD));
    void _family;
    gives(editor, { family: null }, others);
  });

  it('is not stored where the component has it and looks like it', () => {
    const editor = editorOf(button({}, inStyle(HEAD)));
    changesNothing(editor, set({ style: 'head' }));
    // Another style of the same look is one.
    const twin = { ...HEAD, id: 'twin', name: 'Twin' };
    const other = editorOf(button({}, inStyle(HEAD)), [HEAD, twin]);
    gives(other, { style: 'twin' }, boundTo(twin));
    gives(other, { style: null }, undefined);
    expect(shown(other).style).toBe('head');
  });

  it('is stored over words of another look, also in place of a free record', () => {
    const words = { textOverrides: { label: { runs: [run('Own', { size: 11 })] } } };
    // The letter spacing and the line height are the component's here.
    const forRuns = { family: 'Lora', weight: 700, italic: true } as const;
    const editor = editorOf(button(words, inStyle(HEAD)));
    gives(editor, { style: 'head' }, boundTo(HEAD));
    expect(shown(editor).text.runs).toEqual(inStyle(HEAD, 'Own').runs);
    gives(editor, { size: 12 }, { ...forRuns, size: 12 });
    gives(editor, { style: 'head' }, boundTo(HEAD));
  });
});

describe('V172-A07 the rest of the override', () => {
  it('stays, and keeps the record when another field changes', () => {
    const editor = editorOf(button());
    ok(editor, set({ size: 24 }));
    const props = { opacity: 0.5 };
    step(editor, { type: 'setInstanceOverride', id: 'one', node: 'label', props });
    expect(stored(editor)).toEqual({ opacity: 0.5, typography: { size: 24 } });
    step(editor, {
      ...{ type: 'setInstanceOverride', id: 'one', node: 'label' },
      props: { opacity: 1 },
    });
    expect(stored(editor)).toEqual({ typography: { size: 24 } });
    ok(editor, { type: 'setInstanceOverride', id: 'one', node: 'label', props });
    gives(editor, null, undefined);
    expect(stored(editor)).toEqual(props);
  });

  it('takes a nested key, over what the nested instance stores', () => {
    const deep = overridePath(['btn', 'label']);
    const editor = editorOf([
      ...button(),
      symbol('card', box(200, 0, 100, 80), ['btn']),
      instance('btn', 'card', 'button', box(0, 40, 100, 40), records({ label: boundTo(HEAD) })),
      instance('two', 'p1', 'card', box(200, 100, 100, 80)),
    ]);
    changesNothing(editor, set({ style: 'head' }, deep, 'two'));
    changesNothing(editor, set({ size: HEAD.size }, deep, 'two'));
    step(editor, set({ size: 9 }, deep, 'two'));
    expect(recordOf(editor, deep, 'two')).toEqual({ size: 9 });
    expect(shown(editor, deep, 'two')).toMatchObject({
      style: null,
      record: { ...freed(boundTo(HEAD)), size: 9 },
    });
    // What the component's text has is a value of its own here.
    step(editor, set({ family: 'Inter' }, deep, 'two'));
    expect(recordOf(editor, deep, 'two')).toEqual({ family: 'Inter', size: 9 });
    step(editor, set(null, deep, 'two'));
    expect(shown(editor, deep, 'two').style).toBe('head');
  });
});

describe('V172-A07 under a variable mode', () => {
  it('leaves out the size that the mode of the place gives, not the stored one', () => {
    const label = { runs: [run('Label', { size: 10 })], ...bound({ fontSize: 'type' }) };
    // The label has 10 where its component is and shows 20 here.
    const editor = editorOn(loaded(button(comfy, label), [], TOKENS));
    gives(editor, { size: 10 }, { size: 10 });
    expect(shown(editor).text.runs[0]!.size).toBe(10);
    gives(editor, { size: 20 }, undefined);
    changesNothing(editor, set({ size: 20 }));
    expect(shown(editor).text.runs[0]!.size).toBe(20);
  });
});

describe('V172-A07 failures, in order', () => {
  const nodes = [
    ...button(),
    symbol('card', box(200, 0, 100, 80), ['shape']),
    frame('shape', 'card', box(0, 0, 10, 10), []),
    instance('two', 'p1', 'card', box(200, 100, 100, 80)),
    text('page', 'p1', box(0, 300, 50, 20), 'Page'),
  ];
  const cases: readonly (readonly [object, string, string?])[] = [
    [{ ...set({}), id: 1, node: 2 }, 'editor.invalid-command', '/id'],
    [{ ...set({}), node: 2 }, 'editor.invalid-command', '/node'],
    [set({}, 'x', 'none'), 'editor.invalid-command', '/typography'],
    [set(undefined), 'editor.invalid-command', '/typography'],
    [set([24]), 'editor.invalid-command', '/typography'],
    [set({ color: 1 }, 'x', 'none'), 'editor.invalid-command', '/typography/color'],
    [set({ 'a/b': 1 }), 'editor.invalid-command', '/typography/a~1b'],
    [set({ toString: 1 }), 'editor.invalid-command', '/typography/toString'],
    [set({ size: '24' }), 'editor.invalid-command', '/typography/size'],
    [set({ size: undefined }), 'editor.invalid-command', '/typography/size'],
    [set({ italic: 1 }), 'editor.invalid-command', '/typography/italic'],
    [set({ style: 'head', size: 24 }, 'x', 'none'), 'editor.invalid-command', '/typography/style'],
    [set({ style: null, size: null }), 'editor.invalid-command', '/typography/style'],
    [set({ size: 24 }, 'x', 'none'), 'editor.unknown-node'],
    [set({ size: 24 }, 'x', 'page'), 'editor.not-an-instance'],
    [set({ style: 'none' }, 'x'), 'editor.invalid-override', '/node'],
    [set({ style: 'none' }, 'shape', 'two'), 'editor.not-a-text-node', '/node'],
    [set(null, 'button'), 'editor.not-a-text-node', '/node'],
    [set({ style: 'none' }), 'editor.unknown-style', '/typography/style'],
    [set({ size: 0.4, weight: 450 }), 'document.invalid-field', '/typography/weight'],
    [set({ size: 0 }), 'document.invalid-field', '/typography/size'],
    [set({ size: 4097 }), 'document.invalid-field', '/typography/size'],
    [set({ letterSpacing: 11 }), 'document.invalid-field', '/typography/letterSpacing'],
    [set({ lineHeightPx: 0 }), 'document.invalid-field', '/typography/lineHeightPx'],
    [set({ family: '' }), 'document.invalid-field', '/typography/family'],
    [set({ size: 0.4 }), 'editor.invalid-command', '/typography/size'],
    [
      { type: 'setInstanceOverride', id: 'one', node: 'label', props: { typography: { size: 9 } } },
      'editor.invalid-command',
      '/props/typography',
    ],
  ];
  it.each(cases)('%j', (command, code, path) => {
    const editor = editorOf(nodes);
    const before = doc(editor);
    expect(send(editor, command)).toEqual({ ok: false, code, ...(path ? { path } : {}) });
    expect(doc(editor)).toBe(before);
  });

  it('a size that the scale of the instance takes above 4096', () => {
    const editor = editorOf([...button(), instance('big', 'p1', 'button', box(0, 200, 400, 160))]);
    expect(send(editor, set({ size: 2000 }, 'label', 'big'))).toMatchObject({
      ok: false,
      code: 'editor.invalid-expansion',
    });
    ok(editor, set({ size: 1000 }, 'label', 'big'));
  });
});

describe('V172-A07 random changes', () => {
  it('store the least that shows what was asked', () => {
    const three = [
      run('One ', { letterSpacing: 0.3 }),
      run('two ', { size: 30, weight: 700 }),
      run('three', { italic: true }),
    ];
    const words = { textOverrides: { label: { runs: [run('Own', { size: 24 })] } } };
    let kept = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const random = mulberry32(seed);
      const pick = <T>(of: readonly T[]): T => of[Math.floor(random() * of.length)]!;
      const label = pick([
        {},
        { runs: three },
        { lineHeight: 1.2, lineHeightPx: 24 },
        inStyle(HEAD),
      ]);
      const editor = editorOf(button(pick([{}, words]), label));
      const { text: beneath, style: own } = shown(editor);
      /** What the instance was asked for, by the rules of C1 alone. */
      let asked: Record<string, unknown> = {};
      for (let turn = 0; turn < 8; turn += 1) {
        const all: Record<string, unknown> = {
          ...{ family: pick(['Inter', 'Lora', null]), size: pick([20, 24, 30, null]) },
          ...{ weight: pick([400, 700, null]), italic: pick([true, false, null]) },
          ...{ letterSpacing: pick([0, 0.3, null]), lineHeight: pick([1, 1.2, null]) },
          lineHeightPx: pick([24, 31, null]),
        };
        const keys = Object.keys(all).filter(() => random() < 0.4);
        const patch: Record<string, unknown> =
          random() < 0.3 || keys.length === 0
            ? { style: pick(['head', 'tall', null]) }
            : Object.fromEntries(keys.map((key) => [key, all[key]]));
        ok(editor, set(patch));
        const was = recordOf(editor) ?? {};
        // C2 forgets a key that changes nothing, so the next change starts from what is stored.
        const next = { ...asked, ...patch };
        delete next.style;
        if (typeof patch.lineHeight === 'number' && !('lineHeightPx' in patch)) {
          delete next.lineHeightPx;
        }
        const style = [HEAD, TALL].find(({ id }) => id === patch.style);
        const wanted = Object.fromEntries(
          Object.entries(style === undefined ? next : boundTo(style)).filter(([, v]) => v !== null),
        ) as OverrideTypography;
        const what = `${seed}.${turn} ${JSON.stringify([asked, patch, was])}`;
        const now = shown(editor);
        expect(look(now.text), what).toEqual(look(applied(beneath, wanted)));
        if (Object.keys(was).length === 0) expect(now.style, what).toBe(own);
        else {
          kept += 1;
          expect(now.style, what).toBe(style?.id ?? null);
          // No key can go without a change, line heights together.
          for (const one of was.style === undefined ? Object.keys(was) : []) {
            const less: Record<string, unknown> = { ...was };
            delete less[one];
            if (one.startsWith('lineHeight')) for (const k of LINE) delete less[k];
            expect(look(applied(beneath, less)), `${what} ${one}`).not.toEqual(look(now.text));
          }
        }
        asked = { ...was };
      }
    }
    expect(kept).toBeGreaterThan(150);
  });
  const LINE = ['lineHeight', 'lineHeightPx'];
  const look = ({ runs, letterSpacing, lineHeight, lineHeightPx }: TextNodeV8) => ({
    ...{ letterSpacing, lineHeight, lineHeightPx },
    runs: runs
      .flatMap((one) => [...one.text].map((letter) => ({ ...one, text: letter })))
      .map((one) => ({ ...one, weight: one.weight ?? 400, italic: one.italic ?? false })),
  });
  /** X1 by hand, a letter at a time in `look`. */
  const applied = (beneath: TextNodeV8, record: OverrideTypography): TextNodeV8 => {
    const { letterSpacing, lineHeight, lineHeightPx, style: _style, ...ofRuns } = record;
    void _style;
    const bare = lineHeight !== undefined ? undefined : beneath.lineHeightPx;
    const node: Record<string, unknown> = {
      ...beneath,
      letterSpacing: letterSpacing ?? beneath.letterSpacing,
      lineHeight: lineHeight ?? beneath.lineHeight,
      lineHeightPx: lineHeightPx ?? bare,
      runs: beneath.runs.map((one) => {
        const next: Record<string, unknown> = { ...one, ...ofRuns };
        if (letterSpacing !== undefined) delete next.letterSpacing;
        return next;
      }),
    };
    return node as unknown as TextNodeV8;
  };
});

describe('V172-A05 the layout after the command', () => {
  const hug = { autoLayout: autoLayout({ gap: 5 }), layoutSizing: sizing('hug', 'hug') };
  it('grows an instance that hugs and moves what follows the text', () => {
    const stage = onStage(
      editorOf([
        symbol('button', box(0, 0, 75, 20), ['label', 'more'], hug),
        text('label', 'button', box(0, 0, 50, 20), 'Label'),
        text('more', 'button', box(55, 0, 20, 20), 'Hi'),
        instance('one', 'p1', 'button', box(0, 100, 75, 20), {
          layoutSizing: sizing('hug', 'hug'),
        }),
        instance('other', 'p1', 'button', box(0, 200, 75, 20), {
          layoutSizing: sizing('hug', 'hug'),
        }),
      ]),
    );
    const { editor } = stage;
    const size = (id: string) => {
      const { width, height } = doc(editor).nodes[id]!.frame;
      return [width, height];
    };
    for (const [typography, wanted] of [
      [{ size: 40 }, [125, 40]],
      [{ style: 'head' }, null],
      [null, [75, 20]],
    ] as const) {
      step(editor, set(typography));
      if (wanted !== null) expect(size('one')).toEqual(wanted);
      expect(size('other')).toEqual([75, 20]);
      fresh(stage, JSON.stringify(typography));
      expect(nodesShown(expansionOf(doc(editor), undefined, 'one'))).toEqual(
        nodesShown(expansionOf(oracle(doc(editor), 'one'), undefined, 'one')),
      );
    }
  });
});
