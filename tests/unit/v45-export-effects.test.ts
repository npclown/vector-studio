import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type ExportNode,
  type ExportScene,
  type Stroke,
} from '../../packages/editor-core/src/index.js';
import { deviceEffects, effectRect } from '../../packages/react/src/export-effects.js';
import { exportPng } from '../../packages/react/src/export-image.js';
import { svgOmissionNote } from '../../packages/ui/src/export-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { parseSvg } from '../support/svg-parse.js';

// V-45 contract (docs/plans/viz-v45-export-effects-contract.md): V45-A01, A02, and the unit parts
// of A06 and A07. The pixels are in tests/v30-export/v45-effects.spec.ts.

const RED = { r: 1, g: 0, b: 0, a: 1 } as const;
const SHADE = { r: 0, g: 0, b: 1, a: 0.5 } as const;
type Kind = 'dropShadow' | 'innerShadow' | 'layerBlur' | 'backgroundBlur';

function editor(withText = false): Editor {
  return createEditor({
    ids: createCounterIdSource('n'),
    ...(withText ? { textLayout: createFakeTextLayout() } : {}),
  });
}

function ok(target: Editor, command: Command): string {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids[0]!;
}

function rectangle(
  target: Editor,
  [x, y, width, height]: readonly [number, number, number, number],
  extra: { parent?: string; rotation?: number; stroke?: Stroke } = {},
): string {
  return ok(target, {
    type: 'createRectangle',
    frame: { x, y, width, height },
    fill: RED,
    ...extra,
  });
}

function effect(target: Editor, id: string, kind: Kind, patch: object = {}): void {
  ok(target, { type: 'addEffect', ids: [id], kind });
  if (Object.keys(patch).length === 0) return;
  const node = target.query({ type: 'node', id })!;
  const index = node.effects.length - 1;
  ok(target, { type: 'setEffect', ids: [id], index, patch });
}

const props = (target: Editor, id: string, value: object) =>
  ok(target, { type: 'setNodeProps', id, props: value });
const group = (target: Editor, ids: string[]) =>
  ok(target, { type: 'groupNodes', ids, kind: 'group' });

function scene(target: Editor, ids?: readonly string[]): ExportScene {
  const value = target.query(
    ids === undefined ? { type: 'exportScene' } : { type: 'exportScene', ids },
  );
  expect(value).not.toBeNull();
  return value!;
}

function node(target: Editor, id: string, ids?: readonly string[]): ExportNode {
  return scene(target, ids).nodes.get(id)!;
}

function svg(target: Editor): string {
  const text = target.query({ type: 'exportSvg' })!;
  parseSvg(text);
  return text;
}
const omissions = (target: Editor, ids?: readonly string[]) =>
  target.query(
    ids === undefined ? { type: 'exportSvgOmissions' } : { type: 'exportSvgOmissions', ids },
  );

