import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  parseDocument,
  serializeDocument,
  validateAnyDocument,
  validateDocument,
  validateShapeRecipe,
  type DocumentV8,
  type PathData,
  type ShapeRecipe,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { parseFragment } from '../../packages/editor-core/src/clipboard.js';
import {
  normalizeDegrees,
  shapePath,
  shownArc,
  withShownArc,
} from '../../packages/editor-core/src/shape-recipe.js';
import {
  FORMAT_REVISION,
  REVISION_RULES,
  requiredRevision,
} from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { build, symbol } from '../support/v122-nested.js';
import {
  bool,
  box,
  documentWith,
  PATH,
  pathSpec,
  STARS,
  valid,
} from '../support/v129-documents.js';
import {
  arc,
  PAGE_TEXT,
  pageDocument,
  polygon,
  randomRecipe,
  shaped,
  SHAPES,
  twinOf,
} from '../support/v131-shapes.js';

// V-131 unit U1 (docs/plans/viz-v131-editable-polygons-arcs-contract.md), criteria V131-A01 to
// A03: the field, its format revision and the generator.

/** Documents committed by earlier items as their serializer writes them, white space aside. */
const FILES = [
  'v122/depth-256.json',
  'v122/styled-levels.json',
  'v122/three-levels.json',
  'v124/sources.json',
  'v125/sources.json',
  'v129/page.json',
  'v37-variants/variants.v8.json',
];
const values = (text: string) => JSON.stringify(JSON.parse(text));
const refusal = (value: unknown) => {
  const result = validateDocument(value);
  // The reader of files answers the same.
  expect(validateAnyDocument(value)).toEqual(result);
  return result.ok ? 'ok' : [result.code, result.path];
};

