import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  serializeDocument,
  validateNode,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeOverride,
  type NodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, IdSource } from '../../packages/editor-core/src/index.js';
import { applyEdit } from '../../packages/editor-core/src/edits.js';
import {
  ExpansionCache,
  MAX_EXPANDED_NODES,
  expandInstance,
  expansionDepthFailure,
  expansionFailure,
  type Expansion,
} from '../../packages/editor-core/src/expansion.js';
import { symbolCycle } from '../../packages/editor-core/src/symbol-cycle.js';
import {
  documentClipViolation,
  documentIsolationViolation,
  documentTree,
  instanceTreeViolation,
  instancesReaching,
} from '../../packages/editor-core/src/tree.js';

// V-122 unit U1 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, sections
// 2, 3 and 9): the expansion, count, cycle, depth and isolation functions of `editor-core` for an
// instance inside a component. The documents here are built without document validation, broken ones
// among them; since unit U3 the model reads the valid ones.

const text = readFileSync(
  path.resolve(import.meta.dirname, '../fixtures/v122/three-levels.json'),
  'utf8',
);
/** A card holds a button, the button holds an icon twice, once at 40 × 20 and flipped. */
const LEVELS = JSON.parse(text) as DocumentV8;

const START = { horizontal: 'start', vertical: 'start' } as const;
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/** `document` with some nodes changed, every other node object kept. */
function edited(
  document: DocumentV8,
  changes: Record<string, Record<string, unknown>>,
): DocumentV8 {
  const nodes = { ...document.nodes };
  for (const [id, change] of Object.entries(changes)) {
    nodes[id] = { ...nodes[id], ...change } as NodeV8;
  }
  return { ...document, nodes };
}

type Spec = Readonly<{ type?: string; children?: Record<string, Spec>; [field: string]: unknown }>;

/** A one-page document of nested specs; a spec without a type is a rectangle. */
function build(top: Record<string, Spec>): DocumentV8 {
  const nodes: Record<string, NodeV8> = {};
  const add = (id: string, parent: string, spec: Spec) => {
    const { type = 'rectangle', children, ...rest } = spec;
    const container = children !== undefined;
    nodes[id] = {
      id,
      name: id,
      parent,
      frame: box(0, 0, 10, 10),
      rotation: 0,
      constraints: START,
      opacity: 1,
      visible: true,
      effects: [],
      blendMode: container || type === 'instance' ? 'passThrough' : 'normal',
      type,
      ...(container ? { children: Object.keys(children) } : {}),
      ...(type === 'instance' ? { textOverrides: {} } : {}),
      ...(type === 'rectangle' ? { cornerRadii: [0, 0, 0, 0] } : {}),
      ...(type === 'instance' || type === 'group' ? {} : { fills: [], stroke: null }),
      ...rest,
    } as unknown as NodeV8;
    for (const [child, inner] of Object.entries(children ?? {})) add(child, id, inner);
  };
  for (const [id, spec] of Object.entries(top)) add(id, 'page-1', spec);
  return {
    schemaVersion: 8,
    id: 'built',
    pages: [{ id: 'page-1', name: 'Page 1', children: Object.keys(top) }],
    nodes,
  };
}

const symbol = (children: Record<string, Spec>, more: object = {}): Spec => ({
  type: 'symbol',
  children,
  ...more,
});
const instance = (of: string, more: object = {}): Spec => ({
  type: 'instance',
  symbol: of,
  ...more,
});

function expanded(document: DocumentV8, id: string): Expansion {
  const result = expandInstance(document, id);
  if (result === null || !result.ok) throw new Error(`no expansion of ${id}`);
  return result.expansion;
}

/** The expansion `path` leads to through nested instances. */
const within = (expansion: Expansion, ...path: string[]): Expansion =>
  path.reduce((level, id) => level.nested.get(id)!, expansion);

const source = (id: string) => LEVELS.nodes[id]!;
/** The source node `id` with the literal fields of its expanded copy. */
const copy = (id: string, fields: object) => ({ ...source(id), ...fields });

