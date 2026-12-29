import { overridePath, type DocumentV8, type NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, DocumentCommand } from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import {
  buildExportScene,
  exportSceneToSvg,
  type ExportSource,
} from '../../packages/editor-core/src/export.js';
import { sampleColor } from '../../packages/editor-core/src/eyedropper.js';
import { hitsAt } from '../../packages/editor-core/src/hit-test.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { build, chain, instance, symbol } from '../support/v122-nested.js';
import {
  base,
  blue,
  border,
  box,
  BUTTON,
  current,
  dark,
  documentOf,
  editorOf,
  execute,
  expansionOf,
  fills,
  green,
  grey,
  ink,
  layer,
  light,
  nodeOf,
  once,
  paintOf,
  pink,
  red,
  run,
  shows,
  step,
  valid,
  variables,
  words,
  type Target,
} from '../support/v138-instances.js';

// V-138 contract (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md), unit
// U3: V138-A07 (what an instance shows, and the commands that read it), V138-A08 (the cache and the
// canvas follow every change) and V138-A14 (the clipboard). After every command the document loads
// again, and the editor's cache and scene equal fresh ones (`current`).

const noCustom = () => null;
const page = 'page-1';
const relabel = (id: string, node: string, text: string, color: object = red): Command => ({
  type: 'setInstanceText',
  id,
  node,
  runs: [run(text, color)] as never,
});
const setMode = (ids: string[], mode: string | null): DocumentCommand => ({
  type: 'setNodeVariableMode',
  ids,
  mode,
});
const setValues = (id: string, values: object): DocumentCommand => ({
  type: 'updateVariable',
  id,
  values: values as never,
});
const rootOf = (document: DocumentV8, id: string, ...path: string[]) => {
  let expansion = expansionOf(document, id);
  for (const key of path) expansion = expansion.nested.get(key)!;
  return expansion.root;
};
const childrenOf = (target: Target, id: string) =>
  (nodeOf(target, id) as NodeV8 & { children: readonly string[] }).children;
const overridesOf = (target: Target, id: string) =>
  nodeOf(target, id) as Extract<NodeV8, { type: 'instance' }>;

describe('V138-A07 what an instance shows (B-X1, B-X2)', () => {
  const document = base();

  it('follows the place where it sits, a key inside the component winning', () => {
    for (const key of ['dot', 'label', 'hint']) {
      expect(shows(document, 'lb', key), key).toEqual(red);
      expect(shows(document, 'db', key), key).toEqual(blue);
      expect(layer(document, 'lb', key)).toBe(document.nodes[key]);
    }
    for (const key of ['lit', 'spot']) expect(shows(document, 'db', key), key).toEqual(red);
  });

  it('its own key wins over the component, whose key wins over the place', () => {
    const own = base({ lb: dark, db: light });
    expect([shows(own, 'lb', 'dot'), shows(own, 'db', 'dot')]).toEqual([blue, red]);
    // A component with a key stores that mode's values.
    const stored = { bindings: ink, fills: fills(blue) };
    const component = valid({
      ...build({
        s: symbol({ a: stored }, { ...stored, ...dark, frame: box(0, 0, 50, 50) }),
        i: instance('s', { frame: box(0, 60, 50, 50) }),
        j: instance('s', { frame: box(0, 120, 50, 50), ...light }),
      }),
      variables: variables(),
    });
    expect([shows(component, 'i', 'a'), shows(component, 'j', 'a')]).toEqual([blue, red]);
    expect(rootOf(component, 'i')).toBeUndefined();
    expect(paintOf(rootOf(component, 'j')!)).toEqual(red);
  });

  it('gives the root its fill, stroke, radii and opacity', () => {
    expect(rootOf(document, 'lb')).toBeUndefined();
    expect(rootOf(document, 'db')).toMatchObject({
      fills: [{ paint: blue }],
      stroke: { color: grey, width: 10 },
      cornerRadii: [8, 8, 8, 8],
      opacity: 0.5,
    });
  });

  it('two levels deep, each nested instance by its own key and its surroundings', () => {
    const at = (...ids: string[]) => overridePath([...ids, 'dot']);
    expect(shows(document, 'ls', at('c', 'b'))).toEqual(red);
    expect(shows(document, 'ls', at('c', 'bd'))).toEqual(blue);
    expect(shows(document, 'ds', at('c', 'b'))).toEqual(blue);
    expect(rootOf(document, 'ls', 'c', 'b')).toBeUndefined();
    expect(rootOf(document, 'ls', 'c', 'bd')).toMatchObject({ opacity: 0.5 });
    expect(rootOf(document, 'ds', 'c', 'b')).toMatchObject({ opacity: 0.5 });
    expect(paintOf(rootOf(document, 'ds', 'c')!)).toEqual(blue);
  });

  it('a nested instance takes its own bound opacity in its place mode, not its component’s', () => {
    const see = { opacity: { variable: 'see' } };
    const keyed = valid({
      ...build({
        s: symbol({}, dark),
        o: symbol({ n: instance('s', { bindings: see }) }),
        L: { type: 'frame', children: { a: instance('o') } },
        D: { type: 'frame', ...dark, children: { b: instance('o') } },
      }),
      variables: variables(),
    });
    expect([layer(keyed, 'a', 'n').opacity, layer(keyed, 'b', 'n').opacity]).toEqual([1, 0.5]);
  });

  it('leaves what an override supplies', () => {
    const target = editorOf(base());
    once(target, {
      type: 'setInstanceOverride',
      id: 'db',
      node: 'dot',
      props: { fills: fills(pink) as never },
    });
    once(target, {
      type: 'setInstanceOverride',
      id: 'db',
      node: 'button',
      props: { stroke: border(pink, 3) as never },
    });
    expect(shows(target, 'db', 'dot')).toEqual(pink);
    expect(shows(target, 'db', 'label')).toEqual(blue);
    const inPicture = sampleColor(documentOf(target), page, { x: 711, y: 30 }, 1, noCustom);
    expect(inPicture).toMatchObject(pink);
  });

  it('a text from a component property follows', () => {
    const target = editorOf(base());
    for (const id of ['lb', 'db']) {
      once(target, { type: 'setInstanceProperty', id, property: 't', value: 'New' });
    }
    expect(layer(target, 'lb', 'hint')).toMatchObject({ runs: [{ text: 'New', color: red }] });
    expect(layer(target, 'db', 'hint')).toMatchObject({ runs: [{ text: 'New', color: blue }] });
  });
});

