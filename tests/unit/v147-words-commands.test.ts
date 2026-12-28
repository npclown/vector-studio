import type { NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Editor, Modifiers, PagePoint } from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { autoLayout, box, frame, rect, text, type Loose } from '../support/v78-layout-documents.js';
import {
  bind,
  bound,
  boxOf,
  check,
  comfy,
  doc,
  editorOf,
  instance,
  nodeOf,
  numberOf,
  ok,
  once,
  plain,
  refsOf,
  run,
  sizeOf,
  step,
  symbol,
  variables,
} from '../support/v147-numbers.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U2: V147-A04, string
// and boolean variables and what `characters` and `visible` do in the document.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const black = { r: 0, g: 0, b: 0, a: 1 };
const red = { r: 1, g: 0, b: 0, a: 1 };
const blue = { r: 0, g: 0, b: 1, a: 1 };
const letters = (value: string, extra = {}) => ({
  text: value,
  family: 'Inter',
  size: 10,
  color: black,
  ...extra,
});
const variable = (id: string, type: string, compact: unknown, comfyValue: unknown) => ({
  ...numberOf(id, compact, comfyValue),
  type,
});

/** `label` "ab" and "abcdef"; `shown` true and false; `hidden` false and true. */
const TABLES = variables([
  variable('label', 'string', 'ab', 'abcdef'),
  variable('shown', 'boolean', true, false),
  variable('hidden', 'boolean', false, true),
  variable('ink', 'color', red, blue),
  numberOf('side', 40, 80),
]);
const editor = (nodes: readonly Loose[], tables: object = TABLES) => editorOf(nodes, tables);

/** A text `n` of size 10: two letters are 10 wide, and a line 10 high. */
const words = (parent: string, x: number, y: number, extra: Record<string, unknown> = {}) =>
  text('n', parent, box(x, y, 10, 10), 'ab', { runs: [letters('ab')], ...extra });

type TextNode = NodeV8 & { type: 'text' };
const textNode = (target: Editor, id = 'n') => nodeOf(target, id) as unknown as TextNode;
const said = (target: Editor, id = 'n') =>
  textNode(target, id)
    .runs.map((each) => each.text)
    .join('');
const value = (id: string, compact: unknown) => ({
  type: 'updateVariable',
  id,
  values: { compact },
});
const mode = (id: string) => ({ type: 'setVariableMode', id });