describe('V45-A01 export scene', () => {
  it('carries visible effects in order, whatever the host projects', () => {
    const target = editor();
    const plain = rectangle(target, [0, 0, 10, 10]);
    const id = rectangle(target, [20, 20, 40, 30]);
    effect(target, id, 'innerShadow', { radius: 6, offsetX: 1, offsetY: 2, color: SHADE });
    effect(target, id, 'dropShadow', { radius: 8, visible: false });
    effect(target, id, 'layerBlur', { radius: 4 });
    expect(node(target, id).effects).toEqual([
      { kind: 'innerShadow', color: SHADE, offsetX: 1, offsetY: 2, sigma: 3 },
      { kind: 'layerBlur', sigma: 2 },
    ]);
    expect(node(target, id).contentBounds).toEqual({ x: 0, y: 0, width: 40, height: 30 });
    expect(node(target, plain)).not.toHaveProperty('effects');
    expect(node(target, plain)).not.toHaveProperty('contentBounds');
  });

  it("puts an inherited effect on the instance's outer container", () => {
    const target = editor();
    const inside = rectangle(target, [0, 0, 30, 20]);
    const symbol = ok(target, { type: 'createSymbol', ids: [inside] });
    const source = target.query({ type: 'document' }).nodes[symbol]!;
    const instance =
      source.type === 'instance' ? symbol : ok(target, { type: 'createInstance', symbol });
    const placed = target.query({ type: 'node', id: instance })!;
    const symbolId = placed.type === 'instance' ? placed.symbol : symbol;
    const definition = target.query({ type: 'document' }).nodes[symbolId]!;
    expect(definition.type).toBe('symbol');
    ok(target, { type: 'setActivePage', id: pageOf(target, symbolId) });
    effect(target, symbolId, 'dropShadow', { radius: 8 });
    ok(target, { type: 'setActivePage', id: pageOf(target, instance) });
    const root = node(target, instance, [instance]);
    expect(root.kind).toBe('container');
    expect(root.effects?.map(({ kind }) => kind)).toEqual(['dropShadow']);
  });

  it("puts a frame's effect on its outer container", () => {
    const target = editor();
    const frame = ok(target, {
      type: 'createFrame',
      frame: { x: 0, y: 0, width: 50, height: 50 },
      fill: RED,
    });
    effect(target, frame, 'dropShadow');
    const { nodes } = scene(target);
    expect([...nodes].filter(([, each]) => each.effects !== undefined).map(([id]) => id)).toEqual([
      frame,
    ]);
    expect(nodes.get(frame)).toMatchObject({ kind: 'container', clip: null });
  });

  it('bounds the content by strokes, nested effects and clips', () => {
    const target = editor();
    const stroke: Stroke = {
      color: RED,
      width: 4,
      cap: 'butt',
      join: 'round',
      miterLimit: 4,
      dash: null,
    };
    const a = rectangle(target, [10, 10, 20, 20], { stroke });
    const b = rectangle(target, [50, 10, 20, 20]);
    effect(target, b, 'dropShadow', { radius: 4, offsetX: 0, offsetY: 10 });
    const both = group(target, [a, b]);
    effect(target, both, 'layerBlur', { radius: 2 });
    // a: 8 to 32; b grown by 3 × 2 + 10 on every side: 34 to 86, and -6 to 46 in y.
    expect(node(target, both).contentBounds).toEqual({ x: -2, y: -16, width: 78, height: 52 });

    const frame = ok(target, {
      type: 'createFrame',
      frame: { x: 200, y: 0, width: 50, height: 50 },
      fill: null,
      stroke: null,
    });
    rectangle(target, [230, 30, 100, 10], { parent: frame });
    effect(target, frame, 'dropShadow');
    expect(node(target, frame).contentBounds).toEqual({ x: 30, y: 30, width: 20, height: 10 });
  });

  it('bounds text by its pen range and gives an empty box to nothing', () => {
    const target = editor(true);
    const text = ok(target, {
      type: 'createText',
      frame: { x: 0, y: 0, width: 100, height: 20 },
      runs: [{ text: 'ab', family: 'Noto Sans KR', size: 16, color: RED }],
    });
    effect(target, text, 'dropShadow');
    const { x, y, width, height } = node(target, text).contentBounds!;
    expect(x).toBeLessThanOrEqual(-16);
    expect(y).toBeLessThanOrEqual(-16);
    expect(width).toBeGreaterThan(32);
    expect(height).toBe(64);

    const child = rectangle(target, [200, 0, 10, 10]);
    const empty = group(target, [child]);
    effect(target, empty, 'dropShadow');
    props(target, child, { opacity: 0 });
    expect(node(target, empty).contentBounds).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(target.query({ type: 'exportSvg', ids: [empty] })).not.toContain('<path');
  });

  it('holds the underline of a styled run (V-49) in the content box and the filtered group', () => {
    const target = editor(true);
    const run = {
      family: 'Noto Sans KR',
      size: 16,
      color: RED,
      weight: 700 as const,
      underline: true,
    };
    const text = ok(target, {
      type: 'createText',
      frame: { x: 0, y: 0, width: 100, height: 20 },
      runs: [{ text: 'abc', ...run }],
    });
    effect(target, text, 'dropShadow');
    const value = node(target, text);
    const [drawn] = value.kind === 'text' ? value.runs : [];
    const bar = drawn!.underline!;
    const box = value.contentBounds!;
    expect(box.x).toBeLessThanOrEqual(bar.x);
    expect(box.x + box.width).toBeGreaterThanOrEqual(bar.x + bar.width);
    expect(svg(target)).toMatch(
      /<g[^>]* filter="[^"]+"[^>]*><path[^>]*><g [^>]*><rect [^>]*><text /,
    );
  });

  it('leaves a background blur out inside a layer of the export only', () => {
    const layers: ((target: Editor, id: string) => void)[] = [
      (target, id) => void props(target, id, { opacity: 0.5 }),
      (target, id) => effect(target, id, 'dropShadow'),
      (target, id) => void props(target, id, { blendMode: 'normal' }),
    ];
    for (const layer of layers) {
      const target = editor();
      const glass = rectangle(target, [0, 0, 20, 20]);
      effect(target, glass, 'backgroundBlur', { radius: 8 });
      const parent = group(target, [glass, rectangle(target, [30, 0, 20, 20])]);
      expect(node(target, glass).effects).toHaveLength(1);
      layer(target, parent);
      // Still an effect root, so still a layer.
      expect(node(target, glass).effects).toEqual([]);
      expect(node(target, glass, [glass]).effects).toEqual([{ kind: 'backgroundBlur', sigma: 4 }]);
    }
  });
});

