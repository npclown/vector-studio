import { validateDocument, type DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { FRAGMENT_MARKER } from '../../packages/editor-core/src/clipboard.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import { createEditor, type Command, type Editor } from '../../packages/editor-core/src/index.js';
import { refitGroup } from '../../packages/editor-core/src/resize.js';
import { isGroup, treeDepth } from '../../packages/editor-core/src/tree.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import {
  documentOf,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
  textOf,
} from '../support/v122-nested.js';
import { makeAsset } from '../support/v32-images.js';
import { bool, close, pathSpec, valid } from '../support/v129-documents.js';
import { documentWith, run, text } from '../support/v153-colours.js';
import { outlineEditor, randomDocument } from '../support/v155-random-documents.js';
import { autoLayout, box, sizing } from '../support/v78-layout-documents.js';

// V-156 contract (docs/plans/viz-v156-layer-commands-contract.md), V156-A01 to A03: `pasteReplace`.

type Page = Parameters<typeof documentWith>[0];
type Spec = Page[string];

const RED = { r: 1, g: 0, b: 0, a: 1 };
const r = (x: number, y: number, width: number, height: number, more = {}): Spec => ({
  frame: box(x, y, width, height),
  ...more,
});
const oval = (...at: [number, number, number, number]): Spec => r(...at, { type: 'ellipse' });
const f = (children: Page, at = box(0, 0, 200, 200), more = {}): Spec => ({
  type: 'frame',
  frame: at,
  children,
  ...more,
});
const words = (value: string, more = {}): Spec =>
  text([run(value, RED)], { frame: box(0, 0, 30, 20), ...more });

/** An editor whose ID source counts the IDs it gave. */
function editor(...pages: Page[]): Editor & { drawn: () => number } {
  let count = 0;
  const target = createEditor({
    document: documentWith(...pages),
    ids: () => `n${++count}`,
    textLayout: createFakeTextLayout(),
  });
  ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  return Object.assign(target, { drawn: () => count });
}

const replace = (...ids: string[]) => ({ type: 'pasteReplace', ids }) as const;
const copy = (target: Editor, ...ids: string[]) => ok(target, { type: 'copy', ids });
const childrenOf = (document: DocumentV8, owner: string): readonly string[] =>
  document.pages.find(({ id }) => id === owner)?.children ??
  (document.nodes[owner] as { children?: readonly string[] }).children ??
  [];
const list = (target: Editor, owner = 'page-1') => childrenOf(documentOf(target), owner);
const selection = (target: Editor) => target.getSnapshot().selection;

/** The top left corner of the page box of `ids`, a path by its curve and a boolean by its frame. */
const corner = (document: DocumentV8, ...ids: string[]) => {
  const { x, y } = boundsOf(document, ids)!;
  return [x, y];
};

/** Replaces `ids` in one step, which keeps the document valid; the copies of each target. */
function replaced(target: Editor, ...ids: string[]): readonly string[] {
  const made = oneStep(target, replace(...ids));
  valid(documentOf(target));
  expect(selection(target)).toEqual(made);
  for (const id of ids) expect(documentOf(target).nodes[id]).toBeUndefined();
  return made;
}

