import type { RenderNodeSnapshot, ScenePathGeometry } from '@vector-studio/contracts';
import type { DocumentV8, Stroke } from '@vector-studio/model';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { boxOutline } from '../../packages/editor-core/src/box-outline.js';
import { svgPathData } from '../../packages/editor-core/src/export.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { leafSceneCount } from '../../packages/editor-core/src/fills.js';
import {
  fillLeafId,
  frameBackgroundId,
  frameBorderId,
  frameContentId,
  projectPage,
  rectangleOutline,
  strokeLeafId,
} from '../../packages/editor-core/src/projector.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { build, documentOf, editorOn, instance, symbol } from '../support/v122-nested.js';
import { box, solid } from '../support/v122-properties.js';
import { four, sided } from '../support/v167-band.js';
import { fixtures } from '../support/v170-corners.js';

// V-170 contract (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md): what a smoothed
// layer projects as (V170-A03, section 5) and what is written of it (A07).

type Specs = Parameters<typeof build>[0];
type Spec = Specs[string];
const docOf = (nodes: Specs) => JSON.parse(JSON.stringify(build(nodes))) as DocumentV8;
const scene = (nodes: Specs): ReadonlyMap<string, RenderNodeSnapshot> => {
  const read = projectPage(
    ...[docOf(nodes), 'page-1', () => null, new Set<string>(), undefined, new ExpansionCache()],
    ...([undefined, undefined, true, true] as never[]),
  );
  expect(read.invalid).toEqual([]);
  return read.nodes;
};
const childrenOf = (nodes: ReadonlyMap<string, RenderNodeSnapshot>, id: string) => {
  const node = nodes.get(id)!;
  return node.kind === 'container' ? node.children : null;
};

const RED = { r: 1, g: 0, b: 0, a: 1 };
const FRAME = box(10, 20, 100, 64);
const RADII = [20, 8, 30, 12] as const;
const KEY = { cornerSmoothing: 0.6 };
const PLAIN = rectangleOutline(100, 64, RADII);
const SMOOTH = boxOutline(100, 64, RADII, 0.6);
const look = (more: object = {}) => ({
  ...{ frame: FRAME, cornerRadii: RADII, fills: solid(1, 0, 0) },
  ...more,
});
const inside = (width: number, more: Partial<Stroke> = {}) =>
  sided(undefined, { width, align: 'inside', ...more });
const outside = (width: number) => sided(undefined, { width, align: 'outside' });

/** `nodes` with each plain outline of the box in the place of a smooth one. */
const unsmoothed = (nodes: ReadonlyMap<string, RenderNodeSnapshot>) =>
  [...nodes].map(([id, node]) =>
    node.kind === 'path' && JSON.stringify(node.geometry) === JSON.stringify(SMOOTH)
      ? [id, { ...node, geometry: PLAIN }]
      : [id, node],
  );

