import { parseDocument, type ComponentProperty, type DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import {
  build,
  documentOf,
  editorOn,
  fails,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
  textOf,
} from '../support/v122-nested.js';
import { base, property } from '../support/v122-properties.js';

// V-171 contract (docs/plans/viz-v171-exposed-properties-preferred-values-contract.md), unit U1:
// the commands `setInstanceExposed` (A04) and `setPreferredValues` (A05), and the upkeep of both
// keys by every other command (A06, A07).

type Spec = Parameters<typeof symbol>[0][string];
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const docOf = (...pages: Record<string, Spec>[]) => copy(build(...pages));
const expose = (ids: unknown, exposed: unknown = true) =>
  ({ type: 'setInstanceExposed', ids, exposed }) as unknown as Command;
const prefer = (id: unknown, values: unknown, key: unknown = 's') =>
  ({ type: 'setPreferredValues', id, property: key, values }) as unknown as Command;
const move = (ids: string[], parent: string, index = 0): Command => ({
  ...{ type: 'moveNodes', ids, parent, index },
});
const remove = (...ids: string[]): Command => ({ type: 'deleteNodes', ids });
/** Whether `id` is exposed; one that is not must not have the key at all. */
const exposed = (editor: Editor, id: string): boolean => {
  const node = nodeOf(editor, id) as { exposed?: unknown };
  if (Object.hasOwn(node, 'exposed')) expect(node.exposed).toBe(true);
  return Object.hasOwn(node, 'exposed');
};
const definitions = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as { properties?: readonly ComponentProperty[] }).properties ?? [];
/** The list of property `key` of `id`, or null; an empty one is never stored. */
const listOf = (editor: Editor, id: string, key = 's'): readonly string[] | null => {
  const entry = definitions(editor, id).find((one) => one.id === key);
  if (entry === undefined) throw new Error(`no property ${key} on ${id}`);
  if (!Object.hasOwn(entry, 'preferred')) return null;
  expect(entry.preferred!.length).toBeGreaterThan(0);
  return entry.preferred!;
};
const childrenOf = (editor: Editor, id: string): readonly string[] =>
  (nodeOf(editor, id) as unknown as { children: string[] }).children;
const loads = (editor: Editor) => {
  const written = textOf(editor);
  const read = parseDocument(written);
  expect(read.ok ? null : [read.code, read.path]).toBeNull();
  expect(textOf(editorOn(JSON.parse(written)))).toBe(written);
};
/** `command` as one step after which the document loads. */
const step = (editor: Editor, command: Command) => {
  const ids = oneStep(editor, command);
  loads(editor);
  return ids;
};
const still = (editor: Editor, command: Command) => {
  const before = documentOf(editor);
  const depth = editor.getSnapshot().history.undoDepth;
  ok(editor, command);
  expect(documentOf(editor)).toBe(before);
  expect(editor.getSnapshot().history.undoDepth).toBe(depth);
};
const fragmentOf = (editor: Editor, ids: string[]) => {
  ok(editor, { type: 'copy', ids });
  return editor.query({ type: 'clipboard' })!;
};
const paste = (text: string): Command => ({ type: 'paste', text });

