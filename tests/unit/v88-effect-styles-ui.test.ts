import {
  createCounterIdSource,
  createEditor,
  type Command,
  type DocumentV8,
  type Editor,
  type Effect,
  type InstanceNodeV8,
  type NodeV8,
  type TextNodeV8,
} from '@vector-studio/editor-core';
import { EditorProvider, PropertySections, setInstanceFocus, StylesPanel } from '@vector-studio/ui';
import { createElement, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { editedEffects } from '../../packages/ui/src/effects-model.js';
import {
  addEffectStyleCommand,
  bindingState,
  effectStyleActions,
  effectStyleOptions,
  effectsText,
  nextEffectStyleName,
  tablesOfDocument,
  textStyleActions,
  type StyleTables,
} from '../../packages/ui/src/styles-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-88 contract (docs/plans/viz-v88-effect-styles-contract.md), V88-A6 and A7: the pure side and
// the markup of the Effects section's `Effect style` row (U1), the Local styles panel's effect
// styles (U2) and `Update a style` (U3). The menus and fields themselves are in
// tests/v39-styles/v88-effect-styles.spec.ts.

const RED = { r: 1, g: 0, b: 0, a: 1 };
const SHADOW: Effect = {
  kind: 'dropShadow',
  visible: true,
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offsetX: 0,
  offsetY: 4,
  radius: 8,
};
const BLUR: Effect = { kind: 'layerBlur', visible: true, radius: 4 };
const CARD = { id: 'e1', name: 'Card', effects: [SHADOW, BLUR] };
const tables: StyleTables = { effectStyles: [CARD] };
const KINDS = ['dropShadow', 'innerShadow', 'layerBlur', 'backgroundBlur'] as const;

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

const editor = () =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout() });
const documentOf = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const nodeOf = (target: Editor, id: string): NodeV8 => documentOf(target).nodes[id]!;
const rect = (target: Editor, x = 0) =>
  ok(target, {
    type: 'createRectangle',
    frame: { x, y: 0, width: 20, height: 20 },
    fill: RED,
  })[0]!;
const makeStyle = (target: Editor, effects: readonly Effect[] = CARD.effects) =>
  ok(target, { type: 'createEffectStyle', name: 'Card', effects })[0]!;
const bind = (target: Editor, ids: readonly string[], style: string) =>
  ok(target, { type: 'bindProperty', ids, key: 'effectStyle', ref: { style } });
const markup = (target: Editor, panel: ComponentType) =>
  renderToString(createElement(EditorProvider, { editor: target }, createElement(panel)));