describe('V131-A01 the field `shape` (S1)', () => {
  const held = documentWith({ p: shaped(polygon(5)) });
  const withShape = (shape: unknown) => ({
    ...held,
    nodes: { p: { ...held.nodes.p, shape } },
  });
  const A = { kind: 'arc', start: 0, sweep: 90, ratio: 0 };

  it.each(Object.entries(SHAPES))('reads and writes %s byte for byte', (_, shape) => {
    const text = serializeDocument(documentWith({ p: shaped(shape) }));
    const read = parseDocument(text);
    if (!read.ok) throw new Error(read.path);
    expect(read.document.nodes.p).toMatchObject({ shape });
    expect(serializeDocument(read.document)).toBe(text);
  });

  it('writes the keys in their order, after `path`', () => {
    const shape = { flipY: true, ratio: 0.5, flipX: true, sweep: 90, start: 1, kind: 'arc' };
    const read = validateDocument(withShape(shape));
    if (!read.ok) throw new Error(read.path);
    const node = (JSON.parse(serializeDocument(read.document)) as { nodes: { p: object } }).nodes.p;
    const keys = Object.keys(node);
    expect(keys[keys.indexOf('path') + 1]).toBe('shape');
    expect(JSON.stringify((node as { shape: object }).shape)).toBe(
      '{"kind":"arc","start":1,"sweep":90,"ratio":0.5,"flipX":true,"flipY":true}',
    );
  });

  it('takes the ends of each range', () => {
    for (const shape of [
      polygon(3),
      polygon(60),
      arc(0, 360, 0),
      arc(360 - 2 ** -44, 5e-324, 1 - 2 ** -53),
    ]) {
      expect(refusal(withShape(shape))).toBe('ok');
      expect(validateShapeRecipe(shape)).toEqual({ ok: true, value: shape });
    }
    // A negative zero is read as 0.
    const read = validateShapeRecipe({ ...A, start: -0, ratio: -0 });
    expect(read.ok && read.value.kind === 'arc' && Object.is(read.value.start, 0)).toBe(true);
    expect(read.ok && read.value.kind === 'arc' && Object.is(read.value.ratio, 0)).toBe(true);
  });

  it.each<[string, unknown, string]>([
    ['null', null, ''],
    ['a list', [], ''],
    ['a string', 'polygon', ''],
    ['no kind', { sides: 5 }, '/kind'],
    ['another kind', { kind: 'star', sides: 5 }, '/kind'],
    ['no sides', { kind: 'polygon' }, '/sides'],
    ['2 sides', { kind: 'polygon', sides: 2 }, '/sides'],
    ['61 sides', { kind: 'polygon', sides: 61 }, '/sides'],
    ['3.5 sides', { kind: 'polygon', sides: 3.5 }, '/sides'],
    ['sides in text', { kind: 'polygon', sides: '5' }, '/sides'],
    ['an arc key on a polygon', { kind: 'polygon', sides: 5, ratio: 0 }, '/ratio'],
    ['sides on an arc', { ...A, sides: 5 }, '/sides'],
    ['an unknown key', { ...A, end: 5 }, '/end'],
    ['no start', { kind: 'arc', sweep: 90, ratio: 0 }, '/start'],
    ['no sweep', { kind: 'arc', start: 0, ratio: 0 }, '/sweep'],
    ['no ratio', { kind: 'arc', start: 0, sweep: 90 }, '/ratio'],
    ['a start of 360', { ...A, start: 360 }, '/start'],
    ['a start below 0', { ...A, start: -1 }, '/start'],
    ['a start that is no number', { ...A, start: Number.NaN }, '/start'],
    ['a sweep of 0', { ...A, sweep: 0 }, '/sweep'],
    ['a sweep below 0', { ...A, sweep: -90 }, '/sweep'],
    ['a sweep above 360', { ...A, sweep: 360.5 }, '/sweep'],
    ['an endless sweep', { ...A, sweep: Infinity }, '/sweep'],
    ['a ratio of 1', { ...A, ratio: 1 }, '/ratio'],
    ['a ratio below 0', { ...A, ratio: -0.1 }, '/ratio'],
    ['a flip that is false', { ...A, flipX: false }, '/flipX'],
    ['a flip that is 1', { kind: 'polygon', sides: 5, flipY: 1 }, '/flipY'],
  ])('refuses %s', (_, shape, at) => {
    expect(refusal(withShape(shape))).toEqual(['document.invalid-field', `/nodes/p/shape${at}`]);
    expect(validateShapeRecipe(shape)).toMatchObject({ ok: false, path: at });
  });

  it('refuses it on every other node type, and in every earlier schema', () => {
    const one = { inner: {} };
    const built = build({
      rectangle: {},
      ellipse: { type: 'ellipse' },
      line: { type: 'line', points: [0, 0, 1, 1], startArrow: 'none', endArrow: 'none' },
      frame: { type: 'frame', children: one, blendMode: 'passThrough' },
      group: { type: 'group', children: { inner2: {} } },
      boolean: bool({ inner3: {} }),
      symbol: symbol({ inner4: {} }),
      instance: { type: 'instance', symbol: 'symbol' },
      maskGroup: { type: 'maskGroup', children: { source: pathSpec(), inner5: {} } },
      symbolSet: {
        type: 'symbolSet',
        children: { variant: symbol({}, { variant: { Size: 'S' } }) },
      },
      custom: { type: 'custom', customType: 'ext.star', data: {} },
      text: {
        ...{ type: 'text', sizing: 'fixed', align: 'left', letterSpacing: 0, lineHeight: 1.2 },
        runs: [{ text: 'A', family: 'Inter', size: 10, color: { r: 0, g: 0, b: 0, a: 1 } }],
      },
    });
    const nodesOf = Object.entries(built.nodes).map(([id, value]) => {
      const { fills: _fills, stroke, ...rest } = value as unknown as Record<string, unknown>;
      void _fills;
      if (id === 'text') return [id, rest];
      return [id, id === 'line' ? { ...rest, stroke } : value];
    });
    const document = valid({ ...built, nodes: Object.fromEntries(nodesOf) as DocumentV8['nodes'] });
    for (const id of [
      'rectangle',
      'ellipse',
      'line',
      'frame',
      'group',
      'boolean',
      'symbol',
      'instance',
      'maskGroup',
      'symbolSet',
      'custom',
      'text',
    ]) {
      const nodes = { ...document.nodes, [id]: { ...document.nodes[id], shape: polygon(5) } };
      expect(refusal({ ...document, nodes })).toEqual([
        'document.invalid-field',
        `/nodes/${id}/shape`,
      ]);
    }
    const node = {
      ...{ id: 'p', name: 'p', parent: 'page-1', type: 'path', ...box(0, 0, 10, 10) },
      ...{ rotation: 0, constraints: { horizontal: 'start', vertical: 'start' }, opacity: 1 },
      ...{ visible: true, fill: null, stroke: null, path: PATH },
    };
    for (const schemaVersion of [6, 7]) {
      const old = (more: object) => ({
        schemaVersion,
        id: 'old',
        pages: [{ id: 'page-1', name: 'Page 1', children: ['p'] }],
        nodes: { p: { ...node, ...(schemaVersion === 7 ? { effects: [] } : {}), ...more } },
      });
      expect(validateAnyDocument(old({})).ok).toBe(true);
      expect(validateAnyDocument(old({ shape: polygon(5) }))).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path: '/nodes/p/shape',
      });
    }
  });

  it('reads it in a clipboard fragment from schema 8 on', () => {
    const {
      stroke: _stroke,
      fills: _fills,
      blendMode,
      ...node
    } = build({ p: shaped(polygon(5)) }).nodes.p as unknown as Record<string, unknown>;
    void [_stroke, _fills];
    const at = (schemaVersion: number, style: object) => {
      const result = parseFragment(
        'vector-studio/fragment\n' +
          JSON.stringify({
            fragmentVersion: 2,
            schemaVersion,
            roots: ['p'],
            nodes: { p: { ...node, ...style, parent: '' } },
            sources: [],
            sourceNodes: {},
          }),
        STARS,
      );
      return 'ok' in result ? [result.code, result.path] : 'read';
    };
    expect(at(8, { fills: [], stroke: null, blendMode })).toBe('read');
    expect(at(7, { fill: null, stroke: null })).toEqual([
      'document.invalid-field',
      '/nodes/p/shape',
    ]);
  });
});