describe('V147-A04 the variables (E5)', () => {
  const itemsOf = (target: Editor) => doc(target).variables!.items;

  it.each<[string, unknown, unknown, unknown]>([
    ['string', 'Buy now', 'loop', 3],
    ['string', '', 'missing', 'x'.repeat(16385)],
    ['boolean', false, true, 'true'],
  ])('a %s is created, changed, linked and removed', (kind, first, second, wrong) => {
    const target = editor([]);
    const [id] = step(target, { type: 'createVariable', name: 'New', kind, value: first });
    expect(itemsOf(target).at(-1)).toEqual({
      ...{ id, name: 'New', type: kind },
      values: { compact: first, comfy: first },
    });
    step(target, { type: 'updateVariable', id, values: { comfy: second } });
    const [other] = step(target, { type: 'createVariable', name: 'Other', kind, value: first });
    step(target, { type: 'updateVariable', id: other, values: { comfy: { alias: id } } });
    expect(itemsOf(target).at(-1)!.values).toEqual({ compact: first, comfy: { alias: id } });
    const before = doc(target);
    const refused = (values: object, code: string, at = 'comfy') =>
      expect(run(target, { type: 'updateVariable', id, values })).toMatchObject({
        ok: false,
        code,
        path: expect.stringContaining(`/values/${at}`) as unknown,
      });
    refused({ comfy: wrong }, 'editor.invalid-command');
    refused({ comfy: { alias: other } }, 'editor.alias-cycle');
    refused({ comfy: { alias: 'side' } }, 'editor.binding-type');
    refused({ comfy: { alias: 'zz' } }, 'editor.unknown-variable');
    expect(run(target, { type: 'createVariable', name: 'No', kind, value: wrong })).toMatchObject({
      code: 'editor.invalid-command',
      path: '/value',
    });
    expect(doc(target)).toBe(before);
    // A new mode starts as the one shown; a removed target leaves its value.
    const [third] = step(target, { type: 'addVariableMode', name: 'Third' });
    expect(itemsOf(target).at(-1)!.values).toMatchObject({ [third!]: first });
    step(target, { type: 'removeVariable', id });
    expect(itemsOf(target).at(-1)!.values).toEqual({
      ...{ compact: first, comfy: second },
      [third!]: first,
    });
  });

  it('refuses a kind it does not know', () => {
    expect(
      run(editor([]), { type: 'createVariable', name: 'No', kind: 'words', value: 'a' }),
    ).toMatchObject({ code: 'editor.invalid-command', path: '/kind' });
  });

  it('a removed mode gives the layers the values of the one left', () => {
    const target = editor([
      words('p1', 0, 0, bound({ characters: 'label' })),
      rect('r', 'p1', box(0, 50, 10, 10), bound({ visible: 'shown' })),
    ]);
    step(target, { type: 'removeVariableMode', id: 'compact' });
    expect([said(target), sizeOf(target, 'n')]).toEqual(['abcdef', [30, 10]]);
    expect(nodeOf(target, 'r').visible).toBe(false);
    step(target, { type: 'removeVariable', id: 'label' });
    expect([said(target), refsOf(target, 'n')]).toEqual(['abcdef', []]);
  });
});

