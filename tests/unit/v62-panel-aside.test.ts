// V-62 contract (docs/plans/viz-v62-panel-names-contract.md), V62-A3: the Appearance aside that
// `?bench=1` measures (M8-N5) keeps the markup it had at c9133e2, which the committed files hold,
// with V-71's stroke position menu, V-133's two gradient types, V-167's stroke sides menu and
// V-170's smoothing field added, and the swatch borders written as V-162's theme properties, whose
// fallbacks are the colours they had.
import { createCounterIdSource, createEditor, type Command } from '@vector-studio/editor-core';
import { AppearancePanel, EditorProvider } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 0.5 };
const gradient = (kind: 'linear' | 'radial') => ({
  kind,
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: BLUE },
  ],
  transform: [1, 0, 0, 1, 0, 0] as const,
  spread: 'pad' as const,
});

/** The aside's markup, one tag per line, for rectangles `a` and `b` after `commands`. */
function aside(select: readonly string[], commands: (a: string, b: string) => Command[]): string {
  const target = createEditor({ ids: createCounterIdSource('n') });
  const ok = (command: Command) => {
    const result = target.execute(command);
    if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
    return result.ids;
  };
  const [a, b] = [0, 40].map(
    (x) =>
      ok({ type: 'createRectangle', frame: { x, y: 0, width: 20, height: 20 }, fill: RED })[0]!,
  );
  for (const command of commands(a!, b!)) ok(command);
  ok({ type: 'setSelection', ids: select.map((name) => (name === 'a' ? a! : b!)) });
  const html = renderToString(
    createElement(EditorProvider, { editor: target }, createElement(AppearancePanel)),
  );
  // React's generated IDs depend on the tree above the panel, not on the panel.
  return `${html.replace(/id="_R_[^"]*"/gu, 'id="_"').replaceAll('><', '>\n<')}\n`;
}

const file = (name: string) => `../fixtures/v62-panel/${name}.html`;

describe('V62-A3 the Appearance aside is unchanged', () => {
  it('for a solid fill with a dashed stroke', async () => {
    const html = aside(['a'], (a) => [
      {
        type: 'setStyle',
        ids: [a],
        style: { stroke: { width: 2, dash: { pattern: [4, 2], phase: 1 } } },
      },
    ]);
    await expect(html).toMatchFileSnapshot(file('solid-stroke'));
  });

  it('for a gradient fill and stroke', async () => {
    const html = aside(['a'], (a) => [
      {
        type: 'setStyle',
        ids: [a],
        style: { fill: gradient('linear'), stroke: { color: gradient('radial') } },
      },
    ]);
    await expect(html).toMatchFileSnapshot(file('gradients'));
  });

  it('for two fills', async () => {
    const html = aside(['a'], (a) => [{ type: 'addFill', ids: [a] }]);
    await expect(html).toMatchFileSnapshot(file('two-fills'));
  });

  it('for a mixed selection', async () => {
    const html = aside(['a', 'b'], (a) => [
      { type: 'setStyle', ids: [a], style: { fill: BLUE, opacity: 0.5, stroke: {} } },
    ]);
    await expect(html).toMatchFileSnapshot(file('mixed'));
  });
});
