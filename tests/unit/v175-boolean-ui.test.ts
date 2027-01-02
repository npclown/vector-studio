import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import {
  EditorProvider,
  EditorToolbar,
  LayerTree,
  PropertySections,
  ToolbarPrimaryRow,
  ToolbarSecondaryRow,
} from '@vector-studio/ui';
import { describe, expect, it } from 'vitest';
import {
  canLieInBoolean,
  type Command,
  type DocumentV8,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { booleanTarget } from '../../packages/ui/src/boolean-model.js';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import { contextMenuItems, layerMenuItems } from '../../packages/ui/src/context-menu-model.js';
import { layerDropAt } from '../../packages/ui/src/layer-drag.js';
import { layerRows } from '../../packages/ui/src/layer-model.js';
import { pathActions } from '../../packages/ui/src/path-model.js';
import { symbolSection } from '../../packages/ui/src/property-model.js';
import { selectSameActions } from '../../packages/ui/src/select-same-model.js';
import { editActions, symbolActions } from '../../packages/ui/src/toolbar-model.js';
import { documentOf, instance, nodeOf, ok, symbol } from '../support/v122-nested.js';
import { bool, box, edit, fill, pathSpec, stroke } from '../support/v129-documents.js';
import { editorOn } from '../support/v129-oracle.js';
import { ellipse, group, line, sourcesDocument, text } from '../support/v175-documents.js';

// V-175 unit U2 (docs/plans/viz-v175-boolean-sources-contract.md), V175-A11: what the buttons, the
// menus, the command search, the panel and the layer list offer for lines and groups in booleans.

const OPS = ['union', 'subtract', 'intersect', 'exclude'] as const;
const B = box(0, 0, 40, 40);
const at = (x: number, y: number) => box(x, y, 40, 40);

/**
 * Shapes to combine, layers that cannot be, and a boolean `cut` that holds `base`, a line `bar` and
 * a group `deep` of an ellipse and a group `inner` of a path `tip` and a line `dash`.
 */
const scene = (): DocumentV8 =>
  sourcesDocument({
    r: { ...at(200, 0), fills: [fill(1)], stroke: stroke(2) },
    l: line(at(200, 50)),
    g: group(at(200, 100), { g1: pathSpec(B), g2: ellipse(B) }),
    unfit: group(at(200, 150), { u1: B, u2: { ...text(B), visible: false } }),
    hid: { ...at(200, 200), visible: false },
    star: {
      type: 'custom',
      customType: 'ext.star',
      data: { points: 5, innerRatio: 0.5 },
      ...at(200, 250),
    },
    words: text(at(200, 300)),
    f: { type: 'frame', ...at(200, 350), children: { inF: B } },
    icon: symbol({ i1: B }, at(200, 400)),
    use: instance('icon', at(200, 450)),
    p: pathSpec({ ...at(200, 500), stroke: stroke(2) }),
    cut: bool(
      {
        base: { ...box(0, 0, 100, 100), stroke: stroke(2), fills: [fill(1)] },
        bar: line(B),
        deep: group(B, {
          dot: ellipse(B, { stroke: stroke(2) }),
          inner: group(B, { tip: pathSpec({ ...B, stroke: stroke(2) }), dash: line(B) }),
        }),
      },
      box(0, 0, 100, 100),
    ),
  });
const pick = (editor: Editor, ...ids: string[]) => ok(editor, { type: 'setSelection', ids });
const markup = (editor: Editor, part: Parameters<typeof createElement>[0]) =>
  renderToString(createElement(EditorProvider, { editor } as never, createElement(part)));
const button = (html: string, id: string) =>
  new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`, 'u').exec(html)![0];
const menus = (editor: Editor) =>
  [
    contextMenuItems({ snapshot: editor.getSnapshot(), point: { x: 0, y: 0 } }),
    layerMenuItems(editor.getSnapshot(), () => undefined),
  ].map(
    (model) => new Map(model.flat().map((item) => [item.testId.replace('context-', ''), item])),
  );
const entry = (editor: Editor, id: string) =>
  commandEntries(editor.getSnapshot()).find((one) => one.id === id)!;

describe('V175-L1 what can be combined', () => {
  const fit = [
    ['r', 'l'],
    ['r', 'g'],
    ['l', 'g'],
    ['r', 'star'],
    ['g', 'cut'],
  ];
  const unfit = [
    ['r', 'unfit'],
    ['r', 'words'],
    ['r', 'f'],
    ['r', 'hid'],
    ['r', 'use'],
    ['r', 'bar'],
    ['l'],
    [],
  ];

  it('is offered by the buttons, the menus, the command search and the panel', () => {
    const editor = editorOn(scene());
    for (const ids of [...fit, ...unfit]) {
      pick(editor, ...ids);
      const offered = fit.includes(ids);
      const toolbar = markup(editor, EditorToolbar);
      const panel = markup(editor, PropertySections);
      for (const op of OPS) {
        const name = `${ids.join()} ${op}`;
        expect(button(toolbar, `boolean-${op}`).includes('disabled'), name).toBe(!offered);
        for (const menu of menus(editor)) expect(menu.has(`boolean-${op}`), name).toBe(offered);
        expect(panel.includes(`property-boolean-${op}"`), name).toBe(offered);
        expect(entry(editor, `boolean-${op}`).disabled, name).toBe(!offered);
      }
    }
  });

  it('is combined by each of them', () => {
    const made = (run: (editor: Editor) => unknown) => {
      const editor = editorOn(scene());
      pick(editor, 'r', 'l', 'g');
      run(editor);
      const [id] = editor.getSnapshot().selection;
      expect(nodeOf(editor, id!)).toMatchObject({
        ...{ type: 'boolean', op: 'subtract', children: ['r', 'l', 'g'] },
      });
    };
    for (const index of [0, 1]) {
      made((editor) =>
        menus(editor)[index]!.get('boolean-subtract')!.run!((command) => editor.execute(command)),
      );
    }
    made((editor) => entry(editor, 'boolean-subtract').run((command) => editor.execute(command)));
  });

  it('changes one selected boolean, whose own operation the search greys as the menus do', () => {
    const editor = editorOn(scene());
    pick(editor, 'cut');
    expect(booleanTarget(documentOf(editor), ['cut'])).toEqual({
      ...{ type: 'change', id: 'cut', op: 'subtract' },
    });
    for (const op of OPS) {
      expect(entry(editor, `boolean-${op}`).disabled).toBe(op === 'subtract');
      for (const menu of menus(editor)) {
        expect(menu.get(`boolean-${op}`)!.disabled).toBe(op === 'subtract');
      }
    }
  });
});

