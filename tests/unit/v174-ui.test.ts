// V-174 contract (docs/plans/viz-v174-sections-contract.md), section 9.1, U3: sections in the layer
// list, its drag, the menus, the command search, the property panel and "each artboard".
import type { Command, CommandResult, DocumentV8, Editor } from '@vector-studio/editor-core';
import { PropertyPanel } from '@vector-studio/ui';
import { describe, expect, it } from 'vitest';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import {
  contextMenuItems,
  layerMenuItems,
  type ContextMenuItem,
} from '../../packages/ui/src/context-menu-model.js';
import { artboards } from '../../packages/ui/src/export-model.js';
import { hasIcon } from '../../packages/ui/src/icons.js';
import { layerDropAt } from '../../packages/ui/src/layer-drag.js';
import { layerRows } from '../../packages/ui/src/layer-model.js';
import { KO_MESSAGES } from '../../packages/ui/src/messages.js';
import { stroke, two } from '../support/v129-documents.js';
import { markupOf, sectionsOf } from '../support/v146-panel.js';
import { documentWith, frame, rect } from '../support/v153-colours.js';
import { PLACES, placesDocument, section, studioEditor } from '../support/v174-sections.js';

const PAGE = 'page-1';
const box = (x: number, y: number, width: number, height: number) => ({
  frame: { x, y, width, height },
});
const pick = (editor: Editor, ...ids: string[]) => {
  expect(editor.execute({ type: 'setSelection', ids }).ok).toBe(true);
};
const menuOf = (editor: Editor): Map<string, ContextMenuItem> =>
  new Map(
    contextMenuItems({ snapshot: editor.getSnapshot(), point: { x: 0, y: 0 } })
      .flat()
      .map((item) => [item.testId.slice('context-'.length), item]),
  );
const run = (editor: Editor, id: string): CommandResult | null =>
  menuOf(editor).get(id)!.run!((command) => editor.execute(command));
const entryOf = (editor: Editor, id: string) =>
  commandEntries(editor.getSnapshot()).find((entry) => entry.id === id)!;

describe('V174-P1 the layer list', () => {
  it('shows a section as a container row with its own icon and type name', () => {
    const document = placesDocument();
    const rows = (messages?: typeof KO_MESSAGES) =>
      layerRows(document, PAGE, new Set(['outer', 'inner']), ['inner'], null, messages);
    expect(rows().map(({ id, depth }) => [id, depth])).toEqual([
      ...[['outer', 0] as const, ['inner', 1] as const, ['leaf', 2] as const],
      ...[['dot', 1] as const, ['card', 1] as const, ['free', 0] as const],
    ]);
    expect(rows()[1]).toMatchObject({
      ...{ type: 'section', typeName: 'section', icon: 'section' },
      ...{ expandable: true, expanded: true, selected: true },
    });
    expect(rows(KO_MESSAGES)[1]!.typeName).toBe('섹션');
    expect(rows().filter(({ icon }) => icon !== null)).toHaveLength(2);
    expect(hasIcon('section')).toBe(true);
  });
});

describe('V174-P2 the layer drag', () => {
  const document: DocumentV8 = placesDocument();
  const rows = layerRows(document, PAGE, new Set(['outer', 'inner', 'card']), []);
  const at = (id: string) => rows.findIndex((row) => row.id === id);
  const inside = (moved: string, over: string) =>
    layerDropAt(document, PAGE, rows, new Set([moved]), at(over) + 0.5, 0);

  it('puts a layer, a frame and a section into a section', () => {
    for (const moved of ['free', 'card', 'leaf']) {
      expect(inside(moved, moved === 'leaf' ? 'outer' : 'inner')).toMatchObject({
        kind: 'inside',
        parent: moved === 'leaf' ? 'outer' : 'inner',
      });
    }
    const flat = documentWith({ a: section({}), b: section({}) });
    const two = layerRows(flat, PAGE, new Set(), []);
    expect(layerDropAt(flat, PAGE, two, new Set(['a']), 0.5, 0)).toMatchObject({ parent: 'b' });
  });

  it('shows no target where a section cannot be', () => {
    expect(inside('free', 'card')).toMatchObject({ parent: 'card' });
    expect(inside('inner', 'card')).toBeNull();
    // The gap above `inside` lies in `card`, and so does the one below it at its depth.
    const gap = (moved: string, position: number) =>
      layerDropAt(document, PAGE, rows, new Set([moved]), position, 2);
    expect(gap('free', at('inside') + 0.1)).toMatchObject({ kind: 'gap', parent: 'card' });
    expect(gap('inner', at('inside') + 0.1)).toBeNull();
    // A list with one section among its layers is refused whole.
    const both = new Set(['free', 'inner']);
    expect(layerDropAt(document, PAGE, rows, both, at('card') + 0.5, 0)).toBeNull();
    expect(layerDropAt(document, PAGE, rows, new Set(['inner']), rows.length, 0)).toMatchObject({
      parent: PAGE,
      index: 0,
    });
  });

  it('answers what moveNodes takes: a shown drop is never refused', () => {
    const nested = documentWith({
      ...PLACES(),
      group: { type: 'group', ...box(0, 600, 10, 10), children: { g1: rect(), g2: rect() } },
      shape: two(),
    });
    const all = Object.keys(nested.nodes);
    const open = layerRows(nested, PAGE, new Set(all), []);
    let shown = 0;
    for (const moved of ['outer', 'inner', 'free', 'card']) {
      for (let position = 0; position < open.length; position += 0.25) {
        for (const depth of [0, 1, 2]) {
          const drop = layerDropAt(nested, PAGE, open, new Set([moved]), position, depth);
          if (drop === null) continue;
          shown += 1;
          const { parent, index } = drop;
          const command: Command = {
            type: 'moveNodes',
            ids: [moved],
            parent,
            index,
            order: 'index',
          };
          expect(studioEditor(nested).execute(command), `${moved} ${position}`).toMatchObject({
            ok: true,
          });
        }
      }
    }
    expect(shown).toBeGreaterThan(100);
  });
});