describe('V147-A04 `characters` (E1, E3)', () => {
  const three = {
    runs: [
      letters('one\n', { size: 20, weight: 700 }),
      letters('two\n'),
      letters('three', { italic: true }),
    ],
    paragraphs: [{ list: 'bullet' }, { list: 'number' }, {}],
  };
  const start = (sizing: string, runs: string) =>
    text('n', 'p1', box(0, 0, 100, 60), '', {
      sizing,
      ...(runs === 'one run' ? { runs: [letters('one')] } : three),
    });

  it.each(
    ['autoWidth', 'autoHeight', 'fixed'].flatMap((sizing) =>
      ['one run', 'three runs'].map((runs) => [sizing, runs] as const),
    ),
  )('%s, %s: the words take the first style, and the box follows', (sizing, runs) => {
    const target = editor([start(sizing, runs), rect('r', 'p1', box(0, 200, 10, 10))]);
    const style = textNode(target).runs[0]!;
    step(target, bind(['n', 'r'], 'characters', 'label'));
    expect(textNode(target).runs).toEqual([{ ...style, text: 'ab' }]);
    expect([refsOf(target, 'n'), refsOf(target, 'r')]).toEqual([['characters'], []]);
    const { size } = style;
    const list = runs === 'one run' ? undefined : [{ list: 'bullet' }];
    expect(textNode(target).paragraphs).toEqual(list);
    /** The box a text created with these words has. */
    const fresh = () => {
      const { runs: own, paragraphs, frame: at } = textNode(target);
      const other = editor([]);
      const [id] = ok(other, {
        type: 'createText',
        frame: { ...at, width: 100, height: 60 },
        runs: own,
        ...(paragraphs === undefined ? {} : { paragraphs }),
        ...{ sizing, lineHeight: 1, parent: 'p1', index: 0 },
      });
      return sizeOf(other, id!);
    };
    expect(sizeOf(target, 'n')).toEqual(fresh());
    if (runs === 'one run' && sizing === 'autoWidth') {
      expect(sizeOf(target, 'n')).toEqual([size, size]);
    }
    for (const next of ['a\nbc\ndef\ng', '', 'abc']) {
      step(target, value('label', next));
      expect(textNode(target).runs).toEqual([{ ...style, text: next }]);
      expect(sizeOf(target, 'n'), next).toEqual(fresh());
      expect(refsOf(target, 'n')).toEqual(['characters']);
    }
  });

  it('three paragraphs keep their lists, more take the last one (V70-S5)', () => {
    const target = editor([start('autoHeight', 'three runs')]);
    ok(target, value('label', 'a\nb\nc\nd'));
    step(target, bind(['n'], 'characters', 'label'));
    // The fourth takes that of the third.
    expect(textNode(target).paragraphs).toEqual([...three.paragraphs, {}]);
    step(target, value('label', 'a\nb'));
    expect(textNode(target).paragraphs).toEqual(three.paragraphs.slice(0, 2));
  });

  it('words that are the same already keep their styles', () => {
    const target = editor([
      words('p1', 0, 0, { runs: [letters('a'), letters('b', { weight: 700 })] }),
    ]);
    step(target, bind(['n'], 'characters', 'label'));
    expect(textNode(target).runs).toHaveLength(2);
    expect(refsOf(target, 'n')).toEqual(['characters']);
  });

  it('a text that grows moves its neighbour in a row', () => {
    const target = editor([
      frame('f', 'p1', box(0, 0, 200, 50), ['n', 'r'], { autoLayout: autoLayout({ gap: 5 }) }),
      words('f', 0, 0, bound({ characters: 'label' })),
      rect('r', 'f', box(15, 0, 10, 10)),
    ]);
    const before = plain(doc(target));
    step(target, mode('comfy'));
    expect([sizeOf(target, 'n')[0], boxOf(target, 'r')[0]]).toEqual([30, 35]);
    step(target, mode('compact'));
    expect(plain(doc(target))).toEqual(before);
    expect(refsOf(target, 'n')).toEqual(['characters']);
  });

  it('needs a layouter to change words, and changes nothing without one', () => {
    const target = editorOf(
      [words('p1', 0, 0, bound({ characters: 'label' })), rect('r', 'p1', box(0, 50, 10, 10))],
      TABLES,
      { measured: false },
    );
    const before = doc(target);
    expect(run(target, mode('comfy'))).toEqual({ ok: false, code: 'editor.no-text-layout' });
    expect(doc(target)).toBe(before);
    ok(target, bind(['r'], 'visible', 'shown'));
  });

  it('takes a string variable alone, and `visible` a boolean one', () => {
    const target = editor([words('p1', 0, 0)]);
    const before = doc(target);
    for (const [key, name] of [
      ['characters', 'side'],
      ['characters', 'shown'],
      ['characters', 'ink'],
      ['visible', 'label'],
      ['visible', 'side'],
      ['fontSize', 'label'],
      ['text', 'label'],
      ['opacity', 'shown'],
    ] as const) {
      expect(run(target, bind(['n'], key, name)), key).toMatchObject({
        code: 'editor.binding-type',
      });
    }
    const shape = editor([rect('r', 'p1', box(0, 0, 10, 10))]);
    expect(run(shape, bind(['r'], 'characters', 'label'))).toMatchObject({
      code: 'editor.invalid-command',
      path: '/key',
    });
    expect(doc(target)).toBe(before);
  });

  it('a text open for typing keeps a caret within its new words', () => {
    const target = editor([
      frame('f', 'p1', box(0, 0, 200, 50), ['n'], comfy),
      text('n', 'f', box(0, 0, 30, 10), 'abcdef', {
        runs: [letters('abcdef')],
        ...bound({ characters: 'label' }),
      }),
    ]);
    ok(target, { type: 'setViewportSize', width: 800, height: 600 });
    ok(target, { type: 'enterTextEdit', id: 'n' });
    ok(target, { type: 'setNodeVariableMode', ids: ['f'], mode: 'compact' });
    const edit = target.query({ type: 'textEdit' })!;
    expect(said(target)).toBe('ab');
    expect(Math.max(edit.anchor, edit.focus)).toBeLessThanOrEqual(2);
    expect(target.query({ type: 'textEditOverlay' })).not.toBeNull();
  });
});

