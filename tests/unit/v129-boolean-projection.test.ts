import { type BooleanNode, type DocumentV8, type InstanceNodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { contoursPath } from '../../packages/editor-core/src/boolean-command.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { createEditor } from '../../packages/editor-core/src/index.js';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import type { Command, DocumentCommand, Editor } from '../../packages/editor-core/src/index.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { build, documentOf, instance, nodeOf, ok, symbol } from '../support/v122-nested.js';
import { bool, box, documentWith, fill, shadow, stroke } from '../support/v129-documents.js';
import {
  drawing,
  drawn,
  equalOf,
  editorOn,
  equalPathOf,
  expectFresh,
  near,
  outcomeIn,
  PAGE,
} from '../support/v129-oracle.js';

// V-129 unit U3 (docs/plans/viz-v129-editable-booleans-contract.md): what a boolean draws, on a
// page and in an instance (A07), and one that has nothing to draw (A09).

/** The booleans of the page without a result, by what `booleanState` answers. */
const NOTHING = {
  allHidden: 'empty',
  failClosed: 'failed',
  failedNested: 'failed',
} as const;

/** The snapshots under the scene IDs that `keep` takes. */
const some = (document: DocumentV8, keep: (id: string) => boolean) =>
  Object.fromEntries([...drawn(document).nodes].filter(([id]) => keep(id)));

describe('V129-A07 drawing (D1)', () => {
  it('draws every boolean of a page as its equal path, and its sources not at all', () => {
    const own = (id: string) => !id.includes('\u0000@');
    const page = some(PAGE, own);
    expect(page).toEqual(some(equalOf(PAGE), own));
    for (const [id, node] of Object.entries(PAGE.nodes)) {
      const { parent } = node;
      if (PAGE.nodes[parent]?.type === 'boolean') expect(page, id).not.toHaveProperty(id);
    }
    expect(page.shadowed).toMatchObject({ effects: [{ kind: 'dropShadow' }] });
    expect(page.mixed).toBeDefined();
  });

  it('draws the copies of an instance as the equal path of each copy', () => {
    const under = (instanceId: string) => (id: string) => id.startsWith(`${instanceId}\u0000`);
    const expected = equalOf(PAGE);
    // At the source's size the copies are the source's own nodes.
    expect(some(PAGE, under('same'))).toEqual(some(expected, under('same')));
    expect(Object.keys(some(PAGE, under('same')))).toContain('same\u0000@cut');
    // A resized one computes its own result over copies that were mapped.
    near(some(PAGE, under('large')), some(expected, under('large')), 1e-9);
    // A property hides the hole of one instance only.
    const nodes = Object.fromEntries(
      Object.entries(PAGE.nodes).map(([id, node]) => [
        id,
        id === 'hole' ? { ...node, visible: false } : node,
      ]),
    );
    const without = equalOf({ ...PAGE, nodes });
    const plain = { ...without.nodes, whole: { ...without.nodes.whole!, properties: undefined } };
    expect(some(PAGE, under('whole'))).toEqual(
      some({ ...without, nodes: plain as never }, under('whole')),
    );
  });

  it('keeps the box of the frame for its paints during a gesture, past which the result goes', () => {
    const gradient = {
      kind: 'linear',
      transform: [1, 0, 0, 1, 0, 0],
      stops: [
        { offset: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
        { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
      ],
      spread: 'pad',
    };
    const document = documentWith({
      b1: bool(
        { a: box(0, 0, 50, 50), b: box(40, 40, 50, 50) },
        { ...box(100, 100, 90, 90), op: 'union', fills: [fill(0, { paint: gradient })] },
      ),
    });
    const editor = editorOn(document);
    const held = drawing(editor);
    const { gesture } = internalsOf(editor);
    gesture.begin();
    expect(gesture.replace([{ type: 'nudgeNodes', ids: ['b'], dx: 200, dy: 0 }]).ok).toBe(true);
    const during = documentOf(editor);
    expect(during.nodes.b1!.frame).toEqual(document.nodes.b1!.frame);
    expectFresh(editor, held, 'during');
    expect(Object.fromEntries(held.scene().nodes)).toEqual(
      Object.fromEntries(drawn(equalOf(during)).nodes),
    );
    // The selection box follows the result past the frame (B2).
    const { booleans } = internalsOf(editor);
    expect(boundsOf(during, ['b1'], booleans)).toEqual(box(100, 100, 290, 90).frame);
    gesture.commit();
    expect(nodeOf(editor, 'b1').frame).toEqual(box(100, 100, 290, 90).frame);
    expectFresh(editor, held, 'after');
  });

  it('draws the result of sources that a gesture began flat', () => {
    const document = documentWith({
      b1: bool(
        { a: box(0, 0, 50, 0), b: box(10, 0, 20, 0) },
        { ...box(100, 100, 50, 0), op: 'union', fills: [fill(1)] },
      ),
    });
    const editor = editorOn(document);
    const held = drawing(editor);
    const { gesture } = internalsOf(editor);
    gesture.begin();
    const frames = [{ id: 'a', ...box(0, 0, 50, 30) }];
    expect(gesture.replace([{ type: 'setFrames', frames }]).ok).toBe(true);
    expectFresh(editor, held, 'during');
    expect(held.scene().nodes.get('b1')).toMatchObject({ kind: 'path' });
    gesture.commit();
    expectFresh(editor, held, 'after');
  });
});

describe('V129-D1 an image that the renderer cannot draw', () => {
  const [image] = Object.keys(PAGE.images!);
  const pictured = [fill(0, { paint: { kind: 'image', image, scaleMode: 'fill', scale: 1 } })];
  const reported = (own: object, source: object) => {
    const document = {
      ...build({
        s: symbol({
          b1: bool({ a: { ...box(0, 0, 9, 9), ...source } }, { ...box(0, 0, 9, 9), ...own }),
        }),
        i: instance('s'),
      }),
      images: PAGE.images!,
    };
    const editor = createEditor({ document });
    const named: (readonly string[] | undefined)[] = [];
    editor.subscribe((event) => {
      if (event.type === 'diagnostic') named.push(event.nodeIds);
    });
    drawing(editor);
    return named;
  };

  it('is reported for a boolean, and not for a source, which is not drawn', () => {
    expect(reported({ fills: pictured }, {})).toEqual([['b1', 'i']]);
    expect(reported({ fills: [fill(1)] }, { fills: pictured })).toEqual([]);
  });
});

describe('V129-A07 copy and paste (I4)', () => {
  const text = (editor: Editor, ids: string[]) => {
    ok(editor, { type: 'copy', ids });
    return editor.query({ type: 'clipboard' })!;
  };

  it('pastes a boolean with its sources, in its document and in another', () => {
    const from = editorOn(PAGE);
    const copied = text(from, ['nested']);
    for (const into of [from, editorOn(build({}))]) {
      const held = drawing(into);
      const [id] = ok(into, { type: 'paste', text: copied });
      const pasted = nodeOf(into, id!) as BooleanNode;
      expect(pasted).toMatchObject({ type: 'boolean', op: 'subtract' });
      expect(pasted.children.map((child) => nodeOf(into, child).type)).toEqual([
        'rectangle',
        'boolean',
      ]);
      expect(outcomeIn(documentOf(into), id!)).toEqual(outcomeIn(PAGE, 'nested'));
      expectFresh(into, held, 'pasted');
    }
  });

  it('pastes a source as the layer it is, outside the boolean', () => {
    const from = editorOn(PAGE);
    const copied = text(from, ['k1b']);
    ok(from, { type: 'setScope', id: 'shadowed' });
    for (const into of [from, editorOn(build({}))]) {
      const [id] = ok(into, { type: 'paste', text: copied });
      const { parent, stroke: own } = nodeOf(into, id!) as never as Record<string, unknown>;
      expect(parent).toBe('page-1');
      expect(own).toEqual(stroke(2));
    }
  });
});

describe('V129-A09 a boolean without a result (R3, R5, F1)', () => {
  it('draws nothing and is named, on its own page only', () => {
    const editor = editorOn(PAGE);
    const page = drawn(PAGE);
    for (const [id, state] of Object.entries(NOTHING)) {
      expect(editor.booleanState(id), id).toBe(state);
      expect(page.nodes.has(id), id).toBe(false);
    }
    // The inner one of a failed boolean too, and one that is a source.
    expect(editor.booleanState('failedNested-inner')).toBe('failed');
    expect(editor.booleanState('emptyNestedTop-inner')).toBe('empty');
    expect(editor.booleanState('emptyNestedTop')).toBe('ok');
    for (const id of ['heavy', 'rowMate', 'gone', 'constructor', 5 as never]) {
      expect(editor.booleanState(id), String(id)).toBeUndefined();
    }
    ok(editor, { type: 'setActivePage', id: 'page-2' });
    expect(editor.booleanState('heavy')).toBe('too-large');
    expect(editor.booleanState('nested')).toBeUndefined();
    expect([...drawn(PAGE, 'page-2').nodes.keys()]).toEqual(['beside']);
  });

  it('has its frame as its content box, and as its visual bounds with its effects', () => {
    const { booleans, expansions } = internalsOf(editorOn(PAGE));
    for (const id of [...Object.keys(NOTHING), 'heavy']) {
      const node = PAGE.nodes[id]!;
      near(boundsOf(PAGE, [id], booleans), node.frame, 1e-9, id);
      near(visualBounds(PAGE, node, expansions, booleans), node.frame, 1e-9, id);
      const lit = { ...node, effects: [shadow({ offsetX: 0, offsetY: 0, radius: 4 })] } as never;
      const { x, width } = visualBounds(PAGE, lit, expansions, booleans);
      expect(x, id).toBeLessThan(node.frame.x);
      expect(width, id).toBeGreaterThan(node.frame.width);
    }
  });

  it.each([...Object.keys(NOTHING), 'heavy'])('takes every edit: %s', (id) => {
    const page = PAGE.pages.find((entry) => entry.children.includes(id))!.id;
    const [first] = (PAGE.nodes[id] as BooleanNode).children;
    const editor = editorOn(PAGE);
    ok(editor, { type: 'setActivePage', id: page });
    const held = drawing(editor);
    const commands: Command[] = [
      { type: 'nudgeNodes', ids: [id], dx: 5, dy: 5 },
      { type: 'nudgeNodes', ids: [first!], dx: 0.5, dy: 0 },
      { type: 'setFrames', frames: [{ id, ...box(10, 10, 300, 200) }] },
      { type: 'rotateNodes', ids: [id], angle: 0.5 },
      { type: 'flipNodes', ids: [id], axis: 'horizontal' },
      { type: 'scaleNodes', ids: [id], factor: 1.5 },
      { type: 'setStyle', ids: [id], style: { opacity: 0.5 } },
      { type: 'setLayerState', ids: [first!], locked: true },
      { type: 'duplicateNodes', ids: [id], offset: { x: 5, y: 5 } },
      { type: 'groupNodes', ids: [id], kind: 'group' },
      { type: 'createSymbol', ids: [id] },
    ];
    for (const command of commands) {
      ok(editor, command);
      ok(editor, { type: 'undo' });
      ok(editor, { type: 'redo' });
    }
    expectFresh(editor, held, id);
    ok(editor, { type: 'ungroupNodes', id });
    expectFresh(editor, held, id);
  });

  it('comes back when a source leaves the failing place', () => {
    const editor = editorOn(PAGE);
    const held = drawing(editor);
    ok(editor, { type: 'nudgeNodes', ids: ['failClosed-rootB'], dx: 400, dy: 0 });
    expect(editor.booleanState('failClosed')).toBe('ok');
    expect(held.scene().nodes.has('failClosed')).toBe(true);
    ok(editor, { type: 'undo' });
    expect(editor.booleanState('failClosed')).toBe('failed');
    expect(held.scene().nodes.has('failClosed')).toBe(false);
  });
});

/** Booleans on the page, in a group, in a frame with auto layout and in a component. */
const MIXED = () =>
  documentWith({
    b1: bool(
      { a: box(0, 0, 60, 40), b: { type: 'ellipse', ...box(30, 20, 50, 40) } },
      { ...box(0, 0, 80, 60), fills: [fill(1)] },
    ),
    b2: bool(
      {
        c: { ...box(0, 0, 60, 60), cornerRadii: [9, 0, 0, 9] },
        b3: bool(
          { d: box(0, 0, 30, 30), e: { type: 'ellipse', ...box(10, 10, 30, 30) } },
          { ...box(40, 40, 40, 40), op: 'intersect', rotation: 0.3 },
        ),
      },
      { ...box(150, 0, 85, 85), op: 'union', fills: [fill(1)], stroke: stroke(3), rotation: 0.4 },
    ),
    g: {
      type: 'group',
      ...box(300, 0, 100, 100),
      children: {
        b4: bool(
          { m: box(0, 0, 60, 40), n: { type: 'ellipse', ...box(30, 20, 50, 40) } },
          { ...box(0, 0, 80, 60), op: 'exclude', fills: [fill(0.5)], effects: [shadow()] },
        ),
        h: { ...box(80, 80, 20, 20), fills: [fill(1)] },
      },
    },
    f: {
      type: 'frame',
      ...box(0, 200, 300, 100),
      fills: [fill(0.5)],
      autoLayout: {
        direction: 'horizontal',
        gap: 5,
        padding: [5, 5, 5, 5],
        primaryAlign: 'start',
        counterAlign: 'start',
      },
      children: {
        b5: bool(
          { i: box(0, 0, 40, 40), j: box(20, 20, 40, 40) },
          { ...box(5, 5, 60, 60), op: 'intersect', fills: [fill(1)] },
        ),
        r: { ...box(70, 5, 30, 30), fills: [fill(1)] },
      },
    },
    s: symbol(
      {
        b6: bool(
          { k: box(0, 0, 50, 50), l: { type: 'ellipse', ...box(25, 25, 50, 50) } },
          { ...box(10, 10, 75, 75), op: 'subtract', fills: [fill(1)] },
        ),
      },
      box(350, 200, 100, 100),
    ),
    i1: instance('s', box(500, 200, 100, 100)),
    i2: instance('s', box(650, 200, 160, 70)),
  });

/** A random command of A04's kinds on the current document. */
function randomCommand(editor: Editor, rand: () => number): Command {
  const document = documentOf(editor);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const all = Object.values(document.nodes);
  const booleans = all.filter((node) => node.type === 'boolean');
  const sources = all.filter((node) => document.nodes[node.parent]?.type === 'boolean');
  const any = pick(all.filter((node) => node.type !== 'symbol'));
  const target = pick([pick(sources), pick(sources), pick(booleans), any]) ?? any;
  const { id, frame } = target;
  const by = () => Math.round((rand() - 0.5) * 60);
  const size = () => Math.round(5 + rand() * 80);
  const small = all.length < 60;
  const instances = all.filter((node): node is InstanceNodeV8 => node.type === 'instance');
  const commands: (() => Command)[] = [
    () => ({ type: 'nudgeNodes', ids: [id], dx: by(), dy: by() }),
    () => ({ type: 'nudgeNodes', ids: [id], dx: by(), dy: by() }),
    () => ({
      type: 'setFrames',
      frames: [{ id, frame: { ...frame, width: size(), height: size() } }],
    }),
    () => ({ type: 'rotateNodes', ids: [id], angle: rand() }),
    () => ({ type: 'flipNodes', ids: [id], axis: pick(['horizontal', 'vertical']) }),
    () => ({ type: 'scaleNodes', ids: [id], factor: pick([0.5, 1.5]) }),
    () => ({ type: 'setLayerState', ids: [id], visible: !target.visible }),
    () => ({ type: 'setStyle', ids: [id], style: { opacity: pick([0.5, 1]) } }),
    () => ({ type: 'reorderNodes', ids: [id], op: pick(['front', 'back']) }),
    () => ({ type: 'undo' }),
    () => ({ type: 'undo' }),
    () => ({ type: 'redo' }),
    () =>
      small
        ? { type: 'duplicateNodes', ids: [id], offset: { x: 10, y: 10 } }
        : { type: 'deleteNodes', ids: [id] },
    () => ({ type: 'deleteNodes', ids: [id] }),
    () => ({ type: 'moveNodes', ids: [id], parent: pick([...booleans, any]).id, index: 0 }),
    () => ({ type: 'moveNodes', ids: [id], parent: 'page-1', index: 0 }),
    () => ({ type: 'groupNodes', ids: [id], kind: 'group' }),
    () => ({ type: 'ungroupNodes', id }),
    () => ({ type: 'detachInstances', ids: [pick(instances)?.id ?? id] }),
  ];
  return pick(commands)();
}

describe('V129-A07 oracle (3): any order of commands leaves what a new editor reads', () => {
  it.each([1, 2, 3, 4])(
    'over 500 random commands, part %i',
    (part) => {
      const rand = mulberry32(0x7129 * part);
      let passed = 0;
      let editor = editorOn(MIXED());
      let held = drawing(editor);
      const states = new Set<string | undefined>();
      for (let step = 0; step < 500; step += 1) {
        if (step % 50 === 0) {
          editor = editorOn(MIXED());
          held = drawing(editor);
        }
        const command = randomCommand(editor, rand);
        const gesture = rand() < 0.2 ? internalsOf(editor).gesture : null;
        const at = `${part}/${step} ${JSON.stringify(command)}`;
        if (gesture !== null && gesture.begin()) {
          const result = gesture.replace([command as DocumentCommand]);
          if (result.ok) expectFresh(editor, held, `${at} (gesture)`);
          if (rand() < 0.5) gesture.commit();
          else gesture.cancel();
          passed += result.ok ? 1 : 0;
        } else passed += editor.execute(command).ok ? 1 : 0;
        expectFresh(editor, held, at);
        for (const id of Object.keys(documentOf(editor).nodes)) states.add(editor.booleanState(id));
      }
      expect(passed).toBeGreaterThan(300);
      expect(states).toContain('ok');
      expect(states).toContain('empty');
    },
    60_000,
  );
});

it('the equal path of the oracle has the outline of the result', () => {
  const outcome = outcomeIn(PAGE, 'union');
  if (outcome.state !== 'ok') throw new Error(outcome.state);
  const path = equalPathOf(PAGE.nodes.union as BooleanNode, (id) => PAGE.nodes[id])!;
  expect(path.path.verbs).toEqual(contoursPath(outcome.contours).verbs);
});
