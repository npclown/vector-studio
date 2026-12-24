// V-72 contract (docs/plans/viz-v72-export-formats-contract.md): background blur in the SVG (A05,
// A08), the PDF's structure and operators (A02), JPEG options (A01), and the batch's order, names
// and ZIP (A04, A07). The browser half is tests/v30-export/v72-formats.spec.ts.
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  svgToFragment,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { parseSvg } from '../support/svg-parse.js';
import { exportJpeg } from '../../packages/react/src/export-image.js';
import { exportPdf, spreadColor, stopFunction } from '../../packages/react/src/export-pdf.js';
import { pdfMatrix, pdfNumber } from '../../packages/react/src/pdf-file.js';
import {
  batchButtonLabel,
  batchFileNames,
  batchName,
  exportErrorText,
  exportFileName,
  paintOrder,
  readingOrder,
  separateLabel,
} from '../../packages/ui/src/export-model.js';
import { writeZip } from '../../packages/ui/src/zip.js';
import { readZip } from '../support/v72-zip.js';

const RED = { r: 1, g: 0, b: 0, a: 1 };
const HALF = { r: 0, g: 0, b: 1, a: 0.5 };

const editor = () => createEditor({ ids: createCounterIdSource('n') });

function ok(target: Editor, command: Command): string {
  const result = target.execute(command);
  expect(result.ok ? '' : result.code, command.type).toBe('');
  return result.ok ? (result.ids[0] ?? '') : '';
}

type Rect = readonly [x: number, y: number, width: number, height: number];

function rectangle(target: Editor, [x, y, width, height]: Rect, extra: object = {}): string {
  const frame = { x, y, width, height };
  return ok(target, { type: 'createRectangle', frame, fill: RED, stroke: null, ...extra });
}

function frame(target: Editor, [x, y, width, height]: Rect, extra: object = {}): string {
  const box = { x, y, width, height };
  return ok(target, { type: 'createFrame', frame: box, fill: null, stroke: null, ...extra });
}

function glass(target: Editor, rect: Rect, extra: object = {}, radius = 8): string {
  const id = rectangle(target, rect, { fill: HALF, ...extra });
  ok(target, { type: 'addEffect', ids: [id], kind: 'backgroundBlur' });
  ok(target, { type: 'setEffect', ids: [id], index: 0, patch: { radius } });
  return id;
}