describe('V147-A04 `visible` (E1, V-126)', () => {
  const row = (extra: Record<string, unknown> = {}) => [
    frame('f', 'p1', box(0, 0, 200, 100), ['a', 'n', 'b'], {
      autoLayout: autoLayout({ gap: 5 }),
      ...extra,
    }),
    rect('a', 'f', box(0, 0, 10, 10)),
    rect('n', 'f', box(15, 0, 20, 10), bound({ visible: 'shown' })),
    rect('b', 'f', box(40, 0, 10, 10)),
  ];
  const xs = (target: Editor) => ['a', 'n', 'b'].map((id) => boxOf(target, id)[0]);

  it('neighbours close the gap and open it, and the order stays', () => {
    const target = editor(row());
    const before = plain(doc(target));
    step(target, mode('comfy'));
    expect(nodeOf(target, 'n').visible).toBe(false);
    expect(boxOf(target, 'b')[0]).toBe(15);
    expect(nodeOf(target, 'f').children).toEqual(['a', 'n', 'b']);
    step(target, mode('compact'));
    expect(plain(doc(target))).toEqual(before);
    expect(xs(target)).toEqual([0, 15, 40]);
    expect(refsOf(target, 'n')).toEqual(['visible']);
    // The same as the eye gives.
    const eye = editor(row());
    ok(eye, { type: 'setNodeProps', id: 'n', props: { visible: false } });
    const set = editor(row());
    ok(set, value('shown', false));
    expect(plain(doc(set))).toEqual(plain(doc(eye)));
  });

  it('a frame hides and shows with its content', () => {
    const target = editor([
      frame('f', 'p1', box(0, 0, 50, 50), ['r']),
      rect('r', 'f', box(0, 0, 10, 10)),
    ]);
    step(target, bind(['f'], 'visible', 'hidden'));
    expect([nodeOf(target, 'f').visible, nodeOf(target, 'r').visible]).toEqual([false, true]);
    step(target, { type: 'setNodeVariableMode', ids: ['f'], mode: 'comfy' });
    expect([nodeOf(target, 'f').visible, refsOf(target, 'f')]).toEqual([true, ['visible']]);
  });
});

describe('V147-A04 what ends the bindings (E4)', () => {
  const texts = () => editor([words('p1', 0, 0, bound({ characters: 'label', visible: 'shown' }))]);

  it('typing, and not the style of a part', () => {
    const target = texts();
    ok(target, { type: 'setTextStyle', id: 'n', start: 0, end: 1, style: { weight: 700 } });
    expect(refsOf(target, 'n')).toEqual(['characters', 'visible']);
    step(target, { type: 'setText', id: 'n', start: 2, end: 2, text: 'c' });
    expect([said(target), refsOf(target, 'n')]).toEqual(['abc', ['visible']]);
    const typed = texts();
    ok(typed, { type: 'enterTextEdit', id: 'n' });
    ok(typed, { type: 'input', event: { kind: 'textinput', text: 'x' } });
    expect(refsOf(typed, 'n')).toEqual(['visible']);
  });

  it('the eye and the shortcut that hides', () => {
    const target = texts();
    step(target, { type: 'setNodeProps', id: 'n', props: { visible: false } });
    expect(refsOf(target, 'n')).toEqual(['characters']);
    const other = texts();
    ok(other, { type: 'setSelection', ids: ['n'] });
    ok(other, {
      type: 'input',
      event: { kind: 'keydown', key: 'H', modifiers: { ...none, meta: true, shift: true } },
    });
    if (nodeOf(other, 'n').visible) {
      ok(other, {
        type: 'input',
        event: { kind: 'keydown', key: 'H', modifiers: { ...none, ctrl: true, shift: true } },
      });
    }
    expect(nodeOf(other, 'n').visible).toBe(false);
    expect(refsOf(other, 'n')).toEqual(['characters']);
  });

  it('Detach, which keeps the value', () => {
    const target = texts();
    step(target, bind(['n'], 'characters', null));
    step(target, bind(['n'], 'visible', null));
    expect([said(target), nodeOf(target, 'n').visible, refsOf(target, 'n')]).toEqual([
      'ab',
      true,
      [],
    ]);
  });
});