describe('V138-A07 the readers of an instance (B-X2)', () => {
  const document = base();

  it('the eyedropper takes the shown fill, stroke and content', () => {
    const at = (x: number, y: number) => sampleColor(document, page, { x, y }, 1, noCustom);
    // `lb` at (310, 10) and `db` at (710, 10): the dot, the background and the border's edge.
    expect(at(320, 25)).toMatchObject(red);
    expect(at(720, 25)).toMatchObject(blue);
    expect(at(380, 45)).toMatchObject(red);
    expect(at(780, 44)).toMatchObject(blue);
    expect(at(360, 10.5)).toMatchObject(green);
    expect(at(760, 10.5)).toMatchObject(grey);
    // The first button of `ds`, at (710, 100) + (10, 10) + (10, 10): dot, background and border.
    expect(at(740, 135)).toMatchObject(blue);
    expect(at(757, 140)).toMatchObject(blue);
    expect(at(780, 120.5)).toMatchObject(grey);
    expect(at(380, 120.5)).toMatchObject(green);
  });

  it('a hit reads the shown border width and radii', () => {
    const plain = base({ D: { clipContent: false }, L: { clipContent: false } });
    const hits = (x: number, y: number) => hitsAt(plain, page, { x, y }, 100, noCustom);
    // Four units outside the edge the wide Dark border is hit, the Light one is not.
    expect(hits(706, 30)).toContain('db');
    expect(hits(306, 30)).not.toContain('lb');
  });

  it('the visual bounds hold the shown border, of a nested instance too', () => {
    const open = base({ card: { clipContent: false }, sheet: { clipContent: false } });
    const bounds = (id: string) => visualBounds(open, open.nodes[id]!);
    expect(bounds('lb')).toEqual(box(9, 9, 102, 42));
    expect(bounds('db')).toEqual(box(5, 5, 110, 50));
    const moved = base({
      card: { clipContent: false },
      sheet: { clipContent: false },
      b: { frame: box(-60, 10, 100, 40) },
    });
    const left = (id: string) => visualBounds(moved, moved.nodes[id]!).x;
    expect([left('ls'), left('ds')]).toEqual([10 + 10 - 60 - 1, 10 + 10 - 60 - 5]);
  });

  it('the export scene of the Dark frame holds the Dark colours (PNG and SVG)', () => {
    const scene = (id: string) => {
      const source: ExportSource = {
        document,
        pageId: page,
        custom: noCustom,
        expansions: new ExpansionCache(),
        layout: undefined,
      };
      return buildExportScene(source, [id])!;
    };
    const svg = (id: string) => exportSceneToSvg(scene(id));
    expect(svg('db')).toContain('#0000ff');
    expect(svg('db')).toContain('#808080');
    expect(svg('db')).not.toContain('#00ff00');
    expect(svg('lb')).not.toContain('#0000ff');
    // A PNG draws the same scene.
    const text = JSON.stringify([...scene('db').nodes.values()]);
    expect(text).toContain(JSON.stringify(blue));
    expect(text).not.toContain(JSON.stringify(green));
  });
});