it('V175-L1 the rule reads no outline, and is asked once for a document and a selection', () => {
  // The toolbar asks at every change of the editor's state, a pan or a step of a drag included.
  const document = scene();
  const p = document.nodes.p as Extract<DocumentV8['nodes'][string], { type: 'path' }>;
  let reads = 0;
  const points = { ...p.path, points: null as never };
  Object.defineProperty(points, 'points', { get: () => ((reads += 1), p.path.points) });
  let children = 0;
  const g = { ...document.nodes.g! };
  Object.defineProperty(g, 'children', { get: () => ((children += 1), ['g1', 'g2']) });
  const nodes = { ...document.nodes, p: { ...p, path: points }, g } as DocumentV8['nodes'];
  const watched = { ...document, nodes };
  const selection = ['r', 'p', 'g'];
  expect(booleanTarget(watched, selection)).toEqual({ type: 'create' });
  expect(reads).toBe(0);
  const first = children;
  expect(first).toBeGreaterThan(0);
  expect(booleanTarget(watched, selection)).toEqual({ type: 'create' });
  expect(children).toBe(first);
  expect(booleanTarget(watched, ['r', 'words'])).toBeNull();
  expect(booleanTarget({ ...watched }, selection)).toEqual({ type: 'create' });
  expect(children).toBe(2 * first);
});

