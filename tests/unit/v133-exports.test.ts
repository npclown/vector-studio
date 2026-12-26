// V-133 contract (docs/plans/viz-v133-angular-diamond-gradients-contract.md), unit U2: the SVG
// patterns of angular and diamond gradients (A07), the PDF's pictures of them (A09) and the import
// of an exported SVG (A13). The pixels are in tests/v30-export/v133-gradients.spec.ts.
import { inflateSync } from 'node:zlib';
import type { Color, DocumentV8, Gradient, GradientKind } from '@vector-studio/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  svgToFragment,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import {
  angularSectors,
  sectorRadius,
  tileQuarters,
} from '../../packages/editor-core/src/svg-gradient-pattern.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { parseSvg } from '../support/svg-parse.js';
import { color, gradient, pageDocument } from '../support/v133-gradients.js';

const BLACK = color(0, 0, 0);
const WHITE = color(1, 1, 1);
const KINDS = ['angular', 'diamond'] as const satisfies readonly GradientKind[];
const FOUR: Gradient['stops'] = [
  { offset: 0.1, color: color(1, 0.1, 0) },
  { offset: 0.4, color: color(0.2, 0.9, 0.4) },
  { offset: 0.4, color: color(1, 0.9, 0) },
  { offset: 0.9, color: color(0, 0.2, 1, 0.5) },
];
const FRAME = { x: 10, y: 20, width: 100, height: 60 };
/** Lanes with more than four decimals. */
const TURNED: Gradient['transform'] = [0.4123456789, 0.2, -0.1, 0.3, 0.45, 0.55];

const editor = (document?: DocumentV8) => {
  const ids = createCounterIdSource('n');
  const target = createEditor({
    ids,
    textLayout: createFakeTextLayout(),
    ...(document === undefined ? {} : { document }),
  });
  target.execute({ type: 'setViewportSize', width: 800, height: 600 });
  return target;
};

function ok(target: Editor, command: Command): string {
  const result = target.execute(command);
  expect(result.ok ? '' : `${result.code} ${result.path ?? ''}`, command.type).toBe('');
  return result.ok ? (result.ids[0] ?? '') : '';
}
const stroke = (paint: Color | Gradient, width: number, extra: object = {}) => ({
  color: paint,
  width,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
  ...extra,
});
const rectangle = (target: Editor, fill: Color | Gradient | null, more: object = {}) =>
  ok(target, { type: 'createRectangle', frame: FRAME, fill, stroke: null, ...more });
const text = (target: Editor, colors: readonly (Color | Gradient)[]) =>
  ok(target, {
    type: 'createText',
    frame: { x: 30, y: 40, width: 100, height: 30 },
    runs: colors.map((paint, at) => ({
      text: 'word'.slice(at),
      family: 'Arial',
      size: 20,
      color: paint,
      ...(at === 0 ? { underline: true } : {}),
    })),
    sizing: 'autoWidth',
  });

