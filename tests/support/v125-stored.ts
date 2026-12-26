import type { DocumentV8, InstanceNodeV8, NodeV8 } from '@vector-studio/model';
import { expect } from 'vitest';
import type { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { box, loaded, newCache, withNodes, type Change } from './v124-layout.js';
import { HUG, boxed, hugsOf, relaid, write, type Box } from './v125-layout.js';

// V-125 unit U4 (docs/plans/viz-v125-layout-components-contract.md, section 6): documents whose
// instances hug, and the invariant of section 11: a stored size is the size of the content.

/** The instances of `document` that hug on some axis in effect. */
export const huggingIn = (document: DocumentV8): InstanceNodeV8[] =>
  Object.values(document.nodes).filter(
    (node): node is InstanceNodeV8 =>
      node.type === 'instance' && hugsOf(document, node).includes(true),
  );

/** The stored size of `instance` and the one its content has, on the axes that hug in effect. */
export function sizesOf(
  document: DocumentV8,
  instance: InstanceNodeV8,
  cache: ExpansionCache = newCache(),
): Readonly<{ stored: number[]; content: number[] }> {
  const result = cache.expand(document, instance.id);
  if (result === null || !result.ok) throw new Error(`no expansion of ${instance.id}`);
  const { frame } = document.nodes[instance.symbol]!;
  // Without a size of its own the content is the component's (X8).
  const size = result.expansion.size ?? frame;
  const on = ({ width, height }: Readonly<{ width: number; height: number }>, least = 0) =>
    [Math.max(least, width), Math.max(least, height)].filter(
      (_value, axis) => hugsOf(document, instance)[axis],
    );
  return { stored: on(instance.frame), content: on(size, 1) };
}

/** Holds every instance that hugs to the size of its content; `digits` for turned ones. */
export function expectKept(document: DocumentV8, at = '', digits = 9): void {
  const cache = newCache();
  for (const instance of huggingIn(document)) {
    const { stored, content } = sizesOf(document, instance, cache);
    const note = `${at} ${instance.id}`;
    stored.forEach((value, axis) => expect(value, note).toBeCloseTo(content[axis]!, digits));
  }
  expect(cache.fallbacks, at).toBe(0);
}

/** `document` with a second page that holds `nodes`. */
function withPage(document: DocumentV8, nodes: Record<string, NodeV8>): DocumentV8 {
  const children = Object.values(nodes)
    .filter(({ parent }) => parent === 'page-2')
    .map(({ id }) => id);
  return loaded({
    ...document,
    pages: [...document.pages, { id: 'page-2', name: 'Page 2', children }],
    nodes: { ...document.nodes, ...nodes },
  });
}

const LAYOUT = {
  direction: 'horizontal',
  // Another gap than `populated` gives, so that the row lays out.
  gap: 9,
  padding: [5, 5, 5, 5],
  primaryAlign: 'start',
  counterAlign: 'start',
};

export const row = (id: string, parent: string, children: readonly string[], more: object = {}) =>
  ({
    id,
    name: id,
    parent,
    type: 'frame',
    frame: box(0, 1200, 100, 40),
    rotation: 0,
    constraints: { horizontal: 'start', vertical: 'start' },
    opacity: 1,
    visible: true,
    fills: [],
    stroke: null,
    effects: [],
    blendMode: 'passThrough',
    children,
    autoLayout: LAYOUT,
    layoutSizing: HUG,
    ...more,
  }) as unknown as NodeV8;

/** An instance `id` in `parent` that hugs. */
export const hugging = (
  document: DocumentV8,
  id: string,
  parent: string,
  source: string,
  changes: readonly Change[] = [],
  place: Box = {},
): NodeV8 => ({
  ...boxed(document, source, changes, { layoutSizing: HUG, ...place }),
  id,
  name: id,
  parent,
});

/**
 * `document` with a hug row of two buttons and a card on its page, and on a second page a button, a
 * card in a row and an instance of the holder, which reaches the button through its card.
 */
export function populated(document: DocumentV8): DocumentV8 {
  const first = withNodes(document, {
    line: row('line', 'page-1', ['one', 'two', 'three']),
  });
  const nodes = {
    one: hugging(document, 'one', 'line', 'bS'),
    two: hugging(document, 'two', 'line', 'bS'),
    three: hugging(document, 'three', 'line', 'card'),
  };
  const second = withPage(
    { ...first, nodes: { ...first.nodes, ...nodes } },
    {
      far: hugging(document, 'far', 'page-2', 'bS'),
      side: row('side', 'page-2', ['deep', 'near']),
      deep: hugging(document, 'deep', 'side', 'card'),
      near: hugging(document, 'near', 'side', 'bS'),
      held: { ...boxed(document, 'holder', []), id: 'held', name: 'held', parent: 'page-2' },
    },
  );
  const gap = (id: string) => (second.nodes[id] as { autoLayout: object }).autoLayout;
  return relaid(second, {
    line: { autoLayout: { ...gap('line'), gap: 10 } },
    side: { autoLayout: { ...gap('side'), gap: 10 } },
  });
}

/**
 * `document` with a row `stack` that holds a button `inStack` and component `wide`, a copy of the
 * wrapping `tall` that takes the rest of the row, and outside the row an instance `ofWide` that
 * hugs its height. A shorter label in the button puts the layers of `wide` on one line, whose height
 * those that fill it then keep, and the line that they have alone in the instance is as high.
 */
export function stacked(document: DocumentV8): DocumentV8 {
  const { nodes } = document;
  const copyOf = (id: string) => ({ ...nodes[id], id: `w${id}`, name: `w${id}`, parent: 'wide' });
  const children = ['l1', 'l2', 'l3', 'l4'].map(copyOf);
  const place = { layoutSizing: { horizontal: 'fixed', vertical: 'hug' } } as const;
  const made = withNodes(document, {
    stack: row('stack', 'page-1', ['inStack', 'wide'], {
      frame: box(0, 1200, 208, 48),
      layoutSizing: { horizontal: 'fixed', vertical: 'hug' },
    }),
    ofWide: { ...hugging(document, 'ofWide', 'page-1', 'tall', [], place), symbol: 'wide' },
  });
  return loaded({
    ...made,
    nodes: {
      ...made.nodes,
      inStack: hugging(document, 'inStack', 'stack', 'bS', [write('Pay now', 'SLabel')], {
        width: 99,
      }),
      wide: {
        ...nodes.tall,
        id: 'wide',
        name: 'wide',
        parent: 'stack',
        frame: box(113, 5, 90, 38),
        children: children.map(({ id }) => id),
        layoutSizing: { horizontal: 'fill', vertical: 'hug' },
      },
      ...Object.fromEntries(children.map((child) => [child.id, child])),
    },
  });
}
