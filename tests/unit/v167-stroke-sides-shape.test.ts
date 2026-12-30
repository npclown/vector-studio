import type { DocumentV8, Gradient, NodeOverride, Stroke } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { outlineContours } from '../../packages/editor-core/src/boolean-command.js';
import { localTransform, multiply } from '../../packages/editor-core/src/geometry.js';
import { deepestHit, hitPart } from '../../packages/editor-core/src/hit-test.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { layerOutline } from '../../packages/editor-core/src/shadow-spread.js';
import { windingAt } from '../../packages/editor-core/src/stroke-outline.js';
import { documentTree, spaceOf } from '../../packages/editor-core/src/tree.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import {
  build,
  documentOf,
  editorOn,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
} from '../support/v122-nested.js';
import { box, solid } from '../support/v122-properties.js';
import { BLACK, four, sided } from '../support/v167-band.js';

// V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), V167-A05: where a sided stroke is
// hit (E4), its bounds (E5), its outline (E6) and the outline its shadows spread from (E7).

type Specs = Parameters<typeof build>[0];
const docOf = (nodes: Specs) => JSON.parse(JSON.stringify(build(nodes))) as DocumentV8;
const editorOf = (nodes: Specs) => editorOn(docOf(nodes));
const FRAME = box(100, 100, 100, 60);
const SIDES = four(20, 0, 10, 16);
const ALIGNS = [undefined, 'inside', 'outside'] as const;
const place = (align: Stroke['align']): Partial<Stroke> => (align === undefined ? {} : { align });

describe('V167-A05 hits (E4)', () => {
  /** What is hit from 26 outside to 26 inside the edge, across the middle of each side. */
  const across = (test: (x: number, y: number) => unknown) => {
    const spans = (at: (d: number) => unknown) => {
      const hits = Array.from({ length: 105 }, (_, i) => i / 2 - 26).filter(
        (d) => at(d) === 'stroke',
      );
      return hits.length === 0 ? null : [hits[0], hits.at(-1)];
    };
    return {
      top: spans((d) => test(150, 100 + d)),
      right: spans((d) => test(200 - d, 130)),
      bottom: spans((d) => test(150, 160 - d)),
      left: spans((d) => test(100 + d, 130)),
    };
  };
  const NEAR = 4;
  const expected = {
    undefined: { top: [-10, 10], right: [-4, 4], bottom: [-5, 5], left: [-8, 8] },
    inside: { top: [-NEAR, 20], right: [-4, 4], bottom: [-NEAR, 10], left: [-NEAR, 16] },
    outside: { top: [-20, NEAR], right: [-4, 4], bottom: [-10, NEAR], left: [-16, NEAR] },
  } as const;

  it.each(ALIGNS)('is hit in the band and within 4 px of the edge, position %s', (align) => {
    const stroke = sided(SIDES, place(align));
    const editor = editorOf({
      r: { frame: FRAME, stroke },
      f: { type: 'frame', children: {}, frame: FRAME, stroke },
      c: symbol({}, { frame: { ...FRAME, x: 900 }, stroke }),
      i: instance('c', { frame: FRAME }),
    });
    const { nodes } = documentOf(editor);
    const within = (
      [least, most]: readonly (number | undefined)[],
      [first, last]: readonly (number | undefined)[],
    ) => {
      // The two ends of a band can count as either side of it.
      expect(Math.abs(first! - least!)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(last! - most!)).toBeLessThanOrEqual(0.5);
    };
    const own = across((x, y) => hitPart(nodes.r!, { x, y }, 1, () => null));
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      within(expected[`${align}`][side], own[side]!);
    }
    // A frame without a fill is hit on its border alone, as an instance is.
    for (const only of ['f', 'i']) {
      const document = { ...documentOf(editor) } as DocumentV8;
      const page = { ...document.pages[0]!, children: [only] };
      const found = across((x, y) =>
        deepestHit({ ...document, pages: [page] }, 'page-1', { x, y }, 1, () => null) === only
          ? 'stroke'
          : null,
      );
      for (const side of ['top', 'right', 'bottom', 'left'] as const) {
        within(expected[`${align}`][side], found[side]!);
      }
    }
  });

  it('is hit by the eyedropper where it is drawn only', () => {
    for (const align of ALIGNS) {
      const { nodes } = docOf({
        r: { frame: FRAME, fills: solid(1, 0, 0), stroke: sided(SIDES, place(align)) },
      });
      const at = (x: number, y: number) => hitPart(nodes.r!, { x, y }, 1, () => null, true);
      expect([at(199, 130), at(201, 130)]).toEqual(['fill', null]);
      expect(at(150, 101)).toBe(align === 'outside' ? 'fill' : 'stroke');
      expect(at(150, 99)).toBe(align === 'inside' ? null : 'stroke');
    }
    const editor = editorOf({
      f: { type: 'frame', children: {}, frame: FRAME, fills: solid(1, 0, 0), stroke: sided(SIDES) },
    });
    ok(editor, { type: 'setViewportSize', width: 800, height: 600 });
    const colour = (x: number, y: number) => editor.query({ type: 'sampleColor', point: { x, y } });
    expect([colour(150, 95), colour(150, 109), colour(150, 111)]).toEqual([
      ...[BLACK, BLACK, solid(1, 0, 0)[0]!.paint],
    ]);
    expect([colour(199, 130), colour(201, 130)]).toEqual([solid(1, 0, 0)[0]!.paint, null]);
  });
});