describe('V131-A02 the format revision (S4)', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-131 shape recipe')!;
  const document = pageDocument();
  const only = documentWith({ p: shaped(polygon(5)) });

  it('has the committed page as its document', () => {
    expect(values(serializeDocument(document))).toBe(values(PAGE_TEXT));
    const read = parseDocument(PAGE_TEXT);
    expect(read.ok && values(serializeDocument(read.document))).toBe(values(PAGE_TEXT));
  });

  it('writes revision 8 with a shape, on a page or in a component, and not without one', () => {
    expect(rule.revision).toBe(8);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(8);
    for (const held of [only, documentWith({}, { s: symbol({ p: shaped(arc(0, 90)) }) })]) {
      expect(requiredRevision(held)).toBe(8);
      expect(serializeDocument(held)).toMatch(
        /^\{\n {2}"schemaVersion": 8,\n {2}"formatRevision": 8,/u,
      );
      // The clipboard's holder has no pages.
      expect(rule.uses({ ...held, pages: [] })).toBe(true);
      const plain = twinOf(held);
      expect(requiredRevision(plain)).toBe(1);
      const text = serializeDocument(plain);
      expect(text).not.toContain('formatRevision');
      expect(text).not.toContain('"shape"');
    }
    // The stamp a document had without a shape stays: a boolean asks for 7.
    expect(requiredRevision(twinOf(document))).toBe(7);
  });

  it('is newer to a build of the revision before, and the next one is newer to this build', () => {
    const newer = { ok: false, code: 'document.newer-version', path: '/formatRevision' };
    expect(parseDocumentAt(serializeDocument(only), 7)).toMatchObject(newer);
    const next = { ...only, formatRevision: FORMAT_REVISION + 1 };
    expect(parseDocument(JSON.stringify(next))).toMatchObject(newer);
  });

  it.each(FILES)('keeps the bytes of %s, committed before this revision', (file) => {
    const text = readFileSync(path.resolve(import.meta.dirname, '../fixtures', file), 'utf8');
    const read = parseDocument(text);
    if (!read.ok) throw new Error(`${read.code} at ${read.path}`);
    expect(values(serializeDocument(read.document))).toBe(values(text));
  });

  it('gives no earlier fixture the new revision', () => {
    const root = path.resolve(import.meta.dirname, '../fixtures');
    const read = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.json') && !/^v1(?:3[134]|69|75)/u.test(file))
      .flatMap((file) => {
        const result = parseDocument(readFileSync(path.join(root, file), 'utf8'));
        return result.ok ? [result.document] : [];
      });
    expect(read.length).toBeGreaterThan(10);
    for (const earlier of read) {
      expect(requiredRevision(earlier)).toBeLessThan(8);
      expect(serializeDocument(earlier)).not.toContain('"shape":');
    }
  });
});

