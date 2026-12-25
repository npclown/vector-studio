import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { EditorProvider } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CanvasContextMenu } from '../../packages/ui/src/context-menu.js';
import {
  contextMenuItems,
  layerMenuItems,
  withSubmenus,
  type ContextMenuItem,
  type ContextMenuModel,
} from '../../packages/ui/src/context-menu-model.js';

// V-117 contract (docs/plans/viz-v117-menu-submenus-contract.md), V117-A01 and A02: the folding
// of the flat menus into submenus as a pure function against a real editor, and the markup of
// the closed submenu items.

const frame = { x: 10, y: 20, width: 30, height: 40 };
const point = { x: 0, y: 0 };

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code}`);
  return result.ids;
}

/** Two stroked squares that overlap, both selected: every group of the menu has items. */
function editor(): Editor {
  const target = createEditor({ ids: createCounterIdSource('n') });
  const ids = [0, 1].map(
    (at) =>
      ok(target, {
        type: 'createRectangle',
        frame: { ...frame, x: 10 + at * 10 },
        name: `s${at}`,
      })[0]!,
  );
  ok(target, {
    type: 'setStyle',
    ids,
    style: { stroke: { color: { r: 0, g: 0, b: 0, a: 1 }, width: 4 } },
  });
  ok(target, { type: 'setSelection', ids });
  return target;
}

const ids = (model: ContextMenuModel) => model.map((group) => group.map((entry) => entry.testId));
const leaves = (model: ContextMenuModel): ContextMenuItem[] =>
  model.flat().flatMap((entry) => entry.children ?? [entry]);

describe('V117-A01 the flat menu folds into submenus', () => {
  it('keeps every item once, with its own state, and shortens the menu', () => {
    const target = editor();
    const flat = contextMenuItems({ snapshot: target.getSnapshot(), point });
    const shown = withSubmenus(flat);
    expect(
      leaves(shown)
        .map((entry) => entry.testId)
        .sort(),
    ).toEqual(
      flat
        .flat()
        .map((entry) => entry.testId)
        .sort(),
    );
    for (const entry of leaves(shown)) expect(flat.flat()).toContain(entry);
    expect(flat.flat().length).toBeGreaterThan(24);
    expect(shown.flat().length).toBeLessThanOrEqual(18);
    expect(ids(shown)).toEqual([
      ['context-copy', 'context-cut', 'context-paste', 'context-duplicate', 'context-delete'],
      ['context-sub-copy-paste-as', 'context-sub-arrange', 'context-sub-path'],
      ['context-group', 'context-frame-selection', 'context-ungroup', 'context-mask'],
      ['context-auto-layout-add'],
      ['context-visibility', 'context-lock'],
      ['context-sub-component'],
      ['context-zoom-selection'],
    ]);
  });

  it('puts the items of several groups under one item, in their order', () => {
    const target = editor();
    const shown = withSubmenus(contextMenuItems({ snapshot: target.getSnapshot(), point }));
    const children = (id: string) =>
      shown
        .flat()
        .find((entry) => entry.testId === `context-sub-${id}`)!
        .children!.map((entry) => entry.testId);
    expect(children('copy-paste-as')).toEqual([
      'context-copy-as-png',
      'context-copy-as-svg',
      'context-copy-style',
      'context-paste-style',
    ]);
    expect(children('arrange')).toEqual([
      'context-front',
      'context-forward',
      'context-backward',
      'context-back',
      'context-flip-horizontal',
      'context-flip-vertical',
    ]);
    expect(children('path')).toEqual([
      'context-outline-stroke',
      'context-boolean-union',
      'context-boolean-subtract',
      'context-boolean-intersect',
      'context-boolean-exclude',
    ]);
    expect(children('component')).toEqual([
      'context-create-symbol',
      'context-create-instance',
      'context-detach',
      'context-combine-variants',
    ]);
  });

  it('has "Select same" for one layer, and the layer menu keeps Rename in its own group', () => {
    const target = editor();
    ok(target, { type: 'setSelection', ids: [target.getSnapshot().selection[0]!] });
    const shown = withSubmenus(layerMenuItems(target.getSnapshot(), () => undefined));
    expect(ids(shown).slice(0, 3)).toEqual([
      ['context-copy', 'context-cut', 'context-duplicate', 'context-delete'],
      ['context-rename'],
      [
        'context-sub-copy-paste-as',
        'context-sub-select-same',
        'context-sub-arrange',
        'context-sub-path',
      ],
    ]);
    expect(shown.flat().length).toBeLessThanOrEqual(18);
  });

  it('disables a submenu item only when every item under it is disabled', () => {
    const entry = (testId: string, disabled: boolean): ContextMenuItem => ({
      testId,
      label: testId,
      shortcut: null,
      disabled,
      run: disabled ? null : () => null,
    });
    const [group] = withSubmenus([
      [entry('context-create-symbol', true), entry('context-detach', true)],
      [entry('context-front', true), entry('context-back', false)],
    ]);
    expect(group!.map(({ testId, disabled, run }) => [testId, disabled, run])).toEqual([
      ['context-sub-component', true, null],
      ['context-sub-arrange', false, null],
    ]);
  });

  it('leaves a menu without such items as it is', () => {
    const target = createEditor({ ids: createCounterIdSource('n') });
    const flat = contextMenuItems({ snapshot: target.getSnapshot(), point });
    expect(withSubmenus(flat)).toEqual(flat);
    expect(withSubmenus([])).toEqual([]);
  });
});

describe('V117-A02 the markup of the menu', () => {
  it('shows a submenu item closed, with its popup role, and none of its items', () => {
    const html = renderToString(
      createElement(
        EditorProvider,
        { editor: editor() },
        createElement(CanvasContextMenu, {
          at: { left: 10, top: 10, point },
          onClose: () => undefined,
        }),
      ),
    );
    expect(html).toMatch(
      /role="menuitem" class="vs-menu-item" data-testid="context-sub-arrange" tabindex="-1" aria-haspopup="menu" aria-expanded="false"/u,
    );
    expect(html).toContain('Copy/Paste as');
    expect(html).not.toContain('context-front');
    expect(html).not.toContain('vs-submenu');
    expect(html.match(/role="menuitem"/gu)).toHaveLength(17);
    // A plain item carries no popup attributes.
    expect(html).toMatch(/data-testid="context-copy" tabindex="-1"><span>Copy</u);
  });
});