describe('V122 three-level fixture', () => {
  it('is canonical, and each node passes the model on its own', () => {
    expect(serializeDocument(LEVELS)).toBe(text);
    for (const node of Object.values(LEVELS.nodes)) {
      expect(validateNode(node)).toEqual({ ok: true, node });
    }
  });
});

describe('V122-A01 expansion through nested instances (V122-X1)', () => {
  it('at equal size every level is the source nodes themselves', () => {
    const card = expanded(LEVELS, 'equal');
    expect(card.children).toEqual(['card-photo', 'card-button']);
    expect([...card.nodes.keys()]).toEqual(['card-photo', 'card-photo-dot', 'card-button']);
    for (const [id, node] of card.nodes) expect(node).toBe(source(id));
    expect([...card.nested.keys()]).toEqual(['card-button']);
    const button = within(card, 'card-button');
    expect(button.children).toEqual(['button-bg', 'button-icon', 'button-label', 'button-badge']);
    expect([...button.nodes.keys()]).toEqual(button.children);
    for (const [id, node] of button.nodes) expect(node).toBe(source(id));
    expect([...button.nested.keys()]).toEqual(['button-icon', 'button-badge']);
    const icon = within(button, 'button-icon');
    expect(icon.children).toEqual(['icon-dot']);
    expect(icon.nodes.get('icon-dot')).toBe(source('icon-dot'));
    expect(icon.nested.size).toBe(0);
    // The badge is twice as wide as the icon and flipped: 40 - (4 + 20) = 16.
    expect([...within(button, 'button-badge').nodes.values()]).toEqual([
      copy('icon-dot', {
        frame: box(16, 4, 20, 6),
        cornerRadii: [2, 1, 4, 3],
        constraints: { horizontal: 'end', vertical: 'start' },
      }),
    ]);
  });

  const flippedX = { horizontal: 'end', vertical: 'start' };
  const flippedY = { horizontal: 'start', vertical: 'end' };
  const flippedBoth = { horizontal: 'end', vertical: 'end' };
  // [instance, the button in the card, the button's four layers, the icon's dot, the badge's dot]
  it.each<[string, string, object, object[], object, object]>([
    [
      'uniformly scaled by 2',
      'double',
      { frame: box(120, 80, 200, 80) },
      [
        { frame: box(0, 0, 200, 80) },
        { frame: box(20, 20, 40, 40) },
        { frame: box(80, 30, 100, 20) },
        { frame: box(140, 10, 80, 40) },
      ],
      { frame: box(4, 8, 20, 12) },
      { frame: box(32, 8, 40, 12), cornerRadii: [2, 1, 4, 3], constraints: flippedX },
    ],
    [
      'scaled by 1.5 in width only',
      'wide',
      { frame: box(90, 40, 150, 40) },
      [
        { frame: box(0, 0, 150, 40) },
        { frame: box(15, 10, 30, 20) },
        { frame: box(60, 15, 75, 10) },
        { frame: box(105, 5, 60, 20) },
      ],
      { frame: box(3, 4, 15, 6) },
      { frame: box(24, 4, 30, 6), cornerRadii: [2, 1, 4, 3], constraints: flippedX },
    ],
    [
      'flipped horizontally',
      'mirror-x',
      { frame: box(40, 40, 100, 40), flipX: true, constraints: flippedX },
      [
        { constraints: flippedX },
        { frame: box(70, 10, 20, 20), flipX: true, constraints: flippedX },
        { frame: box(10, 15, 50, 10), constraints: flippedX },
        // The badge's own flip is undone.
        { frame: box(-10, 5, 40, 20), flipX: undefined, constraints: flippedX },
      ],
      { frame: box(8, 4, 10, 6), cornerRadii: [2, 1, 4, 3], constraints: flippedX },
      { frame: box(4, 4, 20, 6) },
    ],
    [
      'flipped vertically',
      'mirror-y',
      { frame: box(60, 20, 100, 40), flipY: true, constraints: flippedY },
      [
        { constraints: flippedY },
        { frame: box(10, 10, 20, 20), flipY: true, constraints: flippedY },
        { frame: box(40, 15, 50, 10), constraints: flippedY },
        { frame: box(70, 15, 40, 20), flipY: true, constraints: flippedY },
      ],
      { frame: box(2, 10, 10, 6), cornerRadii: [4, 3, 2, 1], constraints: flippedY },
      { frame: box(16, 10, 20, 6), cornerRadii: [3, 4, 1, 2], constraints: flippedBoth },
    ],
  ])('%s: each level maps against its mapped parent, literally', (_, id, button, layers, a, b) => {
    const card = expanded(LEVELS, id);
    expect(card.nodes.get('card-button')).toEqual(copy('card-button', button));
    const inside = within(card, 'card-button');
    expect([...inside.nodes.values()]).toEqual(
      ['button-bg', 'button-icon', 'button-label', 'button-badge'].map((layer, i) =>
        copy(layer, layers[i]!),
      ),
    );
    const dot = (nested: string) => [...within(inside, nested).nodes.values()];
    expect(dot('button-icon')).toEqual([copy('icon-dot', a)]);
    expect(dot('button-badge')).toEqual([copy('icon-dot', b)]);
  });

  it("a nested instance's own overrides apply inside it", () => {
    const overrides = { 'icon-dot': { opacity: 0.5 } };
    const document = edited(LEVELS, { 'button-icon': { overrides } });
    const button = within(expanded(document, 'double'), 'card-button');
    expect(within(button, 'button-icon').nodes.get('icon-dot')!.opacity).toBe(0.5);
    expect(within(button, 'button-badge').nodes.get('icon-dot')!.opacity).toBe(1);
  });

  it('an instance with no nested instance has none', () => {
    expect(expanded(LEVELS, 'button-icon').nested.size).toBe(0);
  });
});