function pageOf(target: Editor, id: string): string {
  const { nodes, pages } = target.query({ type: 'document' });
  let at = id;
  while (Object.hasOwn(nodes, at)) at = nodes[at]!.parent;
  return pages.find((page) => page.id === at)!.id;
}

describe('V45-A02 SVG', () => {
  it('writes the shadows, the merge and the layer blur in a region that holds them', () => {
    const target = editor();
    const id = rectangle(target, [20, 20, 40, 30]);
    effect(target, id, 'dropShadow', { radius: 8, offsetX: 3, offsetY: -4, color: SHADE });
    effect(target, id, 'innerShadow', { radius: 6, offsetX: 0, offsetY: 12, color: SHADE });
    effect(target, id, 'layerBlur', { radius: 2 });
    props(target, id, { opacity: 0.5, blendMode: 'multiply' });
    const text = svg(target);
    // Reach: 3 × 1 + max(12 + 4, 9 + 12) + 1 = 25.
    expect(text).toContain(
      '<filter id="f1" filterUnits="userSpaceOnUse" x="-25" y="-25" width="90" height="80" color-interpolation-filters="sRGB">' +
        '<feGaussianBlur in="SourceAlpha" stdDeviation="4" result="r1"/>' +
        '<feOffset in="r1" dx="3" dy="-4" result="r2"/>' +
        '<feColorMatrix in="r2" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0.5 0" result="r3"/>' +
        '<feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="r4"/>' +
        '<feGaussianBlur in="r4" stdDeviation="3" result="r5"/>' +
        '<feOffset in="r5" dx="0" dy="12" result="r6"/>' +
        '<feComposite in="r4" in2="r6" operator="out" result="r7"/>' +
        '<feColorMatrix in="r7" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0.5 0" result="r8"/>' +
        '<feMerge result="m"><feMergeNode in="r3"/><feMergeNode in="SourceGraphic"/><feMergeNode in="r8"/></feMerge>' +
        '<feGaussianBlur in="m" stdDeviation="1" result="r9"/></filter>',
    );
    expect(text).toContain(
      '<path transform="matrix(1 0 0 1 20 20)" opacity="0.5" style="mix-blend-mode: multiply" filter="url(#f1)" d=',
    );
  });

  it('writes no blur at σ 0 and no offset at 0', () => {
    const target = editor();
    const id = rectangle(target, [0, 0, 40, 30]);
    effect(target, id, 'dropShadow', { radius: 0, offsetX: 0, offsetY: 0 });
    expect(svg(target)).not.toMatch(/feGaussianBlur|feOffset/);
    expect(svg(target)).toContain('<feColorMatrix in="SourceAlpha"');
    const blurred = editor();
    effect(blurred, rectangle(blurred, [0, 0, 40, 30]), 'layerBlur', { radius: 0 });
    expect(svg(blurred)).not.toContain('filter');
  });

  it('puts the clip of a mask group inside its filter, and isolates a root without one', () => {
    const target = editor();
    const source = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 20, 0, 10, 20],
      fill: RED,
    });
    const content = rectangle(target, [0, 0, 40, 40]);
    const mask = ok(target, { type: 'groupNodes', ids: [source, content], kind: 'maskGroup' });
    effect(target, mask, 'dropShadow');
    expect(svg(target)).toMatch(/<g[^>]* filter="url\(#f\d+\)"><g clip-path="url\(#c\d+\)">/);
    const ids = [...svg(target).matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    expect(new Set(ids).size).toBe(ids.length);

    const glass = editor();
    const child = rectangle(glass, [0, 0, 10, 10]);
    props(glass, child, { blendMode: 'multiply' });
    const root = group(glass, [child]);
    expect(svg(glass)).not.toContain('isolation');
    effect(glass, root, 'backgroundBlur');
    expect(svg(glass)).toContain('style="isolation: isolate"');
    expect(svg(glass)).not.toContain('filter');
  });

  it('anchors a filtered node outside the image in it (G4)', () => {
    const target = editor();
    const frame = ok(target, {
      type: 'createFrame',
      frame: { x: 0, y: 0, width: 100, height: 60 },
      fill: null,
      stroke: null,
    });
    const id = rectangle(target, [120, 10, 20, 20], { parent: frame });
    effect(target, id, 'dropShadow', { radius: 2, offsetX: -40, offsetY: 0 });
    expect(svg(target)).toContain(
      ' filter="url(#f2)"><path d="M-70 20h1v1h-1z" fill="none"/><path d=',
    );
    ok(target, {
      type: 'setFrames',
      frames: [{ id, frame: { x: 90, y: 10, width: 20, height: 20 } }],
    });
    // A box that crosses the edge may hold ink that does not.
    expect(svg(target)).toContain('h1v1h-1z');
    ok(target, {
      type: 'setFrames',
      frames: [{ id, frame: { x: 80, y: 10, width: 20, height: 20 } }],
    });
    expect(svg(target)).not.toContain('h1v1h-1z');
  });

  it('lists the background blurs an SVG leaves out (G3)', () => {
    const target = editor();
    expect(omissions(target)).toEqual([]);
    const glass = rectangle(target, [0, 0, 20, 20]);
    effect(target, glass, 'backgroundBlur', { radius: 8 });
    // Nothing below it: the PNG looks the same.
    expect(omissions(target)).toEqual([]);
    const front = rectangle(target, [0, 0, 20, 20]);
    effect(target, front, 'backgroundBlur', { radius: 8 });
    expect(omissions(target)).toEqual([{ id: front, effect: 'backgroundBlur' }]);
    expect(omissions(target, [front])).toEqual([]);
    ok(target, { type: 'setEffect', ids: [front], index: 0, patch: { radius: 0 } });
    expect(omissions(target)).toEqual([]);
    ok(target, { type: 'setEffect', ids: [front], index: 0, patch: { radius: 8 } });
    const parent = group(target, [front]);
    expect(omissions(target)).toHaveLength(1);
    props(target, parent, { opacity: 0.5 });
    expect(omissions(target)).toEqual([]);
    props(target, parent, { opacity: 0 });
    expect(omissions(target)).toEqual([]);
  });
});

