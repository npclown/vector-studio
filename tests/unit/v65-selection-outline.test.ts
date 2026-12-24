import { createEditor, DEFAULT_RECTANGLE_FILL, type Command } from '@vector-studio/editor-core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { SelectionOverlay } from '../../apps/next-host/src/overlay.js';
import { colorHex } from '../../packages/ui/src/appearance-model.js';

// V-65 contract (docs/plans/viz-v65-selection-outline-contract.md): the selection outline is a blue
// line on a wider white one, so that it shows on any colour.

type Line = Extract<Command, { type: 'createLine' }>;

function overlay(selected: boolean, end?: Line['end']): string {
  const editor = createEditor();
  const created =
    end !== undefined
      ? editor.execute({ type: 'createLine', start: { x: 10, y: 20 }, end })
      : editor.execute({ type: 'createRectangle', frame: { x: 10, y: 20, width: 40, height: 30 } });
  if (!created.ok) throw new Error(created.code);
  editor.execute({ type: 'setSelection', ids: selected ? created.ids : [] });
  return renderToString(
    createElement(SelectionOverlay, {
      snapshot: editor.getSnapshot(),
      handles: editor.query({ type: 'handles' }),
      width: 200,
      height: 100,
    }),
  );
}

/** The attributes of the overlay's polygons, in drawing order. */
const polygons = (html: string) =>
  [...html.matchAll(/<polygon ([^>]*)>/gu)].map((match): Readonly<Record<string, string>> =>
    Object.fromEntries(
      [...match[1]!.matchAll(/([\w-]+)="([^"]*)"/gu)].map((a): [string, string] => [a[1]!, a[2]!]),
    ),
  );

/** The WCAG relative luminance of a `#rgb` or `#rrggbb` colour. */
function luminance(hex: string): number {
  const digits = hex.slice(1);
  const full = digits.length === 3 ? digits.replace(/./gu, '$&$&') : digits;
  const [r, g, b] = [0, 2, 4].map((at) => {
    const v = parseInt(full.slice(at, at + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [one, two] = [luminance(a), luminance(b)];
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

describe('V65-A1 selection outline', () => {
  test('a blue line on a wider white one, on the same box', () => {
    const drawn = polygons(overlay(true));
    expect(drawn).toHaveLength(2);
    const [casing, line] = drawn;
    expect(casing).toMatchObject({
      'data-testid': 'selection-casing',
      points: '10,20 50,20 50,50 10,50',
      fill: 'none',
      stroke: '#fff',
      'stroke-width': '4',
    });
    expect(line).toMatchObject({
      'data-testid': 'selection',
      points: casing!['points'],
      fill: 'none',
      stroke: '#1e78ff',
      'stroke-width': '2',
    });
    expect(contrast(line!['stroke']!, casing!['stroke']!)).toBeGreaterThanOrEqual(3);
    expect(contrast(casing!['stroke']!, colorHex(DEFAULT_RECTANGLE_FILL))).toBeGreaterThanOrEqual(
      3,
    );
  });

  test.each([
    { x: 50, y: 20 },
    { x: 10, y: 60 },
    { x: 50, y: 20.0000001 },
  ])('a straight line to $x, $y keeps the thin outline, which does not hide it', (end) => {
    const drawn = polygons(overlay(true, end));
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toMatchObject({ 'data-testid': 'selection', 'stroke-width': '1' });
  });

  test('neither without a selection', () => {
    expect(polygons(overlay(false))).toEqual([]);
  });
});
