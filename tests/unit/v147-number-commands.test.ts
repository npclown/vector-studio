import type { BindingKey } from '@vector-studio/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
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
  NUMBER_KEYS,
  PADDINGS,
  TOKENS,
  bind,
  bound,
  boxOf,
  comfy,
  depth,
  direct,
  doc,
  editorOf,
  group,
  instance,
  nodeOf,
  numberOf,
  ok,
  plain,
  refsOf,
  run,
  sizeOf,
  step,
  symbol,
  variables,
  type NumberKey,
  without,
} from '../support/v147-numbers.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U1: V147-A02, the
// commands that bind and rewrite the eight number keys. `run` validates after every command and
// `once` checks undo and redo.

afterEach(() => vi.restoreAllMocks());

const at = (horizontal: string, vertical = 'start') => ({ constraints: { horizontal, vertical } });

/** A text of the fake layouter whose runs have size 10, laid out. */
const words = (id: string, parent: string, x: number, y: number, extra = {}) =>
  text(id, parent, box(x, y, 10, 10), 'ab', {
    runs: [{ text: 'ab', family: 'Inter', size: 10, color: { r: 0, g: 0, b: 0, a: 1 } }],
    ...extra,
  });

const CONSTRAINTS = ['start', 'end', 'center', 'startEnd', 'scale'] as const;

/** Documents in which node `n` takes each key, with the page child that a layout reaches. */
const FIXTURES: Record<
  string,
  Readonly<{ keys: readonly BindingKey[]; nodes: readonly Loose[] }>