describe('V174-P1 the menus and the command search', () => {
  it('"Wrap in new section" shows for siblings on a ground and runs', () => {
    const editor = studioEditor(placesDocument());
    const shown = (...ids: string[]) => {
      pick(editor, ...ids);
      const item = menuOf(editor).get('section-selection');
      expect(entryOf(editor, 'sectionSelection').disabled, ids.join()).toBe(item === undefined);
      expect(item?.disabled ?? false).toBe(false);
      return item !== undefined;
    };
    expect(shown('free')).toBe(true);
    expect(shown('outer')).toBe(true);
    expect(shown('card', 'dot')).toBe(true);
    expect(shown('inner')).toBe(true);
    expect(shown('inside')).toBe(false);
    expect(shown('free', 'card')).toBe(false);
    pick(editor, 'card', 'dot');
    expect(menuOf(editor).get('section-selection')).toMatchObject({
      ...{ label: 'Wrap in new section', shortcut: null },
    });
    const result = run(editor, 'section-selection');
    const { selection, document } = editor.getSnapshot();
    expect(result).toMatchObject({ ok: true, ids: selection });
    expect(document.nodes[selection[0]!]).toMatchObject({
      ...{ type: 'section', parent: 'outer', children: ['card', 'dot'] },
    });
    // The row's menu holds the same items.
    const row = layerMenuItems(editor.getSnapshot(), () => undefined).flat();
    expect(row.map(({ testId }) => testId)).toContain('context-section-selection');
  });

  it('"Ungroup" releases the content of a section and selects it', () => {
    const editor = studioEditor(placesDocument());
    pick(editor, 'outer');
    expect(run(editor, 'ungroup')).toMatchObject({ ok: true });
    const { selection, document } = editor.getSnapshot();
    expect(selection).toEqual(['card', 'dot', 'inner']);
    expect(document.nodes.outer).toBeUndefined();
  });

  const SELECTIONS = [
    ['outer'],
    ['inner', 'dot'],
    ['outer', 'free'],
    ['outer', 'lined'],
    ['outer', 'auto', 'shape'],
    ['outer', 'laid'],
  ];
  const mixed = () =>
    documentWith({
      ...PLACES(),
      shape: two(),
      auto: frame({}, box(0, 600, 50, 50)),
      lined: rect(undefined, { ...box(0, 700, 50, 50), stroke: stroke(4) }),
      laid: frame({ cell: rect() }, box(0, 800, 50, 50)),
    });
  /** An editor with `ids` selected, where `laid` is a frame with auto layout. */
  const withSelected = (document: DocumentV8, ids: readonly string[]) => {
    const editor = studioEditor(document);
    expect(editor.execute({ type: 'addAutoLayout', ids: ['laid'] }).ok).toBe(true);
    pick(editor, ...ids);
    return editor;
  };
  // What needs the canvas's size, or something to paste.
  const SKIPPED = /^(?:paste.*|copy-?as.*|zoom.*|placeImage)$/iu;

  it('no enabled item is refused for a section, alone or beside other layers', () => {
    const document = mixed();
    for (const ids of SELECTIONS) {
      const items = menuOf(withSelected(document, ids));
      const enabled = [...items].filter(([, item]) => !item.disabled).map(([id]) => id);
      expect(enabled).toContain('duplicate');
      for (const id of enabled) {
        if (SKIPPED.test(id)) continue;
        const result = run(withSelected(document, ids), id);
        expect(result === null || result.ok, `${ids.join()} ${id}`).toBe(true);
      }
      const states = Object.fromEntries([...items].map(([id, item]) => [id, item.disabled]));
      expect(states, ids.join()).toMatchObject({
        ...{ 'flip-horizontal': true, 'flip-vertical': true, 'rotate-right': true },
        ...{ 'rotate-left': true, group: true, 'frame-selection': true, mask: true },
        ...{ 'create-symbol': true },
        ...(ids.includes('lined') ? { 'outline-stroke': true } : {}),
        ...(ids.includes('auto') ? { 'fit-frame': true, flatten: false } : {}),
      });
    }
  });

  it('no enabled entry of the search is refused either', () => {
    const document = mixed();
    for (const ids of SELECTIONS) {
      const entries = commandEntries(withSelected(document, ids).getSnapshot());
      for (const { id, disabled } of entries) {
        // "Simplify path" is enabled, and refused, for every layer that is no path.
        if (disabled || SKIPPED.test(id) || id === 'simplify') continue;
        const editor = withSelected(document, ids);
        const result = entryOf(editor, id).run((command) => editor.execute(command));
        expect(result === null || result.ok, `${ids.join()} ${id}`).toBe(true);
      }
      for (const action of ['group', 'frameSelection', 'outlineStroke', 'create-symbol']) {
        expect(entries.find(({ id }) => id === action)!.disabled, action).toBe(true);
      }
      expect(entries.find(({ id }) => id === 'simplify')!.disabled).toBe(false);
      expect(entries.find(({ id }) => id === 'flatten')!.disabled).toBe(!ids.includes('shape'));
    }
  });

  it('the search disables what its action leaves undone, and lists the tool', () => {
    const editor = studioEditor(placesDocument());
    const state = () =>
      ['flip-horizontal', 'rotate90-right', 'fitFrame', 'ungroup'].map(
        (id) => entryOf(editor, id).disabled,
      );
    pick(editor, 'outer');
    expect(state()).toEqual([true, true, true, false]);
    // The action takes the rest of the selection, as its key does.
    pick(editor, 'outer', 'free');
    expect(state()).toEqual([false, false, true, false]);
    pick(editor, 'free');
    expect(state().slice(0, 2)).toEqual([false, false]);
    expect(entryOf(editor, 'setTool-section')).toMatchObject({
      ...{ label: 'Section', shortcut: 'Shift+S', disabled: false },
    });
  });
});

