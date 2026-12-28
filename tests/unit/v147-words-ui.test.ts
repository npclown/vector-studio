import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { EditorProvider, StylesPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { nextVariableName, plainText } from '../../packages/ui/src/styles-model.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U2: V147-A04, the
// Variables group shows string and boolean variables, read-only until U4.

function ok(target: Editor, command: Command): string {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids[0]!;
}

describe('V147-A04 the Variables group', () => {
  it('shows a string and a boolean as text, without a field or a link button', () => {
    const target = createEditor({ ids: createCounterIdSource('n') });
    const create = (name: string, kind: 'string' | 'boolean', value: string | boolean) =>
      ok(target, { type: 'createVariable', name, kind, value });
    const label = create('Label', 'string', 'Buy <now>');
    create('Shown', 'boolean', true);
    const long = create('Long', 'string', 'x'.repeat(30));
    const dark = ok(target, { type: 'addVariableMode', name: 'Dark' });
    ok(target, { type: 'updateVariable', id: label, values: { [dark]: { alias: long } } });
    const light = target.query({ type: 'document' }).variables!.mode;
    const html = renderToString(
      createElement(EditorProvider, { editor: target }, createElement(StylesPanel)),
    );
    const cell = (index: number, mode: string) =>
      new RegExp(`<(\\w+) data-testid="variable-${index}-value-${mode}"[^>]*>([^<]*)`, 'u')
        .exec(html)
        ?.slice(1);
    expect(cell(1, light)).toEqual(['span', '&quot;Buy &lt;now&gt;&quot;']);
    expect(cell(2, light)).toEqual(['span', 'True']);
    expect(cell(3, dark)).toEqual(['span', `&quot;${'x'.repeat(24)}…&quot;`]);
    // An alias is the chip of its target alone.
    expect(cell(1, dark)).toBeUndefined();
    expect(html).toContain(`data-testid="variable-1-link-${dark}-binding"`);
    expect(html).not.toMatch(/aria-label="Variable \d mode \d (?:value|link)"/u);
  });

  it('names new ones by their kind', () => {
    expect(nextVariableName({}, 'string')).toBe('Text 1');
    expect(nextVariableName({}, 'boolean')).toBe('Boolean 1');
    expect([plainText(false), plainText(''), plainText(0.5)]).toEqual(['False', '""', '0.5']);
  });
});
