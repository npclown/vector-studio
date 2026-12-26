import type { DocumentV8, NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  ExpansionCache,
  expansionDepthFailure,
  MAX_EXPANDED_NODES,
  type Expansion,
} from '../../packages/editor-core/src/expansion.js';
import { deepestHit } from '../../packages/editor-core/src/hit-test.js';
import { projectPage } from '../../packages/editor-core/src/projector.js';
import { childrenOf, documentTree } from '../../packages/editor-core/src/tree.js';
import type { DocumentCommand } from '../../packages/editor-core/src/types.js';
import { build, chain, instance, symbol } from '../support/v122-nested.js';
import {
  after,
  bool,
  box,
  documentWith,
  edit,
  failure,
  fill,
  flattened,
  grouped,
  node,
  pathSpec,
  shadow,
  stroke,
  two,
  valid,
} from '../support/v129-documents.js';

// V-129 unit U2 (docs/plans/viz-v129-editable-booleans-contract.md), criterion V129-A05 and the
// parts of A04 that need a component: a boolean in the content of an instance.

function expanded(document: DocumentV8, id = 'i'): Expansion {
  const result = new ExpansionCache().expand(document, id);
  if (result?.ok !== true) throw new Error(`${id} does not expand`);
  return result.expansion;
}
const copies = (document: DocumentV8, id = 'i') => Object.fromEntries(expanded(document, id).nodes);

/** A component of a group that holds a boolean beside another layer, and an instance of it. */
const COMPONENT = (more: object = {}) => ({
  s: symbol(
    {
      g: {
        type: 'group',
        ...box(10, 10, 120, 60),
        children: {
          b1: two({ ...box(0, 0, 80, 60), rotation: 0 }),
          r: box(100, 0, 20, 20),
        },
      },
    },
    box(0, 0, 200, 100),
  ),
  i: instance('s', { ...box(300, 0, 200, 100), ...more }),
});

describe('V129-I1 the copies of a boolean are those of a group', () => {
  it('are the objects of the source at its size', () => {
    const document = documentWith(COMPONENT());
    const nodes = copies(document);
    expect(Object.keys(nodes)).toEqual(['g', 'b1', 'a', 'b', 'r']);
    for (const [id, copy] of Object.entries(nodes)) expect(copy).toBe(document.nodes[id]);
  });

  const looks: Record<string, object> = {
    resized: box(300, 0, 330, 80),
    mirrored: { flipX: true },
    'resized and mirrored': { ...box(300, 0, 100, 300), flipX: true, flipY: true },
  };
  for (const [name, more] of Object.entries(looks)) {
    it(`map with it when it is ${name}`, () => {
      const document = documentWith(COMPONENT(more));
      const nodes = copies(document);
      expect(nodes.b1).not.toBe(document.nodes.b1);
      const groups = copies(grouped(document));
      for (const id of ['a', 'b', 'r']) expect(nodes[id], id).toEqual(groups[id]);
      expect(nodes.b1!.frame).toEqual(groups.b1!.frame);
      expect(nodes.b1!.rotation).toBe(groups.b1!.rotation);
    });
  }

  it('hold a source that a property hides', () => {
    const base = COMPONENT();
    const hidden = after(documentWith(base), {
      type: 'addComponentProperty',
      id: 's',
      name: 'Base',
      kind: 'boolean',
      ref: { node: 'a', field: 'visible' },
    });
    const property = (hidden.nodes.s as { properties?: readonly { id: string }[] }).properties![0]!;
    const document = after(hidden, {
      type: 'setInstanceProperty',
      id: 'i',
      property: property.id,
      value: false,
    });
    const nodes = copies(document);
    expect(nodes.a!.visible).toBe(false);
    // The frame still fits it (S2).
    expect(nodes.b1!.frame).toEqual(document.nodes.b1!.frame);
  });

  it('take part in the auto layout of the component as one layer', () => {
    const layout = {
      direction: 'horizontal',
      gap: 10,
      padding: [0, 0, 0, 0],
      primaryAlign: 'start',
      counterAlign: 'start',
    };
    const document = after(
      documentWith({
        s: symbol(
          { b1: two(box(0, 0, 80, 60)), r: box(90, 0, 20, 20), q: box(120, 0, 20, 20) },
          { ...box(0, 0, 300, 60), autoLayout: layout },
        ),
        i: instance('s', { ...box(400, 0, 500, 90), overrides: { r: { visible: false } } }),
      }),
      { type: 'setNodeProps', id: 's', props: { name: 'Row' } },
    );
    const nodes = copies(document);
    expect(nodes.q!.frame).toEqual({ x: 90, y: 0, width: 20, height: 20 });
    for (const id of ['b1', 'a', 'b']) expect(nodes[id]!.frame).toEqual(document.nodes[id]!.frame);
    const groups = copies(grouped(document));
    for (const id of ['a', 'b', 'r', 'q']) expect(nodes[id], id).toEqual(groups[id]);
  });
});

