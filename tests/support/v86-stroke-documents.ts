import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Stroke,
} from '@vector-studio/editor-core';
import type { DocumentFixture } from './v71-stroke-documents.js';
import {
  BLUE,
  CENTRE,
  ellipse,
  polygons,
  RECT,
  RED,
  rectangle,
  shape,
  STAR,
  type Outline,
  type Shape,
} from './v71-stroke-oracle.js';

// V-86 contract (docs/plans/viz-v86-multiple-strokes-contract.md), V86-A06: layers with three
// strokes as documents, each with V71-G1's regions of its fill and strokes in paint order.

const GREEN = { r: 0, g: 1, b: 0, a: 1 };
const YELLOW = { r: 1, g: 1, b: 0, a: 0.5 };
const MAGENTA = { r: 1, g: 0, b: 1, a: 1 };
/** Bottom first. Each shows beside the others, and the translucent one over fill and stroke. */
const LIST = [
  { color: GREEN, width: 16 },
  { color: YELLOW, width: 12, align: 'inside' },
  { color: MAGENTA, width: 4, align: 'outside' },
] as const;

const BOX = [20, 15, 60, 50] as const;
const frameOf = ([x, y, width, height]: readonly [number, number, number, number]) => ({
  x,
  y,
  width,
  height,
});

const strokes = (join: Stroke['join']): Stroke[] =>
  LIST.map((stroke) => ({ ...stroke, cap: 'butt', join, miterLimit: 4, dash: null }));

/** The fill of `outline` and its three strokes. */
const stack = (outline: Outline, mitre?: typeof BOX): Shape[] => [
  shape(outline, { stroke: null }),
  ...LIST.map(({ color, ...rest }) =>
    shape(outline, {
      fill: null,
      stroke: color,
      ...rest,
      ...(mitre === undefined ? {} : { mitre }),
    }),
  ),
];

type Run = (command: Command) => string;

function fixture(id: string, build: (run: Run) => string, shapes: Shape[]): DocumentFixture {
  const editor = createEditor({ ids: createCounterIdSource('n') });
  const root = build((command) => {
    const result = editor.execute(command);
    if (!result.ok) throw new Error(`${id}: ${command.type}: ${result.code} ${result.path ?? ''}`);
    return result.ids[0] ?? '';
  });
  const document = editor.query({ type: 'document' });
  return { id: `three strokes, ${id}`, document, root, shapes, oneNode: false };
}

/** A layer made by `command`, with the three strokes. */
const layer = (id: string, command: Command, join: Stroke['join'], shapes: Shape[]) =>
  fixture(
    id,
    (run) => {
      const node = run(command);
      run({ type: 'setStyle', ids: [node], style: { strokes: strokes(join) } });
      return node;
    },
    shapes,
  );

export function strokeListFixtures(): readonly DocumentFixture[] {
  const content = [35, 30, 30, 20] as const;
  const [fill, ...borders] = stack(RECT, BOX);
  return [
    layer(
      'rectangle',
      { type: 'createRectangle', frame: frameOf(BOX), fill: RED },
      'miter',
      stack(RECT, BOX),
    ),
    layer(
      'ellipse',
      {
        type: 'createEllipse',
        frame: { x: CENTRE[0] - 32, y: CENTRE[1] - 22, width: 64, height: 44 },
        fill: RED,
      },
      'round',
      stack(ellipse(CENTRE, 32, 22)),
    ),
    layer(
      'path',
      {
        type: 'createPath',
        verbs: STAR.geometry.verbs,
        points: STAR.geometry.points,
        fillRule: 'nonzero',
        fill: RED,
      },
      'round',
      stack(STAR),
    ),
    // A line's strokes are centred, whatever their position says.
    layer(
      'line',
      { type: 'createLine', start: { x: 20, y: 40 }, end: { x: 80, y: 40 } },
      'miter',
      LIST.map(({ color, width }) =>
        shape(polygons(rectangle(20, 40 - width / 2, 60, width)), { fill: color, stroke: null }),
      ),
    ),
    fixture(
      'frame',
      (run) => {
        const parent = run({ type: 'createFrame', frame: frameOf(BOX), fill: RED });
        run({ type: 'setStyle', ids: [parent], style: { strokes: strokes('miter') } });
        run({
          type: 'createRectangle',
          frame: frameOf(content),
          fill: BLUE,
          stroke: null,
          parent,
        });
        return parent;
      },
      [fill!, shape(polygons(rectangle(...content)), { fill: BLUE, stroke: null }), ...borders],
    ),
  ];
}