describe('V174-P3 the property panel', () => {
  const panel = (...ids: string[]) => {
    const editor = studioEditor(
      documentWith({
        ...PLACES({ card: { fills: [] } }),
        ...{ shape: two(), auto: frame({}, box(0, 600, 50, 50)) },
        lone: rect(undefined, box(0, 700, 50, 50)),
      }),
    );
    pick(editor, ...ids);
    return sectionsOf(markupOf(editor, PropertyPanel));
  };
  const LEGENDS = ['Align', 'Transform', 'Layer', 'Fill', 'Stroke'];
  const named = (sections: ReturnType<typeof panel>, legend: string) =>
    sections
      .find((entry) => entry.legend === legend)!
      .controls.map((line) => /"([^"]*)"/u.exec(line)![1]);

  it('shows only what a section has, alone and beside other layers', () => {
    for (const ids of [
      ['outer'],
      ['inner'],
      ['outer', 'inner'],
      ['outer', 'free'],
      ['card', 'inner'],
    ]) {
      const sections = panel(...ids);
      expect(
        sections.map(({ legend }) => legend),
        ids.join(),
      ).toEqual(LEGENDS);
      expect(named(sections, 'Transform')).toEqual(['X', 'Y', 'W', 'H']);
      expect(named(sections, 'Layer')).toEqual(['Name', 'Visible', 'Visible variable']);
    }
    for (const ids of [
      ['outer', 'auto'],
      ['outer', 'shape'],
      ['free', 'lone', 'outer'],
    ]) {
      expect(
        panel(...ids).map(({ legend }) => legend),
        ids.join(),
      ).toEqual(LEGENDS);
    }
  });

  it('offers a layer in a section what one on the page is offered', () => {
    const shape = (sections: ReturnType<typeof panel>) =>
      sections.map(({ legend, controls }) => [
        legend,
        controls.map((line) => line.replace(/ = .*$/u, '')),
      ]);
    expect(shape(panel('card'))).toEqual(shape(panel('auto')));
    expect(panel('card').map(({ legend }) => legend)).not.toContain('Constraints');
  });
});

describe('V174-P5 each artboard', () => {
  it('takes the visible frames of the page and of its sections, not those in frames', () => {
    const document = documentWith({
      first: frame({ deep: frame({}) }),
      outer: section({
        second: frame({}),
        gone: frame({}, { visible: false }),
        inner: section({ third: frame({}) }),
        shut: section({ unseen: frame({}) }, { visible: false }),
      }),
      plain: rect(),
    });
    expect(artboards(document, PAGE)).toEqual(['first', 'second', 'third']);
    expect(artboards(document, 'no page')).toEqual([]);
  });
});