describe('V156-A01 one layer', () => {
  const page = (): Page => ({
    a: r(0, 0, 10, 10),
    b: r(100, 50, 40, 30),
    c: r(200, 0, 10, 10),
    e: { ...oval(300, 300, 70, 90), rotation: 0.4 },
  });

  it('gives its place in the order and its top left corner to the copy', () => {
    const target = editor(page());
    const before = documentOf(target);
    copy(target, 'e');
    ok(target, { type: 'setSelection', ids: ['b'] });
    const [id] = replaced(target, 'b');
    const after = documentOf(target);
    expect(list(target)).toEqual(['a', id, 'c', 'e']);
    close(corner(after, id!), corner(before, 'b'));
    const { frame, rotation, type } = nodeOf(target, id!);
    expect({ type, rotation, width: frame.width, height: frame.height }).toEqual({
      ...{ type: 'ellipse', rotation: 0.4, width: 70, height: 90 },
    });
    ok(target, { type: 'undo' });
    expect(documentOf(target)).toBe(before);
    expect(selection(target)).toEqual(['b']);
  });

  it('can be replaced by its own copy', () => {
    const target = editor(page());
    copy(target, 'b');
    const [id] = replaced(target, 'b');
    expect(nodeOf(target, id!).frame).toEqual(box(100, 50, 40, 30));
    expect(list(target)).toEqual(['a', id, 'c', 'e']);
  });

  it('reads `text` before the in-memory clipboard, and goes through `update` in a gesture', () => {
    const source = editor(page());
    copy(source, 'e');
    const fragment = source.query({ type: 'clipboard' })!;
    const target = editor(page());
    copy(target, 'a');
    const [id] = oneStep(target, { type: 'pasteReplace', ids: ['b'], text: fragment });
    expect(nodeOf(target, id!).type).toBe('ellipse');
    const gesture = target.beginGesture()!;
    const result = gesture.update({ type: 'pasteReplace', ids: ['c'], text: fragment });
    if (!result.ok) throw new Error(result.code);
    gesture.commit();
    expect(list(target)).toEqual(['a', id, ...result.ids, 'e']);
    close(corner(documentOf(target), ...result.ids), [200, 0]);
  });
});

describe('V156-A01 several layers and roots', () => {
  it('gives each target its own copies of every root, in its slot', () => {
    const target = editor({
      a: r(0, 0, 10, 10),
      b: r(50, 0, 10, 10),
      g: f({ c: r(5, 5, 20, 20), d: r(50, 50, 9, 9) }, box(300, 0, 100, 100)),
      k: r(500, 500, 10, 10),
      l: oval(530, 490, 10, 10),
    });
    const before = documentOf(target);
    copy(target, 'k', 'l');
    // Listed out of the paint order, in which the copies come.
    const made = replaced(target, 'c', 'b', 'a');
    expect(made).toHaveLength(6);
    expect(new Set(made).size).toBe(6);
    const [a, b, c] = [made.slice(0, 2), made.slice(2, 4), made.slice(4)];
    expect(list(target)).toEqual([...a, ...b, 'g', 'k', 'l']);
    expect(list(target, 'g')).toEqual([...c, 'd']);
    const after = documentOf(target);
    (
      [
        ['a', a],
        ['b', b],
        ['c', c],
      ] as const
    ).forEach(([id, copies]) => {
      close(corner(after, ...copies), corner(before, id));
      expect(copies.map((entry) => after.nodes[entry]!.type)).toEqual(['rectangle', 'ellipse']);
    });
    // The two roots keep their places to each other.
    close(
      [after.nodes[a[1]!]!.frame.x - after.nodes[a[0]!]!.frame.x],
      [before.nodes.l!.frame.x - before.nodes.k!.frame.x],
    );
  });

  it('leaves out a target inside another one', () => {
    const target = editor({ g: f({ c: r(5, 5, 20, 20) }), k: r(500, 0, 10, 10) });
    copy(target, 'k');
    expect(replaced(target, 'c', 'g')).toHaveLength(1);
  });
});