describe('V129-I2 overrides', () => {
  const document = documentWith(COMPONENT());
  const override = (layer: string, props: object): DocumentCommand => ({
    type: 'setInstanceOverride',
    id: 'i',
    node: layer,
    props,
  });

  it('of a boolean are those of a path', () => {
    const props = {
      fills: [fill(0.7)],
      stroke: stroke(2),
      moreStrokes: [stroke(4)],
      opacity: 0.4,
      visible: false,
      effects: [shadow()],
    };
    const result = after(document, override('b1', props));
    expect(copies(result).b1).toMatchObject(props);
    expect(copies(after(flattened(document), override('b1', props))).b1).toMatchObject(props);
    expect(edit(document, override('b1', { op: 'union' })).ok).toBe(false);
  });

  it('of a source are stored', () => {
    const result = after(document, override('a', { fills: [fill(0.7)], opacity: 0.1 }));
    expect(copies(result).a).toMatchObject({ fills: [fill(0.7)], opacity: 0.1 });
    expect(copies(result).b1).toBe(result.nodes.b1);
  });

  it('go with a source that leaves the component', () => {
    const styled = after(document, override('a', { opacity: 0.1 }));
    const out = after(styled, { type: 'moveNodes', ids: ['a'], parent: 'page-1', index: 0 });
    expect(node(out, 'i', 'instance').overrides).toBeUndefined();
    const released = after(styled, { type: 'ungroupNodes', id: 'b1' });
    expect(node(released, 'i', 'instance').overrides).toEqual({ a: { opacity: 0.1 } });
  });
});

/** The subtree of `id` as nested types, a boolean with its operation. */
function shape(document: DocumentV8, id: string): unknown[] {
  const value: NodeV8 = document.nodes[id]!;
  return [
    value.type === 'boolean' ? value.op : value.type,
    ...((value as { children?: readonly string[] }).children ?? []).map((child) =>
      shape(document, child),
    ),
  ];
}
const BOOLEAN = ['subtract', ['rectangle'], ['ellipse']];

describe('V129-I4 copies in the document', () => {
  it('a detached instance holds a boolean with its sources', () => {
    const document = documentWith(COMPONENT(box(300, 0, 400, 200)));
    const result = after(document, { type: 'detachInstances', ids: ['i'] });
    expect(shape(result, 'i')).toEqual(['frame', ['group', BOOLEAN, ['rectangle']]]);
    const inner = node(result, 'i', 'frame').children[0]!;
    const copy = childrenOf(documentTree(result), inner)[0]!;
    expect(result.nodes[copy]!.frame).toEqual(copies(document).b1!.frame);
    expect(node(result, copy, 'boolean').fills).toEqual(node(document, 'b1', 'boolean').fills);
  });

  it('a duplicate, of a layer or of a page, is a boolean of its own', () => {
    const document = documentWith({ b1: two() });
    const result = after(document, { type: 'duplicateNodes', ids: ['b1'] });
    const copy = result.pages[0]!.children[1]!;
    expect(shape(result, copy)).toEqual(BOOLEAN);
    expect(node(result, copy, 'boolean').children).not.toContain('a');
    const pages = after(document, { type: 'duplicatePage', id: 'page-1' });
    expect(shape(pages, pages.pages[1]!.children[0]!)).toEqual(BOOLEAN);
  });

  it('a variant command passes on a document that holds one', () => {
    const variant = (size: string) => ({ variant: { Size: size }, ...box(0, 0, 100, 100) });
    const document = documentWith({
      set: {
        type: 'symbolSet',
        ...box(0, 0, 100, 100),
        children: {
          s1: symbol({ b1: two() }, variant('S')),
          s2: symbol({ q: {} }, variant('M')),
        },
      },
      i: instance('s1', { ...box(200, 0, 100, 100), overrides: { b1: { opacity: 0.5 } } }),
    });
    const renamed = after(document, {
      type: 'setVariantProperties',
      updates: [
        { id: 's1', variant: { Size: 'L' } },
        { id: 's2', variant: { Size: 'M' } },
      ],
    });
    expect(node(renamed, 's1', 'symbol').variant).toEqual({ Size: 'L' });
    after(document, { type: 'setInstanceVariant', id: 'i', values: { Size: 'M' } });
  });
});