describe('V122-A02 reference cycles (V122-S2)', () => {
  it('finds none in the fixture', () => {
    expect(symbolCycle(LEVELS)).toBeNull();
  });

  it('finds a source that holds an instance of itself', () => {
    const document = build({ a: symbol({ g: { type: 'group', children: { i: instance('a') } } }) });
    expect(symbolCycle(document)).toEqual({ instance: 'i', field: '/symbol' });
  });

  it('finds a two-step and a three-step cycle at the first reference in node map order', () => {
    const two = build({ a: symbol({ ab: instance('b') }), b: symbol({ ba: instance('a') }) });
    expect(symbolCycle(two)).toEqual({ instance: 'ab', field: '/symbol' });
    // `out` leads into the cycle and is not part of it; the node map starts at `out`, then `ca`.
    const three = build({
      z: symbol({ out: instance('a') }),
      c: symbol({ ca: instance('a') }),
      a: symbol({ ab: instance('b') }),
      b: symbol({ bc: instance('c'), leaf: instance('d') }),
      d: symbol({ r: {} }),
    });
    expect(symbolCycle(three)).toEqual({ instance: 'ca', field: '/symbol' });
  });

  it('with candidates, reports the first of them on a cycle, in their order', () => {
    const document = build({
      a: symbol({ ab: instance('b') }),
      b: symbol({ ba: instance('a'), leaf: instance('d') }),
      d: symbol({}),
    });
    expect(symbolCycle(document, ['leaf', 'ba', 'ab'])).toEqual({
      instance: 'ba',
      field: '/symbol',
    });
    expect(symbolCycle(document, ['leaf'])).toBeNull();
    expect(symbolCycle(document, [])).toBeNull();
  });

  it('instances outside every source are no references, and a diamond is no cycle', () => {
    const document = build({
      i: instance('top'),
      f: { type: 'frame', children: { j: instance('top') } },
      top: symbol({ l: instance('left'), r: instance('right') }),
      left: symbol({ lb: instance('bottom') }),
      right: symbol({ rb: instance('bottom') }),
      bottom: symbol({ r1: {} }),
    });
    expect(symbolCycle(document)).toBeNull();
    // Leaving the source ends it: only what sits in `bottom` counts.
    expect(symbolCycle(document, ['i', 'j'])).toBeNull();
  });

  it('a reference to a node that is no source is no edge', () => {
    const document = build({
      a: symbol({ x: instance('missing'), y: instance('f') }),
      f: { type: 'frame', children: {} },
    });
    expect(symbolCycle(document)).toBeNull();
  });

  it('a chain of 20,000 components is searched without recursion', () => {
    const top: Record<string, Spec> = {};
    for (let n = 0; n < 20_000; n += 1) top[`s${n}`] = symbol({ [`i${n}`]: instance(`s${n + 1}`) });
    top.s20000 = symbol({});
    expect(symbolCycle(build(top))).toBeNull();
    top.s20000 = symbol({ back: instance('s0') });
    expect(symbolCycle(build(top))).toEqual({ instance: 'i0', field: '/symbol' });
  });

  it('counting, measuring and expanding a cyclic document still end', () => {
    const document = build({
      a: symbol({ ab: instance('b'), aa: instance('a') }),
      b: symbol({ ba: instance('a') }),
      i: instance('a'),
    });
    const cache = new ExpansionCache();
    expect(cache.count(document, 'a')).toBeGreaterThan(0);
    expect(cache.expand(document, 'i')).toMatchObject({ ok: true });
    expect(instanceTreeViolation(documentTree(document), ['i'])).toBeNull();
    expect(documentClipViolation(document)).toBeNull();
    expect(documentIsolationViolation(document)).toBeNull();
  });
});

