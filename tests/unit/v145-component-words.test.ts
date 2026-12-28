import { createElement, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CommandResult, Editor } from '../../packages/editor-core/src/index.js';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import { componentNotice } from '../../packages/ui/src/component-model.js';
import {
  contextMenuItems,
  layerMenuItems,
  withSubmenus,
} from '../../packages/ui/src/context-menu-model.js';
import {
  CommandSearch,
  ComponentList,
  EditorProvider,
  EditorToolbar,
  LayerTree,
  PageList,
  PropertyPanel,
  ShortcutList,
  StylesPanel,
  ToolbarPrimaryRow,
  ToolbarSecondaryRow,
} from '../../packages/ui/src/index.js';
import { refusalText } from '../../packages/ui/src/property-model.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { box, editorOf, frame, nodeIn, ok, rect } from '../support/v78-layout-documents.js';
import { documentOf, editorOn } from '../support/v122-nested.js';
import { base } from '../support/v122-properties.js';

// V-145 contract (docs/plans/viz-v145-component-words-keys-contract.md), V145-A01.

const markup = (editor: Editor, component: ComponentType, props: object = {}) =>
  renderToString(
    createElement(
      EditorProvider,
      { editor },
      createElement(component as ComponentType<object>, props),
    ),
  );

/** What a user reads or hears in `html`: the text, tooltips, names, hints and option words. */
function words(html: string): string {
  const spoken = [...html.matchAll(/ (?:title|aria-label|placeholder|alt|label)="([^"]*)"/gu)];
  const text = html.replace(/<style[^>]*>.*?<\/style>/gsu, '').replace(/<[^>]*>/gu, '\n');
  return [text, ...spoken.map((match) => match[1])].join('\n');
}

const PARTS: readonly (readonly [string, ComponentType, object])[] = [
  ['toolbar', EditorToolbar, {}],
  ['row 1', ToolbarPrimaryRow, {}],
  ['row 2', ToolbarSecondaryRow, {}],
  ['layers', LayerTree as ComponentType, { search: true, rowMenu: true }],
  ['pages', PageList, {}],
  ['properties', PropertyPanel, {}],
  ['styles', StylesPanel, {}],
  ['components', ComponentList, {}],
  ['shortcuts', ShortcutList as ComponentType, {}],
  ['commands', CommandSearch as ComponentType, { onRun: () => undefined }],
];

describe('V145-A01 words', () => {
  // A component, a set, a variant, an instance, a layer of a component, several, and nothing.
  const selections = [['button'], ['chips'], ['chipL'], ['one'], ['label'], ['button', 'star'], []];

  it.each(PARTS)('the %s never say "symbol"', (_, component, props) => {
    const editor = editorOn(base());
    for (const ids of selections) {
      ok(editor, { type: 'setSelection', ids });
      expect(words(markup(editor, component, props)), ids.join()).not.toMatch(/symbol/iu);
    }
  });

  it('nor do the menus and the command search', () => {
    const editor = editorOn(base());
    for (const ids of selections) {
      ok(editor, { type: 'setSelection', ids });
      const snapshot = editor.getSnapshot();
      const menus = [
        withSubmenus(contextMenuItems({ snapshot, point: { x: 0, y: 0 } })),
        layerMenuItems(snapshot, () => undefined),
      ];
      const labels = [
        ...menus.flatMap((menu) =>
          menu.flat().flatMap((item) => [item.label, ...(item.children ?? []).map((c) => c.label)]),
        ),
        ...commandEntries(snapshot).flatMap(({ label, group }) => [label, group]),
      ];
      expect(labels.filter((label) => /symbol/iu.test(label))).toEqual([]);
    }
  });

  it('name each place, with the key', () => {
    const editor = editorOn(base());
    ok(editor, { type: 'setSelection', ids: ['button'] });
    const snapshot = editor.getSnapshot();
    expect(markup(editor, EditorToolbar)).toContain('title="Create component (Ctrl+Alt+K)"');
    expect(markup(editor, EditorToolbar)).toContain('title="Hand (H)"');
    expect(words(markup(editor, PropertyPanel))).toContain('Main component');
    expect(words(markup(editor, LayerTree as ComponentType))).toMatch(/\ncomponent\n/u);
    expect(words(markup(editor, LayerTree as ComponentType))).toMatch(/\ncomponent set\n/u);
    const item = contextMenuItems({ snapshot, point: { x: 0, y: 0 } })
      .flat()
      .find(({ testId }) => testId === 'context-create-symbol');
    expect(item).toMatchObject({ label: 'Create component', shortcut: 'Ctrl+Alt+K' });
    const entries = commandEntries(snapshot).filter(({ label }) => label === 'Create component');
    expect(entries).toMatchObject([{ id: 'create-symbol', shortcut: 'Ctrl+Alt+K' }]);
    const chords = (name: string) =>
      shortcutGroups(snapshot.keymap)
        .flatMap(({ rows }) => rows)
        .filter(({ label }) => label === name)
        .map((row) => row.chords);
    expect(chords('Hand')).toEqual([['H']]);
    expect(chords('Create component')).toEqual([['Ctrl+Alt+K']]);
    // The two chords of a key read the same.
    expect(chords('Increase text size')).toEqual([['Ctrl+Shift+.']]);
    expect(chords('Decrease text size')).toEqual([['Ctrl+Shift+,']]);
  });

  it('names a wrapped component "Component", and leaves a frame its name (W2)', () => {
    const editor = editorOf([
      rect('a', 'p1', box(0, 0, 10, 10)),
      frame('f', 'p1', box(50, 0, 10, 10), []),
    ]);
    const [made] = ok(editor, { type: 'createSymbol', ids: ['a'] });
    expect(nodeIn(editor, made!).name).toBe('Component');
    ok(editor, { type: 'createSymbol', ids: ['f'] });
    expect(nodeIn(editor, 'f')).toMatchObject({ type: 'symbol', name: 'f' });
  });

  it('gives a refusal a sentence (W3)', () => {
    const editor = editorOn(base());
    const nested = editor.execute({ type: 'createSymbol', ids: ['label'] });
    expect(nested).toMatchObject({ ok: false, code: 'editor.nested-symbol' });
    expect(refusalText(nested)).toBe(
      'A component cannot be inside another component. Use an instance of it.',
    );
    const wrong = editor.execute({ type: 'createInstance', symbol: 'label' });
    expect(wrong).toMatchObject({ ok: false, code: 'editor.not-a-symbol' });
    expect(refusalText(wrong)).toBe('This needs a component.');
    const refused = (code: string) => componentNotice({ ok: false, code } as CommandResult);
    expect(refused('document.symbol-cycle')).toBe('A component cannot contain itself.');
    expect(refused('editor.symbol-cycle')).toBe('A component cannot contain itself.');
    expect(refused('document.invalid-symbol')).toBe('A component in this content is not valid.');
    expect(refused('editor.unknown-node')).toBeNull();
    expect(documentOf(editor).nodes.button).toMatchObject({ type: 'symbol' });
  });
});