describe('V171-A04 setInstanceExposed', () => {
  it('sets and removes the key on one and on several, in one step each', () => {
    const editor = editorOn(base());
    expect(step(editor, expose(['ico']))).toEqual([]);
    expect(exposed(editor, 'ico')).toBe(true);
    still(editor, expose(['ico']));
    step(editor, expose(['btn', 'ico']));
    expect([exposed(editor, 'btn'), exposed(editor, 'ico')]).toEqual([true, true]);
    step(editor, expose(['btn', 'ico'], false));
    expect([exposed(editor, 'btn'), exposed(editor, 'ico')]).toEqual([false, false]);
    still(editor, expose(['btn'], false));
  });

  it('refuses in order, and writes nothing', () => {
    const editor = editorOn(
      docOf(
        {
          icon: symbol({ dot: {} }),
          button: symbol({ ico: instance('icon'), more: instance('icon') }),
          one: instance('button'),
        },
        { far: symbol({ inner: instance('icon') }) },
      ),
    );
    const refused = (command: Command, code: string, path?: string) => {
      const before = documentOf(editor);
      expect(editor.execute(command)).toEqual({
        ...{ ok: false, code, ...(path === undefined ? {} : { path }) },
      });
      expect(documentOf(editor)).toBe(before);
    };
    for (const ids of [undefined, 'ico', [], ['ico', 'ico'], ['ico', 3]]) {
      refused(expose(ids, 'no'), 'editor.invalid-command', '/ids');
    }
    for (const value of [null, 'true', 1]) {
      refused(expose(['none'], value), 'editor.invalid-command', '/exposed');
    }
    refused(expose(['dot', 'none']), 'editor.unknown-node');
    refused(expose(['dot', 'inner']), 'editor.unknown-node');
    refused(expose(['dot', 'page-1']), 'editor.unknown-node');
    refused(expose(['one', 'dot']), 'editor.not-an-instance');
    refused(expose(['ico', 'one', 'more']), 'editor.invalid-property', '/ids/1');
    refused(expose(['one'], false), 'editor.invalid-property', '/ids/0');
  });
});

/** Icons, a set of chips, a rectangle, and a button with a swap and a text property. */
const swapping = (
  preferred?: string[],
  more: Record<string, Spec> = {},
  variants: Record<string, Spec> = {},
): DocumentV8 =>
  docOf({
    a: symbol({}),
    b: symbol({}),
    c: symbol({}),
    chips: {
      type: 'symbolSet',
      properties: [property('v', 'Mark', 'instanceSwap')],
      children: {
        small: symbol({}, { variant: { Size: 'S' } }),
        large: symbol({}, { variant: { Size: 'L' } }),
        ...variants,
      },
    },
    rect: {},
    button: symbol(
      { ico: instance('a', { propertyRefs: { symbol: 's' } }) },
      {
        properties: [
          property('t', 'Label', 'text'),
          { ...property('s', 'Icon', 'instanceSwap'), ...(preferred ? { preferred } : {}) },
        ],
      },
    ),
    ...more,
  });

describe('V171-A05 setPreferredValues', () => {
  it('stores the list in order, a variant as its set and a component once', () => {
    const editor = editorOn(swapping());
    expect(step(editor, prefer('button', ['c', 'a']))).toEqual([]);
    expect(listOf(editor, 'button')).toEqual(['c', 'a']);
    still(editor, prefer('button', ['c', 'a']));
    still(editor, prefer('button', ['c', 'a', 'c']));
    step(editor, prefer('button', ['a', 'c']));
    expect(listOf(editor, 'button')).toEqual(['a', 'c']);
    step(editor, prefer('button', ['large', 'b', 'chips', 'small', 'b', 'button']));
    expect(listOf(editor, 'button')).toEqual(['chips', 'b', 'button']);
    expect(definitions(editor, 'button')[0]).toEqual(property('t', 'Label', 'text'));
    step(editor, prefer('button', []));
    expect(listOf(editor, 'button')).toBeNull();
    still(editor, prefer('button', []));
  });

  it('takes a set and a variant for it, on any page', () => {
    const editor = editorOn(
      docOf(
        { a: symbol({}) },
        {
          set: {
            type: 'symbolSet',
            properties: [property('s', 'Mark', 'instanceSwap')],
            children: { v1: symbol({}, { variant: { Size: 'S' } }) },
          },
        },
      ),
    );
    step(editor, prefer('set', ['a']));
    expect(listOf(editor, 'set')).toEqual(['a']);
    step(editor, prefer('v1', ['v1', 'a']));
    expect(listOf(editor, 'set')).toEqual(['set', 'a']);
    expect(definitions(editor, 'v1')).toEqual([]);
  });

  it('refuses in order, each at its place', () => {
    const many = Object.fromEntries(
      Array.from({ length: 65 }, (_, i) => [`k${i}`, symbol({})] as const),
    );
    const editor = editorOn(swapping(['a'], many));
    const refused = (command: Command, code: string, path: string) =>
      fails(editor, command, code, path);
    refused(prefer(3, 'x', 4), 'editor.invalid-command', '/id');
    refused(prefer('none', 'x', 4), 'editor.invalid-command', '/property');
    refused(prefer('none', 'x'), 'editor.invalid-command', '/values');
    refused(prefer('none', undefined), 'editor.invalid-command', '/values');
    refused(prefer('none', ['a', 3]), 'editor.invalid-command', '/values/1');
    expect(editor.execute(prefer('none', ['x']))).toEqual({
      ...{ ok: false, code: 'editor.unknown-node' },
    });
    expect(editor.execute(prefer('rect', ['x']))).toEqual({
      ...{ ok: false, code: 'editor.not-a-symbol' },
    });
    refused(prefer('button', ['x'], 'zz'), 'editor.invalid-property', '/property');
    refused(prefer('button', ['x'], 't'), 'editor.invalid-property', '/property');
    const all = Object.keys(many);
    refused(prefer('button', [...all, 'x']), 'editor.not-a-symbol', '/values/65');
    refused(prefer('button', ['a', 'rect', 'x']), 'editor.not-a-symbol', '/values/1');
    refused(prefer('button', all), 'editor.invalid-property', '/values');
    expect(listOf(editor, 'button')).toEqual(['a']);
    // Only what remains counts.
    step(editor, prefer('button', [...all.slice(0, 64), ...all.slice(0, 64)]));
    expect(listOf(editor, 'button')).toEqual(all.slice(0, 64));
  });
});

