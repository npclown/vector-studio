import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { EditorProvider, EditorToolbar, LayerTree, PropertySections } from '@vector-studio/ui';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { alignEnabled } from '../../packages/ui/src/align-model.js';
import { offersCrop } from '../../packages/ui/src/appearance-model.js';
import { booleanSign } from '../../packages/ui/src/boolean-model.js';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import {
  contextMenuItems,
  layerMenuItems,
  withSubmenus,
} from '../../packages/ui/src/context-menu-model.js';
import { draggedNodes, layerDropAt } from '../../packages/ui/src/layer-drag.js';
import { layerRows } from '../../packages/ui/src/layer-model.js';
import { limitFields, resizingSection } from '../../packages/ui/src/layout-model.js';
import { refusalText } from '../../packages/ui/src/property-model.js';
import { selectSameActions } from '../../packages/ui/src/select-same-model.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { documentOf, nodeOf, ok } from '../support/v122-nested.js';
import {
  after,
  box,
  documentWith,
  fill,
  pathSpec,
  stroke,
  two,
} from '../support/v129-documents.js';
import { editorOn, PAGE } from '../support/v129-oracle.js';

// V-129 unit U4 (docs/plans/viz-v129-editable-booleans-contract.md), V129-A13: a boolean in the
// layer list, the panel, the toolbar, the menus, the command search and the shortcut list.

const OPS = ['union', 'subtract', 'intersect', 'exclude'] as const;
const at = { x: 0, y: 0 };
const select = (editor: Editor, ...ids: string[]) => ok(editor, { type: 'setSelection', ids });
const markup = (editor: Editor, part: Parameters<typeof createElement>[0]) =>
  renderToString(createElement(EditorProvider, { editor } as never, createElement(part)));
const legends = (html: string) =>
  [...html.matchAll(/<legend[^>]*>([^<]*)<\/legend>/gu)].map((match) => match[1]);

/** Two booleans, a rectangle, a text-like ineligible frame, a path and a group. */
const scene = () =>
  editorOn(
    documentWith({
      b1: two({ fills: [fill(0.25)], stroke: stroke(2) }),
      b2: { ...two(), children: { c: { fills: [fill(1)], stroke: stroke(3) } } },
      r: { ...box(300, 0, 40, 40), fills: [fill(1)], stroke: stroke(3) },
      r2: { ...box(320, 0, 40, 40), fills: [fill(0.25)], stroke: stroke(2) },
      p: pathSpec({ ...box(400, 0, 40, 40) }),
      f: { type: 'frame', ...box(0, 400, 50, 50), children: {} },
    }),
  );
const menu = (editor: Editor) => {
  const items = contextMenuItems({ snapshot: editor.getSnapshot(), point: at }).flat();
  return new Map(items.map((entry) => [entry.testId.replace('context-', ''), entry]));
};
const opOf = (editor: Editor, id: string) => {
  const node = nodeOf(editor, id);
  return node.type === 'boolean' ? node.op : node.type;
};

describe('V129-F2 the signs of a boolean that draws nothing', () => {
  const SENTENCES = {
    allHidden: 'The shapes leave nothing to draw',
    failClosed: 'These shapes cannot be combined as they are; move or reshape one',
    heavy: 'Too many curves to combine',
  };

  it('mark its layer row and stand in its panel, one sentence for each state', () => {
    for (const [id, sentence] of Object.entries(SENTENCES)) {
      const editor = editorOn(PAGE);
      ok(editor, { type: 'setActivePage', id: id === 'heavy' ? 'page-2' : 'page-1' });
      expect(booleanSign(editor.booleanState(id))).toBe(sentence);
      const row = markup(editor, LayerTree);
      if (id !== 'failClosed') expect(row).toContain(`data-testid="layer-sign-${id}"`);
      expect(row).toContain(`role="img" title="${sentence}" aria-label="${sentence}"`);
      select(editor, id);
      expect(markup(editor, PropertySections)).toMatch(
        new RegExp(`data-testid="property-boolean-sign"[^>]*>${sentence}<`, 'u'),
      );
    }
  });

  it('are absent for one that draws, for its sources and for other layers', () => {
    const editor = scene();
    expect(markup(editor, LayerTree)).not.toContain('layer-sign');
    for (const id of ['b1', 'a', 'r']) {
      select(editor, id);
      expect(markup(editor, PropertySections)).not.toContain('property-boolean-sign');
      expect(booleanSign(editor.booleanState(id))).toBeNull();
    }
  });
});

