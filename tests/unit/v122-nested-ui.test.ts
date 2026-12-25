import { overridePath, splitOverridePath } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { expandInstance } from '../../packages/editor-core/src/expansion.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { insertComponentCommand } from '../../packages/ui/src/component-model.js';
import { layerInSource } from '../../packages/ui/src/instance-focus.js';
import { keysAbove, nestedLayer } from '../../packages/ui/src/nested-layers.js';
import { refusalText as menuRefusal } from '../../packages/ui/src/context-menu.js';
import { addEffectCommand, spreadIgnored } from '../../packages/ui/src/effects-model.js';
import { layerDropCommand } from '../../packages/ui/src/layer-drag.js';
import { refusalText, symbolSection } from '../../packages/ui/src/property-model.js';
import {
  effectOverrideCommand,
  fillOverrideCommand,
  instanceLayers,
  layerControls,
  layerText,
  layerTextCommand,
  layerVariantCommand,
  opacityOverrideCommand,
  overrideCommand,
  resetLayerAction,
  shownComponent,
  variantDropdowns,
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
  it('shows a closed nested instance as one row', () => {
    expect(
      instanceLayers(documentOf(levels()), 'equal').map(({ id, type, depth }) => [id, type, depth]),
    ).toEqual([
      ['card', 'symbol', 0],
      ['card-photo', 'frame', 1],
      ['card-photo-dot', 'rectangle', 2],
      ['card-button', 'instance', 1],
    ]);
  });

  it('offers opacity, visibility, effects and reset for it', () => {
    const editor = levels();
    const controls = () => layerControls(documentOf(editor), 'equal', 'card-button')!;
    expect(controls()).toMatchObject({ isSource: false, inner: true });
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

describe('V122-U2 the layers of a nested instance', () => {
  const key = (...ids: string[]) => overridePath(ids);
  const ICON = key('card-button', 'button-icon');
  const DOT = key('card-button', 'button-icon', 'icon-dot');
  const rows = (editor: Editor, ...open: string[]) =>
    instanceLayers(documentOf(editor), 'equal', new Set(open));

  it('an open row shows its layers under their path keys, to any level', () => {
    const editor = levels();
    expect(rows(editor).find((row) => row.id === 'card-button')).toMatchObject({ open: false });
    expect(
      rows(editor, 'card-button', ICON).map(({ id, depth, open }) => [id, depth, open]),
    ).toEqual([
      ['card', 0, undefined],
      ['card-photo', 1, undefined],
      ['card-photo-dot', 2, undefined],
      ['card-button', 1, true],
      [key('card-button', 'button-bg'), 2, undefined],
      [ICON, 2, true],
      [DOT, 3, undefined],
      [key('card-button', 'button-label'), 2, undefined],
      [key('card-button', 'button-badge'), 2, false],
    ]);
    expect(keysAbove(DOT)).toEqual(['card-button', ICON]);
    expect(layerInSource(documentOf(editor), 'equal', DOT)).toBe(true);
    expect(layerInSource(documentOf(editor), 'equal', key('card-button', 'icon-dot'))).toBe(false);
  });

  it('marks a layer and the closed rows above it, and a reset of the row clears both', () => {
    const editor = levels();
    ok(editor, fillOverrideCommand('equal', DOT, null, '#00ff00')!);
    const marked = (...open: string[]) =>
      rows(editor, ...open).flatMap((row) => (row.overridden ? [row.id] : []));
    expect(marked()).toEqual(['card-button']);
    expect(marked('card-button', ICON)).toEqual(['card-button', ICON, DOT]);
    ok(editor, overrideCommand('equal', ICON, { symbol: 'button' }));
    expect(marked('card-button')).toEqual(['card-button', ICON]);
    ok(editor, resetLayerAction('equal', 'card-button').command);
    expect(nodeOf(editor, 'equal')).not.toHaveProperty('overrides');
  });

  it("fill and stroke are the shown component's, written under its key", () => {
    const editor = levels();
    const paint = () => layerControls(documentOf(editor), 'equal', 'card-button')!.paint;
    expect(paint()).toMatchObject({ layer: key('card-button', 'button'), node: { id: 'button' } });
    ok(editor, fillOverrideCommand('equal', paint().layer, null, '#00ff00')!);
    expect(paint().node).toMatchObject({ fills: [{ paint: { r: 0, g: 1, b: 0 } }] });
    ok(editor, overrideCommand('equal', 'card-button', { symbol: 'icon' }));
    expect(paint()).toMatchObject({ layer: key('card-button', 'icon'), node: { id: 'icon' } });
  });

  it('the spread note reads the component that shows, with its fill (V109-R1)', () => {
    const editor = levels();
    const ignored = () => {
      const { node } = layerControls(documentOf(editor), 'equal', 'card-button')!;
      return spreadIgnored(documentOf(editor), [node], { index: 0 } as Parameters<
        typeof spreadIgnored
      >[2]);
    };
    const shadow = {
      kind: 'dropShadow' as const,
      visible: true,
      color: { r: 0, g: 0, b: 0, a: 1 },
      offsetX: 0,
      offsetY: 0,
      radius: 4,
      spread: 5,
    };
    ok(editor, overrideCommand('equal', 'card-button', { effects: [shadow] }));
    const background = key('card-button', 'button');
    ok(editor, fillOverrideCommand('equal', background, null, '#00ff00')!);
    expect(ignored()).toBe(false);
    ok(editor, fillOverrideCommand('equal', background, null, '')!);
    expect(ignored()).toBe(true);
  });

  it('reads every layer as the expansion shows it', () => {
    const editor = levels();
    ok(editor, overrideCommand('card-button', key('button-icon', 'icon-dot'), { opacity: 0.5 }));
    ok(editor, overrideCommand('card-button', 'button-badge', { symbol: 'button' }));
    ok(editor, fillOverrideCommand('equal', DOT, null, '#00ff00')!);
    const document = documentOf(editor);
    const result = expandInstance(document, 'equal');
    if (result === null || !result.ok) throw new Error('no expansion');
    const all = new Set<string>();
    let listed = instanceLayers(document, 'equal', all);
    for (let size = -1; size !== all.size; listed = instanceLayers(document, 'equal', all)) {
      size = all.size;
      for (const row of listed) if (row.open !== undefined) all.add(row.id);
    }
    const layers = listed.filter((row) => row.id !== 'card');
    expect(layers.length).toBeGreaterThan(12);
    for (const { id } of layers) {
      let { expansion } = result;
      const ids = splitOverridePath(id);
      for (const above of ids.slice(0, -1)) expansion = expansion.nested.get(above)!;
      const copy = expansion.nodes.get(ids.at(-1)!)! as unknown as Record<string, unknown>;
      const found = nestedLayer(document, 'equal', id)!;
      const node = found.node as unknown as Record<string, unknown>;
      expect([node.fills, node.opacity, node.visible], id).toEqual([
        copy.fills,
        copy.opacity,
        copy.visible,
      ]);
      if (copy.type === 'instance') expect(found.shows, id).toBe(copy.symbol);
    }
  });

  it('a nested variant has its menus, which write the component override', () => {
    const editor = levels();
    const start = documentOf(editor);
    expect(variantDropdowns(start, 'equal', 'card-button')).toBeNull();
    ok(editor, { type: 'combineAsVariants', ids: ['icon', 'button'] });
    // An icon in the button's place, both now variants of one set.
    const [menu] = variantDropdowns(documentOf(editor), 'equal', 'card-button')!;
    const other = menu!.options.find((option) => option.value !== menu!.value)!;
    const pick = (value: string) =>
      layerVariantCommand(documentOf(editor), 'equal', 'card-button', menu!.name, value);
    expect(pick('none such')).toBeNull();
    ok(editor, pick(other.value)!);
    expect(shownComponent(documentOf(editor), 'equal', 'card-button')).toBe('icon');
    expect(shownComponent(documentOf(editor), 'double', 'card-button')).toBe('button');
    ok(editor, pick(menu!.value)!);
    expect(nodeOf(editor, 'equal')).not.toHaveProperty('overrides');
  });

  it('a text in a nested instance is edited and reset by its path', () => {
    const editor = editorOn(JSON.parse(fixtureText('styled-levels.json')));
    const { nodes } = documentOf(editor);
    const text = Object.values(nodes).find((node) => node.type === 'text')!;
    // The way down to it from an instance on the page.
    const find = (source: string, above: readonly string[]): string | null => {
      for (const node of Object.values(nodes)) {
        const ids = [...above, node.id];
        if (!layerInSourceOf(node.id, source)) continue;
        if (node.id === text.id) return overridePath(ids);
        const deeper = node.type === 'instance' ? find(node.symbol, ids) : null;
        if (deeper !== null) return deeper;
      }
      return null;
    };
    const layerInSourceOf = (id: string, source: string) => {
      let at = nodes[id];
      while (at !== undefined && at.type !== 'symbol') at = nodes[at.parent];
      return at?.id === source && id !== source;
    };
    const found = Object.values(nodes).flatMap((node) => {
      if (node.type !== 'instance' || !node.parent.startsWith('page')) return [];
      const layer = find(node.symbol, []);
      return layer === null || splitOverridePath(layer).length < 2
        ? []
        : [[node.id, layer] as const];
    })[0]!;
    const [id, layer] = found;
    const shown = layerText(documentOf(editor), id, layer)!;
    expect(layerTextCommand(documentOf(editor), id, layer, shown)).toBeNull();
    ok(editor, layerTextCommand(documentOf(editor), id, layer, 'Changed')!);
    expect(layerText(documentOf(editor), id, layer)).toBe('Changed');
    const section = symbolSection(documentOf(editor), [id]);
    if (section?.kind !== 'instance') throw new Error('no instance');
    const reset = section.resets.find((entry) => entry.node === layer)!;
    expect(reset.name.split(' / ')).toHaveLength(splitOverridePath(layer).length);
    ok(editor, reset.command);
    expect(layerText(documentOf(editor), id, layer)).toBe(shown);
  });
});
