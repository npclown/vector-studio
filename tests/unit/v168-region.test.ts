import type { Arrow, DocumentV8, Stroke } from '@vector-studio/model';
import type { RenderNodeSnapshot, ScenePathGeometry } from '@vector-studio/contracts';
import { describe, expect, it } from 'vitest';
import { outlineContours } from '../../packages/editor-core/src/boolean-command.js';
import { signedArea } from '../../packages/editor-core/src/boolean/index.js';
import { projectPage, strokeLeafId } from '../../packages/editor-core/src/projector.js';
import {
  strokeOutline,
  windingAt,
  type Contour,
  type StrokeStyle,
} from '../../packages/editor-core/src/stroke-outline.js';
import { build } from '../support/v122-nested.js';
import {
  curve,
  differences,
  headedRegion,
  KINDS,
  lineRegion,
  type Kinds,
  type Outline,
  type Region,
} from '../support/v168-arrowheads.js';
import type { P } from '../support/v75-stroke-oracle.js';
import { BLACK, random } from '../support/v167-band.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), V168-A04: what the projector draws
// for a stroke with heads against a point test written from section 4's words (G1 to G5).

const POINTS = 10_000;
const CAPS = ['butt', 'round', 'square'] as const;
const JOINS = ['miter', 'round', 'bevel'] as const;
const SIZE = { width: 160, height: 120 };

const project = (document: DocumentV8, united = false) => {
  const { nodes, invalid } = projectPage(
    ...([document, 'page-1', () => null, new Set<string>(), undefined, undefined] as const),
    ...([undefined, undefined, false, true, false, undefined, united] as const),
  );
  expect(invalid).toEqual([]);
  return nodes;
};
const layer = (type: 'path' | 'line', more: object, stroke: StrokeStyle) =>
  build({
    p: { type, frame: { x: 40, y: 30, ...SIZE }, stroke: { ...stroke, color: BLACK }, ...more },
  });
const pathOf = ({ verbs, points }: Outline, { start, end }: Kinds) => ({
  path: {
    verbs,
    points: points.map((value, i) => value / (i % 2 === 0 ? SIZE.width : SIZE.height)),
    fillRule: 'nonzero',
  },
  ...(start === 'none' ? {} : { startArrow: start }),
  ...(end === 'none' ? {} : { endArrow: end }),
});

/** The `nonzero` region of contours, each asked only inside its box. */
function regionOf(contours: readonly Contour[]): Region {
  const boxed = contours.map((contour) => {
    const points = contour.flatMap((s) => (s.kind === 'line' ? [s.p0] : [s.p0, s.c1, s.c2]));
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return { contour, has: ({ x, y }: P) => x >= x0 && x <= x1 && y >= y0 && y <= y1 };
  });
  return (q) =>
    windingAt(
      boxed.flatMap(({ contour, has }) => (has(q) ? [contour] : [])),
      q,
    ) !== 0;
}
const drawnRegion = (geometry: ScenePathGeometry): Region => {
  const contours = outlineContours(geometry, [1, 0, 0, 1, 0, 0]);
  // V168-K1: every piece winds one way.
  expect(contours.map(signedArea).filter((area) => !(area > 0))).toEqual([]);
  return regionOf(contours);
};
type PathNode = Extract<RenderNodeSnapshot, { kind: 'path' }>;

/** The region that the stroke leaf of the node draws, in the layer's frame. */
function drawn(node: PathNode, stroke: Stroke | StrokeStyle): Region {
  if (node.style.stroke === null) return drawnRegion(node.geometry);
  const outline = strokeOutline({ ...node.geometry, fillRule: 'nonzero' }, stroke);
  if (!outline.ok) throw new Error(outline.code);
  return regionOf(outline.contours);
}

describe('V168-A04 a path', () => {
  const next = random(168);
  let turn = 0;
  const pairs = KINDS.flatMap((start) => KINDS.map((end) => ({ start, end }))).filter(
    ({ start, end }) => start !== 'none' || end !== 'none',
  );
  // Each kind meets each cap at both of its ends, solid and dashed.
  const cases = pairs.flatMap((kinds) =>
    [false, true].map((dashed) => {
      const at = KINDS.indexOf(kinds.start) + KINDS.indexOf(kinds.end);
      turn += 1;
      const width = 2 + next() * 6;
      const stroke: StrokeStyle = {
        width,
        cap: CAPS[(at + (dashed ? 1 : 0)) % 3]!,
        join: JOINS[turn % 3]!,
        miterLimit: 4,
        dash: dashed
          ? { pattern: [(1 + next() * 4) * width, (1 + next() * 2) * width], phase: next() * 20 }
          : null,
      };
      return { kinds, stroke, outline: curve(next, 1 + (turn % 3), SIZE.width, SIZE.height) };
    }),
  );

  it.each(cases.map((entry, i) => ({ ...entry, name: name(entry), i })))(
    '$name',
    { timeout: 30_000 },
    ({ kinds, stroke, outline, i }) => {
      const nodes = project(layer('path', pathOf(outline, kinds), stroke));
      const leaf = nodes.get(strokeLeafId('p')) as PathNode;
      const lines = [kinds.start, kinds.end].every((kind) => kind === 'none' || kind === 'line');
      expect(leaf.style.stroke !== null).toBe(lines && stroke.dash === null);
      expect(
        differences(
          random(i),
          POINTS,
          outline.points,
          3 * stroke.width,
          drawn(leaf, stroke),
          headedRegion(outline, stroke, kinds).inside,
        ),
      ).toEqual([]);
    },
  );
});

describe('V168-A04 a line', () => {
  const fresh: readonly Arrow[] = ['reversedTriangle', 'circle', 'diamond'];
  const next = random(5);
  const cases = fresh.flatMap((kind) =>
    KINDS.flatMap((other, i) =>
      [null, { pattern: [11, 7], phase: 4 }].map((dash, k) => {
        const kinds = k === 0 ? { start: kind, end: other } : { start: other, end: kind };
        const cap = CAPS[(i + k) % 3]!;
        const stroke: StrokeStyle = { width: 5, cap, join: 'miter', miterLimit: 4, dash };
        return { kinds, stroke };
      }),
    ),
  );

  it.each(cases.map((entry) => ({ ...entry, name: name(entry) })))('$name', ({ kinds, stroke }) => {
    const arrows = { startArrow: kinds.start, endArrow: kinds.end };
    const spec = layer('line', { points: [0, 1, 1, 0], ...arrows }, stroke);
    const [p0, p1] = [
      { x: 0, y: SIZE.height },
      { x: SIZE.width, y: 0 },
    ];
    // The pieces of the canvas, and the united contours of an export (K1).
    for (const united of [false, true]) {
      const node = project(spec, united).get('p') as PathNode;
      expect(node.style.stroke).toBeNull();
      expect(
        differences(
          next,
          POINTS,
          [p0.x, p0.y, p1.x, p1.y],
          3 * stroke.width,
          drawn(node, stroke),
          lineRegion(p0, p1, stroke, kinds),
        ),
      ).toEqual([]);
    }
  });
});

function name({ kinds, stroke }: Readonly<{ kinds: Kinds; stroke: StrokeStyle }>): string {
  return `${kinds.start}, ${kinds.end}, ${stroke.cap}, ${stroke.dash === null ? 'solid' : 'dashed'}`;
}