type Point = readonly [number, number];
/** The subpaths of a path as their start and their segments, each by its points. */
function subpaths({ verbs, points }: PathData) {
  const result: { start: Point; segments: Point[][] }[] = [];
  let at = 0;
  const take = (): Point => [points[at++]!, points[at++]!];
  for (const verb of verbs) {
    if (verb === 'move') result.push({ start: take(), segments: [] });
    else if (verb === 'line') result.at(-1)!.segments.push([take()]);
    else if (verb === 'cubic') result.at(-1)!.segments.push([take(), take(), take()]);
  }
  expect(at).toBe(points.length);
  return result;
}
const cubicAt = (from: Point, [a, b, to]: readonly Point[], t: number): Point => {
  const s = 1 - t;
  const along = (i: 0 | 1) =>
    s ** 3 * from[i] + 3 * s * s * t * a![i] + 3 * s * t * t * b![i] + t ** 3 * to![i];
  return [along(0), along(1)];
};
/** How far `angle` lies outside the turn from `start` over `sweep`, in degrees. */
function outside(angle: number, start: number, sweep: number): number {
  const past = (((angle - start) % 360) + 360) % 360;
  return past <= sweep ? 0 : Math.min(past - sweep, 360 - past);
}

/** The recipe without its flips. */
function plain(shape: ShapeRecipe): ShapeRecipe {
  const { flipX, flipY, ...rest } = shape;
  void [flipX, flipY];
  return rest;
}

/** Oracle (2) and G1 to G3 on one recipe. */
function check(shape: ShapeRecipe): void {
  const at = JSON.stringify(shape);
  const made = shapePath(shape);
  expect(shapePath({ ...shape }), at).toEqual(made);
  expect(made.fillRule).toBe('nonzero');
  const grid = made.points.every(
    (value) =>
      value >= 0 && value <= 1 && Number.isInteger(value * 2 ** 30) && !Object.is(value, -0),
  );
  expect(grid, `${at} off the grid`).toBe(true);
  // The flags mirror the points of the recipe without them, in their order.
  const base = shapePath(plain(shape));
  expect(made.verbs, at).toEqual(base.verbs);
  expect(made.points, at).toEqual(
    base.points.map((value, i) => ((i % 2 === 0 ? shape.flipX : shape.flipY) ? 1 - value : value)),
  );
  if (shape.kind === 'polygon') {
    const { sides } = shape;
    expect(base.verbs, at).toEqual(['move', ...Array<string>(sides - 1).fill('line'), 'close']);
    const circle = Array.from({ length: sides }, (_, i) => {
      const angle = (2 * Math.PI * i) / sides;
      return [Math.sin(angle), -Math.cos(angle)] as const;
    });
    const [xs, ys] = [circle.map(([x]) => x), circle.map(([, y]) => y)];
    const place = (value: number, all: readonly number[]) =>
      (value - Math.min(...all)) / (Math.max(...all) - Math.min(...all));
    circle.forEach(([x, y], i) => {
      expect(Math.abs(base.points[2 * i]! - place(x, xs)), at).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(base.points[2 * i + 1]! - place(y, ys)), at).toBeLessThanOrEqual(1e-9);
      // Vertex i and its mirror are exact mirrors.
      const j = (sides - i) % sides;
      expect(base.points[2 * i]! + base.points[2 * j]!, at).toBe(1);
      expect(base.points[2 * i + 1], at).toBe(base.points[2 * j + 1]);
    });
    return;
  }
  const { start, sweep, ratio } = shape;
  const end = start + sweep;
  let pieces = 1;
  for (let turn = 0; turn < end; turn += 90) if (turn > start) pieces += 1;
  const cubics = Array<string>(pieces).fill('cubic');
  const whole = sweep === 360;
  const verbs = whole
    ? ['move', ...cubics, 'close', ...(ratio > 0 ? ['move', ...cubics, 'close'] : [])]
    : ratio === 0
      ? ['move', 'line', ...cubics, 'close']
      : ['move', ...cubics, 'line', ...cubics, 'close'];
  expect(base.verbs, at).toEqual(verbs);
  const paths = subpaths(base);
  if (!whole && ratio === 0) expect(paths[0]!.start, at).toEqual([0.5, 0.5]);
  let round = 0;
  for (const { start: first, segments } of paths) {
    let from = first;
    for (const segment of segments) {
      if (segment.length === 3) {
        const radius = round < pieces ? 0.5 : 0.5 * ratio;
        // The control points before any rounding or clamp, by the test's own arithmetic.
        const turn = ([x, y]: Point) => Math.atan2(y - 0.5, x - 0.5);
        if (radius > 1e-3) {
          const [a, b] = [turn(from), turn(segment[2]!)];
          const angle = Math.atan2(Math.sin(b - a), Math.cos(b - a));
          const reach = (4 / 3) * Math.tan(angle / 4);
          [
            [Math.cos(a) - reach * Math.sin(a), Math.sin(a) + reach * Math.cos(a)],
            [Math.cos(b) + reach * Math.sin(b), Math.sin(b) - reach * Math.cos(b)],
          ].forEach((control, i) => {
            control.forEach((offset, axis) => {
              const value = 0.5 + radius * offset;
              const inBox = value >= -(2 ** -29) && value <= 1 + 2 ** -29;
              expect(inBox, `${at}: ${value} is outside the box`).toBe(true);
              expect(Math.abs(segment[i]![axis]! - value), at).toBeLessThan(1e-8);
            });
          });
        }
        let last: number | null = null;
        for (let i = 0; i <= 16; i += 1) {
          const [x, y] = cubicAt(from, segment, i / 16);
          const distance = Math.hypot(x - 0.5, y - 0.5);
          if (Math.abs(distance - radius) > 3e-4 * radius + 2 ** -30) {
            expect.fail(`${at}: ${distance} is not on the circle of ${radius}`);
          }
          // On a circle this small the grid hides the angle.
          if (radius < 1e-3) continue;
          const angle = (Math.atan2(y - 0.5, x - 0.5) * 180) / Math.PI;
          const slack = (2 ** -29 / radius) * 60;
          if (outside(angle, start, sweep) > slack) expect.fail(`${at}: ${angle} is outside`);
          if (last !== null && sweep > 1) {
            const step = ((angle - last + 540) % 360) - 180;
            if ((round < pieces ? step : -step) < -slack) expect.fail(`${at}: runs back`);
          }
          last = angle;
        }
        round += 1;
      }
      from = segment.at(-1)!;
    }
    if (whole) expect(from, at).toEqual(first);
  }
  expect(round, at).toBe(ratio > 0 ? 2 * pieces : pieces);
  if (whole) {
    const drawn = paths[0]!;
    let [x0, y0, x1, y1] = [1, 1, 0, 0];
    let from = drawn.start;
    for (const segment of drawn.segments) {
      for (const [x, y] of [from, segment[2]!]) {
        [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      }
      from = segment[2]!;
    }
    expect([x0, y0, x1, y1], at).toEqual([0, 0, 1, 1]);
  }
}