describe('V167-A05 bounds (E5)', () => {
  const grown = (more: object) => {
    const editor = editorOf({
      r: { frame: FRAME, fills: solid(1, 0, 0), ...more },
      f: { type: 'frame', children: {}, frame: FRAME, ...more },
      c: symbol({}, { frame: { ...FRAME, x: 900 }, ...more }),
      i: instance('c', { frame: FRAME }),
    });
    const by = ({ x, y, width, height }: ReturnType<typeof box>) => [
      100 - y,
      x + width - 200,
      y + height - 160,
      100 - x,
    ];
    const all = ['r', 'f', 'i'].flatMap((id) => [
      by(visualBounds(documentOf(editor), nodeOf(editor, id))),
      by(editor.query({ type: 'exportScene', ids: [id] })!.bounds),
    ]);
    for (const each of all) expect(each).toEqual(all[0]);
    return all[0];
  };

  it('grow each side by its outset, over all the strokes', () => {
    expect(grown({ stroke: sided(SIDES) })).toEqual([10, 0, 5, 8]);
    expect(grown({ stroke: sided(SIDES, { align: 'inside' }) })).toEqual([0, 0, 0, 0]);
    expect(grown({ stroke: sided(SIDES, { align: 'outside' }) })).toEqual([20, 0, 10, 16]);
    expect(grown({ stroke: sided(four(6, 6, 6, 6), { width: 50 }) })).toEqual([3, 3, 3, 3]);
    const moreStrokes = [sided(undefined, { width: 14 }), sided(four(0, 0, 30, 0))];
    expect(grown({ stroke: sided(SIDES), moreStrokes })).toEqual([10, 7, 15, 8]);
  });
});

