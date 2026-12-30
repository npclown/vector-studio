import {
  createCounterIdSource,
  createEditor,
  type Command,
  type CornerRadii,
  type Paint,
  type Stroke,
} from '@vector-studio/editor-core';
import type { SceneAffine, SceneColor } from '@vector-studio/contracts';
import { four, inShape, regions, sided, type Point } from './v167-band.js';
import type { DocumentFixture } from './v71-stroke-documents.js';
import { BLUE, GREEN, RED, ROTATED, type Rgba, type Shape } from './v71-stroke-oracle.js';

// V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), V167-A06 and A07: boxes with
// sided strokes as documents, each with the regions of G1 that its canvas and its exports show.

const BOX = { x: 20, y: 15, width: 60, height: 50 };
const SIZE = { width: BOX.width, height: BOX.height };
const SQUARE: CornerRadii = [0, 0, 0, 0];
const round = (radius: number): CornerRadii => [radius, radius, radius, radius];
const SIDES = four(8, 2, 0, 4);
const BOTTOM = four(0, 0, 8, 0);
/** The bottom left part of the box, also when it is turned. */
const LOW = [26, 58] as const;
const MAGENTA = { r: 1, g: 0, b: 1, a: 1 };
const line = (sides: Stroke['sides'], more: Partial<Stroke> = {}) =>
  sided(sides, { color: GREEN, ...more });
const ALIGNS = [
  ['centred', {}],
  ['inside', { align: 'inside' }],
  ['outside', { align: 'outside' }],
] as const;

/** Green at the left edge of the box to blue at its right one. */
const FADE: Paint = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: GREEN },
    { offset: 1, color: BLUE },
  ],
  spread: 'pad',
};
const fade = (x: number): SceneColor => ({ r: 0, g: 1 - x, b: x, a: 1 });
const CLEAR: Rgba = [0, 0, 0, 0];
const ink = ({ r, g, b, a }: SceneColor, opacity: number): Rgba => [
  ...([r * a * opacity, g * a * opacity, b * a * opacity, a * opacity] as const),
];

type Look = Readonly<{
  /** The colour at `x` across the box, 0 to 1. */
  paint: SceneColor | ((x: number) => SceneColor);
  opacity?: number;
  transform?: SceneAffine;
}>;

/** One region of the box, by a test of its own points, as the oracle composites it. */
function layer(
  name: 'F' | 'S',
  inside: (point: Point) => boolean,
  { paint, opacity = 1, transform = [1, 0, 0, 1, 0, 0] }: Look,
  pastTip: (point: Point) => boolean = () => false,
): Shape {
  const [a, b, c, d, e, f] = transform;
  const det = a * d - b * c;
  return {
    // Only `sample` is read: the scene is the document's own.
    node: undefined as never,
    sample(wx, wy) {
      const [px, py] = [wx - e, wy - f];
      const x = (d * px - c * py) / det - BOX.x;
      const y = (a * py - b * px) / det - BOX.y;
      const within = inside([x, y]);
      const at = Math.min(1, Math.max(0, x / BOX.width));
      const color = typeof paint === 'function' ? paint(at) : paint;
      return {
        // Keeps apart the two sides of a band that thins out: an edge runs between them.
        key: within ? name : pastTip([x, y]) ? 'past the tip' : '-',
        paint: within ? ink(color, opacity) : CLEAR,
        fill: within && name === 'F',
        stroke: within && name === 'S',
      };
    },
  };
}

type Look2 = Omit<Look, 'paint'>;
const filled = (radii: CornerRadii, paint: SceneColor = RED, more: Look2 = {}) =>
  layer('F', inShape(SIZE, radii), { paint, ...more });
const band = (stroke: Stroke, radii: CornerRadii, more: Look2 = {}) => {
  const { band: within, pastTip } = regions(SIZE, radii, stroke);
  const paint = 'stops' in stroke.color ? fade : stroke.color;
  return layer('S', within, { paint, ...more }, pastTip);
};

type Run = (command: Command) => string;
function fixture(
  id: string,
  build: (run: Run) => string,
  shapes: readonly Shape[],
): DocumentFixture {
  const editor = createEditor({ ids: createCounterIdSource('n') });
  const root = build((command) => {
    const result = editor.execute(command);
    if (!result.ok) throw new Error(`${id}: ${command.type}: ${result.code} ${result.path ?? ''}`);
    return result.ids[0] ?? '';
  });
  const document = editor.query({ type: 'document' });
  return { id: `sides, ${id}`, document, root, shapes, oneNode: false };
}