describe('V170-A03 a rectangle (K1)', () => {
  const rect = (more: object = {}, key: object = KEY) => scene({ r: look({ ...more, ...key }) });

  it('is one path with its fill, and with one stroke', () => {
    const nodes = rect();
    expect(nodes.size).toBe(1);
    expect(nodes.get('r')).toMatchObject({
      ...{ kind: 'path', geometry: SMOOTH, style: { fill: RED, stroke: null } },
    });
    // This stroke is a primitive's on the plain box.
    const stroke = sided(undefined, { width: 6, join: 'round' });
    expect(rect({ stroke }, {}).get('r')).toMatchObject({ kind: 'primitive' });
    const both = rect({ stroke });
    expect(both.size).toBe(1);
    expect(both.get('r')).toMatchObject({
      ...{ kind: 'path', geometry: SMOOTH },
      style: { fill: RED, stroke: { width: 6, join: 'round' } },
    });
  });

  it('has the nodes of a box drawn as its outline today, with the smooth one', () => {
    const dash = { pattern: [6, 3], phase: 1 };
    const fills = [...solid(1, 0, 0), ...solid(0, 1, 0)];
    for (const more of [
      { stroke: inside(6, { dash }) },
      { stroke: outside(6) },
      { stroke: inside(6), fills, moreStrokes: [sided(undefined)] },
      { stroke: outside(2), fills: [] },
    ]) {
      const nodes = rect(more);
      expect(unsmoothed(nodes)).toEqual([...rect(more, {})]);
      for (const node of nodes.values()) {
        if (node.kind !== 'container') expect(node).toMatchObject({ geometry: SMOOTH });
      }
    }
    expect(rect({ stroke: inside(6, { dash }) }).get('r')).toMatchObject({
      style: { stroke: { width: 6, align: 'inside', dash } },
    });
    const stroke = sided(undefined, { join: 'round' });
    const nodes = rect({ fills, stroke, moreStrokes: [stroke] });
    const leaves = [fillLeafId('r', 0), fillLeafId('r', 1), strokeLeafId('r', 0)];
    expect(childrenOf(nodes, 'r')).toEqual([...leaves, strokeLeafId('r', 1)]);
    for (const id of childrenOf(nodes, 'r')!) {
      expect(nodes.get(id), id).toMatchObject({ kind: 'path', geometry: SMOOTH });
    }
  });

  it('is counted as it is drawn', () => {
    for (const more of [
      {},
      { stroke: inside(4) },
      { moreStrokes: [inside(2)], stroke: inside(4) },
    ]) {
      const nodes = { r: look({ ...more, ...KEY }) };
      expect(leafSceneCount(docOf(nodes).nodes.r!)).toBe(scene(nodes).size);
    }
  });

  it('stays today’s without room or without radii', () => {
    for (const more of [
      { frame: box(0, 0, 100, 40), cornerRadii: [20, 20, 20, 20] },
      { frame: box(0, 0, 40, 40), cornerRadii: [99, 99, 99, 99] },
      { cornerRadii: [0, 0, 0, 0] },
      { frame: box(0, 0, 0, 40) },
    ]) {
      const nodes = rect(more);
      expect(nodes.get('r')).toMatchObject({ kind: 'primitive' });
      expect([...nodes]).toEqual([...rect(more, {})]);
    }
  });
});

describe('V170-A03 a frame, a component and an instance (K2, K3)', () => {
  const clip = { kind: 'rect', x: 0, y: 0, width: 100, height: 64, cornerRadii: RADII };
  const child = { frame: box(0, 0, 100, 64), fills: solid(0, 0, 1) };
  const round = sided(undefined, { width: 6, join: 'round' });

  it('draws background and borders as paths around the content', () => {
    for (const type of ['frame', 'symbol']) {
      const nodes = (more: object, key: object = KEY) =>
        scene({ f: { type, children: { a: child }, ...look({ ...more, ...key }) } });
      const bare = nodes({});
      expect(childrenOf(bare, 'f')).toEqual([frameBackgroundId('f'), frameContentId('f')]);
      expect(bare.get(frameBackgroundId('f'))).toMatchObject({
        ...{ kind: 'path', geometry: SMOOTH, style: { fill: RED, stroke: null } },
      });
      expect(bare.get(frameContentId('f'))).toMatchObject({ clip, children: ['a'] });
      const strokes = { stroke: round, moreStrokes: [outside(8)] };
      const full = nodes(strokes);
      expect(childrenOf(full, 'f')).toEqual([
        ...[frameBackgroundId('f'), frameContentId('f')],
        ...[frameBorderId('f', 0), frameBorderId('f', 1)],
      ]);
      for (const index of [0, 1]) {
        expect(full.get(frameBorderId('f', index))).toMatchObject({
          ...{ kind: 'path', geometry: SMOOTH },
        });
      }
      // The clip of a plain one grows under the outside border; this one's stays at the edge.
      expect(full.get(frameContentId('f'))).toMatchObject({ clip });
      expect(nodes(strokes, {}).get(frameContentId('f'))).toMatchObject({
        clip: { x: -4, width: 108 },
      });
      // Otherwise the nodes are V71-R2's.
      const today = nodes({ stroke: inside(6) }, {});
      expect(unsmoothed(nodes({ stroke: inside(6) }))).toEqual([...today]);
    }
  });

  it('draws an open frame so too, without a clip', () => {
    const nodes = scene({
      f: { type: 'frame', children: { a: child }, ...look({ ...KEY, clipContent: false }) },
    });
    expect(childrenOf(nodes, 'f')).toEqual([frameBackgroundId('f'), frameContentId('f')]);
    expect(nodes.get(frameBackgroundId('f'))).toMatchObject({ kind: 'path', geometry: SMOOTH });
    expect(nodes.get(frameContentId('f'))).toMatchObject({ clip: null });
  });

  it('draws an instance by its component, in its own box, mirrored when flipped', () => {
    const nodes = scene({
      c: symbol({ a: child }, look({ ...KEY, stroke: round })),
      i: instance('c', { frame: box(300, 0, 100, 64), flipX: true }),
      big: instance('c', { frame: box(300, 200, 200, 90) }),
    });
    const [tl, tr, br, bl] = RADII;
    for (const [id, geometry] of [
      ['c', SMOOTH],
      ['i', boxOutline(100, 64, [tr, tl, bl, br], 0.6)],
      ['big', boxOutline(200, 90, RADII, 0.6)],
    ] as const) {
      expect(nodes.get(frameBackgroundId(id)), id).toMatchObject({ kind: 'path', geometry });
      expect(nodes.get(frameBorderId(id)), id).toMatchObject({ kind: 'path', geometry });
    }
    expect(nodes.get(frameContentId('i'))).toMatchObject({
      clip: { ...clip, cornerRadii: [tr, tl, bl, br] },
    });
  });

  it('stays today’s for a pill', () => {
    const pill = (key: object) =>
      scene({
        f: {
          ...{ type: 'frame', children: { a: child }, stroke: round, fills: solid(1, 0, 0) },
          ...{ frame: box(0, 0, 100, 40), cornerRadii: [20, 20, 20, 20], ...key },
        },
      });
    expect([...pill(KEY)]).toEqual([...pill({})]);
  });
});