/** Two rows, Compact `f` with `n` and Comfortable `g` at 300. */
const rows = (key: 'characters' | 'visible', name?: string): Loose[] => {
  const refs = bound({ [key]: name ?? (key === 'characters' ? 'label' : 'shown') });
  return [
    frame('f', 'p1', box(0, 0, 200, 100), ['n', 'fr'], { autoLayout: autoLayout() }),
    key === 'characters' ? words('f', 0, 0, refs) : rect('n', 'f', box(0, 0, 10, 10), refs),
    rect('fr', 'f', box(10, 0, 120, 30)),
    frame('g', 'p1', box(300, 0, 200, 100), ['g1', 'g2'], { autoLayout: autoLayout(), ...comfy }),
    rect('g1', 'g', box(0, 0, 40, 30)),
    rect('g2', 'g', box(40, 0, 40, 30)),
  ];
};
const shows = (target: Editor, id: string, key: 'characters' | 'visible') =>
  key === 'characters' ? said(target, id) : nodeOf(target, id).visible;
const COMPACT = { characters: 'ab', visible: true };
const COMFY = { characters: 'abcdef', visible: false };
const KEYS = ['characters', 'visible'] as const;
const move = (id: string, parent: string, index = 0) => ({
  type: 'moveNodes' as const,
  ids: [id],
  parent,
  index,
  order: 'index' as const,
});
const studio = (nodes: readonly Loose[]) => {
  const target = editorOf(nodes, TABLES, { adoptIntoFrames: true });
  ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  ok(target, { type: 'setSnapping', enabled: false });
  return target;
};
function drag(target: Editor, points: readonly PagePoint[], modifiers = none): void {
  const send = (kind: 'pointerdown' | 'pointermove' | 'pointerup', point: PagePoint) => {
    ok(target, { type: 'input', event: { kind, point, modifiers } });
  };
  send('pointerdown', points[0]!);
  points.slice(1).forEach((point) => send('pointermove', point));
  send('pointerup', points.at(-1)!);
}