describe('V175-L2 what a selection in a boolean is offered', () => {
  const REFUSED = {
    'frame-selection': { type: 'groupNodes', kind: 'frame' },
    mask: { type: 'groupNodes', kind: 'maskGroup' },
    'create-symbol': { type: 'createSymbol' },
    'auto-layout-add': { type: 'addAutoLayout' },
  } as const;
  const NAMES: Readonly<Record<keyof typeof REFUSED, string>> = {
    ...{ 'frame-selection': 'frameSelection', mask: 'maskGroup' },
    ...{ 'create-symbol': 'create-symbol', 'auto-layout-add': 'addAutoLayout' },
  };
  const inside = [
    ['base', 'bar'],
    ['bar', 'deep'],
    ['dot', 'inner'],
    ['tip', 'dash'],
  ];

  it('is a group, and none of what the commands refuse there, at any depth', () => {
    const editor = editorOn(scene());
    for (const ids of [...inside, ['g1', 'g2']]) {
      pick(editor, ...ids);
      const off = inside.includes(ids);
      const name = ids.join();
      for (const menu of menus(editor)) {
        expect(menu.get('group')!.disabled, name).toBe(false);
        for (const id of Object.keys(REFUSED)) expect(menu.get(id)!.disabled, id).toBe(off);
      }
      expect(entry(editor, 'group').disabled).toBe(false);
      for (const [id, command] of Object.entries(REFUSED)) {
        expect(entry(editor, NAMES[id as keyof typeof REFUSED]).disabled, id).toBe(off);
        const result = edit(documentOf(editor), { ...command, ids });
        expect(result.ok ? 'ok' : result.code, `${id} ${name}`).toBe(
          off ? 'editor.invalid-parent' : 'ok',
        );
      }
      for (const html of [
        markup(editor, EditorToolbar),
        markup(editor, ToolbarPrimaryRow) + markup(editor, ToolbarSecondaryRow),
      ]) {
        expect(button(html, 'group')).not.toContain('disabled');
        for (const id of ['mask', 'create-symbol']) {
          expect(button(html, id).includes('disabled'), id).toBe(off);
        }
      }
    }
  });

  it('keeps "Remove auto layout" for a frame selected beside it, as the command does', () => {
    const editor = editorOn(scene());
    ok(editor, { type: 'addAutoLayout', ids: ['f'] });
    pick(editor, 'f', 'bar');
    expect(menus(editor)[0]!.get('auto-layout-remove')!.disabled).toBe(false);
    expect(entry(editor, 'removeAutoLayout').disabled).toBe(false);
    expect(entry(editor, 'addAutoLayout').disabled).toBe(true);
    ok(editor, { type: 'removeAutoLayout', ids: ['f', 'bar'] });
  });

  it('is a group made and released by the menu', () => {
    const editor = editorOn(scene());
    pick(editor, 'base', 'bar');
    const run = (id: string) =>
      menus(editor)[0]!.get(id)!.run!((command: Command) => editor.execute(command));
    run('group');
    const [id] = editor.getSnapshot().selection;
    expect(nodeOf(editor, id!)).toMatchObject({ type: 'group', parent: 'cut' });
    run('ungroup');
    expect(editor.getSnapshot().selection).toEqual(['base', 'bar']);
    expect(nodeOf(editor, 'base').parent).toBe('cut');
  });

  it('is no "Detach instance", which U3 makes reachable', () => {
    const document = scene();
    const nodes = {
      ...document.nodes,
      deep: { ...document.nodes.deep!, children: ['dot', 'inner', 'use'] },
      use: { ...document.nodes.use!, parent: 'deep' },
    } as DocumentV8['nodes'];
    const other = { ...document, nodes };
    const detach = (doc: DocumentV8) => {
      const section = symbolSection(doc, ['use']);
      return section?.kind === 'instance' && section.detach.disabled === true;
    };
    expect([detach(document), detach(other)]).toEqual([false, true]);
    const off = (sources: boolean) =>
      symbolActions(['use'], ['instance'], undefined, sources).find((b) => b.testId === 'detach')!
        .disabled;
    expect([off(false), off(true)]).toEqual([false, true]);
    const snapshot = { ...editorOn(document).getSnapshot(), selection: ['use'] };
    for (const [doc, disabled] of [
      [document, false],
      [other, true],
    ] as const) {
      const state = { ...snapshot, document: doc };
      const items = contextMenuItems({ snapshot: state, point: { x: 0, y: 0 } }).flat();
      expect(items.find(({ testId }) => testId === 'context-detach')!.disabled).toBe(disabled);
      expect(commandEntries(state).find(({ id }) => id === 'detach')!.disabled).toBe(disabled);
    }
  });

  it('leaves the toolbar model as it was without the new input', () => {
    const input = {
      ...{ selection: ['a', 'b'], history: { undoDepth: 0, redoDepth: 0 } },
      ...{ first: null, pathOverlay: null },
    };
    const mask = (more: object) =>
      editActions({ ...input, ...more }).find(({ testId }) => testId === 'mask')!.disabled;
    expect([mask({}), mask({ sources: false }), mask({ sources: true })]).toEqual([
      ...[false, false, true],
    ]);
  });

  it('leaves out Outline stroke, and Simplify but for a path listed itself (N1)', () => {
    const document = scene();
    const offered = (...ids: string[]) => {
      const { outline, simplify } = pathActions(document, ids, [], 1);
      const result = edit(document, { type: 'outlineStrokes', ids });
      expect(outline !== null, `outline ${ids.join()}`).toBe(result.ok);
      return [outline !== null, simplify !== null];
    };
    expect(offered('p')).toEqual([true, true]);
    expect(offered('r')).toEqual([true, false]);
    for (const id of ['cut', 'base', 'bar', 'deep', 'dot', 'inner', 'dash']) {
      expect(offered(id), id).toEqual([false, false]);
    }
    expect(offered('tip')).toEqual([false, true]);
    expect(pathActions(document, ['inner', 'p'], [], 1).points).toBe(
      pathActions(document, ['p'], [], 1).points,
    );
    expect(offered('bar', 'l')).toEqual([true, false]);
  });
});

