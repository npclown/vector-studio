import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { HOLDERS, useHolder } from '../support/v125-holders.js';
import {
  autoLayout,
  box,
  editorOf,
  frame,
  frameIn,
  nodeIn,
  ok,
  rect,
  sizing,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-126 (docs/plans/viz-v126-copied-layer-order-contract.md): an auto-layout frame that an edit
// creates keeps the order of its layers, hidden ones included.

const HIDDEN = { visible: false };
const names = (target: Editor, id: string) =>
  nodeIn(target, id)
    .children!.map((child) => nodeIn(target, child).name)
    .join('');
const documentIn = (target: Editor) => target.getSnapshot().document;

/** The row `f` in `parent`, 90 wide: `a` and `b` in the flow, every other letter hidden. */
function row(order: string, parent = 'p1', layout: Record<string, unknown> = {}): Loose[] {
  const at: Record<string, number> = { a: 0, b: 50 };
  return [
    frame('f', parent, box(0, 0, 90, 20), [...order], {
      autoLayout: autoLayout({ gap: 10, ...layout }),
      ...(layout.wrap === true ? {} : { layoutSizing: sizing('hug', 'hug') }),
    }),
    ...[...order].map((id) =>
      id === 'z'
        ? rect(id, 'f', box(80, -5, 20, 10), { layoutPosition: 'absolute' })
        : rect(id, 'f', box(at[id] ?? 20, 0, 40, 20), id in at ? {} : HIDDEN),
    ),
  ];
}

const instance: Loose = {
  id: 'k',
  name: 'k',
  parent: 'p1',
  type: 'instance',
  symbol: 'f',
  frame: box(0, 300, 90, 20),
  rotation: 0,
  constraints: { horizontal: 'start', vertical: 'start' },
  opacity: 1,
  visible: true,
  effects: [],
  textOverrides: {},
};

/** `nodes` with the row as a component. */
const asComponent = (nodes: readonly Loose[]) =>
  nodes.map((node) => (node.id === 'f' ? { ...node, type: 'symbol' } : node));

describe.each(HOLDERS)('V126-A01 copies of a %s', (holder) => {
  useHolder(holder);

  describe.each([
    ['a row', {}],
    ['a wrapping row', { wrap: true }],
  ])('%s', (_, layout) => {
    it.each(['ahbi', 'habi', 'hiab', 'abhi', 'ahbz', 'zhabi'])('keeps the order %s', (order) => {
      const target = editorOf(row(order, 'p1', layout));
      const same = (copy: string) => {
        expect(names(target, copy)).toBe(order);
        nodeIn(target, copy).children!.forEach((child, index) => {
          expect(frameIn(target, child)).toEqual(frameIn(target, order[index]!));
        });
      };
      const before = documentIn(target);
      const [copy] = ok(target, { type: 'duplicateNodes', ids: ['f'] });
      same(copy!);
      ok(target, { type: 'undo' });
      expect(documentIn(target)).toEqual(before);
      ok(target, { type: 'copy', ids: ['f'] });
      const [pasted] = ok(target, { type: 'paste' });
      same(pasted!);
      ok(target, { type: 'undo' });
      expect(documentIn(target)).toEqual(before);
    });
  });
});

describe('V126-A01 nested copies and gestures', () => {
  it('keeps the order in a row inside a copied frame', () => {
    const target = editorOf([frame('o', 'p1', box(0, 0, 200, 100), ['f']), ...row('ahbi', 'o')]);
    const [copy] = ok(target, { type: 'duplicateNodes', ids: ['o'] });
    ok(target, { type: 'copy', ids: ['o'] });
    const [pasted] = ok(target, { type: 'paste' });
    for (const id of [copy!, pasted!]) {
      expect(names(target, nodeIn(target, id).children![0]!)).toBe('ahbi');
    }
  });

  it('keeps the order of a duplicate made in a gesture, and a later drop into it', () => {
    const target = editorOf([...row('ahbi'), rect('x', 'p1', box(30, 60, 10, 10))]);
    const { gesture } = internalsOf(target);
    gesture.begin();
    const made = gesture.update({ type: 'duplicateNodes', ids: ['f'] });
    if (!made.ok) throw new Error(made.code);
    const copy = made.ids[0]!;
    expect(names(target, copy)).toBe('ahbi');
    expect(gesture.update({ type: 'moveNodes', ids: ['x'], parent: copy, index: 0 }).ok).toBe(true);
    const dropped = names(target, copy);
    expect(dropped.replace('x', '')).toBe('ahbi');
    gesture.commit();
    expect(documentIn(target).nodes[copy]).toBeDefined();
    expect(names(target, copy)).toBe(dropped);
  });
});

describe('V126-A02 wrapping layers in auto layout', () => {
  it.each([
    [45, 'ahb'],
    [-5, 'hab'],
  ])('keeps the inferred order with the hidden layer at x = %i', (x, order) => {
    const target = editorOf([
      rect('a', 'p1', box(0, 0, 40, 20)),
      rect('h', 'p1', box(x, 0, 4, 20), HIDDEN),
      rect('b', 'p1', box(50, 0, 40, 20)),
    ]);
    const [made] = ok(target, { type: 'addAutoLayout', ids: ['a', 'h', 'b'] });
    expect(names(target, made!)).toBe(order);
  });

  it('sorts hidden layers by position, as inferred', () => {
    const target = editorOf([
      rect('a', 'p1', box(0, 0, 40, 20)),
      rect('h', 'p1', box(20, 0, 40, 20), HIDDEN),
      rect('b', 'p1', box(50, 0, 40, 20)),
      rect('i', 'p1', box(10, 0, 40, 20), HIDDEN),
    ]);
    const [made] = ok(target, { type: 'addAutoLayout', ids: ['a', 'h', 'b', 'i'] });
    expect(names(target, made!)).toBe('aihb');
  });
});

describe('V126-A03 the other ways a frame is copied or rebuilt', () => {
  it('duplicates a page', () => {
    const target = editorOf(row('ahbi'));
    ok(target, { type: 'duplicatePage', id: 'p1' });
    expect(names(target, documentIn(target).pages[1]!.children[0]!)).toBe('ahbi');
  });

  it('makes a component of the frame', () => {
    const target = editorOf(row('ahbi'));
    ok(target, { type: 'createSymbol', ids: ['f'] });
    expect(names(target, 'f')).toBe('ahbi');
  });

  // An instance of the row itself, and of a plain component that holds the row.
  it.each([
    ['ahbi', false],
    ['ahbz', false],
    ['ahbi', true],
    ['ahbz', true],
  ])('detaches an instance of %s, inside a plain component: %s', (order, nested) => {
    const source = nested ? 'o' : 'f';
    const nodes = nested
      ? [
          { ...frame('o', 'p1', box(0, 0, 90, 20), ['f']), type: 'symbol' },
          ...row(order, 'o'),
          { ...instance, symbol: 'o' },
        ]
      : [...asComponent(row(order)), instance];
    const orderIn = (target: Editor, id: string) =>
      names(target, nested ? nodeIn(target, id).children![0]! : id);
    const detached = editorOf(nodes);
    ok(detached, { type: 'detachInstances', ids: ['k'] });
    expect(orderIn(detached, 'k')).toBe(order);

    const orphaned = editorOf(nodes);
    ok(orphaned, { type: 'deleteNodes', ids: [source] });
    expect(orderIn(orphaned, 'k')).toBe(order);

    const from = editorOf(nodes);
    ok(from, { type: 'copy', ids: ['k'] });
    const other = editorOf([]);
    const text = from.query({ type: 'clipboard' }) as string;
    const [pasted] = ok(other, { type: 'paste', text });
    expect(nodeIn(other, pasted!).type).toBe('frame');
    expect(orderIn(other, pasted!)).toBe(order);
  });
});

it('V126-A04 places a copy dropped into an existing row by its centre', () => {
  const target = editorOf(row('ahbi'));
  const [copy] = ok(target, { type: 'duplicateNodes', ids: ['a'] });
  const children = nodeIn(target, 'f').children!;
  expect(children.filter((id) => id !== copy)).toEqual(['a', 'h', 'b', 'i']);
  // V127-E1: directly after its original, where the command put it.
  expect(children.indexOf(copy!)).toBe(1);
});
