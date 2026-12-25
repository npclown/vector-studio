import {
  parseDocument,
  serializeDocument,
  validateDocument,
  type AutoLayout,
  type Constraint,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { DocumentCommand, Editor } from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { alignEnabled } from '../../packages/ui/src/align-model.js';
import {
  inAutoLayout,
  placementCommand,
  placementOf,
  resizingSection,
} from '../../packages/ui/src/layout-model.js';
import {
  autoLayout,
  box,
  documentOf,
  editorOf,
  frame,
  frameIn,
  nodeIn,
  ok,
  rawDocument,
  rect,
  sizing,
  type Box,
  type Loose,
} from '../support/v78-layout-documents.js';
import { HOLDERS, useHolder } from '../support/v125-holders.js';

// V-78 U3 (docs/plans/viz-v78-auto-layout-options-contract.md): absolute children of auto-layout
// frames. V78-A01, A04, A06 and A07 for `layoutPosition`.

const pinned = (horizontal: Constraint, vertical: Constraint = 'start') => ({
  constraints: { horizontal, vertical },
});
const ABSOLUTE = { layoutPosition: 'absolute' };
const HUG = { layoutSizing: sizing('hug', 'hug') };

/**
 * A row `f` at (100, 100) with `a` and `b` (40 × 20, gap 10) and the absolute badge `z` (20 × 10)
 * on its top right corner, painted last.
 */
function card(
  badge: Record<string, unknown> = pinned('end'),
  extra: Record<string, unknown> = HUG,
  layout: Partial<AutoLayout> = {},
): Loose[] {
  return [
    frame('f', 'p1', box(100, 100, 90, 20), ['a', 'b', 'z'], {
      autoLayout: autoLayout({ gap: 10, ...layout }),
      ...extra,
    }),
    rect('a', 'f', box(0, 0, 40, 20)),
    rect('b', 'f', box(50, 0, 40, 20)),
    rect('z', 'f', box(80, -5, 20, 10), { ...ABSOLUTE, ...badge }),
  ];
}

/** The card with its badge as a path, which a mask group takes as its mask. */
function masked(): Loose[] {
  const nodes = card();
  const { cornerRadii: _radii, ...rest } = nodes[3]!;
  void _radii;
  nodes[0] = { ...nodes[0]!, children: ['a', 'b', 'z', 'y'] };
  nodes[3] = {
    ...rest,
    type: 'path',
    path: {
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 1, 0, 1, 1],
      fillRule: 'nonzero',
    },
  };
  return nodes;
}

const size = (id: string, frameBox: Box): DocumentCommand => ({
  type: 'setFrames',
  frames: [{ id, frame: frameBox }],
});
const order = (target: Editor, id = 'f') => nodeIn(target, id).children!.join('');
const positionOf = (target: Editor, id: string) =>
  (nodeIn(target, id) as { layoutPosition?: string }).layoutPosition;
const documentIn = (target: Editor) => target.getSnapshot().document;

describe('V78-A01 layoutPosition in the document', () => {
  const withPosition = (value: unknown) =>
    validateDocument(rawDocument([rect('a', 'p1', box(0, 0, 10, 10), { layoutPosition: value })]));

  it('round-trips after layoutSizing, stored under any parent', () => {
    const document = documentOf([
      rect('a', 'p1', box(0, 0, 10, 10), { ...ABSOLUTE, layoutSizing: sizing('fill', 'fixed') }),
    ]);
    const text = serializeDocument(document);
    expect(text).toMatch(/"layoutSizing":\s*\{[^}]*\},\s*"layoutPosition":\s*"absolute"/);
    const parsed = parseDocument(text);
    expect(parsed.ok && serializeDocument(parsed.document)).toBe(text);
  });

  it('drops auto and refuses anything else at its path', () => {
    const result = withPosition('auto');
    expect(result.ok && 'layoutPosition' in result.document.nodes.a!).toBe(false);
    for (const value of ['fixed', true, null, 1]) {
      expect(withPosition(value)).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path: '/nodes/a/layoutPosition',
      });
    }
  });

  it('refuses the field in a clipboard fragment before v8', () => {
    const target = editorOf([rect('a', 'p1', box(0, 0, 10, 10), ABSOLUTE)]);
    ok(target, { type: 'copy', ids: ['a'] });
    const copied = target.query({ type: 'clipboard' }) as string;
    const older = copied.replace('"schemaVersion":8,', '"schemaVersion":7,');
    expect(older).not.toBe(copied);
    expect(target.execute({ type: 'paste', text: older })).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
    });
  });

  it('refuses the field before v8', () => {
    const raw = {
      ...rawDocument([rect('a', 'p1', box(0, 0, 10, 10), ABSOLUTE)]),
      schemaVersion: 7,
    };
    expect(validateDocument(raw).ok).toBe(false);
  });
});

