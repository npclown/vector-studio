import {
  createCounterIdSource,
  createEditor,
  type Arrow,
  type Command,
  type Stroke,
} from '@vector-studio/editor-core';
import type { SceneAffine, SceneColor } from '@vector-studio/contracts';
import type { DocumentFixture } from './v71-stroke-documents.js';
import {
  GREEN,
  polygons,
  RED,
  ROTATED,
  winding,
  type Rgba,
  type Shape,
} from './v71-stroke-oracle.js';
import { sided } from './v167-band.js';
import {
  headedRegion,
  lineRegion,
  type Kinds,
  type Outline,
  type Region,
} from './v168-arrowheads.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), V168-A08 and A09: layers with heads
// as documents, each with the regions of section 4 that its canvas and its exports show.

const MAGENTA = { r: 1, g: 0, b: 1, a: 1 };
const line = (more: Partial<Stroke> = {}) => sided(undefined, { color: GREEN, width: 5, ...more });
const both = (kind: Arrow): Kinds => ({ start: kind, end: kind });
/** Two smooth cubics that bend with a radius well above half the width. */
const CURVED: Outline = {
  verbs: ['move', 'cubic', 'cubic'],
  points: [15, 62, 15, 20, 45, 5, 55, 35, 60, 50, 82, 62, 88, 18],
};
/** The start of `CURVED`, for the closer view. */
const START = [22, 50] as const;
const STRAIGHT: Outline = { verbs: ['move', 'line'], points: [16, 60, 84, 22] };
/** A loop with a radius of about 1 at its turn. */
const LOOP: Outline = { verbs: ['move', 'cubic'], points: [20, 60, 90, 8, 12, 8, 80, 60] };

/** One region as the oracle composites it. */
function layer(
  inside: Region,
  { r, g, b, a }: SceneColor,
  part: 'fill' | 'stroke' = 'stroke',
  transform: SceneAffine = [1, 0, 0, 1, 0, 0],
): Shape {
  const [ta, tb, tc, td, e, f] = transform;
  const det = ta * td - tb * tc;
  const ink: Rgba = [r * a, g * a, b * a, a];
  return {
    // Only `sample` is read: the scene is the document's own.
    node: undefined as never,
    sample(wx, wy) {
      const [px, py] = [wx - e, wy - f];
      const within = inside({ x: (td * px - tc * py) / det, y: (ta * py - tb * px) / det });
      return {
        key: within ? part : '-',
        paint: within ? ink : [0, 0, 0, 0],
        fill: within && part === 'fill',
        stroke: within && part === 'stroke',
      };
    },
  };
}
const headed = (outline: Outline, stroke: Stroke, kinds: Kinds, transform?: SceneAffine) =>
  layer(
    headedRegion(outline, stroke, kinds).inside,
    stroke.color as SceneColor,
    'stroke',
    transform,
  );

type Run = (command: Command) => string;
function fixture(
  id: string,
  build: (run: Run) => string,
  shapes: readonly Shape[],
  more: Partial<DocumentFixture> = {},
): DocumentFixture {
  const editor = createEditor({ ids: createCounterIdSource('n') });
  const root = build((command) => {
    const result = editor.execute(command);
    if (!result.ok) throw new Error(`${id}: ${command.type}: ${result.code} ${result.path ?? ''}`);
    return result.ids[0] ?? '';
  });
  const document = editor.query({ type: 'document' });
  return { id: `arrowheads, ${id}`, document, root, shapes, oneNode: false, cracks: 8, ...more };
}

const createPath = (
  { verbs, points }: Outline,
  stroke: Stroke,
  { start, end }: Kinds,
  more: Partial<Extract<Command, { type: 'createPath' }>> = {},
): Command => ({
  ...{ type: 'createPath', points, stroke, startArrow: start, endArrow: end },
  verbs: verbs as Extract<Command, { type: 'createPath' }>['verbs'],
  ...more,
});
const path = (
  id: string,
  outline: Outline,
  stroke: Stroke,
  kinds: Kinds,
  more: Partial<DocumentFixture> = {},
) =>
  fixture(id, (run) => run(createPath(outline, stroke, kinds)), [headed(outline, stroke, kinds)], {
    close: START,
    ...more,
  });

