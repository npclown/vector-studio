import {
  createCounterIdSource,
  createEditor,
  type Command,
  type DocumentV8,
  type Editor,
  type TextNodeV8,
} from '@vector-studio/editor-core';
import { EditorProvider, PropertySections, StylesPanel } from '@vector-studio/ui';
import { createElement, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  addTextStyleCommand,
  bindingState,
  createTextStyleCommand,
  nextTextStyleName,
  tablesOfDocument,
  textStyleOptions,
  typographyText,
  type StyleTables,
} from '../../packages/ui/src/styles-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-81 contract (docs/plans/viz-v81-text-styles-contract.md), V81-A7: the pure side and the markup
// of the Text section's `Text style` row (U1) and the Local styles panel's text styles (U2). The
// menu, the fields and text edit mode are in tests/v39-styles/v81-text-styles.spec.ts.

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BODY = {
  id: 't1',
  name: 'Body',
  family: 'Inter',
  size: 16,
  letterSpacing: 0,
  lineHeight: 1.5,
};
const HEAD = { ...BODY, id: 't2', name: 'Head', size: 40.5, weight: 700, italic: true } as const;
const tables: StyleTables = {
  colorStyles: [{ id: 's1', name: 'Color 1', paint: RED }],
  textStyles: [BODY, HEAD],
};

const HEAD_STYLE = {
  family: 'Inter',
  size: 40.5,
  weight: 700,
  italic: true,
  letterSpacing: 0,
  lineHeight: 1.5,
} as const;

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

const editor = () =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout() });

const documentOf = (target: Editor): DocumentV8 => target.query({ type: 'document' });

function text(target: Editor): string {
  return ok(target, {
    type: 'createText',
    frame: { x: 0, y: 0, width: 80, height: 40 },
    runs: [{ text: 'abc', family: 'Inter', size: 16, color: RED }],
  })[0]!;
}

const markup = (target: Editor, panel: ComponentType) =>
  renderToString(createElement(EditorProvider, { editor: target }, createElement(panel)));

describe('V81-A7 the text style model', () => {
  it('says what a style sets', () => {
    expect(typographyText(BODY)).toBe('Inter 16');
    expect(typographyText(HEAD)).toBe('Inter 40.5 Bold Italic');
    expect(typographyText({ ...BODY, weight: 200 })).toBe('Inter 16 Extra light');
  });

  it('lists the text styles only, and labels a binding by its style', () => {
    expect(textStyleOptions(tables)).toEqual([
      {
        ref: { style: 't1' },
        kind: 'style',
        label: { name: 'Body', swatch: null, value: '', detail: 'Inter 16' },
      },
      {
        ref: { style: 't2' },
        kind: 'style',
        label: { name: 'Head', swatch: null, value: '', detail: 'Inter 40.5 Bold Italic' },
      },
    ]);
    expect(textStyleOptions({})).toEqual([]);
    const node = (style?: string) =>
      (style === undefined ? {} : { bindings: { textStyle: { style } } }) as TextNodeV8;
    const state = (...nodes: TextNodeV8[]) => bindingState(tables, nodes, 'textStyle');
    expect(state(node())).toEqual({ state: 'none' });
    expect(state(node('t1'), node('t1'))).toMatchObject({ state: 'one', label: { name: 'Body' } });
    expect(state(node('t1'), node('t2'))).toEqual({ state: 'mixed' });
    expect(state(node('t1'), node())).toEqual({ state: 'mixed' });
  });

  it('names a new style by the first free number', () => {
    expect(nextTextStyleName({})).toBe('Text 1');
    expect(nextTextStyleName(tables)).toBe('Text 3');
    expect(nextTextStyleName({ textStyles: [{ ...BODY, name: 'Text 2' }] })).toBe('Text 3');
  });

  it('creates from the first run, and not below the size floor', () => {
    const target = editor();
    const id = text(target);
    const first = documentOf(target).nodes[id] as TextNodeV8;
    const runs = [
      { ...first.runs[0]!, weight: 700 as const, italic: true as const },
      { ...first.runs[0]!, size: 99 },
    ];
    expect(createTextStyleCommand(tables, { ...first, runs, letterSpacing: 0.2 })).toEqual({
      type: 'createTextStyle',
      name: 'Text 3',
      style: {
        family: 'Inter',
        size: 16,
        weight: 700,
        italic: true,
        letterSpacing: 0.2,
        lineHeight: first.lineHeight,
        lineHeightPx: null,
      },
    });
    const sized = (size: number) => ({ ...first, runs: [{ ...first.runs[0]!, size }] });
    expect(createTextStyleCommand(tables, sized(0.49))).toBeNull();
    expect(createTextStyleCommand(tables, sized(0.5))).not.toBeNull();
  });

  it("adds a style with the text tool's font", () => {
    const tool = { family: 'Lora', size: 24, weight: 500, underline: true, color: RED } as const;
    expect(addTextStyleCommand({}, tool)).toEqual({
      type: 'createTextStyle',
      name: 'Text 1',
      style: { family: 'Lora', size: 24, weight: 500, letterSpacing: 0, lineHeight: 1.2 },
    });
    const target = editor();
    const add = addTextStyleCommand({}, target.getSnapshot().textStyle);
    ok(target, add);
    expect(tablesOfDocument(documentOf(target)).textStyles).toHaveLength(1);
  });
});

