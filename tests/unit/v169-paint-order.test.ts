import type { AutoLayout, DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { paintOrder, type Command, type Editor } from '../../packages/editor-core/src/index.js';
import { adoptionOwner } from '../../packages/editor-core/src/adopt.js';
import { expandedId } from '../../packages/editor-core/src/projector.js';
import { marqueeHits } from '../../packages/editor-core/src/hit-test.js';
import { resolveFocus } from '../../packages/ui/src/instance-focus.js';
import { pathSpec } from '../support/v129-documents.js';
import { fills, red } from '../support/v138-instances.js';
import { documentOf, instance, nodeOf, ok, oneStep, symbol } from '../support/v122-nested.js';
import { fresh, onStage, type Stage } from '../support/v147-instances.js';
import { itemsOf } from '../support/v155-random-documents.js';
import {
  auto,
  box,
  docOf,
  editorOf,
  FIRST,
  laidOut,
  random,
  row,
  shape,
  type Spec,
  type Specs,
} from '../support/v169-layout.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), section 6: the
// order in which the children of a holder are drawn, and all that reads it (V169-A05).

const RED = { fills: fills(red) };
const plate = (width: number, height: number, more: object = {}) =>
  shape(width, height, { ...RED, ...more });
const absolute = (x: number, y: number, more: object = {}) =>
  plate(30, 30, { frame: box(x, y, 30, 30), layoutPosition: 'absolute', ...more });
/** Four layers of 40, each over 20 of the one before it. */
const four = (more: Specs = {}): Specs => ({
  ...{ a: plate(40, 40), b: plate(40, 40), c: plate(40, 40), d: plate(40, 40) },
  ...more,
});
const lapped = (children: Specs, layout: Partial<AutoLayout> = FIRST, more: object = {}): Spec =>
  row({ gap: -20, ...layout }, children, { frame: box(0, 0, 300, 100), ...more });
const view = (document: unknown): Editor => {
  const editor = editorOf(document);
  ok(editor, { type: 'setViewportSize', width: 1200, height: 800 });
  ok(editor, { type: 'setSnapping', enabled: false });
  return editor;
};

/** The layers `ids` in the order in which the scene draws them. */
function scene({ renderer }: Stage, ids: readonly string[]): readonly string[] {
  const { nodes, rootOrder } = renderer.mirror.readRetainedScene()!;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const found: string[] = [];
  const visit = (id: string): void => {
    const node = byId.get(id)!;
    if (!node.visible) return;
    const layer = ids.find((one) => id === one || id.startsWith(`${one}#`));
    if (layer !== undefined && !found.includes(layer)) found.push(layer);
    if (node.kind === 'container') node.children.forEach(visit);
  };
  rootOrder.forEach(visit);
  return found;
}

describe('V169-A05 the order (Z1)', () => {
  const orderOf = (children: Specs, layout: Partial<AutoLayout> = FIRST) => {
    const { nodes } = docOf({ f: row(layout, children) });
    return paintOrder(nodes.f!, (id) => nodes[id]);
  };

  it('turns the flow around and keeps an absolute layer in its place, in every slot', () => {
    expect(orderOf(four())).toEqual(['d', 'c', 'b', 'a']);
    const names = ['a', 'b', 'c', 'd'];
    for (const [slot, name] of names.entries()) {
      const flow = names.filter((one) => one !== name).reverse();
      expect(orderOf(four({ [name]: absolute(0, 0) }))).toEqual([
        ...flow.slice(0, slot),
        name,
        ...flow.slice(slot),
      ]);
      // A hidden layer turns with the others.
      expect(orderOf(four({ [name]: plate(9, 9, { visible: false }) }))).toEqual(
        [...names].reverse(),
      );
    }
    expect(orderOf(four({ a: absolute(0, 0), c: absolute(0, 0, { visible: false }) }))).toEqual([
      ...['a', 'd', 'c', 'b'],
    ]);
  });

  it('is `children` itself for all else', () => {
    const { nodes } = docOf({
      f: row({}, four()),
      g: { type: 'group', frame: box(0, 0, 9, 9), children: { x: plate(9, 9), y: plate(9, 9) } },
    });
    const lookup = (id: string) => nodes[id];
    for (const id of ['f', 'g'] as const) {
      expect(paintOrder(nodes[id]!, lookup)).toBe((nodes[id] as { children: unknown }).children);
    }
    expect(paintOrder(nodes.x!, lookup)).toEqual([]);
  });
});

describe('V169-A05 what reads it (Z2)', () => {
  /** A holder, and an instance of a component that is one and has one inside. */
  const page = (): Specs => ({
    f: lapped(four({ c: absolute(30, 10) })),
    k: symbol(
      {
        m: plate(40, 40),
        n: lapped({ p: plate(40, 40), q: plate(40, 40) }, FIRST, { frame: box(0, 0, 60, 40) }),
      },
      { frame: box(0, 200, 80, 40), autoLayout: auto({ gap: -20, ...FIRST }), ...RED },
    ),
    i: instance('k', { frame: box(200, 200, 80, 40) }),
  });

  it('the scene of a document and of an instance', () => {
    const stage = onStage(view(laidOut(page())));
    if (process.env.DBG)
      console.log(stage.renderer.mirror.readRetainedScene()!.nodes.map((n) => n.id));
    expect(scene(stage, ['a', 'b', 'c', 'd'])).toEqual(['d', 'b', 'c', 'a']);
    const inside = ['m', 'n', 'p', 'q'].map((id) => expandedId('i', id));
    const [m, n, p, q] = inside;
    expect(scene(stage, inside)).toEqual([n, q, p, m]);
  });

  it('the pointer meets the first of two that overlap', () => {
    const hit = (layout: Partial<AutoLayout>) => {
      const editor = view(laidOut({ f: lapped(four(), layout) }));
      ok(editor, { type: 'setScope', id: 'f' });
      const point = { x: 30, y: 10 };
      const modifiers = { shift: false, alt: false, meta: false, ctrl: false };
      for (const kind of ['pointerdown', 'pointerup'] as const) {
        ok(editor, { type: 'input', event: { kind, point, modifiers } });
      }
      return editor.getSnapshot().selection;
    };
    expect(hit(FIRST)).toEqual(['a']);
    expect(hit({})).toEqual(['b']);
  });

  it('the marquee lists in it', () => {
    const document = laidOut({ f: lapped(four()) });
    expect(marqueeHits(document, 'page-1', box(5, 5, 200, 50), 'f')).toEqual(['d', 'c', 'b', 'a']);
  });

  it('the outline view', () => {
    const editor = view(laidOut(page()));
    ok(editor, { type: 'setOutlineView', enabled: true });
    const ids = itemsOf(editor).map(({ id }) => id);
    expect(ids.filter((id) => /^[abcd]$/u.test(id))).toEqual(['d', 'b', 'c', 'a']);
    const last = ids.filter((id) => id.includes('i') && /[mpq]$/u.test(id));
    expect(last.map((id) => id.at(-1))).toEqual(['q', 'p', 'm']);
  });

  it('a layer goes into the one of two frames that is on top', () => {
    const frames = {
      a: { type: 'frame', frame: box(0, 0, 40, 40), children: {} },
      b: { type: 'frame', frame: box(0, 0, 40, 40), children: {} },
    };
    const owner = (layout: Partial<AutoLayout>) =>
      adoptionOwner(laidOut({ f: lapped(frames, layout) }), 'page-1', null, { x: 30, y: 10 });
    expect(owner(FIRST)).toBe('a');
    expect(owner({})).toBe('b');
  });

  it('the instance that a double click in a group finds first', () => {
    const document = laidOut({
      k: symbol({ m: plate(40, 40) }, { frame: box(500, 0, 40, 40) }),
      g: {
        ...{ type: 'group', frame: box(0, 0, 300, 100) },
        children: { f: lapped({ i: instance('k'), j: instance('k') }) },
      },
    });
    const asked: string[] = [];
    resolveFocus(document, ['g'], (id) => {
      asked.push(id);
      return null;
    });
    expect(asked).toEqual(['i', 'j']);
  });
});

describe('V169-A05 a scene kept step by step equals a fresh one', () => {
  const start = (): DocumentV8 =>
    laidOut({
      f: lapped(four({ n: lapped({ p: plate(40, 40), q: plate(40, 40), r: absolute(5, 5) }) })),
      k: symbol(
        { m: plate(40, 40), o: absolute(5, 5), s: plate(40, 40) },
        { frame: box(0, 200, 60, 40), autoLayout: auto({ gap: -20, ...FIRST }) },
      ),
      i: instance('k', { frame: box(200, 200, 60, 40) }),
    });
  const LAYERS = ['a', 'b', 'c', 'd', 'n', 'p', 'q', 'r', 'm', 'o', 's'];
  const drawn = (editor: Editor) => {
    const { nodes } = documentOf(editor);
    const walk = (id: string): string[] => {
      const node = nodes[id]!;
      if (!node.visible) return [];
      return [id, ...paintOrder(node, (child) => nodes[child]).flatMap(walk)];
    };
    return walk('f').slice(1);
  };

  it('over each edit that changes the order', () => {
    const stage = onStage(view(start()));
    const steps: Command[] = [
      { type: 'setLayout', ids: ['f'], autoLayout: { firstOnTop: false } },
      { type: 'setLayout', ids: ['f'], autoLayout: { firstOnTop: true } },
      { type: 'setLayout', ids: ['b'], layoutPosition: 'absolute' },
      { type: 'setLayout', ids: ['b'], layoutPosition: 'auto' },
      { type: 'setLayout', ids: ['r'], layoutPosition: 'auto' },
      { type: 'reorderNodes', ids: ['a'], op: 'front' },
      { type: 'setLayerState', ids: ['c'], visible: false },
      { type: 'setLayerState', ids: ['c'], visible: true },
      { type: 'setLayout', ids: ['k'], autoLayout: { firstOnTop: false } },
      { type: 'setLayout', ids: ['k'], autoLayout: { firstOnTop: true } },
      { type: 'setLayout', ids: ['s'], layoutPosition: 'absolute' },
      { type: 'removeAutoLayout', ids: ['n'] },
      { type: 'undo' },
      { type: 'deleteNodes', ids: ['d'] },
    ];
    for (const command of steps) {
      ok(stage.editor, command);
      const what = JSON.stringify(command);
      fresh(stage, what);
      expect(scene(stage, LAYERS.slice(0, 8)), what).toEqual(drawn(stage.editor));
    }
  });

  it('over random edits', () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const next = random(seed);
      const stage = onStage(view(start()));
      const some = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
      for (let i = 0; i < 12; i += 1) {
        const ids = [some(LAYERS)];
        const command = some<Command>([
          {
            ...{ type: 'setLayout', ids: [some(['f', 'n', 'k'])] },
            autoLayout: { firstOnTop: next() < 0.5 },
          },
          { type: 'setLayout', ids, layoutPosition: some(['auto', 'absolute']) },
          { type: 'reorderNodes', ids, op: some(['front', 'back', 'forward', 'backward']) },
          { type: 'setLayerState', ids, visible: next() < 0.6 },
        ]);
        stage.editor.execute(command);
        const what = `seed ${seed}: ${JSON.stringify(command)}`;
        fresh(stage, what);
        expect(scene(stage, LAYERS.slice(0, 8)), what).toEqual(drawn(stage.editor));
      }
    }
  });
});