/** V168-A08: the straight path and the line with the same filled kinds draw one region. */
function straight(kinds: Kinds): DocumentFixture[] {
  const [x0, y0, x1, y1] = STRAIGHT.points as [number, number, number, number];
  const [start, end] = [
    { x: x0, y: y0 },
    { x: x1, y: y1 },
  ];
  const name = `${kinds.start} and ${kinds.end}`;
  // The path is checked against the region of the line too.
  const shapes = [layer(lineRegion(start, end, line(), kinds), line().color as SceneColor)];
  const make = { type: 'createLine', start, end, stroke: line() } as const;
  return [
    path(`straight path, ${name}`, STRAIGHT, line(), kinds, { shapes }),
    fixture(
      `line, ${name}`,
      (run) => run({ ...make, startArrow: kinds.start, endArrow: kinds.end }),
      shapes,
      // A line's triangle only touches its shaft, as before V-168 (V168-G5), which shows where a
      // file is drawn smoothed.
      { close: START, ...(kinds.start === 'triangle' ? { exportTolerance: 32 } : {}) },
    ),
  ];
}

export function arrowFixtures(): readonly DocumentFixture[] {
  const bent = [20, 62, 45, 18, 82, 58];
  const faint = line({ color: { ...GREEN, a: 0.5 }, width: 6 });
  const wide = line({ width: 6 });
  const thin = line({ width: 2.5, color: MAGENTA });
  const parts: Outline = {
    verbs: ['move', 'line', 'line', 'line', 'close', 'move', 'cubic'],
    points: [20, 15, 45, 15, 45, 35, 20, 35, 15, 65, 40, 40, 60, 75, 88, 30],
  };
  const inner: Outline = { verbs: ['move', 'cubic'], points: [32, 55, 32, 30, 58, 58, 68, 27] };
  const far: Outline = { ...inner, points: inner.points.map((value) => value + 500) };
  const slim = line({ width: 3.5 });
  const pair: Kinds = { start: 'circle', end: 'triangle' };
  return [
    ...(['line', 'triangle', 'reversedTriangle', 'circle', 'diamond'] as const).map((kind) =>
      path(`curve, ${kind}`, CURVED, line(), both(kind)),
    ),
    ...straight({ start: 'triangle', end: 'reversedTriangle' }),
    ...straight({ start: 'circle', end: 'diamond' }),
    path(
      'dashed curve, triangle',
      CURVED,
      line({ dash: { pattern: [9, 6], phase: 2 } }),
      both('triangle'),
    ),
    path('curve, line, round caps', CURVED, line({ cap: 'round', join: 'round' }), both('line')),
    path('curve, line, square caps', CURVED, line({ cap: 'square' }), both('line')),
    fixture(
      'half transparent stroke over a fill',
      (run) =>
        run(
          createPath({ verbs: ['move', 'line', 'line'], points: bent }, faint, both('triangle'), {
            fill: RED,
          }),
        ),
      [
        layer(
          ({ x, y }) =>
            winding(
              polygons([
                [20, 62],
                [45, 18],
                [82, 58],
              ]).contours,
              x,
              y,
            ) !== 0,
          RED,
          'fill',
        ),
        headed({ verbs: ['move', 'line', 'line'], points: bent }, faint, both('triangle')),
      ],
      { close: START },
    ),
    fixture(
      'two strokes',
      (run) => {
        const id = run(createPath(CURVED, wide, pair));
        run({ type: 'setStyle', ids: [id], style: { strokes: [wide, thin] } });
        return id;
      },
      [headed(CURVED, wide, pair), headed(CURVED, thin, pair)],
      { close: START },
    ),
    path('an open and a closed subpath', parts, line({ width: 4 }), pair),
    fixture(
      'rotated instance',
      (run) => {
        const parent = run({
          ...{ type: 'createFrame', fill: null, stroke: null },
          frame: { x: 520, y: 515, width: 60, height: 50 },
        });
        run(createPath(far, slim, pair, { parent }));
        const symbol = run({ type: 'createSymbol', ids: [parent] });
        const frame = { x: 20, y: 15, width: 60, height: 50 };
        const id = run({ type: 'createInstance', symbol, frame });
        run({ type: 'setFrames', frames: [{ id, frame, rotation: 0.4 }] });
        return id;
      },
      [headed(inner, slim, pair, ROTATED)],
    ),
    path('tight loop', LOOP, line({ width: 8 }), both('triangle'), { unlimited: true }),
  ];
}
