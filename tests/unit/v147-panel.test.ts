import {
  createCounterIdSource,
  createEditor,
  type BindingKey,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  bindCommand,
  bindingState,
  tablesOfDocument,
  variableOptions,
} from '../../packages/ui/src/styles-model.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U4: V147-A09, the
// variable buttons of the property panel. The menus open, and their choices run, in
// tests/v39-styles/v147-variables.spec.ts.

const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const BOX = { x: 0, y: 0, width: 60, height: 40 };

function ok(target: Editor, command: Command): string {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids[0]!;
}
const editor = () => createEditor({ ids: createCounterIdSource('n') });
const text = (target: Editor, words = 'abc') =>
  ok(target, {
    type: 'createText',
    frame: BOX,
    sizing: 'fixed',
    runs: [{ text: words, family: 'Inter', size: 16, color: BLACK }],
  });
const markup = (target: Editor, ids: readonly string[]) => {
  ok(target, { type: 'setSelection', ids });
  return renderToString(
    createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)),
  );
};
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*data-testid="(bind-[a-z-]+)"/gu)].map((match) => match[1]);
const chips = (html: string) =>
  [...html.matchAll(/data-testid="(bind-[a-z-]+)-binding"[^>]*title="([^"]*)"/gu)].map(
    ([, id, title]) => [id, title],
  );

const SPACING = [
  'bind-gap',
  'bind-padding-top',
  'bind-padding-right',
  'bind-padding-bottom',
  'bind-padding-left',
];
const SIZE = ['bind-width', 'bind-height'];

describe('V147-A09 the variable buttons', () => {
  it('show where every selected layer, or a part of the selection, takes the key', () => {
    const target = editor();
    const rect = ok(target, { type: 'createRectangle', frame: BOX });
    const ellipse = ok(target, { type: 'createEllipse', frame: BOX });
    const frame = ok(target, { type: 'createFrame', frame: BOX });
    const words = text(target);
    const line = ok(target, {
      type: 'createShape',
      frame: BOX,
      shape: { kind: 'polygon', sides: 5 },
    });
    expect(buttons(markup(target, [rect]))).toEqual([...SIZE, 'bind-visible']);
    expect(buttons(markup(target, [rect, ellipse, frame]))).toEqual([...SIZE, 'bind-visible']);
    expect(buttons(markup(target, [rect, line]))).toEqual(['bind-visible']);
    const texts = ['bind-visible', 'bind-characters', 'bind-font-size'];
    expect(buttons(markup(target, [words]))).toEqual(texts);
    expect(buttons(markup(target, [rect, words]))).toEqual(texts);
    ok(target, { type: 'addAutoLayout', ids: [frame] });
    expect(buttons(markup(target, [frame]))).toEqual([...SIZE, ...SPACING, 'bind-visible']);
    expect(buttons(markup(target, [frame, words]))).toEqual([...SPACING, ...texts]);
  });

  it('a bound field shows its chip and stays editable, several differing ones "Mixed"', () => {
    const target = editor();
    const variable = (name: string, kind: 'number' | 'string' | 'boolean', value: never) =>
      ok(target, { type: 'createVariable', name, kind, value });
    const eight = variable('Space', 'number', 8 as never);
    const words = variable('Label', 'string', 'Buy' as never);
    const shown = variable('Shown', 'boolean', true as never);
    const frame = ok(target, { type: 'createFrame', frame: BOX });
    ok(target, { type: 'addAutoLayout', ids: [frame] });
    const label = text(target);
    const bind = (id: string, key: BindingKey, ref: string) =>
      ok(target, bindCommand([id], key, { variable: ref }));
    for (const key of ['gap', 'paddingTop', 'paddingLeft', 'width'] as const) {
      bind(frame, key, eight);
    }
    bind(frame, 'visible', shown);
    const html = markup(target, [frame]);
    expect(chips(html)).toEqual([
      ['bind-width', 'Space = 8'],
      ['bind-gap', 'Space = 8'],
      ['bind-padding-top', 'Space = 8'],
      ['bind-padding-left', 'Space = 8'],
      ['bind-visible', 'Shown = True'],
    ]);
    for (const name of ['W', 'Gap', 'Padding top', 'Padding left']) {
      const input = new RegExp(`<input[^>]*aria-label="${name}"[^>]*>`, 'u').exec(html)![0];
      expect(input).toContain('value="8"');
      expect(input).not.toContain('disabled');
    }
    bind(label, 'characters', words);
    bind(label, 'fontSize', eight);
    expect(chips(markup(target, [label]))).toEqual([
      ['bind-characters', 'Label = &quot;Buy&quot;'],
      ['bind-font-size', 'Space = 8'],
    ]);
    expect(chips(markup(target, [frame, label]))).toContainEqual(['bind-visible', 'Mixed']);
  });
});