describe('V129-L1 the layer list', () => {
  const rowsOf = (editor: Editor, ...open: string[]) => {
    const { document, activePage, selection } = editor.getSnapshot();
    return layerRows(document, activePage, new Set(open), selection);
  };

  it('shows the icon of the operation, and opens a boolean to its sources', () => {
    const editor = scene();
    for (const op of OPS) {
      ok(editor, { type: 'setNodeProps', id: 'b1', props: { op } });
      const row = rowsOf(editor).find(({ id }) => id === 'b1')!;
      expect(row).toMatchObject({ icon: `boolean-${op}`, expandable: true, typeName: 'boolean' });
      expect(markup(editor, LayerTree)).toMatch(
        new RegExp(`data-testid="layer-icon-b1" data-icon="boolean-${op}"`, 'u'),
      );
    }
    const open = rowsOf(editor, 'b1');
    expect(open.filter(({ depth }) => depth === 1).map(({ id }) => id)).toEqual(['b', 'a']);
    expect(open.find(({ id }) => id === 'a')).toMatchObject({ icon: null });
  });

  it('has a drop target in it for a shape and a boolean, and none for another layer', () => {
    const editor = scene();
    const { document, activePage } = editor.getSnapshot();
    const rows = rowsOf(editor, 'b1');
    const drop = (ids: string[], over: string, fraction: number) => {
      const moved = draggedNodes(document, ids, ids[0]!);
      const index = rows.findIndex(({ id }) => id === over);
      return layerDropAt(document, activePage, rows, moved, index + fraction, 1);
    };
    for (const id of ['r', 'p', 'b2']) {
      expect(drop([id], 'b1', 0.5)).toMatchObject({ kind: 'inside', parent: 'b1' });
      expect(drop([id], 'b', 0.9)).toMatchObject({ kind: 'gap', parent: 'b1' });
    }
    for (const ids of [['f'], ['r', 'f']]) {
      expect(drop(ids, 'b1', 0.5)).toBeNull();
      expect(drop(ids, 'b', 0.9)).toBeNull();
    }
    expect(editor.execute({ type: 'moveNodes', ids: ['f'], parent: 'b1', index: 0 })).toMatchObject(
      {
        code: 'editor.invalid-parent',
      },
    );
  });
});

describe('V129-L3 the panel', () => {
  it("shows the operation, a path's sections and Flatten for one boolean", () => {
    const editor = scene();
    select(editor, 'b1');
    const html = markup(editor, PropertySections);
    const pattern = /<select[^>]*data-testid="property-boolean-operation"[^>]*>(.*?)<\/select>/u;
    const [field, options] = pattern.exec(html)!;
    expect(field).toContain('aria-label="Operation"');
    const names = [...options!.matchAll(/<option value="(\w+)"[^>]*>(\w+)</gu)];
    expect(names.map((match) => match.slice(1))).toEqual([
      ['union', 'Union'],
      ['subtract', 'Subtract'],
      ['intersect', 'Intersect'],
      ['exclude', 'Exclude'],
    ]);
    expect(options).toContain('<option value="subtract" selected');
    expect(html).toMatch(/data-testid="property-flatten"[^>]* title="Flatten \(Ctrl\+E\)"/u);
    expect(html).not.toContain('property-boolean-union');
    select(editor, 'p');
    const shape = legends(markup(editor, PropertySections)).filter((name) => name !== 'Path');
    expect(legends(html).filter((name) => name !== 'Boolean')).toEqual(shape);
    expect(html).not.toMatch(/radius|radii/iu);
  });

  it('shows the size of the selection box, which is what the result fills', () => {
    const editor = editorOn(PAGE);
    select(editor, 'intersect');
    const [nw, ne, se] = editor.query({ type: 'handles' })!.corners;
    const width = Math.hypot(ne.x - nw.x, ne.y - nw.y);
    const height = Math.hypot(se.x - ne.x, se.y - ne.y);
    expect(width).toBeLessThan(nodeOf(editor, 'intersect').frame.width - 1);
    const html = markup(editor, PropertySections);
    const value = (label: string) =>
      Number(new RegExp(`aria-label="${label}"[^>]*value="([^"]*)"`, 'u').exec(html)?.[1]);
    expect(value('W')).toBeCloseTo(width, 2);
    expect(value('H')).toBeCloseTo(height, 2);
  });

  it('has no "Crop image" for its image fill, which the command refuses too (E6)', () => {
    const document = after(PAGE, { type: 'setImagePaint', ids: ['pictured'], scaleMode: 'fill' });
    const editor = editorOn(document);
    expect(offersCrop(document, nodeOf(editor, 'pictured'))).toBe(false);
    expect(editor.execute({ type: 'enterImageCrop', id: 'pictured' }).ok).toBe(false);
    const path = after(document, { type: 'flattenNodes', ids: ['pictured'] });
    expect(offersCrop(path, path.nodes.pictured!)).toBe(true);
  });

  it('offers Flatten alone for a selection that only holds a boolean', () => {
    const editor = scene();
    select(editor, 'b1', 'f');
    const html = markup(editor, PropertySections);
    expect(html).toContain('property-flatten');
    expect(html).not.toMatch(/property-boolean-/u);
    select(editor, 'r');
    expect(legends(markup(editor, PropertySections))).not.toContain('Boolean');
  });

  it('takes it as a group in auto layout and for the align buttons', () => {
    const editor = editorOn(PAGE);
    const document = documentOf(editor);
    const node = nodeOf(editor, 'inRow');
    const none = { align: false, distribute: false, tidy: false };
    expect(alignEnabled(document, ['k5a'])).toEqual(none);
    expect(limitFields(document, [node])).toBeNull();
    const fills = JSON.stringify(resizingSection(document, [node]));
    expect(fills).toContain('{"value":"fill","enabled":false}');
  });
});