> = {
  'a row with fixed, hug and fill children': {
    keys: ['gap', ...PADDINGS, 'width', 'height'],
    nodes: [
      frame('n', 'p1', box(0, 0, 200, 60), ['a', 'b', 'c'], { autoLayout: autoLayout() }),
      rect('a', 'n', box(0, 0, 30, 20)),
      frame('b', 'n', box(30, 0, 40, 20), ['b1'], {
        autoLayout: autoLayout(),
        layoutSizing: sizing('hug', 'hug'),
      }),
      rect('b1', 'b', box(0, 0, 40, 20)),
      rect('c', 'n', box(70, 0, 130, 60), { layoutSizing: sizing('fill', 'fill') }),
    ],
  },
  'a wrapping row': {
    keys: ['gap', ...PADDINGS, 'width', 'height'],
    nodes: [
      frame('n', 'p1', box(0, 0, 100, 40), ['a', 'b', 'c'], {
        autoLayout: autoLayout({ wrap: true }),
        layoutSizing: sizing('fixed', 'hug'),
      }),
      rect('a', 'n', box(0, 0, 40, 20)),
      rect('b', 'n', box(40, 0, 40, 20)),
      rect('c', 'n', box(0, 20, 40, 20)),
    ],
  },
  'a hugging row in a hugging column': {
    keys: ['gap', ...PADDINGS, 'width', 'height'],
    nodes: [
      frame('o', 'p1', box(0, 0, 60, 50), ['n', 'd'], {
        autoLayout: autoLayout({ direction: 'vertical', gap: 10 }),
        layoutSizing: sizing('hug', 'hug'),
      }),
      frame('n', 'o', box(0, 0, 60, 20), ['a', 'b'], {
        autoLayout: autoLayout(),
        layoutSizing: sizing('hug', 'hug'),
      }),
      rect('a', 'n', box(0, 0, 30, 20)),
      rect('b', 'n', box(30, 0, 30, 20)),
      rect('d', 'o', box(0, 30, 60, 20), { layoutSizing: sizing('fill', 'fixed') }),
    ],
  },
  'a plain frame with a child of each constraint': {
    keys: ['width', 'height'],
    nodes: [
      frame('n', 'p1', box(0, 0, 100, 100), [...CONSTRAINTS, 't', 'g', 'q'], { rotation: 0.4 }),
      // A row that hugs and stretches with the frame, which makes its width fixed (V34 4.2).
      frame('q', 'n', box(10, 90, 30, 10), ['q1'], {
        autoLayout: autoLayout(),
        layoutSizing: sizing('hug', 'hug'),
        ...at('startEnd'),
      }),
      rect('q1', 'q', box(0, 0, 30, 10)),
      ...CONSTRAINTS.map((name, i) =>
        rect(name, 'n', box(10, 10 * i, 50, 10), at(name, CONSTRAINTS[(i + 2) % 5])),
      ),
      words('t', 'n', 10, 60, at('scale', 'scale')),
      group('g', 'n', box(10, 80, 30, 10), ['g1'], at('scale')),
      rect('g1', 'g', box(0, 0, 30, 10)),
    ],
  },
  'a rectangle that fills a row': {
    keys: ['width', 'height'],
    nodes: [
      frame('o', 'p1', box(0, 0, 200, 60), ['n', 'c'], { autoLayout: autoLayout() }),
      rect('n', 'o', box(0, 0, 100, 60), { layoutSizing: sizing('fill', 'fill') }),
      rect('c', 'o', box(100, 0, 100, 20), { layoutSizing: sizing('fill', 'fixed') }),
    ],
  },
  'a turned rectangle in a group': {
    keys: ['width', 'height'],
    nodes: [
      group('g', 'p1', box(0, 0, 50, 50), ['n']),
      rect('n', 'g', box(0, 0, 50, 50), { rotation: Math.PI / 2 }),
    ],
  },
  'an autoWidth text in a row': {
    keys: ['fontSize'],
    nodes: [
      frame('o', 'p1', box(0, 0, 60, 20), ['n', 'c'], {
        autoLayout: autoLayout(),
        layoutSizing: sizing('hug', 'fixed'),
      }),
      words('n', 'o', 0, 0),
      rect('c', 'o', box(10, 0, 50, 20)),
    ],
  },
  'an autoHeight text': {
    keys: ['fontSize'],
    nodes: [words('n', 'p1', 0, 0, { sizing: 'autoHeight', frame: box(0, 0, 8, 20) })],
  },
  'a fixed text of two sizes': {
    keys: ['fontSize'],
    nodes: [
      words('n', 'p1', 0, 0, {
        sizing: 'fixed',
        runs: [
          { text: 'a', family: 'Inter', size: 10, color: { r: 0, g: 0, b: 0, a: 1 } },
          { text: 'b', family: 'Inter', size: 14, color: { r: 0, g: 0, b: 0, a: 1 } },
        ],
      }),
    ],
  },
};
const CASES = Object.entries(FIXTURES).flatMap(([name, { keys }]) =>
  keys.map((key) => [key as NumberKey, name] as const),
);

/** The two values of the variable, in Compact and Comfortable. */
const PAIR = [24, 72] as const;
const pair = variables([numberOf('v', ...PAIR)]);

describe('V147-A02 a bound value is what the direct command writes (E1, E3)', () => {
  it.each(CASES)('%s of %s', (key, name) => {
    const { nodes } = FIXTURES[name]!;
    const target = editorOf(nodes, pair);
    const byHand = editorOf(nodes, pair);
    const same = () => {
      expect(refsOf(target, 'n')).toEqual([key]);
      expect(plain(doc(target), ['n'])).toEqual(plain(doc(byHand), ['n']));
    };
    expect(step(target, bind(['n'], key, 'v'))).toEqual(['n']);
    ok(byHand, direct(nodeOf(byHand, 'n'), key, PAIR[0]));
    same();
    if (key === 'width' || key === 'height') {
      expect(nodeOf(target, 'n').frame[key]).toBe(PAIR[0]);
      const axis = key === 'width' ? 'horizontal' : 'vertical';
      expect(nodeOf(target, 'n').layoutSizing?.[axis] ?? 'fixed').toBe('fixed');
    }
    // Every command that rewrites it: a value, the document's mode and back.
    for (const [command, value] of [
      [{ type: 'updateVariable', id: 'v', values: { compact: 30 } }, 30],
      [{ type: 'setVariableMode', id: 'comfy' }, PAIR[1]],
      [{ type: 'removeVariableMode', id: 'comfy' }, 30],
    ] as const) {
      step(target, command);
      ok(byHand, direct(nodeOf(byHand, 'n'), key, value));
      same();
    }
    // Detaching leaves everything but the binding.
    const before = doc(target);
    step(target, bind(['n'], key, null));
    expect(plain(doc(target))).toEqual(plain(before));
    expect(refsOf(target, 'n')).toEqual([]);
  });

  it('a width and a height bound together are one resize, exact on a turned layer', () => {
    const third = variables([numberOf('w', 100 / 3, 0.1), numberOf('h', 200 / 7, 0.7)]);
    const target = editorOf([rect('n', 'p1', box(3, 5, 50, 50), { rotation: 0.3 })], third);
    ok(target, bind(['n'], 'width', 'w'));
    ok(target, bind(['n'], 'height', 'h'));
    expect(sizeOf(target, 'n')).toEqual([100 / 3, 200 / 7]);
    step(target, { type: 'setVariableMode', id: 'comfy' });
    expect(sizeOf(target, 'n')).toEqual([0.1, 0.7]);
    expect(refsOf(target, 'n')).toEqual(['width', 'height']);
  });
});