describe('V138-A07 the isolation limit through an expansion (B-X4)', () => {
  const half = { opacity: 0.5 };
  /** `levels` half transparent groups around an instance whose content has `deep` more. */
  const nested = (levels: number, deep: number) => {
    const faded = (nodes: Record<string, object>, prefix: string) =>
      Object.fromEntries(
        Object.entries(nodes).map(([id, node]) => [
          id,
          id.startsWith(prefix) ? { ...node, ...half } : node,
        ]),
      );
    const see = { opacity: { variable: 'see' } };
    const document = build({
      s: symbol(chain('in', deep, { r: { bindings: see } }), { bindings: see }),
      D: { type: 'frame', children: chain('g', levels, { i: instance('s') }) },
      u: { type: 'group', children: { ur: {} } },
    });
    return valid({
      ...document,
      nodes: faded(faded(document.nodes, 'g'), 'in'),
      variables: variables(),
    });
  };
  const refused = { ok: false, code: 'editor.invalid-expansion', path: '/nodes/i' };

  it('an opacity that isolates in Dark only is refused where the instance is Dark', () => {
    // 32 groups, the most there can be, and in Dark the root of the instance besides.
    const target = editorOf(nested(17, 15));
    expect(execute(target, setMode(['D'], 'dark'))).toEqual(refused);
    expect(execute(target, { type: 'setVariableMode', id: 'dark' }).ok).toBe(false);
    const less = editorOf(nested(16, 15));
    step(less, setMode(['D'], 'dark'));
    // One more level above, by an ancestor's opacity or a move deeper in the same Dark frame.
    expect(execute(less, { type: 'setNodeProps', id: 'D', props: half })).toEqual(refused);
    step(less, { type: 'undo' });
    step(less, { type: 'redo' });
    const lone = editorOf(nested(16, 15));
    step(lone, { type: 'moveNodes', ids: ['u'], parent: 'g16', index: 0 });
    step(lone, setMode(['D'], 'dark'));
    step(lone, { type: 'setNodeProps', id: 'u', props: half });
    expect(execute(lone, { type: 'moveNodes', ids: ['i'], parent: 'u', index: 0 })).toEqual(
      refused,
    );
    // Content that isolates in Dark: a frame of the component and the root of a nested instance.
    for (const inner of [
      { f: { type: 'frame', bindings: { opacity: { variable: 'see' } }, children: { leaf: {} } } },
      { n: instance('t') },
    ]) {
      const built = build({
        t: symbol({ leaf2: {} }, { bindings: { opacity: { variable: 'see' } } }),
        s: symbol(chain('in', 16, inner)),
        D: { type: 'frame', children: chain('g', 16, { i: instance('s') }) },
      });
      const nodes = Object.fromEntries(
        Object.entries(built.nodes).map(([id, node]) => [
          id,
          node.type === 'group' ? { ...node, ...half } : node,
        ]),
      );
      const content = editorOf(valid({ ...built, nodes, variables: variables() }));
      expect(execute(content, setMode(['D'], 'dark'))).toEqual(refused);
      step(content, { type: 'moveNodes', ids: ['i'], parent: 'g15', index: 0 });
      step(content, setMode(['D'], 'dark'));
    }
    // The value of the Dark mode itself.
    const opaque = editorOf(
      valid({ ...nested(17, 15), variables: variables({ see: { light: 1, dark: 1 } }) }),
    );
    step(opaque, setMode(['D'], 'dark'));
    expect(execute(opaque, setValues('see', { dark: 0.5 }))).toEqual(refused);
  });
});

describe('V138-A07 copy and paste style (B-E4)', () => {
  const copy = (target: Target, id: string) => step(target, { type: 'copyStyle', id });
  const paste = (target: Target, ...ids: string[]) => step(target, { type: 'pasteStyle', ids });

  it('from an instance in a Dark frame takes what it shows, with the bindings', () => {
    const plain = { frame: box(400, 400, 20, 20), stroke: border(red) };
    const document = base();
    const target = editorOf(
      valid({
        ...document,
        pages: [
          { ...document.pages[0]!, children: [...document.pages[0]!.children, 'x'] },
          document.pages[1]!,
        ],
        nodes: { ...document.nodes, x: { ...build({ x: plain }).nodes.x } },
      }),
    );
    copy(target, 'db');
    paste(target, 'x');
    // On the page, which is Light.
    expect(nodeOf(target, 'x')).toMatchObject({
      fills: [{ paint: red }],
      stroke: { color: green, width: 2 },
      bindings: { fill: { variable: 'ink' }, stroke: { variable: 'line' } },
    });
    // Without the variable the copied value itself is written.
    step(target, { type: 'removeVariable', id: 'ink' });
    paste(target, 'x');
    expect(paintOf(nodeOf(target, 'x'))).toEqual(blue);
  });

  it('back onto itself writes nothing, in a Dark frame and with a Dark component', () => {
    const target = editorOf(base());
    for (const id of ['db', 'lb', 'ds']) {
      const before = nodeOf(target, id);
      copy(target, id);
      paste(target, id);
      expect(nodeOf(target, id), id).toBe(before);
    }
    step(target, setMode(['button'], 'dark'));
    copy(target, 'lb');
    const before = documentOf(target);
    paste(target, 'lb', 'db', 'button');
    expect(documentOf(target).nodes.lb).toEqual(before.nodes.lb);
    expect(documentOf(target).nodes.db).toEqual(before.nodes.db);
  });

  it('onto an instance in a Dark frame writes the Dark values, none where it shows them', () => {
    const target = editorOf(base());
    copy(target, 'dot');
    // The button's own fill is ink, so in either mode the instance shows it already.
    paste(target, 'lb', 'db');
    for (const id of ['lb', 'db']) {
      expect(overridesOf(target, id).overrides?.button?.fills, id).toBeUndefined();
    }
    paste(target, 'ls', 'ds');
    expect(overridesOf(target, 'ls').overrides).toMatchObject({
      sheet: { fills: [{ paint: red }] },
    });
    expect(overridesOf(target, 'ds').overrides).toMatchObject({
      sheet: { fills: [{ paint: blue }] },
    });
  });
});