describe('V169-A05 what does not read it (Z3)', () => {
  const list = (editor: Editor, id: string) =>
    (nodeOf(editor, id) as unknown as { children: readonly string[] }).children;

  it('a group, a mask and a boolean take the order of the list', () => {
    const commands: Command[] = [
      { type: 'groupNodes', ids: ['a', 'b'], kind: 'group' },
      { type: 'groupNodes', ids: ['b', 'a'], kind: 'maskGroup' },
      { type: 'booleanNodes', ids: ['b', 'a'], op: 'subtract' },
    ];
    for (const command of commands) {
      const editor = view(
        laidOut({ f: lapped(four({ a: pathSpec({ ...RED, frame: box(0, 0, 40, 40) }) })) }),
      );
      const [id] = oneStep(editor, command);
      expect(list(editor, id!), command.type).toEqual(['a', 'b']);
    }
  });

  it('the layer list and the arrange commands', () => {
    const editor = view(laidOut({ f: lapped(four()) }));
    const before = list(editor, 'f');
    ok(editor, { type: 'setLayout', ids: ['f'], autoLayout: { firstOnTop: false } });
    ok(editor, { type: 'setLayout', ids: ['f'], autoLayout: { firstOnTop: true } });
    expect(list(editor, 'f')).toEqual(before);
    ok(editor, { type: 'reorderNodes', ids: ['a'], op: 'forward' });
    expect(list(editor, 'f')).toEqual(['b', 'a', 'c', 'd']);
    ok(editor, { type: 'reorderNodes', ids: ['a'], op: 'front' });
    expect(list(editor, 'f')).toEqual(['b', 'c', 'd', 'a']);
  });
});