/** `count` containers of `type` around `inside`, named `<prefix>1` (outermost) and on. */
function wrapped(
  prefix: string,
  type: 'group' | 'frame',
  count: number,
  inside: Record<string, Spec>,
  more: object = {},
): Record<string, Spec> {
  let content = inside;
  for (let n = count; n >= 1; n -= 1) {
    content = { [`${prefix}${n}`]: { type, children: content, ...more } };
  }
  return content;
}

/**
 * A page instance `p` of `outer`, which holds an instance of `middle` under `a` containers, which
 * holds one of `inner` under `b`, whose rectangle `r` sits under `c`: `a + b + c + 3` levels. `p`
 * comes first in page order: the content of `outer` itself is as deep, since a component draws too.
 */
function threeDeep(
  type: 'group' | 'frame',
  [a, b, c]: readonly [number, number, number],
  more: object = {},
): DocumentV8 {
  return build({
    p: instance('outer', more),
    inner: symbol(
      wrapped('c', type, c, { r: {}, last: { type: 'group', children: { q: {} } } }, more),
    ),
    middle: symbol(wrapped('b', type, b, { mi: instance('inner', more) }, more)),
    outer: symbol(wrapped('a', type, a, { om: instance('middle', more) }, more)),
    host: { type: 'frame', children: { h: {} } },
  });
}

const context = (ids: IdSource = () => 'new') => ({
  ids,
  activePage: 'page-1',
  expansions: new ExpansionCache(),
});
const edit = (document: DocumentV8, command: Command) =>
  applyEdit(document, command as Parameters<typeof applyEdit>[1], context());