describe('V147-A02 many users', () => {
  /** `count` hugging rows with a bound gap, each in the next. */
  const nest = (count: number): Loose[] =>
    Array.from({ length: count }, (_, i) =>
      frame(
        `f${i}`,
        i === 0 ? 'p1' : `f${i - 1}`,
        box(0, 0, 10 + 14 * (count - i), 10),
        i === count - 1 ? [`a${i}`, `b${i}`] : [`f${i + 1}`, `b${i}`],
        {
          autoLayout: autoLayout({ gap: 4 }),
          layoutSizing: sizing('hug', 'hug'),
          ...bound({ gap: 'space' }),
        },
      ),
    ).flatMap((node, i) => [
      node,
      rect(`b${i}`, `f${i}`, box(14 * (count - i), 0, 10, 10)),
      ...(i === count - 1 ? [rect(`a${i}`, `f${i}`, box(0, 0, 10, 10))] : []),
    ]);

  it('lays out no more frames than one command by hand', () => {
    const count = 8;
    const counted = vi.spyOn(Draft.prototype, 'countLayout');
    const layoutsOf = (target: Editor, command: Command) => {
      counted.mockClear();
      ok(target, command);
      return counted.mock.calls.length;
    };
    const target = editorOf(nest(count));
    const byHand = editorOf(nest(count).map((node) => without(node, 'bindings')));
    const ids = Array.from({ length: count }, (_, i) => `f${i}`);
    const once_ = layoutsOf(byHand, { type: 'setLayout', ids, autoLayout: { gap: 16 } });
    expect(once_).toBeGreaterThanOrEqual(count);
    expect(layoutsOf(target, { type: 'setVariableMode', id: 'comfy' })).toBeLessThanOrEqual(once_);
    expect(plain(doc(target))).toEqual(plain(doc(byHand)));
    const update = { type: 'updateVariable', id: 'space', values: { comfy: 17 } } as const;
    expect(layoutsOf(target, update)).toBeLessThanOrEqual(once_);
    const mode = { type: 'setNodeVariableMode', ids: ['f0'], mode: 'compact' } as const;
    expect(layoutsOf(target, mode)).toBeLessThanOrEqual(once_);
    expect(sizeOf(target, 'f0')).toEqual([10 + 14 * count, 10]);
  });

  it('are rewritten on every page', () => {
    const target = editorOf([
      frame('n', 'p1', box(0, 0, 100, 50), ['a', 'b'], {
        autoLayout: autoLayout({ gap: 4 }),
        ...bound({ gap: 'space' }),
      }),
      rect('a', 'n', box(0, 0, 40, 10), bound({ width: 'side' })),
      rect('b', 'n', box(44, 0, 10, 10)),
    ]);
    ok(target, { type: 'duplicatePage', id: 'p1' });
    const pages = doc(target).pages;
    expect(pages).toHaveLength(2);
    const frames = pages.map((page) => page.children[0]!);
    const second = () =>
      frames.map((id) => boxOf(target, nodeOf(target, id).children![1]!).slice(0, 1)[0]);
    expect(second()).toEqual([44, 44]);
    step(target, { type: 'setVariableMode', id: 'comfy' });
    expect(second()).toEqual([96, 96]);
    step(target, { type: 'updateVariable', id: 'side', values: { comfy: 50 } });
    expect(second()).toEqual([66, 66]);
    step(target, { type: 'removeVariable', id: 'space' });
    expect(second()).toEqual([66, 66]);
    expect(refsOf(target, frames[0]!)).toEqual([]);
    // A new mode has the values of the one shown, so nothing moves.
    const before = doc(target).nodes;
    const [mode] = step(target, { type: 'addVariableMode', name: 'Wide' });
    expect(doc(target).nodes).toEqual(before);
    step(target, { type: 'updateVariable', id: 'side', values: { [mode!]: 10 } });
    step(target, { type: 'setVariableMode', id: mode });
    expect(second()).toEqual([26, 26]);
    step(target, { type: 'removeVariableMode', id: mode });
    expect(second()).toEqual([56, 56]);
  });

  it('a frame and a layer in it both bound: the inner keeps its value (S3)', () => {
    const target = editorOf([
      frame('n', 'p1', box(0, 0, 40, 100), ['a', 'c'], bound({ width: 'side' })),
      rect('a', 'n', box(0, 0, 4, 10), { ...at('startEnd'), ...bound({ width: 'space' }) }),
      rect('c', 'n', box(0, 20, 40, 10), at('startEnd')),
    ]);
    step(target, { type: 'setVariableMode', id: 'comfy' });
    expect(['n', 'a', 'c'].map((id) => sizeOf(target, id)[0])).toEqual([80, 16, 80]);
    expect(refsOf(target, 'a')).toEqual(['width']);
  });
});