describe('V156-A01 where the corners are', () => {
  it('matches the page corners in a rotated frame, and of a rotated root', () => {
    const target = editor({
      g: f({ c: r(50, 60, 20, 40, { rotation: 1 }) }, box(300, 0, 100, 100), { rotation: 0.7 }),
      k: r(500, 0, 30, 10, { rotation: -0.5 }),
    });
    const want = corner(documentOf(target), 'c');
    copy(target, 'k');
    const [id] = replaced(target, 'c');
    close(corner(documentOf(target), id!), want);
    expect(nodeOf(target, id!).parent).toBe('g');
    // The rotation on the page is kept.
    expect(nodeOf(target, id!).rotation + 0.7).toBeCloseTo(-0.5, 12);
  });

  // An arch whose handles reach far above its curve.
  const arch = (x: number, y: number): Spec =>
    pathSpec({
      ...r(x, y, 100, 100),
      path: {
        verbs: ['move', 'cubic', 'close'],
        points: [0, 1, 0, 0, 1, 0, 1, 1],
        fillRule: 'nonzero',
      },
    });

  it('counts a path by its curve, as a target and as a root', () => {
    const target = editor({ p: arch(0, 0), a: r(300, 300, 10, 10), k: r(500, 0, 10, 10) });
    copy(target, 'k');
    const [k] = replaced(target, 'p');
    expect(nodeOf(target, k!).frame.x).toBeCloseTo(0, 9);
    expect(nodeOf(target, k!).frame.y).toBeCloseTo(25, 9);
    ok(target, { type: 'undo' });
    copy(target, 'p');
    const [p] = replaced(target, 'a');
    expect(nodeOf(target, p!).frame.y).toBeCloseTo(275, 9);
  });

  it('counts a boolean by its frame', () => {
    const target = editor({
      // What is left of the square is its right half.
      s: bool(
        { x: r(0, 0, 100, 100), y: r(0, 0, 50, 100) },
        { ...r(100, 100, 100, 100), op: 'subtract' },
      ),
      k: r(500, 0, 10, 10),
    });
    copy(target, 'k');
    const [id] = replaced(target, 's');
    expect(nodeOf(target, id!).frame).toEqual(box(100, 100, 10, 10));
  });
});