describe('V122-A03 depth and isolation through nested instances (V122-S3, V122-X3)', () => {
  const TREE = [84, 84, 84] as const; // `q` under `last`: 84 * 3 + 3 + 1 = 256
  const CLIP = [10, 10, 9] as const; // 29 + 3 = 32
  const FADE = [10, 10, 9] as const;
  const half = { opacity: 0.5 };
  const treeOf = (document: DocumentV8) => instanceTreeViolation(documentTree(document), ['p']);

  it('tree depth: 256 passes and 257 fails', () => {
    expect(treeOf(threeDeep('group', TREE))).toBeNull();
    for (const deeper of [
      [85, 84, 84],
      [84, 85, 84],
      [84, 84, 85],
    ] as const) {
      expect(treeOf(threeDeep('group', deeper))).toBe('p');
    }
  });

  it('clip depth: 32 passes and 33 fails', () => {
    expect(documentClipViolation(threeDeep('frame', CLIP))).toBeNull();
    for (const deeper of [
      [11, 10, 9],
      [10, 11, 9],
      [10, 10, 10],
    ] as const) {
      expect(documentClipViolation(threeDeep('frame', deeper))).toBe('p');
    }
  });

  /** `q`, in no frame of `inner`, has an inner shadow with spread: its path clips one level down. */
  const shadowed = (frames: number, effects: readonly object[]) =>
    build({
      p: instance('outer'),
      inner: symbol({ q: { effects } }),
      outer: symbol(wrapped('a', 'frame', frames, { oi: instance('inner') })),
    });
  const innerShadow = {
    kind: 'innerShadow',
    visible: true,
    color: { r: 0, g: 0, b: 0, a: 1 },
    offsetX: 0,
    offsetY: 0,
    radius: 0,
    spread: 2,
  } as const;

  it('the clip level of an inner shadow with spread counts through a nested instance', () => {
    // `q` sits at 1 + frames + 1 and its shadow one lower: 32 with 29 frames.
    expect(documentClipViolation(shadowed(29, [innerShadow]))).toBeNull();
    expect(documentClipViolation(shadowed(30, []))).toBeNull();
    expect(documentClipViolation(shadowed(30, [innerShadow]))).toBe('p');
  });

  it('a command that spreads such a shadow two components down fails at the page instance', () => {
    const { spread, ...flat } = innerShadow;
    const command: Command = { type: 'setEffect', ids: ['q'], index: 0, patch: { spread } };
    expect(edit(shadowed(29, [flat]), command)).toMatchObject({ ok: true });
    expect(edit(shadowed(30, [flat]), command)).toEqual({
      ok: false,
      code: 'editor.clip-depth',
      path: '/nodes/p/parent',
    });
  });

  it('an empty nested instance still counts as the frame it projects as', () => {
    const nested = (frames: number) =>
      build({
        p: instance('outer'),
        empty: symbol({}),
        outer: symbol(wrapped('a', 'frame', frames, { e: instance('empty') })),
      });
    // `e` sits at clip level 1 + frames below the page and may sit at 31.
    expect(documentClipViolation(nested(30))).toBeNull();
    expect(documentClipViolation(nested(31))).toBe('p');
  });

  it('isolation count: 32 half-transparent levels pass and 33 fail', () => {
    expect(documentIsolationViolation(threeDeep('group', FADE, half))).toBeNull();
    for (const deeper of [
      [11, 10, 9],
      [10, 11, 9],
      [10, 10, 10],
    ] as const) {
      expect(documentIsolationViolation(threeDeep('group', deeper, half))).toBe('p');
    }
  });

  it("isolation counts a nested instance by its effective opacity, its source's included", () => {
    const chain = (opacity: number) =>
      build({
        inner: symbol(wrapped('c', 'group', 15, { r: {} }, half), { opacity }),
        outer: symbol(wrapped('a', 'group', 15, { oi: instance('inner') }, half)),
        p: instance('outer', half),
      });
    // 1 + 15 + 15 = 31 levels above `r`, and one more when `inner` is half transparent.
    expect(documentIsolationViolation(chain(1))).toBeNull();
    expect(documentIsolationViolation(chain(0.5))).toBeNull();
    const deeper = edited(chain(1), { oi: { opacity: 0.5 }, r: { blendMode: 'multiply' } });
    // A leaf with a mode is a layer of its own and may sit at 31 only.
    expect(
      documentIsolationViolation(edited(chain(1), { r: { blendMode: 'multiply' } })),
    ).toBeNull();
    expect(documentIsolationViolation(deeper)).toBe('p');
  });

  it('finds the instances that reach a source in one or several steps', () => {
    const cards = ['double', 'equal', 'mirror-x', 'mirror-y', 'wide'];
    expect([...instancesReaching(LEVELS, ['card'])]).toEqual(cards);
    // In node map order, whatever the number of steps.
    expect([...instancesReaching(LEVELS, ['icon'])]).toEqual([
      'button-badge',
      'button-icon',
      'card-button',
      ...cards,
    ]);
    expect(instancesReaching(LEVELS, []).size).toBe(0);
  });

  describe('a command that changes the innermost source fails at the page instance', () => {
    it('document.invalid-field for the tree depth', () => {
      const document = threeDeep('group', TREE);
      expect(edit(document, { type: 'groupNodes', ids: ['r'], kind: 'group' }).ok).toBe(true);
      expect(edit(document, { type: 'groupNodes', ids: ['q'], kind: 'group' })).toEqual({
        ok: false,
        code: 'document.invalid-field',
        path: '/nodes/p/parent',
      });
    });

    it('editor.clip-depth for the clip depth', () => {
      const document = threeDeep('frame', CLIP);
      const frame = box(0, 0, 5, 5);
      expect(edit(document, { type: 'createRectangle', frame, parent: 'c9' }).ok).toBe(true);
      expect(edit(document, { type: 'createFrame', frame, parent: 'c8' }).ok).toBe(true);
      expect(edit(document, { type: 'createFrame', frame, parent: 'c9' })).toEqual({
        ok: false,
        code: 'editor.clip-depth',
        path: '/nodes/p/parent',
      });
    });

    it('editor.isolation-depth for the isolation count', () => {
      const document = threeDeep('group', FADE, half);
      const fade = (id: string): Command => ({ type: 'setStyle', ids: [id], style: half });
      expect(edit(document, { type: 'setStyle', ids: ['h'], style: half }).ok).toBe(true);
      expect(edit(document, fade('last'))).toEqual({
        ok: false,
        code: 'editor.isolation-depth',
        path: '/nodes/p/parent',
      });
    });

    it('and through the look of the innermost source itself', () => {
      const document = build({
        inner: symbol({ r: {} }),
        middle: symbol({ mi: instance('inner') }),
        outer: symbol(wrapped('a', 'group', 31, { om: instance('middle') }, half)),
        p: instance('outer', half),
      });
      expect(documentIsolationViolation(document)).toBeNull();
      expect(edit(document, { type: 'setStyle', ids: ['inner'], style: half })).toMatchObject({
        code: 'editor.isolation-depth',
        path: '/nodes/p/parent',
      });
    });
  });

  it('a page instance moved one level deeper, and a new one placed there, fail the same way', () => {
    const document = threeDeep('frame', CLIP);
    expect(edit(document, { type: 'moveNodes', ids: ['p'], parent: 'host', index: 0 })).toEqual({
      ok: false,
      code: 'editor.clip-depth',
      path: '/nodes/p/parent',
    });
    expect(edit(document, { type: 'createInstance', symbol: 'outer' }).ok).toBe(true);
    expect(edit(document, { type: 'createInstance', symbol: 'outer', parent: 'host' })).toEqual({
      ok: false,
      code: 'editor.clip-depth',
      path: '/parent',
    });
  });

  it.each([
    ['tree depth', 'group', TREE, {}],
    ['clip depth', 'frame', CLIP, {}],
    ['isolation count', 'group', FADE, half],
  ] as const)('the expansion check compares the cached levels: %s', (_, type, fits, more) => {
    const cache = new ExpansionCache();
    const document = threeDeep(type, fits, more);
    expect(expansionDepthFailure(document, cache, ['p', 'om', 'mi'])).toBeNull();
    // The same source, so the same cached levels, one level deeper on the page.
    const host = { ...document.nodes.host, ...more } as { children: string[] };
    const moved = edited(document, {
      host: { ...host, children: [...host.children, 'p'] },
      p: { parent: 'host' },
    });
    const levels = cache.levels(document, 'p');
    expect(cache.levels(moved, 'p')).toBe(levels);
    expect(expansionDepthFailure(moved, cache, ['mi', 'p'])).toEqual({
      ok: false,
      code: 'editor.invalid-expansion',
      path: '/nodes/p',
    });
  });

  it('a layer that fails on the third level fails the page instance and is named by its path', () => {
    // The badge's dot is 40 wide in `double` only: 10 x 2 (badge) x 2 (card).
    const narrow = (node: NodeV8) =>
      node.id === 'icon-dot' && node.frame.width > 30
        ? { code: 'document.invalid-custom-data' as const, path: '/data' }
        : null;
    expect(expandInstance(LEVELS, 'double', narrow)).toEqual({
      ok: false,
      code: 'editor.invalid-expansion',
      path: '/nodes/double',
      node: 'card-button\u0000button-badge\u0000icon-dot',
    });
    expect(expandInstance(LEVELS, 'wide', narrow)).toMatchObject({ ok: true });
    expect(expansionFailure(LEVELS, new ExpansionCache(narrow))).toEqual({
      ok: false,
      code: 'editor.invalid-expansion',
      path: '/nodes/double',
    });
  });
});

