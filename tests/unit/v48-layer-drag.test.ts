import { serializeDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import {
  createCounterIdSource as sourceIds,
  createEditor as createSourceEditor,
} from '../../packages/editor-core/src/index.js';
import {
  draggedNodes,
  layerDropAt,
  layerDropCommand,
  type LayerDrop,
} from '../../packages/ui/src/layer-drag.js';
import { layerRows } from '../../packages/ui/src/layer-model.js';

// V-48 contract (docs/plans/viz-v48-layer-drag-contract.md): V48-A01 and A02, the drop targets of
// the layer tree and their commands on a real editor, and V48-A03, `moveNodes` with `order`.

type Spec = Readonly<Record<string, readonly string[]>>;

const box = { x: 0, y: 0, width: 20, height: 20 };

/** A node by the first letter of its ID: r rectangle, l path, f frame, g group, m mask, s symbol, v set. */
function node(id: string, parent: string, tree: Spec, at: number) {
  const kinds: Record<string, string> = { f: 'frame', g: 'group', m: 'maskGroup', s: 'symbol' };
  const type = kinds[id[0]!];
  const common = {
    id,
    name: id,
    parent,
    frame: { ...box, x: at * 7, y: at * 3 },
    rotation: 0,
    constraints: { horizontal: 'start', vertical: 'start' },
    opacity: 1,
    visible: true,
    effects: [],
  };
  const paint = { fill: { r: 0.5, g: 0.5, b: 0.5, a: 1 }, stroke: null };
  if (type === 'group' || type === 'maskGroup') return { ...common, type, children: tree[id] };
  if (type !== undefined) return { ...common, type, children: tree[id] ?? [], ...paint };
  return { ...common, type: 'rectangle', cornerRadii: [0, 0, 0, 0], ...paint };
}

/** An editor over `tree`: `p` is the page; children are listed back first. */
function editorOf(tree: Spec, create = createEditor, ids = createCounterIdSource): Editor {
  const nodes: Record<string, unknown> = {};
  let at = 0;
  const visit = (owner: string) => {
    for (const id of tree[owner] ?? []) {
      nodes[id] = node(id, owner, tree, (at += 1));
      visit(id);
    }
  };
  visit('p');
  return create({
    document: {
      schemaVersion: 8,
      id: 'doc',
      pages: [{ id: 'p', name: 'Page', children: [...tree.p!] }],
      nodes,
    },
    ids: ids('n'),
  });
}

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code}`);
  return result.ids;
}

const depthOf = (target: Editor) => target.getSnapshot().history.undoDepth;
const childrenIn = (target: Editor, id: string): readonly string[] | undefined => {
  const { document } = target.getSnapshot();
  const page = document.pages.find((entry) => entry.id === id);
  return page?.children ?? (document.nodes[id] as { children?: readonly string[] })?.children;
};

/**
 * The target of dragging `drag` (the selection, its first row pressed) to `fraction` of `over`'s
 * row, moved `shift` indents sideways, with the containers of `open` open.
 */
function aim(
  target: Editor,
  open: readonly string[],
  drag: readonly string[],
  over: string,
  fraction: number,
  shift = 0,
) {
  const { document, activePage } = target.getSnapshot();
  const rows = layerRows(document, activePage, new Set(open), drag);
  const moved = draggedNodes(document, drag, drag[0]!);
  const pressed = rows.find((row) => row.id === drag[0])!;
  const at = rows.findIndex((row) => row.id === over);
  const drop = layerDropAt(document, activePage, rows, moved, at + fraction, pressed.depth + shift);
  return { drop, moved };
}

const place = (drop: LayerDrop | null) =>
  drop === null ? null : [drop.kind, drop.gap, drop.depth, drop.parent, drop.index];

/** The page corners of `ids`, through the selection's handles (the selection comes back). */
function cornersOf(target: Editor, ids: Iterable<string>) {
  const { selection } = target.getSnapshot();
  const corners = [...ids].flatMap((id) => {
    ok(target, { type: 'setSelection', ids: [id] });
    return target.query({ type: 'handles' })!.corners;
  });
  ok(target, { type: 'setSelection', ids: selection });
  return corners;
}

/** Runs the drop and checks V48-A02's page placement and one undo step, then returns the orders of `owners`. */
function dropped(
  target: Editor,
  aimed: ReturnType<typeof aim>,
  owners: readonly string[],
): readonly (readonly string[] | undefined)[] {
  const before = serializeDocument(target.getSnapshot().document);
  const corners = cornersOf(target, aimed.moved);
  const steps = depthOf(target);
  ok(target, layerDropCommand(aimed.moved, aimed.drop!));
  const orders = owners.map((id) => childrenIn(target, id));
  expect(depthOf(target)).toBe(steps + 1);
  // M1-A05's tolerance.
  cornersOf(target, aimed.moved).forEach((corner, i) => {
    for (const axis of ['x', 'y'] as const) {
      const from = corners[i]![axis];
      expect(Math.abs(corner[axis] - from)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(from)));
    }
  });
  ok(target, { type: 'undo' });
  expect(serializeDocument(target.getSnapshot().document)).toBe(before);
  ok(target, { type: 'redo' });
  return orders;
}

// Rows of FLAT, top first: r3, r2, r1.
const FLAT: Spec = { p: ['r1', 'r2', 'r3'] };
// Rows of NESTED, all open, top first: r9, f1, g1, r4, r3, r2, r1.
const NESTED: Spec = { p: ['r1', 'f1', 'r9'], f1: ['r2', 'g1'], g1: ['r3', 'r4'] };
const ALL = ['f1', 'g1'];

describe('V48-A01 and A02: gaps between siblings', () => {
  it('moves a row up, down, to the top and to the bottom', () => {
    const cases: [string, string, number, unknown, string[]][] = [
      ['r1', 'r3', 0.8, ['gap', 1, 0, 'p', 1], ['r2', 'r1', 'r3']],
      ['r1', 'r3', 0.2, ['gap', 0, 0, 'p', 2], ['r2', 'r3', 'r1']],
      ['r3', 'r1', 0.2, ['gap', 2, 0, 'p', 1], ['r1', 'r3', 'r2']],
      ['r3', 'r1', 1, ['gap', 3, 0, 'p', 0], ['r3', 'r1', 'r2']],
    ];
    for (const [drag, over, fraction, expected, order] of cases) {
      const target = editorOf(FLAT);
      const aimed = aim(target, [], [drag], over, fraction);
      expect(place(aimed.drop)).toEqual(expected);
      expect(dropped(target, aimed, ['p'])).toEqual([order]);
    }
  });

  it('has no target where nothing would change', () => {
    const target = editorOf(FLAT);
    for (const [over, fraction] of [
      ['r3', 0.8],
      ['r2', 0.1],
      ['r2', 0.9],
      ['r1', 0.1],
    ] as const) {
      expect(aim(target, [], ['r2'], over, fraction).drop).toBeNull();
    }
  });

  it('gathers a selection beside a moved row, in its document order', () => {
    // r1 and r3 are dragged below r3, itself a moved row: both land above r2.
    const target = editorOf(FLAT);
    const aimed = aim(target, [], ['r1', 'r3'], 'r3', 0.9);
    expect(place(aimed.drop)).toEqual(['gap', 1, 0, 'p', 1]);
    expect(dropped(target, aimed, ['p'])).toEqual([['r2', 'r1', 'r3']]);
  });
});

describe('V48-A01 and A02: containers', () => {
  it('drops inside a closed or open container, on top', () => {
    for (const open of [[], ALL]) {
      const target = editorOf(NESTED);
      const aimed = aim(target, open, ['r1'], 'f1', 0.5);
      expect(place(aimed.drop)).toEqual(['inside', 1, 1, 'f1', 2]);
      expect(dropped(target, aimed, ['p', 'f1'])).toEqual([
        ['f1', 'r9'],
        ['r2', 'g1', 'r1'],
      ]);
    }
  });

  it('drops on top of an open container from its lower edge, and behind a closed one', () => {
    const target = editorOf(NESTED);
    expect(place(aim(target, ALL, ['r9'], 'f1', 0.9).drop)).toEqual(['gap', 2, 1, 'f1', 2]);
    expect(place(aim(target, [], ['r9'], 'f1', 0.9).drop)).toEqual(['gap', 2, 0, 'p', 1]);
  });

  it('chooses the level at the end of nested containers by the sideways move', () => {
    // g1 is f1's lowest child here, so three levels end below r3.
    const tree: Spec = { p: ['r1', 'f1', 'r9'], f1: ['g1', 'r2'], g1: ['r3', 'r4'] };
    const target = editorOf(tree);
    const at = (shift: number) => place(aim(target, ALL, ['r9'], 'r3', 0.9, shift).drop);
    expect(at(0)).toEqual(['gap', 6, 0, 'p', 1]);
    expect(at(1)).toEqual(['gap', 6, 1, 'f1', 0]);
    expect(at(2)).toEqual(['gap', 6, 2, 'g1', 0]);
    expect(at(9)).toEqual(['gap', 6, 2, 'g1', 0]);
    expect(at(-9)).toEqual(['gap', 6, 0, 'p', 1]);
  });

  it('drags the last child out by moving left, over its own row or its neighbour', () => {
    for (const [over, fraction] of [
      ['r2', 0.2],
      ['r2', 0.8],
    ] as const) {
      const target = editorOf(NESTED);
      expect(aim(target, ['f1'], ['r2'], over, fraction).drop).toBeNull();
      const aimed = aim(target, ['f1'], ['r2'], over, fraction, -1);
      expect(aimed.drop).toMatchObject({ kind: 'gap', depth: 0, parent: 'p', index: 1 });
      expect(dropped(target, aimed, ['p', 'f1'])).toEqual([['r1', 'r2', 'f1', 'r9'], ['g1']]);
    }
  });

  it('keeps an only child in place until it moves left, then deletes the emptied group', () => {
    const target = editorOf({ p: ['r1', 'g1'], g1: ['r2'] });
    expect(aim(target, ['g1'], ['r2'], 'r2', 0.8).drop).toBeNull();
    const aimed = aim(target, ['g1'], ['r2'], 'r2', 0.8, -1);
    expect(dropped(target, aimed, ['p', 'g1'])).toEqual([['r1', 'r2'], undefined]);
  });

  it('drops into an empty open frame by its middle, or one level in from its lower edge', () => {
    const target = editorOf({ p: ['r1', 'f1'], f1: [] });
    expect(place(aim(target, ['f1'], ['r1'], 'f1', 0.5).drop)).toEqual(['inside', 0, 1, 'f1', 0]);
    expect(place(aim(target, ['f1'], ['r1'], 'f1', 0.9, 1).drop)).toEqual(['gap', 1, 1, 'f1', 0]);
  });

  it('never drops a container into itself', () => {
    const target = editorOf(NESTED);
    for (const over of ['f1', 'g1', 'r4', 'r3', 'r2']) {
      for (const fraction of [0.1, 0.5, 0.9]) {
        for (const shift of [0, 1, 2]) {
          const { drop } = aim(target, ALL, ['f1'], over, fraction, shift);
          expect(drop, `${over} ${fraction} ${shift}`).toBeNull();
        }
      }
    }
  });

  it('moves a selected node inside a selected container with it', () => {
    const target = editorOf(NESTED);
    const aimed = aim(target, ALL, ['f1', 'r3', 'r9'], 'r1', 1);
    expect([...aimed.moved]).toEqual(['f1', 'r9']);
    expect(dropped(target, aimed, ['p', 'g1'])).toEqual([
      ['f1', 'r9', 'r1'],
      ['r3', 'r4'],
    ]);
  });

  it('takes the pressed row alone when it is not selected', () => {
    const { document } = editorOf(NESTED).getSnapshot();
    expect([...draggedNodes(document, ['r9', 'r1'], 'r2')]).toEqual(['r2']);
  });

  it('keeps page placement into and out of a turned frame', () => {
    const target = editorOf(NESTED);
    ok(target, { type: 'rotateNodes', ids: ['f1'], angle: 0.7 });
    expect(dropped(target, aim(target, [], ['r1'], 'f1', 0.5), ['f1'])).toEqual([
      ['r2', 'g1', 'r1'],
    ]);
    const out = aim(target, ALL, ['r3', 'r2'], 'r9', 0.1);
    expect(dropped(target, out, ['p'])).toEqual([['f1', 'r9', 'r2', 'r3']]);
  });

  it('offers a component set to symbols only', () => {
    const target = editorOf({ p: ['r1', 's1', 's2', 's3'] });
    const set = ok(target, { type: 'combineAsVariants', ids: ['s1', 's2'] })[0]!;
    expect(aim(target, [], ['r1'], set, 0.5).drop).toBeNull();
    expect(aim(target, [], ['s3'], set, 0.5).drop).toMatchObject({ parent: set, index: 2 });
    expect(aim(target, [], ['s3', 'r1'], set, 0.5).drop).toBeNull();
  });

  it('makes a path dropped at the bottom of a mask group the mask, and refuses another type', () => {
    const target = editorOf({ p: ['r1', 'r2'] });
    const path = (x: number) =>
      ok(target, {
        type: 'createPath',
        verbs: ['move', 'line', 'line', 'close'],
        points: [x, 0, x + 30, 0, x, 30],
      })[0]!;
    const mask = path(0);
    const other = path(50);
    ok(target, { type: 'reorderNodes', ids: [mask], op: 'back' });
    const group = ok(target, { type: 'groupNodes', ids: [mask, 'r2'], kind: 'maskGroup' })[0]!;
    const first = childrenIn(target, group)![0]!;
    const refused = aim(target, [group], ['r1'], first, 0.9, 1);
    expect(refused.drop).toMatchObject({ parent: group, index: 0 });
    expect(target.execute(layerDropCommand(refused.moved, refused.drop!))).toMatchObject({
      ok: false,
      code: 'editor.invalid-mask-source',
    });
    const aimed = aim(target, [group], [other], first, 0.9, 1);
    expect(dropped(target, aimed, [group])[0]![0]).toBe(other);
  });
});

describe('V48-A03: moveNodes order in an auto-layout frame', () => {
  /** Frame f1 is a row of r1, r2, r3 (20 wide); r9 lies far to its right on the page. */
  const row = () => {
    const target = editorOf(
      { p: ['f1', 'r9'], f1: ['r1', 'r2', 'r3'] },
      createSourceEditor,
      sourceIds,
    );
    ok(target, {
      type: 'setFrames',
      frames: [
        { id: 'r1', frame: { ...box, x: 0 } },
        { id: 'r2', frame: { ...box, x: 20 } },
        { id: 'r3', frame: { ...box, x: 40 } },
        { id: 'r9', frame: { ...box, x: 900 } },
      ],
    });
    ok(target, { type: 'addAutoLayout', ids: ['f1'] });
    ok(target, {
      type: 'setLayout',
      ids: ['f1'],
      autoLayout: {
        direction: 'horizontal',
        gap: 0,
        padding: [0, 0, 0, 0],
        primaryAlign: 'start',
        counterAlign: 'start',
      },
    });
    return target;
  };
  const xs = (target: Editor) =>
    childrenIn(target, 'f1')!.map((id) => target.getSnapshot().document.nodes[id]!.frame.x);
  const move = (order?: 'drop' | 'index') =>
    ({
      type: 'moveNodes',
      ids: ['r9'],
      parent: 'f1',
      index: 1,
      ...(order === undefined ? {} : { order }),
    }) as const;
  const KEPT = ['r1', 'r9', 'r2', 'r3'];
  const BY_PLACE = ['r1', 'r2', 'r3', 'r9'];

  it('keeps the index with order index, and the drop order without it', () => {
    for (const [order, expected] of [
      ['index', KEPT],
      ['drop', BY_PLACE],
      [undefined, BY_PLACE],
    ] as const) {
      const target = row();
      ok(target, move(order));
      expect(childrenIn(target, 'f1')).toEqual(expected);
      expect(xs(target)).toEqual([0, 20, 40, 60]);
      ok(target, { type: 'undo' });
      expect(childrenIn(target, 'f1')).toEqual(['r1', 'r2', 'r3']);
    }
  });

  it('refuses another order', () => {
    expect(row().execute({ ...move(), order: 'top' } as never)).toEqual({
      ok: false,
      code: 'editor.invalid-command',
      path: '/order',
    });
  });

  it('carries the flag to a gesture commit until a later step clears it', () => {
    const place900 = { type: 'setFrames', frames: [{ id: 'r9', frame: { ...box, x: 900 } }] };
    type Step = readonly ['update', unknown] | readonly ['replace', readonly unknown[]];
    const runs: [readonly Step[], readonly string[]][] = [
      [[['update', move('index')]], KEPT],
      [[['replace', [move('index')]]], KEPT],
      [
        [
          ['update', move('index')],
          ['update', place900],
        ],
        BY_PLACE,
      ],
      [
        [
          ['replace', [move('index')]],
          ['replace', [move()]],
        ],
        BY_PLACE,
      ],
      [
        [
          ['update', move('index')],
          ['update', { ...move(), parent: 'p', index: 0 }],
          ['update', { ...move(), index: 0 }],
        ],
        // Back in by its place on the page, level with r2, and not by index 0.
        ['r1', 'r2', 'r9', 'r3'],
      ],
      [
        [
          ['replace', [move()]],
          ['replace', [move('index')]],
        ],
        KEPT,
      ],
    ];
    for (const [steps, expected] of runs) {
      const target = row();
      const { gesture } = internalsOf(target) as unknown as {
        gesture: {
          begin(): unknown;
          update(command: unknown): { ok: boolean };
          replace(commands: unknown): { ok: boolean };
          commit(): void;
        };
      };
      gesture.begin();
      for (const [kind, value] of steps) {
        expect(gesture[kind](value).ok).toBe(true);
      }
      gesture.commit();
      expect(childrenIn(target, 'f1'), JSON.stringify(steps)).toEqual(expected);
    }
  });
});