describe('V156-A01 auto layout, groups, masks and booleans', () => {
  const row = (more: Page = {}): Page => ({
    row: f(
      { a: r(0, 0, 20, 20), b: r(20, 0, 20, 20), c: r(40, 0, 20, 20), ...more },
      box(0, 0, 400, 100),
      { autoLayout: autoLayout() },
    ),
    big: r(500, 0, 300, 50),
    small: r(500, 200, 2, 2),
  });

  it('keeps the slot in the flow, whatever the size of the copy', () => {
    for (const [from, width] of [
      ['big', 300],
      ['small', 2],
    ] as const) {
      const target = editor(row());
      copy(target, from);
      const [id] = replaced(target, 'b');
      expect(list(target, 'row')).toEqual(['a', id, 'c']);
      expect(nodeOf(target, id!).frame.x).toBe(20);
      expect(nodeOf(target, 'c').frame.x).toBe(20 + width);
      expect(nodeOf(target, id!)).not.toHaveProperty('layoutPosition');
      // In a gesture too, whose commit lays out again.
      const held = editor(row());
      copy(held, from);
      const gesture = held.beginGesture()!;
      expect(gesture.update(replace('b')).ok).toBe(true);
      gesture.commit();
      expect(list(held, 'row')[2]).toBe('c');
      expect(nodeOf(held, 'c').frame.x).toBe(20 + width);
    }
  });

  it('makes the copy of a flowing layer flow, and one that fills take its share', () => {
    const target = editor({
      ...row({ x: r(150, 40, 10, 10, { layoutPosition: 'absolute' }) }),
      other: f(
        { fill: r(0, 0, 100, 10, { layoutSizing: sizing('fill', 'fixed') }) },
        box(0, 200, 100, 100),
        { autoLayout: autoLayout() },
      ),
    });
    copy(target, 'x');
    const [flowing] = replaced(target, 'b');
    expect(nodeOf(target, flowing!)).not.toHaveProperty('layoutPosition');
    expect(nodeOf(target, 'c').frame.x).toBe(30);
    copy(target, 'fill');
    const [filling] = replaced(target, flowing!);
    expect(nodeOf(target, filling!).frame.width).toBe(360);
  });

  it('puts the copy of an absolute layer at its corner, out of the flow', () => {
    const target = editor({
      ...row({ x: r(150, 40, 10, 10, { layoutPosition: 'absolute' }) }),
      other: f(
        { fill: r(0, 0, 100, 10, { layoutSizing: sizing('fill', 'fixed') }) },
        box(0, 200, 100, 100),
        { autoLayout: autoLayout() },
      ),
    });
    const before = documentOf(target);
    copy(target, 'fill');
    const [id] = replaced(target, 'x');
    const made = nodeOf(target, id!);
    expect(made).toMatchObject({ layoutPosition: 'absolute', frame: box(150, 40, 100, 10) });
    expect(made).not.toHaveProperty('layoutSizing');
    for (const other of ['a', 'b', 'c', 'row']) {
      expect(documentOf(target).nodes[other]!.frame).toEqual(before.nodes[other]!.frame);
    }
  });

  it('keeps an absolute copy absolute only where the target was', () => {
    const target = editor(row({ x: r(150, 40, 10, 10, { layoutPosition: 'absolute' }) }));
    copy(target, 'x');
    const [id] = replaced(target, 'small');
    expect(nodeOf(target, id!)).not.toHaveProperty('layoutPosition');
  });

  it('refits a group around the copy, also when it held only the target', () => {
    const target = editor({
      g: { type: 'group', frame: box(50, 50, 10, 10), children: { a: r(0, 0, 10, 10) } },
      k: r(500, 0, 80, 40),
    });
    copy(target, 'k');
    const [id] = replaced(target, 'a');
    expect(nodeOf(target, 'g').frame).toEqual(box(50, 50, 80, 40));
    expect(list(target, 'g')).toEqual([id]);
  });

  it('replaces a mask by a path, and the source of a boolean by a rectangle', () => {
    const target = editor({
      m: {
        type: 'maskGroup',
        frame: box(0, 0, 50, 50),
        children: { p: pathSpec(r(0, 0, 50, 50)), a: r(0, 0, 50, 50) },
      },
      q: pathSpec(r(300, 0, 20, 20)),
      s: bool({ x: r(0, 0, 100, 100), y: oval(0, 0, 50, 100) }, r(100, 100, 100, 100)),
      k: r(500, 0, 10, 10),
    });
    copy(target, 'q');
    const [mask] = replaced(target, 'p');
    expect(list(target, 'm')).toEqual([mask, 'a']);
    copy(target, 'k');
    const [source] = replaced(target, 'y');
    expect(list(target, 's')).toEqual(['x', source]);
    expect(nodeOf(target, source!).frame).toEqual(box(0, 0, 10, 10));
  });
});