describe.each(HOLDERS)('V78-P1 and E1 absolute children are out of the flow, on a %s', (holder) => {
  useHolder(holder);
  it('takes no space and stays where it is put', () => {
    const target = editorOf(card());
    ok(target, size('a', box(0, 0, 60, 20)));
    expect(frameIn(target, 'f').width).toBe(110);
    expect(frameIn(target, 'b').x).toBe(70);
    ok(target, size('z', box(-30, 40, 20, 10)));
    expect(frameIn(target, 'z')).toEqual(box(-30, 40, 20, 10));
    expect(frameIn(target, 'f')).toEqual(box(100, 100, 110, 20));
    expect(order(target)).toBe('abz');
  });

  it('is not floated or sorted by a gesture', () => {
    const target = editorOf(card());
    const { gesture } = internalsOf(target);
    gesture.begin();
    gesture.update(size('z', box(-30, 0, 20, 10)));
    gesture.commit();
    expect(frameIn(target, 'z').x).toBe(-30);
    expect(order(target)).toBe('abz');
  });

  it('does not lay out its parent by moving', () => {
    // The stored width disagrees with the content, so a layout would show.
    const nodes = card();
    nodes[0] = { ...nodes[0]!, frame: box(100, 100, 300, 20) };
    const target = editorOf(nodes);
    ok(target, size('z', box(5, 5, 20, 10)));
    expect(frameIn(target, 'f').width).toBe(300);
  });

  it('refits a group whose member stores an inert field', () => {
    const target = editorOf(
      [
        { ...frame('g', 'p1', box(0, 0, 50, 10), ['a', 'b']), type: 'group' } as Loose,
        rect('a', 'g', box(0, 0, 10, 10)),
        rect('b', 'g', box(40, 0, 10, 10), ABSOLUTE),
      ].map((node) => {
        if (node.type !== 'group') return node;
        const { fill, stroke, ...rest } = node as Record<string, unknown>;
        void fill;
        void stroke;
        return rest as Loose;
      }),
    );
    ok(target, size('b', box(90, 0, 10, 10)));
    expect(frameIn(target, 'g').width).toBe(100);
  });
});

