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

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U2: V147-A04, and
// unit U4: V147-A09, the Variables group shows and edits string and boolean variables.

function ok(target: Editor, command: Command): string {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids[0]!;
}

describe('V147-A04 and A09 the Variables group', () => {
  it('shows a string as a text field and a boolean as a checkbox, each with its link button', () => {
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
    const field = (index: number, mode: number) =>
      new RegExp(`<input[^>]*aria-label="Variable ${index} mode ${mode} value"[^>]*>`, 'u').exec(
        html,
      )?.[0];
    expect(field(1, 1)).toMatch(/type="text".*value="Buy &lt;now&gt;"/u);
    expect(field(2, 1)).toMatch(/type="checkbox".*checked=""/u);
    expect(field(3, 2)).toContain(`value="${'x'.repeat(30)}"`);
    // An alias is the chip of its target, in quotes and cut short, in place of the field.
    expect(field(1, 2)).toBeUndefined();
    expect(html).toContain(`title="Long = &quot;${'x'.repeat(24)}…&quot;"`);
    for (const index of [1, 2, 3]) {
      for (const mode of [light, dark]) {
        expect(html).toContain(`data-testid="variable-${index}-link-${mode}"`);
      }
    }
    expect(html).toMatch(/data-testid="add-text-variable"[^>]*>\+ text</u);
    expect(html).toMatch(/data-testid="add-boolean-variable"[^>]*>\+ boolean</u);
  });

  it('names new ones by their kind', () => {
    expect(nextVariableName({}, 'string')).toBe('Text 1');
    expect(nextVariableName({}, 'boolean')).toBe('Boolean 1');
    expect([plainText(false), plainText(''), plainText(0.5)]).toEqual(['False', '""', '0.5']);
  });
});