describe('V138-A07 values compared as the instance shows them (section 2.2)', () => {
  const over = (id: string, node: string, paint: object): Command => ({
    type: 'setInstanceOverride',
    id,
    node,
    props: { fills: fills(paint) as never },
  });
  /** Two variants of a chip and a badge outside the set, all with a red `dot`. */
  const chips = () => {
    const chip = (dot: string, size: string, more: object = {}) =>
      symbol(
        {
          [dot]: { name: 'dot', fills: fills(red), bindings: ink },
          [`${dot}t`]: { ...words('Go'), name: 'label' },
        },
        { ...(size === '' ? {} : { variant: { Size: size } }), ...more },
      );
    return editorOf(
      valid({
        ...build({
          set: {
            type: 'symbolSet',
            children: { small: chip('a', 'S'), large: chip('b', 'L') },
          },
          badge: chip('c', ''),
          D: { type: 'frame', ...dark, children: { i: instance('small') } },
        }),
        variables: variables(),
      }),
    );
  };

  it('`setInstanceOverride` keeps the stored colour of the component and drops the shown one', () => {
    const target = editorOf(base());
    once(target, over('db', 'dot', red));
    expect(shows(target, 'db', 'dot')).toEqual(red);
    step(target, over('db', 'dot', blue));
    expect(overridesOf(target, 'db').overrides).toBeUndefined();
    // Inside a nested instance, where `bd` is Dark by its own key.
    const key = overridePath(['c', 'bd', 'dot']);
    once(target, over('ls', key, red));
    expect(shows(target, 'ls', key)).toEqual(red);
    step(target, over('ls', key, blue));
    expect(overridesOf(target, 'ls').overrides).toBeUndefined();
  });

  it('a kept override goes through a variant switch and a swap', () => {
    const target = chips();
    step(target, over('i', 'a', red));
    step(target, { type: 'setInstanceVariant', id: 'i', values: { Size: 'L' } });
    expect(shows(target, 'i', 'b')).toEqual(red);
    step(target, { type: 'swapInstance', id: 'i', symbol: 'badge' });
    expect(shows(target, 'i', 'c')).toEqual(red);
    expect(overridesOf(target, 'i').overrides).toHaveProperty('c');
  });

  it('the component’s words typed back remove the key, in the stored or the shown colour', () => {
    for (const colour of [red, blue]) {
      const target = editorOf(base());
      step(target, relabel('db', 'label', 'Stop', colour));
      expect(shows(target, 'db', 'label')).toEqual(blue);
      // The same words in the other colour of the variable change nothing.
      const { undoDepth } = target.editor.getSnapshot().history;
      step(target, relabel('db', 'label', 'Stop', colour === red ? blue : red));
      expect(target.editor.getSnapshot().history.undoDepth).toBe(undoDepth);
      step(target, relabel('db', 'label', 'Go', colour));
      expect(overridesOf(target, 'db').textOverrides).toEqual({});
    }
  });

  it('a relabelled text equal to the words of a new variant is dropped on the switch', () => {
    const target = chips();
    step(target, relabel('i', 'at', 'Stop'));
    step(target, { type: 'setText', id: 'bt', start: 0, end: 2, text: 'Stop' });
    step(target, { type: 'setInstanceVariant', id: 'i', values: { Size: 'L' } });
    expect(overridesOf(target, 'i').textOverrides).toEqual({});
    expect(shows(target, 'i', 'bt')).toEqual(blue);
  });

  it('a property value that swaps a nested component compares as shown', () => {
    const icon = (dot: string) =>
      symbol({ [dot]: { name: 'dot', fills: fills(red), bindings: ink } });
    const swapped = (paint: object) => {
      const target = editorOf(
        valid({
          ...build({
            star: icon('sd'),
            moon: icon('md'),
            host: symbol(
              { n: instance('star', { propertyRefs: { symbol: 'k' } }) },
              { properties: [{ id: 'k', name: 'Kind', type: 'instanceSwap' }] },
            ),
            D: { type: 'frame', ...dark, children: { i: instance('host') } },
          }),
          variables: variables(),
        }),
      );
      const { nodes } = documentOf(target);
      const overrides = { [overridePath(['n', 'sd'])]: { fills: fills(paint) } };
      return editorOf(
        valid({ ...documentOf(target), nodes: { ...nodes, i: { ...nodes.i, overrides } } }),
      );
    };
    const swap = {
      type: 'setInstanceProperty',
      id: 'i',
      property: 'k',
      value: { symbol: 'moon' },
    } as const;
    const kept = swapped(red);
    once(kept, swap);
    expect(shows(kept, 'i', overridePath(['n', 'md']))).toEqual(red);
    once(kept, { type: 'removeComponentProperty', id: 'host', property: 'k' });
    expect(shows(kept, 'i', overridePath(['n', 'sd']))).toEqual(red);
    const dropped = swapped(blue);
    step(dropped, swap);
    expect(overridesOf(dropped, 'i').overrides).toBeUndefined();
    expect(shows(dropped, 'i', overridePath(['n', 'md']))).toEqual(blue);
    const removed = swapped(pink);
    step(removed, swap);
    step(removed, over('i', overridePath(['n', 'md']), blue));
    step(removed, { type: 'removeComponentProperty', id: 'host', property: 'k' });
    expect(overridesOf(removed, 'i').overrides).toBeUndefined();
  });
});