describe('V156-A01 components and instances', () => {
  const page = (): Page => ({
    m: symbol({ c: r(3, 3, 5, 5) }, { frame: box(0, 0, 50, 50) }),
    i: instance('m', { frame: box(100, 0, 50, 50) }),
    j: instance('m', { frame: box(200, 0, 50, 50) }),
    k: r(500, 0, 10, 10),
    h: f({ o: symbol({ d: r(1, 1, 2, 2) }, { frame: box(5, 5, 20, 20) }) }, box(0, 300, 90, 90)),
    u: instance('o', { frame: box(100, 300, 20, 20) }),
  });
  /** Every instance names a component, and no node a missing one. */
  const linked = (target: Editor) =>
    Object.values(documentOf(target).nodes).flatMap((node) =>
      node.type === 'instance' ? [node.symbol] : [],
    );

  it('detaches the instances of a component that leaves', () => {
    const target = editor(page());
    copy(target, 'k');
    replaced(target, 'm');
    for (const id of ['i', 'j']) expect(nodeOf(target, id).type).toBe('frame');
    expect(linked(target)).toEqual(['o']);
    // An instance that leaves with its component is not detached.
    const both = editor(page());
    copy(both, 'k');
    expect(replaced(both, 'm', 'i')).toHaveLength(2);
    expect(nodeOf(both, 'j').type).toBe('frame');
  });

  it('detaches the copy of an instance whose component leaves with the target', () => {
    for (const [from, to] of [
      ['i', 'm'],
      ['u', 'h'],
      ['u', 'o'],
    ] as const) {
      const target = editor(page());
      const size = nodeOf(target, from).frame;
      copy(target, from);
      const [id] = replaced(target, to);
      const made = nodeOf(target, id!);
      expect(made).toMatchObject({
        type: 'frame',
        frame: { width: size.width, height: size.height },
      });
      expect(list(target, id)).toHaveLength(1);
      expect(linked(target)).not.toContain(from === 'i' ? 'm' : 'o');
    }
  });

  it('links the copy of an instance whose component stays, and detaches one without it', () => {
    const target = editor(page());
    copy(target, 'i');
    const made = replaced(target, 'k', 'u');
    expect(made.map((id) => nodeOf(target, id))).toMatchObject([
      { type: 'instance', symbol: 'm' },
      { type: 'instance', symbol: 'm' },
    ]);
    const fragment = target.query({ type: 'clipboard' })!;
    const other = editor({ k: r(0, 0, 10, 10) });
    const [id] = oneStep(other, { type: 'pasteReplace', ids: ['k'], text: fragment });
    expect(nodeOf(other, id!).type).toBe('frame');
  });

  it('makes a copied component a new one, and a copied instance beside it its own', () => {
    const target = editor(page());
    copy(target, 'm', 'i');
    const made = replaced(target, 'k', 'u');
    expect(made).toHaveLength(4);
    for (const [component, copied] of [made.slice(0, 2), made.slice(2)]) {
      expect(nodeOf(target, component!).type).toBe('symbol');
      expect(nodeOf(target, copied!)).toMatchObject({ type: 'instance', symbol: component });
    }
    // The component itself, replaced by its copy: the others are detached.
    const own = editor(page());
    copy(own, 'm');
    const [id] = replaced(own, 'm');
    expect(nodeOf(own, id!).type).toBe('symbol');
    expect(nodeOf(own, 'i').type).toBe('frame');
  });

  it('replaces a variant in its set by a component', () => {
    const variant = (Size: string) =>
      symbol({ [`c${Size}`]: r(0, 0, 5, 5) }, { frame: box(0, 0, 40, 40), variant: { Size } });
    const target = editor({
      set: {
        type: 'symbolSet',
        frame: box(0, 0, 300, 200),
        children: { v: variant('S'), w: { ...variant('L'), frame: box(100, 0, 40, 40) } },
      },
      m: symbol({ c: r(0, 0, 5, 5) }, { frame: box(500, 0, 30, 30) }),
    });
    copy(target, 'm');
    const [id] = replaced(target, 'v');
    expect(list(target, 'set')).toEqual([id, 'w']);
    expect(nodeOf(target, id!)).toHaveProperty('variant');
  });
});

describe('V156-A01 what comes with the copies and what the targets leave', () => {
  it('detaches an instance of the target inside another component, and one an override shows', () => {
    const target = editor({
      m: symbol({ c: r(3, 3, 5, 5) }, { frame: box(0, 0, 50, 50) }),
      n: symbol({ d: r(1, 1, 5, 5) }, { frame: box(100, 0, 50, 50) }),
      o: symbol({ i: instance('m') }, { frame: box(200, 0, 50, 50) }),
      p: symbol({ j: instance('n') }, { frame: box(300, 0, 50, 50) }),
      u: instance('o', { frame: box(400, 0, 50, 50) }),
      v: instance('p', { frame: box(500, 0, 50, 50), overrides: { j: { symbol: 'm' } } }),
      k: r(600, 0, 10, 10),
    });
    copy(target, 'k');
    oneStep(target, replace('m'));
    expect(nodeOf(target, 'i').type).toBe('frame');
    expect(textOf(target)).not.toContain('"m"');
    expect(validateDocument(documentOf(target))).toMatchObject({ ok: true });
  });

  it('brings the images of a copy from another file', () => {
    const other = editor({ a: r(0, 0, 10, 10) });
    ok(other, { type: 'setImageFill', ids: ['a'], asset: makeAsset(1) });
    copy(other, 'a');
    const target = editor({ k: r(0, 0, 10, 10) });
    const text = other.query({ type: 'clipboard' })!;
    oneStep(target, { type: 'pasteReplace', ids: ['k'], text });
    expect(documentOf(target).images).toEqual(documentOf(other).images);
    expect(Object.keys(documentOf(target).images ?? {})).toHaveLength(1);
  });
});