describe.each(HOLDERS)('V78-P2 absolute children follow their constraints, on a %s', (holder) => {
  useHolder(holder);
  it.each([
    ['start', box(80, -5, 20, 10)],
    ['center', box(100, -5, 20, 10)],
    ['end', box(120, -5, 20, 10)],
    ['startEnd', box(80, -5, 60, 10)],
  ] as const)('%s, when the frame grows around its content', (constraint, expected) => {
    const target = editorOf(card(pinned(constraint)));
    ok(target, size('a', box(0, 0, 80, 20)));
    expect(frameIn(target, 'f').width).toBe(130);
    expect(frameIn(target, 'z')).toEqual(expected);
    ok(target, { type: 'undo' });
    expect(frameIn(target, 'z')).toEqual(box(80, -5, 20, 10));
  });

  it('when the frame is resized by hand or by its parent, hidden or not', () => {
    const target = editorOf(card({ ...pinned('end', 'end'), visible: false }, {}));
    ok(target, size('f', box(100, 100, 190, 50)));
    expect(frameIn(target, 'z')).toEqual(box(180, 25, 20, 10));

    const nodes = card(pinned('end'), { ...pinned('startEnd') });
    nodes[0] = { ...nodes[0]!, parent: 'p' };
    const inner = editorOf([frame('p', 'p1', box(0, 0, 200, 200), ['f']), ...nodes]);
    ok(inner, size('p', box(0, 0, 250, 200)));
    expect(frameIn(inner, 'f').width).toBe(140);
    expect(frameIn(inner, 'z').x).toBe(130);
  });

  it('when a parent layout fills the frame', () => {
    const nodes = card(pinned('end'), { layoutSizing: sizing('fill', 'hug') });
    nodes[0] = { ...nodes[0]!, parent: 'p' };
    const target = editorOf([
      frame('p', 'p1', box(0, 0, 90, 200), ['f'], {
        autoLayout: autoLayout({ direction: 'vertical' }),
      }),
      ...nodes,
    ]);
    ok(target, size('p', box(0, 0, 150, 200)));
    expect(frameIn(target, 'f').width).toBe(150);
    expect(frameIn(target, 'z').x).toBe(140);
  });

  it('settles the subtree, and keeps a hugging axis', () => {
    const inner = (id: string) => [
      frame(id, 'f', box(10, 0, 30, 10), [`${id}1`], {
        ...ABSOLUTE,
        ...pinned('startEnd'),
        autoLayout: autoLayout({ primaryAlign: 'end' }),
        ...(id === 'h' ? HUG : {}),
      }),
      rect(`${id}1`, id, box(0, 0, 30, 10)),
    ];
    const nodes = card();
    nodes[0] = { ...nodes[0]!, children: ['a', 'b', 'z', 'h', 'i'] };
    const target = editorOf([...nodes, ...inner('h'), ...inner('i')]);
    ok(target, size('a', box(0, 0, 80, 20)));
    expect(frameIn(target, 'i').width).toBe(70);
    expect(frameIn(target, 'i1').x).toBe(40);
    expect(nodeIn(target, 'h').layoutSizing).toEqual(sizing('hug', 'hug'));
    expect(frameIn(target, 'h')).toEqual(box(10, 0, 30, 10));
  });

  it('gives one result for a participant and a badge resized in one update or in several', () => {
    const run = (steps: readonly number[]) => {
      const target = editorOf(card());
      const { gesture } = internalsOf(target);
      gesture.begin();
      for (const width of steps) {
        gesture.update({
          type: 'setFrames',
          frames: [
            { id: 'a', frame: box(0, 0, 40 + width, 20) },
            { id: 'z', frame: box(80, -5, 20 + width, 10) },
          ],
        });
      }
      const live = frameIn(target, 'z');
      gesture.commit();
      expect(frameIn(target, 'z')).toEqual(live);
      return live;
    };
    expect(run([30])).toEqual(box(110, -5, 50, 10));
    expect(run([5, 80, -10, 30, 30])).toEqual(run([30]));
  });

  it('gives an equal result when an update is repeated', () => {
    const target = editorOf(card(pinned('startEnd'), {}));
    const { gesture } = internalsOf(target);
    gesture.begin();
    for (let i = 0; i < 2; i += 1) {
      gesture.update(size('f', box(100, 100, 120, 20)));
      expect(frameIn(target, 'z')).toEqual(box(80, -5, 50, 10));
    }
    gesture.commit();
    expect(frameIn(target, 'z')).toEqual(box(80, -5, 50, 10));
  });

  it('does not add up over the updates of a gesture on a participant', () => {
    const target = editorOf(card(pinned('startEnd')));
    const { gesture } = internalsOf(target);
    gesture.begin();
    // 90 wide with a 20 wide child: at 70 or less the child is 0 wide.
    for (const width of [20, 1, 100, 1]) gesture.update(size('a', box(0, 0, width, 20)));
    expect(frameIn(target, 'z').width).toBe(0);
    gesture.update(size('a', box(0, 0, 40, 20)));
    expect(frameIn(target, 'z')).toEqual(box(80, -5, 20, 10));
    gesture.update(size('a', box(0, 0, 50, 20)));
    gesture.commit();
    expect(frameIn(target, 'z')).toEqual(box(80, -5, 30, 10));
  });

  it.each(['center', 'startEnd'] as const)(
    'returns a %s child when the frame is dragged past its opposite side and back',
    (constraint) => {
      const target = editorOf(card(pinned(constraint), {}));
      const start = frameIn(target, 'z');
      const { gesture } = internalsOf(target);
      gesture.begin();
      gesture.update(size('f', box(100, 100, 30, 20)));
      const flipped = gesture.edit({
        kind: 'mirror',
        frames: [{ id: 'f', frame: box(50, 100, 50, 20) }],
        x: true,
        y: false,
        scaled: { x: true, y: false },
      });
      expect(flipped.ok).toBe(true);
      const mirrored = frameIn(target, 'z');
      gesture.edit({
        kind: 'mirror',
        frames: [{ id: 'f', frame: box(50, 100, 50, 20) }],
        x: true,
        y: false,
        scaled: { x: true, y: false },
      });
      expect(frameIn(target, 'z')).toEqual(mirrored);
      gesture.update(size('f', box(100, 100, 90, 20)));
      expect(frameIn(target, 'z')).toEqual(start);
      gesture.update(size('f', box(100, 100, 110, 20)));
      gesture.commit();
      expect(frameIn(target, 'z')).toEqual(
        constraint === 'center' ? box(90, -5, 20, 10) : box(80, -5, 40, 10),
      );
    },
  );

  it('lays out an absolute auto layout child while it is resized', () => {
    const nodes = () => {
      const list = card();
      list[3] = frame('z', 'f', box(10, 0, 30, 10), ['c', 'd'], {
        ...ABSOLUTE,
        autoLayout: autoLayout(),
      });
      return [
        ...list,
        rect('c', 'z', box(0, 0, 20, 10), { layoutSizing: sizing('fill', 'fixed') }),
        rect('d', 'z', box(20, 0, 10, 10)),
      ];
    };
    const target = editorOf(nodes());
    const { gesture } = internalsOf(target);
    gesture.begin();
    for (const width of [50, 80, 80]) {
      gesture.update(size('z', box(10, 0, width, 10)));
      expect(frameIn(target, 'c').width).toBe(width - 10);
      expect(frameIn(target, 'd').x).toBe(width - 10);
    }
    gesture.commit();
    expect(frameIn(target, 'c').width).toBe(70);

    const scaled = editorOf(nodes());
    const drag = internalsOf(scaled).gesture;
    drag.begin();
    for (let i = 0; i < 2; i += 1) {
      const result = drag.edit({
        kind: 'map',
        ids: ['a', 'z'],
        map: { ox: 0, oy: 0, tx: 0, ty: 0, sx: 2, sy: 1, psi: 0 },
      });
      expect(result.ok).toBe(true);
    }
    const live = frameIn(scaled, 'c');
    expect(live.width).toBe(50);
    drag.commit();
    expect(frameIn(scaled, 'c')).toEqual(live);
  });

  it('maps once over the commands of one replace', () => {
    const nodes = card(pinned('end'), {});
    const target = editorOf(nodes);
    const { gesture } = internalsOf(target);
    gesture.begin();
    for (let i = 0; i < 2; i += 1) {
      gesture.replace([size('f', box(100, 100, 120, 20)), size('f', box(100, 100, 150, 20))]);
      expect(frameIn(target, 'z').x).toBe(140);
    }
    gesture.commit();
    expect(frameIn(target, 'z').x).toBe(140);
  });

  it('starts from what an earlier update made of the child, without adding up', () => {
    const target = editorOf(card(pinned('startEnd')));
    const { gesture } = internalsOf(target);
    gesture.begin();
    gesture.update(size('z', box(75, -5, 20, 10)));
    gesture.update({ type: 'setNodeProps', id: 'z', props: { opacity: 0.5 } });
    for (const width of [5, 100, 5, 40]) gesture.update(size('a', box(0, 0, width, 20)));
    expect(frameIn(target, 'z')).toEqual(box(75, -5, 20, 10));
    expect(nodeIn(target, 'z').opacity).toBe(0.5);
    gesture.commit();
    expect(frameIn(target, 'z')).toEqual(box(75, -5, 20, 10));
    expect(nodeIn(target, 'z').opacity).toBe(0.5);
  });

  /** The card whose badge `z` is a frame with the layer `d` and the absolute child `y`. */
  function nested(layout: Record<string, unknown>): Editor {
    const list = card();
    list[3] = frame('z', 'f', box(10, 0, 30, 10), ['d', 'y'], {
      ...ABSOLUTE,
      ...pinned('startEnd'),
      ...layout,
    });
    return editorOf([
      ...list,
      rect('d', 'z', box(0, 0, 10, 10)),
      rect('y', 'z', box(5, 0, 20, 5), { ...ABSOLUTE, ...pinned('startEnd') }),
    ]);
  }

  it.each([
    ['auto layout', { autoLayout: autoLayout() }],
    ['plain', {}],
  ])('does not add up when a layer inside an %s child is resized too', (_kind, layout) => {
    const run = (widths: readonly number[]) => {
      const target = nested(layout);
      const { gesture } = internalsOf(target);
      gesture.begin();
      for (const width of widths) {
        gesture.update({
          type: 'setFrames',
          frames: [
            { id: 'a', frame: box(0, 0, width, 20) },
            { id: 'd', frame: box(0, 0, width / 4, 10) },
          ],
        });
      }
      const live = [...'fabdyz'].map((id) => frameIn(target, id));
      gesture.commit();
      expect([...'fabdyz'].map((id) => frameIn(target, id))).toEqual(live);
      return live;
    };
    expect(run([1, 100, 50])).toEqual(run([50]));
    expect(run([50])[5]).toEqual(box(10, 0, 40, 10));
    expect(run([50])[4]).toEqual(box(5, 0, 30, 5));
  });

  it('does not add up in an absolute child of an absolute child', () => {
    const target = nested({ autoLayout: autoLayout() });
    const { gesture } = internalsOf(target);
    gesture.begin();
    gesture.update(size('a', box(0, 0, 20, 20)));
    gesture.update({ type: 'setNodeProps', id: 'z', props: { opacity: 0.5 } });
    for (const width of [35, 20, 40]) gesture.update(size('a', box(0, 0, width, 20)));
    expect(frameIn(target, 'z')).toEqual(box(10, 0, 30, 10));
    expect(frameIn(target, 'y')).toEqual(box(5, 0, 20, 5));
    gesture.commit();
    expect(frameIn(target, 'y')).toEqual(box(5, 0, 20, 5));
  });

  it('follows a hugging frame that changes at the commit', () => {
    const target = editorOf(card());
    const { gesture } = internalsOf(target);
    gesture.begin();
    // `a` floats out of the row until the commit puts it back, and `b` grows.
    gesture.update({
      type: 'setFrames',
      frames: [
        { id: 'a', frame: box(300, 0, 40, 20) },
        { id: 'b', frame: box(50, 0, 60, 20) },
      ],
    });
    gesture.commit();
    expect(order(target)).toBe('baz');
    expect(frameIn(target, 'z').x + 10).toBe(frameIn(target, 'f').width);
  });
});