describe('V138-A07 text overrides (B-X6)', () => {
  const deep = overridePath(['c', 'b', 'label']);
  const labelled = () => {
    const target = editorOf(base());
    step(target, relabel('db', 'label', 'Dark'));
    step(target, relabel('ds', deep, 'Deep'));
    step(target, relabel('lb', 'label', 'Light'));
    return target;
  };
  const all = (target: Target) => [
    shows(target, 'lb', 'label'),
    shows(target, 'db', 'label'),
    shows(target, 'ds', deep),
  ];

  it('changed words follow the place, a recoloured text does not', () => {
    const target = labelled();
    expect(all(target)).toEqual([red, blue, blue]);
    expect(layer(target, 'db', 'label')).toMatchObject({ runs: [{ text: 'Dark' }] });
    step(target, relabel('db', 'label', 'Dark', pink));
    step(target, setMode(['D'], null));
    expect(all(target)).toEqual([red, pink, red]);
    step(target, {
      type: 'setInstanceText',
      id: 'db',
      node: 'label',
      runs: [run('a', red), run('b', blue)] as never,
    });
    step(target, setMode(['D'], 'dark'));
    expect(layer(target, 'db', 'label')).toMatchObject({ runs: [{ color: red }, { color: blue }] });
  });

  it('after the component gets a key', () => {
    const target = labelled();
    once(target, setMode(['L'], null));
    once(target, setMode(['button'], 'dark'), () =>
      expect(all(target)).toEqual([blue, blue, blue]),
    );
  });

  it('after an edit of one value or of both', () => {
    const target = labelled();
    once(target, setValues('ink', { light: pink }), () =>
      expect(all(target)).toEqual([pink, blue, blue]),
    );
    once(target, setValues('ink', { light: green, dark: grey }), () =>
      expect(all(target)).toEqual([green, grey, grey]),
    );
    // The new Light value is the old Dark one: the stored colour is still a value of the variable.
    once(target, setValues('ink', { light: grey, dark: red }), () =>
      expect(all(target)).toEqual([grey, red, red]),
    );
  });

  it('after the mode whose value it stored is removed', () => {
    const target = editorOf(base());
    step(target, relabel('lb', 'label', 'Light', blue));
    step(target, relabel('ls', deep, 'Deep', blue));
    once(target, { type: 'removeVariableMode', id: 'dark' }, () => {
      expect(shows(target, 'lb', 'label')).toEqual(red);
      expect(shows(target, 'ls', deep)).toEqual(red);
    });
    step(target, setValues('ink', { light: pink }));
    expect(shows(target, 'lb', 'label')).toEqual(pink);
  });

  it('the stored colour shows when the binding ends', () => {
    const target = labelled();
    step(target, { type: 'bindProperty', ids: ['label'], key: 'text', ref: null });
    expect(all(target)).toEqual([red, red, red]);
    step(target, { type: 'undo' });
    step(target, { type: 'removeVariable', id: 'ink' });
    expect(all(target)).toEqual([red, red, red]);
  });
});