function svgOf(target: Editor): string {
  const out = target.query({ type: 'exportSvg' })!;
  const ids = parseSvg(out).flatMap(({ attributes }) => attributes.id ?? []);
  expect(new Set(ids).size).toBe(ids.length);
  for (const [, id] of out.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(id);
  expect(out).not.toMatch(/<(foreignObject|image|style|script)|style="/);
  return out;
}

/** The patterns of `svg` with their elements. */
function patterns(svg: string) {
  return [...svg.matchAll(/<pattern .*?<\/pattern>/g)].map(([whole]) => {
    const [own, ...content] = parseSvg(`<svg>${whole}</svg>`).slice(1);
    const lanes = (name: string) => own!.attributes[name]!.match(/-?[\d.]+(e-?\d+)?/g)!.map(Number);
    return {
      attributes: own!.attributes,
      content,
      matrix: lanes('patternTransform'),
      tile: ['x', 'y', 'width', 'height'].map((name) => lanes(name)[0]!),
    };
  });
}

describe('V133-A07 SVG', () => {
  it.each(KINDS)('names one pattern in the fill of the path for %s', (kind) => {
    const target = editor();
    const paint = gradient(kind, { transform: TURNED, stops: FOUR, spread: 'reflect' });
    const id = rectangle(target, paint);
    const node = target.query({ type: 'exportScene' })!.nodes.get(id)!;
    const svg = svgOf(target);
    const [pattern, ...others] = patterns(svg);
    expect(others).toEqual([]);
    const { attributes, content, matrix, tile } = pattern!;
    expect(svg).toMatch(
      new RegExp(
        `<path transform="matrix\\(1 0 0 1 10 20\\)" d="[^"]+" fill="url\\(#${attributes.id}\\)" stroke="none"/>`,
      ),
    );
    expect(attributes.patternUnits).toBe('userSpaceOnUse');
    expect(attributes['data-vector-studio']).toBe('gradient');
    expect(JSON.parse(attributes['data-vector-studio-gradient']!)).toEqual({
      kind,
      stops: FOUR,
      spread: 'reflect',
    });
    // The scene's matrix, not cut to four decimals.
    const composed = ((node.kind === 'path' ? node.fill : null) as Gradient).transform;
    expect(matrix).toEqual(composed.map((lane) => Number(lane.toPrecision(10))));
    expect(matrix[0]).toBe(41.23456789);
    // Every corner of the shape lies in the tile.
    const [a, b, c, d, e, f] = composed;
    const det = a * d - b * c;
    const [x, y, width, height] = tile as [number, number, number, number];
    for (const [px, py] of [
      [0, 0],
      [100, 0],
      [100, 60],
      [0, 60],
    ] as const) {
      const gx = (d * (px - e) - c * (py - f)) / det;
      const gy = (a * (py - f) - b * (px - e)) / det;
      expect(gx).toBeGreaterThan(x);
      expect(gx).toBeLessThan(x + width);
      expect(gy).toBeGreaterThan(y);
      expect(gy).toBeLessThan(y + height);
    }
    // The content lies in gradient space, moved back by the tile's origin.
    expect(content[0]).toMatchObject({
      name: 'g',
      attributes: {
        transform: `translate(${-x} ${-y})`,
        'shape-rendering': 'crispEdges',
      },
    });
    expect(new Set(content.slice(1).map(({ name }) => name))).toEqual(
      new Set(kind === 'angular' ? ['path'] : ['linearGradient', 'stop', 'path']),
    );
  });

  it('cuts an angular gradient at its stops, by the change of colour and by 20 degrees', () => {
    const two = angularSectors([
      { offset: 0, color: BLACK },
      { offset: 1, color: WHITE },
    ]);
    expect(two).toHaveLength(128);
    const sectors = angularSectors(FOUR);
    expect([sectors[0]!.from, sectors.at(-1)!.to]).toEqual([0, 1]);
    for (const stop of FOUR) expect(sectors.some(({ from }) => from === stop.offset)).toBe(true);
    sectors.forEach(({ from, to, color: own }, at) => {
      expect(to - from).toBeGreaterThan(0);
      expect(to - from).toBeLessThanOrEqual(1 / 18 + 1e-12);
      const next = sectors[at + 1];
      if (next === undefined) return;
      expect(next.from).toBe(to);
      if (to === 0.4) return; // the hard stop
      for (const key of ['r', 'g', 'b', 'a'] as const) {
        expect(Math.abs(next.color[key] - own[key]) * 255).toBeLessThanOrEqual(2 + 1e-9);
      }
    });
    // Flat before the first and after the last stop, by 20 degrees alone: 36 degrees each.
    expect(sectors.filter(({ to }) => to <= 0.1).map(({ color: own }) => own)).toEqual([
      FOUR[0]!.color,
      FOUR[0]!.color,
    ]);
    expect(sectors.filter(({ from }) => from >= 0.9)).toHaveLength(2);
    // The colour of a sector is that of its middle, unpremultiplied.
    const last = sectors.filter(({ from, to }) => from >= 0.4 && to <= 0.9);
    const middle = (last[0]!.from + last[0]!.to) / 2;
    expect(last[0]!.color.a).toBeCloseTo(1 - (0.5 * (middle - 0.4)) / 0.5, 9);
    expect(last[0]!.color.r).toBeCloseTo(1 - (middle - 0.4) / 0.5, 9);
    // One stop is one colour all round.
    const one = angularSectors([FOUR[1]!]);
    expect(one).toHaveLength(8 + 11);
    expect(new Set(one.map(({ color: own }) => own.g))).toEqual(new Set([0.9]));
  });

  it('covers the tile with the triangles of the sectors, wherever the centre is', () => {
    for (const box of [
      { minX: -1, minY: -2, maxX: 3, maxY: 1 },
      { minX: 5, minY: 4, maxX: 6, maxY: 9 },
    ]) {
      const farthest = Math.max(
        ...[box.minX, box.maxX].flatMap((x) => [box.minY, box.maxY].map((y) => Math.hypot(x, y))),
      );
      expect(sectorRadius(box) * Math.cos(Math.PI / 18)).toBeGreaterThan(farthest);
    }
  });

  it('writes the sectors as triangles from the centre, each sharing its sides', () => {
    const target = editor();
    rectangle(target, gradient('angular', { stops: FOUR }));
    const [pattern] = patterns(svgOf(target));
    const paths = pattern!.content.filter(({ name }) => name === 'path');
    const points = paths.map(({ attributes }) =>
      /^M0 0L(\S+ \S+)L(\S+ \S+)Z$/.exec(attributes.d!)!.slice(1),
    );
    points.forEach(([, to], at) => expect(points[(at + 1) % points.length]![0]).toBe(to));
    expect(paths[0]!.attributes.fill).toBe('#ff1a00');
    expect(paths[0]!.attributes['fill-opacity']).toBeUndefined();
    expect(paths.at(-1)!.attributes).toMatchObject({ fill: '#0033ff', 'fill-opacity': '0.5' });
  });

  it('writes a diamond as a linear gradient in each quarter of the tile, with its spread', () => {
    const target = editor();
    rectangle(target, gradient('diamond', { stops: FOUR, spread: 'repeat' }));
    const [pattern] = patterns(svgOf(target));
    const ramps = pattern!.content.filter(({ name }) => name === 'linearGradient');
    expect(ramps.map(({ attributes: { x1, y1, x2, y2 } }) => [x1, y1, x2, y2].join(' '))).toEqual([
      '0 0 0.5 0.5',
      '0 0 -0.5 0.5',
      '0 0 0.5 -0.5',
      '0 0 -0.5 -0.5',
    ]);
    for (const { attributes } of ramps) {
      expect(attributes).toMatchObject({ gradientUnits: 'userSpaceOnUse', spreadMethod: 'repeat' });
    }
    expect(pattern!.content.filter(({ name }) => name === 'stop')).toHaveLength(16);
    // Only the quarters that the tile reaches, which together are the tile.
    const quarters = tileQuarters({ minX: -1, minY: 2, maxX: 3, maxY: 4 });
    expect(quarters.map(({ x, y, box }) => [x, y, box.minX, box.maxX, box.minY, box.maxY])).toEqual(
      [
        [1, 1, 0, 3, 2, 4],
        [-1, 1, -1, 0, 2, 4],
      ],
    );
  });

  it('shares a pattern between uses with one paint and one tile only', () => {
    const paint = gradient('angular');
    const wide = editor();
    rectangle(wide, paint, { stroke: stroke(paint, 40) });
    const [fill, line, ...more] = patterns(svgOf(wide));
    expect(more).toEqual([]);
    expect(line!.matrix).toEqual(fill!.matrix);
    // The stroke reaches 20 units around a side, 80 at a corner cut by the miter limit of 4.
    expect(line!.tile[2]!).toBeCloseTo((260 + 2 * (1 + 2.6)) / 50, 8);
    const twice = editor();
    rectangle(twice, paint);
    rectangle(twice, paint);
    const svg = svgOf(twice);
    expect(patterns(svg)).toHaveLength(1);
    expect(svg.match(/fill="url\(#p1\)"/g)).toHaveLength(2);
    rectangle(twice, { ...paint, spread: 'repeat' });
    expect(patterns(svgOf(twice))).toHaveLength(2);
  });

  it.each(KINDS)('keeps the text live and gives its runs and bars one %s pattern', (kind) => {
    const target = editor();
    const paint = gradient(kind, { stops: FOUR });
    text(target, [paint, BLACK, paint]);
    const svg = svgOf(target);
    const [pattern, ...others] = patterns(svg);
    expect(others).toEqual([]);
    const { id } = pattern!.attributes;
    expect(svg).toMatch(new RegExp(`<text [^>]*fill="url\\(#${id}\\)"><tspan`));
    // Two runs and the underline of the first.
    expect(svg.split(`fill="url(#${id})"`)).toHaveLength(4);
    expect(svg).toContain('fill="#000000"');
  });

  it('strokes with a pattern, dashed and on one side of the edge', () => {
    const paint = gradient('diamond');
    for (const extra of [
      { dash: { pattern: [8, 4], phase: 2 } },
      { align: 'inside' },
      { align: 'outside' },
    ]) {
      const target = editor();
      rectangle(target, null, { stroke: stroke(paint, 10, extra) });
      const svg = svgOf(target);
      expect(patterns(svg)).toHaveLength(1);
      expect(svg).toContain(`stroke="url(#p`);
      expect(svg.includes('stroke-dasharray="8 4" stroke-dashoffset="2"')).toBe('dash' in extra);
      expect(svg.includes('stroke-width="20"')).toBe('align' in extra);
    }
  });
});

describe('V133-X2 the tile of a stroke', () => {
  /** The box, in page units about the shape's corner, that the stroke's tile covers. */
  const reach = (command: object, paint: object) => {
    const target = editor();
    ok(target, { ...command, stroke: paint } as Command);
    const { tile, matrix } = patterns(svgOf(target))[0]!;
    const [x, y, width, height] = tile as [number, number, number, number];
    const [a, , , d, e, f] = matrix as [number, number, number, number, number, number];
    const margin = 1 + Math.max(width * a - 2, height * d - 2) / 102;
    return [
      a * x + e + margin,
      d * y + f + margin,
      a * (x + width) + e - margin,
      d * (y + height) + f - margin,
    ];
  };
  const box = { type: 'createRectangle', frame: { x: 0, y: 0, width: 100, height: 60 } };
  const path = (points: readonly number[], closed = false) => ({
    type: 'createPath',
    verbs: ['move', 'line', 'line', ...(closed ? ['close'] : [])],
    points,
    fill: null,
  });
  const paint = gradient('angular');
  const close = (found: readonly number[], wanted: readonly number[]) =>
    found.forEach((value, at) => expect(value, String(found)).toBeCloseTo(wanted[at]!, 3));

  it.each([
    [4, 40],
    [10, 100],
    [1000, 100],
  ])('grows by a miter limit of %d as far as %d', (miterLimit, by) => {
    const at = (extra: object) => reach(box, stroke(paint, 20, { miterLimit, ...extra }));
    close(at({}), [-by, -by, 100 + by, 60 + by]);
    close(at({ align: 'outside' }), [-2 * by, -2 * by, 100 + 2 * by, 60 + 2 * by]);
    close(at({ align: 'inside' }), [0, 0, 100, 60]);
    close(at({ join: 'round' }), [-10, -10, 110, 70]);
  });

  // The corner at (100, 5) has a half angle of atan(1 / 20): its miter is 20.02 half widths long.
  const TIP = 100 + 10 * Math.sqrt(401);

  it('holds the tip of a longer miter, unless the limit cuts it', () => {
    const sharp = path([0, 0, 100, 5, 0, 10]);
    const most = (extra: object) => reach(sharp, stroke(paint, 20, extra))[2];
    expect(most({ miterLimit: 21 })).toBeCloseTo(TIP, 2);
    expect(most({ miterLimit: 20 })).toBeCloseTo(200, 2);
    // A cubic whose handles lie on its ends is that line.
    const curved = {
      ...sharp,
      verbs: ['move', 'cubic', 'line'],
      points: [0, 0, 0, 0, 100, 5, 100, 5, 0, 10],
    };
    expect(reach(curved, stroke(paint, 20, { miterLimit: 21 }))[2]).toBeCloseTo(TIP, 2);
  });

  it('holds the tip at the start of a closed path only', () => {
    const points = [100, 5, 0, 10, 0, 0];
    const most = (closed: boolean) =>
      reach(path(points, closed), stroke(paint, 20, { miterLimit: 21 }))[2];
    expect(most(true)).toBeCloseTo(TIP, 2);
    expect(most(false)).toBeCloseTo(200, 2);
  });

  it('holds the miter that a browser draws when it skips a very short segment', () => {
    const gap = {
      ...path([200, 60, 0, 120, 0, 0, 200.0001, 60.0001]),
      verbs: ['move', 'line', 'line', 'line', 'close'],
    };
    // The full miter at (200, 60) reaches 20 · √(1 + (200 / 60)²).
    expect(reach(gap, stroke(paint, 40))[2]).toBeGreaterThan(200 + 20 * Math.hypot(1, 10 / 3));
  });
});

type Loose = Record<string, unknown>;
function convert(svg: string) {
  const result = svgToFragment(svg);
  if (!result.ok) throw new Error(result.code);
  const body = JSON.parse(result.fragment.slice(result.fragment.indexOf('\n') + 1)) as Loose;
  return { skipped: result.skipped, nodes: Object.values(body.nodes as Record<string, Loose>) };
}
/** The fill, stroke and run colours of an imported SVG, which reports nothing. */
function paintsOf(svg: string): unknown[] {
  const { skipped, nodes } = convert(svg);
  expect(skipped).toEqual([]);
  return nodes.flatMap((node) => [
    ...(node.fill == null ? [] : [node.fill]),
    ...(node.stroke == null ? [] : [(node.stroke as Loose).color]),
    ...((node.runs as Loose[] | undefined) ?? []).map((run) => run.color),
  ]);
}
const near = (actual: unknown, expected: Gradient, digits = 4) => {
  const { transform, ...rest } = actual as Gradient;
  const { transform: wanted, ...others } = expected;
  expect(rest).toEqual(others);
  wanted.forEach((lane, at) => expect(transform[at]).toBeCloseTo(lane, digits));
};

const mark = (value: string) =>
  `data-vector-studio="gradient" data-vector-studio-gradient="${value.replaceAll('"', '&quot;')}"`;
const marked = (value: string, inner = '', matrix = 'matrix(10 0 0 10 5 5)') =>
  `<svg xmlns="http://www.w3.org/2000/svg"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="${matrix}" ${mark(value)}>${inner}</pattern></defs><rect width="10" height="10" fill="url(#p)"/></svg>`;
const VALUE = { kind: 'angular', stops: FOUR, spread: 'pad' };

describe('V133-A13 import of an exported SVG', () => {
  it.each(KINDS)('gives back the %s gradient of a fill, a stroke and a text', (kind) => {
    const paint = gradient(kind, { transform: TURNED, stops: FOUR, spread: 'repeat' });
    const shape = editor();
    rectangle(shape, paint, { stroke: stroke(paint, 6) });
    const both = paintsOf(svgOf(shape));
    expect(both).toHaveLength(2);
    both.forEach((found) => near(found, paint));
    const target = editor();
    text(target, [paint]);
    const fresh = editor();
    ok(fresh, { type: 'paste', text: svgOf(target) });
    // The underline is a rectangle beside it.
    const texts = Object.values(fresh.query({ type: 'document' }).nodes).flatMap((node) =>
      node.type === 'text' ? node.runs : [],
    );
    expect(texts).toHaveLength(1);
    near(texts[0]!.color, paint);
  });

  it('pastes the page of every place with no report', () => {
    const target = editor(pageDocument());
    const svg = svgOf(target);
    const found = paintsOf(svg).filter((paint) => 'kind' in (paint as object)) as Gradient[];
    // For each kind: a fill, a turned one, a path, two strokes, a text, a boolean, and the fill,
    // the stroke and the text of an instance.
    for (const kind of KINDS) {
      expect(found.filter((paint) => paint.kind === kind)).toHaveLength(10);
    }
  });

  it('keeps one stop, and multiplies the opacity of the use into the stops', () => {
    const one = { ...VALUE, stops: [FOUR[0]!] };
    expect(paintsOf(marked(JSON.stringify(one)))).toEqual([
      { ...one, transform: [1, 0, 0, 1, 0.5, 0.5] },
    ]);
    const half = marked(JSON.stringify(VALUE)).replace('fill="url', 'fill-opacity="0.5" fill="url');
    expect((paintsOf(half)[0] as Gradient).stops.map((stop) => stop.color.a)).toEqual([
      0.5, 0.5, 0.5, 0.25,
    ]);
  });

  it("leaves the last stop's colour for a matrix that is no use", () => {
    const flat = marked(JSON.stringify(VALUE), '', 'matrix(1 0 1 0 0 0)');
    expect(paintsOf(flat)).toEqual([FOUR[3]!.color]);
  });

  it('imports more than 20,000 elements of marked patterns in one paste', () => {
    const many = (count: number, stops: number) => {
      const target = editor();
      for (let at = 0; at < count; at += 1) {
        rectangle(
          target,
          gradient('angular', {
            // A paint of its own for each, so that none shares a pattern.
            transform: [0.5, at / 1000, 0, 0.5, 0.5, 0.5],
            stops: Array.from({ length: stops }, (_, i) => ({
              offset: i / (stops - 1),
              color: i % 2 === 0 ? BLACK : WHITE,
            })),
          }),
        );
      }
      const svg = target.query({ type: 'exportSvg' })!;
      expect(svg.match(/<\w/g)!.length).toBeGreaterThan(20_000);
      const fresh = editor();
      ok(fresh, { type: 'paste', text: svg });
      const { nodes } = fresh.query({ type: 'document' });
      const shapes = Object.values(nodes).filter(({ type }) => type !== 'group');
      expect(shapes).toHaveLength(count);
      for (const node of shapes) {
        const [fill] = 'fills' in node ? node.fills : [];
        expect((fill!.paint as Gradient).stops).toHaveLength(stops);
      }
    };
    many(60, 4);
    many(11, 16);
  });

  it('keeps nothing of what is inside a marked pattern, but checks it', () => {
    const inside =
      '<style>rect { fill: red } #p { fill: red }</style><rect id="r" width="3" height="3"/><g><path id="p" d="M0 0"/></g>text';
    const use = (svg: string) => svg.replace('</svg>', '<use href="#r"/></svg>');
    expect(paintsOf(use(marked(JSON.stringify(VALUE), inside)))).toEqual(
      paintsOf(marked(JSON.stringify(VALUE))),
    );
    for (const broken of [
      '<g>',
      '<g></h>',
      '&nope;',
      `${'<g>'.repeat(300)}${'</g>'.repeat(300)}`,
    ]) {
      expect(svgToFragment(marked(JSON.stringify(VALUE), broken))).toEqual({
        ok: false,
        code: 'editor.invalid-svg',
      });
    }
  });

  it('draws nothing and reports nothing for a marked pattern outside <defs>', () => {
    const svg = marked(JSON.stringify(VALUE)).replace(/<\/?defs>/g, '');
    expect(paintsOf(svg)).toHaveLength(1);
  });

  const other = {
    'not JSON': '{kind',
    'another key': JSON.stringify({ ...VALUE, more: 1 }),
    'a transform': JSON.stringify({ ...VALUE, transform: [1, 0, 0, 1, 0, 0] }),
    'a missing key': JSON.stringify({ kind: 'angular', stops: FOUR }),
    'another kind': JSON.stringify({ ...VALUE, kind: 'linear' }),
    'an unknown kind': JSON.stringify({ ...VALUE, kind: 'conic' }),
    'no stops': JSON.stringify({ ...VALUE, stops: [] }),
    null: 'null',
    'a colour': JSON.stringify(BLACK),
  };
  it.each(Object.entries(other))('reports a pattern whose attribute is %s', (_, value) => {
    const { skipped, nodes } = convert(
      marked(value).replace('</svg>', '<rect width="5" height="5"/></svg>'),
    );
    expect(skipped).toEqual(['pattern']);
    expect(nodes).toHaveLength(1);
  });

  it('counts the elements of a pattern that is not marked', () => {
    // The svg, defs, pattern and rect are 4 more.
    const paths = (count: number) => '<path/>'.repeat(count);
    const code = (svg: string) => {
      const result = svgToFragment(svg);
      return result.ok ? 'ok' : result.code;
    };
    const plain = other['not JSON'];
    expect(code(marked(plain, paths(19_997)))).toBe('editor.invalid-svg');
    expect(code(marked(plain, paths(19_996)))).toBe('editor.empty-svg');
    expect(code(marked(JSON.stringify(VALUE), paths(30_000)))).toBe('ok');
  });
});

/** A canvas whose pictures are one opaque grey, enough for the PDF's structure. */
function stubCanvas(): void {
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
      closePath() {}
    },
  );
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext() {
        const held: Loose = {
          getImageData: (_x: number, _y: number, width: number, height: number) => ({
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4).fill(255),
          }),
        };
        return new Proxy(held, {
          get: (of, name: string) =>
            of[name] ??
            (() => (name.startsWith('create') ? { addColorStop: () => undefined } : undefined)),
        });
      }
    },
  );
}
afterEach(() => vi.unstubAllGlobals());