describe('V81-A7 markup', () => {
  it('shows one, mixed or no chip, first in the Text section', () => {
    const target = editor();
    const [a, b] = [text(target), text(target)];
    const [style] = ok(target, { type: 'createTextStyle', name: 'Body', style: { ...HEAD_STYLE } });
    ok(target, { type: 'setSelection', ids: [a] });
    const unbound = markup(target, PropertySections);
    expect(unbound).toContain('data-testid="text-style-bind"');
    expect(unbound).not.toContain('text-style-binding');
    expect(unbound.indexOf('text-style-bind')).toBeLessThan(unbound.indexOf('"Text sizing"'));
    ok(target, { type: 'bindProperty', ids: [a], key: 'textStyle', ref: { style: style! } });
    expect(markup(target, PropertySections)).toMatch(
      /data-testid="text-style-binding" data-state="one"[^>]*>Body</u,
    );
    ok(target, { type: 'setSelection', ids: [a, b] });
    const mixed = markup(target, PropertySections);
    expect(mixed).toMatch(/data-testid="text-style-binding" data-state="mixed"[^>]*>Mixed</u);
    // The row works on several texts, unlike the fields.
    expect(mixed).not.toMatch(/data-testid="text-style-bind"[^>]*disabled/u);
  });

  it('has no row for a text still being created', () => {
    const target = editor();
    ok(target, { type: 'createTextStyle', name: 'Body', style: { ...HEAD_STYLE } });
    ok(target, { type: 'setViewportSize', width: 800, height: 600 });
    ok(target, { type: 'setTool', tool: 'text' });
    const modifiers = { shift: false, alt: false, meta: false, ctrl: false };
    for (const kind of ['pointerdown', 'pointerup'] as const) {
      const event = { kind, point: { x: 300, y: 300 }, modifiers };
      target.execute({ type: 'input', event });
    }
    expect(target.getSnapshot().textEdit?.pending).toBeTruthy();
    const html = markup(target, PropertySections);
    expect(html).toContain('aria-label="Text formatting"');
    expect(html).not.toContain('text-style-bind');
  });

  it('lists the text styles after the colour styles', () => {
    const target = editor();
    const empty = markup(target, StylesPanel);
    expect(empty).toContain('No text styles');
    ok(target, { type: 'createTextStyle', name: 'Body', style: { ...HEAD_STYLE } });
    const html = markup(target, StylesPanel);
    expect(html).not.toContain('No text styles');
    expect(html).toContain('aria-label="Text style 1 name"');
    expect(html).toMatch(/data-testid="text-style-1-summary"[^>]*>Inter 40.5 Bold Italic</u);
    expect(html).toMatch(/aria-expanded="false" data-testid="text-style-1-edit"/u);
    expect(html).not.toContain('text-style-1-fields');
    const order = ['Colour styles', 'Text styles', 'Variables'].map((name) =>
      html.indexOf(`<legend>${name}`),
    );
    expect(order).toEqual([...order].sort((x, y) => x - y));
  });
});