describe('V138-A07 detach (B-X5)', () => {
  it('gives the frame the mode and the copies what was shown', () => {
    const target = editorOf(base());
    step(target, setMode(['db'], 'dark'));
    step(target, {
      type: 'setInstanceOverride',
      id: 'db',
      node: 'dot',
      props: { fills: fills(red) as never },
    });
    step(target, relabel('db', 'label', 'Stop'));
    const svg = () => {
      const document = documentOf(target);
      const expansions = new ExpansionCache();
      const source = { document, pageId: page, custom: noCustom, expansions, layout: undefined };
      return exportSceneToSvg(buildExportScene(source, ['db'])!);
    };
    const before = svg();
    step(target, setMode(['D'], null));
    once(target, { type: 'detachInstances', ids: ['db'] });
    expect(svg()).toBe(before);
    expect(nodeOf(target, 'db')).toMatchObject({
      type: 'frame',
      ...dark,
      opacity: 0.5,
      bindings: BUTTON.bindings,
    });
    const [dot, label, , lit] = childrenOf(target, 'db').map((id) => nodeOf(target, id));
    // An overridden colour keeps its colour, also the variable's in another mode, not the binding.
    expect(paintOf(dot!)).toEqual(red);
    expect(dot!.bindings).toBeUndefined();
    expect(paintOf(label!)).toEqual(blue);
    expect(label!.bindings).toEqual({ text: { variable: 'ink' } });
    expect(lit).toMatchObject({ ...light, bindings: ink });
  });

  it('takes the component’s key, and none where neither has one', () => {
    const target = editorOf(base());
    step(target, setMode(['card'], 'dark'));
    step(target, { type: 'detachInstances', ids: ['ls', 'db'] });
    expect(nodeOf(target, 'ls')).not.toHaveProperty('variableMode');
    expect(nodeOf(target, 'db')).not.toHaveProperty('variableMode');
    const [card] = childrenOf(target, 'ls');
    expect(shows(target, card!, overridePath(['b', 'dot']))).toEqual(blue);
    step(target, { type: 'detachInstances', ids: [card!] });
    expect(nodeOf(target, card!)).toMatchObject({ type: 'frame', ...dark, bindings: ink });
  });

  it('deleting the component of an instance shown Dark keeps its look', () => {
    const target = editorOf(base());
    const key = overridePath(['c', 'b', 'label']);
    step(target, relabel('ds', key, 'Deep'));
    once(target, { type: 'deleteNodes', ids: ['button'] });
    expect(paintOf(nodeOf(target, 'db'))).toEqual(blue);
    expect(nodeOf(target, 'db')).toMatchObject({ opacity: 0.5, bindings: BUTTON.bindings });
    step(target, { type: 'undo' });
    once(target, { type: 'deleteNodes', ids: ['card', 'sheet'] });
    const [card] = childrenOf(target, 'ds');
    const [button, keyed] = childrenOf(target, card!);
    expect(nodeOf(target, button!).type).toBe('instance');
    expect(shows(target, button!, 'label')).toEqual(blue);
    expect(nodeOf(target, keyed!)).toMatchObject(dark);
  });

  it('a swap to a deleted component compares what falls back in the place mode', () => {
    const icon = (dot: string) =>
      symbol({ [dot]: { name: 'dot', fills: fills(red), bindings: ink } });
    const after = (paint: object) => {
      const target = editorOf(
        valid({
          ...build({
            star: icon('sd'),
            moon: icon('md'),
            mid: symbol({ n: instance('star') }),
            host: symbol({ m: instance('mid') }),
            D: {
              type: 'frame',
              ...dark,
              children: {
                i: instance('host', {
                  overrides: {
                    [overridePath(['m', 'n'])]: { symbol: 'moon' },
                    [overridePath(['m', 'n', 'md'])]: { fills: fills(paint) },
                  },
                }),
              },
            },
          }),
          variables: variables(),
        }),
      );
      step(target, { type: 'deleteNodes', ids: ['moon'] });
      const single = overridesOf(target, 'i').overrides;
      // The same through a detach of the outer instance in the same command.
      step(target, { type: 'undo' });
      step(target, { type: 'deleteNodes', ids: ['moon', 'host'] });
      return [single, overridesOf(target, childrenOf(target, 'i')[0]!).overrides];
    };
    expect(after(blue)).toEqual([undefined, undefined]);
    expect(after(red)).toEqual([
      { [overridePath(['m', 'n', 'sd'])]: { fills: fills(red) } },
      { [overridePath(['n', 'sd'])]: { fills: fills(red) } },
    ]);
  });
});