describe('V156-A01 the modes', () => {
  it('ends the scope and the text edit mode of a target', () => {
    const target = editor({
      g: f({ a: r(0, 0, 10, 10) }, undefined),
      o: f({ g2: f({ b: r(0, 0, 10, 10) }) }, box(300, 0, 200, 200)),
      t: words('ab', { frame: box(0, 300, 30, 20) }),
      k: r(500, 0, 10, 10),
    });
    copy(target, 'k');
    ok(target, { type: 'setScope', id: 'g2' });
    ok(target, replace('o'));
    expect(target.query({ type: 'scope' })).toBeNull();
    ok(target, { type: 'enterTextEdit', id: 't' });
    ok(target, replace('t'));
    expect(target.getSnapshot().textEdit).toBeNull();
  });
});

describe('V156-A02 what is refused', () => {
  /** The text of a copied instance of a component with `children` rectangles. */
  function instanceOf(children: number): string {
    const inner = Array.from({ length: children }, (_, at) => [`c${at}`, r(0, 0, 1, 1)] as const);
    const other = editor({
      m: symbol(Object.fromEntries(inner), { frame: box(0, 0, 40, 20) }),
      i: instance('m', { frame: box(100, 0, 40, 20) }),
    });
    copy(other, 'i');
    return other.query({ type: 'clipboard' })!;
  }

  it('detached copies past the expansion limit for all targets together', () => {
    const ids = Array.from({ length: 101 }, (_, at) => `k${at}`);
    const target = editor(Object.fromEntries(ids.map((id, at) => [id, r(at * 20, 0, 10, 10)])));
    const text = instanceOf(999);
    const command = (count: number): Command => ({
      ...{ type: 'pasteReplace', ids: ids.slice(0, count), text },
    });
    refused(target, command(101), 'editor.expansion-limit', '/nodes/i');
    expect(ok(target, command(2))).toHaveLength(2);
  });

  it('a detached copy that cannot be expanded', () => {
    const text = instanceOf(1);
    const body = JSON.parse(text.slice(FRAGMENT_MARKER.length)) as {
      nodes: Record<string, object>;
      sourceNodes: Record<string, object>;
    };
    body.nodes.i = { ...body.nodes.i, frame: box(0, 0, 1e308, 40) };
    body.sourceNodes.m = { ...body.sourceNodes.m, frame: box(0, 0, 1e-300, 20) };
    const target = editor({ k: r(0, 0, 10, 10) });
    const broken = `${FRAGMENT_MARKER}\n${JSON.stringify(body)}`;
    refused(
      target,
      { type: 'pasteReplace', ids: ['k'], text: broken },
      ...(['editor.invalid-expansion', '/nodes/i'] as const),
    );
  });

  /** Runs the command, which fails so and changes nothing. */
  function refused(target: ReturnType<typeof editor>, command: Command, code: string, at?: string) {
    const [before, drawn] = [target.getSnapshot(), target.drawn()];
    expect(target.execute(command)).toEqual({
      ...{ ok: false, code },
      ...(at === undefined ? {} : { path: at }),
    });
    expect(target.getSnapshot()).toBe(before);
    expect(target.drawn()).toBe(drawn);
  }
  const page = (): Page => ({
    a: r(0, 0, 10, 10),
    b: r(50, 0, 10, 10),
    t: words('hello', { frame: box(0, 300, 50, 20) }),
    m: symbol({ c: r(3, 3, 5, 5) }, { frame: box(100, 0, 50, 50) }),
    i: instance('m', { frame: box(200, 0, 50, 50) }),
    set: {
      type: 'symbolSet',
      frame: box(300, 0, 100, 100),
      children: { v: symbol({}, { frame: box(0, 0, 10, 10), variant: { Size: 'S' } }) },
    },
    s: bool({ x: r(0, 0, 50, 50), y: r(20, 20, 30, 30) }, r(500, 0, 50, 50)),
    k: {
      type: 'maskGroup',
      frame: box(600, 0, 50, 50),
      children: { p: pathSpec(r(0, 0, 50, 50)), q: r(0, 0, 50, 50) },
    },
  });

  it('nothing copied, and what is no fragment', () => {
    const target = editor(page());
    refused(target, replace('a'), 'editor.empty-clipboard');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"/></svg>';
    for (const text of ['', 'words', svg]) {
      refused(target, { type: 'pasteReplace', ids: ['a'], text }, 'editor.unsupported-clipboard');
    }
    // The plain text of a text edit mode copy, whatever it starts with.
    for (const value of ['hello', `${FRAGMENT_MARKER}\n{}`]) {
      ok(target, { type: 'enterTextEdit', id: 't' });
      ok(target, {
        type: 'setText',
        id: 't',
        start: 0,
        end: (nodeOf(target, 't') as unknown as { runs: { text: string }[] }).runs[0]!.text.length,
        text: value,
      });
      ok(target, { type: 'setTextSelection', anchor: 0, focus: value.length });
      ok(target, { type: 'copy' });
      expect(target.query({ type: 'clipboard' })).toBe(value);
      ok(target, { type: 'exitTextEdit' });
      refused(target, replace('a'), 'editor.unsupported-clipboard');
    }
  });

  it('a fragment that fails its checks, and `text` that is no string', () => {
    const target = editor(page());
    const paste = (text: unknown) => ({ type: 'pasteReplace', ids: ['a'], text }) as Command;
    refused(target, paste(`${FRAGMENT_MARKER} {}`), 'editor.invalid-clipboard', '');
    refused(target, paste(`${FRAGMENT_MARKER}\n{`), 'document.malformed-json', '');
    refused(
      target,
      paste(`${FRAGMENT_MARKER}\n{}`),
      'editor.invalid-clipboard',
      '/fragmentVersion',
    );
    for (const text of [5, null, {}])
      refused(target, paste(text), 'editor.invalid-command', '/text');
  });

  it('a wrong list of layers, before the text', () => {
    const target = editor(page(), { z: r(0, 0, 5, 5) });
    copy(target, 'b');
    const with5 = (ids: unknown) => ({ type: 'pasteReplace', ids, text: 5 }) as unknown as Command;
    for (const ids of [[], ['a', 'a'], 'a', undefined, [1]]) {
      refused(target, with5(ids), 'editor.invalid-command', '/ids');
    }
    for (const ids of [['a', 'nope'], ['z']]) {
      refused(target, with5(ids), 'editor.unknown-node');
    }
  });

  it('a parent that does not take the copy', () => {
    const target = editor(page());
    copy(target, 'b');
    refused(target, replace('a', 'v'), 'editor.invalid-parent', '/ids/1');
    refused(target, replace('p'), 'editor.invalid-mask-source', '/nodes/k/children/0');
    copy(target, 't');
    refused(target, replace('y'), 'editor.invalid-parent', '/ids/0');
  });

  it('a component in itself or in another, and a tree too deep', () => {
    const target = editor(page());
    copy(target, 'i');
    refused(target, replace('c'), 'editor.symbol-cycle', '/nodes/i/parent');
    copy(target, 'm');
    refused(target, replace('c'), 'editor.nested-symbol', '/nodes/m/parent');

    const chain = (name: string, levels: number): Page => {
      let held: Page = { [`${name}0`]: r(0, 0, 5, 5) };
      for (let at = levels; at > 0; at -= 1)
        held = { [`${name}${at}`]: { type: 'group', frame: box(0, 0, 5, 5), children: held } };
      return held;
    };
    const deep = editor({ ...chain('p', 150), ...chain('q', 150) });
    copy(deep, 'q1');
    refused(deep, replace('p0'), 'document.invalid-field', deepest(deep));
  });

  /** The fragment path of the first copy below the depth limit, as `paste` reports it. */
  function deepest(target: Editor): string {
    ok(target, { type: 'setScope', id: 'p150' });
    const result = target.execute({ type: 'paste' });
    if (result.ok) throw new Error('the paste passed');
    ok(target, { type: 'setScope', id: null });
    return result.path!;
  }
});