function svg(target: Editor, ids?: readonly string[]): string {
  const text = target.query({ type: 'exportSvg', ...(ids === undefined ? {} : { ids }) })!;
  parseSvg(text);
  const names = [...text.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
  expect(new Set(names).size, 'unique ids').toBe(names.length);
  for (const [, id] of text.matchAll(/(?:url\(#|href="#)([^")]+)/g)) expect(names).toContain(id);
  return text;
}
const omissions = (target: Editor) => target.query({ type: 'exportSvgOmissions' });
/** The marked group of the only background blur in `text`. */
function backdrop(text: string): string {
  const start = text.indexOf('<g data-vector-studio="background-blur"');
  expect(start).toBeGreaterThan(-1);
  let depth = 0;
  for (const match of text.slice(start).matchAll(/<(\/?)g[ >]/g)) {
    depth += match[1] === '' ? 1 : -1;
    if (depth === 0) return text.slice(start, start + match.index + 4);
  }
  throw new Error('unbalanced');
}

describe('V72-A05 background blur in SVG', () => {
  it('draws what is below the glass again, blurred and masked by its bare content', () => {
    const target = editor();
    const board = frame(target, [0, 0, 200, 100]);
    rectangle(target, [0, 0, 100, 100], { parent: board });
    rectangle(target, [190, 0, 10, 10], { parent: board });
    const id = glass(target, [80, 40, 20, 20], { parent: board });
    ok(target, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
    ok(target, { type: 'setNodeProps', id, props: { opacity: 0.5 } });
    const text = svg(target);
    const copy = backdrop(text);
    expect(copy).toContain(' opacity="0.5"');
    // The second rectangle is out of the blur's reach: 80 + 20 + 3 × 4 < 190.
    expect(copy.match(/<use/g)).toHaveLength(1);
    expect(text).toContain('<feGaussianBlur stdDeviation="4"/>');
    expect(text).toMatch(/<filter [^>]*x="68" y="28" width="44" height="44"/);
    // The mask names the element inside the node's filtered group, not the group.
    const [, bare] = /<mask [^>]*><g filter="[^"]+"><g[^>]*><use href="#(n\d+)"/.exec(text)!;
    const own = text.slice(text.indexOf(copy) + copy.length);
    expect(own).toMatch(
      new RegExp(`^<g transform="[^"]+" opacity="0.5" filter="[^"]+"><path id="${bare}" d=`),
    );
    expect(omissions(target)).toEqual([]);
  });

  it('rebuilds the clips and transforms of the ancestors, whose rounding cancels', () => {
    const target = editor();
    const board = frame(target, [20_000, 0, 200, 200], { rotation: 0.3 });
    rectangle(target, [20_010, 60, 60, 60], { parent: board });
    const inner = frame(target, [20_040, 60, 100, 60], { parent: board });
    glass(target, [20_060, 80, 40, 20], { parent: inner });
    const text = svg(target);
    const copy = backdrop(text);
    const matrix = (value: string) => value.split(' ').map(Number);
    const all = [...copy.matchAll(/transform="matrix\(([^)]+)\)"/g)].map(([, value]) =>
      matrix(value!),
    );
    const undo = all[0]!;
    expect(undo).toHaveLength(6);
    // Undoing the parents as written gives the identity to 1e-6 at x = 20,000.
    const parents = [
      ...text.slice(text.indexOf('</defs>')).matchAll(/<g transform="matrix\(([^)]+)\)"/g),
    ]
      .slice(0, 2)
      .map(([, value]) => matrix(value!));
    const times = (m: number[], n: number[]) => [
      m[0]! * n[0]! + m[2]! * n[1]!,
      m[1]! * n[0]! + m[3]! * n[1]!,
      m[0]! * n[2]! + m[2]! * n[3]!,
      m[1]! * n[2]! + m[3]! * n[3]!,
      m[0]! * n[4]! + m[2]! * n[5]! + m[4]!,
      m[1]! * n[4]! + m[3]! * n[5]! + m[5]!,
    ];
    const whole = times(times(parents[0]!, parents[1]!), undo);
    const x = whole[0]! * 20_000 + whole[2]! * 100 + whole[4]!;
    const y = whole[1]! * 20_000 + whole[3]! * 100 + whole[5]!;
    expect(Math.abs(x - 20_000)).toBeLessThan(0.001);
    expect(Math.abs(y - 100)).toBeLessThan(0.001);
    expect(copy).toContain('clip-path="url(#c');
  });

  it('mirrors the backdrop past the edges and corners that the blur reaches', () => {
    const target = editor();
    const board = frame(target, [0, 0, 100, 100], { fill: RED });
    const id = glass(target, [0, 0, 30, 30], { parent: board });
    const copy = backdrop(svg(target));
    expect(copy.match(/<use/g)).toHaveLength(4);
    for (const mirror of ['-1 0 0 1 0 0', '1 0 0 -1 0 0', '-1 0 0 -1 0 0']) {
      expect(copy).toContain(`matrix(${mirror})`);
    }
    ok(target, {
      type: 'setFrames',
      frames: [{ id, frame: { x: 70, y: 40, width: 30, height: 20 } }],
    });
    expect(backdrop(svg(target))).toContain('matrix(-1 0 0 1 200 0)');
  });

  it('writes no copy without anything below, and drops a blur of 0', () => {
    const target = editor();
    const id = glass(target, [0, 0, 20, 20]);
    expect(svg(target)).not.toContain('background-blur');
    rectangle(target, [100, 0, 20, 20]);
    expect(svg(target)).not.toContain('background-blur');
    glass(target, [0, 0, 20, 20], {}, 0);
    expect(svg(target)).not.toContain('background-blur');
    expect(svg(target, [id])).not.toContain('background-blur');
    expect(omissions(target)).toEqual([]);
  });

  it('leaves out and lists the blurs over the limit (G3)', () => {
    const target = editor();
    for (let i = 0; i < 150; i += 1) rectangle(target, [0, 0, 100, 100]);
    // Each draws all of the ones below again: 150, 301, 603, … leaves.
    const all = Array.from({ length: 9 }, () => glass(target, [40, 40, 20, 20]));
    const text = svg(target);
    const left = omissions(target);
    expect(left.map(({ id }) => id)).toEqual(all.slice(7));
    expect(text.match(/data-vector-studio/g)).toHaveLength(7);
    expect(left.every(({ effect }) => effect === 'backgroundBlur')).toBe(true);
  });
});

describe('V72-A08 SVG import', () => {
  it('drops the copy of the backdrop and reports only that', () => {
    const target = editor();
    rectangle(target, [0, 0, 100, 100]);
    glass(target, [40, 40, 20, 20]);
    const result = svgToFragment(svg(target));
    expect(result.ok && result.skipped).toEqual(['background-blur']);
    const { nodes } = JSON.parse(
      result.ok ? result.fragment.slice(result.fragment.indexOf('{')) : '{}',
    ) as { nodes: object };
    expect(
      Object.values(nodes).filter((node) => (node as { type: string }).type !== 'group'),
    ).toHaveLength(2);
  });
});

/**
 * A canvas that records its calls: enough for a PDF whose pictures need no true pixels. Every
 * pixel it reads back is `pixel`.
 */
function stubCanvas(blobType?: string, pixel: readonly number[] = [0, 0, 0, 0]) {
  const calls: unknown[][] = [];
  vi.stubGlobal('createImageBitmap', () =>
    Promise.resolve({ width: 4, height: 2, close: () => undefined }),
  );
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
        const held: Record<string, unknown> = {
          filter: 'none',
          getImageData: (_x: number, _y: number, width: number, height: number) => ({
            width,
            height,
            data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => pixel[i % 4]!),
          }),
        };
        return new Proxy(held, {
          get: (of, name: string) =>
            of[name] ?? ((...args: unknown[]) => void calls.push([name, ...args])),
          set: (of, name: string, value) => {
            of[name] = value;
            calls.push([`set ${name}`, value]);
            return true;
          },
        });
      }
      convertToBlob(options: { type: string }) {
        calls.push(['encode', options]);
        return Promise.resolve(new Blob(['x'], { type: blobType ?? options.type }));
      }
    },
  );
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

/** The objects of a PDF by number, found through its cross-reference table, streams inflated. */
async function readPdf(blob: Blob): Promise<Map<number, string>> {
  const file = Buffer.from(await blob.arrayBuffer());
  const raw = file.toString('latin1');
  expect(raw.startsWith('%PDF-1.4\n')).toBe(true);
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(raw)![1]);
  const table = raw.slice(start);
  const count = Number(/^xref\n0 (\d+)\n0{10} 65535 f \n/.exec(table)![1]);
  expect(table).toContain(`/Size ${count} /Root 1 0 R`);
  const rows = table.split('\n').slice(3, 2 + count);
  const objects = new Map<number, string>();
  rows.forEach((row, index) => {
    expect(row).toMatch(/^\d{10} 00000 n $/);
    const at = Number(row.slice(0, 10));
    const head = `${index + 1} 0 obj\n`;
    expect(raw.slice(at, at + head.length)).toBe(head);
    const body = raw.slice(at + head.length);
    const stream = /^(<<.*>>)\nstream\n/.exec(body);
    if (stream === null) {
      objects.set(index + 1, body.slice(0, body.indexOf('\nendobj')));
      return;
    }
    const length = Number(/\/Length (\d+)/.exec(stream[1]!)![1]);
    const from = at + head.length + stream[0].length;
    expect(raw.slice(from + length, from + length + 17)).toBe('\nendstream\nendobj');
    if (stream[1]!.includes('/DCTDecode')) {
      objects.set(index + 1, stream[1]!);
      return;
    }
    const data = inflateSync(file.subarray(from, from + length)).toString('latin1');
    objects.set(index + 1, `${stream[1]}\n${data}`);
  });
  return objects;
}

describe('V72-A02 PDF', () => {
  const pdf = async (target: Editor, options = {}) => {
    stubCanvas();
    const blob = await exportPdf(target, options);
    expect(blob!.type).toBe('application/pdf');
    return [...(await readPdf(blob!)).values()];
  };
  const pageOf = (objects: string[]) => objects.filter((body) => body.includes('/Type /Page '));

  it('runs a dashed outline on over the dash at its start, which PDFium does not join (V-89)', async () => {
    const outline = async (
      dash: { pattern: number[]; phase: number } | null,
      {
        width = 4,
        points = [0, 0, 40, 0, 40, 20, 0, 20],
        align = undefined as 'inside' | undefined,
      } = {},
    ) => {
      const target = editor();
      const stroke = {
        color: RED,
        width,
        cap: 'butt',
        join: 'miter',
        miterLimit: 4,
        dash,
      } as const;
      ok(target, {
        type: 'createPath',
        verbs: ['move', ...Array<'line'>(points.length / 2 - 1).fill('line'), 'close'],
        points,
        fill: null,
        stroke: align === undefined ? stroke : { ...stroke, align },
      });
      const content = (await pdf(target)).join('\n');
      return / d\n([^S]*)\nS/.exec(content)?.[1] ?? / M\n([^S]*)\nS/.exec(content)![1]!;
    };
    const closed = '0 0 m\n40 0 l\n40 20 l\n0 20 l\nh';
    const over = (x: number) => `0 0 m\n40 0 l\n40 20 l\n0 20 l\n0 0 l\n${x} 0 l`;
    expect(await outline(null)).toBe(closed);
    // No further than the stroke is wide, nor than the dash goes on.
    expect(await outline({ pattern: [8, 5], phase: 0 })).toBe(over(4));
    expect(await outline({ pattern: [8, 5], phase: 5 })).toBe(over(3));
    expect(await outline({ pattern: [8, 5], phase: -10 })).toBe(over(4));
    expect(await outline({ pattern: [8, 5], phase: 0 }, { align: 'inside' })).toBe(over(4));
    // An odd list swaps dashes and gaps in its second round.
    expect(await outline({ pattern: [8, 5, 3], phase: 22 })).toBe(closed);
    expect(await outline({ pattern: [8, 5, 3], phase: 25 })).toBe(over(4));
    // In a gap at the start, at a dash's end, and with a dash of no length.
    expect(await outline({ pattern: [8, 5], phase: 10 })).toBe(closed);
    expect(await outline({ pattern: [8, 5], phase: 8 })).toBe(closed);
    expect(await outline({ pattern: [0, 5], phase: 0 })).toBe(closed);
    // Not past the first segment, and past one of no length.
    const short = [0, 0, 0, 0, 2, 0, 40, 20];
    expect(await outline({ pattern: [8, 5], phase: 0 }, { points: short })).toBe(
      '0 0 m\n0 0 l\n2 0 l\n40 20 l\n0 0 l\n2 0 l',
    );
  });

  it('runs on along the first curve and leaves open subpaths as they are (V-89)', async () => {
    const target = editor();
    const stroke = {
      color: RED,
      width: 3,
      cap: 'butt',
      join: 'miter',
      miterLimit: 4,
      dash: { pattern: [8, 5], phase: 0 },
    } as const;
    ok(target, {
      type: 'createPath',
      verbs: ['move', 'cubic', 'line', 'close', 'move', 'line', 'line'],
      points: [0, 0, 10, 0, 20, 0, 30, 0, 0, 30, 50, 0, 60, 0, 60, 30],
      fill: null,
      stroke,
    });
    const content = (await pdf(target)).join('\n');
    // A tenth of the curve, which its control polygon bounds at the stroke's width of 3.
    expect(content).toContain(
      '0 0 m\n10 0 20 0 30 0 c\n0 30 l\n0 0 l\n1 0 2 0 3 0 c\n50 0 m\n60 0 l\n60 30 l\nS',
    );
  });

  it('writes shapes, strokes, clips and groups as operators', async () => {
    const target = editor();
    const board = frame(target, [10, 20, 100, 50]);
    const id = rectangle(target, [20, 30, 40, 20], {
      parent: board,
      fill: HALF,
      stroke: {
        color: RED,
        width: 3,
        cap: 'round',
        join: 'bevel',
        miterLimit: 4,
        dash: { pattern: [5, 2], phase: 3 },
      },
    });
    let objects = await pdf(target);
    const content = objects.find((body) => body.includes(' re W n'))!;
    expect(content).toContain('1 0 0 -1 -10 70 cm');
    expect(content).toContain('0 0 100 50 re W n');
    expect(content).toContain('1 0 0 1 10 10 cm');
    expect(content).toContain('0 0 1 rg\n0 0 m\n40 0 l\n40 20 l\n0 20 l\nh\nf\nQ');
    expect(content).toContain('3 w 1 J 2 j 4 M\n[5 2] 3 d\n0 0 m');
    expect(content.match(/^q$/gm)!.length).toBe(content.match(/^Q$/gm)!.length);
    expect(objects.join('\n')).toContain('<< /ca 0.5 /CA 0.5 >>');
    expect(pageOf(objects)).toHaveLength(1);
    expect(pageOf(objects)[0]).toContain('/MediaBox [0 0 100 50]');
    expect(pageOf(objects)[0]).toContain('/Group << /S /Transparency /CS /DeviceRGB /I true >>');

    ok(target, {
      type: 'setNodeProps',
      id,
      props: { opacity: 0.25, blendMode: 'colorDodge' },
    });
    objects = await pdf(target);
    expect(objects.join('\n')).toContain('/ca 0.25 /CA 0.25 /BM /ColorDodge');
    const form = objects.find((body) => body.includes('/Subtype /Form'))!;
    expect(form).toContain('/S /Transparency');
    expect(form).toContain('0 0 1 rg');
  });

  it('clips an inside stroke to the shape and masks the shape out of an outside one (V-71)', async () => {
    const target = editor();
    const line = { color: RED, width: 3, cap: 'butt', join: 'miter', miterLimit: 4, dash: null };
    const id = rectangle(target, [0, 0, 40, 20], { stroke: { ...line, align: 'inside' } });
    const shape = '0 0 m\n40 0 l\n40 20 l\n0 20 l\nh';
    const content = (objects: string[]) => objects.find((body) => body.includes(' cm\n'))!;
    let objects = await pdf(target);
    expect(content(objects)).toContain(`q\n${shape}\nW n\nq\n1 0 0 RG\n6 w 0 J 0 j 4 M`);
    expect(objects.join('\n')).not.toContain('/SMask');

    ok(target, { type: 'setStyle', ids: [id], style: { stroke: { align: 'outside' } } });
    objects = await pdf(target);
    expect(content(objects)).not.toContain('6 w');
    expect(objects.some((body) => body.includes('6 w 0 J 0 j 4 M'))).toBe(true);
    const mask = objects.find((body) => body.includes('/CS /DeviceGray'))!;
    // Past the mitres, 4 half-widths of the doubled stroke, by 1.
    expect(mask).toContain(`1 g\n-13 -13 66 46 re f\n0 g\n${shape}\nf`);
    expect(objects.join('\n')).toContain('/S /Luminosity');
  });

  it('takes a gradient to the space of its stream, and masks one with alpha', async () => {
    const target = editor();
    const id = rectangle(target, [30, 40, 100, 50]);
    const fill = (alpha: number) =>
      ok(target, {
        type: 'setStyle',
        ids: [id],
        style: {
          fill: {
            kind: 'linear',
            transform: [1, 0, 0, 1, 0, 0],
            stops: [
              { offset: 0, color: RED },
              { offset: 1, color: { ...HALF, a: alpha } },
            ],
            spread: 'pad',
          },
        },
      });
    fill(1);
    const plain = (await pdf(target)).join('\n');
    expect(plain).toContain('/PatternType 2 /Matrix [100 0 0 -50 0 50]');
    expect(plain).toContain('/ShadingType 2 /ColorSpace /DeviceRGB');
    expect(plain).not.toContain('/SMask');
    fill(0);
    // In a group the pattern is relative to the group, not to the page.
    ok(target, { type: 'setNodeProps', id, props: { opacity: 0.5 } });
    const masked = (await pdf(target)).join('\n');
    expect(masked).toContain('/PatternType 2 /Matrix [100 0 0 50 0 0]');
    expect(masked).toMatch(/\/SMask << \/Type \/Mask \/S \/Luminosity \/G \d+ 0 R >>/);
    expect(masked).toContain('/ColorSpace /DeviceGray');
  });

  it('writes a radial shading, even-odd fills and a mask as operators', async () => {
    const target = editor();
    const round = rectangle(target, [0, 0, 100, 50]);
    ok(target, {
      type: 'setStyle',
      ids: [round],
      style: {
        fill: {
          kind: 'radial',
          transform: [0.5, 0, 0, 0.5, 0.5, 0.5],
          stops: [
            { offset: 0, color: RED },
            { offset: 1, color: { ...HALF, a: 1 } },
          ],
          spread: 'pad',
        },
      },
    });
    const triangle = (x: number) =>
      ok(target, {
        type: 'createPath',
        verbs: ['move', 'line', 'line', 'close'],
        points: [x, 100, x + 50, 100, x, 150],
        fill: RED,
        fillRule: 'evenodd',
      });
    triangle(0);
    const source = triangle(100);
    const covered = rectangle(target, [100, 100, 40, 40], { fill: HALF });
    ok(target, { type: 'groupNodes', ids: [source, covered], kind: 'maskGroup' });
    const all = (await pdf(target)).join('\n');
    expect(all).toContain('/ShadingType 3 /ColorSpace /DeviceRGB /Coords [0 0 0 0 0 1]');
    expect(all).toContain('/Extend [true true]');
    expect(all).toMatch(/h\nf\*\nQ/);
    // The mask's path clips and is not painted: one fill of the triangles only.
    expect(all).toMatch(/h\nW\* n\n/);
    expect(all.match(/^f\*$/gm)).toHaveLength(1);
  });

  it('writes a PNG with a soft mask, and a JPEG as JPEG data', async () => {
    const target = editor();
    const image = (x: number, mimeType: 'image/png' | 'image/jpeg', bytes: readonly number[]) => {
      const data = Buffer.from(bytes);
      const key = createHash('sha256').update(data).digest('hex');
      const id = rectangle(target, [x, 0, 40, 20]);
      const asset = { key, mimeType, width: 4, height: 2, data: data.toString('base64') };
      ok(target, { type: 'setImageFill', ids: [id], asset, scaleMode: 'stretch' });
    };
    // Headers of 4 x 2 pixels; the stub decodes them.
    image(0, 'image/png', [
      ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52],
      ...[0, 0, 0, 4, 0, 0, 0, 2, 8, 6, 0, 0, 0, 0, 0, 0, 0],
    ]);
    image(100, 'image/jpeg', [
      ...[0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 2, 0, 4, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0],
      ...[0xff, 0xda, 0, 12, 3, 1, 0, 2, 0, 3, 0, 0, 63, 0, 0xff, 0xd9],
    ]);
    stubCanvas(undefined, [9, 8, 7, 128]);
    const objects = await readPdf((await exportPdf(target))!);
    const images = [...objects].filter(([, body]) => body.includes('/Subtype /Image'));
    expect(images).toHaveLength(3);
    const color = images.find(([, body]) => body.includes('/SMask'))![1];
    expect(color).toContain('/Width 4 /Height 2 /ColorSpace /DeviceRGB');
    expect(color.slice(color.indexOf('\n') + 1)).toBe('\x09\x08\x07'.repeat(8));
    const mask = objects.get(Number(/\/SMask (\d+) 0 R/.exec(color)![1]))!;
    expect(mask).toContain('/ColorSpace /DeviceGray');
    expect(mask.slice(mask.indexOf('\n') + 1)).toBe('\x80'.repeat(8));
    expect(images.filter(([, body]) => body.includes('/Filter /DCTDecode'))).toHaveLength(1);
    const content = [...objects.values()].find((body) => body.includes('W n\n'))!;
    expect(content).toContain('h\nW n\n40 0 0 20 0 0 cm\n1 0 0 -1 0 1 cm /');
  });

  it('draws glass, shadows and content in order, the content apart from the shadow', async () => {
    const target = editor();
    rectangle(target, [0, 0, 200, 100]);
    const card = frame(target, [50, 20, 60, 40]);
    rectangle(target, [60, 30, 20, 20], { parent: card, fill: HALF });
    for (const kind of ['innerShadow', 'dropShadow', 'backgroundBlur'] as const) {
      ok(target, { type: 'addEffect', ids: [card], kind });
    }
    stubCanvas(undefined, [9, 8, 7, 128]);
    const objects = await readPdf((await exportPdf(target))!);
    const names = new Map(
      [...objects.values()]
        .flatMap((body) => [...body.matchAll(/\/(R\d+) (\d+) 0 R/g)])
        .map(([, name, id]) => [name!, Number(id)]),
    );
    const drawn = (body: string) =>
      [...body.matchAll(/\/(R\d+) Do/g)].map(([, name]) => {
        const value = objects.get(names.get(name!)!)!;
        return { value, kind: value.includes('/Subtype /Form') ? 'group' : 'picture' };
      });
    const kinds = (body: string) => drawn(body).map(({ kind }) => kind);
    const page = [...objects.values()].find((body) => body.includes('1 0 0 rg'))!;
    // The blurred backdrop, then the card's group: drop shadow, content, inner shadow.
    expect(kinds(page)).toEqual(['picture', 'group']);
    const group = drawn(page)[1]!.value;
    expect(kinds(group)).toEqual(['picture', 'group', 'picture']);
    expect(drawn(group)[1]!.value).toContain('0 0 1 rg');
  });

  it('paints a backdrop over what its own and overlapping earlier glasses read', async () => {
    const target = editor();
    rectangle(target, [0, 0, 1000, 200]);
    // σ 4 reads 12 + 2 units on each side, and pictures have 4 pixels per unit.
    glass(target, [100, 80, 20, 20]);
    glass(target, [500, 80, 20, 20]);
    glass(target, [530, 80, 20, 20]);
    const sizes: string[] = [];
    stubCanvas();
    const Canvas = globalThis.OffscreenCanvas;
    vi.stubGlobal(
      'OffscreenCanvas',
      class extends Canvas {
        constructor(width: number, height: number) {
          super(width, height);
          sizes.push(`${width / 4} ${height / 4}`);
        }
      },
    );
    await exportPdf(target);
    expect(sizes).toContain('48 48');
    // The third reads the second from x = 516, which reads from x = 502 on.
    expect(sizes).toContain('62 48');
    expect(Math.max(...sizes.map((size) => Number(size.split(' ')[0])))).toBeLessThan(100);
  });

  it('writes a page per entry, scales a huge one, and handles the empty cases', async () => {
    const target = editor();
    const small = rectangle(target, [0, 0, 30, 20]);
    const huge = rectangle(target, [0, 100, 28_800, 100]);
    const objects = await pdf(target, { pages: [[huge], ['gone'], [small]] });
    expect(pageOf(objects).map((body) => /MediaBox (\[[^\]]+\])/.exec(body)![1])).toEqual([
      '[0 0 14400 50]',
      '[0 0 30 20]',
    ]);
    expect(objects[1]).toContain('/Count 2');
    await expect(exportPdf(target, { pages: [['gone']] })).resolves.toBeNull();
    await expect(exportPdf(editor())).resolves.toBeNull();
    await expect(exportPdf(target, { ids: [small], pages: [] })).rejects.toThrow(TypeError);
  });

  it('names the page of an error', async () => {
    const target = editor();
    const fine = rectangle(target, [0, 0, 30, 20]);
    const board = frame(target, [0, 0, 1000, 1000]);
    const id = rectangle(target, [-9000, -9000, 19_000, 19_000], { parent: board });
    // Together they reach 6,000 px past the picture's 4,000 px, on each side of each axis.
    for (const [index, kind] of (['layerBlur', 'dropShadow'] as const).entries()) {
      ok(target, { type: 'addEffect', ids: [id], kind });
      ok(target, { type: 'setEffect', ids: [id], index, patch: { radius: 1000 } });
    }
    stubCanvas();
    const failed = exportPdf(target, { pages: [[fine], [board]] });
    await expect(failed).rejects.toMatchObject({ name: 'RangeError', page: 1 });
  });

  it('writes numbers without exponents', () => {
    expect([1e-7, -0.000001, 1.5, 100, -2.25, 1e6].map((value) => pdfNumber(value))).toEqual([
      '0',
      '0',
      '1.5',
      '100',
      '-2.25',
      '1000000',
    ]);
    expect(pdfMatrix([1e-7, 0, 0, 1, 0.1234567, 0])).toBe('0.0000001 0 0 1 0.12346 0');
  });

  it('writes stops as intervals, none of them empty', () => {
    const gray = ({ r }: { r: number }) => String(r);
    const at = (offset: number, r: number) => ({ offset, color: { r, g: 0, b: 0, a: 1 } });
    expect(stopFunction([at(0, 0), at(1, 1)], gray)).toBe(
      '<< /FunctionType 2 /Domain [0 1] /C0 [0] /C1 [1] /N 1 >>',
    );
    const text = stopFunction([at(0.2, 0), at(0.5, 1), at(0.5, 2), at(1, 3)], gray);
    expect(text).toContain('/Bounds [0.2 0.5]');
    expect([...text.matchAll(/C0 \[(\d)\] \/C1 \[(\d)\]/g)].map(([, a, b]) => `${a}${b}`)).toEqual([
      '00',
      '01',
      '23',
    ]);
    expect(stopFunction([at(0.4, 5)], gray).match(/C0 \[5\] \/C1 \[5\]/g)).toHaveLength(2);
  });

  it('gives transparent pixels the colour of the nearest painted ones', () => {
    const [o, a, b] = [
      [0, 0, 0, 0],
      [9, 0, 0, 255],
      [0, 7, 0, 128],
    ];
    const pixels = new Uint8ClampedArray([o, o, o, o, o, a, o, b, o, o, o, o].flat());
    spreadColor(pixels, 4, 3);
    const colors = Array.from({ length: 12 }, (_, i) =>
      pixels[i * 4] === 9 ? 'a' : pixels[i * 4 + 1] === 7 ? 'b' : '-',
    );
    expect(colors.join('')).toBe('aaabaaabaaab');
    expect(pixels[3]).toBe(0);
  });
});