/** A rectangle with these strokes, bottom first, over a red fill or none. */
function box(
  id: string,
  strokes: readonly Stroke[],
  {
    radii = SQUARE,
    fill = RED,
    rotation = 0,
  }: Readonly<{ radii?: CornerRadii; fill?: typeof RED | null; rotation?: number }> = {},
): DocumentFixture {
  const more = rotation === 0 ? {} : { transform: ROTATED };
  return fixture(
    id,
    (run) => {
      const node = run({ type: 'createRectangle', frame: BOX, fill, cornerRadii: radii, rotation });
      run({ type: 'setStyle', ids: [node], style: { strokes } });
      return node;
    },
    [
      ...(fill === null ? [] : [filled(radii, fill, more)]),
      ...strokes.map((stroke) => band(stroke, radii, more)),
    ],
  );
}

/** A frame, or an instance of its component, whose blue content reaches past its edge. */
const frame = (id: string, stroke: Stroke, radii: CornerRadii, placed = false) =>
  fixture(
    id,
    (run) => {
      const at = placed ? { ...BOX, x: 500, y: 500 } : BOX;
      const parent = run({ type: 'createFrame', frame: at, fill: RED, stroke });
      run({ type: 'setNodeProps', id: parent, props: { cornerRadii: radii } });
      const content = { x: at.x + 30, y: at.y - 10, width: 60, height: 80 };
      run({ type: 'createRectangle', frame: content, fill: BLUE, stroke: null, parent });
      if (!placed) return parent;
      const symbol = run({ type: 'createSymbol', ids: [parent] });
      return run({ type: 'createInstance', symbol, frame: BOX });
    },
    [
      filled(radii),
      layer('F', (point) => point[0] > 30 && inShape(SIZE, radii)(point), { paint: BLUE }),
      band(stroke, radii),
    ],
  );

export function sidedFixtures(): readonly DocumentFixture[] {
  const gradient = line(SIDES, { color: FADE });
  return [
    ...ALIGNS.flatMap(([name, align]) => [
      box(`square ${name}`, [line(SIDES, align)]),
      box(`radii 12 ${name}`, [line(SIDES, align)], { radii: round(12) }),
      box(`radii 3 ${name}`, [line(SIDES, align)], { radii: round(3) }),
      // Without a fill nothing may show along the sides of width 0.
      { ...box(`bottom ${name}`, [line(BOTTOM, align)], { fill: null }), close: LOW },
      {
        ...box(`bottom, turned, radii 12 ${name}`, [line(BOTTOM, align)], {
          ...{ fill: null, radii: round(12), rotation: 0.4 },
        }),
        close: LOW,
      },
    ]),
    box('round join', [line(four(12, 6, 0, 8), { join: 'round', align: 'outside' })]),
    box('bevelled join', [line(four(12, 6, 0, 8), { join: 'bevel', align: 'outside' })]),
    box('top and bottom, turned', [line(four(4, 0, 9, 0))], { fill: null, rotation: 0.4 }),
    box('gradient', [gradient], { radii: round(12) }),
    box('two strokes', [
      line(four(14, 0, 6, 10)),
      line(SIDES, { color: MAGENTA, align: 'inside' }),
    ]),
    box('turned', [line(SIDES)], { rotation: 0.4 }),
    box('inside, uneven radii', [line(four(5, 20, 30, 3), { align: 'inside' })], {
      radii: [30, 0, 20, 8],
    }),
    fixture(
      'opacity 0.5',
      (run) => {
        const node = run({ type: 'createRectangle', frame: BOX, fill: RED, stroke: line(SIDES) });
        run({ type: 'setNodeProps', id: node, props: { opacity: 0.5 } });
        return node;
      },
      [
        {
          node: undefined as never,
          sample: (x, y) => {
            const [fill, stroke] = [filled(SQUARE), band(line(SIDES), SQUARE)].map((each) =>
              each.sample(x, y),
            );
            const top = stroke!.stroke ? stroke! : fill!;
            const paint = top.paint.map((channel) => channel / 2) as unknown as Rgba;
            return { ...top, key: `${fill!.key}${stroke!.key}`, paint };
          },
        },
      ],
    ),
    frame('frame', line(SIDES), SQUARE),
    frame('rounded frame, bottom outside', line(BOTTOM, { align: 'outside' }), round(14)),
    frame('instance', line(SIDES, { align: 'inside' }), round(14), true),
  ];
}
