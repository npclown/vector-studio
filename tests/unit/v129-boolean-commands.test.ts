import type {
  DocumentV8,
  Gradient,
  InstanceNodeV8,
  NodeV8,
  PathNodeV8,
  Stroke,
} from '@vector-studio/model';
import { overridePath, serializeDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { BooleanOp } from '../../packages/editor-core/src/boolean/index.js';
import {
  apply,
  localTransform,
  multiply,
  type Matrix,
} from '../../packages/editor-core/src/geometry.js';
import type { DocumentCommand, Editor } from '../../packages/editor-core/src/index.js';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { destructiveBoolean } from '../support/e41-destructive-boolean.js';
import { makeAsset } from '../support/v32-images.js';
import {
  documentOf,
  fails,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
} from '../support/v122-nested.js';
import {
  after,
  box,
  documentWith,
  edit,
  failure,
  fill,
  pathSpec,
  shadow,
  stroke,
  two,
} from '../support/v129-documents.js';
import { drawn, editorOn, near, newResults, PAGE } from '../support/v129-oracle.js';
import { randomSet } from '../support/v129-sources.js';

// V-129 unit U4 (docs/plans/viz-v129-editable-booleans-contract.md), V129-A11: the commands that make
// a boolean, change its operation and flatten it, and `flatten` as a key action (A13).

const ROW = {
  direction: 'horizontal',
  gap: 0,
  padding: [0, 0, 0, 0],
  primaryAlign: 'start',
  counterAlign: 'start',
};
const OPS: readonly BooleanOp[] = ['union', 'subtract', 'intersect', 'exclude'];
const NAMES = {
  union: 'Union',
  subtract: 'Subtract',
  intersect: 'Intersect',
  exclude: 'Exclude',
} as const;
const gradient = (transform: Gradient['transform'], kind: 'linear' | 'radial' = 'linear') => ({
  kind,
  transform,
  stops: [
    { offset: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
    { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
  ],
  spread: 'pad' as const,
});
const boolNode = (document: DocumentV8, id: string) => {
  const node = document.nodes[id];
  if (node?.type !== 'boolean') throw new Error(`${id} is ${node?.type}`);
  return node;
};
const pathNode = (document: DocumentV8, id: string) => {
  const node = document.nodes[id];
  if (node?.type !== 'path') throw new Error(`${id} is ${node?.type}`);
  return node;
};
const selection = (editor: Editor) => editor.getSnapshot().selection;
const depth = (editor: Editor) => editor.getSnapshot().history.undoDepth;

/** Every gradient that `document` draws, as its transform on the page. */
function gradientsOf(document: DocumentV8): readonly Matrix[] {
  const { nodes } = drawn(document);
  const onPage = (id: string): Matrix => {
    const { parentId, transform } = nodes.get(id)!;
    return parentId === null ? transform : multiply(onPage(parentId), transform);
  };
  return [...nodes.values()].flatMap((node) => {
    if (!('style' in node)) return [];
    const { fill: inside, stroke: line } = node.style as {
      fill: object | null;
      stroke: { color: object } | null;
    };
    return [inside, line?.color].flatMap((paint) =>
      paint !== null && paint !== undefined && 'transform' in paint
        ? [multiply(onPage(node.id), paint.transform as Matrix)]
        : [],
    );
  });
}

/** The numbers of a path in its parent's space: outline points, and every gradient's ends. */
function placed(node: Omit<PathNodeV8, 'id'>) {
  const { width, height } = node.frame;
  const unit = multiply(localTransform(node.frame, node.rotation), [width, 0, 0, height, 0, 0]);
  const ends = (paint: object) => {
    if (!('transform' in paint)) return paint;
    const { transform, ...rest } = paint as Gradient;
    const matrix = multiply(unit, transform);
    return { ...rest, at: [apply(matrix, 0, 0), apply(matrix, 1, 0), apply(matrix, 0, 1)] };
  };
  const { points, verbs, fillRule } = node.path;
  const strokes = [node.stroke, ...(node.moreStrokes ?? [])].filter((s): s is Stroke => s !== null);
  return {
    verbs,
    fillRule,
    points: Array.from({ length: points.length / 2 }, (_, i) =>
      apply(unit, points[2 * i]!, points[2 * i + 1]!),
    ),
    fills: node.fills.map((entry) => ({ ...entry, paint: ends(entry.paint) })),
    strokes: strokes.map((entry) => ({ ...entry, color: ends(entry.color) })),
  };
}
/** Everything of a path but what `placed` compares, and its ID and name. */
function rest(node: Omit<PathNodeV8, 'id'>) {
  const { name, frame, path, fills, stroke: first, moreStrokes, ...others } = node;
  void [name, frame, path, fills, first, moreStrokes];
  return { ...others, id: undefined };
}

describe('V129-E1 booleanNodes', () => {
  const STYLE = {
    fills: [fill(1), fill(0.5, { opacity: 0.4, blendMode: 'multiply' })],
    stroke: stroke(3, { align: 'inside' }),
    moreStrokes: [stroke(1)],
    opacity: 0.5,
    effects: [shadow()],
    blendMode: 'screen',
    constraints: { horizontal: 'center', vertical: 'end' },
  };
  const scene = () =>
    documentWith({
      under: box(0, 0, 5, 5),
      a: { ...box(10, 20, 60, 40), ...STYLE, rotation: 0.3, locked: true },
      between: box(1, 1, 5, 5),
      b: { type: 'ellipse', ...box(40, 30, 50, 40), fills: [fill(0.1)], opacity: 0.7 },
      over: box(2, 2, 5, 5),
    });

  it('wraps the inputs as `groupNodes` does, in one step, with the style of the bottom one', () => {
    for (const op of OPS) {
      const start = scene();
      const made = after(start, { type: 'booleanNodes', ids: ['b', 'a'], op });
      const group = after(start, { type: 'groupNodes', ids: ['b', 'a'], kind: 'group' });
      expect(made.pages).toEqual(group.pages);
      expect(made.pages[0]!.children).toEqual(['under', 'between', 'n1', 'over']);
      for (const id of ['a', 'b']) expect(made.nodes[id]).toEqual(group.nodes[id]);
      expect(boolNode(made, 'n1')).toEqual({
        ...group.nodes.n1,
        ...STYLE,
        type: 'boolean',
        op,
        name: NAMES[op],
      });
    }
  });

  it('selects the boolean, and undo brings the inputs and the selection back', () => {
    const editor = editorOn(scene());
    ok(editor, { type: 'setSelection', ids: ['under', 'b'] });
    expect(oneStep(editor, { type: 'booleanNodes', ids: ['a', 'b'], op: 'union' })).toEqual(['n1']);
    expect(selection(editor)).toEqual(['n1']);
    ok(editor, { type: 'undo' });
    expect(selection(editor)).toEqual(['under', 'b']);
  });

  it('keeps the page pixels of the gradients of a turned bottom input', () => {
    const paint = gradient([0.8, 0.1, -0.2, 0.7, 0.05, 0.1]);
    const start = documentWith({
      a: { ...box(0, 0, 60, 40), rotation: 0.4, fills: [fill(0, { paint })] },
      b: box(50, 30, 40, 40),
    });
    const made = after(start, { type: 'booleanNodes', ids: ['a', 'b'], op: 'union' });
    const ends = (node: NodeV8) => {
      const { width, height } = node.frame;
      const [{ paint: own }] = (node as PathNodeV8).fills as unknown as [{ paint: Gradient }];
      const unit = [width, 0, 0, height, 0, 0] as const;
      const matrix = multiply(
        localTransform(node.frame, node.rotation),
        multiply(unit, own.transform),
      );
      return [apply(matrix, 0, 0), apply(matrix, 1, 0), apply(matrix, 0, 1)];
    };
    near(ends(made.nodes.n1!), ends(start.nodes.a!), 1e-9);
  });

  it('keeps the bindings that hold, and leaves an absolute place to the boolean', () => {
    const [shape] = Object.values(PAGE.nodes).filter(({ bindings }) => bindings !== undefined);
    expect(shape!.id).toBe('bound');
    const released = after(PAGE, { type: 'ungroupNodes', id: 'bound' });
    const bound = {
      ...released,
      nodes: { ...released.nodes, k3a: { ...released.nodes.k3a!, bindings: shape!.bindings } },
    } as DocumentV8;
    const source = { ...bound.nodes.k3a!, ...style(shape!) } as NodeV8;
    const made = after(
      { ...bound, nodes: { ...bound.nodes, k3a: source } },
      { type: 'booleanNodes', ids: ['k3a', 'k3b'], op: 'union' },
    );
    expect(boolNode(made, 'n1').bindings).toEqual(shape!.bindings);
    expect(made.nodes.k3a!.bindings).toEqual(shape!.bindings);

    const row = documentWith({
      row: {
        type: 'frame',
        ...box(0, 0, 100, 50),
        autoLayout: ROW,
        children: { a: { layoutPosition: 'absolute' }, b: { layoutPosition: 'absolute' } },
      },
    });
    const absolute = after(row, { type: 'booleanNodes', ids: ['a', 'b'], op: 'union' });
    expect(absolute.nodes.n1).toMatchObject({ layoutPosition: 'absolute' });
    expect(absolute.nodes.a).not.toHaveProperty('layoutPosition');
  });

  it('takes a boolean among its inputs, also one without a result, and runs no engine', () => {
    const results = newResults();
    for (const inner of ['union', 'allHidden', 'failClosed']) {
      const start = after(PAGE, { type: 'moveNodes', ids: [inner], parent: 'page-1', index: 0 });
      const made = after(
        start,
        { type: 'booleanNodes', ids: [inner, 'mixed'], op: 'subtract' },
        { booleans: results },
      );
      expect(boolNode(made, 'n1').children).toEqual([inner, 'mixed']);
      expect(results.runs).toBe(0);
    }
    // Two sources of a boolean nest (E5).
    const nested = after(PAGE, { type: 'booleanNodes', ids: ['mixed-a', 'mixed-b'], op: 'union' });
    expect(boolNode(nested, 'mixed').children).toEqual(['n1', 'mixed-c']);
  });

  it('refuses what E41 refuses', () => {
    const document = documentWith({
      a: box(0, 0, 10, 10),
      b: box(5, 5, 10, 10),
      gone: { ...box(5, 5, 10, 10), visible: false },
      hidden: { ...two(), visible: false, children: { h: {} } },
      card: { type: 'frame', children: {} },
      inner: { type: 'group', children: { c: {}, held: { type: 'frame', children: {} } } },
      mask: { type: 'maskGroup', children: { source: pathSpec(), d: {} } },
    });
    const refused = (ids: readonly string[], op: unknown = 'union') =>
      failure(edit(document, { type: 'booleanNodes', ids, op } as DocumentCommand));
    const unsupported = ['editor.boolean-unsupported', undefined];
    for (const other of ['gone', 'hidden', 'card', 'inner', 'c']) {
      expect(refused(['a', other]), other).toEqual(unsupported);
    }
    expect(refused(['a'])).toEqual(unsupported);
    expect(refused(['source', 'd'])).toEqual(unsupported);
    expect(refused(['a', 'a'])).toEqual(['editor.invalid-command', '/ids']);
    expect(refused(['a', 'b'], 'xor')).toEqual(['editor.invalid-command', '/op']);
    expect(refused(['a', 'nope'])).toEqual(['editor.unknown-node', undefined]);
    const variant = (state: string) => symbol({}, { variant: { State: state } });
    const set = { type: 'symbolSet', children: { v1: variant('On'), v2: variant('Off') } };
    expect(
      failure(
        edit(documentWith({ set }), { type: 'booleanNodes', ids: ['v1', 'v2'], op: 'union' }),
      ),
    ).toEqual(['editor.invalid-parent', '/parent']);
  });
});

/** The style fields of a node that a binding can hold. */
const style = (node: NodeV8) => {
  const { fills, stroke: own, opacity } = node as PathNodeV8;
  return { fills, stroke: own, opacity };
};

describe('V129-E2 the operation', () => {
  it('is set by `setNodeProps`, and the same one records no step', () => {
    const editor = editorOn(documentWith({ b1: two() }));
    const before = nodeOf(editor, 'b1');
    oneStep(editor, { type: 'setNodeProps', id: 'b1', props: { op: 'exclude' } });
    expect(nodeOf(editor, 'b1')).toEqual({ ...before, op: 'exclude' });
    const steps = depth(editor);
    const document = documentOf(editor);
    expect(ok(editor, { type: 'setNodeProps', id: 'b1', props: { op: 'exclude' } })).toEqual([]);
    expect(documentOf(editor)).toBe(document);
    expect(depth(editor)).toBe(steps);
    ok(editor, { type: 'setNodeProps', id: 'b1', props: { op: 'exclude', name: 'Ring' } });
    expect(nodeOf(editor, 'b1')).toMatchObject({ op: 'exclude', name: 'Ring' });
    const wrong = { type: 'setNodeProps', id: 'b1', props: { op: 'xor' } } as unknown;
    expect(failure(edit(document, wrong as DocumentCommand))).toEqual([
      'document.invalid-field',
      '/nodes/b1/op',
    ]);
    expect(
      failure(edit(document, { type: 'setNodeProps', id: 'a', props: { op: 'union' } })),
    ).toEqual(['editor.invalid-command', '/props/op']);
  });

  it('gives its default name to the boolean, whose typed name stays (V129-A19)', () => {
    const named = (op: BooleanOp, name: string) => {
      const document = documentWith({ b1: two() });
      const node = { ...boolNode(document, 'b1'), op, name };
      return editorOn({ ...document, nodes: { ...document.nodes, b1: node } });
    };
    const set = (editor: Editor, props: Record<string, unknown>) =>
      oneStep(editor, { type: 'setNodeProps', id: 'b1', props });
    for (const from of OPS) {
      for (const op of OPS.filter((other) => other !== from)) {
        const editor = named(from, NAMES[from]);
        const before = nodeOf(editor, 'b1');
        // `oneStep` undoes and redoes the step.
        set(editor, { op });
        expect(nodeOf(editor, 'b1'), `${from} to ${op}`).toEqual({
          ...before,
          op,
          name: NAMES[op],
        });
        ok(editor, { type: 'undo' });
        expect(nodeOf(editor, 'b1')).toEqual(before);

        // Typed names, one in another case, and the default name of another operation.
        const other = OPS.find((entry) => entry !== from && entry !== op)!;
        for (const name of ['Ring', NAMES[from].toLowerCase(), `${NAMES[from]} `, NAMES[other]]) {
          const typed = named(from, name);
          set(typed, { op });
          expect(nodeOf(typed, 'b1')).toMatchObject({ op, name });
        }
        // A name in the command is taken, also the one the boolean has.
        for (const name of ['Ring', NAMES[from]]) {
          const given = named(from, NAMES[from]);
          set(given, { op, name });
          expect(nodeOf(given, 'b1')).toMatchObject({ op, name });
        }
      }
    }
    // Beside another prop: a new operation renames, the same one does not.
    const editor = named('union', 'Union');
    set(editor, { op: 'subtract', opacity: 0.5 });
    expect(nodeOf(editor, 'b1')).toMatchObject({ name: 'Subtract', opacity: 0.5 });
    set(editor, { op: 'subtract', opacity: 0.75 });
    expect(nodeOf(editor, 'b1')).toMatchObject({ name: 'Subtract', opacity: 0.75 });
    // Nor does it when the name is another operation's, as after a change before V-130.
    const stale = named('subtract', 'Union');
    set(stale, { op: 'subtract', opacity: 0.5 });
    expect(nodeOf(stale, 'b1')).toMatchObject({ name: 'Union', opacity: 0.5 });
    ok(stale, { type: 'setNodeProps', id: 'b1', props: { op: 'subtract' } });
    expect(nodeOf(stale, 'b1')).toMatchObject({ name: 'Union' });
    // An unknown operation fails at `op`, not at a name, and changes nothing.
    const wrong = { type: 'setNodeProps', id: 'b1', props: { op: 'xor' } } as unknown;
    fails(
      named('union', 'Union'),
      wrong as DocumentCommand,
      'document.invalid-field',
      '/nodes/b1/op',
    );
  });
});

describe('V129-E3 flattenNodes', () => {
  it('after a create it leaves the path of E41, for random shapes', { timeout: 30_000 }, () => {
    const rand = mulberry32(0x129);
    const spot = () => rand() * 2 - 0.5;
    let compared = 0;
    const codes = { empty: 'editor.boolean-empty', 'too-large': '', failed: '' };
    while (compared < 400) {
      const set = randomSet(rand);
      const names = Object.keys(set.nodes).filter((id) => id !== 'root');
      if (names.some((id) => set.nodes[id]!.type === 'boolean' || !set.nodes[id]!.visible))
        continue;
      const paint = gradient([spot(), spot(), spot(), spot(), spot(), spot()]);
      const line = { ...stroke(2), color: gradient([1, 0, 0, 1, spot(), spot()], 'radial') };
      const start = documentWith(
        Object.fromEntries(
          names.map((id) => [
            `in-${id}`,
            { ...set.nodes[id], id: `in-${id}`, fills: [fill(0, { paint })], stroke: line },
          ]),
        ) as never,
      );
      const ids = names.map((id) => `in-${id}`);
      const op = OPS[compared % 4]!;
      const expected = destructiveBoolean(start, ids, op);
      const made = after(start, { type: 'booleanNodes', ids, op });
      const result = edit(made, { type: 'flattenNodes', ids: ['n1'] });
      compared += 1;
      if (typeof expected === 'string') {
        expect(failure(result)).toEqual([codes[expected], undefined]);
        continue;
      }
      if (!result.ok) throw new Error(result.code);
      expect(Object.keys(result.document.nodes)).toEqual(['n1']);
      const path = pathNode(result.document, 'n1');
      const { frame } = boolNode(made, 'n1');
      near(placed(path), placed(expected), 1e-9 * Math.hypot(frame.width, frame.height));
      expect(rest(path)).toEqual({ ...rest(expected), id: undefined });
    }
  });

  /** A turned boolean with everything a path can carry. */
  const turned = () =>
    documentWith({
      under: {},
      b1: two({
        rotation: 0.7,
        locked: true,
        opacity: 0.5,
        effects: [shadow()],
        fills: [fill(0, { paint: gradient([0.7, 0.2, 0, 0.6, 0.2, 0.1]) })],
        stroke: stroke(2),
        moreStrokes: [{ ...stroke(1), color: gradient([1, 0, 0, 1, 0, 0]) }],
        constraints: { horizontal: 'end', vertical: 'center' },
        blendMode: 'multiply',
      }),
      over: {},
    });

  it('keeps the picture of a turned boolean, its place, its fields and its ID', () => {
    const start = turned();
    const before = boolNode(start, 'b1');
    const document = after(start, { type: 'flattenNodes', ids: ['b1'] });
    expect(document.pages).toEqual(start.pages);
    expect(Object.keys(document.nodes).sort()).toEqual(['b1', 'over', 'under']);
    const path = pathNode(document, 'b1');
    const { op, children, frame, fills, moreStrokes, ...shared } = before;
    void [op, children, frame, fills, moreStrokes];
    expect(path).toMatchObject({ ...shared, type: 'path' });
    // The frame fits the outline in the boolean's own axes: one side of `b` lies outside it.
    expect(path.rotation).toBe(0.7);
    expect(path.frame.width).toBeLessThan(before.frame.width);
    expect(path.path.fillRule).toBe('nonzero');
    expect(Math.min(...path.path.points)).toBe(0);
    expect(Math.max(...path.path.points)).toBe(1);
    const results = newResults();
    const outcome = results.result(before, (id) => start.nodes[id]);
    if (outcome.state !== 'ok') throw new Error(outcome.state);
    const matrix = localTransform(before.frame, before.rotation);
    const outline = outcome.contours.map(([first]) => apply(matrix, first!.p0.x, first!.p0.y));
    const own = placed(path);
    outline.forEach((point) => {
      const nearest = own.points.map((q) => Math.hypot(q.x - point.x, q.y - point.y));
      expect(Math.min(...nearest)).toBeLessThan(1e-9);
    });
    // Its paints cover the pixels they covered.
    const painted = placed({ ...path, frame: before.frame, fills: before.fills });
    near(own.fills, painted.fills, 1e-9);
    const bounds = (at: DocumentV8) => boundsOf(at, ['b1'], results);
    near(bounds(document), bounds(start), 1e-9);
  });

  it('draws the shadow in the same direction, and an image in its new box', () => {
    const start = turned();
    const shown = (document: DocumentV8) => drawn(document).nodes.get('b1')!;
    const flat = after(start, { type: 'flattenNodes', ids: ['b1'] });
    expect(shown(flat).effects).toEqual(shown(start).effects);

    const document = after(PAGE, { type: 'flattenNodes', ids: ['pictured'] });
    expect(pathNode(document, 'pictured').fills).toEqual(boolNode(PAGE, 'pictured').fills);
    expect(document.images).toEqual(PAGE.images);
  });

  it('is one step, selects the paths, and drops a boolean inside a listed one', () => {
    const editor = editorOn(PAGE);
    ok(editor, { type: 'setSelection', ids: ['nested', 'row'] });
    const ids = ['nested-inner', 'nested', 'union'];
    expect(oneStep(editor, { type: 'flattenNodes', ids })).toEqual(['nested', 'union']);
    expect(selection(editor)).toEqual(['nested', 'union']);
    const { nodes } = documentOf(editor);
    expect(Object.keys(nodes).filter((id) => id.startsWith('nested'))).toEqual(['nested']);
    ok(editor, { type: 'undo' });
    expect(selection(editor)).toEqual(['nested', 'row']);

    // A boolean inside one that is not listed stays a source, as a path.
    ok(editor, { type: 'flattenNodes', ids: ['nested-inner'] });
    expect(nodeOf(editor, 'nested-inner').type).toBe('path');
    expect(boolNode(documentOf(editor), 'nested').children).toEqual(['nested-a', 'nested-inner']);
    expect(editor.booleanState('nested')).toBe('ok');
  });

  it('closes the scope of a boolean that is no container any more, also on redo', () => {
    const editor = editorOn(PAGE);
    const enter = () => ok(editor, { type: 'setScope', id: 'union' });
    enter();
    ok(editor, { type: 'flattenNodes', ids: ['union'] });
    expect(editor.getSnapshot().scope).toBeNull();
    ok(editor, { type: 'undo' });
    enter();
    ok(editor, { type: 'redo' });
    expect(editor.getSnapshot().scope).toBeNull();
    ok(editor, { type: 'createRectangle', frame: { x: 0, y: 0, width: 5, height: 5 } });
  });

  it('refuses and changes nothing when one of the listed has nothing to draw', () => {
    const editor = editorOn(PAGE);
    const flatten = (...ids: string[]) => ({ type: 'flattenNodes', ids }) as const;
    const refused = (command: DocumentCommand) => failure(editor.execute(command) as never);
    const before = serializeDocument(documentOf(editor));
    expect(refused(flatten('union', 'allHidden'))).toEqual(['editor.boolean-empty', undefined]);
    expect(refused(flatten('failClosed'))).toEqual(['editor.boolean-failed', undefined]);
    expect(refused(flatten('failedNested'))).toEqual(['editor.boolean-failed', undefined]);
    expect(refused(flatten('heavy'))).toEqual(['editor.boolean-too-large', undefined]);
    expect(refused(flatten('union', 'row'))).toEqual(['editor.boolean-unsupported', undefined]);
    expect(refused(flatten())).toEqual(['editor.invalid-command', '/ids']);
    expect(refused(flatten('union', 'union'))).toEqual(['editor.invalid-command', '/ids']);
    expect(refused(flatten('nope'))).toEqual(['editor.unknown-node', undefined]);
    expect(serializeDocument(documentOf(editor))).toBe(before);
    expect(depth(editor)).toBe(0);
  });

  it('leaves out a fill axis and size limits, which did nothing on the boolean', () => {
    const child = two({
      ...box(0, 0, 80, 60),
      layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
      layoutLimits: { minWidth: 300 },
    });
    const start = documentWith({
      row: {
        type: 'frame',
        ...box(0, 0, 400, 100),
        autoLayout: ROW,
        children: { b1: child },
      },
    });
    const path = pathNode(after(start, { type: 'flattenNodes', ids: ['b1'] }), 'b1');
    expect(path.frame.width).toBeLessThanOrEqual(80);
    expect(path).not.toHaveProperty('layoutSizing');
    expect(path).not.toHaveProperty('layoutLimits');
  });

  it('maps the gradients that instances put on it, and drops the overrides of its sources', () => {
    const paint = gradient([1, 0, 0, 1, 0, 0]);
    const line = { ...stroke(1), color: paint };
    const own = { fills: [fill(0, { paint })], stroke: line, moreStrokes: [line], opacity: 0.5 };
    const inner = overridePath(['j', 'b1']);
    const start = documentWith({
      s: symbol({ b1: two({ ...box(10, 5, 80, 60), rotation: 0.3 }) }, box(0, 0, 100, 80)),
      i: instance('s', {
        ...box(200, 0, 100, 80),
        overrides: { b1: own, a: { visible: true } },
      }),
      t: symbol({ j: instance('s', box(5, 5, 100, 80)) }, box(0, 200, 200, 100)),
      k: instance('t', { ...box(300, 200, 200, 100), overrides: { [inner]: own } }),
      other: instance('t', { ...box(0, 400, 200, 100), overrides: { j: { opacity: 0.5 } } }),
    });
    const document = after(start, { type: 'flattenNodes', ids: ['b1'] });
    const kept = (id: string) => (document.nodes[id] as InstanceNodeV8).overrides!;
    expect(Object.keys(kept('i'))).toEqual(['b1']);
    expect(Object.keys(kept('k'))).toEqual([inner]);
    expect(kept('i').b1).toMatchObject({ opacity: 0.5 });
    expect(document.nodes.other).toBe(start.nodes.other);
    const [before, now] = [gradientsOf(start), gradientsOf(document)];
    expect(before).toHaveLength(6);
    near(now, before, 1e-9);
  });

  it('takes the results that the editor holds', () => {
    const results = newResults();
    results.result(boolNode(PAGE, 'union'), (id) => PAGE.nodes[id]);
    const { reuses } = results;
    after(PAGE, { type: 'flattenNodes', ids: ['union'] }, { booleans: results });
    expect([results.runs, results.reuses]).toEqual([1, reuses + 1]);
  });
});

describe('V129-L4 the key actions', () => {
  const none = { shift: false, alt: false, meta: false, ctrl: false };
  const press = (editor: Editor, key: string, alt = false, repeat = false) =>
    editor.execute({
      type: 'input',
      event: { kind: 'keydown', key, repeat, modifiers: { ...none, ctrl: true, alt } },
    });
  const scene = () => {
    const paint = gradient([1, 0, 0, 1, 0, 0]);
    return editorOn(
      documentWith({
        b1: two({ fills: [fill(0, { paint })] }),
        b2: { ...two(), children: { c: box(0, 0, 80, 60) } },
        other: box(0, 0, 30, 30),
        line: pathSpec(),
      }),
    );
  };
  const typeOf = (editor: Editor, id: string) => nodeOf(editor, id).type;
  const nothing = { ok: true, ids: [], consumed: true };

  it('flattens the selected booleans and leaves the other layers as they are', () => {
    const editor = scene();
    ok(editor, { type: 'setSelection', ids: ['other', 'b2', 'b1'] });
    const { other } = documentOf(editor).nodes;
    expect(press(editor, 'e')).toEqual({ ok: true, ids: ['b2', 'b1'], consumed: true });
    expect([typeOf(editor, 'b1'), typeOf(editor, 'b2')]).toEqual(['path', 'path']);
    expect(nodeOf(editor, 'other')).toBe(other);
    expect(depth(editor)).toBe(1);
  });

  it('does nothing without a selected boolean, in path, crop and gradient edit mode', () => {
    const editor = scene();
    for (const ids of [[], ['other'], ['a']]) {
      ok(editor, { type: 'setSelection', ids });
      expect(press(editor, 'e')).toEqual(nothing);
    }
    ok(editor, { type: 'enterPathEdit', id: 'line' });
    expect(press(editor, 'e')).toEqual(nothing);
    ok(editor, { type: 'exitPathEdit' });
    ok(editor, { type: 'enterGradientEdit', id: 'b1', paint: { kind: 'fill', index: 0 } });
    expect(selection(editor)).toEqual(['b1']);
    expect(press(editor, 'e')).toEqual(nothing);
    expect(editor.getSnapshot().gradientEdit).not.toBeNull();
    expect(typeOf(editor, 'b1')).toBe('boolean');
    expect(depth(editor)).toBe(0);
    ok(editor, { type: 'setImageFill', ids: ['other'], asset: makeAsset(0) });
    ok(editor, { type: 'enterImageCrop', id: 'other' });
    expect(press(editor, 'e')).toEqual(nothing);
    expect(editor.getSnapshot().imageCrop).not.toBeNull();
    expect(typeOf(editor, 'b1')).toBe('boolean');
  });

  it('acts once for a held key', () => {
    const editor = scene();
    ok(editor, { type: 'setSelection', ids: ['b1'] });
    expect(press(editor, 'e', false, true)).toEqual(nothing);
    expect(typeOf(editor, 'b1')).toBe('boolean');
  });

  it('a boolean chord changes the operation of one selected boolean, and combines two', () => {
    const editor = scene();
    ok(editor, { type: 'setSelection', ids: ['b1'] });
    expect(press(editor, 'x', true)).toMatchObject({ ok: true });
    expect(boolNode(documentOf(editor), 'b1').op).toBe('exclude');
    expect(selection(editor)).toEqual(['b1']);
    ok(editor, { type: 'setSelection', ids: ['b1', 'b2'] });
    expect(press(editor, 'u', true)).toMatchObject({ ok: true, ids: ['n1'] });
    expect(boolNode(documentOf(editor), 'n1')).toMatchObject({
      op: 'union',
      children: ['b1', 'b2'],
    });
    ok(editor, { type: 'setSelection', ids: ['other'] });
    expect(press(editor, 'u', true)).toMatchObject({ code: 'editor.boolean-unsupported' });
  });
});