describe('V129-L4 the toolbar', () => {
  const button = (editor: Editor, op: string) =>
    new RegExp(`<button[^>]*data-testid="boolean-${op}"[^>]*>`, 'u').exec(
      markup(editor, EditorToolbar),
    )![0];

  it('has its four buttons on for shapes to combine and for one boolean, whose own is pressed', () => {
    const editor = scene();
    select(editor, 'r', 'b1');
    for (const op of OPS) {
      expect(button(editor, op)).not.toMatch(/disabled|aria-pressed/u);
    }
    select(editor, 'b1');
    for (const op of OPS) {
      expect(button(editor, op)).toContain(`aria-pressed="${op === 'subtract'}"`);
      expect(button(editor, op)).not.toContain('disabled');
    }
    for (const ids of [['r'], ['r', 'f'], []]) {
      select(editor, ...ids);
      for (const op of OPS) expect(button(editor, op)).toContain('disabled');
    }
  });
});

describe('V129-L4 the menus', () => {
  it('change the operation of one selected boolean, whose own is greyed', () => {
    const editor = scene();
    select(editor, 'b1');
    expect(menu(editor).get('boolean-subtract')!.run).toBeNull();
    for (const op of ['union', 'intersect', 'exclude'] as const) {
      menu(editor).get(`boolean-${op}`)!.run!((command) => editor.execute(command));
      expect(opOf(editor, 'b1')).toBe(op);
      expect(editor.getSnapshot().selection).toEqual(['b1']);
    }
  });

  it('release it with Ungroup, in the canvas menu and in the layer menu', () => {
    for (const items of [
      (editor: Editor) => menu(editor).get('ungroup')!,
      (editor: Editor) =>
        layerMenuItems(editor.getSnapshot(), () => undefined)
          .flat()
          .find(({ testId }) => testId === 'context-ungroup')!,
    ]) {
      const editor = scene();
      select(editor, 'b1');
      expect(items(editor)).toMatchObject({ label: 'Ungroup' });
      items(editor).run!((command) => editor.execute(command));
      expect(documentOf(editor).nodes.b1).toBeUndefined();
      expect(nodeOf(editor, 'a').parent).toBe('page-1');
      expect(editor.getSnapshot().selection).toEqual(['a', 'b']);
    }
  });

  it('have Flatten in the Path submenu, for the booleans of the selection alone', () => {
    const editor = scene();
    select(editor, 'r', 'b1', 'f');
    const path = withSubmenus(contextMenuItems({ snapshot: editor.getSnapshot(), point: at }))
      .flat()
      .find(({ testId }) => testId === 'context-sub-path');
    expect(JSON.stringify(path)).toContain('context-flatten');
    expect(menu(editor).has('boolean-union')).toBe(false);
    expect(menu(editor).get('flatten')).toMatchObject({ label: 'Flatten', shortcut: 'Ctrl+E' });
    menu(editor).get('flatten')!.run!((command) => editor.execute(command));
    expect([opOf(editor, 'b1'), opOf(editor, 'r'), opOf(editor, 'b2')]).toEqual([
      'path',
      'rectangle',
      'subtract',
    ]);
    // Two that qualify show the four items beside it.
    select(editor, 'r', 'b2');
    expect([...menu(editor).keys()].filter((id) => /^(?:boolean-|flatten)/u.test(id))).toEqual([
      ...OPS.map((op) => `boolean-${op}`),
      'flatten',
    ]);
    select(editor, 'r', 'r2');
    expect(menu(editor).has('flatten')).toBe(false);
  });

  it('leave Outline stroke out for a boolean and its sources (E6)', () => {
    const editor = scene();
    const offered = (...ids: string[]) => {
      select(editor, ...ids);
      return menu(editor).has('outline-stroke');
    };
    expect(offered('r')).toBe(true);
    expect(offered('b1')).toBe(false);
    expect(offered('a')).toBe(false);
    ok(editor, { type: 'groupNodes', ids: ['b1', 'p'], kind: 'group' });
    expect(offered('n1')).toBe(false);
  });

  it('offer Simplify for a path among the sources, and not for the boolean around it (E6)', () => {
    const editor = editorOn(PAGE);
    const offered = (id: string) => {
      select(editor, id);
      return menu(editor).has('simplify');
    };
    expect(offered('openPath-a')).toBe(true);
    expect(offered('openPath')).toBe(false);
    ok(editor, { type: 'groupNodes', ids: ['openPath'], kind: 'group' });
    expect(offered('n1')).toBe(false);
  });
});

