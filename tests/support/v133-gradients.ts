import type { Color, DocumentV8, Gradient, GradientKind } from '@vector-studio/model';
import { build, instance, symbol } from './v122-nested.js';
import { bool, box, fill, pathSpec, stroke, valid } from './v129-documents.js';

// V-133 (docs/plans/viz-v133-angular-diamond-gradients-contract.md): documents with a gradient in
// each place a document stores one (V133-S3).

export const color = (r: number, g: number, b: number, a = 1): Color => ({ r, g, b, a });

export const gradient = (kind: GradientKind, more: Partial<Gradient> = {}): Gradient => ({
  kind,
  transform: [0.5, 0, 0, 0.5, 0.5, 0.5],
  stops: [
    { offset: 0, color: color(1, 0, 0) },
    { offset: 1, color: color(0, 0, 1) },
  ],
  spread: 'pad',
  ...more,
});

type Spec = Parameters<typeof build>[0][string];

export const textRun = (paint: Color | Gradient) => ({
  text: 'word',
  family: 'Arial',
  size: 20,
  color: paint,
});
const text = (paint: Color | Gradient): Spec => ({
  type: 'text',
  ...box(0, 0, 100, 40),
  align: 'left',
  lineHeight: 1.2,
  letterSpacing: 0,
  sizing: 'fixed',
  runs: [textRun(paint)],
  fills: undefined,
  stroke: undefined,
});
const plain = color(0, 1, 0);

/** Each place of V133-S3: a document whose only gradient there is `paint`. */
export const PLACES: Readonly<Record<string, (paint: Gradient) => DocumentV8>> = {
  'a fill': (paint) => built({ a: { fills: [fill(1), { ...fill(1), paint }] } }),
  'a stroke': (paint) => built({ a: { stroke: stroke(2, { color: paint }) } }),
  'a further stroke': (paint) =>
    built({ a: { stroke: stroke(2), moreStrokes: [stroke(1), stroke(3, { color: paint })] } }),
  'a text run': (paint) => built({ a: text(paint) }),
  'a colour style': (paint) => ({
    ...built({ a: {} }),
    colorStyles: [
      { id: 'plain', name: 'Plain', paint: plain },
      { id: 'style', name: 'Style', paint },
    ],
  }),
  "an override's fill": (paint) => overriding({ fills: [{ ...fill(1), paint }] }),
  "an override's stroke": (paint) => overriding({ stroke: stroke(2, { color: paint }) }),
  "an override's further stroke": (paint) =>
    overriding({ moreStrokes: [stroke(3, { color: paint })] }),
  "an instance's text": (paint) =>
    built({
      card: symbol({ word: text(plain) }, box(0, 0, 100, 50)),
      copy: instance('card', {
        ...box(200, 0, 100, 50),
        textOverrides: { word: { runs: [textRun(paint)] } },
      }),
    }),
};

const built = (page: Record<string, Spec>): DocumentV8 => valid(clean(build(page)));

const overriding = (override: object): DocumentV8 =>
  built({
    card: symbol(
      { inner: { ...box(0, 0, 40, 40), stroke: stroke(1), moreStrokes: [stroke(1)] } },
      box(0, 0, 100, 50),
    ),
    copy: instance('card', { ...box(200, 0, 100, 50), overrides: { inner: override } }),
  });

/** `build` gives every node fills and a stroke; a text has neither. */
const clean = (document: DocumentV8): DocumentV8 =>
  JSON.parse(JSON.stringify(document)) as DocumentV8;

const STOPS: Gradient['stops'] = [
  { offset: 0.1, color: color(1, 0.1, 0) },
  { offset: 0.4, color: color(0.2, 0.9, 0.4) },
  { offset: 0.4, color: color(1, 0.9, 0) },
  { offset: 0.9, color: color(0, 0.2, 1) },
];

/** Both kinds in every place, for the committed fixture and the check with an older build. */
export function pageDocument(): DocumentV8 {
  const page: Record<string, Spec> = {};
  (['angular', 'diamond'] as const).forEach((kind, row) => {
    const paint = gradient(kind, { stops: STOPS });
    const at = (x: number, more: object = {}) => ({ ...box(x, 200 * row, 100, 80), ...more });
    page[`${kind}-fill`] = at(0, { fills: [{ ...fill(1), paint }] });
    page[`${kind}-turned`] = at(150, { rotation: 0.5, fills: [{ ...fill(1), paint }] });
    page[`${kind}-path`] = pathSpec(at(300, { fills: [{ ...fill(1), paint }] }));
    page[`${kind}-strokes`] = at(450, {
      stroke: stroke(12, { color: paint }),
      moreStrokes: [stroke(4, { color: { ...paint, spread: 'reflect' } })],
    });
    page[`${kind}-text`] = { ...text(paint), ...at(600) };
    page[`${kind}-boolean`] = bool(
      { [`${kind}-one`]: box(0, 0, 60, 60), [`${kind}-two`]: box(30, 30, 70, 50) },
      at(750, { op: 'union', fills: [{ ...fill(1), paint }] }),
    );
    page[`${kind}-card`] = symbol(
      { [`${kind}-inner`]: { ...box(0, 0, 40, 40) }, [`${kind}-word`]: text(plain) },
      at(900),
    );
    page[`${kind}-copy`] = instance(`${kind}-card`, {
      ...at(1050),
      overrides: {
        [`${kind}-inner`]: { fills: [{ ...fill(1), paint }], stroke: stroke(3, { color: paint }) },
      },
      textOverrides: { [`${kind}-word`]: { runs: [textRun(paint)] } },
    });
  });
  return valid({
    ...clean(build(page)),
    colorStyles: [
      { id: 'angular-style', name: 'Angular', paint: gradient('angular', { stops: STOPS }) },
      { id: 'diamond-style', name: 'Diamond', paint: gradient('diamond', { stops: STOPS }) },
    ],
  });
}