describe('V175-L3 the layer list', () => {
  const document = scene();
  const open = new Set(['cut', 'deep', 'inner']);
  const rows = layerRows(document, 'page-1', open, []);
  const drop = (ids: readonly string[], over: string, fraction: number, depth = 0) =>
    layerDropAt(
      document,
      'page-1',
      rows,
      new Set(ids),
      rows.findIndex(({ id }) => id === over) + fraction,
      depth,
    );

  it('opens a group in a boolean to its children, and shows a line as a row of its own', () => {
    expect(rows.slice(0, 8).map(({ id, depth }) => [id, depth])).toEqual([
      ...[['cut', 0] as const, ['deep', 1] as const, ['inner', 2] as const, ['dash', 3] as const],
      ...[['tip', 3] as const, ['dot', 2] as const, ['bar', 1] as const, ['base', 1] as const],
    ]);
    expect(rows.find(({ id }) => id === 'deep')).toMatchObject({ expandable: true, icon: null });
    expect(rows.find(({ id }) => id === 'bar')).toMatchObject({ expandable: false });
    expect(markup(editorOn(document), LayerTree)).toContain('data-testid="layer-toggle-cut"');
  });

  it('has a drop target, at any depth, for exactly what moveNodes takes', () => {
    const cases = [
      ...[['r'], ['l'], ['g'], ['hid'], ['star'], ['p'], ['r', 'l', 'g'], ['r', 'inF']],
      ...[['unfit'], ['words'], ['f'], ['icon'], ['use'], ['r', 'words'], ['u2']],
    ];
    const taken: string[][] = [];
    for (const ids of cases) {
      for (const [parent, over, fraction, depth] of [
        ['cut', 'cut', 0.5, 0],
        ['cut', 'bar', 0.9, 1],
        ['deep', 'deep', 0.5, 0],
        ['deep', 'dot', 0.1, 2],
        ['inner', 'inner', 0.5, 0],
        ['inner', 'tip', 0.1, 3],
      ] as const) {
        const result = edit(document, { type: 'moveNodes', ids, parent, index: 0 });
        const name = `${ids.join()} into ${parent} at ${over}`;
        const target = drop(ids, over, fraction, depth);
        if (result.ok) expect(target, name).toMatchObject({ parent });
        else {
          expect([result.code, result.path], name).toEqual(['editor.invalid-parent', '/parent']);
          expect(target, name).toBeNull();
        }
        expect(canLieInBoolean(document, ids), name).toBe(result.ok);
      }
      if (canLieInBoolean(document, ids)) taken.push(ids);
    }
    expect(taken).toEqual(cases.slice(0, 8));
    expect(canLieInBoolean(document, ['nope'])).toBe(false);
    expect(canLieInBoolean(document, [])).toBe(true);
    // A group that holds no source of a boolean takes them all.
    expect(drop(['words'], 'f', 0.5)).toMatchObject({ parent: 'f' });
  });
});

it('V175-N1 Select same leaves out what lies in a group in a boolean', () => {
  const document = scene();
  const same = selectSameActions(document, 'page-1', ['r']).find(
    ({ property }) => property === 'stroke',
  )!;
  expect(same.ids).toEqual(['r', 'p']);
});