describe('V129-L4 the command search and the shortcut list', () => {
  const entry = (editor: Editor) =>
    commandEntries(editor.getSnapshot()).find(({ label }) => label === 'Flatten')!;

  it('grey Flatten without a selected boolean', () => {
    const editor = scene();
    for (const ids of [[], ['r', 'p'], ['a']]) {
      select(editor, ...ids);
      expect(entry(editor)).toMatchObject({ disabled: true });
    }
    select(editor, 'r', 'b1');
    expect(entry(editor)).toMatchObject({ disabled: false, shortcut: 'Ctrl+E' });
  });

  it('name it after the operations', () => {
    const { rows } = shortcutGroups(scene().getSnapshot().keymap).find(({ rows: all }) =>
      all.some(({ label }) => label === 'Flatten'),
    )!;
    const names = rows.map(({ label }) => label);
    expect(names[names.indexOf('Exclude') + 1]).toBe('Flatten');
    expect(rows.find(({ label }) => label === 'Flatten')!.chords).toEqual(['Ctrl+E']);
  });
});

describe('V129-L4 the notices of a refusal', () => {
  it('name booleans among the shapes and both limits', () => {
    const editor = editorOn(PAGE);
    const text = (command: Command) => refusalText(editor.execute(command));
    expect(text({ type: 'booleanNodes', ids: ['union', 'row'], op: 'union' })).toBe(
      'Boolean needs two or more visible layers (rectangle, ellipse, path, star, line, boolean, or a group of these) with the same parent, none of them a mask',
    );
    expect(text({ type: 'flattenNodes', ids: ['heavy'] })).toBe(
      'Too complex for a boolean (over 4,096 segments or 16,384 intersections)',
    );
    expect(text({ type: 'flattenNodes', ids: ['allHidden'] })).toBe(
      'The boolean result is empty, so nothing changed',
    );
    expect(text({ type: 'flattenNodes', ids: ['failClosed'] })).toBe(
      'The boolean operation failed, so nothing changed',
    );
  });
});

describe('V129-L5 select same', () => {
  it('leaves the sources out, and takes the boolean as a path', () => {
    const editor = scene();
    const same = (id: string, property: string) => {
      const { document, activePage } = editor.getSnapshot();
      return selectSameActions(document, activePage, [id]).find(
        (action) => action.property === property,
      )!.ids;
    };
    // `a` and `c` have the paint of `r` and do not show it; `b1` shows that of `r2`.
    expect(same('r', 'fill')).toBeNull();
    expect(same('r', 'stroke')).toBeNull();
    expect(same('r2', 'stroke')).toEqual(['r2', 'b1']);
    expect(same('b1', 'fill')).toEqual(['b1', 'r2', 'b2']);
  });
});
