import type { DocumentV8, NodeV8 } from '@vector-studio/model';
import { splitOverridePath } from '@vector-studio/model';
import { expect } from 'vitest';
import { ExpansionCache, expandInstance } from '../../packages/editor-core/src/expansion.js';
import { projectPage } from '../../packages/editor-core/src/projector.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { build, instance, symbol } from './v122-nested.js';

// V-122 unit U5 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, section
// 6): a document with component properties, and what its instances show.

export const box = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});
export const solid = (r: number, g: number, b: number) => [
  { paint: { r, g, b, a: 1 }, visible: true, opacity: 1, blendMode: 'normal' as const },
];
const INK = { r: 0, g: 0, b: 0, a: 1 };
export const run = (text: string, more: object = {}) => ({
  text,
  family: 'Inter',
  size: 10,
  color: INK,
  ...more,
});
export const text = (runs: object[], more: object = {}) => ({
  type: 'text',
  frame: box(40, 10, 50, 20),
  runs,
  align: 'left',
  letterSpacing: 0,
  lineHeight: 1.2,
  sizing: 'fixed',
  fills: undefined,
  stroke: undefined,
  ...more,
});
export const property = (id: string, name: string, type = 'boolean') => ({ id, name, type });

/** The properties of the button. */
export const BUTTON = [
  property('t', 'Label', 'text'),
  property('b', 'Icon'),
  property('s', 'Kind', 'instanceSwap'),
];

/**
 * Icons of two sizes; a button whose icon and two labels refer to its properties; a card with a
 * button; a set of two chips with a property; an instance of each.
 */
export function base(changes: Record<string, Record<string, unknown>> = {}): DocumentV8 {
  const chip = (size: string) =>
    symbol(
      { [`dot${size}`]: { name: 'dot', fills: solid(0, 1, 0), propertyRefs: { visible: 'v' } } },
      { variant: { Size: size }, frame: box(0, 0, 20, 20) },
    );
  const document = build({
    icon: symbol(
      { dot: { frame: box(2, 2, 10, 10), fills: solid(1, 0, 0) } },
      { frame: box(0, 0, 20, 20), fills: solid(0, 0, 1) },
    ),
    star: symbol(
      { dot2: { name: 'dot', frame: box(5, 5, 20, 20), fills: solid(0, 0, 1) } },
      { frame: box(40, 0, 30, 30) },
    ),
    button: symbol(
      {
        ico: instance('icon', {
          frame: box(5, 10, 20, 20),
          propertyRefs: { visible: 'b', symbol: 's' },
        }),
        label: text([run('Go', { size: 12 }), run('!')], { propertyRefs: { text: 't' } }),
        hint: text([run('Hint')], { propertyRefs: { text: 't' } }),
      },
      { frame: box(80, 0, 100, 40), properties: BUTTON },
    ),
    card: symbol(
      { btn: instance('button', { frame: box(10, 50, 100, 40) }) },
      { frame: box(200, 0, 200, 100) },
    ),
    chips: {
      type: 'symbolSet',
      frame: box(400, 0, 100, 50),
      children: { chipS: chip('S'), chipL: chip('L') },
      properties: [property('v', 'Dot')],
    },
    one: instance('button', { frame: box(0, 120, 100, 40) }),
    two: instance('button', { frame: box(0, 170, 100, 40) }),
    big: instance('card', { frame: box(0, 240, 400, 200) }),
    small: instance('chipS', { frame: box(0, 460, 20, 20) }),
  });
  const nodes = { ...document.nodes } as Record<string, NodeV8>;
  for (const [id, change] of Object.entries(changes)) {
    nodes[id] = { ...nodes[id], ...change } as NodeV8;
  }
  // As a load gives it, without the undefined fields.
  return JSON.parse(JSON.stringify({ ...document, nodes })) as DocumentV8;
}

/** The copy of the layer that key `name` names as instance `id` shows it. */
export function shown(document: DocumentV8, id: string, name: string): NodeV8 {
  const result = expandInstance(document, id);
  if (result === null || !result.ok) throw new Error(`no expansion of ${id}`);
  let { expansion } = result;
  const ids = splitOverridePath(name);
  for (const above of ids.slice(0, -1)) expansion = expansion.nested.get(above)!;
  return expansion.nodes.get(ids.at(-1)!)!;
}

const port = createFakeTextLayout();

/** What `root` draws, its scene nodes in order with each ID replaced by its place. */
export function drawn(document: DocumentV8, root: string, page = 'page-1'): unknown[] {
  const { nodes, invalid } = projectPage(
    document,
    page,
    () => null,
    new Set(),
    undefined,
    new ExpansionCache(),
    undefined,
    (node) => new TextLayoutCache(port).layout(node),
  );
  expect(invalid).toEqual([]);
  const place = new Map<string, string>();
  const visit = (id: string) => {
    place.set(id, `#${place.size}`);
    const node = nodes.get(id)!;
    if (node.kind === 'container') node.children.forEach(visit);
  };
  visit(root);
  return [...place.keys()].map(
    (id) =>
      JSON.parse(
        JSON.stringify(nodes.get(id), (_key, value: unknown) =>
          typeof value === 'string' ? (place.get(value) ?? value) : value,
        ),
      ) as unknown,
  );
}