describe('V122-A04 scene node counts (V122-S4)', () => {
  it('counts the fixture through its nested instances', () => {
    const cache = new ExpansionCache();
    // Outer, content and background nodes, and the dot.
    expect(cache.count(LEVELS, 'icon')).toBe(4);
    // Outer, content, background, border; two rectangles; two icons.
    expect(cache.count(LEVELS, 'button')).toBe(4 + 2 + 2 * 4);
    // Outer, content, background; the photo frame's three and its dot; the button.
    expect(cache.count(LEVELS, 'card')).toBe(3 + 3 + 1 + 14);
    expect(cache.computed).toBe(0);
  });

  it("adds what a nested instance's overrides and effects add", () => {
    const spread = {
      kind: 'dropShadow',
      visible: true,
      color: { r: 0, g: 0, b: 0, a: 1 },
      offsetX: 0,
      offsetY: 0,
      radius: 0,
      spread: 2,
    };
    const fill = (LEVELS.nodes['icon-dot'] as unknown as { fills: unknown[] }).fills[0];
    const count = (changes: Record<string, Record<string, unknown>>, of = 'card') =>
      new ExpansionCache().count(edited(LEVELS, changes), of);
    // Two fills on the dot: a container and two leaves instead of one node.
    const fills = { overrides: { 'icon-dot': { fills: [fill, fill] } } };
    expect(count({ 'button-icon': fills })).toBe(21 + 2);
    // A shadow with a spread: the body and the shadow, on the nested instance itself and where
    // an instance overrides a nested instance's effects.
    expect(count({ 'button-icon': { effects: [spread] } })).toBe(21 + 2);
    const effects = { overrides: { 'button-icon': { effects: [spread] } } };
    expect(count({ 'card-button': effects })).toBe(21 + 2);
    const equal = { ...LEVELS.nodes.equal, overrides: { 'card-button': { effects: [spread] } } };
    const props = equal as unknown as InstanceNodeV8 & { overrides: Record<string, NodeOverride> };
    expect(new ExpansionCache().count(LEVELS, 'card', props)).toBe(21 + 2);
  });

  /** Each of `steps` components holds two instances of the next; `x0` holds one rectangle. */
  const doubling = (steps: number, first: Record<string, Spec>) => {
    const top: Record<string, Spec> = { ...first };
    for (let n = steps; n >= 1; n -= 1) {
      top[`x${n}`] = symbol({ [`l${n}`]: instance(`x${n - 1}`), [`r${n}`]: instance(`x${n - 1}`) });
    }
    top.x0 = symbol({ r: {} });
    return build(top);
  };

  it('a 20-step doubling chain fails the cap before any expansion', () => {
    const document = doubling(20, { top: instance('x20') });
    const cache = new ExpansionCache();
    expect(expansionFailure(document, cache)).toEqual({
      ok: false,
      code: 'editor.expansion-limit',
      path: '/nodes/top',
    });
    expect(cache.computed).toBe(0);
    // Two nodes per level and three at the end: 5 * 2^n - 2.
    expect(cache.count(document, 'x0')).toBe(3);
    expect(cache.count(document, 'x3')).toBe(38);
    expect(cache.count(document, 'x14')).toBe(81_918);
  });

  it('the count of a longer chain saturates above the caps', () => {
    const document = doubling(200, { top: instance('x200') });
    const count = new ExpansionCache().count(document, 'x200');
    expect(count).toBeGreaterThan(10 * MAX_EXPANDED_NODES);
    expect(count).toBe(new ExpansionCache().count(document, 'x100'));
  });

  it('an invalid instance before the crossing one is reported, the crossing one is not expanded', () => {
    const wide = { frame: box(0, 0, 1e308, 10) };
    const thin = symbol({ t: {} }, { frame: box(0, 0, 1e-300, 10) });
    const before = doubling(20, { thin, bad: instance('thin', wide), top: instance('x20') });
    expect(expansionFailure(before, new ExpansionCache())).toEqual({
      ok: false,
      code: 'editor.invalid-expansion',
      path: '/nodes/bad',
    });
    // `top` overflows as well as crossing the cap.
    const both = edited(doubling(20, { top: instance('x20', wide) }), {
      x20: { frame: box(0, 0, 1e-300, 10) },
    });
    expect(expandInstance(doubling(1, { thin, bad: instance('thin', wide) }), 'bad')).toMatchObject(
      { ok: false },
    );
    expect(expansionFailure(both, new ExpansionCache())).toEqual({
      ok: false,
      code: 'editor.expansion-limit',
      path: '/nodes/top',
    });
  });
});