describe('V147-A02 font size and text style (E3, S5)', () => {
  const style = { family: 'Inter', size: 10, letterSpacing: 0, lineHeight: 1 };
  const setup = () => {
    const target = editorOf([words('n', 'p1', 0, 0), words('m', 'p1', 100, 0)]);
    const [id] = ok(target, { type: 'createTextStyle', name: 'Body', style });
    return { target, id: id!, ref: { style: id! } };
  };

  it('replace each other, also at the same size', () => {
    const { target, id, ref } = setup();
    const toStyle = { type: 'bindProperty', ids: ['n'], key: 'textStyle', ref };
    ok(target, toStyle);
    step(target, bind(['n'], 'fontSize', 'type'));
    expect(refsOf(target, 'n')).toEqual(['fontSize']);
    step(target, toStyle);
    expect(refsOf(target, 'n')).toEqual(['textStyle']);
    ok(target, bind(['n'], 'fontSize', 'type'));
    step(target, { type: 'updateTextStyle', id, ids: ['n'] });
    expect(refsOf(target, 'n')).toEqual(['textStyle']);
    // Pasted from a layer with the style, onto one with the variable.
    ok(target, bind(['m'], 'fontSize', 'type'));
    ok(target, { type: 'setSelection', ids: ['n'] });
    ok(target, { type: 'copyStyle' });
    step(target, { type: 'pasteStyle', ids: ['m'] });
    expect(refsOf(target, 'm')).toEqual(['textStyle']);
  });

  it('a size is refused outside the range an author can type', () => {
    const { target } = setup();
    ok(target, bind(['n'], 'fontSize', 'type'));
    const small = { type: 'updateVariable', id: 'type', values: { comfy: 0.2 } };
    expect(run(target, small)).toMatchObject({ ok: false, code: 'editor.binding-range' });
    ok(target, bind(['n'], 'fontSize', null));
    ok(target, small);
    expect(run(target, bind(['n'], 'fontSize', 'type'))).toMatchObject({
      ok: false,
      code: 'editor.binding-range',
    });
  });
});

