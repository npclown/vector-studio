import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type Gradient,
  type GradientKind,
} from '@vector-studio/editor-core';
import { AppearancePanel, EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  linearTransform,
  paintForKind,
  RADIAL_TRANSFORM,
} from '../../packages/ui/src/appearance-model.js';
import { paintCss } from '../../packages/ui/src/styles-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';
import { color, gradient, textRun } from '../support/v133-gradients.js';

// V-133 contract (docs/plans/viz-v133-angular-diamond-gradients-contract.md), section 7 and R2
// (V133-A10): the two types in the panel's lists, a change of type, and the swatches.

const NEW = ['angular', 'diamond'] as const satisfies readonly GradientKind[];
const RED = color(1, 0, 0);

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

/** The markup of `panel` for what `build` makes and returns, selected. */
function html(build: (target: Editor) => readonly string[], panel: ComponentType = PropertyPanel) {
  const target = createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
  ok(target, { type: 'setSelection', ids: build(target) });
  return renderToString(
    createElement(EditorProvider, { editor: target }, createElement(panel)),
  ).replaceAll('<!-- -->', '');
}
/** The options of a menu as `value: words`, the chosen one marked. */
function options(markup: string, label: string): string[] {
  const menu = new RegExp(`<select[^>]*aria-label="${label}"[^>]*>(.*?)</select>`, 'su').exec(
    markup,
  );
  if (menu === null) throw new Error(`no menu ${label}`);
  return [...menu[1]!.matchAll(/<option([^>]*)>([^<]*)</gu)].map(
    ([, attributes, words]) =>
      `${/value="([^"]*)"/u.exec(attributes!)?.[1] ?? ''}: ${words}` +
      (attributes!.includes('selected') ? ' *' : ''),
  );
}
const labels = (markup: string) =>
  [...markup.matchAll(/aria-label="([^"]*)"/gu)].map(([, label]) => label!);

const rect = (target: Editor, fill: Gradient | typeof RED | null = RED) => {
  const ids = ok(target, {
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 200, height: 100 },
  });
  ok(target, { type: 'setStyle', ids, style: { fill } });
  return ids;
};

const GRADIENTS = [
  'linear: Linear gradient',
  'radial: Radial gradient',
  'angular: Angular gradient',
  'diamond: Diamond gradient',
];

describe('V133-P1 the type lists', () => {
  it('have the two types after the radial one', () => {
    const cases: readonly (readonly [string, string, string, string])[] = [
      // The three forms of the fills' list: no fill, one, and a row each.
      ['none', html((t) => rect(t, null)), 'Fill type', 'NSI'],
      ['one', html((t) => [...rect(t), ...rect(t)]), 'Fill type', 'NSI'],
      [
        'rows, top',
        html((t) => {
          const ids = rect(t);
          ok(t, { type: 'addFill', ids });
          return ids;
        }),
        'Fill type',
        'NSI',
      ],
      [
        'rows, lower',
        html((t) => {
          const ids = rect(t);
          ok(t, { type: 'addFill', ids });
          return ids;
        }),
        'Fill 2 type',
        'NS',
      ],
      [
        'a lower image',
        html((t) => {
          const ids = rect(t);
          ok(t, { type: 'setImageFill', ids, asset: makeAsset(5), scaleMode: 'fill' });
          ok(t, { type: 'addFill', ids });
          return ids;
        }),
        'Fill 2 type',
        'NSI',
      ],
      [
        'a stroke',
        html((t) => {
          const ids = rect(t);
          ok(t, { type: 'addStroke', ids });
          return ids;
        }),
        'Stroke type',
        'S',
      ],
      [
        'a text',
        html((t) =>
          ok(t, {
            type: 'createText',
            frame: { x: 0, y: 0, width: 0, height: 0 },
            runs: [textRun(RED)],
            sizing: 'autoWidth',
          }),
        ),
        'Text type',
        'S',
      ],
    ];
    for (const [what, markup, label, others] of cases) {
      const list = options(markup, label).map((option) => option.replace(' *', ''));
      expect(list, what).toEqual([
        ...(others.includes('N') ? ['none: None'] : []),
        'solid: Solid',
        ...GRADIENTS,
        ...(others.includes('I') ? ['image: Image'] : []),
      ]);
    }
  });

  it('shows the stored values in the aside', () => {
    const markup = html((t) => rect(t, gradient('angular')), AppearancePanel);
    expect(options(markup, 'Fill type').slice(-5)).toEqual([
      'linear: linear',
      'radial: radial',
      'angular: angular *',
      'diamond: diamond',
      'image: Image',
    ]);
  });
});

