import { parseDocument, type DocumentV8, type InstanceNodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { projectPage } from '../../packages/editor-core/src/projector.js';
import { selectSameActions } from '../../packages/ui/src/select-same-model.js';
import {
  build,
  documentOf,
  editorOn,
  fails,
  fixtureText,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
  textOf,
} from '../support/v122-nested.js';

// V-122 unit U3 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, sections 4
// and 9): the commands that place, swap, detach and delete instances inside components.

const LEVELS = JSON.parse(fixtureText('three-levels.json')) as unknown;
const START = { horizontal: 'start', vertical: 'start' };
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const CYCLE = 'editor.symbol-cycle';
const NESTED = 'editor.nested-symbol';

const parentOf = (editor: Editor, id: string) => nodeOf(editor, id).parent;
const childrenOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as unknown as { children: readonly string[] }).children;
const typesOf = (editor: Editor, ids: readonly string[]) =>
  ids.map((id) => nodeOf(editor, id).type);
/** The document an editor wrote loads again. */
const expectLoads = (editor: Editor) => {
  const read = parseDocument(textOf(editor));
  expect(read.ok ? null : `${read.code} ${read.path}`).toBeNull();
};
/** The instances of `source` anywhere in the document. */
const instancesOf = (editor: Editor, source: string) =>
  Object.values(documentOf(editor).nodes)
    .filter((node) => node.type === 'instance' && node.symbol === source)
    .map((node) => node.id);