describe('V147-A02 a copied style (E6)', () => {
  it.each(NUMBER_KEYS)('does not bring a binding of %s', (key) => {
    const name = key === 'fontSize' ? 'type' : 'side';
    const make = (id: string, y: number, extra: Record<string, unknown>) =>
      key === 'fontSize'
        ? words(id, 'p1', 0, y, extra)
        : key === 'width' || key === 'height'
          ? rect(id, 'p1', box(0, y, 40, 40), extra)
          : frame(id, 'p1', box(0, y, 100, 100), [], {
              autoLayout: autoLayout({ gap: 40, padding: [40, 40, 40, 40] }),
              ...extra,
            });
    const target = editorOf([
      make('n', 0, bound({ [key]: name })),
      make('m', 200, { opacity: 0.5 }),
    ]);
    ok(target, { type: 'setSelection', ids: ['n'] });
    ok(target, { type: 'copyStyle' });
    step(target, { type: 'pasteStyle', ids: ['m'] });
    expect(nodeOf(target, 'm').opacity).toBe(1);
    expect(refsOf(target, 'm')).toEqual([]);
    // Pasted onto a bound layer, a style without a size leaves the binding.
    ok(target, { type: 'setSelection', ids: ['m'] });
    ok(target, { type: 'copyStyle' });
    run(target, { type: 'pasteStyle', ids: ['n'] });
    expect(refsOf(target, 'n')).toEqual(key === 'fontSize' ? [] : [key]);
  });
});

describe('V147-A02 refusals change nothing (E3)', () => {
  const nodes = [
    frame('laid', 'p1', box(0, 0, 100, 100), [], { autoLayout: autoLayout() }),
    frame('bare', 'p1', box(200, 0, 100, 100), []),
    rect('r', 'p1', box(400, 0, 40, 40), { layoutLimits: { maxWidth: 50 } }),
    rect('q', 'p1', box(500, 0, 40, 40)),
    words('t', 'p1', 0, 200),
  ];
  const colour = { r: 0, g: 0, b: 0, a: 1 };
  const tables = {
    ...TOKENS,
    items: [
      ...TOKENS.items,
      numberOf('minus', -4, 4),
      numberOf('none', 0, 4),
      { id: 'ink', name: 'Ink', type: 'color', values: { compact: colour, comfy: colour } },
    ],
  };
  const refused = (command: object, code: string, path?: string) => {
    const target = editorOf(nodes, tables);
    const before = doc(target);
    const steps = depth(target);
    const result = run(target, command);
    expect(result).toEqual({ ok: false, code, ...(path === undefined ? {} : { path }) });
    expect(doc(target)).toBe(before);
    expect(depth(target)).toBe(steps);
  };

  it.each(['gap', ...PADDINGS] as const)('%s needs auto layout', (key) => {
    refused(bind(['bare'], key, 'space'), 'editor.invalid-command', '/key');
    refused(bind(['bare'], key, null), 'editor.invalid-command', '/key');
    const target = editorOf(nodes, tables);
    expect(step(target, bind(['bare', 'laid'], key, 'space'))).toEqual(['laid']);
    expect(refsOf(target, 'bare')).toEqual([]);
  });

  it('come in the order of V39-E3', () => {
    refused(bind(['t'], 'width', 'zz'), 'editor.invalid-command', '/key');
    refused(bind(['q'], 'width', 'zz'), 'editor.unknown-variable');
    refused(bind(['zz'], 'width', 'side'), 'editor.unknown-node');
    refused(bind(['q'], 'width', 'ink'), 'editor.binding-type');
    refused(bind(['laid'], 'paddingTop', 'minus'), 'editor.binding-range');
    refused(bind(['q'], 'height', 'none'), 'editor.binding-range');
    refused({ ...bind(['q'], 'width', 'side'), ids: [] }, 'editor.invalid-command', '/ids');
    const target = editorOf(nodes, tables);
    ok(target, bind(['laid'], 'gap', 'minus'));
    expect(nodeOf(target, 'laid').autoLayout!.gap).toBe(-4);
  });

  it('read the size limits of every listed layer (S4, E5)', () => {
    refused(bind(['q', 'r'], 'width', 'side'), 'editor.binding-range');
    const target = editorOf(nodes, tables);
    ok(target, bind(['q', 'r'], 'height', 'side'));
    ok(target, bind(['r'], 'width', 'type'));
    const wide = { type: 'updateVariable', id: 'type', values: { comfy: 51 } };
    expect(run(target, wide)).toMatchObject({ code: 'editor.binding-range' });
    ok(target, { type: 'updateVariable', id: 'type', values: { comfy: 50 } });
    // Through an alias too.
    ok(target, { type: 'updateVariable', id: 'space', values: { comfy: 51 } });
    const alias = { type: 'updateVariable', id: 'type', values: { comfy: { alias: 'space' } } };
    expect(run(target, alias)).toMatchObject({ code: 'editor.binding-range' });
  });

  it('a text that must be measured needs a layouter', () => {
    const target = editorOf(nodes, tables, { measured: false });
    const before = doc(target);
    expect(run(target, bind(['t'], 'fontSize', 'side'))).toEqual({
      ok: false,
      code: 'editor.no-text-layout',
    });
    expect(doc(target)).toBe(before);
  });
});

