// V-62 contract (docs/plans/viz-v62-panel-names-contract.md), V62-A1 and A2: every text field and
// menu of the property panel has a visible name that its accessible name contains, and the menus
// show words with the model's values.
import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PANEL_CASES } from '../support/v62-panel-cases.js';

type Control = { tag: string; label: string; visible: string | null; options: [string, string][] };

const unescape = (text: string) => text.replaceAll('&amp;', '&').replaceAll('<!-- -->', '');

/** The text fields and menus of `html`, each with the text of the `<label>` around it. */
function controls(html: string): Control[] {
  const found: Control[] = [];
  let label: { text: string; from: number } | null = null;
  let option: { value: string; text: string } | null = null;
  for (const [token] of html.replaceAll('<!-- -->', '').matchAll(/<[^>]+>|[^<]+/gu)) {
    const attribute = (name: string) => new RegExp(` ${name}="([^"]*)"`, 'u').exec(token)?.[1];
    if (token.startsWith('<label')) label = { text: '', from: found.length };
    else if (token === '</label>') {
      for (const control of found.slice(label!.from)) control.visible = label!.text.trim();
      label = null;
    } else if (token.startsWith('<select') || /^<input type="text"/u.test(token)) {
      const tag = token.startsWith('<select') ? 'select' : 'input';
      found.push({ tag, label: attribute('aria-label') ?? '', visible: null, options: [] });
    } else if (token.startsWith('<option')) option = { value: attribute('value') ?? '', text: '' };
    else if (token === '</option>') {
      found.at(-1)!.options.push([option!.value, unescape(option!.text)]);
      option = null;
    } else if (!token.startsWith('<')) {
      if (option !== null) option.text += token;
      else if (label !== null) label.text += token;
    }
  }
  return found;
}

/** The panel's controls per selection. */
const CASES: Readonly<Record<string, () => Control[]>> = Object.fromEntries(
  Object.entries(PANEL_CASES).map(([name, build]) => [
    name,
    () =>
      controls(
        renderToString(
          createElement(EditorProvider, { editor: build() }, createElement(PropertyPanel)),
        ),
      ),
  ]),
);

const seen = (name: string, label: string) =>
  CASES[name]!().find((control) => control.label === label);

describe('V62-A1 visible names', () => {
  it.each(Object.keys(CASES))('names every text field and menu for %s', (name) => {
    const found = CASES[name]!();
    expect(found.length).toBeGreaterThan(3);
    for (const { label, visible } of found) {
      expect(label).not.toBe('');
      // V146-R2: a corner mark stands for the name.
      if (label.startsWith('Corner radius ')) {
        expect(visible).toBe('');
        continue;
      }
      expect(visible, `${label} has no visible name`).toBeTruthy();
      if (visible === '°') continue;
      // A unit after the field is not part of its name.
      const text = visible!.replace(/%$/u, '').toLowerCase();
      expect(label.toLowerCase(), `${visible} names ${label}`).toContain(text);
    }
  });

  it('covers the fields the contract lists', () => {
    const labels = new Set(
      Object.values(CASES).flatMap((build) => build().map((control) => control.label)),
    );
    for (const label of [
      'Miter limit',
      'Dash phase',
      'Fill 2 blend mode',
      'Tile scale',
      'Fill stop 2 alpha',
      'Fill angle',
      'End arrow',
      'Vertical constraint',
      'Line height',
      'Font family',
      'Cross alignment',
      'Line gap',
      'Placement',
      'Min width',
      'Max height',
      'Height sizing',
      'Effect 1 kind',
      'Layout grid 3 alignment',
      'Property 1 name',
      'Component property 1 name',
      'Add property',
      'Text property',
      'Visible property',
      'Swap property',
      'Property Label',
      'Layer property Kind',
      'Layer fill colour',
      'Layer opacity',
      'Layer fill scale mode',
      'Layer fill tile scale',
      'Image exposure',
      'Layer fill image shadows',
      'Canvas grid opacity',
    ]) {
      expect(labels, label).toContain(label);
    }
  });
});

describe('V62-A2 option words', () => {
  const PAINTS = [
    ['none', 'None'],
    ['solid', 'Solid'],
    ['linear', 'Linear gradient'],
    ['radial', 'Radial gradient'],
    ['angular', 'Angular gradient'],
    ['diamond', 'Diamond gradient'],
    ['image', 'Image'],
  ];
  it.each([
    ['a path', 'Fill type', PAINTS],
    ['a path', 'Stroke type', PAINTS.slice(1, -1)],
    [
      'gradients',
      'Fill spread',
      [
        ['pad', 'Pad'],
        ['reflect', 'Reflect'],
        ['repeat', 'Repeat'],
      ],
    ],
    [
      'a path',
      'Stroke cap',
      [
        ['butt', 'Butt'],
        ['round', 'Round'],
        ['square', 'Square'],
      ],
    ],
    [
      'a dashed rectangle',
      'Stroke position',
      [
        ['center', 'Centre'],
        ['inside', 'Inside'],
        ['outside', 'Outside'],
      ],
    ],
    [
      'a path',
      'Stroke join',
      [
        ['miter', 'Miter'],
        ['round', 'Round'],
        ['bevel', 'Bevel'],
      ],
    ],
    [
      'a line',
      'Start arrow',
      [
        ['none', 'None'],
        ['line', 'Line'],
        ['triangle', 'Triangle'],
      ],
    ],
    [
      'a child of a frame',
      'Horizontal constraint',
      [
        ['start', 'Left'],
        ['end', 'Right'],
        ['startEnd', 'Left and right'],
        ['center', 'Centre'],
        ['scale', 'Scale'],
      ],
    ],
    [
      'a child of a frame',
      'Vertical constraint',
      [
        ['start', 'Top'],
        ['end', 'Bottom'],
        ['startEnd', 'Top and bottom'],
        ['center', 'Centre'],
        ['scale', 'Scale'],
      ],
    ],
    [
      'a text',
      'Text sizing',
      [
        ['autoWidth', 'Auto width'],
        ['autoHeight', 'Auto height'],
        ['fixed', 'Fixed size'],
      ],
    ],
    [
      'a text',
      'Text align',
      [
        ['left', 'Left'],
        ['center', 'Centre'],
        ['right', 'Right'],
      ],
    ],
    [
      'a frame with auto layout and layout grids',
      'Layout grid 1 type',
      [
        ['grid', 'Grid'],
        ['columns', 'Columns'],
        ['rows', 'Rows'],
      ],
    ],
    [
      'a frame with auto layout and layout grids',
      'Layout grid 2 alignment',
      [
        ['stretch', 'Stretch'],
        ['start', 'Left'],
        ['center', 'Centre'],
        ['end', 'Right'],
      ],
    ],
    [
      'a frame with auto layout and layout grids',
      'Layout grid 3 alignment',
      [
        ['stretch', 'Stretch'],
        ['start', 'Top'],
        ['center', 'Centre'],
        ['end', 'Bottom'],
      ],
    ],
    [
      'a child of an auto layout frame',
      'Height sizing',
      [
        ['fixed', 'Fixed'],
        ['fill', 'Fill'],
      ],
    ],
    [
      'a component with auto layout',
      'Width sizing',
      [
        ['fixed', 'Fixed'],
        ['hug', 'Hug'],
      ],
    ],
    [
      'a frame with auto layout and layout grids',
      'Width sizing',
      [
        ['fixed', 'Fixed'],
        ['hug', 'Hug'],
      ],
    ],
  ])('for %s, %s', (name, label, options) => {
    expect(seen(name, label)?.options).toEqual(options);
  });
});