describe.each(HOLDERS)('V78-E2a, E4 and detach, on a %s', (holder) => {
  useHolder(holder);
  // These cases put the card, or a layer of it, into a component, which holds no other component.
  const onFrame = it.runIf(holder === 'frame');
  const loose = (id: string, x: number) => rect(id, 'p1', box(x, 300, 10, 10));

  it('drops children behind the badge, one or two', () => {
    const target = editorOf([...card(), loose('m', 0), loose('n', 20)]);
    ok(target, size('a', box(200, 0, 40, 20)));
    expect(order(target)).toBe('baz');
    ok(target, { type: 'moveNodes', ids: ['m', 'n'], parent: 'f', index: 3 });
    expect(order(target)).toMatch(/z$/);
    expect(nodeIn(target, 'f').children).toHaveLength(5);
  });

  it('keeps the place of the participants when all of them move', () => {
    const nodes = card();
    nodes[0] = { ...nodes[0]!, children: ['a', 'b', 'z'] };
    const target = editorOf(nodes);
    ok(target, {
      type: 'setFrames',
      frames: [
        { id: 'a', frame: box(300, 0, 40, 20) },
        { id: 'b', frame: box(200, 0, 40, 20) },
      ],
    });
    expect(order(target)).toMatch(/z$/);
  });

  it('keeps the badge on top of a duplicated and a pasted card', () => {
    const target = editorOf(card());
    const [copy] = ok(target, { type: 'duplicateNodes', ids: ['f'] });
    ok(target, { type: 'copy', ids: ['f'] });
    const [pasted] = ok(target, { type: 'paste' });
    for (const id of [copy!, pasted!]) {
      const children = nodeIn(target, id).children!;
      expect(children.map((child) => nodeIn(target, child).name)).toEqual(['a', 'b', 'z']);
      expect(positionOf(target, children[2]!)).toBe('absolute');
      expect(frameIn(target, children[2]!)).toEqual(box(80, -5, 20, 10));
    }
  });

  it('keeps an inert field inside a copied card without auto layout', () => {
    const target = editorOf(card());
    ok(target, { type: 'removeAutoLayout', ids: ['f'] });
    expect(positionOf(target, 'z')).toBe('absolute');
    const [copy] = ok(target, { type: 'duplicateNodes', ids: ['f'] });
    expect(positionOf(target, nodeIn(target, copy!).children![2]!)).toBe('absolute');
    const [badge] = ok(target, { type: 'duplicateNodes', ids: ['z'] });
    expect(positionOf(target, badge!)).toBeUndefined();
  });

  it('stays absolute in another auto-layout frame and becomes normal elsewhere', () => {
    const target = editorOf([
      ...card(),
      frame('k', 'p1', box(0, 300, 50, 50), ['k1'], { autoLayout: autoLayout() }),
      rect('k1', 'k', box(0, 0, 20, 20)),
    ]);
    ok(target, { type: 'moveNodes', ids: ['z'], parent: 'k', index: 1 });
    expect(positionOf(target, 'z')).toBe('absolute');
    expect(frameIn(target, 'k1')).toEqual(box(0, 0, 20, 20));
    ok(target, { type: 'moveNodes', ids: ['z'], parent: 'p1', index: 0 });
    expect(positionOf(target, 'z')).toBeUndefined();
  });

  it.each(['group', 'maskGroup'] as const)(
    'makes and splits a %s in place, or in the flow',
    (kind) => {
      const target = editorOf([...masked(), rect('y', 'f', box(0, 30, 10, 10), ABSOLUTE)]);
      const [group] = ok(target, { type: 'groupNodes', ids: ['z', 'y'], kind });
      expect(positionOf(target, group!)).toBe('absolute');
      expect([positionOf(target, 'z'), positionOf(target, 'y')]).toEqual([undefined, undefined]);
      expect(frameIn(target, 'f').width).toBe(90);
      ok(target, { type: 'ungroupNodes', id: group! });
      expect([positionOf(target, 'z'), positionOf(target, 'y')]).toEqual(['absolute', 'absolute']);
      expect(frameIn(target, 'z')).toEqual(box(80, -5, 20, 10));
      const [mixed] = ok(target, { type: 'groupNodes', ids: ['b', 'z'], kind: 'group' });
      expect(positionOf(target, mixed!)).toBeUndefined();
      expect(positionOf(target, 'z')).toBeUndefined();
    },
  );

  onFrame('passes the field to a symbol', () => {
    const symbol = editorOf(card());
    const [made] = ok(symbol, { type: 'createSymbol', ids: ['z'] });
    expect(positionOf(symbol, made!)).toBe('absolute');
    expect(positionOf(symbol, 'z')).toBeUndefined();
  });

  it('passes the field to a wrapping frame', () => {
    const wrapped = editorOf(card());
    const [holder] = ok(wrapped, { type: 'addAutoLayout', ids: ['z'] });
    expect(positionOf(wrapped, holder!)).toBe('absolute');
    expect(positionOf(wrapped, 'z')).toBeUndefined();
    expect(frameIn(wrapped, 'f').width).toBe(90);
  });

  /** The card with a second absolute layer `y`. */
  function twoBadges() {
    const nodes = card();
    nodes[0] = { ...nodes[0]!, children: ['a', 'b', 'z', 'y'] };
    nodes.push(rect('y', 'f', box(90, 0, 20, 10), ABSOLUTE));
    return nodes;
  }

  it('passes the field to a boolean result', () => {
    const target = editorOf(twoBadges());
    const [result] = ok(target, { type: 'booleanNodes', ids: ['z', 'y'], op: 'union' });
    expect(positionOf(target, result!)).toBe('absolute');
    expect(frameIn(target, 'f').width).toBe(90);
  });

  onFrame('passes the field to a component set', () => {
    const set = editorOf(twoBadges());
    const symbols = ['z', 'y'].flatMap((id) => ok(set, { type: 'createSymbol', ids: [id] }));
    expect(symbols.map((id) => positionOf(set, id))).toEqual(['absolute', 'absolute']);
    const [holder] = ok(set, { type: 'combineAsVariants', ids: symbols });
    expect(positionOf(set, holder!)).toBe('absolute');
    expect(symbols.map((id) => positionOf(set, id))).toEqual([undefined, undefined]);
  });

  it('infers a layout from the children that are not absolute, and maps the others', () => {
    const nodes = card();
    const { autoLayout: _layout, layoutSizing: _sizing, ...plain } = nodes[0]!;
    void _layout;
    void _sizing;
    nodes[0] = { ...plain, frame: box(100, 100, 120, 20) };
    const target = editorOf(nodes);
    ok(target, { type: 'addAutoLayout', ids: ['f'] });
    expect(nodeIn(target, 'f').autoLayout).toMatchObject({ direction: 'horizontal', gap: 10 });
    expect(order(target)).toBe('abz');
    // The badge keeps its distance to the right edge, wherever the inferred hug puts it.
    expect(frameIn(target, 'f').width - frameIn(target, 'z').x).toBe(40);
  });

  /** A symbol that holds the card and `m`, and an instance of it. */
  function instanced() {
    const target = editorOf([...card(), loose('m', 0)]);
    const [symbol] = ok(target, { type: 'createSymbol', ids: ['f', 'm'] });
    const [instance] = ok(target, { type: 'createInstance', symbol: symbol! });
    return { target, symbol: symbol!, instance: instance! };
  }
  const childNamed = (target: Editor, id: string, name: string) =>
    nodeIn(target, id).children!.find((child) => nodeIn(target, child).name === name)!;

  onFrame('keeps the field of the copies when an instance is detached, resized or not', () => {
    const { target, symbol, instance } = instanced();
    ok(target, { type: 'detachInstances', ids: [instance] });
    const inner = childNamed(target, instance, 'f');
    expect(nodeIn(target, inner).children!.map((id) => nodeIn(target, id).name)).toEqual([
      'a',
      'b',
      'z',
    ]);
    const badge = childNamed(target, inner, 'z');
    expect(positionOf(target, badge)).toBe('absolute');
    expect(frameIn(target, badge)).toEqual(box(80, -5, 20, 10));

    ok(target, {
      type: 'setNodeProps',
      id: 'f',
      props: { constraints: pinned('startEnd').constraints },
    });
    const [wide] = ok(target, { type: 'createInstance', symbol });
    const own = frameIn(target, wide!);
    ok(target, size(wide!, { ...own, width: own.width + 60 }));
    ok(target, { type: 'detachInstances', ids: [wide!] });
    const stretched = childNamed(target, wide!, 'f');
    const pin = frameIn(target, childNamed(target, stretched, 'z'));
    expect(pin.x + 10).toBe(frameIn(target, stretched).width);
  });

  it('keeps the field of a detached instance that is absolute itself', () => {
    const target = editorOf([...card(), loose('m', 0)]);
    const [symbol] = ok(target, { type: 'createSymbol', ids: ['m'] });
    const [instance] = ok(target, { type: 'createInstance', symbol: symbol! });
    ok(target, { type: 'moveNodes', ids: [instance!], parent: 'f', index: 3 });
    ok(target, { type: 'setLayout', ids: [instance!], layoutPosition: 'absolute' });
    ok(target, { type: 'detachInstances', ids: [instance!] });
    expect(nodeIn(target, instance!).type).toBe('frame');
    expect(positionOf(target, instance!)).toBe('absolute');
    expect(frameIn(target, 'f').width).toBe(90);
  });

  onFrame('reflects an absolute child in the box of its frame in a flipped instance', () => {
    const { target, instance } = instanced();
    ok(target, { type: 'flipNodes', ids: [instance], axis: 'horizontal' });
    ok(target, { type: 'detachInstances', ids: [instance] });
    const inner = childNamed(target, instance, 'f');
    // The participants keep their slots, the badge goes from the right corner to the left one.
    expect(frameIn(target, childNamed(target, inner, 'a')).x).toBe(0);
    expect(frameIn(target, childNamed(target, inner, 'z'))).toEqual(box(-10, -5, 20, 10));
  });
});