describe('V88-A6 the model', () => {
  it('names and lists the effect styles', () => {
    expect(effectsText([SHADOW, { ...SHADOW, kind: 'innerShadow' }, BLUR])).toBe(
      'Drop shadow, Inner shadow, Layer blur',
    );
    const label = { name: 'Card', swatch: null, value: '', detail: 'Drop shadow, Layer blur' };
    expect(effectStyleOptions(tables)).toEqual([{ ref: { style: 'e1' }, kind: 'style', label }]);
    expect(effectStyleOptions({})).toEqual([]);
    const node = { bindings: { effectStyle: { style: 'e1' } } } as unknown as NodeV8;
    expect(bindingState(tables, [node, node], 'effectStyle')).toMatchObject({
      state: 'one',
      label,
    });
    expect(bindingState(tables, [node, {} as NodeV8], 'effectStyle')).toEqual({ state: 'mixed' });
    expect(nextEffectStyleName({})).toBe('Effect style 1');
    const taken = { effectStyles: [{ ...CARD, name: 'Effect style 2' }] };
    expect(nextEffectStyleName(taken)).toBe('Effect style 3');
  });

  it('edits a list as the editor edits a layer', () => {
    const edits: ((id: string) => Command)[] = [
      ...KINDS.map((kind) => (id: string): Command => ({ type: 'addEffect', ids: [id], kind })),
      (id) => ({ type: 'setEffect', ids: [id], index: 0, patch: { kind: 'innerShadow' } }),
      (id) => ({ type: 'setEffect', ids: [id], index: 0, patch: { color: RED, offsetX: 3 } }),
      (id) => ({ type: 'setEffect', ids: [id], index: 1, patch: { visible: false, radius: 9 } }),
      (id) => ({ type: 'removeEffect', ids: [id], index: 0 }),
    ];
    for (const edit of edits) {
      const target = editor();
      const id = rect(target);
      for (const kind of ['dropShadow', 'innerShadow'] as const) {
        ok(target, { type: 'addEffect', ids: [id], kind });
      }
      const before = nodeOf(target, id).effects;
      const command = edit(id);
      const next = editedEffects(before, command);
      ok(target, command);
      expect(next, JSON.stringify(command)).toEqual(nodeOf(target, id).effects);
      expect(next).not.toEqual(before);
    }
    // A kind of the other family leaves the effect as it is.
    const other: Command = {
      type: 'setEffect',
      ids: ['x'],
      index: 0,
      patch: { kind: 'layerBlur' },
    };
    expect(editedEffects([SHADOW], other)).toEqual([SHADOW]);
    expect(editedEffects([SHADOW], { type: 'undo' })).toBeNull();
  });

  it('creates from the first layer, or a default drop shadow in the panel', () => {
    const target = editor();
    const [a, b] = [rect(target), rect(target, 40)] as const;
    const actions = () =>
      effectStyleActions(tablesOfDocument(documentOf(target)), [
        nodeOf(target, a),
        nodeOf(target, b),
      ]);
    expect(actions()).toEqual({ create: null, update: null });
    ok(target, { type: 'addEffect', ids: [b], kind: 'layerBlur' });
    expect(actions()).toEqual({ create: null, update: null });
    ok(target, { type: 'addEffect', ids: [a], kind: 'dropShadow' });
    expect(actions().create).toEqual({
      type: 'createEffectStyle',
      name: 'Effect style 1',
      effects: [SHADOW],
    });
    expect(addEffectStyleCommand(tables)).toEqual({
      type: 'createEffectStyle',
      name: 'Effect style 2',
      effects: [SHADOW],
    });
    ok(target, addEffectStyleCommand({}));
  });
});

describe('V88-A7 updating a style from the selection', () => {
  it('writes the first layer into the style in one step', () => {
    const target = editor();
    const [a, b] = [rect(target), rect(target, 40)] as const;
    const style = makeStyle(target);
    ok(target, { type: 'addEffect', ids: [a], kind: 'innerShadow' });
    const nodes = [a, b].map((id) => nodeOf(target, id));
    expect(effectStyleActions({}, nodes.slice(0, 1)).update!.heading).toBe(
      'Update from this layer',
    );
    const update = effectStyleActions({}, nodes).update!;
    expect(update.heading).toBe('Update from the first layer');
    const before = target.query({ type: 'history' }).undoDepth;
    ok(target, update.command(style));
    expect(target.query({ type: 'history' }).undoDepth).toBe(before + 1);
    for (const id of [a, b]) {
      expect(nodeOf(target, id)).toMatchObject({
        effects: nodes[0]!.effects,
        bindings: { effectStyle: { style } },
      });
    }
  });

  it('writes all six fields of the first text', () => {
    const target = editor();
    const text = ok(target, {
      type: 'createText',
      frame: { x: 0, y: 0, width: 80, height: 40 },
      runs: [{ text: 'abc', family: 'Inter', size: 16, color: RED }],
    })[0]!;
    const node = nodeOf(target, text) as TextNodeV8;
    const { letterSpacing, lineHeight } = node;
    const actions = textStyleActions({}, [node]);
    expect(actions.create).toMatchObject({ type: 'createTextStyle', name: 'Text 1' });
    expect(actions.update!.heading).toBe('Update from this text');
    expect(actions.update!.command('t')).toEqual({
      type: 'updateTextStyle',
      id: 't',
      style: {
        ...{ family: 'Inter', size: 16, weight: 400, italic: false, letterSpacing, lineHeight },
        lineHeightPx: null,
      },
      ids: [text],
    });
    expect(textStyleActions({}, [node, node]).update!.heading).toBe('Update from the first text');
    // A bold italic style becomes regular.
    const style = ok(target, {
      type: 'createTextStyle',
      name: 'Head',
      style: { family: 'A', size: 40, weight: 700, italic: true, letterSpacing, lineHeight },
    })[0]!;
    ok(target, actions.update!.command(style));
    const [entry] = documentOf(target).textStyles!;
    expect(entry).toEqual({
      id: style,
      name: 'Head',
      family: 'Inter',
      size: 16,
      letterSpacing,
      lineHeight,
    });
    const small = { ...node, runs: [{ ...node.runs[0]!, size: 0.4 }] };
    expect(textStyleActions({}, [small])).toEqual({ create: null, update: null });
  });
});