/** A PDF's text with its streams inflated. */
async function pdfText(target: Editor): Promise<string> {
  const file = Buffer.from(await (await exportPdf(target))!.arrayBuffer());
  const raw = file.toString('latin1');
  let out = '';
  for (const match of raw.matchAll(/\/Length (\d+)[^\n]*\nstream\n/g)) {
    const from = match.index + match[0].length;
    const head = raw.slice(raw.lastIndexOf(' obj', match.index), match.index);
    if (head.includes('/Subtype /Image')) continue;
    out += inflateSync(file.subarray(from, from + Number(match[1]))).toString('latin1');
  }
  return raw + out;
}

describe('V133-A09 PDF', () => {
  it.each(KINDS)('holds a picture and no shading for an %s fill, stroke and text', async (kind) => {
    stubCanvas();
    const paint = gradient(kind);
    const builds: ((target: Editor) => unknown)[] = [
      (target) => rectangle(target, paint),
      (target) => rectangle(target, null, { stroke: stroke(paint, 6) }),
      (target) => rectangle(target, BLACK, { stroke: stroke(paint, 6, { align: 'inside' }) }),
      (target) => text(target, [paint]),
    ];
    for (const build of builds) {
      const target = editor();
      build(target);
      const pdf = await pdfText(target);
      expect(pdf.match(/\/Subtype \/Image/g)).toHaveLength(1);
      expect(pdf).toMatch(/\/R\d+ Do/);
      expect(pdf).not.toMatch(/\/Shading|\/Pattern/);
    }
    // A stroke without a width draws nothing, so it changes nothing.
    const bare = editor();
    rectangle(bare, BLACK, { stroke: stroke(paint, 0) });
    expect(await pdfText(bare)).not.toContain('/Subtype /Image');
    // The other kinds keep their shading.
    const target = editor();
    rectangle(target, gradient('radial'));
    const pdf = await pdfText(target);
    expect(pdf).toContain('/ShadingType 3');
    expect(pdf).not.toContain('/Subtype /Image');
  });
});