describe('V147-A07 instances', () => {
  it('show the layout and the paints of their place', () => {
    const red = { r: 1, g: 0, b: 0, a: 1 };
    const blue = { r: 0, g: 0, b: 1, a: 1 };
    const tables = {
      ...TOKENS,
      items: [
        ...TOKENS.items,
        { id: 'ink', name: 'Ink', type: 'color', values: { compact: red, comfy: blue } },
      ],
    };
    const target = editorOf(
      [
        symbol('s', box(0, 0, 100, 40), ['a', 'b'], {
          autoLayout: autoLayout({ gap: 4 }),
          ...bound({ gap: 'space' }),
        }),
        rect('a', 's', box(0, 0, 40, 10), { fill: red, ...bound({ width: 'side', fill: 'ink' }) }),
        rect('b', 's', box(44, 0, 10, 10)),
        frame('f', 'p1', box(0, 100, 200, 200), ['i'], comfy),
        instance('i', 'f', 's', box(0, 0, 100, 40)),
      ],
      tables,
    );
    const before = doc(target).nodes.s;
    ok(target, { type: 'detachInstances', ids: ['i'] });
    expect(doc(target).nodes.s).toBe(before);
    const [a, b] = nodeOf(target, nodeOf(target, 'f').children![0]!).children!;
    expect(boxOf(target, a!)).toEqual([0, 0, 80, 10]);
    expect(boxOf(target, b!)).toEqual([96, 0, 10, 10]);
    expect(nodeOf(target, a!)).toMatchObject({ fills: [{ paint: blue }] });
    expect(refsOf(target, a!)).toEqual(['fill', 'width']);
  });

  it('a resized one of a plain component keeps a bound width below a frame (S3)', () => {
    const wide = { ...at('startEnd'), ...bound({ width: 'side' }) };
    const target = editorOf([
      symbol('s', box(0, 0, 100, 100), ['f', 'r'], {}),
      frame('f', 's', box(0, 0, 100, 40), ['a', 'c'], at('startEnd')),
      rect('a', 'f', box(0, 0, 40, 10), wide),
      rect('c', 'f', box(0, 20, 100, 10), at('startEnd')),
      rect('r', 's', box(0, 50, 40, 10), wide),
      instance('i', 'p1', 's', box(0, 200, 200, 100)),
    ]);
    ok(target, { type: 'detachInstances', ids: ['i'] });
    const page = doc(target).pages[0]!.children;
    const [f, r] = nodeOf(target, page.at(-1)!).children!;
    const [a, c] = nodeOf(target, f!).children!;
    expect([f, a, c, r].map((id) => sizeOf(target, id!)[0])).toEqual([200, 40, 200, 80]);
    expect(refsOf(target, a!)).toEqual(['width']);
    expect(refsOf(target, r!)).toEqual([]);
  });
});