describe("V147-A09 the menus' choices", () => {
  const KEYS = [
    ...(['gap', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const),
    ...(['width', 'height', 'fontSize', 'characters', 'visible', 'opacity'] as const),
  ];
  const VALUES = [
    ...[-10001, -10000, -1, 0, 0.4, 0.5, 1, 20, 30, 50, 60, 80, 4096, 4097, 10000, 10001],
    ...['', 'Buy', true, false],
  ];
  const kindOf = (value: (typeof VALUES)[number]) =>
    typeof value === 'number' ? 'number' : typeof value === 'string' ? 'string' : 'boolean';

  it('are just the variables the editor binds, in every mode and within the size limits', () => {
    const target = editor();
    const variables = VALUES.map((value, index) =>
      ok(target, { type: 'createVariable', name: `v${index}`, kind: kindOf(value), value }),
    );
    // Values that fit in the first mode alone.
    const second = ok(target, { type: 'addVariableMode', name: 'Two' });
    const partly = ok(target, { type: 'createVariable', name: 'p', kind: 'number', value: 0.5 });
    ok(target, { type: 'updateVariable', id: partly, values: { [second]: -20000 } });
    variables.push(partly);
    const frame = ok(target, { type: 'createFrame', frame: { ...BOX, width: 100, height: 100 } });
    ok(target, { type: 'addAutoLayout', ids: [frame] });
    // A least width above the greatest: it wins (V78-S3).
    ok(target, {
      type: 'setLayout',
      ids: [frame],
      layoutLimits: { minWidth: 50, maxWidth: 30, minHeight: 20, maxHeight: 60 },
    });
    const label = text(target);
    for (const key of KEYS) {
      const id = key === 'fontSize' || key === 'characters' ? label : frame;
      const document = target.query({ type: 'document' });
      const offered = variableOptions(tablesOfDocument(document), key, [document.nodes[id]!]);
      const bound = variables.filter((variable) => {
        const result = target.execute(bindCommand([id], key, { variable }));
        if (result.ok) ok(target, { type: 'undo' });
        return result.ok;
      });
      expect(
        offered.map(({ ref }) => ('variable' in ref ? ref.variable : '')),
        key,
      ).toEqual(bound);
      expect(bound.length, key).toBeGreaterThan(0);
      expect(bound.length, key).toBeLessThan(variables.length);
    }
  });

  it('read the limits of every selected layer, and show values in the first one’s mode', () => {
    const target = editor();
    const small = ok(target, { type: 'createVariable', name: 'S', kind: 'number', value: 8 });
    const second = ok(target, { type: 'addVariableMode', name: 'Two' });
    ok(target, { type: 'updateVariable', id: small, values: { [second]: 32 } });
    const [a, b] = [0, 1].map(() => ok(target, { type: 'createFrame', frame: BOX }));
    ok(target, { type: 'addAutoLayout', ids: [b!] });
    ok(target, { type: 'setLayout', ids: [b!], layoutLimits: { minWidth: 10 } });
    ok(target, { type: 'setNodeVariableMode', ids: [a!], mode: second });
    const { nodes } = target.query({ type: 'document' });
    const tables = tablesOfDocument(target.query({ type: 'document' }), nodes[a!]);
    expect(variableOptions(tables, 'width', [nodes[a!]!])[0]!.label.value).toBe('32');
    expect(variableOptions(tables, 'width', [nodes[a!]!, nodes[b!]!])).toEqual([]);
    expect(variableOptions(tables, 'height', [nodes[a!]!, nodes[b!]!])).toHaveLength(1);
    expect(bindingState(tables, [nodes[a!]!], 'width')).toEqual({ state: 'none' });
  });
});