describe('V171-A06 `exposed` follows its node', () => {
  /** The button's icon and the card's button are exposed. */
  const open = (more: Parameters<typeof base>[0] = {}) =>
    editorOn(
      base({ ico: { ...base().nodes.ico, exposed: true }, btn: { exposed: true }, ...more }),
    );

  it('stays through a move inside and between components, and goes with one to the page', () => {
    const editor = open();
    step(editor, move(['ico'], 'button', 2));
    expect(exposed(editor, 'ico')).toBe(true);
    step(editor, { type: 'groupNodes', ids: ['ico'], kind: 'group' });
    const group = nodeOf(editor, 'ico').parent;
    expect(nodeOf(editor, group).type).toBe('group');
    step(editor, move([group], 'star'));
    expect(exposed(editor, 'ico')).toBe(true);
    step(editor, move([group], 'page-1'));
    expect(exposed(editor, 'ico')).toBe(false);
    ok(editor, move([group], 'button'));
    expect(exposed(editor, 'ico')).toBe(false);
    step(editor, move(['btn'], 'page-1'));
    expect(exposed(editor, 'btn')).toBe(false);
  });

  it('stays in a duplicate, a copied component and page, a new set and a swap', () => {
    const editor = open();
    const [twin] = step(editor, { type: 'duplicateNodes', ids: ['ico'] });
    expect(exposed(editor, twin!)).toBe(true);
    const [button] = step(editor, { type: 'duplicateNodes', ids: ['button'] });
    expect(childrenOf(editor, button!).filter((id) => exposed(editor, id))).toHaveLength(2);
    const pasted = step(editor, paste(fragmentOf(editor, ['button'])));
    expect(childrenOf(editor, pasted[0]!).filter((id) => exposed(editor, id))).toHaveLength(2);
    const [page] = step(editor, { type: 'duplicatePage', id: 'page-1' });
    const { nodes, pages } = documentOf(editor);
    const count = (at: string) => {
      const under = (id: string): number =>
        (Object.hasOwn(nodes[id]!, 'exposed') ? 1 : 0) +
        ('children' in nodes[id]! ? nodes[id].children.reduce((n, key) => n + under(key), 0) : 0);
      return pages.find(({ id }) => id === at)!.children.reduce((n, key) => n + under(key), 0);
    };
    expect(count(page!)).toBe(7);
    expect(count('page-1')).toBe(7);
    ok(editor, { type: 'setActivePage', id: 'page-1' });
    step(editor, { type: 'combineAsVariants', ids: ['button', button!] });
    expect(exposed(editor, 'ico')).toBe(true);
    step(editor, { type: 'swapInstance', id: 'ico', symbol: 'star' });
    expect(exposed(editor, 'ico')).toBe(true);
    step(editor, { type: 'swapInstance', id: 'ico', symbol: 'chipS' });
    step(editor, { type: 'setInstanceVariant', id: 'ico', values: { Size: 'L' } });
    expect(nodeOf(editor, 'ico')).toMatchObject({ symbol: 'chipL', exposed: true });
  });

  it('goes on detach and with a deleted component, and stays on the instances inside', () => {
    const editor = open();
    step(editor, { type: 'detachInstances', ids: ['btn'] });
    expect(nodeOf(editor, 'btn').type).toBe('frame');
    expect(exposed(editor, 'btn')).toBe(false);
    const icon = childrenOf(editor, 'btn').find((id) => nodeOf(editor, id).type === 'instance')!;
    expect(nodeOf(editor, icon)).toMatchObject({ symbol: 'icon', exposed: true });
    // On the page the same detach leaves none.
    step(editor, { type: 'detachInstances', ids: ['one'] });
    const loose = childrenOf(editor, 'one').find((id) => nodeOf(editor, id).type === 'instance')!;
    expect(exposed(editor, loose)).toBe(false);
    step(editor, remove('icon'));
    for (const id of ['ico', icon, loose]) {
      expect(nodeOf(editor, id).type).toBe('frame');
      expect(exposed(editor, id)).toBe(false);
    }
  });

  it('is on no layer of a fragment without its component, nor on a detached paste', () => {
    const editor = open();
    const alone = fragmentOf(editor, ['ico']);
    const body = JSON.parse(alone.split('\n')[1]!) as Record<'nodes', Record<string, object>>;
    expect(body.nodes.ico).not.toHaveProperty('exposed');
    ok(editor, { type: 'setSelection', ids: ['button'] });
    const [back] = step(editor, paste(alone));
    expect(nodeOf(editor, back!).parent).toBe('button');
    expect(exposed(editor, back!)).toBe(false);
    const target = editorOn(build({}));
    step(target, paste(fragmentOf(editor, ['big'])));
    expect(textOf(target)).not.toContain('exposed');
    expect(textOf(target)).not.toContain('"instance"');
  });

  it('does not count in the match of a pasted instance', () => {
    const editor = open();
    for (const id of ['one', 'big']) {
      const target = editorOn(base());
      const [pasted] = step(target, paste(fragmentOf(editor, [id])));
      expect(nodeOf(target, pasted!).type, id).toBe('instance');
      const [back] = step(editor, paste(fragmentOf(target, [id])));
      expect(nodeOf(editor, back!).type, id).toBe('instance');
    }
  });
});