describe('V122-A05 the expansion cache per level (V122-X4)', () => {
  const read = (cache: ExpansionCache, document: DocumentV8, id = 'equal') => {
    const result = cache.expand(document, id);
    if (result === null || !result.ok) throw new Error('no expansion');
    return result.expansion;
  };
  const fade = { opacity: 0.5 };

  it('an edit of the icon recomputes the icon levels only, and renews the levels above', () => {
    const cache = new ExpansionCache();
    const first = read(cache, LEVELS);
    // Two layers of the card, four of the button, one of each icon.
    expect(cache.computed).toBe(8);
    const next = read(cache, edited(LEVELS, { 'icon-dot': fade }));
    expect(cache.computed).toBe(10);
    expect(next).not.toBe(first);
    expect(next.nodes.get('card-button')).toBe(first.nodes.get('card-button'));
    const [before, after] = [within(first, 'card-button'), within(next, 'card-button')];
    expect(after).not.toBe(before);
    for (const id of before.children) expect(after.nodes.get(id)).toBe(before.nodes.get(id));
    for (const id of ['button-icon', 'button-badge']) {
      expect(within(after, id).nodes.get('icon-dot')!.opacity).toBe(0.5);
    }
  });

  it('an edit of the button keeps the icon levels', () => {
    const cache = new ExpansionCache();
    const first = within(read(cache, LEVELS), 'card-button');
    const next = within(read(cache, edited(LEVELS, { 'button-label': fade })), 'card-button');
    expect(cache.computed).toBe(9);
    expect(next.nodes.get('button-label')!.opacity).toBe(0.5);
    for (const id of ['button-icon', 'button-badge']) {
      expect(next.nested.get(id)).toBe(first.nested.get(id));
    }
  });

  it('a nested instance that changes recomputes itself and its content', () => {
    const cache = new ExpansionCache();
    const first = within(read(cache, LEVELS), 'card-button');
    const wider = { frame: box(70, 5, 60, 20) };
    const next = within(read(cache, edited(LEVELS, { 'button-badge': wider })), 'card-button');
    expect(cache.computed).toBe(10);
    expect(next.nested.get('button-icon')).toBe(first.nested.get('button-icon'));
    expect(within(next, 'button-badge').nodes.get('icon-dot')!.frame).toEqual(box(24, 4, 30, 6));
  });

  it('an unrelated edit recomputes none and keeps the result', () => {
    const cache = new ExpansionCache();
    const first = cache.expand(LEVELS, 'double');
    const { computed } = cache;
    expect(cache.expand(edited(LEVELS, { loose: fade }), 'double')).toBe(first);
    // A moved instance keeps every level.
    const moved = edited(LEVELS, { double: { frame: box(7, 7, 400, 200) } });
    const again = cache.expand(moved, 'double');
    expect(again?.ok && first?.ok && again.expansion.nested.get('card-button')).toBe(
      first?.ok && first.expansion.nested.get('card-button'),
    );
    expect(cache.computed).toBe(computed);
  });

  it('counts follow an edit two levels down', () => {
    const cache = new ExpansionCache();
    expect(cache.count(LEVELS, 'card')).toBe(21);
    const icon = LEVELS.nodes.icon as unknown as { children: string[] };
    const two = edited(LEVELS, {
      icon: { children: [...icon.children, 'second'] },
      second: { ...LEVELS.nodes['icon-dot'], id: 'second' },
    });
    expect(cache.count(two, 'card')).toBe(23);
  });
});