describe('V129-S5 the counts through an instance', () => {
  it('a boolean and each of its sources count for the caps', () => {
    const count = (document: DocumentV8) => new ExpansionCache().count(document, 's');
    const document = documentWith(COMPONENT());
    expect(count(document)).toBe(count(grouped(document)));
    // Its sources are no nodes of the path.
    expect(count(document)).toBe(count(flattened(document)) + 2);
    // Two drawing fills are a container and two leaves, as for a path.
    const filled = after(document, {
      type: 'setNodeProps',
      id: 'b1',
      props: { fills: [fill(1), fill(0)] as never },
    });
    expect(count(filled)).toBe(count(document) + 2);
  });

  it('and pass them at the same number of layers as a group', () => {
    const sources = Object.fromEntries(Array.from({ length: 999 }, (_, i) => [`x${i}`, {}]));
    const at = (instances: number) =>
      valid(
        build({
          s: symbol({ b1: bool(sources) }),
          ...Object.fromEntries(
            Array.from({ length: instances }, (_, i) => [`i${i}`, instance('s')]),
          ),
        }),
      );
    // An instance adds two nodes, the boolean and 999 sources.
    const most = Math.floor(MAX_EXPANDED_NODES / 1002);
    expect(new ExpansionCache().crossesCap(at(most))).toBe(false);
    expect(new ExpansionCache().crossesCap(at(most + 1))).toBe(true);
  });

  it('its sources add no clip or isolation level to the content of an instance', () => {
    const spread = [shadow({ kind: 'innerShadow', spread: 3 })];
    const inner = {
      b1: bool(
        {
          a: { ...box(0, 0, 10, 10), effects: spread, opacity: 0.5, fills: [fill(1)] },
          n: bool(
            { c: { ...box(0, 0, 9, 9), blendMode: 'multiply' } },
            {
              ...box(0, 0, 9, 9),
              opacity: 0.5,
            },
          ),
        },
        { opacity: 0.5, fills: [fill(1), fill(0)] },
      ),
    };
    const wraps = {
      isolation: { type: 'group', opacity: 0.5 },
      clip: { type: 'frame', children: {} },
    };
    for (const [name, wrap] of Object.entries(wraps)) {
      const answers = new Set<string>();
      for (let levels = 27; levels <= 33; levels += 1) {
        let held: Parameters<typeof build>[0] = { i: instance('s') };
        for (let at = levels; at > 0; at -= 1) held = { [`w${at}`]: { ...wrap, children: held } };
        const document = valid(build({ s: symbol(inner), ...held }));
        const check = (value: DocumentV8) =>
          expansionDepthFailure(value, new ExpansionCache(), ['i'])?.code ?? 'fits';
        expect(check(document), `${name} ${levels}`).toBe(check(flattened(document)));
        answers.add(check(document));
      }
      expect([...answers].sort(), name).toEqual(['editor.invalid-expansion', 'fits']);
    }
  });

  it('and a level of the tree, through an instance too', () => {
    const at = (levels: number) =>
      valid(build({ s: symbol({ b1: bool({ a: {} }) }), ...chain('g', levels, { r: {} }) }));
    const place = (levels: number) =>
      edit(at(levels), { type: 'createInstance', symbol: 's', parent: `g${levels}` });
    expect(place(254).ok).toBe(true);
    expect(failure(place(255))).toEqual(['document.invalid-field', '/parent']);
  });
});

describe('until U3 a boolean draws nothing and is not hit', () => {
  const document = documentWith({
    ...COMPONENT(),
    k: bool(
      {
        x: pathSpec({ ...box(0, 0, 50, 50), fills: [fill(1)] }),
        y: { ...box(0, 0, 50, 50), fills: [fill(1)] },
      },
      box(0, 200, 50, 50),
    ),
  });
  const custom = () => null;

  it('on a page and in an instance', () => {
    const { units } = projectPage(document, 'page-1', custom) as unknown as {
      units: readonly string[];
    };
    const drawn = JSON.stringify(projectPage(document, 'page-1', custom));
    expect(units).toContain('i');
    for (const id of ['k', 'x', 'y', 'b1', 'a', 'b']) expect(units).not.toContain(id);
    expect(drawn).not.toMatch(/"id":"[^"]*(?:b1|\ba)"/u);
    const hit = (x: number, y: number) => deepestHit(document, 'page-1', { x, y }, 1, custom);
    expect(hit(25, 225)).toBeNull();
    // The same group is hit there.
    const groups = grouped(document);
    expect(deepestHit(groups, 'page-1', { x: 25, y: 225 }, 1, custom as never)).toBe('y');
  });
});