/** What `root` draws on page 1: its scene nodes in order, each ID replaced by its place. */
function drawn(document: DocumentV8, root: string) {
  const { nodes, invalid } = projectPage(document, 'page-1', () => null);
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

describe('V122-A06 detach (V122-C3)', () => {
  it('leaves the nested button an instance with its mapped frame and fields', () => {
    const value = structuredClone(LEVELS) as { nodes: Record<string, Record<string, unknown>> };
    Object.assign(value.nodes['card-button']!, {
      layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
      layoutPosition: 'absolute',
      layoutLimits: { minWidth: 5 },
      opacity: 0.75,
      overrides: { 'button-label': { visible: false } },
    });
    const editor = editorOn(value);
    expect(oneStep(editor, { type: 'detachInstances', ids: ['double'] })).toEqual([]);
    // One ID for each layer of the first level.
    expect(childrenOf(editor, 'double')).toEqual(['n1', 'n3']);
    expect(typesOf(editor, ['double', 'n1', 'n2', 'n3'])).toEqual([
      'frame',
      'frame',
      'rectangle',
      'instance',
    ]);
    expect(Object.keys(documentOf(editor).nodes)).not.toContain('n4');
    expect(nodeOf(editor, 'n3')).toEqual({
      ...(value.nodes['card-button'] as object),
      id: 'n3',
      parent: 'double',
      // 100 × 40 at (60, 40), at twice the card's size.
      frame: box(120, 80, 200, 80),
    });
    expectLoads(editor);
  });

  it.each(['equal', 'double', 'wide', 'mirror-x', 'mirror-y'])(
    'draws the detached %s as the instance was',
    (id) => {
      const editor = editorOn(LEVELS);
      const before = drawn(documentOf(editor), id);
      ok(editor, { type: 'detachInstances', ids: [id] });
      expect(drawn(documentOf(editor), id)).toEqual(before);
      const nested = childrenOf(editor, id).find(
        (child) => nodeOf(editor, child).type === 'instance',
      )!;
      expect(nodeOf(editor, nested)).toMatchObject(
        id.startsWith('mirror')
          ? { [id === 'mirror-x' ? 'flipX' : 'flipY']: true }
          : { symbol: 'button' },
      );
      ok(editor, { type: 'detachInstances', ids: [nested] });
      expect(drawn(documentOf(editor), id)).toEqual(before);
    },
  );

  it('acts on an instance inside a component', () => {
    const editor = editorOn(LEVELS);
    const before = drawn(documentOf(editor), 'equal');
    oneStep(editor, { type: 'detachInstances', ids: ['card-button'] });
    expect(nodeOf(editor, 'card-button')).toMatchObject({ type: 'frame', parent: 'card' });
    expect(typesOf(editor, childrenOf(editor, 'card-button'))).toEqual([
      'rectangle',
      'instance',
      'rectangle',
      'instance',
    ]);
    expect(drawn(documentOf(editor), 'equal')).toEqual(before);
    expectLoads(editor);
  });
});

describe('V122-A06 deleting a component (V122-C4)', () => {
  /** The fixture with a button instance on the page (`n1`). */
  const withButton = () => {
    const editor = editorOn(LEVELS);
    expect(
      ok(editor, { type: 'createInstance', symbol: 'button', frame: box(600, 0, 100, 40) }),
    ).toEqual(['n1']);
    return editor;
  };

  it('turns its instances into frames, on the page and inside another component, in one step', () => {
    const editor = withButton();
    const [card, page] = [drawn(documentOf(editor), 'mirror-x'), drawn(documentOf(editor), 'n1')];
    oneStep(editor, { type: 'deleteNodes', ids: ['button'] });
    expect(instancesOf(editor, 'button')).toEqual([]);
    // The one inside the card comes first in page order; each has four layers.
    expect(childrenOf(editor, 'card-button')).toEqual(['n2', 'n3', 'n4', 'n5']);
    expect(childrenOf(editor, 'n1')).toEqual(['n6', 'n7', 'n8', 'n9']);
    expect(typesOf(editor, ['card-button', 'n3', 'n5', 'n1', 'n7', 'n9'])).toEqual([
      'frame',
      'instance',
      'instance',
      'frame',
      'instance',
      'instance',
    ]);
    expect(typesOf(editor, ['equal', 'wide'])).toEqual(['instance', 'instance']);
    expect(drawn(documentOf(editor), 'mirror-x')).toEqual(card);
    expect(drawn(documentOf(editor), 'n1')).toEqual(page);
    expectLoads(editor);
  });

  /** Frames at both levels, the copies of an instance detached in turn directly after it. */
  const expectBothGone = (editor: Editor) => {
    expect([...instancesOf(editor, 'button'), ...instancesOf(editor, 'icon')]).toEqual([]);
    expect(textOf(editor)).not.toMatch(/"symbol": "(button|icon)"/u);
    for (const [holder, first] of [
      ['card-button', 2],
      ['n1', 8],
    ] as const) {
      const n = (at: number) => `n${first + at}`;
      expect(childrenOf(editor, holder)).toEqual([n(0), n(1), n(3), n(4)]);
      expect(childrenOf(editor, n(1))).toEqual([n(2)]);
      expect(childrenOf(editor, n(4))).toEqual([n(5)]);
      expect(typesOf(editor, [holder, n(0), n(1), n(2), n(3), n(4), n(5)])).toEqual([
        'frame',
        'rectangle',
        'frame',
        'rectangle',
        'rectangle',
        'frame',
        'rectangle',
      ]);
    }
    expectLoads(editor);
  };

  it('with the component inside it, by a selection', () => {
    const editor = withButton();
    const [card, page] = [drawn(documentOf(editor), 'mirror-y'), drawn(documentOf(editor), 'n1')];
    oneStep(editor, { type: 'deleteNodes', ids: ['button', 'icon'] });
    expectBothGone(editor);
    expect(drawn(documentOf(editor), 'mirror-y')).toEqual(card);
    expect(drawn(documentOf(editor), 'n1')).toEqual(page);
  });

  it('with the component inside it, by their page', () => {
    const value = structuredClone(LEVELS) as DocumentV8 & {
      pages: { id: string; name: string; children: string[] }[];
      nodes: Record<string, { parent: string }>;
    };
    const [page] = value.pages;
    page!.children = page!.children.filter((id) => id !== 'icon' && id !== 'button');
    value.pages.push({ id: 'page-2', name: 'Parts', children: ['icon', 'button'] });
    value.nodes.icon!.parent = 'page-2';
    value.nodes.button!.parent = 'page-2';
    const editor = editorOn(value);
    ok(editor, { type: 'createInstance', symbol: 'button', frame: box(600, 0, 100, 40) });
    const card = drawn(documentOf(editor), 'equal');
    oneStep(editor, { type: 'removePage', id: 'page-2' });
    expectBothGone(editor);
    expect(drawn(documentOf(editor), 'equal')).toEqual(card);
  });

  it('cut of a component does the same', () => {
    const editor = withButton();
    oneStep(editor, { type: 'cut', ids: ['button', 'icon'] });
    expectBothGone(editor);
  });
});

/**
 * Components `icon`, `button` (holds an icon) and `plain` (in a frame of its own), the set `set` of
 * `one` (holds `held`, an instance of `icon`) and `two` (holds an instance of `button`), and on the
 * page a frame `f` with the icon instance `i` and the button instance `b`.
 */
const parts = () =>
  editorOn(
    build({
      icon: symbol({ dot: {} }),
      button: symbol({ g: { type: 'group', children: { bi: instance('icon'), bg: {} } } }),
      plain: symbol({ r: {} }, { frame: box(100, 0, 10, 10) }),
      set: {
        type: 'symbolSet',
        children: {
          one: symbol({ held: instance('icon') }, { variant: { Kind: 'One' } }),
          two: symbol({ tb: instance('button') }, { variant: { Kind: 'Two' } }),
        },
      },
      f: { type: 'frame', children: { i: instance('icon'), b: instance('button') } },
    }),
  );

describe('V122-A13 placing an instance in a component (V122-C1)', () => {
  const move = (ids: string[], parent: string): Command => ({
    type: 'moveNodes',
    ids,
    parent,
    index: 0,
  });

  it('createInstance takes a component, or a group inside one, as parent', () => {
    const editor = parts();
    const [a] = oneStep(editor, { type: 'createInstance', symbol: 'icon', parent: 'plain' });
    expect(parentOf(editor, a!)).toBe('plain');
    const [b] = oneStep(editor, { type: 'createInstance', symbol: 'plain', parent: 'g' });
    expect(parentOf(editor, b!)).toBe('g');
    // The frame is in page units, as with any parent.
    const [c] = ok(editor, {
      type: 'createInstance',
      symbol: 'icon',
      parent: 'plain',
      frame: box(105, 3, 4, 4),
    });
    expect(nodeOf(editor, c!).frame).toEqual(box(5, 3, 4, 4));
    expectLoads(editor);
  });

  it('moveNodes, groupNodes, duplicateNodes and paste keep an instance inside a component', () => {
    const editor = parts();
    oneStep(editor, move(['i', 'b'], 'plain'));
    expect(childrenOf(editor, 'plain')).toEqual(['i', 'b', 'r']);
    const [group] = oneStep(editor, { type: 'groupNodes', ids: ['i', 'b'], kind: 'group' });
    expect(parentOf(editor, group!)).toBe('plain');
    const [copy] = oneStep(editor, { type: 'duplicateNodes', ids: [group!] });
    expect(parentOf(editor, copy!)).toBe('plain');
    expect(typesOf(editor, childrenOf(editor, copy!))).toEqual(['instance', 'instance']);
    ok(editor, { type: 'copy', ids: ['b'] });
    ok(editor, { type: 'setSelection', ids: ['icon'] });
    fails(editor, { type: 'paste' }, CYCLE, '/nodes/b/parent');
    ok(editor, { type: 'setSelection', ids: ['plain'] });
    const [pasted] = oneStep(editor, { type: 'paste' });
    expect(nodeOf(editor, pasted!)).toMatchObject({
      type: 'instance',
      parent: 'plain',
      symbol: 'button',
    });
    // And with the component entered.
    ok(editor, { type: 'setScope', id: 'plain' });
    const [inside] = oneStep(editor, { type: 'paste' });
    expect(parentOf(editor, inside!)).toBe('plain');
    expectLoads(editor);
  });

  it('createSymbol makes a component of instances', () => {
    const editor = parts();
    const [made] = oneStep(editor, { type: 'createSymbol', ids: ['i', 'b'] });
    expect(nodeOf(editor, made!)).toMatchObject({ type: 'symbol', children: ['i', 'b'] });
    // In place, from the frame that holds them.
    const other = parts();
    oneStep(other, { type: 'createSymbol', ids: ['f'] });
    expect(nodeOf(other, 'f')).toMatchObject({ type: 'symbol', children: ['i', 'b'] });
    expectLoads(other);
  });

  it('refuses a component inside itself, and changes nothing', () => {
    const editor = parts();
    const create = (of: string, parent: string): Command => ({
      type: 'createInstance',
      symbol: of,
      parent,
    });
    // Directly, and through another component.
    fails(editor, create('icon', 'icon'), CYCLE, '/symbol');
    fails(editor, create('button', 'icon'), CYCLE, '/symbol');
    fails(editor, create('button', 'g'), CYCLE, '/symbol');
    fails(editor, create('set', 'icon'), CYCLE, '/symbol');
    // The answer names the cycle, not the depth that has no end with one.
    fails(editor, move(['b'], 'button'), CYCLE, '/nodes/b/parent');
    fails(editor, move(['b'], 'g'), CYCLE, '/nodes/b/parent');
    fails(editor, move(['b'], 'icon'), CYCLE, '/nodes/b/parent');
    fails(editor, move(['f'], 'icon'), CYCLE, '/nodes/i/parent');
    ok(editor, { type: 'copy', ids: ['i'] });
    ok(editor, { type: 'setSelection', ids: ['icon'] });
    fails(editor, { type: 'paste' }, CYCLE, '/nodes/i/parent');
  });

  it('keeps editor.nested-symbol for a component, before the cycle', () => {
    const editor = parts();
    fails(editor, move(['plain'], 'button'), NESTED, '/nodes/plain/parent');
    fails(editor, move(['b', 'plain'], 'button'), NESTED, '/nodes/plain/parent');
    fails(editor, { type: 'createSymbol', ids: ['bg'] }, NESTED, '/parent');
  });

  it('reports a cycle after the mask rule', () => {
    const triangle = {
      type: 'path',
      path: {
        verbs: ['move', 'line', 'line', 'close'],
        points: [0, 0, 1, 0, 0, 1],
        fillRule: 'nonzero',
      },
    };
    const editor = editorOn(
      build({
        a: symbol({ m: { type: 'maskGroup', children: { shape: triangle, r: {} } } }),
        i: instance('a'),
      }),
    );
    // First in the mask group it would be the mask, and it is an instance of the component.
    fails(editor, move(['i'], 'm'), 'editor.invalid-mask-source', '/nodes/m/children/0');
    fails(
      editor,
      { type: 'moveNodes', ids: ['i'], parent: 'm', index: 1 },
      CYCLE,
      '/nodes/i/parent',
    );
  });
});

describe('V122-A13 swap, variant and overrides inside a component (V122-C2)', () => {
  it('swaps a nested instance, whose new component then counts for a cycle', () => {
    const editor = parts();
    oneStep(editor, { type: 'swapInstance', id: 'held', symbol: 'plain' });
    expect(nodeOf(editor, 'held')).toMatchObject({ symbol: 'plain', parent: 'one' });
    // `one` holds `plain` now, so it would contain itself.
    fails(editor, { type: 'createInstance', symbol: 'set', parent: 'plain' }, CYCLE, '/symbol');
  });

  it('refuses a swap and a variant that close a cycle, at the argument', () => {
    const editor = parts();
    fails(editor, { type: 'swapInstance', id: 'bi', symbol: 'button' }, CYCLE, '/symbol');
    fails(editor, { type: 'swapInstance', id: 'bi', symbol: 'two' }, CYCLE, '/symbol');
    const [set] = ok(editor, { type: 'createInstance', symbol: 'set', parent: 'button' });
    expect(nodeOf(editor, set!)).toMatchObject({ symbol: 'one' });
    fails(
      editor,
      { type: 'setInstanceVariant', id: set!, values: { Kind: 'Two' } },
      CYCLE,
      '/values',
    );
  });

  it('switches the variant of a nested instance when no cycle closes', () => {
    const editor = parts();
    const [set] = ok(editor, { type: 'createInstance', symbol: 'set', parent: 'plain' });
    oneStep(editor, { type: 'setInstanceVariant', id: set!, values: { Kind: 'Two' } });
    expect(nodeOf(editor, set!)).toMatchObject({ symbol: 'two', parent: 'plain' });
    expectLoads(editor);
  });

  it('overrides and resets a layer of a nested instance', () => {
    const editor = editorOn(LEVELS);
    oneStep(editor, {
      type: 'setInstanceOverride',
      id: 'card-button',
      node: 'button-label',
      props: { visible: false },
    });
    // A layer that is itself an instance takes the overrides of any layer.
    oneStep(editor, {
      type: 'setInstanceOverride',
      id: 'equal',
      node: 'card-button',
      props: { opacity: 0.5 },
    });
    expect(nodeOf(editor, 'card-button')).toMatchObject({
      overrides: { 'button-label': { visible: false } },
    });
    expectLoads(editor);
    oneStep(editor, { type: 'resetInstanceOverrides', id: 'card-button' });
    expect(nodeOf(editor, 'card-button')).not.toHaveProperty('overrides');
  });

  it('answers the depth code for a tree that is too deep without a cycle (V122-S3)', () => {
    const editor = editorOn(JSON.parse(fixtureText('depth-256.json')));
    fails(
      editor,
      { type: 'groupNodes', ids: ['leaf'], kind: 'group' },
      'document.invalid-field',
      '/nodes/nested/parent',
    );
  });
});

describe('V122-A13 placing answers the limits through nesting (V122-S3, S4)', () => {
  const half = { opacity: 0.5 };
  /** `held` inside `levels` containers of `type`, named `<name>1` on. */
  const nest = (
    name: string,
    type: string,
    levels: number,
    held: Parameters<typeof build>[0],
    more: object = {},
  ) => {
    let inner = held;
    for (let at = levels; at > 0; at -= 1) {
      inner = { [`${name}${at}`]: { type, children: inner, ...more } };
    }
    return inner;
  };
  const place = (editor: Editor, parent: string) => ({
    create: editor.execute({ type: 'createInstance', symbol: 'inner', parent }),
    move: editor.execute({ type: 'moveNodes', ids: ['loose'], parent, index: 0 }),
  });
  /** `outer`, an instance `p` of it, `inner` and a loose instance of that. */
  const pair = (type: string, inside: number, more: object = {}) =>
    editorOn(
      build({
        inner: symbol(nest('b', type, inside, { leaf: {} }, more)),
        outer: symbol(nest('a', type, 16, { r: {} }, more)),
        p: instance('outer', more),
        loose: instance('inner'),
      }),
    );

  it.each([
    // 1 for the outer instance, 16, 1 for the nested one and 14: 32 clips.
    ['editor.clip-depth', 'frame', 14, {}],
    // The nested instance is opaque: 1, 16 and 15 half-transparent levels.
    ['editor.isolation-depth', 'group', 15, half],
  ] as const)('%s one level past the limit, not at it', (code, type, inside, more) => {
    const fits = place(pair(type, inside, more), 'a16');
    expect([fits.create.ok, fits.move.ok]).toEqual([true, true]);
    const editor = pair(type, inside + 1, more);
    const before = documentOf(editor);
    const over = place(editor, 'a16');
    expect([over.create, over.move]).toMatchObject([
      { ok: false, code },
      { ok: false, code },
    ]);
    expect(documentOf(editor)).toBe(before);
  });

  it('editor.expansion-limit when the page would draw too many layers', () => {
    // Each component holds two of the one before: `c12` draws over 12,000 scene nodes.
    const parts: Record<string, ReturnType<typeof symbol>> = { c0: symbol({ r: {} }) };
    for (let at = 1; at <= 12; at += 1) {
      parts[`c${at}`] = symbol({
        [`x${at}`]: instance(`c${at - 1}`),
        [`y${at}`]: instance(`c${at - 1}`),
      });
    }
    const boxes = Array.from({ length: 8 }, (_, at) => [`p${at}`, instance('box')] as const);
    const other = build({ box: symbol({ s: {} }), ...Object.fromEntries(boxes) });
    const { nodes, pages } = build(parts);
    // The large components sit on a page of their own.
    const editor = editorOn({
      ...other,
      pages: [other.pages[0], { ...pages[0], id: 'page-2' }],
      nodes: {
        ...other.nodes,
        ...Object.fromEntries(
          Object.entries(nodes).map(([id, node]) => [
            id,
            node.parent === 'page-1' ? { ...node, parent: 'page-2' } : node,
          ]),
        ),
      },
    });
    const before = documentOf(editor);
    expect(editor.execute({ type: 'createInstance', symbol: 'c12', parent: 'box' })).toMatchObject({
      ok: false,
      code: 'editor.expansion-limit',
    });
    expect(documentOf(editor)).toBe(before);
    expect(editor.execute({ type: 'createInstance', symbol: 'c5', parent: 'box' }).ok).toBe(true);
  });
});

describe('V122-A15 the other commands (V122-C6)', () => {
  it('scaleNodes on a component scales the box of a nested instance', () => {
    const editor = editorOn(LEVELS);
    oneStep(editor, { type: 'scaleNodes', ids: ['card'], factor: 2 });
    expect(nodeOf(editor, 'card').frame).toMatchObject({ width: 400, height: 200 });
    expect(nodeOf(editor, 'card-button')).toEqual({
      ...(LEVELS as DocumentV8).nodes['card-button'],
      frame: box(120, 80, 200, 80),
    });
    // Its component keeps its size.
    expect(nodeOf(editor, 'button').frame).toEqual(box(40, 0, 100, 40));
  });

  it('select same component takes instances inside components, never an instance’s content', () => {
    const editor = editorOn(LEVELS);
    ok(editor, { type: 'createInstance', symbol: 'icon', frame: box(600, 0, 20, 20) });
    const component = (id: string) =>
      selectSameActions(documentOf(editor), 'page-1', [id]).find(
        (entry) => entry.property === 'component',
      )?.ids;
    // The selected layer, then the page front first; nothing of what the card instances show.
    expect(component('button-icon')).toEqual(['button-icon', 'n1', 'button-badge']);
    expect(component('n1')).toEqual(['n1', 'button-badge', 'button-icon']);
    expect(component('card-button')).toBeNull();
  });

  it('drops the overrides of a deleted layer on an instance inside a component (V37-X4)', () => {
    const editor = editorOn(LEVELS);
    for (const node of ['button-label', 'button-bg']) {
      ok(editor, {
        type: 'setInstanceOverride',
        id: 'card-button',
        node,
        props: { visible: false },
      });
    }
    oneStep(editor, { type: 'deleteNodes', ids: ['button-label'] });
    expect((nodeOf(editor, 'card-button') as InstanceNodeV8).overrides).toEqual({
      'button-bg': { visible: false },
    });
    // A layer that is a nested instance goes the same way.
    ok(editor, {
      type: 'setInstanceOverride',
      id: 'equal',
      node: 'card-button',
      props: { opacity: 0.5 },
    });
    oneStep(editor, { type: 'deleteNodes', ids: ['card-button'] });
    expect(nodeOf(editor, 'equal')).not.toHaveProperty('overrides');
    expectLoads(editor);
  });

  it('pastes a style onto an instance inside a component (V-54)', () => {
    const editor = editorOn(
      build({
        icon: symbol({ dot: {} }),
        card: symbol({ held: instance('icon', { constraints: START }) }),
        shape: {
          opacity: 0.25,
          effects: [{ kind: 'layerBlur', visible: true, radius: 3 }],
          fills: [
            {
              paint: { r: 0, g: 1, b: 0, a: 1 },
              visible: true,
              opacity: 1,
              blendMode: 'normal',
            },
          ],
        },
        top: instance('card'),
      }),
    );
    ok(editor, { type: 'copyStyle', id: 'shape' });
    oneStep(editor, { type: 'pasteStyle', ids: ['held'] });
    expect(nodeOf(editor, 'held')).toMatchObject({
      type: 'instance',
      parent: 'card',
      opacity: 0.25,
      effects: [{ kind: 'layerBlur', radius: 3 }],
    });
    expect(new ExpansionCache().expand(documentOf(editor), 'top')?.ok).toBe(true);
    expectLoads(editor);
  });
});