describe('V72-A01 JPEG', () => {
  it('puts white under the image and encodes at the quality', async () => {
    const target = editor();
    rectangle(target, [0, 0, 30, 20]);
    const calls = stubCanvas();
    await expect(exportJpeg(target, { scale: 2, quality: 0.5 })).resolves.toMatchObject({
      type: 'image/jpeg',
    });
    const at = calls.findIndex(
      ([name, value]) => name === 'set globalCompositeOperation' && value === 'destination-over',
    );
    expect(calls.slice(at + 1, at + 3)).toEqual([
      ['set fillStyle', '#fff'],
      ['fillRect', 0, 0, 60, 40],
    ]);
    expect(calls.at(-1)).toEqual(['encode', { type: 'image/jpeg', quality: 0.5 }]);
    await exportJpeg(target);
    expect(calls.at(-1)).toEqual(['encode', { type: 'image/jpeg', quality: 0.92 }]);
  });

  it('rejects a bad quality, scale and a browser without JPEG; null for nothing', async () => {
    const target = editor();
    stubCanvas('image/png');
    await expect(exportJpeg(target)).resolves.toBeNull();
    rectangle(target, [0, 0, 30, 20]);
    for (const quality of [0, 1.1, NaN]) {
      await expect(exportJpeg(target, { quality })).rejects.toBeInstanceOf(RangeError);
    }
    await expect(exportJpeg(target, { scale: 17 })).rejects.toBeInstanceOf(RangeError);
    await expect(exportJpeg(target)).rejects.toThrow('cannot write image/jpeg');
  });
});