describe('V171-A07 `preferred` follows its definition', () => {
  it('through a rename, a move and a removal of the property', () => {
    const editor = editorOn(swapping(['b', 'a']));
    step(editor, {
      ...{ type: 'renameComponentProperty', id: 'button', property: 's', name: 'Sign' },
    });
    expect(listOf(editor, 'button')).toEqual(['b', 'a']);
    step(editor, { type: 'moveComponentProperty', id: 'button', property: 's', index: 0 });
    expect(definitions(editor, 'button')[0]).toMatchObject({ id: 's', preferred: ['b', 'a'] });
    step(editor, { type: 'removeComponentProperty', id: 'button', property: 's' });
    expect(textOf(editor)).not.toContain('preferred');
  });

  it('into a set and out of one; the list of the set stays where two properties merge', () => {
    const swap = (id: string, name: string, preferred: string[]) => ({
      ...property(id, name, 'instanceSwap'),
      preferred,
    });
    const with_ = (properties: object[], ref: string) =>
      symbol({ [`i-${ref}`]: instance('a', { propertyRefs: { symbol: ref } }) }, { properties });
    const editor = editorOn(
      docOf({
        a: symbol({}),
        b: symbol({}),
        one: with_([swap('s', 'Icon', ['a'])], 's'),
        two: with_([swap('s', 'Icon', ['b']), swap('u', 'Icon 2', ['b', 'a'])], 'u'),
        // The same ID with another name: it gets a new ID.
        three: with_([swap('u', 'Other', ['b'])], 'u2'),
      }),
    );
    const [set] = step(editor, { type: 'combineAsVariants', ids: ['one', 'two', 'three'] });
    const entries = definitions(editor, set!);
    expect(entries.map(({ name, preferred }) => [name, preferred])).toEqual([
      ['Icon', ['a']],
      ['Icon 2', ['b', 'a']],
      ['Other', ['b']],
    ]);
    step(editor, move(['two'], 'page-1'));
    expect(definitions(editor, 'two')).toEqual([swap('u', 'Icon 2', ['b', 'a'])]);
    expect(definitions(editor, set!)).toHaveLength(3);
  });

  it('loses the components a command removes, and the key with the last', () => {
    const list = ['a', 'gone', 'chips', 'b'];
    const editor = editorOn(swapping(list));
    step(editor, remove('a'));
    expect(listOf(editor, 'button')).toEqual(['gone', 'chips', 'b']);
    step(editor, remove('chips'));
    expect(listOf(editor, 'button')).toEqual(['gone', 'b']);
    const last = editorOn(swapping(['c']));
    step(last, remove('c'));
    expect(listOf(last, 'button')).toBeNull();
    const paged = editorOn(
      docOf(
        {
          button: symbol(
            {},
            { properties: [{ ...property('s', 'I', 'instanceSwap'), preferred: ['far', 'set'] }] },
          ),
        },
        {
          far: symbol({}),
          set: {
            type: 'symbolSet',
            children: { v1: symbol({}, { variant: { Size: 'S' } }) },
          },
        },
      ),
    );
    step(paged, { type: 'removePage', id: 'page-2' });
    expect(listOf(paged, 'button')).toBeNull();
  });

  it('a deleted variant leaves its set, once', () => {
    const editor = editorOn(swapping(['small', 'a']));
    step(editor, remove('small'));
    expect(listOf(editor, 'button')).toEqual(['chips', 'a']);
    const both = editorOn(swapping(['small', 'a', 'chips']));
    step(both, remove('small'));
    expect(listOf(both, 'button')).toEqual(['a', 'chips']);
    const third = { huge: symbol({}, { variant: { Size: 'H' } }) };
    const two = editorOn(swapping(['small', 'a', 'large'], {}, third));
    step(two, remove('small', 'large'));
    expect(listOf(two, 'button')).toEqual(['chips', 'a']);
    // With the set gone too, nothing stands for it.
    const all = editorOn(swapping(['small', 'a', 'large']));
    step(all, remove('small', 'large'));
    expect(listOf(all, 'button')).toEqual(['a']);
  });

  it('a set whose variants left it leaves the first of them, or its new set', () => {
    const editor = editorOn(swapping(['b', 'chips']));
    step(editor, move(['small'], 'page-1'));
    expect(listOf(editor, 'button')).toEqual(['b', 'chips']);
    step(editor, move(['large'], 'page-1'));
    expect(listOf(editor, 'button')).toEqual(['b', 'large']);

    const two = editorOn(swapping(['chips', 'b']));
    step(two, move(['large', 'small'], 'page-1'));
    expect(listOf(two, 'button')).toEqual(['small', 'b']);

    const other = {
      type: 'symbolSet',
      children: { round: symbol({}, { variant: { Size: 'R' } }) },
    };
    const into = editorOn(swapping(['chips', 'b'], { other }));
    step(into, move(['small', 'large'], 'other'));
    expect(listOf(into, 'button')).toEqual(['other', 'b']);
    const once = editorOn(swapping(['chips', 'b', 'other'], { other }));
    step(once, move(['small', 'large'], 'other'));
    expect(listOf(once, 'button')).toEqual(['b', 'other']);
  });

  it('two listed components that become variants stand for one set', () => {
    const editor = editorOn(swapping(['a', 'c', 'b']));
    const [set] = step(editor, { type: 'combineAsVariants', ids: ['a', 'b'] });
    expect(listOf(editor, 'button')).toEqual(['a', 'c', 'b']);
    step(editor, remove('a'));
    expect(listOf(editor, 'button')).toEqual([set, 'c', 'b']);
  });

  it('a duplicate lists the copies of what is copied with it', () => {
    const list = ['a', 'small', 'gone', 'rect', 'chips', 'b'];
    const editor = editorOn(swapping(list));
    const [a, chips, button] = step(editor, {
      type: 'duplicateNodes',
      ids: ['a', 'chips', 'button'],
    });
    const [small] = childrenOf(editor, chips!);
    expect(listOf(editor, button!)).toEqual([a, small, chips, 'b']);
    expect(listOf(editor, 'button')).toEqual(list);
    const [alone] = step(editor, { type: 'duplicateNodes', ids: ['button'] });
    expect(listOf(editor, alone!)).toEqual(['a', 'small', 'chips', 'b']);

    const paged = editorOn(swapping(list));
    const [page] = step(paged, { type: 'duplicatePage', id: 'page-1' });
    const roots = documentOf(paged).pages.find(({ id }) => id === page)!.children;
    const byName = (name: string) => roots.find((id) => nodeOf(paged, id).name === name)!;
    expect(listOf(paged, byName('button'))).toEqual([
      byName('a'),
      childrenOf(paged, byName('chips'))[0],
      byName('chips'),
      byName('b'),
    ]);
    expect(listOf(paged, 'button')).toEqual(list);
  });

  it('a paste keeps what the target has and drops the rest', () => {
    const source = editorOn(swapping(['b', 'a']));
    const text = fragmentOf(source, ['button']);
    const empty = editorOn(build({}));
    const [first] = step(empty, paste(text));
    expect(listOf(empty, first!)).toBeNull();
    const some = editorOn(docOf({ a: symbol({}), b: {} }));
    const [second] = step(some, paste(text));
    expect(listOf(some, second!)).toEqual(['a']);
    const together = editorOn(build({}));
    const [icon, button] = step(together, paste(fragmentOf(source, ['a', 'button'])));
    expect(listOf(together, button!)).toEqual([icon]);
    // Inside a copied frame, whose nodes are not checked again.
    const framed = editorOn(
      docOf({
        a: symbol({}),
        f: {
          type: 'frame',
          children: {
            button: symbol(
              {},
              { properties: [{ ...property('s', 'I', 'instanceSwap'), preferred: ['a'] }] },
            ),
          },
        },
      }),
    );
    const target = editorOn(build({}));
    const [frame] = step(target, paste(fragmentOf(framed, ['f'])));
    expect(listOf(target, childrenOf(target, frame!)[0]!)).toBeNull();
  });

  it.each([false, true])(
    'an old entry never meets the ID of a copy (in a frame: %s)',
    (inFrame) => {
      const button = symbol(
        {},
        {
          properties: [{ ...property('s', 'I', 'instanceSwap'), preferred: ['node-2', 'node-5'] }],
        },
      );
      const children: Record<string, Spec> = { 'node-2': symbol({}), 'node-3': button };
      const source = editorOn(
        docOf({
          ...(inFrame ? { 'node-1': { type: 'frame', children } } : children),
          'node-5': symbol({}),
        }),
      );
      const text = fragmentOf(source, inFrame ? ['node-1'] : ['node-2', 'node-3']);
      // The copy of `node-2` is drawn as `node-5`.
      let count = inFrame ? 3 : 4;
      const target = editorOn(build({}), () => `node-${(count += 1)}`);
      step(target, paste(text));
      expect(nodeOf(target, 'node-5').type).toBe('symbol');
      expect(listOf(target, 'node-6')).toEqual(['node-5']);
    },
  );

  it('a paste in place of a component drops its entry from the copy too', () => {
    const editor = editorOn(swapping(['a', 'b', 'c']));
    ok(editor, { type: 'copy', ids: ['button'] });
    const [made] = step(editor, { type: 'pasteReplace', ids: ['a'] });
    expect(listOf(editor, made!)).toEqual(['b', 'c']);
    expect(listOf(editor, 'button')).toEqual(['b', 'c']);
  });

  it('does not count in the match of a pasted instance, of a component or a variant', () => {
    const more = { one: instance('button'), two: instance('small') };
    const listed = editorOn(swapping(['a', 'b'], more));
    ok(listed, prefer('chips', ['a'], 'v'));
    const bare = editorOn(swapping(undefined, more));
    for (const id of ['one', 'two']) {
      for (const [from, to] of [
        [listed, bare],
        [bare, listed],
      ] as const) {
        const [pasted] = step(to, paste(fragmentOf(from, [id])));
        expect(nodeOf(to, pasted!).type, id).toBe('instance');
      }
    }
  });
});