describe('V131-A03 the generator (G1 to G3) and shown values (S5)', () => {
  it.each(Object.entries(SHAPES))('writes %s', (_, shape) => check(shape));

  it('holds for 2,000 random recipes', () => {
    const next = mulberry32(131);
    for (let i = 0; i < 2000; i += 1) check(randomRecipe(next));
  });

  it('brings an angle into one turn', () => {
    for (const [angle, expected] of [
      [0, 0],
      [-0, 0],
      [360, 0],
      [-360, 0],
      [720, 0],
      [-1e-20, 0],
      [-90, 270],
      [359.5, 359.5],
      [450, 90],
      [-1, 359],
    ] as const) {
      expect(Object.is(normalizeDegrees(angle), expected), `${angle}`).toBe(true);
    }
  });

  it('turns shown and stored values into each other', () => {
    const next = mulberry32(5);
    for (let i = 0; i < 4000; i += 1) {
      const shape = randomRecipe(next);
      if (shape.kind !== 'arc') continue;
      const at = JSON.stringify(shape);
      const shown = shownArc(shape);
      expect(shown.start >= 0 && shown.start < 360, at).toBe(true);
      expect([shown.sweep, shown.ratio], at).toEqual([shape.sweep, shape.ratio]);
      const back = withShownArc(shape, shown);
      expect(validateShapeRecipe(back).ok, at).toBe(true);
      if (Number.isInteger(shape.start) && Number.isInteger(shape.sweep)) {
        expect(back, at).toEqual(shape);
      } else {
        const off = Math.abs(back.start - shape.start);
        expect(Math.min(off, 360 - off), at).toBeLessThanOrEqual(1e-9);
        expect({ ...back, start: 0 }, at).toEqual({ ...shape, start: 0 });
      }
      // The region the shown values describe without flags is the one that is drawn.
      const ends = (path: PathData) =>
        subpaths(path)
          .flatMap(({ start, segments }) => [start, ...segments.map((s) => s.at(-1)!)])
          .map(([x, y]) => [Math.atan2(y - 0.5, x - 0.5), Math.hypot(x - 0.5, y - 0.5)] as const);
      for (const [angle, radius] of ends(shapePath(shape))) {
        if (radius < 1e-3) continue;
        const degrees = (angle * 180) / Math.PI;
        expect(outside(degrees, shown.start, shown.sweep), at).toBeLessThan(1e-3);
      }
    }
    expect(shownArc(arc(0, 360) as Extract<ShapeRecipe, { kind: 'arc' }>)).toEqual({
      start: 0,
      sweep: 360,
      ratio: 0,
    });
  });
});
