import { createEditor, type Editor } from '@vector-studio/editor-core';
import { EditorProvider } from '@vector-studio/react';
import { LayerTree, PageList } from '@vector-studio/ui';
import { createElement, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

// V-146 contract (docs/plans/viz-v146-panel-order-contract.md), section 6, V146-A12: the buttons of
// the page and layer lists show an icon and no text, with their names and tooltips. Their commands
// are pinned by m8-u4-ui-layers.test.ts; the clicks, the look and the Tab stops by
// tests/v146-panel-layout.

const markup = (editor: Editor, component: ComponentType) =>
  renderToString(createElement(EditorProvider, { editor }, createElement(component)));

/** The button `testId` of `html`: its name, tooltip, drawing and shown text. */
function button(html: string, testId: string) {
  const [, attributes, content] = new RegExp(
    `<button ([^>]*data-testid="${testId}"[^>]*)>(.*?)</button>`,
    'u',
  ).exec(html)!;
  const read = (name: string) => new RegExp(` ${name}="([^"]*)"`, 'u').exec(attributes!)?.[1];
  expect(content, testId).toMatch(/^<svg aria-hidden="true"/u);
  return {
    name: read('aria-label'),
    tooltip: read('title'),
    text: content!.replace(/<[^>]*>/gu, ''),
    drawing: content!,
  };
}

describe('V146-A12 the icon buttons of the lists', () => {
  it.each([
    [PageList, 'add-page', 'add page', 'Add page'],
    [PageList, 'duplicate-page', 'duplicate page', 'Duplicate page'],
    [PageList, 'remove-page', 'remove page', 'Remove page'],
    [LayerTree, 'reorder-forward', 'forward', 'Bring forward'],
    [LayerTree, 'reorder-backward', 'backward', 'Send backward'],
    [LayerTree, 'reorder-front', 'front', 'Bring to front'],
    [LayerTree, 'reorder-back', 'back', 'Send to back'],
  ] as const)('%o: %s is named "%s" with the tooltip "%s"', (component, testId, name, tooltip) => {
    const found = button(markup(createEditor(), component), testId);
    expect(found).toMatchObject({ name, tooltip, text: '' });
  });

  it('draws seven different icons', () => {
    const html = markup(createEditor(), PageList) + markup(createEditor(), LayerTree);
    const ids = [...html.matchAll(/data-testid="((?:add|duplicate|remove)-page|reorder-\w+)"/gu)];
    expect(ids).toHaveLength(7);
    expect(new Set(ids.map(([, id]) => button(html, id!).drawing)).size).toBe(7);
  });

  it('the visibility button is an eye that follows the state of the layer', () => {
    const editor = createEditor();
    const made = editor.execute({
      type: 'createRectangle',
      frame: { x: 0, y: 0, width: 10, height: 10 },
    });
    if (!made.ok) throw new Error(made.code);
    const id = made.ids[0]!;
    const read = () => button(markup(editor, LayerTree), `layer-visible-${id}`);
    const shown = read();
    expect(shown).toMatchObject({ name: 'hide', tooltip: 'Hide', text: '' });
    expect(editor.execute({ type: 'setNodeProps', id, props: { visible: false } }).ok).toBe(true);
    const hidden = read();
    expect(hidden).toMatchObject({ name: 'show', tooltip: 'Show', text: '' });
    expect(hidden.drawing).not.toBe(shown.drawing);
  });
});