describe('V133-P1, P3 the gradient fields', () => {
  const FIELDS = [
    'stop 1 offset',
    'stop 1 colour',
    'stop 1 alpha',
    'stop 2 offset',
    'stop 2 colour',
    'stop 2 alpha',
  ];
  const show = (paint: Gradient) =>
    html((t) => {
      const ids = rect(t, paint);
      ok(t, { type: 'addStroke', ids });
      ok(t, { type: 'setStroke', ids, index: 0, patch: { color: paint } });
      return ids;
    });
  const letters = (paint: Gradient) =>
    html((t) =>
      ok(t, {
        type: 'createText',
        frame: { x: 0, y: 0, width: 0, height: 0 },
        runs: [textRun(paint)],
        sizing: 'autoWidth',
      }),
    );

  it.each(NEW)('are those of a radial gradient for %s', (kind) => {
    for (const [prefix, make] of [
      ['Fill', show],
      ['Stroke', show],
      ['Text', letters],
    ] as const) {
      const markup = make(gradient(kind));
      const lower = prefix.toLowerCase();
      expect(options(markup, `${prefix} type`).find((option) => option.endsWith('*'))).toBe(
        `${kind}: ${kind === 'angular' ? 'Angular' : 'Diamond'} gradient *`,
      );
      const now = labels(markup);
      for (const field of FIELDS) expect(now).toContain(`${prefix} ${field}`);
      expect(now).toEqual(
        expect.arrayContaining([
          `Add ${lower} stop`,
          `Remove ${lower} stop 2`,
          `Edit on canvas: ${lower}`,
        ]),
      );
      const radial = labels(make(gradient('radial')));
      expect(now).toEqual(
        kind === 'diamond' ? radial : radial.filter((label) => !label.endsWith(' spread')),
      );
      expect(radial).toContain(`${prefix} spread`);
    }
  });

  it('go away for a selection of two types', () => {
    const markup = html((t) => [...rect(t, gradient('angular')), ...rect(t, gradient('diamond'))]);
    expect(labels(markup).filter((label) => /stop|spread/u.test(label))).toEqual([]);
  });
});

describe('V133-P2 a change of type', () => {
  const placed: Gradient['transform'] = [0.3, 0.1, -0.2, 0.4, 0.6, 0.2];

  it.each(NEW)('to %s takes the preset from no centred gradient', (kind) => {
    const stops = [
      { offset: 0, color: RED },
      { offset: 1, color: { ...RED, a: 0 } },
    ];
    const made = { kind, transform: RADIAL_TRANSFORM, spread: 'pad' as const };
    expect(paintForKind(kind, RED)).toEqual({ ...made, stops });
    expect(paintForKind(kind, null)).toEqual({ ...paintForKind('radial', null), kind });
    const image = { kind: 'image', image: 'x', scaleMode: 'fill', scale: 1 } as never;
    expect(paintForKind(kind, image)).toEqual({ ...paintForKind('radial', image), kind });
    const linear = gradient('linear', { transform: placed, spread: 'repeat' });
    expect(paintForKind(kind, linear)).toEqual({ ...linear, kind, transform: RADIAL_TRANSFORM });
  });

  it('keeps the place among the centred types, and not to linear', () => {
    const centred = ['radial', ...NEW] as const;
    for (const from of centred) {
      const paint = gradient(from, { transform: placed, spread: 'reflect' });
      for (const to of centred) expect(paintForKind(to, paint)).toEqual({ ...paint, kind: to });
      expect(paintForKind('linear', paint)).toEqual({
        ...paint,
        kind: 'linear',
        transform: linearTransform(0),
      });
      expect(paintForKind('solid', paint)).toEqual(paint.stops[0]!.color);
    }
  });
});

describe('V133-R2 swatches', () => {
  const paint = {
    transform: [0.3, 0.1, -0.2, 0.4, 0.6, 0.2],
    stops: [
      { offset: 0.1, color: RED },
      { offset: 0.5, color: color(0, 0, 1, 0.5) },
    ],
    spread: 'repeat',
  } as const satisfies Partial<Gradient>;

  it('writes an angular gradient as a conic one from three o’clock', () => {
    expect(paintCss(gradient('angular', paint))).toBe(
      'conic-gradient(from 90deg, rgba(255, 0, 0, 1) 10%, rgba(0, 0, 255, 0.5) 50%)',
    );
  });

  it('writes a diamond gradient as four quarters', () => {
    const stops = 'rgba(255, 0, 0, 1) 5%, rgba(0, 0, 255, 0.5) 25%';
    expect(paintCss(gradient('diamond', paint)).split(/, (?=linear)/u)).toEqual([
      `linear-gradient(to left top, ${stops}) left top / 50% 50% no-repeat`,
      `linear-gradient(to right top, ${stops}) right top / 50% 50% no-repeat`,
      `linear-gradient(to left bottom, ${stops}) left bottom / 50% 50% no-repeat`,
      `linear-gradient(to right bottom, ${stops}) right bottom / 50% 50% no-repeat`,
    ]);
  });

  it('writes an opaque diamond gradient with its colours on the axes below', () => {
    const [red, green, blue] = [RED, color(0, 1, 0), color(0, 0, 1)];
    const stops = [
      { offset: 0, color: red },
      { offset: 0.4, color: green },
      { offset: 0.4, color: blue },
    ];
    const layers = paintCss(gradient('diamond', { stops })).split(/, (?=linear|radial)/u);
    expect(layers).toHaveLength(5);
    expect(layers[0]).toBe(
      'linear-gradient(to left top, rgba(255, 0, 0, 1) 0%, rgba(0, 255, 0, 1) 20%, ' +
        'rgba(0, 0, 255, 1) 20%) left top / 50% 50% no-repeat',
    );
    expect(layers[4]).toBe(
      'radial-gradient(closest-side, rgba(255, 0, 0, 1) 0%, rgba(0, 255, 0, 1) 40%, ' +
        'rgba(0, 0, 255, 1) 40%) no-repeat',
    );
  });

  it('leaves the other two as they were', () => {
    const stops = 'rgba(255, 0, 0, 1) 10%, rgba(0, 0, 255, 0.5) 50%';
    expect(paintCss(gradient('linear', paint))).toBe(`linear-gradient(90deg, ${stops})`);
    expect(paintCss(gradient('radial', paint))).toBe(`radial-gradient(circle, ${stops})`);
  });
});