describe('V170-A03 what does not smooth (K4)', () => {
  const kinds = [{}, { type: 'frame', children: {} }];

  it('a stroke for single sides keeps its band', () => {
    for (const kind of kinds) {
      for (const align of [undefined, 'inside', 'outside'] as const) {
        const stroke = sided(four(8, 2, 0, 4), align === undefined ? {} : { align });
        const nodes = (key: object) => scene({ a: look({ ...kind, stroke, ...key }) });
        const id = 'type' in kind ? frameBorderId('a') : strokeLeafId('a');
        const band = nodes({}).get(id)!;
        expect(band).toMatchObject({ kind: 'path', style: { stroke: null } });
        expect(nodes(KEY).get(id)).toEqual(band);
      }
    }
  });

  it('shadows with spread keep their outline', () => {
    const shadow = (kind: string, spread: number) => ({
      ...{ kind, visible: true, color: { r: 0, g: 0, b: 0, a: 0.5 } },
      ...{ offsetX: 2, offsetY: 4, radius: 8, spread },
    });
    const effects = [shadow('dropShadow', 6), shadow('innerShadow', 5)];
    for (const kind of kinds) {
      const nodes = (key: object) =>
        scene({ a: look({ ...kind, stroke: inside(2), effects, ...key }) });
      const [today, smooth] = [nodes({}), nodes(KEY)];
      expect([...smooth.keys()]).toEqual([...today.keys()]);
      const changed = [...smooth].filter(
        ([id, node]) => JSON.stringify(node) !== JSON.stringify(today.get(id)),
      );
      // The body's paths alone, and nothing else of them than the outline.
      expect(changed.length).toBeGreaterThan(0);
      expect(changed.length).toBeLessThan([...smooth.values()].filter(draws).length);
      expect(unsmoothed(smooth)).toEqual([...today]);
      for (const [, node] of changed) expect(node).toMatchObject({ geometry: SMOOTH });
    }
  });
});
const draws = ({ kind }: RenderNodeSnapshot) => kind !== 'container';