describe('V72-A04, A07 batch', () => {
  it('orders targets by rows', () => {
    const at = (name: string, x: number, y: number, height = 100) => ({
      name,
      bounds: { x, y, width: 50, height },
    });
    const items = [
      at('d', 0, 200),
      at('b', 100, 0),
      at('c', 200, 49),
      at('a', 0, 10),
      at('e', 90, 250),
    ];
    expect(readingOrder(items).map(({ name }) => name)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(readingOrder([])).toEqual([]);
    const children: Record<string, string[]> = { a: ['b', 'c'], c: ['d'] };
    expect(paintOrder(['a', 'e'], (id) => children[id] ?? [], ['e', 'd', 'b', 'x', 'a'])).toEqual([
      'a',
      'b',
      'd',
      'e',
    ]);
  });

  it('names files, without repeating a name', () => {
    expect(exportFileName('A', 'jpg', 2)).toBe('A@2x.jpg');
    expect(exportFileName('A', 'jpg', 1)).toBe('A.jpg');
    expect(exportFileName('A', 'pdf', 3)).toBe('A.pdf');
    expect(batchFileNames(['Home', 'home', 'Home 2', 'a/b', 'Home'], 'png', 2)).toEqual([
      'Home@2x.png',
      'home 2@2x.png',
      'Home 2 2@2x.png',
      'a_b@2x.png',
      'Home 3@2x.png',
    ]);
    const long = batchFileNames(['x'.repeat(120), 'x'.repeat(120)], 'svg', 1);
    expect(long).toEqual([`${'x'.repeat(100)}.svg`, `${'x'.repeat(98)} 2.svg`]);
    // A character of two units is not cut in half.
    expect(exportFileName(`${'x'.repeat(99)}😀`, 'svg', 1)).toBe(`${'x'.repeat(99)}.svg`);
    expect(
      batchFileNames(
        ['x', 'x'].map((x) => `${x.repeat(97)}😀yz`),
        'svg',
        1,
      )[1],
    ).toBe(`${'x'.repeat(97)} 2.svg`);
    // Composed and decomposed é.
    expect(batchFileNames(['caf\u00e9', 'cafe\u0301'], 'svg', 1)[1]).toBe('cafe\u0301 2.svg');
    expect(batchName([], 'Page 1', 'png')).toBe('Page 1.zip');
    expect(batchName(['a', 'b'], 'Page 1', 'svg')).toBe('export.zip');
    expect(batchName([], 'Page 1', 'pdf')).toBe('Page 1.pdf');
  });

  it('labels and messages', () => {
    expect([separateLabel([]), separateLabel(['a', 'b'])]).toEqual([
      'Each artboard separately',
      'Each layer separately',
    ]);
    expect(batchButtonLabel([], 3)).toBe('Export 3 artboards');
    expect(batchButtonLabel(['a', 'b'], 2)).toBe('Export 2 layers');
    const large = new RangeError('x');
    expect(exportErrorText(large, 'jpg', 4)).toBe('Image too large at 4x');
    expect(exportErrorText(large, 'pdf', 4, 'Home')).toBe('Too large for a PDF: Home');
    expect(exportErrorText(new Error('no'), 'svg', 1, 'Home')).toBe('Export failed: no: Home');
  });

  it('writes a ZIP that reads back', async () => {
    const files = [
      { name: '홈.png', blob: new Blob(['123456789']) },
      { name: 'empty.svg', blob: new Blob([]) },
    ];
    const zip = await writeZip(files, new Date(2026, 11, 24, 10, 30, 8));
    expect(zip.type).toBe('application/zip');
    const bytes = Buffer.from(await zip.arrayBuffer());
    expect(readZip(bytes).map(({ name, data }) => [name, data.toString()])).toEqual([
      ['홈.png', '123456789'],
      ['empty.svg', ''],
    ]);
    // 10:30:08 on 2026-12-24.
    expect(bytes.readUInt16LE(10)).toBe((10 << 11) | (30 << 5) | 4);
    expect(bytes.readUInt16LE(12)).toBe((46 << 9) | (12 << 5) | 24);
  });

  it('refuses what a ZIP cannot hold', async () => {
    const huge = { name: 'a', blob: { size: 2 ** 32 } as Blob };
    await expect(writeZip([huge], new Date())).rejects.toBeInstanceOf(RangeError);
    const many = Array.from({ length: 65_536 }, () => ({ name: 'a', blob: new Blob([]) }));
    await expect(writeZip(many, new Date())).rejects.toBeInstanceOf(RangeError);
  });
});