/** A random document whose groups have the box of their children, as every edit leaves them. */
function fittedDocument(next: () => number): DocumentV8 {
  const draft = new Draft(randomDocument(next));
  const groups = draft.nodeIds().filter((id) => isGroup(draft.node(id)));
  groups.sort((a, b) => treeDepth(draft, b) - treeDepth(draft, a));
  for (const id of groups) refitGroup(draft, id);
  return valid(draft.document());
}

describe('V156-A03 random documents', () => {
  it('replaces every target in its slot, at its corner', () => {
    let passed = 0;
    for (let seed = 1; seed <= 300; seed += 1) {
      const next = mulberry32(156_000 + seed);
      const target = outlineEditor(fittedDocument(next));
      const before = documentOf(target);
      const all = Object.keys(before.nodes);
      const some = (most: number) => [
        ...new Set(
          Array.from(
            { length: 1 + Math.floor(next() * most) },
            () => all[Math.floor(next() * all.length)]!,
          ),
        ),
      ];
      const [from, to] = [some(3), some(4)];
      const label = `seed ${seed}: ${from.join()} onto ${to.join()}`;
      copy(target, ...from);
      const text = textOf(target);
      const result = target.execute(replace(...to));
      if (!result.ok) {
        expect(documentOf(target), label).toBe(before);
        continue;
      }
      passed += 1;
      const after = documentOf(target);
      expect(validateDocument(after).ok, label).toBe(true);
      const up = (id: string): string[] => {
        const parent = before.nodes[id]?.parent;
        return parent === undefined ? [] : [parent, ...up(parent)];
      };
      const targets = to.filter((id) => !up(id).some((entry) => to.includes(entry)));
      for (const id of targets) expect(after.nodes[id], label).toBeUndefined();
      const size = result.ids.length / targets.length;
      const copies = new Map<string, readonly string[]>();
      // Each slot, in the order of the former child lists.
      for (const parent of new Set(targets.map((id) => before.nodes[id]!.parent))) {
        const now = [...childrenOf(after, parent)];
        for (const child of childrenOf(before, parent)) {
          if (!targets.includes(child)) expect(now.shift(), label).toBe(child);
          else copies.set(child, now.splice(0, size));
        }
        expect(now, label).toEqual([]);
      }
      expect([...copies.values()].flat().sort(), label).toEqual([...result.ids].sort());
      for (const [id, made] of copies) {
        const [now, was] = [corner(after, ...made), corner(before, id)];
        now.forEach((value, axis) => {
          const near = 1e-9 * (1 + Math.abs(was[axis]!));
          expect(Math.abs(value - was[axis]!), `${label}, ${id}`).toBeLessThanOrEqual(near);
        });
      }
      for (const node of Object.values(after.nodes)) {
        if (node.type === 'instance') {
          expect(after.nodes[node.symbol]?.type, label).toBe('symbol');
        }
      }
      ok(target, { type: 'undo' });
      expect(textOf(target), label).toBe(text);
    }
    expect(passed).toBeGreaterThanOrEqual(200);
  }, 30_000);
});
