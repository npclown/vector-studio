import {
  FORMAT_REVISION,
  overridePath,
  parseDocument,
  parseEnvelope,
  serializeDocument,
  serializeEnvelope,
  splitOverridePath,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeOverride,
  type NodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { expandInstance, type Expansion } from '../../packages/editor-core/src/expansion.js';
import { projectPage } from '../../packages/editor-core/src/projector.js';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import {
  build,
  chain,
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
import { makeAsset } from '../support/v32-images.js';

// V-122 unit U4 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, sections
// 3 to 5, 8 and 9): override keys into nested instances and an override of the component that a
// nested instance shows.

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const solid = (r: number, g: number, b: number) => [
  { paint: { r, g, b, a: 1 }, visible: true, opacity: 1, blendMode: 'normal' as const },
];
const RED = solid(1, 0, 0);
const GREEN = solid(0, 1, 0);
const BLUE = solid(0, 0, 1);
const INK = { r: 0, g: 0, b: 0, a: 1 };
const run = (text: string) => ({ text, family: 'Inter', size: 10, color: INK });
const words = (text: string) => ({ runs: [run(text)] });
const key = (...ids: string[]) => overridePath(ids);

const ICON = key('btn', 'ico');
const DOT = key('btn', 'ico', 'dot');
const LABEL = key('btn', 'label');

/** Icons of two sizes, a button with an icon and a label, a card with a button, three cards. */
const base = (changes: Record<string, Record<string, unknown>> = {}): DocumentV8 => {
  const document = build({
    icon: symbol(
      { dot: { frame: box(2, 2, 10, 10), fills: RED } },
      { frame: box(0, 0, 20, 20), fills: BLUE },
    ),
    star: symbol(
      { dot2: { name: 'dot', frame: box(5, 5, 20, 20), fills: BLUE }, tip: {} },
      { frame: box(40, 0, 30, 30) },
    ),
    button: symbol(
      {
        ico: instance('icon', { frame: box(5, 10, 20, 20) }),
        label: {
          type: 'text',
          frame: box(40, 10, 50, 20),
          fills: undefined,
          stroke: undefined,
          runs: [run('Go')],
          align: 'left',
          letterSpacing: 0,
          lineHeight: 1.2,
          sizing: 'fixed',
        },
      },
      { frame: box(80, 0, 100, 40) },
    ),
    card: symbol(
      { photo: {}, btn: instance('button', { frame: box(10, 50, 100, 40) }) },
      { frame: box(200, 0, 200, 100) },
    ),
    one: instance('card', { frame: box(0, 120, 200, 100) }),
    two: instance('card', { frame: box(0, 240, 200, 100) }),
    big: instance('card', { frame: box(0, 360, 400, 200) }),
  });
  const nodes = { ...document.nodes } as Record<string, NodeV8>;
  for (const [id, change] of Object.entries(changes)) {
    nodes[id] = { ...nodes[id], ...change } as NodeV8;
  }
  // As a load gives it, without the undefined fields.
  return JSON.parse(JSON.stringify({ ...document, nodes })) as DocumentV8;
};
const read = (value: unknown) => {
  const result = parseDocument(JSON.stringify(value));
  return result.ok ? null : { code: result.code, path: result.path };
};
const at = (id: string, field: string, name: string, rest = '') =>
  `/nodes/${id}/${field}/${name}${rest}`;

function expansionOf(document: DocumentV8, id: string): Expansion {
  const result = expandInstance(document, id);
  if (result === null || !result.ok) throw new Error(`no expansion of ${id}`);
  return result.expansion;
}
/** The copy of the layer that `name` names as instance `id` shows it. */
function shown(document: DocumentV8, id: string, name: string): NodeV8 {
  const ids = splitOverridePath(name);
  let expansion = expansionOf(document, id);
  for (const above of ids.slice(0, -1)) expansion = expansion.nested.get(above)!;
  return expansion.nodes.get(ids.at(-1)!)!;
}
const instanceAt = (document: DocumentV8, id: string, name: string) =>
  shown(document, id, name) as InstanceNodeV8;
const heldBy = (editor: Editor, id: string) => nodeOf(editor, id) as InstanceNodeV8;
const set = (id: string, node: string, props: object, more: object = {}): Command => ({
  type: 'setInstanceOverride',
  id,
  node,
  props,
  ...more,
});
/** The text an editor wrote loads again and opens, which also checks every expansion (V122-X3). */
function expectLoads(editor: Editor) {
  const text = textOf(editor);
  const value = JSON.parse(text) as unknown;
  expect(read(value)).toBeNull();
  expect(textOf(editorOn(value))).toBe(text);
}

/** What `root` draws, its scene nodes in order with each ID replaced by its place. */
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

describe('V122-A17 path keys and the component override in a document (V122-K1 to K3)', () => {
  const holding = (overrides: object, textOverrides: object = {}) =>
    base({ one: { overrides, textOverrides } });

  it('comes back byte for byte, U+0000 written as its JSON escape', () => {
    const document = holding(
      { btn: { opacity: 0.5 }, [ICON]: { symbol: 'star' }, [DOT]: { fills: GREEN } },
      { [LABEL]: words('Stop') },
    );
    const text = serializeDocument(document);
    expect(text).toContain('"btn\\u0000ico\\u0000dot"');
    expect(text).not.toContain('\u0000');
    const result = parseDocument(text);
    expect(result.ok && result.document).toEqual(document);
    expect(result.ok && serializeDocument(result.document)).toBe(text);
    const envelope = serializeEnvelope({ document, lastOpenPageId: 'page-1' });
    const opened = parseEnvelope(envelope);
    expect(opened.ok && serializeEnvelope(opened.envelope)).toBe(envelope);
  });

  it('writes the keys in code unit order and `symbol` after the other fields', () => {
    const text = serializeDocument(
      holding({ photo: { opacity: 0.5 }, btn: { symbol: 'icon', visible: false } }),
    );
    expect(text.indexOf('"btn": {')).toBeLessThan(text.indexOf('"photo": {\n          "opacity"'));
    expect(text).toMatch(/"visible": false,\s+"symbol": "icon"/u);
  });

  const ids = (count: number) => key('btn', ...Array.from({ length: count - 1 }, () => 'x'));
  it.each([
    ['an empty last ID', key('btn', '')],
    ['an empty first ID', key('', 'btn')],
    ['17 IDs', ids(17)],
  ])('refuses a key with %s in both maps', (_name, name) => {
    const code = 'document.invalid-field';
    expect(read(holding({ [name]: { opacity: 0.5 } }))).toEqual({
      code,
      path: at('one', 'overrides', name),
    });
    expect(read(holding({}, { [name]: words('a') }))).toEqual({
      code,
      path: at('one', 'textOverrides', name),
    });
  });

  it("keeps a key that names nothing or a field that does not fit, but checks the field's value", () => {
    const lenient = holding(
      {
        [ids(16)]: { opacity: 0.5 },
        [key('gone', 'x')]: { visible: false },
        [LABEL]: { fills: RED },
      },
      { [DOT]: words('a') },
    );
    expect(read(lenient)).toBeNull();
    expect(drawn(lenient, 'one')).toEqual(drawn(base(), 'one'));
    expect(read(holding({ [DOT]: { opacity: 2 } }))).toEqual({
      code: 'document.invalid-field',
      path: at('one', 'overrides', DOT, '/opacity'),
    });
  });

  it('checks `symbol`: a component of the document, and on a one-ID key an instance layer', () => {
    for (const name of ['btn', ICON, key('gone', 'x')]) {
      expect(read(holding({ [name]: { symbol: 'zz' } })), name).toEqual({
        code: 'document.dangling-reference',
        path: at('one', 'overrides', name, '/symbol'),
      });
      expect(read(holding({ [name]: { symbol: 'photo' } })), name).toEqual({
        code: 'document.invalid-symbol',
        path: at('one', 'overrides', name, '/symbol'),
      });
    }
    for (const name of ['photo', 'card']) {
      expect(read(holding({ [name]: { symbol: 'icon' } })), name).toEqual({
        code: 'document.invalid-field',
        path: at('one', 'overrides', name, '/symbol'),
      });
    }
  });

  it('refuses a cycle that a component override closes (V122-S2)', () => {
    for (const name of ['ico', key('ico', 'dot')]) {
      expect(read(base({ button: {}, btn: {}, ico: {} }))).toBeNull();
      const cyclic = base({ btn: { overrides: { [name]: { symbol: 'card' } } } });
      expect(read(cyclic), name).toEqual({
        code: 'document.symbol-cycle',
        path: at('btn', 'overrides', name, '/symbol'),
      });
    }
  });

  describe('the format revision "nested override" (V121-F4)', () => {
    const rule = REVISION_RULES.find((entry) => entry.item === 'V-122 nested override')!;

    it('is written with a path key in either map or a component override, not without one', () => {
      expect(rule.revision).toBe(3);
      expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
      for (const document of [
        holding({ [DOT]: { opacity: 0.5 } }),
        holding({}, { [LABEL]: words('a') }),
        holding({ btn: { symbol: 'icon' } }),
      ]) {
        expect(requiredRevision(document)).toBe(rule.revision);
        expect(serializeDocument(document)).toContain('"formatRevision": 3');
        expect(rule.uses({ ...document, pages: [] })).toBe(true);
      }
      const plain = holding({ btn: { opacity: 0.5 } });
      expect(rule.uses(plain)).toBe(false);
      expect(requiredRevision(plain)).toBe(2);
    });

    it('is newer to a build of the revision before', () => {
      const text = serializeDocument(holding({ btn: { symbol: 'icon' } }));
      expect(parseDocumentAt(text, rule.revision - 1)).toMatchObject({
        code: 'document.newer-version',
        path: '/formatRevision',
      });
    });
  });
});

describe('V122-A18 effective values (V122-X2)', () => {
  it('shows a fill, a text and a component from the card instance, in that card only', () => {
    const document = base({
      one: {
        overrides: { [DOT]: { fills: GREEN } },
        textOverrides: { [LABEL]: words('Stop') },
      },
      two: { overrides: { [ICON]: { symbol: 'star' } } },
    });
    expect(shown(document, 'one', DOT)).toMatchObject({ fills: GREEN });
    expect(shown(document, 'one', LABEL)).toMatchObject({ runs: [run('Stop')] });
    expect(shown(document, 'big', DOT)).toMatchObject({ fills: RED });
    expect(shown(document, 'two', LABEL)).toMatchObject({ runs: [run('Go')] });
    const swapped = expansionOf(document, 'two').nested.get('btn')!.nested.get('ico')!;
    expect([...swapped.nodes.keys()]).toEqual(['dot2', 'tip']);
  });

  it('the outermost holder wins per field, the other fields of an inner override apply', () => {
    const inner = {
      btn: {
        overrides: { [key('ico', 'dot')]: { fills: GREEN, opacity: 0.5 } },
        textOverrides: { label: words('Inner') },
      },
      ico: { overrides: { dot: { visible: false, opacity: 0.25 } } },
    };
    const document = base({
      ...inner,
      one: { overrides: { [DOT]: { fills: BLUE } }, textOverrides: { [LABEL]: words('Outer') } },
    });
    expect(read(document)).toBeNull();
    expect(shown(document, 'one', DOT)).toMatchObject({
      fills: BLUE,
      opacity: 0.5,
      visible: false,
    });
    expect(shown(document, 'one', LABEL)).toMatchObject({ runs: [run('Outer')] });
    expect(shown(document, 'two', DOT)).toMatchObject({ fills: GREEN, opacity: 0.5 });
    expect(shown(document, 'two', LABEL)).toMatchObject({ runs: [run('Inner')] });
  });

  it('the component of the outermost holder shows', () => {
    const document = base({
      btn: { overrides: { ico: { symbol: 'star' } } },
      one: { overrides: { [ICON]: { symbol: 'icon' } } },
    });
    expect(instanceAt(document, 'one', ICON).symbol).toBe('icon');
    expect(instanceAt(document, 'two', ICON).symbol).toBe('star');
  });

  it('an unresized swapped icon takes the new size before the scale, a resized one keeps its box', () => {
    const over = { overrides: { [ICON]: { symbol: 'star' } } };
    const document = base({ one: over, big: over });
    expect(shown(document, 'one', ICON).frame).toEqual(box(5, 10, 30, 30));
    expect(shown(document, 'big', ICON).frame).toEqual(box(10, 20, 60, 60));
    const resized = base({ one: over, ico: { frame: box(5, 10, 24, 20) } });
    expect(shown(resized, 'one', ICON).frame).toEqual(box(5, 10, 24, 20));
  });

  // The page instance is one level below the page; the swapped content brings the rest.
  const deepDocument = (levels: number, top: Record<string, Record<string, unknown>> = {}) =>
    build({
      icon: symbol({ dot: {} }),
      deep: symbol(chain('g', levels, { leaf: {} })),
      holder: symbol({ slot: instance('icon') }),
      page: instance('holder'),
      ...top,
    });
  const swap = set('page', 'slot', { symbol: 'deep' });
  /** The deepest `deep` whose swap into `page` is taken. */
  const fits = (() => {
    let low = 200;
    let high = 256;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (editorOn(deepDocument(middle)).execute(swap).ok) low = middle;
      else high = middle;
    }
    return low;
  })();

  it('a swap that only the override makes too deep is refused', () => {
    // Page, `page`, `slot`, the groups and the leaf: 256 levels at most, as for stored depth.
    fails(editorOn(deepDocument(fits + 1)), swap, 'editor.invalid-expansion', '/nodes/page');
    const editor = editorOn(deepDocument(fits));
    ok(editor, swap);
    expectLoads(editor);
    // The same tree with the reference stored has the same limit (V122-S3).
    const stored = (levels: number) => {
      const document = deepDocument(levels);
      return {
        ...document,
        nodes: { ...document.nodes, slot: { ...document.nodes.slot, symbol: 'deep' } },
      };
    };
    expect(read(stored(fits))).toBeNull();
    expect(read(stored(fits + 1))).not.toBeNull();
  });

  it('moving a card that just fits one level down is refused', () => {
    const editor = editorOn(
      deepDocument(fits, { f: { type: 'frame', children: {}, frame: box(0, 0, 50, 50) } }),
    );
    ok(editor, swap);
    const move: Command = { type: 'moveNodes', ids: ['page'], parent: 'f', index: 0 };
    fails(editor, move, 'editor.invalid-expansion', '/nodes/page');
  });

  it('one more clipping frame around the parent of a swapped card is refused', () => {
    const clips = (
      name: string,
      levels: number,
      inner: Record<string, Record<string, unknown>>,
    ) => {
      let held = inner;
      for (let n = levels; n > 0; n -= 1) {
        held = { [`${name}${n}`]: { type: 'frame', clipContent: true, children: held } };
      }
      return held;
    };
    const document = (levels: number) =>
      build({
        icon: symbol({ dot: {} }),
        deep: symbol(clips('c', levels, { leaf: {} })),
        holder: symbol({ slot: instance('icon') }),
        parent: { type: 'group', children: { page: instance('holder') } },
        f: { type: 'frame', clipContent: true, children: { r: {} }, frame: box(0, 0, 50, 50) },
      });
    let most = 0;
    while (editorOn(document(most + 1)).execute(swap).ok) most += 1;
    expect(most).toBeGreaterThan(20);
    expect(most).toBeLessThan(33);
    const editor = editorOn(document(most));
    ok(editor, swap);
    expectLoads(editor);
    const move = { type: 'moveNodes', ids: ['parent'], parent: 'f', index: 0 } as Command;
    fails(editor, move, 'editor.invalid-expansion', '/nodes/page');
  });

  it('a lower opacity on the group around a swapped card that just fits is refused', () => {
    const loads = (value: DocumentV8) => {
      try {
        return editorOn(value) !== null;
      } catch {
        return false;
      }
    };
    const isolated = (levels: number, inner: Record<string, Record<string, unknown>>) => {
      let held = inner;
      for (let n = levels; n > 0; n -= 1) {
        held = { [`o${n}`]: { type: 'group', opacity: 0.5, children: { ...held, [`s${n}`]: {} } } };
      }
      return held;
    };
    const document = (levels: number) =>
      build({
        icon: symbol({ dot: {} }),
        deep: symbol(isolated(levels, { leaf: {} })),
        holder: symbol({ slot: instance('icon') }),
        parent: { type: 'group', children: { page: instance('holder'), other: {} } },
      });
    // The component alone is at the limit, so only the group's own layer is too much.
    let most = 1;
    while (loads(document(most + 1))) most += 1;
    expect(most).toBeGreaterThan(20);
    const editor = editorOn(document(most));
    ok(editor, swap);
    expectLoads(editor);
    const fade: Command = { type: 'setNodeProps', id: 'parent', props: { opacity: 0.5 } };
    fails(editor, fade, 'editor.invalid-expansion', '/nodes/page');
  });
});

describe('V122-A19 commands with a path key (V122-K4)', () => {
  it('writes a fill and a text of one card as one step each', () => {
    const editor = editorOn(base());
    oneStep(editor, set('one', DOT, { fills: GREEN }));
    oneStep(editor, { type: 'setInstanceText', id: 'one', node: LABEL, runs: [run('Stop')] });
    expect(heldBy(editor, 'one')).toMatchObject({
      overrides: { [DOT]: { fills: GREEN } },
      textOverrides: { [LABEL]: words('Stop') },
    });
    expectLoads(editor);
    oneStep(editor, { type: 'clearInstanceText', id: 'one', node: LABEL });
    expect(heldBy(editor, 'one').textOverrides).toEqual({});
  });

  it('answers its codes in order', () => {
    const editor = editorOn(base());
    const path = at('one', 'overrides', ICON, '/symbol');
    for (const name of [
      key('btn', 'zz'),
      key('photo', 'dot'),
      key('btn', 'dot'),
      key('btn', ''),
      key(...Array.from({ length: 17 }, () => 'btn')),
    ]) {
      fails(editor, set('one', name, { opacity: 2 }), 'editor.invalid-override', '/node');
      const reset: Command = { type: 'resetInstanceOverrides', id: 'one', node: name };
      fails(editor, reset, 'editor.invalid-override', '/node');
    }
    for (const node of [DOT, key('btn', 'zz')]) {
      const text = { id: 'one', node };
      const written: Command = { type: 'setInstanceText', ...text, runs: [] };
      fails(editor, written, 'editor.not-a-text-node', '/node');
      fails(editor, { type: 'clearInstanceText', ...text }, 'editor.not-a-text-node', '/node');
    }
    const invalid = 'document.invalid-field';
    const field = (name: string, rest: string) => at('one', 'overrides', name, rest);
    fails(editor, set('one', DOT, { opacity: 2 }), invalid, field(DOT, '/opacity'));
    fails(editor, set('one', LABEL, { fills: RED }), invalid, field(LABEL, '/fills'));
    fails(editor, set('one', DOT, { symbol: 'star' }), invalid, field(DOT, '/symbol'));
    const icon = key('btn', 'ico', 'icon');
    fails(editor, set('one', icon, { opacity: 0.5 }), invalid, field(icon, '/opacity'));
    fails(editor, set('one', ICON, { symbol: 1 }), invalid, path);
    fails(editor, set('one', ICON, { symbol: 'zz' }), 'document.dangling-reference', path);
    fails(editor, set('one', ICON, { symbol: 'photo' }), 'document.invalid-symbol', path);
    // S2 on an instance inside a component.
    const cycle = 'editor.symbol-cycle';
    fails(editor, set('btn', 'ico', { symbol: 'card' }), cycle, '/props/symbol');
    fails(
      editor,
      set('btn', key('ico', 'dot'), { symbol: 'card' }),
      invalid,
      at('btn', 'overrides', key('ico', 'dot'), '/symbol'),
    );
    // A button in the icon's place of one button ends there, so it is no cycle.
    ok(editor, set('btn', 'ico', { symbol: 'button' }));
  });

  it('a set stands for its default variant', () => {
    const editor = editorOn(base());
    const [made] = ok(editor, { type: 'combineAsVariants', ids: ['icon', 'star'] });
    ok(editor, set('one', ICON, { symbol: made! }));
    expect(heldBy(editor, 'one').overrides).toBeUndefined();
    ok(editor, set('btn', 'ico', { symbol: 'star' }));
    ok(editor, set('one', ICON, { symbol: made! }));
    expect(heldBy(editor, 'one').overrides).toEqual({ [ICON]: { symbol: 'icon' } });
  });

  it('a value the layer has without the field removes it, over an inner override too', () => {
    const editor = editorOn(
      base({ btn: { overrides: { [key('ico', 'dot')]: { fills: GREEN } } } }),
    );
    ok(editor, set('one', DOT, { fills: BLUE, opacity: 0.5 }));
    ok(editor, set('one', DOT, { fills: RED }));
    expect(heldBy(editor, 'one').overrides).toEqual({ [DOT]: { fills: RED, opacity: 0.5 } });
    ok(editor, set('one', DOT, { fills: GREEN }));
    ok(editor, set('one', DOT, { opacity: 1 }));
    expect(heldBy(editor, 'one').overrides).toBeUndefined();
    ok(editor, { type: 'setInstanceText', id: 'one', node: LABEL, runs: [run('Stop')] });
    ok(editor, { type: 'setInstanceText', id: 'one', node: LABEL, runs: [run('Go')] });
    expect(heldBy(editor, 'one').textOverrides).toEqual({});
  });

  it('a reset of a nested instance removes the keys below it, of another layer only its own', () => {
    const overrides = {
      photo: { opacity: 0.5 },
      btn: { opacity: 0.5 },
      [ICON]: { symbol: 'star' },
      [key('btn', 'ico', 'dot2')]: { fills: GREEN },
    };
    const start = base({ one: { overrides, textOverrides: { [LABEL]: words('Stop') } } });
    const reset = (node: string) => {
      const editor = editorOn(start);
      oneStep(editor, { type: 'resetInstanceOverrides', id: 'one', node });
      const { overrides: left = {}, textOverrides } = heldBy(editor, 'one');
      return [Object.keys(left), Object.keys(textOverrides)];
    };
    expect(reset('btn')).toEqual([['photo'], []]);
    expect(reset(ICON)).toEqual([['btn', 'photo'], [LABEL]]);
    expect(reset(key('btn', 'ico', 'dot2'))).toEqual([['btn', ICON, 'photo'], [LABEL]]);
    expect(reset('photo')).toEqual([['btn', ICON, key('btn', 'ico', 'dot2')], [LABEL]]);
  });

  it('a changed component moves the keys below it by layer path and drops the rest', () => {
    const editor = editorOn(base());
    ok(editor, set('one', DOT, { fills: GREEN }));
    ok(editor, set('one', ICON, { symbol: 'star' }));
    const DOT2 = key('btn', 'ico', 'dot2');
    expect(heldBy(editor, 'one').overrides).toEqual({
      [ICON]: { symbol: 'star' },
      [DOT2]: { fills: GREEN },
    });
    ok(editor, set('one', key('btn', 'ico', 'tip'), { opacity: 0.5 }));
    // Back to the icon's own component: `tip` has no place there.
    oneStep(editor, set('one', ICON, { symbol: 'icon' }));
    expect(heldBy(editor, 'one').overrides).toEqual({ [DOT]: { fills: GREEN } });
    expectLoads(editor);
  });

  it('a variant switch and a swap of the card keep the keys of a button that maps to a button', () => {
    const like = (id: string, held: Record<string, Record<string, unknown>>) =>
      ({ [id]: symbol(held, { frame: box(500, 0, 200, 100) }) }) as Record<
        string,
        Record<string, unknown>
      >;
    const start = base({
      one: {
        overrides: { [DOT]: { fills: GREEN }, [ICON]: { symbol: 'star' } },
        textOverrides: { [LABEL]: words('Stop') },
      },
    });
    // `dot` names nothing while the star shows, so only the card's own components matter here.
    delete (start.nodes.one as unknown as { overrides: Record<string, unknown> }).overrides[DOT];
    const more = build({
      ...like('same', { b2: { ...instance('button'), name: 'btn', frame: box(0, 0, 100, 40) } }),
      ...like('other', { b3: { ...instance('icon'), name: 'btn', frame: box(0, 0, 20, 20) } }),
    });
    const document = {
      ...start,
      pages: [{ ...start.pages[0]!, children: [...start.pages[0]!.children, 'same', 'other'] }],
      nodes: { ...start.nodes, ...more.nodes },
    };
    const editor = editorOn(document);
    oneStep(editor, { type: 'swapInstance', id: 'one', symbol: 'same' });
    expect(heldBy(editor, 'one')).toMatchObject({
      overrides: { [key('b2', 'ico')]: { symbol: 'star' } },
      textOverrides: { [key('b2', 'label')]: words('Stop') },
    });
    oneStep(editor, { type: 'swapInstance', id: 'one', symbol: 'other' });
    expect(heldBy(editor, 'one').overrides).toBeUndefined();
    expect(heldBy(editor, 'one').textOverrides).toEqual({});

    const variants = editorOn(document);
    ok(variants, { type: 'combineAsVariants', ids: ['card', 'same'] });
    const [name] = Object.keys((nodeOf(variants, 'same') as { variant?: object }).variant!);
    const value = (nodeOf(variants, 'same') as { variant?: Record<string, string> }).variant![
      name!
    ]!;
    oneStep(variants, { type: 'setInstanceVariant', id: 'one', values: { [name!]: value } });
    expect(heldBy(variants, 'one')).toMatchObject({
      symbol: 'same',
      overrides: { [key('b2', 'ico')]: { symbol: 'star' } },
      textOverrides: { [key('b2', 'label')]: words('Stop') },
    });
  });

  it('a deleted nested instance takes its path keys along (V122-Q3)', () => {
    const editor = editorOn(base());
    ok(editor, set('one', DOT, { fills: GREEN }));
    ok(editor, set('one', 'photo', { opacity: 0.5 }));
    oneStep(editor, { type: 'deleteNodes', ids: ['btn'] });
    expect(heldBy(editor, 'one').overrides).toEqual({ photo: { opacity: 0.5 } });
    // A layer below that goes leaves its key, which then names nothing (V122-K3).
    const deeper = editorOn(base());
    ok(deeper, set('one', DOT, { fills: GREEN }));
    ok(deeper, { type: 'deleteNodes', ids: ['dot'] });
    expect(heldBy(deeper, 'one').overrides).toEqual({ [DOT]: { fills: GREEN } });
    expectLoads(deeper);
  });
});

describe('V122-S4 the caps count what a path key shows', () => {
  it('counts the scene nodes that the instance projects', () => {
    const plain = editorOn(base());
    // A text draws nothing without a text layout.
    ok(plain, { type: 'deleteNodes', ids: ['label'] });
    const before = projectPage(documentOf(plain), 'page-1', () => null).nodes.size;
    const size = (editor: Editor) =>
      internalsOf(editor).expansions.count(documentOf(editor), 'card', heldBy(editor, 'one'));
    const added = size(plain);
    ok(plain, set('one', ICON, { symbol: 'button' }));
    const after = projectPage(documentOf(plain), 'page-1', () => null).nodes.size;
    expect(size(plain) - added).toBe(after - before);
    expect(after).toBeGreaterThan(before);
  });

  it('refuses a swap by path key that passes them', () => {
    // Each `d` holds the one before twice: `d11` is more than 2,048 instances.
    const doubling = Object.fromEntries(
      Array.from({ length: 11 }, (_, n) => {
        const inner = n === 0 ? 'icon' : `d${n}`;
        return [
          `d${n + 1}`,
          symbol({ [`l${n}`]: instance(inner), [`r${n}`]: instance(inner) }),
        ] as const;
      }),
    );
    const editor = editorOn(
      build({
        icon: symbol({ dot: {} }),
        ...doubling,
        button: symbol({ ico: instance('icon') }),
        card: symbol({ btn: instance('button') }),
        ...Object.fromEntries(Array.from({ length: 30 }, (_, n) => [`c${n}`, instance('card')])),
      }),
    );
    let refused: string | null = null;
    for (let n = 0; n < 30 && refused === null; n += 1) {
      const command = set(`c${n}`, ICON, { symbol: 'd11' });
      const before = documentOf(editor);
      const result = editor.execute(command);
      if (result.ok) continue;
      refused = result.code;
      expect(documentOf(editor)).toBe(before);
      expect(n).toBeGreaterThan(0);
    }
    expect(refused).toBe('editor.expansion-limit');
    expectLoads(editor);
  });
});

describe('V122-A20 folding, images, deletion and copies (V122-K5, K6, C4, C5)', () => {
  const overridden = () =>
    base({
      one: {
        overrides: {
          [ICON]: { symbol: 'star' },
          [key('btn', 'ico', 'dot2')]: { fills: GREEN },
          [LABEL]: { opacity: 0.5 },
        },
        textOverrides: { [LABEL]: words('Stop') },
      },
      btn: { overrides: { label: { opacity: 0.25, visible: false } } },
    });
  const FOLDED: { overrides: Record<string, NodeOverride>; textOverrides: object } = {
    overrides: {
      ico: { symbol: 'star' },
      [key('ico', 'dot2')]: { fills: GREEN },
      label: { opacity: 0.5, visible: false },
    },
    textOverrides: { label: words('Stop') },
  };

  it.each(['one', 'big'])('a detached %s keeps its look in its button instance', (id) => {
    const document = overridden();
    const nodes = document.nodes as Record<string, NodeV8>;
    const { overrides, textOverrides } = nodes.one as InstanceNodeV8;
    nodes.big = { ...nodes.big, overrides, textOverrides } as NodeV8;
    const editor = editorOn(document);
    const before = drawn(documentOf(editor), id);
    oneStep(editor, { type: 'detachInstances', ids: [id] });
    const button = (nodeOf(editor, id) as unknown as { children: string[] }).children[1]!;
    expect(nodeOf(editor, button)).toMatchObject({ type: 'instance', symbol: 'button', ...FOLDED });
    expect(drawn(documentOf(editor), id)).toEqual(before);
    expectLoads(editor);
  });

  it('a detach drops a folded field that does not fit its layer', () => {
    const document = base({
      one: {
        overrides: { [LABEL]: { fills: RED, opacity: 0.5 }, [key('btn', 'zz')]: { opacity: 0.5 } },
      },
    });
    const editor = editorOn(document);
    ok(editor, { type: 'detachInstances', ids: ['one'] });
    const button = (nodeOf(editor, 'one') as unknown as { children: string[] }).children[1]!;
    expect(heldBy(editor, button).overrides).toEqual({ label: { opacity: 0.5 } });
    expectLoads(editor);
  });

  const copied = (editor: Editor, ids: string[]) => {
    ok(editor, { type: 'copy', ids });
    return editor.query({ type: 'clipboard' })!;
  };

  it('a paste into a document without the components draws the same, as plain frames', () => {
    const editor = editorOn(overridden());
    const fragment = copied(editor, ['one']);
    const target = editorOn(build({}));
    const [pasted] = ok(target, { type: 'paste', text: fragment });
    expect(Object.values(documentOf(target).nodes).map((node) => node.type)).not.toContain(
      'instance',
    );
    expect(drawn(documentOf(target), pasted!)).toEqual(drawn(documentOf(editor), 'one'));
    expectLoads(target);
  });

  it('a paste that links the card keeps every key', () => {
    const document = overridden();
    const editor = editorOn(document);
    const [pasted] = ok(editor, { type: 'paste', text: copied(editor, ['one']) });
    const { overrides, textOverrides } = document.nodes.one as InstanceNodeV8;
    expect(nodeOf(editor, pasted!)).toMatchObject({ symbol: 'card', overrides, textOverrides });
  });

  it('a paste drops a component override whose component is not in the target', () => {
    const editor = editorOn(overridden());
    const fragment = copied(editor, ['one']);
    // The same document, but its star is another one.
    const target = editorOn(
      base({
        btn: { overrides: { label: { opacity: 0.25, visible: false } } },
        tip: { opacity: 0.5 },
      }),
    );
    const [pasted] = ok(target, { type: 'paste', text: fragment });
    expect(nodeOf(target, pasted!)).toMatchObject({
      type: 'instance',
      symbol: 'card',
      overrides: { [DOT]: { fills: GREEN }, [LABEL]: { opacity: 0.5 } },
      textOverrides: { [LABEL]: words('Stop') },
    });
    expect(heldBy(target, pasted!).overrides).not.toHaveProperty([ICON]);
    expectLoads(target);
  });

  it.each([['duplicateNodes'], ['paste']])(
    '%s renames every ID whose component is copied along',
    (type) => {
      const document = overridden();
      const editor = editorOn(document);
      const ids = ['icon', 'star', 'button', 'card', 'one'];
      if (type === 'paste') copied(editor, ids);
      const before = drawn(documentOf(editor), 'one');
      ok(editor, (type === 'paste' ? { type } : { type, ids }) as Command);
      const nodes = Object.values(documentOf(editor).nodes);
      const copy = (name: string) =>
        nodes.find((node) => node.name === name && !Object.hasOwn(document.nodes, node.id))!.id;
      const own = nodes.find(
        (node) => node.type === 'instance' && node.symbol === copy('card'),
      ) as InstanceNodeV8;
      const dots = nodes.filter((node) => node.name === 'dot' && node.parent === copy('star'));
      expect(own.overrides).toEqual({
        [key(copy('btn'), copy('ico'))]: { symbol: copy('star') },
        [key(copy('btn'), copy('ico'), dots[0]!.id)]: { fills: GREEN },
        [key(copy('btn'), copy('label'))]: { opacity: 0.5 },
      });
      expect(own.textOverrides).toEqual({ [key(copy('btn'), copy('label'))]: words('Stop') });
      expect(drawn(documentOf(editor), own.id)).toEqual(before);
      expectLoads(editor);
    },
  );

  describe('a component is copied with the card, but not the component around it', () => {
    const OVER = { [DOT]: { fills: GREEN }, [LABEL]: { opacity: 0.5 } };
    const copies: [string, (editor: Editor, ids: string[]) => readonly string[]][] = [
      ['duplicateNodes', (editor, ids) => ok(editor, { type: 'duplicateNodes', ids })],
      ['paste', (editor, ids) => ok(editor, { type: 'paste', text: copied(editor, ids) })],
    ];

    it.each(copies)('%s keeps the keys, since the copy shows the original', (_name, copy) => {
      for (const ids of [
        ['button', 'one'],
        ['icon', 'one'],
        ['icon', 'button', 'one'],
      ]) {
        const document = base({ one: { overrides: OVER } });
        const editor = editorOn(document);
        const own = copy(editor, ids).at(-1)!;
        expect(nodeOf(editor, own), ids.join()).toMatchObject({ symbol: 'card', overrides: OVER });
        expect(drawn(documentOf(editor), own)).toEqual(drawn(document, 'one'));
        expectLoads(editor);
      }
    });

    it.each(copies)('%s renames down to the first instance that is not copied', (_name, copy) => {
      // The card component and the icon are copied, the button between them is not.
      const document = base({ one: { overrides: OVER } });
      const editor = editorOn(document);
      const own = heldBy(editor, copy(editor, ['icon', 'card', 'one']).at(-1)!);
      const btn = Object.values(documentOf(editor).nodes).find(
        (node) => node.name === 'btn' && node.parent === own.symbol,
      )!;
      expect(btn.id).not.toBe('btn');
      expect(own.overrides).toEqual({
        [key(btn.id, 'ico', 'dot')]: { fills: GREEN },
        [key(btn.id, 'label')]: { opacity: 0.5 },
      });
      expect(drawn(documentOf(editor), own.id)).toEqual(drawn(document, 'one'));
    });

    it.each(copies)(
      '%s renames below a component that the card itself swapped in',
      (_name, copy) => {
        const DOT2 = key('btn', 'ico', 'dot2');
        const overrides = { [ICON]: { symbol: 'star' }, [DOT2]: { fills: GREEN } };
        const document = base({ one: { overrides } });
        const editor = editorOn(document);
        const own = heldBy(editor, copy(editor, ['star', 'one']).at(-1)!);
        const star = own.overrides![ICON]!.symbol!;
        expect(star).not.toBe('star');
        const dot = Object.values(documentOf(editor).nodes).find((node) => node.parent === star)!;
        expect(own.overrides).toEqual({
          [ICON]: { symbol: star },
          [key('btn', 'ico', dot.id)]: { fills: GREEN },
        });
        expect(drawn(documentOf(editor), own.id)).toEqual(drawn(document, 'one'));
        // The same swap stored inside the uncopied card stays on the original star.
        const inner = base({
          btn: { overrides: { ico: { symbol: 'star' } } },
          one: { overrides: { [DOT2]: { fills: GREEN } } },
        });
        const other = editorOn(inner);
        const kept = heldBy(other, copy(other, ['star', 'one']).at(-1)!);
        expect(kept.overrides).toEqual({ [DOT2]: { fills: GREEN } });
      },
    );

    it.each(copies)('%s follows a swap that is stored two levels above', (_name, copy) => {
      // The card and the star are copied, the button between them is not; the card's `btn` swaps.
      const document = base({
        btn: { overrides: { ico: { symbol: 'star' } } },
        one: { overrides: { [key('btn', 'ico', 'dot2')]: { fills: GREEN } } },
      });
      const editor = editorOn(document);
      const own = heldBy(editor, copy(editor, ['star', 'card', 'one']).at(-1)!);
      const all = Object.values(documentOf(editor).nodes);
      const btn = all.find((node) => node.name === 'btn' && node.parent === own.symbol)!;
      const star = (btn as InstanceNodeV8).overrides!.ico!.symbol!;
      expect(star).not.toBe('star');
      const dot = all.find((node) => node.parent === star)!;
      expect(own.overrides).toEqual({ [key(btn.id, 'ico', dot.id)]: { fills: GREEN } });
      expect(drawn(documentOf(editor), own.id)).toEqual(drawn(document, 'one'));
    });

    it('duplicatePage keeps the look of a card whose component is on another page', () => {
      const all = base({ one: { overrides: OVER } });
      const [page] = all.pages;
      const nodes = { ...all.nodes, card: { ...all.nodes.card!, parent: 'page-2' } };
      const document = {
        ...all,
        pages: [
          { ...page!, children: page!.children.filter((id) => id !== 'card') },
          { id: 'page-2', name: 'Page 2', children: ['card'] },
        ],
        nodes,
      } as DocumentV8;
      const editor = editorOn(document);
      ok(editor, { type: 'duplicatePage', id: 'page-1' });
      const copy = Object.values(documentOf(editor).nodes).find(
        (node) => node.name === 'one' && node.id !== 'one',
      )!;
      expect(copy).toMatchObject({ symbol: 'card', overrides: OVER });
      expectLoads(editor);
    });
  });

  it('keeps the keys when a loose layer of an uncopied component is copied beside the card', () => {
    const document = overridden();
    const editor = editorOn(document);
    const created = ok(editor, { type: 'paste', text: copied(editor, ['label', 'one']) });
    const card = created.map((id) => nodeOf(editor, id)).find((node) => node.type === 'instance');
    const { overrides, textOverrides } = document.nodes.one as InstanceNodeV8;
    expect(card).toMatchObject({ symbol: 'card', overrides, textOverrides });
  });

  it('a copied card carries the component its override shows, and a fragment without it is refused', () => {
    const editor = editorOn(overridden());
    const fragment = copied(editor, ['one']);
    const [marker, ...rest] = fragment.split('\n');
    const body = JSON.parse(rest.join('\n')) as {
      sources: string[];
      nodes: Record<string, { overrides: Record<string, NodeOverride> }>;
    };
    expect([...body.sources].sort()).toEqual(['button', 'card', 'icon', 'star']);
    const refused = (symbolId: string, code: string) => {
      const changed = structuredClone(body);
      changed.nodes.one!.overrides[ICON] = { symbol: symbolId };
      const { computed } = internalsOf(editor).expansions;
      fails(
        editor,
        { type: 'paste', text: `${marker!}\n${JSON.stringify(changed)}` },
        code,
        at('one', 'overrides', ICON, '/symbol'),
      );
      expect(internalsOf(editor).expansions.computed).toBe(computed);
    };
    refused('gone', 'editor.invalid-clipboard');
    refused('dot', 'editor.invalid-clipboard');
  });

  it('deleting a component removes the overrides that show it, in one step', () => {
    const editor = editorOn(overridden());
    oneStep(editor, { type: 'deleteNodes', ids: ['star'] });
    // The layer returns to its own icon, with the fill that sat on the star's dot (V122-K4).
    expect(heldBy(editor, 'one').overrides).toEqual({
      [DOT]: { fills: GREEN },
      [LABEL]: { opacity: 0.5 },
    });
    expectLoads(editor);
  });

  it('deleting two components at once leaves no folded reference to either', () => {
    const editor = editorOn(overridden());
    oneStep(editor, { type: 'deleteNodes', ids: ['card', 'star'] });
    expect(textOf(editor)).not.toContain('"star"');
    const button = (nodeOf(editor, 'one') as unknown as { children: string[] }).children[1]!;
    expect(nodeOf(editor, button)).toMatchObject({
      type: 'instance',
      symbol: 'button',
      overrides: { [key('ico', 'dot')]: { fills: GREEN } },
    });
    expectLoads(editor);

    // The removed component became the nested instance's own through a swap: detached in turn.
    const swapped = editorOn(base());
    ok(swapped, set('one', 'btn', { symbol: 'star' }));
    oneStep(swapped, { type: 'deleteNodes', ids: ['card', 'star'] });
    const inner = (nodeOf(swapped, 'one') as unknown as { children: string[] }).children[1]!;
    expect(nodeOf(swapped, inner)).toMatchObject({ type: 'frame' });
    expect(textOf(swapped)).not.toContain('"star"');
    expectLoads(swapped);
  });

  it('an image named only under a path key is kept, and restored with `assets`', () => {
    const asset = makeAsset(1, 64, 32);
    const fills = [
      {
        paint: { kind: 'image', image: asset.key, scaleMode: 'fill', scale: 1 },
        visible: true,
        opacity: 1,
        blendMode: 'normal',
      },
    ];
    const editor = editorOn(base());
    fails(
      editor,
      set('one', DOT, { fills }),
      'editor.image-invalid',
      at('one', 'overrides', DOT, '/fills/0/paint/image'),
    );
    oneStep(editor, set('one', DOT, { fills }, { assets: [asset] }));
    expect(Object.keys(documentOf(editor).images ?? {})).toEqual([asset.key]);
    ok(editor, { type: 'deleteNodes', ids: ['two'] });
    expect(Object.keys(documentOf(editor).images ?? {})).toEqual([asset.key]);
    expectLoads(editor);
    ok(editor, { type: 'resetInstanceOverrides', id: 'one' });
    expect(documentOf(editor).images ?? {}).toEqual({});
  });
});