describe('V147-A04 moves and copies between modes (E2, E6)', () => {
  it.each(KEYS)('%s: moved in the layer list, and by the mode of the frame', (key) => {
    const target = editor(rows(key));
    const before = plain(doc(target));
    step(target, move('n', 'g'));
    expect([shows(target, 'n', key), refsOf(target, 'n')]).toEqual([COMFY[key], [key]]);
    expect(boxOf(target, 'g1')[0]).toBe(key === 'characters' ? 30 : 0);
    step(target, move('n', 'f'));
    expect(plain(doc(target))).toEqual(before);
    step(target, { type: 'setNodeVariableMode', ids: ['f'], mode: 'comfy' });
    expect([shows(target, 'n', key), refsOf(target, 'n')]).toEqual([COMFY[key], [key]]);
    expect(boxOf(target, 'fr')[0]).toBe(key === 'characters' ? 30 : 0);
  });

  it.each(KEYS)('%s: duplicated, copied by a drag and pasted', (key) => {
    const target = studio(rows(key));
    ok(target, { type: 'setSelection', ids: ['n'] });
    const [twin] = step(target, { type: 'duplicateNodes', ids: ['n'] });
    expect([shows(target, twin!, key), refsOf(target, twin!)]).toEqual([COMPACT[key], [key]]);
    ok(target, { type: 'undo' });
    ok(target, { type: 'setSelection', ids: ['n'] });
    once(target, () =>
      drag(
        target,
        [
          { x: 5, y: 5 },
          { x: 150, y: 60 },
          { x: 303, y: 5 },
        ],
        { ...none, alt: true },
      ),
    );
    const copy = nodeOf(target, 'g').children!.find((id) => !id.startsWith('g'))!;
    expect([shows(target, copy, key), refsOf(target, copy)]).toEqual([COMFY[key], [key]]);
    expect(shows(target, 'n', key)).toBe(COMPACT[key]);
    ok(target, { type: 'copy', ids: ['n'] });
    ok(target, { type: 'setSelection', ids: ['g'] });
    const [pasted] = step(target, { type: 'paste' });
    expect(nodeOf(target, pasted!).parent).toBe('g');
    expect([shows(target, pasted!, key), refsOf(target, pasted!)]).toEqual([COMFY[key], [key]]);
  });

  // The pointer over the row, before `g1`, between the two and after `g2`.
  it.each([
    [310, ['n', 'g1', 'g2']],
    [350, ['g1', 'n', 'g2']],
    [385, ['g1', 'g2', 'n']],
  ])('a layer the row hides keeps the slot it was dropped in (x %i)', (x, order) => {
    const target = studio(rows('visible'));
    ok(target, { type: 'setSelection', ids: ['n'] });
    once(target, () =>
      drag(target, [
        { x: 5, y: 5 },
        { x: 150, y: 60 },
        { x: 450, y: 50 },
        { x: 385, y: 6 },
        { x: 310, y: 6 },
        { x, y: 5 },
        { x, y: 6 },
      ]),
    );
    expect(nodeOf(target, 'g').children).toEqual(order);
    expect([nodeOf(target, 'n').visible, refsOf(target, 'n')]).toEqual([false, ['visible']]);
    expect(['g1', 'g2'].map((id) => boxOf(target, id)[0])).toEqual([0, 40]);
    // Shown again, it is there.
    step(target, { type: 'setNodeVariableMode', ids: ['g'], mode: null });
    expect(nodeOf(target, 'g').children).toEqual(order);
    expect(order.map((id) => boxOf(target, id)[0])).toEqual(
      order.map((_, i) => order.slice(0, i).reduce((sum, id) => sum + (id === 'n' ? 10 : 40), 0)),
    );
  });

  it('updates of a gesture do not add up', () => {
    const target = editor([...rows('characters')]);
    const start = doc(target);
    const { gesture } = internalsOf(target);
    gesture.begin();
    for (const parent of ['g', 'f', 'g', 'g']) {
      expect(gesture.update(move('n', parent)).ok).toBe(true);
      check(target, parent);
      expect(said(target)).toBe(parent === 'g' ? 'abcdef' : 'ab');
      expect(sizeOf(target, 'n')).toEqual([parent === 'g' ? 30 : 10, 10]);
    }
    gesture.commit();
    expect(refsOf(target, 'n')).toEqual(['characters']);
    ok(target, { type: 'undo' });
    expect(doc(target)).toEqual(start);
  });

  it('a hugging frame that an update empties has the size it began with', () => {
    const width = (id: string, comfyValue: number, wide: number) => ({
      ...numberOf(id, 40, comfyValue),
      values: { compact: 40, comfy: comfyValue, wide },
    });
    const tables = {
      ...TABLES,
      modes: [...TABLES.modes, { id: 'wide', name: 'Wide' }],
      items: [
        width('side', 80, 80),
        {
          ...variable('shown', 'boolean', true, true),
          values: { compact: true, comfy: true, wide: false },
        },
      ],
    };
    const target = editor(
      [
        frame('o', 'p1', box(0, 0, 200, 10), ['f', 'after'], { autoLayout: autoLayout() }),
        rect('after', 'o', box(40, 0, 10, 10)),
        frame('f', 'o', box(0, 0, 40, 10), ['r'], {
          autoLayout: autoLayout(),
          layoutSizing: { horizontal: 'hug', vertical: 'hug' },
        }),
        rect('r', 'f', box(0, 0, 40, 10), bound({ width: 'side', visible: 'shown' })),
      ],
      tables,
    );
    const { gesture } = internalsOf(target);
    gesture.begin();
    for (const [id, size] of [
      ['comfy', 80],
      ['wide', 40],
      ['comfy', 80],
    ] as const) {
      gesture.update({ type: 'setNodeVariableMode', ids: ['f'], mode: id });
      expect(sizeOf(target, 'f'), id).toEqual([size, 10]);
      expect(boxOf(target, 'after')[0], id).toBe(size);
    }
    gesture.commit();
  });

  it.each([
    [
      [5, 70],
      ['g1', 'g2', 'n'],
    ],
    [
      [70, 5],
      ['n', 'g1', 'g2'],
    ],
  ])('the last update decides the slot of a layer that an earlier one hid (%j)', (xs, order) => {
    const target = editor(rows('visible'));
    const { gesture } = internalsOf(target);
    gesture.begin();
    expect(gesture.update({ type: 'moveNodes', ids: ['n'], parent: 'g', index: 1 }).ok).toBe(true);
    for (const x of xs) {
      const place = { x, y: 0, width: 10, height: 10 };
      expect(gesture.update({ type: 'setFrames', frames: [{ id: 'n', frame: place }] }).ok).toBe(
        true,
      );
      expect(nodeOf(target, 'n').visible).toBe(false);
    }
    gesture.commit();
    expect(nodeOf(target, 'g').children).toEqual(order);
  });

  it.each([
    ['is empty', null, [90, 30]],
    ['holds a layer hidden by hand', {}, [90, 30]],
    ['holds a layer that a variable hides', bound({ visible: 'hidden' }), [40, 10]],
  ])('a layer goes in and out of a hugging frame that %s', (_name, refs, size) => {
    const target = editor([
      frame('f', 'p1', box(0, 0, 40, 10), refs === null ? [] : ['r'], {
        autoLayout: autoLayout(),
        layoutSizing: { horizontal: 'hug', vertical: 'hug' },
      }),
      ...(refs === null ? [] : [rect('r', 'f', box(0, 0, 40, 10), { visible: false, ...refs })]),
      rect('m', 'p1', box(300, 0, 90, 30)),
    ]);
    const { gesture } = internalsOf(target);
    gesture.begin();
    for (const parent of ['f', 'p1']) expect(gesture.update(move('m', parent)).ok).toBe(true);
    gesture.commit();
    // Only where a variable hides a layer does the frame go back to the size it began with.
    expect(sizeOf(target, 'f')).toEqual(size);
  });

  it('a hugging frame whose layer is hidden still scales', () => {
    const target = editor([
      frame('o', 'p1', box(0, 0, 100, 50), ['f']),
      frame('f', 'o', box(0, 0, 40, 10), ['r'], {
        autoLayout: autoLayout(),
        layoutSizing: { horizontal: 'hug', vertical: 'hug' },
      }),
      rect('r', 'f', box(0, 0, 40, 10), { visible: false, ...bound({ visible: 'hidden' }) }),
    ]);
    const { gesture } = internalsOf(target);
    gesture.begin();
    for (const factor of [3, 2]) {
      expect(gesture.replace([{ type: 'scaleNodes', ids: ['o'], factor }]).ok).toBe(true);
      expect(sizeOf(target, 'f')).toEqual([40 * factor, 10 * factor]);
    }
    gesture.commit();
    expect(sizeOf(target, 'f')).toEqual([80, 20]);
  });

  it('a copied style brings neither key', () => {
    const target = editor([
      words('p1', 0, 0, { opacity: 0.5, ...bound({ characters: 'label', visible: 'shown' }) }),
      text('m', 'p1', box(0, 50, 5, 10), 'z', { runs: [letters('z')] }),
    ]);
    ok(target, { type: 'setSelection', ids: ['n'] });
    ok(target, { type: 'copyStyle' });
    step(target, { type: 'pasteStyle', ids: ['m'] });
    expect([nodeOf(target, 'm').opacity, said(target, 'm'), refsOf(target, 'm')]).toEqual([
      0.5,
      'z',
      [],
    ]);
  });

  it.each([
    ['a group', [{ kind: 'solid', color: red }]],
    ['its path', []],
  ])('an outlined stroke: %s keeps the variable', (_name, fills) => {
    const target = editor([
      rect('a', 'p1', box(0, 0, 20, 20), {
        ...bound({ visible: 'shown' }),
        stroke: { color: black, width: 4, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
        ...(fills.length === 0 ? { fill: null } : {}),
      }),
    ]);
    step(target, { type: 'outlineStrokes', ids: ['a'] });
    const [top] = doc(target).pages[0]!.children;
    expect(nodeOf(target, top!).type).toBe(fills.length === 0 ? 'path' : 'group');
    expect(refsOf(target, top!)).toEqual(['visible']);
    step(target, mode('comfy'));
    expect(nodeOf(target, top!).visible).toBe(false);
  });

  it('a new boolean is shown, and its bottom input keeps the variable', () => {
    const target = editor([
      rect('a', 'p1', box(0, 0, 20, 20), bound({ visible: 'shown' })),
      rect('b', 'p1', box(10, 0, 20, 20)),
    ]);
    const [id] = step(target, { type: 'booleanNodes', ids: ['a', 'b'], op: 'union' });
    expect([refsOf(target, id!), refsOf(target, 'a')]).toEqual([[], ['visible']]);
    step(target, mode('comfy'));
    expect([nodeOf(target, id!).visible, nodeOf(target, 'a').visible]).toEqual([true, false]);
  });
});

describe('V147-A07 instances', () => {
  it('show the words, the layers and the paints of their place', () => {
    const target = editor([
      symbol('s', box(0, 0, 100, 40), ['n', 'r', 'q'], {
        autoLayout: autoLayout(),
        ...bound({ visible: 'shown' }),
      }),
      words('s', 0, 0, bound({ characters: 'label' })),
      rect('r', 's', box(10, 0, 10, 10), bound({ visible: 'shown' })),
      rect('q', 's', box(20, 0, 10, 10), { fill: red, ...bound({ fill: 'ink' }) }),
      frame('f', 'p1', box(0, 100, 200, 200), ['i'], comfy),
      instance('i', 'f', 's', box(0, 0, 100, 40)),
    ]);
    // Hiding the component hides no instance.
    step(target, value('shown', false));
    expect([nodeOf(target, 's').visible, nodeOf(target, 'i').visible]).toEqual([false, true]);
    step(target, value('shown', true));
    step(target, { type: 'detachInstances', ids: ['i'] });
    const top = nodeOf(target, 'f').children![0]!;
    expect([nodeOf(target, top).visible, refsOf(target, top)]).toEqual([true, []]);
    const [n, r, q] = nodeOf(target, top).children!;
    expect(said(target, n)).toBe('abcdef');
    expect(nodeOf(target, r!).visible).toBe(false);
    // The hidden layer takes no room beside the longer words.
    expect(boxOf(target, q!)[0]).toBe(sizeOf(target, n!)[0]);
    expect(nodeOf(target, q!)).toMatchObject({ fills: [{ paint: blue }] });
    expect(refsOf(target, q!)).toEqual(['fill']);
  });

  it('a component keeps its own `visible` binding when an instance of the same mode is detached', () => {
    const target = editor([
      symbol('s', box(0, 0, 100, 40), [], bound({ visible: 'shown' })),
      instance('i', 'p1', 's', box(0, 100, 100, 40)),
    ]);
    step(target, { type: 'detachInstances', ids: ['i'] });
    const top = doc(target).pages[0]!.children.find((id) => id !== 's');
    expect([nodeOf(target, top!).type, refsOf(target, top!)]).toEqual(['frame', []]);
    expect(refsOf(target, 's')).toEqual(['visible']);
  });
});