describe('V138-A08 the cache and the canvas (B-X3)', () => {
  it('without a mode or a relabelled text every expansion is the component’s nodes', () => {
    const document = valid({
      ...build({
        s: symbol({ a: { fills: fills(red), bindings: ink }, t: words('a') }, BUTTON),
        i: instance('s', { frame: BUTTON.frame }),
        j: instance('s', { frame: BUTTON.frame }),
      }),
      variables: variables(),
    });
    const cache = new ExpansionCache();
    const [first, second] = ['i', 'j'].map((id) => cache.expand(document, id)!);
    for (const result of [first!, second!]) {
      if (!result.ok) throw new Error('invalid');
      expect(result.expansion).not.toHaveProperty('root');
      for (const id of ['a', 't']) {
        expect(result.expansion.nodes.get(id)).toBe(document.nodes[id]);
      }
    }
    // A mode key and a value of it expand nothing again, and back is the first result.
    const { computed } = cache;
    const nodes = { ...document.nodes, k: { ...document.nodes.i!, id: 'k', ...dark } as NodeV8 };
    const keyed = { ...document, nodes };
    expect(cache.expand(keyed, 'i')).toBe(first);
    expect(cache.computed).toBe(computed);
    const other = { ...document, variables: { ...document.variables!, mode: 'dark' } };
    expect(cache.expand(other, 'i')).not.toBe(first);
    expect(cache.expand(document, 'i')).toBe(first);
    expect(cache.computed).toBe(computed);
  });

  it('two instances of one component in two modes, in either order', () => {
    const document = base();
    for (const order of [
      ['lb', 'db', 'ls', 'ds'],
      ['ds', 'ls', 'db', 'lb'],
    ]) {
      const cache = new ExpansionCache();
      for (const id of [...order, ...order]) {
        const result = cache.expand(document, id);
        expect(result?.ok === true && result.expansion).toEqual(expansionOf(document, id));
      }
      const kept = cache.expand(document, 'db');
      expect(cache.expand({ ...document }, 'db')).toBe(kept);
    }
  });

  it('a relabelled text follows without any mode key', () => {
    const plain = base({ L: { variableMode: undefined }, D: { variableMode: undefined } });
    const nodes = Object.fromEntries(
      Object.entries(plain.nodes).map(([id, node]) => {
        const { variableMode: _mode, ...rest } = node as NodeV8 & { variableMode?: string };
        void _mode;
        return [id, rest];
      }),
    );
    const start = valid({
      ...plain,
      nodes,
      variables: variables({ ink: { light: { alias: 'base' } } }),
    });
    const deep = overridePath(['c', 'b', 'label']);
    const target = editorOf(start);
    step(target, relabel('lb', 'label', 'Own'));
    step(target, relabel('ls', deep, 'Deep'));
    const both = (colour: object) => () =>
      expect([shows(target, 'lb', 'label'), shows(target, 'ls', deep)]).toEqual([colour, colour]);
    once(target, { type: 'setVariableMode', id: 'dark' }, both(blue));
    once(target, { type: 'setVariableMode', id: 'light' }, both(red));
    once(target, setValues('base', { light: pink }), both(pink));
  });

  it('a recoloured text joins when its colour becomes another mode’s value', () => {
    const deep = overridePath(['b', 'label']);
    const target = editorOf(
      valid({
        ...build({
          s: symbol({ label: words('Go') }),
          // Nested in a component: the override is that nested instance's own.
          o: symbol({
            b: instance('s', { textOverrides: { label: { runs: [run('In', pink)] } } }),
          }),
          i: instance('s', { textOverrides: { label: { runs: [run('Own', pink)] } } }),
          j: instance('o'),
        }),
        variables: variables(),
      }),
    );
    expect([shows(target, 'i', 'label'), shows(target, 'j', deep)]).toEqual([pink, pink]);
    const before = documentOf(target).nodes;
    once(target, setValues('ink', { dark: pink }), () =>
      expect([shows(target, 'i', 'label'), shows(target, 'j', deep)]).toEqual([red, red]),
    );
    // No node changed.
    expect(documentOf(target).nodes).toEqual(before);
  });

  it('every change of a mode or a value, with undo and redo', () => {
    const tables = variables({ ink: { dark: { alias: 'base' } } });
    const target = editorOf(base({}, tables));
    const dot = () => shows(target, 'db', 'dot');
    once(target, setMode(['D'], 'light'), () => expect(dot()).toEqual(red));
    once(target, setMode(['D'], 'dark'), () => expect(dot()).toEqual(blue));
    once(target, setMode(['D'], null), () => expect(dot()).toEqual(red));
    step(target, { type: 'undo' });
    once(target, setValues('base', { dark: pink }), () => expect(dot()).toEqual(pink));
    once(target, setValues('ink', { dark: green }), () => expect(dot()).toEqual(green));
    step(target, { type: 'setActivePage', id: 'page-2' });
    once(target, setValues('see', { dark: 0.75 }), () =>
      expect(rootOf(documentOf(target), 'eb')).toMatchObject({ opacity: 0.75 }),
    );
    once(target, { type: 'setVariableMode', id: 'dark' });
    once(target, setValues('see', { dark: 0.25 }), () =>
      expect(nodeOf(target, 'button').opacity).toBe(0.25),
    );
    step(target, { type: 'setActivePage', id: page });
    once(target, { type: 'removeVariableMode', id: 'dark' }, () => expect(dot()).toEqual(red));
  });

  it('a gesture that moves the frame of an instance into another mode', () => {
    const target = editorOf(
      base({ E: { variableMode: 'light' }, db: { frame: box(10, 10, 100, 40) } }),
    );
    step(target, { type: 'groupNodes', ids: ['db'], kind: 'frame' });
    const holder = nodeOf(target, 'db').parent;
    const { gesture } = internalsOf(target.editor);
    const move = (parent: string): DocumentCommand => ({
      type: 'moveNodes',
      ids: [holder],
      parent,
      index: 0,
    });
    const updates = () => {
      gesture.begin();
      for (const [parent, colour] of [
        ['L', red],
        ['D', blue],
        ['L', red],
      ] as const) {
        expect(gesture.update(move(parent)).ok).toBe(true);
        current(target, `into ${parent}`);
        expect(shows(target, 'db', 'dot')).toEqual(colour);
      }
    };
    updates();
    gesture.cancel();
    current(target, 'cancel');
    expect(shows(target, 'db', 'dot')).toEqual(blue);
    updates();
    gesture.commit();
    current(target, 'commit');
    expect(shows(target, 'db', 'dot')).toEqual(red);
    step(target, { type: 'undo' });
    expect(shows(target, 'db', 'dot')).toEqual(blue);
    step(target, { type: 'redo' });
  });

  it('random sequences: the scene, the cache and the load hold after every command', () => {
    let accepted = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
      const random = mulberry32(seed);
      const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
      const target = editorOf(base());
      for (let at = 0; at < 30; at += 1) {
        const { nodes, variables: tables } = documentOf(target);
        const ids = Object.keys(nodes);
        const typed = (...types: string[]) => ids.filter((id) => types.includes(nodes[id]!.type));
        const instances = typed('instance');
        const holders = typed('frame', 'symbol', 'instance');
        const modes = tables?.modes.map(({ id }) => id) ?? ['light'];
        const colour = () => pick([red, blue, green, grey, pink]);
        const key = () => pick(['dot', 'label', 'hint', 'button', 'card']);
        const command = pick<() => Command>([
          () => setMode([pick(holders)], pick([...modes, null])),
          () => setMode([pick(holders), pick(holders)], pick(modes)),
          () => setValues(pick(['ink', 'base', 'line']), { [pick(modes)]: colour() }),
          () => setValues('ink', { [pick(modes)]: { alias: 'base' } }),
          () => setValues('see', { [pick(modes)]: pick([1, 0.5, 0]) }),
          () => ({ type: 'setVariableMode', id: pick(modes) }),
          () => relabel(pick(instances), pick(['label', 'hint']), pick(['a', 'Go']), colour()),
          () => relabel('ds', overridePath(['c', 'b', 'label']), 'x', colour()),
          () => ({
            type: 'setInstanceOverride',
            id: pick(instances),
            node: key(),
            props: { fills: fills(colour()) as never },
          }),
          () => ({ type: 'moveNodes', ids: [pick(ids)], parent: pick(['L', 'D', page]), index: 0 }),
          () => ({ type: 'detachInstances', ids: [pick(instances)] }),
          () => ({ type: 'duplicateNodes', ids: [pick(ids)] }),
          () => ({ type: 'swapInstance', id: pick(instances), symbol: pick(['button', 'card']) }),
          () => ({ type: 'copyStyle', id: pick(ids) }),
          () => ({ type: 'pasteStyle', ids: [pick(ids)] }),
          () => ({ type: 'undo' }),
          () => ({ type: 'undo' }),
          () => ({ type: 'redo' }),
          () => (at > 20 ? { type: 'deleteNodes', ids: [pick(ids)] } : { type: 'redo' }),
          () => (at > 25 ? { type: 'removeVariableMode', id: pick(modes) } : { type: 'undo' }),
        ])();
        if (execute(target, command).ok) accepted += 1;
      }
    }
    expect(accepted).toBeGreaterThan(150);
    // 360 commands, each compared with a fresh cache, scene and load: over 5 s on a slow CI machine.
  }, 30_000);
});