describe.each(HOLDERS)('V78-E1 and P3 flips and alignment, on a %s', (holder) => {
  useHolder(holder);
  it('turns an absolute child over where it is', () => {
    const target = editorOf(card());
    ok(target, { type: 'flipNodes', ids: ['z'], axis: 'horizontal' });
    expect(frameIn(target, 'z')).toEqual(box(80, -5, 20, 10));
    expect(order(target)).toBe('abz');
  });

  it('turns two absolute children, or two layers of an absolute group, over together', () => {
    const target = editorOf([...masked(), rect('y', 'f', box(0, 5, 10, 10), ABSOLUTE)]);
    // Their common box goes from 0 to 100.
    ok(target, { type: 'flipNodes', ids: ['z', 'y'], axis: 'horizontal' });
    expect([frameIn(target, 'z').x, frameIn(target, 'y').x]).toEqual([0, 90]);
    ok(target, { type: 'undo' });
    ok(target, { type: 'groupNodes', ids: ['z', 'y'], kind: 'maskGroup' });
    ok(target, { type: 'flipNodes', ids: ['z', 'y'], axis: 'horizontal' });
    expect([frameIn(target, 'z').x, frameIn(target, 'y').x]).toEqual([0, 90]);
  });

  it('enables the align buttons for an absolute child and inside an absolute group', () => {
    const target = editorOf(card());
    expect(alignEnabled(documentIn(target), ['z']).align).toBe(true);
    expect(alignEnabled(documentIn(target), ['a']).align).toBe(false);
    ok(target, { type: 'alignNodes', ids: ['z'], edge: 'left' });
    expect(frameIn(target, 'z').x).toBe(0);
    const [group] = ok(target, { type: 'groupNodes', ids: ['z'], kind: 'group' });
    expect(positionOf(target, group!)).toBe('absolute');
    expect(alignEnabled(documentIn(target), ['z']).align).toBe(true);
  });
});