describe('V88-A6 markup', () => {
  it('shows the row first in the Effects section, with one, mixed or no chip', () => {
    const target = editor();
    const [a, b] = [rect(target), rect(target, 40)] as const;
    const style = makeStyle(target);
    ok(target, { type: 'setSelection', ids: [a] });
    const plain = markup(target, PropertySections);
    expect(plain).toContain('data-testid="effect-style-bind"');
    expect(plain).not.toContain('effect-style-binding');
    expect(plain.indexOf('effect-style-bind')).toBeLessThan(plain.indexOf('effects-add-shadow'));
    bind(target, [a], style);
    const one = markup(target, PropertySections);
    expect(one).toMatch(/data-testid="effect-style-binding" data-state="one"[^>]*>Card</u);
    expect(one).toContain('data-testid="effect-1-remove"');
    ok(target, { type: 'setSelection', ids: [a, b] });
    expect(markup(target, PropertySections)).toMatch(
      /data-testid="effect-style-binding" data-state="mixed"[^>]*>Mixed</u,
    );
  });

  it("is disabled with the section on a mask's shape", () => {
    const target = editor();
    const a = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 20, 0, 0, 20],
    })[0]!;
    const b = rect(target);
    bind(target, [a, b], makeStyle(target));
    ok(target, { type: 'groupNodes', ids: [a, b], kind: 'maskGroup' });
    ok(target, { type: 'setSelection', ids: [a] });
    const html = markup(target, PropertySections);
    expect(html).toContain('effects-mask-note');
    expect(html).toMatch(/data-testid="effect-style-bind"[^>]*disabled/u);
  });

  it('shows no style on an instance that draws its component, and none for its layers', () => {
    const target = editor();
    const inner = rect(target);
    const source = ok(target, { type: 'createSymbol', ids: [inner] })[0]!;
    bind(target, [source, inner], makeStyle(target));
    const frame = { x: 100, y: 0, width: 20, height: 20 };
    const id = ok(target, { type: 'createInstance', symbol: source, frame })[0]!;
    ok(target, { type: 'setSelection', ids: [id] });
    const node = nodeOf(target, id) as InstanceNodeV8;
    expect(effectStyleActions({}, [node])).toEqual({ create: null, update: null });
    setInstanceFocus(target, id, inner);
    const html = markup(target, PropertySections);
    expect(html).not.toContain('effect-style-binding');
    expect(html.indexOf('Layer effects')).toBeGreaterThan(0);
    expect(html.match(/data-testid="effect-style-bind"/gu)).toHaveLength(1);
  });

  it('lists the effect styles between the text styles and the variables', () => {
    const target = editor();
    expect(markup(target, StylesPanel)).toContain('No effect styles');
    makeStyle(target);
    const html = markup(target, StylesPanel);
    expect(html).not.toContain('No effect styles');
    expect(html).toContain('aria-label="Effect style 1 name"');
    expect(html).toMatch(/data-testid="effect-style-1-summary"[^>]*>Drop shadow, Layer blur</u);
    expect(html).toMatch(/aria-expanded="false" data-testid="effect-style-1-edit"/u);
    expect(html).toContain('data-testid="add-effect-style"');
    const order = ['Text styles', 'Effect styles', 'Variables'].map((name) =>
      html.indexOf(`<legend>${name}`),
    );
    expect(order).toEqual([...order].sort((x, y) => x - y));
  });
});
