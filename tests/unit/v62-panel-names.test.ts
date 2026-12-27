// V-62 contract (docs/plans/viz-v62-panel-names-contract.md), V62-A1 and A2: every text field and
// menu of the property panel has a visible name that its accessible name contains, and the menus
// show words with the model's values.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createCounterIdSource, createEditor, type Command } from '@vector-studio/editor-core';
import { validateDocument, type Effect } from '@vector-studio/model';
import { EditorProvider, PropertyPanel, setInstanceFocus } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { base } from '../support/v122-properties.js';
import { makeAsset } from '../support/v32-images.js';

type Target = ReturnType<typeof createEditor>;
type Control = { tag: string; label: string; visible: string | null; options: [string, string][] };

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BOX = { x: 0, y: 0, width: 60, height: 40 };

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

function ok(target: Target, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

const panel = (target: Target): Control[] =>
  controls(
    renderToString(createElement(EditorProvider, { editor: target }, createElement(PropertyPanel))),
  );

/** The panel's controls for what `build` makes and returns, selected. */
function shown(build: (target: Target) => readonly string[]): Control[] {
  const target = createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
  ok(target, { type: 'setSelection', ids: build(target) });
  return panel(target);
}

const rect = (target: Target, parent?: string) =>
  ok(target, {
    type: 'createRectangle',
    frame: BOX,
    ...(parent === undefined ? {} : { parent }),
  });

const gradient = (kind: 'linear' | 'radial') => ({
  kind,
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: { ...RED, a: 0.5 } },
  ],
  transform: [1, 0, 0, 1, 0, 0] as const,
  spread: 'pad' as const,
});

function frame(target: Target): string {
  const [id] = ok(target, { type: 'createFrame', frame: { ...BOX, width: 200, height: 200 } });
  rect(target, id);
  ok(target, { type: 'addAutoLayout', ids: [id!] });
  return id!;
}

const EFFECTS: readonly Effect['kind'][] = [
  'dropShadow',
  'innerShadow',
  'layerBlur',
  'backgroundBlur',
];

const GRID = { visible: true, color: RED } as const;
const BAND = { ...GRID, count: 3, gutter: 4, offset: 0, size: 10, align: 'stretch' } as const;

const CASES: Readonly<Record<string, () => Control[]>> = {
  nothing: () => shown(() => []),
  'a dashed rectangle': () =>
    shown((target) => {
      const ids = rect(target);
      const stroke = { width: 2, dash: { pattern: [4, 2], phase: 1 } };
      ok(target, { type: 'setStyle', ids, style: { stroke } });
      return ids;
    }),
  'two fills': () =>
    shown((target) => {
      const ids = rect(target);
      ok(target, { type: 'addFill', ids });
      return ids;
    }),
  'a mixed selection': () =>
    shown((target) => {
      const ids = [...rect(target), ...rect(target)];
      ok(target, { type: 'setStyle', ids: [ids[0]!], style: { opacity: 0.5, fill: RED } });
      return ids;
    }),
  'an image fill': () =>
    shown((target) => {
      const ids = rect(target);
      ok(target, { type: 'setImageFill', ids, asset: makeAsset(5), scaleMode: 'tile' });
      return ids;
    }),
  gradients: () =>
    shown((target) => {
      const ids = rect(target);
      const style = { fill: gradient('linear'), stroke: { color: gradient('radial') } };
      ok(target, { type: 'setStyle', ids, style });
      return ids;
    }),
  'a line': () =>
    shown((target) =>
      ok(target, { type: 'createLine', start: { x: 0, y: 0 }, end: { x: 40, y: 20 } }),
    ),
  'a path': () =>
    shown((target) =>
      ok(target, { type: 'createPath', verbs: ['move', 'line'], points: [0, 0, 40, 20] }),
    ),
  'a text': () =>
    shown((target) =>
      ok(target, {
        type: 'createText',
        frame: BOX,
        runs: [{ text: 'abc', family: 'Inter', size: 16, color: RED }],
      }),
    ),
  'a frame with auto layout and layout grids': () =>
    shown((target) => {
      const id = frame(target);
      const layoutGrids = [
        { ...GRID, type: 'grid', size: 8 },
        { ...BAND, type: 'columns' },
        { ...BAND, type: 'rows' },
      ] as const;
      ok(target, { type: 'setNodeProps', id, props: { layoutGrids } });
      return [id];
    }),
  'a frame with wrapping auto layout': () =>
    shown((target) => {
      const id = frame(target);
      ok(target, {
        type: 'setLayout',
        ids: [id],
        autoLayout: { direction: 'horizontal', wrap: true },
      });
      return [id];
    }),
  // V-125, V125-A03.
  'a component with auto layout': () =>
    shown((target) => {
      const id = frame(target);
      ok(target, { type: 'createSymbol', ids: [id] });
      return [id];
    }),
  'a child of an auto layout frame': () => shown((target) => rect(target, frame(target))),
  'a child of a frame': () =>
    shown((target) => {
      const [id] = ok(target, { type: 'createFrame', frame: BOX });
      return rect(target, id);
    }),
  ...Object.fromEntries(
    EFFECTS.map((kind) => [
      `a ${kind} effect`,
      () =>
        shown((target) => {
          const ids = rect(target);
          ok(target, { type: 'addEffect', ids, kind });
          return ids;
        }),
    ]),
  ),
  'an instance layer with a tiled image': () => {
    const target = createEditor({
      ids: createCounterIdSource('n'),
      textLayout: createFakeTextLayout(),
    });
    const ids = rect(target);
    ok(target, { type: 'setImageFill', ids, asset: makeAsset(5), scaleMode: 'tile' });
    const [symbol] = ok(target, { type: 'createSymbol', ids });
    const [id] = ok(target, { type: 'createInstance', symbol: symbol! });
    ok(target, { type: 'setSelection', ids: [id!] });
    setInstanceFocus(target, id!, ids[0]!);
    return panel(target);
  },
  ...Object.fromEntries(
    (['set1', 'sA', 'inst1'] as const).map((id) => [
      `the variants fixture's ${id}`,
      () => {
        const file = path.resolve(import.meta.dirname, '../fixtures/v37-variants/variants.v8.json');
        const result = validateDocument(JSON.parse(readFileSync(file, 'utf8')));
        if (!result.ok) throw new Error(result.code);
        const target = createEditor({
          document: result.document,
          ids: createCounterIdSource('n'),
          textLayout: createFakeTextLayout(),
        });
        ok(target, { type: 'setSelection', ids: [id] });
        if (id === 'inst1') setInstanceFocus(target, id, 'r1');
        return panel(target);
      },
    ]),
  ),
  // V-122, V122-U3 to U5.
  ...Object.fromEntries(
    (['button', 'chips', 'ico', 'label', 'one', 'big'] as const).map((id) => [
      `the component properties fixture's ${id}`,
      () => {
        const target = createEditor({
          document: base({ one: { properties: { t: 'Stop', b: false } } }),
          ids: createCounterIdSource('n'),
          textLayout: createFakeTextLayout(),
        });
        ok(target, { type: 'setSelection', ids: [id] });
        if (id === 'big') setInstanceFocus(target, id, 'btn');
        return panel(target);
      },
    ]),
  ),
};

const seen = (name: string, label: string) =>
  CASES[name]!().find((control) => control.label === label);

describe('V62-A1 visible names', () => {
  it.each(Object.keys(CASES))('names every text field and menu for %s', (name) => {
    const found = CASES[name]!();
    expect(found.length).toBeGreaterThan(3);
    for (const { label, visible } of found) {
      expect(label).not.toBe('');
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