describe.each(HOLDERS)('V78-A06 setLayout.layoutPosition, on a %s', (holder) => {
  useHolder(holder);
  it('takes a child out of the flow and puts it back at its index, one step each', () => {
    const target = editorOf(card());
    ok(target, { type: 'setLayout', ids: ['a'], layoutPosition: 'absolute' });
    expect(frameIn(target, 'a')).toEqual(box(0, 0, 40, 20));
    expect(frameIn(target, 'b').x).toBe(0);
    expect(frameIn(target, 'f').width).toBe(40);
    ok(target, { type: 'setLayout', ids: ['a'], layoutPosition: 'auto' });
    expect(order(target)).toBe('abz');
    expect(frameIn(target, 'f').width).toBe(90);
    expect('layoutPosition' in nodeIn(target, 'a')).toBe(false);
    ok(target, { type: 'undo' });
    ok(target, { type: 'undo' });
    expect(frameIn(target, 'b').x).toBe(50);
  });

  it('turns fill fixed, also a fill of the same command', () => {
    const nodes = card(pinned('end'), {});
    nodes[1] = { ...nodes[1]!, layoutSizing: sizing('fill', 'fill') };
    const target = editorOf(nodes);
    ok(target, {
      type: 'setLayout',
      ids: ['a', 'b'],
      layoutPosition: 'absolute',
      layoutSizing: { horizontal: 'fill' },
    });
    expect(nodeIn(target, 'a').layoutSizing).toBeUndefined();
    expect(nodeIn(target, 'b').layoutSizing).toBeUndefined();
    ok(target, { type: 'undo' });
    expect(positionOf(target, 'a')).toBeUndefined();
  });

  it('records no step without a change and refuses other values', () => {
    const target = editorOf(card());
    const before = documentIn(target);
    ok(target, { type: 'setLayout', ids: ['z'], layoutPosition: 'absolute' });
    expect(documentIn(target)).toBe(before);
    for (const value of ['fixed', null, 1]) {
      expect(
        target.execute({
          type: 'setLayout',
          ids: ['z'],
          layoutPosition: value,
        } as unknown as DocumentCommand),
      ).toMatchObject({ ok: false, code: 'editor.invalid-command', path: '/layoutPosition' });
    }
  });
});

describe('V78-A07 the Placement select', () => {
  it('shows for layout children, with a mixed state and one command', () => {
    const target = editorOf(card());
    const document = documentIn(target);
    const nodes = (ids: string) => [...ids].map((id) => document.nodes[id]!);
    expect(placementOf(document, nodes('a'))).toEqual({ state: 'one', value: 'auto' });
    expect(placementOf(document, nodes('z'))).toEqual({ state: 'one', value: 'absolute' });
    expect(placementOf(document, nodes('az'))).toEqual({ state: 'mixed' });
    expect(placementOf(document, nodes('af'))).toBeNull();
    expect(placementOf(document, [])).toBeNull();
    expect(placementCommand(nodes('ab'), 'absolute')).toEqual({
      type: 'setLayout',
      ids: ['a', 'b'],
      layoutPosition: 'absolute',
    });
    expect(inAutoLayout(document, nodes('z')[0]!)).toBe(false);
    expect(resizingSection(document, nodes('z'))).toBeNull();
    expect(resizingSection(document, nodes('a'))).not.toBeNull();
  });
});