describe('V167-A05 outlines (E6)', () => {
  const kids = (editor: Editor, id: string) =>
    (nodeOf(editor, id) as unknown as { children: string[] }).children;
  /** Whether a page point is in the path `id`, whose fill rule is `nonzero`. */
  const filled = (editor: Editor, id: string, x: number, y: number) => {
    const node = nodeOf(editor, id);
    if (node.type !== 'path') throw new Error(node.type);
    expect(node.path.fillRule).toBe('nonzero');
    const { matrix } = spaceOf(documentTree(documentOf(editor)), node.parent);
    const { width, height } = node.frame;
    const local = multiply(localTransform(node.frame, node.rotation), [width, 0, 0, height, 0, 0]);
    return windingAt(outlineContours(node.path, multiply(matrix, local)), { x, y }) !== 0;
  };
  const LINEAR: Gradient = {
    kind: 'linear',
    transform: [1, 0, 0, 1, 0, 0],
    stops: [
      { offset: 0, color: BLACK },
      { offset: 1, color: { r: 1, g: 0, b: 0, a: 1 } },
    ],
    spread: 'pad',
  };
  const sides = four(20, 0, 10, 16);

  it('is one path with its hole, for a layer without a fill', () => {
    const editor = editorOf({ r: { frame: FRAME, stroke: sided(sides) } });
    const [path] = oneStep(editor, { type: 'outlineStrokes', ids: ['r'] });
    // The band: 10 above, nothing right, 5 below and 8 left.
    expect(nodeOf(editor, path!).frame).toEqual(box(92, 90, 108, 75));
    const at = (x: number, y: number) => filled(editor, path!, x, y);
    expect([at(150, 91), at(150, 109), at(93, 130), at(107, 130), at(150, 164)]).toEqual([
      ...[true, true, true, true, true],
    ]);
    expect([at(150, 111), at(109, 130), at(199, 130), at(150, 154)]).toEqual([
      ...[false, false, false, false],
    ]);
  });

  it('is a path over the shape, with the gradient in its place, and one for each stroke', () => {
    const more = { frame: FRAME, fills: solid(1, 0, 0) };
    const editor = editorOf({
      one: { ...more, stroke: sided(sides, { color: LINEAR }) },
      two: { ...more, stroke: sided(sides), moreStrokes: [sided({ top: 2 }, { width: 0 })] },
      none: { ...more, stroke: sided(four(0, 0, 0, 0)) },
    });
    const [group] = oneStep(editor, { type: 'outlineStrokes', ids: ['one'] });
    const [shape, path] = kids(editor, group!);
    expect(nodeOf(editor, shape!)).toMatchObject({ type: 'rectangle', stroke: null });
    const { paint } = (nodeOf(editor, path!) as unknown as { fills: { paint: Gradient }[] })
      .fills[0]!;
    // The layer is 100 wide in an outline of 108 that starts 8 before it.
    expect(paint.transform[0]).toBeCloseTo(100 / 108, 9);
    expect(paint.transform[4]).toBeCloseTo(8 / 108, 9);
    const [second] = oneStep(editor, { type: 'outlineStrokes', ids: ['two'] });
    const [, low, high] = kids(editor, second!);
    expect(filled(editor, low!, 150, 91)).toBe(true);
    // A width of 0 with one side of 2 is a stroke.
    expect(nodeOf(editor, high!).frame).toMatchObject({ width: 100, height: 2 });
    expect(editor.execute({ type: 'outlineStrokes', ids: ['none'] })).toMatchObject({
      ...{ ok: false, code: 'editor.no-stroke' },
    });
  });

  it('keeps the overrides of an instance by whether their stroke has a width', () => {
    const moved = (stroke: Stroke) => {
      const editor = editorOf({
        c: symbol({ r: { frame: box(0, 0, 40, 40), fills: solid(1, 0, 0), stroke: sided(sides) } }),
        i: instance('c', { overrides: { r: { stroke } } }),
      });
      ok(editor, { type: 'outlineStrokes', ids: ['c'] });
      const [group] = kids(editor, 'c');
      const [, path] = kids(editor, group!);
      const { overrides } = nodeOf(editor, 'i') as { overrides?: Record<string, NodeOverride> };
      return overrides?.[path!]?.fills;
    };
    const color = { r: 0, g: 0, b: 1, a: 1 };
    const blue = solid(0, 0, 1);
    expect(moved(sided({ bottom: 6 }, { width: 0, color }))).toEqual(blue);
    expect(moved(sided(undefined, { width: 0, color }))).toEqual([]);
    expect(moved(sided(four(0, 0, 0, 0), { width: 9, color }))).toEqual([]);
  });
});

describe('V167-A05 the outline shadows spread from (E7)', () => {
  const outline = (radii: readonly number[], ...strokes: Stroke[]) =>
    layerOutline(100, 60, radii as never, strokes);

  it('grows each side by its own reach, a round corner by the smaller', () => {
    expect(outline([0, 0, 0, 0], sided(SIDES, { join: 'round' }))).toEqual({
      ...{ x: -8, y: -10, width: 108, height: 75, radii: [0, 0, 0, 0] },
    });
    expect(outline([5, 5, 0, 5], sided(SIDES, { align: 'outside' }))).toEqual({
      ...{ x: -16, y: -20, width: 116, height: 90, radii: [21, 5, 0, 15] },
    });
    expect(outline([5, 5, 5, 5], sided(SIDES, { align: 'inside' }))).toEqual({
      ...{ x: 0, y: 0, width: 100, height: 60, radii: [5, 5, 5, 5] },
    });
    expect(outline([5, 0, 5, 5], sided(SIDES), sided(undefined, { width: 12 }))).toEqual({
      ...{ x: -8, y: -10, width: 114, height: 76, radii: [13, 0, 11, 11] },
    });
  });

  it('is as before without a sided stroke', () => {
    const miter = sided(undefined, { width: 16 });
    const round = sided(undefined, { width: 8, join: 'round' });
    expect(outline([0, 5, 0, 0], miter, round)).toEqual({
      ...{ x: -8, y: -8, width: 116, height: 76, radii: [0, 13, 0, 0] },
    });
  });
});