/** The text `main` wrote for this scene before V-45 (b0ddd99). */
const BASELINE = `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="50" height="40" viewBox="0 0 50 40"><defs><clipPath id="c1"><rect x="0" y="0" width="50" height="40"/></clipPath></defs><g style="isolation: isolate"><g clip-path="url(#c1)"><path d="M0 0L50 0L50 40L0 40Z" fill="#ff0000" stroke="none"/><path transform="matrix(1 0 0 1 10 10)" opacity="0.5" style="mix-blend-mode: multiply" d="M0 0L20 0L20 20L0 20Z" fill="#ff0000" stroke="none"/></g></g></svg>
`;

describe('V45-A07 without effects', () => {
  it('writes the SVG text V-30 wrote', () => {
    const target = editor();
    const frame = ok(target, {
      type: 'createFrame',
      frame: { x: 0, y: 0, width: 50, height: 40 },
      fill: RED,
      stroke: null,
    });
    const child = rectangle(target, [10, 10, 20, 20], { parent: frame });
    props(target, child, { opacity: 0.5, blendMode: 'multiply' });
    props(target, frame, { blendMode: 'normal' });
    expect(svg(target)).toBe(BASELINE);
  });
});

describe('V45-A06 panel note and PNG rejections', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('words the note', () => {
    expect(svgOmissionNote(0)).toBeNull();
    expect(svgOmissionNote(1)).toBe(
      'Background blur is left out of SVG (1 layer). Use PNG to keep it.',
    );
    expect(svgOmissionNote(3)).toContain('(3 layers)');
  });

  function stubCanvas(withFilter: boolean) {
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
        getContext() {
          const held: Record<string, unknown> = withFilter ? { filter: 'none' } : {};
          return new Proxy(held, { get: (of, name: string) => of[name] ?? (() => undefined) });
        }
        convertToBlob() {
          return Promise.resolve(new Blob(['png']));
        }
      },
    );
  }

  it('rejects without a canvas filter only when a blur needs it', async () => {
    stubCanvas(false);
    const target = editor();
    const id = rectangle(target, [0, 0, 20, 20]);
    effect(target, id, 'dropShadow', { radius: 0 });
    await expect(exportPng(target)).resolves.toBeInstanceOf(Blob);
    ok(target, { type: 'setEffect', ids: [id], index: 0, patch: { radius: 4 } });
    await expect(exportPng(target)).rejects.toThrow('cannot draw shadows and blurs');
  });

  it('rejects an effect layer over the size limit with a RangeError', async () => {
    stubCanvas(true);
    const target = editor();
    const frame = ok(target, {
      type: 'createFrame',
      frame: { x: 0, y: 0, width: 1000, height: 1000 },
      fill: null,
      stroke: null,
    });
    const id = rectangle(target, [-9000, -9000, 19000, 19000], { parent: frame });
    effect(target, id, 'layerBlur', { radius: 1000 });
    await expect(exportPng(target, { scale: 8 })).rejects.toBeInstanceOf(RangeError);
  });
});