describe('V138-A14 the clipboard', () => {
  const copied = (id: string) => {
    const target = editorOf(base());
    step(target, setMode(['db'], 'dark'));
    step(target, { type: 'copy', ids: [id] } as never);
    return target.editor.query({ type: 'clipboard' } as never) as unknown as string;
  };

  it('an instance shown Dark arrives in another document with the component’s stored colours', () => {
    const text = copied('db');
    const other = editorOf(valid(build({})));
    const [id] = step(other, { type: 'paste', text });
    expect(nodeOf(other, id!)).toMatchObject({
      type: 'frame',
      opacity: 1,
      fills: [{ paint: red }],
    });
    // V-157: the variables and their modes come along, so a binding is gone only where the stored
    // value is not that of the place, and the frames keep their modes.
    const { nodes, variables: set } = documentOf(other);
    const [day, night] = set!.modes;
    expect([day!.name, night!.name]).toEqual(['Light', 'Dark']);
    expect(set!.mode).toBe(day!.id);
    for (const node of Object.values(nodes)) {
      const held = node.name === 'lit' || node.name === 'spot';
      const own = { db: night!.id, lit: day!.id }[node.name];
      expect('bindings' in node, node.name).toBe(held);
      expect((node as { variableMode?: string }).variableMode, node.name).toBe(own);
      if (paintOf(node) !== undefined) expect(paintOf(node)).toEqual(red);
    }
  });

  it('with the same variables a binding stays where it holds', () => {
    const text = copied('db');
    const other = editorOf(valid({ ...build({}), variables: variables() }));
    const [id] = step(other, { type: 'paste', text });
    const frame = nodeOf(other, id!);
    expect(frame).toMatchObject({ type: 'frame', ...dark, fills: [{ paint: red }] });
    // The frame is Dark and holds the Light values, but for its frame in Light.
    expect(frame.bindings).toBeUndefined();
    const [dot, , , lit] = childrenOf(other, id!).map((key) => nodeOf(other, key));
    expect(dot!.bindings).toBeUndefined();
    expect(lit).toMatchObject({ ...light, bindings: ink });
    const plain = editorOf(valid({ ...build({}), variables: variables() }));
    const [free] = step(plain, { type: 'paste', text: copied('lb') });
    expect(nodeOf(plain, free!)).toMatchObject({ bindings: BUTTON.bindings });
  });
});
