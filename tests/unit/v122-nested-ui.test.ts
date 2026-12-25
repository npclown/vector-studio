import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { insertComponentCommand } from '../../packages/ui/src/component-model.js';
import { refusalText as menuRefusal } from '../../packages/ui/src/context-menu.js';
import { addEffectCommand } from '../../packages/ui/src/effects-model.js';
import { layerDropCommand } from '../../packages/ui/src/layer-drag.js';
import { refusalText } from '../../packages/ui/src/property-model.js';
import {
  effectOverrideCommand,
  instanceLayers,
  layerControls,
  opacityOverrideCommand,
  resetLayerAction,
  visibleOverrideCommand,
} from '../../packages/ui/src/variant-model.js';
import { documentOf, editorOn, fixtureText, nodeOf, ok } from '../support/v122-nested.js';

// V-122 unit U3 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, section 7,
// V122-U1): the studio's models for an instance inside a component.

const SENTENCE = 'A component cannot contain itself.';
const levels = () => editorOn(JSON.parse(fixtureText('three-levels.json')));
/** The Components list's press on component `id`. */
const insert = (editor: Editor, id: string) =>
  insertComponentCommand(documentOf(editor), id, editor.getSnapshot());

describe('V122-U1 the Components list while a component is entered', () => {
  it('places the instance inside that component', () => {
    const editor = levels();
    expect(insert(editor, 'icon')).not.toHaveProperty('parent');
    ok(editor, { type: 'setScope', id: 'card' });
    const command = insert(editor, 'icon');
    expect(command).toMatchObject({ type: 'createInstance', symbol: 'icon', parent: 'card' });
    const [id] = ok(editor, command);
    expect(nodeOf(editor, id!)).toMatchObject({ type: 'instance', parent: 'card' });
  });

  it('stays on the page while a frame or a group is entered', () => {
    const editor = levels();
    ok(editor, { type: 'setScope', id: 'card-photo' });
    expect(insert(editor, 'icon')).not.toHaveProperty('parent');
  });

  it('says why a component cannot go into itself', () => {
    const editor = levels();
    ok(editor, { type: 'setScope', id: 'icon' });
    const result = editor.execute(insert(editor, 'card'));
    expect(refusalText(result)).toBe(SENTENCE);
    expect(menuRefusal(result)).toBe(SENTENCE);
  });

  it('a dropped layer row says so too', () => {
    const editor = levels();
    const drop = { kind: 'inside', gap: 0, depth: 1, parent: 'button', index: 0 } as const;
    const result = editor.execute(layerDropCommand(new Set(['card-button']), drop));
    expect(result).toEqual({
      ok: false,
      code: 'editor.symbol-cycle',
      path: '/nodes/card-button/parent',
    });
    expect(refusalText(result)).toBe(SENTENCE);
  });
});

describe('V122-U1 the Layers list of an instance', () => {
  it('shows a nested instance as one row', () => {
    expect(
      instanceLayers(documentOf(levels()), 'equal').map(({ id, type, depth }) => [id, type, depth]),
    ).toEqual([
      ['card', 'symbol', 0],
      ['card-photo', 'frame', 1],
      ['card-photo-dot', 'rectangle', 2],
      ['card-button', 'instance', 1],
    ]);
  });

  it('offers opacity, visibility, effects and reset for it, no fill or stroke', () => {
    const editor = levels();
    const controls = () => layerControls(documentOf(editor), 'equal', 'card-button')!;
    expect(controls()).toMatchObject({ isSource: false, fill: false, stroke: false, inner: true });
    ok(editor, opacityOverrideCommand('equal', 'card-button', '50%')!);
    ok(editor, visibleOverrideCommand('equal', 'card-button', true));
    ok(
      editor,
      effectOverrideCommand(
        'equal',
        'card-button',
        [],
        addEffectCommand([controls().node], 'dropShadow'),
      )!,
    );
    expect(controls().node).toMatchObject({
      opacity: 0.5,
      visible: false,
      effects: [{ kind: 'dropShadow' }],
    });
    // The component itself is as it was.
    expect(nodeOf(editor, 'card-button')).toMatchObject({ opacity: 1, visible: true, effects: [] });
    ok(editor, resetLayerAction('equal', 'card-button').command);
    expect(nodeOf(editor, 'equal')).not.toHaveProperty('overrides');
  });
});