describe('V45-P1, P2 device values', () => {
  const shadow = { kind: 'dropShadow', color: SHADE, offsetX: 40, offsetY: 40, sigma: 1 } as const;
  const turn = Math.SQRT1_2;

  it('grows the layer by the mapped offset, so a turned shadow is whole', () => {
    const m = [turn, turn, -turn, turn, 100, 0] as const;
    const device = deviceEffects([shadow], m);
    expect(device.shadows[0]!.dx).toBeCloseTo(0);
    expect(device.shadows[0]!.dy).toBeCloseTo(40 * Math.SQRT2);
    expect(device.shadows[0]!.sigma).toBeCloseTo(1);
    const rect = effectRect({ x: 0, y: 0, width: 10, height: 10 }, m, device, 300, 300)!;
    expect(rect.y + rect.height).toBeGreaterThanOrEqual(10 * Math.SQRT2 + 40 * Math.SQRT2 + 3);
  });

  it('cuts the layer at the reach outside the image, and drops what cannot reach it', () => {
    const device = deviceEffects([{ ...shadow, offsetX: 3, offsetY: 4 }], [2, 0, 0, 2, 0, 0]);
    // 3 σ + |offset| = 6 + 10 device pixels, plus one.
    const wide = { x: -500, y: -500, width: 2000, height: 2000 };
    expect(effectRect(wide, [2, 0, 0, 2, 0, 0], device, 100, 80)).toEqual({
      x: -17,
      y: -17,
      width: 134,
      height: 114,
    });
    const far = { x: 200, y: 0, width: 10, height: 10 };
    expect(effectRect(far, [2, 0, 0, 2, 0, 0], device, 100, 80)).toBeNull();
  });
});
