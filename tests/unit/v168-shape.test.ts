import type { Arrow, DocumentV8, Stroke } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { outlineContours } from '../../packages/editor-core/src/boolean-command.js';
import { localTransform, multiply } from '../../packages/editor-core/src/geometry.js';
import { hitPart } from '../../packages/editor-core/src/hit-test.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { windingAt } from '../../packages/editor-core/src/stroke-outline.js';
import { documentTree, spaceOf } from '../../packages/editor-core/src/tree.js';
import { strokeGrowth, visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { build, documentOf, editorOn, nodeOf, ok, oneStep } from '../support/v122-nested.js';
import { box, solid } from '../support/v122-properties.js';
import {
  curve,
  differences,
  FILLED,
  headedRegion,
  KINDS,
  lineRegion,
  type Outline,
} from '../support/v168-arrowheads.js';
import type { P } from '../support/v75-stroke-oracle.js';
import { BLACK, random, sided } from '../support/v167-band.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), V168-A07: where heads are hit (E3),
// their bounds (E4) and their outline (E5), against the regions of section 4.

type Specs = Parameters<typeof build>[0];
const docOf = (nodes: Specs) => JSON.parse(JSON.stringify(build(nodes))) as DocumentV8;
const editorOf = (nodes: Specs) => editorOn(docOf(nodes));
const FRAME = box(100, 100, 200, 80);
const STROKE = sided(undefined, { width: 6 });
const HEADS = KINDS.slice(1);
const ends = (kind: Arrow) => ({ startArrow: kind, endArrow: kind });
const pathSpec = (outline: Outline, more: object = {}) => ({
  ...{ type: 'path', frame: FRAME, stroke: STROKE },
  path: { ...outline, fillRule: 'nonzero' },
  ...more,
});
const lineSpec = (more: object) => ({
  ...{ type: 'line', frame: FRAME, stroke: STROKE, fills: undefined },
  ...more,
});
const STRAIGHT: Outline = { verbs: ['move', 'line'], points: [0, 0.5, 1, 0.5] };
/** The outline in the frame's units, from its corner. */
const inFrame = ({ verbs, points }: Outline): Outline => ({
  verbs,
  points: points.map((value, i) => value * (i % 2 === 0 ? FRAME.width : FRAME.height)),
});
const CURVES = [0, 1, 2].map((seed) => curve(random(seed + 40), seed + 1, 1, 1));

describe('V168-A07 hits (E3)', () => {
  it.each(HEADS)('%s is hit inside it, and not beside it', (kind) => {
    for (const spec of [
      pathSpec(STRAIGHT, ends(kind)),
      lineSpec({ points: STRAIGHT.points, ...ends(kind) }),
    ]) {
      const { nodes } = docOf({ n: spec });
      // The head at the end 300, 140 reaches 24 back and 12 to each side, scaled so that the
      // least reach of 4 px is a quarter of a unit.
      const at = (back: number, side: number) =>
        hitPart(nodes.n!, { x: 300 - back, y: 140 + side }, 16, () => null);
      const inside: Partial<Record<Arrow, [number, number]>> = {
        ...{ line: [22, 11], triangle: [22, 10], reversedTriangle: [2, 10] },
        ...{ circle: [12, 11.5], diamond: [12, 11.5] },
      };
      const outside: Partial<Record<Arrow, [number, number]>> = {
        ...{ line: [22, 4], triangle: [6, 5], reversedTriangle: [18, 5] },
        ...{ circle: [2, 10], diamond: [4, 7] },
      };
      // A line's triangle keeps the reach of the stroke about it, as before.
      const wide = kind === 'triangle' && spec.type === 'line' ? 3 : 0;
      const [on, [back, side]] = [inside[kind]!, outside[kind]!];
      for (const to of [1, -1]) {
        expect(at(on[0], to * on[1]), `${kind} on`).toBe('stroke');
        expect(at(back, to * (side + wide)), `${kind} off`).toBeNull();
      }
      expect(at(100, 0)).toBe('stroke');
    }
  });

  it('agrees with the region over a curve, for the eyedropper', () => {
    const next = random(9);
    // The tip of a miter is not hit, on any stroke.
    const ROUND: Stroke = { ...STROKE, cap: 'round', join: 'round' };
    for (const outline of CURVES) {
      for (const kind of HEADS) {
        const { nodes } = docOf({ p: pathSpec(outline, { ...ends(kind), stroke: ROUND }) });
        const both = { start: kind, end: kind };
        const { inside, heads } = headedRegion(inFrame(outline), ROUND, both);
        // Around each head only: the shaft is hit along the whole path, its ends as round ones.
        for (const { tip, out } of heads) {
          for (let i = 0; i < 400; i += 1) {
            const [a, b] = [-24 * next(), 24 * next() - 12];
            const q = { x: tip.x + a * out.x - b * out.y, y: tip.y + a * out.y + b * out.x };
            const point = { x: FRAME.x + q.x, y: FRAME.y + q.y };
            if (inside(q) && clear(q, inside)) {
              expect(
                hitPart(nodes.p!, point, 16, () => null, true),
                kind,
              ).toBe('stroke');
            }
          }
        }
      }
    }
  });

  it('gives the eyedropper the stroke’s paint, the topmost stroke’s where both are', () => {
    const editor = editorOf({
      p: pathSpec(STRAIGHT, {
        ...{ endArrow: 'triangle', stroke: sided(undefined, { width: 12 }) },
        moreStrokes: [sided(undefined, { width: 6, color: solid(1, 0, 0)[0]!.paint })],
      }),
    });
    ok(editor, { type: 'setViewportSize', width: 800, height: 600 });
    const colour = (x: number, y: number) => editor.query({ type: 'sampleColor', point: { x, y } });
    expect([colour(256, 160), colour(280, 148), colour(300, 160)]).toEqual([
      ...[BLACK, solid(1, 0, 0)[0]!.paint, null],
    ]);
  });
});

/** Whether the region is the same 0.05 around `q`. */
const clear = (q: P, region: (point: P) => boolean) =>
  [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ].every(([x, y]) => region({ x: q.x + x! * 0.05, y: q.y + y! * 0.05 }));

describe('V168-A07 bounds (E4)', () => {
  const boundsOf = (spec: Specs[string]) => {
    const document = docOf({ p: spec });
    return visualBounds(document, document.nodes.p!);
  };

  it.each(HEADS)('hold the region of %s heads, and are today’s joined with the heads’', (kind) => {
    CURVES.forEach((outline, index) => {
      const stroke = { ...STROKE, cap: (['butt', 'square', 'round'] as const)[index]! };
      const bounds = boundsOf(pathSpec(outline, { ...ends(kind), stroke }));
      const { inside, heads } = headedRegion(inFrame(outline), stroke, { start: kind, end: kind });
      const next = random(index);
      const [x0, y0] = [bounds.x - 100 - 60, bounds.y - 100 - 60];
      for (let i = 0; i < 10_000; i += 1) {
        const q = {
          x: x0 + next() * (bounds.width + 120),
          y: y0 + next() * (bounds.height + 120),
        };
        const x = q.x + 100 - bounds.x;
        const y = q.y + 100 - bounds.y;
        const held =
          x >= -1e-9 && y >= -1e-9 && x <= bounds.width + 1e-9 && y <= bounds.height + 1e-9;
        if (!held) expect(inside(q), `${kind} ${index} ${JSON.stringify(q)}`).toBe(false);
      }
      const plain = boundsOf(pathSpec(outline, { stroke }));
      const w = stroke.width;
      const by = kind === 'line' ? strokeGrowth(stroke, undefined) : 0;
      const points = heads.flatMap(({ tip, out }) => {
        const at = (a: number, b: number) => ({
          x: 100 + tip.x + w * (a * out.x - b * out.y),
          y: 100 + tip.y + w * (a * out.y + b * out.x),
        });
        const corners: Partial<Record<Arrow, P[]>> = {
          line: [at(0, 0), at(-4, 2), at(-4, -2)],
          triangle: [at(0, 0), at(-4, 2), at(-4, -2)],
          reversedTriangle: [at(0, 2), at(0, -2), at(-4, 0)],
          diamond: [at(0, 0), at(-2, 2), at(-4, 0), at(-2, -2)],
        };
        const centre = at(-2, 0);
        return (
          corners[kind] ?? [
            { x: centre.x - 2 * w, y: centre.y - 2 * w },
            { x: centre.x + 2 * w, y: centre.y + 2 * w },
          ]
        );
      });
      const xs = [plain.x, plain.x + plain.width];
      const ys = [plain.y, plain.y + plain.height];
      for (const { x, y } of points) {
        xs.push(x - by, x + by);
        ys.push(y - by, y + by);
      }
      const near = (value: number) => expect.closeTo(value, 9) as number;
      expect(bounds).toEqual({
        x: near(Math.min(...xs)),
        y: near(Math.min(...ys)),
        width: near(Math.max(...xs) - Math.min(...xs)),
        height: near(Math.max(...ys) - Math.min(...ys)),
      });
    });
  });

  it('hold a line’s new heads', () => {
    const line = (kind: Arrow) =>
      boundsOf(lineSpec({ points: [0, 0, 1, 0], frame: box(100, 140, 200, 0), ...ends(kind) }));
    for (const kind of FILLED) expect(line(kind), kind).toEqual(box(100, 128, 200, 24));
  });

  it('leave a path over the limit, and the selection box, as without keys', () => {
    const count = 65;
    const zigzag: Outline = {
      verbs: ['move', ...Array.from({ length: count }, () => 'line')],
      points: Array.from({ length: count + 1 }, (_, i) => [i / count, i % 2]).flat(),
    };
    expect(boundsOf(pathSpec(zigzag, ends('triangle')))).toEqual(boundsOf(pathSpec(zigzag)));
    const { nodes } = docOf({ p: pathSpec(zigzag, ends('circle')), q: pathSpec(zigzag) });
    for (let y = 60; y < 220; y += 3) {
      for (const x of [90, 96, 101, 105, 299, 305, 309]) {
        const [with_, plain] = ['p', 'q'].map((id) => hitPart(nodes[id]!, { x, y }, 1, () => null));
        expect(with_).toBe(plain);
      }
    }
    const editor = editorOf({ p: pathSpec(STRAIGHT), q: pathSpec(STRAIGHT, ends('circle')) });
    const selection = (id: string) => {
      ok(editor, { type: 'setSelection', ids: [id] });
      return editor.query({ type: 'overlay' });
    };
    expect(selection('q')).toEqual(selection('p'));
  });
});

describe('V168-A07 outlines (E5)', () => {
  /** The region of the one path the command makes, in the frame's corner. */
  const outlined = (editor: Editor) => {
    const [id] = oneStep(editor, { type: 'outlineStrokes', ids: ['n'] });
    const node = nodeOf(editor, id!);
    if (node.type !== 'path') throw new Error(node.type);
    expect(node).not.toHaveProperty('startArrow');
    expect(node).not.toHaveProperty('endArrow');
    const { matrix } = spaceOf(documentTree(documentOf(editor)), node.parent);
    const { width, height } = node.frame;
    const local = multiply(localTransform(node.frame, node.rotation), [width, 0, 0, height, 0, 0]);
    const contours = outlineContours(node.path, multiply(matrix, local));
    return ({ x, y }: P) => windingAt(contours, { x: x + FRAME.x, y: y + FRAME.y }) !== 0;
  };
  const DASHED: Stroke = { ...STROKE, dash: { pattern: [14, 9], phase: 3 } };

  it.each(HEADS)('of a path with %s heads', (kind) => {
    CURVES.forEach((outline, index) => {
      for (const stroke of [STROKE, DASHED]) {
        const drawn = outlined(editorOf({ n: pathSpec(outline, { ...ends(kind), stroke }) }));
        const { inside } = headedRegion(inFrame(outline), stroke, { start: kind, end: kind });
        const { points } = inFrame(outline);
        expect(differences(random(index), 3000, points, 20, drawn, inside)).toEqual([]);
      }
    });
  });

  it.each(FILLED)('of a line with %s heads', (kind) => {
    for (const stroke of [STROKE, DASHED]) {
      const spec = lineSpec({ points: [0, 0, 1, 1], stroke, ...ends(kind) });
      const drawn = outlined(editorOf({ n: spec }));
      const to = { x: FRAME.width, y: FRAME.height };
      const expected = lineRegion({ x: 0, y: 0 }, to, stroke, { start: kind, end: kind });
      expect(differences(random(3), 5000, [0, 0, to.x, to.y], 20, drawn, expected)).toEqual([]);
    }
  });

  it('of a path over the limit is today’s', () => {
    const verbs = ['move', ...Array.from({ length: 65 }, () => 'line')];
    const points = Array.from({ length: 66 }, (_, i) => [i / 65, i % 2]).flat();
    const paths = [ends('triangle'), {}].map((more) => {
      const editor = editorOf({ n: pathSpec({ verbs, points }, more) });
      const [id] = ok(editor, { type: 'outlineStrokes', ids: ['n'] });
      return (nodeOf(editor, id!) as { path: unknown }).path;
    });
    expect(paths[0]).toEqual(paths[1]);
  });
});