const NOOP = () => undefined;
describe('V170-A07 what is written', () => {
  afterEach(() => vi.unstubAllGlobals());
  const editorOf = (nodes: Specs) => editorOn(docOf(nodes));
  const specs = fixtures.map((fixture) => {
    const { name, width, height, radii, smoothing } = fixture;
    const more = {
      ...{ frame: box(0, 0, width, height), fills: solid(1, 0, 0) },
      ...{ cornerRadii: radii, cornerSmoothing: smoothing },
    };
    const outline = boxOutline(width, height, radii, smoothing);
    return [name, more, outline] as const;
  });

  it.each(specs)('%s: the export scene and the SVG hold the smooth outline', (_, more, outline) => {
    for (const spec of [more, { ...more, type: 'frame', children: {} }]) {
      const editor = editorOf({ a: spec });
      const { nodes } = editor.query({ type: 'exportScene', ids: ['a'] })!;
      const paths = JSON.stringify([...nodes.values()]);
      expect(paths).toContain(JSON.stringify(outline));
      const svg = editor.query({ type: 'exportSvg', ids: ['a'] })!;
      expect(svg).toContain(`d="${svgPathData(outline)}"`);
      expect(svg).not.toContain('<rect rx');
    }
  });

  it.each(specs)('%s: the PDF holds its points', async (_, more, outline) => {
    const editor = editorOf({ a: more });
    // Asked only whether it can filter; a vector page draws nothing on it.
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return new Proxy(
            { filter: 'none' },
            { get: (held, key) => (key === 'filter' ? held.filter : NOOP) },
          );
        }
      },
    );
    const blob = await exportPdf(editor, { ids: ['a'] });
    const drawn = curvesOf(Buffer.from(await blob!.arrayBuffer()));
    const cubics = cubicPoints(outline);
    expect(drawn).toHaveLength(cubics.length);
    drawn.forEach((value, i) => expect(value).toBeCloseTo(cubics[i]!, 2));
  });

  it('the copied CSS has the radii, and a note where the smoothing shows', () => {
    const note = 'corner smoothing is not written (CSS has no property for it)';
    const css = (spec: Spec | object, id = 'a') =>
      editorOf({ a: spec as Spec, i: instance('a', { frame: FRAME }) }).query({
        type: 'exportCss',
        ids: [id],
      })!;
    const rectangle = (key: object) =>
      editorOf({ a: look(key) }).query({ type: 'exportCss', ids: ['a'] })!;
    const component = (key: object) => symbol({}, look(key));
    for (const [smooth, plain] of [
      [rectangle(KEY), rectangle({})],
      [css(component(KEY)), css(component({}))],
      [css(component(KEY), 'i'), css(component({}), 'i')],
    ] as const) {
      expect(smooth.text).toContain('border-radius: 20px 8px 30px 12px;');
      expect(smooth.text.split(note)).toHaveLength(2);
      expect(smooth.notes).toBe(plain.notes + 1);
      const rest = smooth.text.split('\n').filter((line) => !line.includes(note));
      expect(rest.join('\n')).toBe(plain.text);
    }
    const pill = { frame: box(0, 0, 100, 40), cornerRadii: [20, 20, 20, 20] };
    expect(rectangle({ ...pill, ...KEY })).toEqual(rectangle(pill));
  });

  it('leaves a document without the key as it was', () => {
    const editor = editorOf({ a: look() });
    expect(editor.query({ type: 'exportSvg', ids: ['a'] })).not.toContain(svgPathData(SMOOTH));
    expect(documentOf(editor).nodes.a).not.toHaveProperty('cornerSmoothing');
  });
});

const cubicPoints = ({ verbs, points }: ScenePathGeometry): number[] => {
  let read = 0;
  return verbs.flatMap((verb) => {
    const count = verb === 'close' ? 0 : verb === 'cubic' ? 6 : 2;
    read += count;
    return verb === 'cubic' ? points.slice(read - 6, read) : [];
  });
};
/** The operands of every curve in the streams of a PDF file. */
function curvesOf(file: Buffer): number[] {
  const raw = file.toString('latin1');
  const out: number[] = [];
  for (const { index, 0: head } of raw.matchAll(/\/Length (\d+)[^\n]*\nstream\n/gu)) {
    const length = Number(/\d+/u.exec(head)![0]);
    const from = index + head.length;
    const text = inflateSync(file.subarray(from, from + length)).toString('latin1');
    for (const [, operands] of text.matchAll(/^([-\d. ]+) c$/gmu)) {
      out.push(...operands!.trim().split(' ').map(Number));
    }
  }
  return out;
}
