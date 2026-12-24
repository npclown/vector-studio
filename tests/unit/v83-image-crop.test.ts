import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type EditorOptions,
  type ImageCropPatch,
  type PagePoint,
} from '@vector-studio/editor-core';
import {
  parseDocument,
  serializeDocument,
  validateAnyDocument,
  type DocumentV8,
  type Fill,
  type ImagePaint,
} from '@vector-studio/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { cropPlacement } from '../../packages/editor-core/src/image-placement.js';
import { composePaint } from '../../packages/editor-core/src/projector.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { entry, makeAsset, type AssetInput } from '../support/v32-images.js';

// V-83 contract (docs/plans/viz-v83-image-crop-contract.md), V83-A01 to A06 without the browser.

const none = { shift: false, alt: false, meta: false, ctrl: false };
const alt = { ...none, alt: true };
/** Twice as wide as high, like the 200 × 100 image of the contract. */
const wide = makeAsset(1, 200, 100);
const other = makeAsset(2, 10, 10);
const RED = { r: 1, g: 0, b: 0, a: 1 };
const DEFAULT = { x: 0.5, y: 0.5, zoom: 1 };

const editor = (options: Partial<EditorOptions> = {}): Editor =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout(), ...options });
const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const node = (target: Editor, id: string) => doc(target).nodes[id]!;
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
const mode = (target: Editor) => target.query({ type: 'imageCrop' });
const selection = (target: Editor) => target.query({ type: 'selection' });

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

function refusal(target: Editor, command: Command): string {
  const before = target.getSnapshot();
  const result = target.execute(command);
  expect(target.getSnapshot()).toBe(before);
  return result.ok ? 'ok' : `${result.code} ${result.path ?? ''}`.trim();
}

function paintOf(target: Editor, id: string): ImagePaint {
  const found = node(target, id);
  if (!('fills' in found)) throw new Error('no fills');
  return found.fills.at(-1)!.paint as ImagePaint;
}
const cropOf = (target: Editor, id: string) => paintOf(target, id).crop;

/** A rectangle with `asset` as its fill, at (10, 20). */
function picture(
  target: Editor,
  width = 100,
  height = 100,
  asset: AssetInput = wide,
  crop?: ImageCropPatch,
): string {
  const [id] = ok(target, {
    type: 'createRectangle',
    frame: { x: 10, y: 20, width, height },
  });
  ok(target, { type: 'setImageFill', ids: [id!], asset });
  if (crop !== undefined) ok(target, { type: 'setImagePaint', ids: [id!], crop });
  return id!;
}

function pointer(
  target: Editor,
  kind: 'pointerdown' | 'pointermove' | 'pointerup',
  point: PagePoint,
  modifiers = none,
): void {
  const button = kind === 'pointerdown' ? { button: 0 } : {};
  target.execute({ type: 'input', event: { kind, point, modifiers, ...button } as never });
}
function drag(target: Editor, points: readonly PagePoint[], modifiers = none): void {
  pointer(target, 'pointerdown', points[0]!, modifiers);
  for (const point of points.slice(1)) pointer(target, 'pointermove', point, modifiers);
  pointer(target, 'pointerup', points.at(-1)!, modifiers);
}
const doubleClick = (target: Editor, point: PagePoint) => {
  drag(target, [point]);
  drag(target, [point]);
  return target.execute({ type: 'input', event: { kind: 'doubleclick', point, modifiers: none } });
};
const key = (target: Editor, name: string, modifiers = none, kind = 'keydown') =>
  target.execute({
    type: 'input',
    event: { kind, key: name, code: name, modifiers } as never,
  });

const overlay = (target: Editor) => target.query({ type: 'imageCropOverlay' })!;
/** The image fractions under page point `p`, from the overlay's corners. */
function under(target: Editor, p: PagePoint): PagePoint {
  const [o, a, , b] = overlay(target).corners;
  const along = (q: PagePoint) => {
    const d = { x: q.x - o.x, y: q.y - o.y };
    return ((p.x - o.x) * d.x + (p.y - o.y) * d.y) / (d.x * d.x + d.y * d.y);
  };
  return { x: along(a), y: along(b) };
}
const close = (a: PagePoint, b: PagePoint) => {
  expect(a.x).toBeCloseTo(b.x, 9);
  expect(a.y).toBeCloseTo(b.y, 9);
};

describe('V83-A01 document', () => {
  const base = { kind: 'image', image: wide.key, scaleMode: 'fill', scale: 1 };
  const withPaint = (paint: object) => {
    const target = editor();
    const id = picture(target);
    const raw = JSON.parse(serializeDocument(doc(target))) as {
      nodes: Record<string, { fills: { paint: unknown }[] }>;
    };
    raw.nodes[id]!.fills[0]!.paint = paint;
    return { id, raw };
  };
  const read = (paint: object) => {
    const { id, raw } = withPaint(paint);
    const result = validateAnyDocument(raw);
    if (!result.ok) return `${result.code} ${result.path ?? ''}`.replace(`/nodes/${id}`, '');
    const found = result.document.nodes[id] as unknown as { fills: Fill[] };
    return found.fills[0]!.paint;
  };
  const at = (field: string) => `document.invalid-field /fills/0/paint${field}`;

  it('reads a crop, drops the default and writes it last', () => {
    const crop = { zoom: 2.5, y: 1, x: 0 };
    const paint = read({ crop, ...base, flipX: true }) as ImagePaint;
    expect(Object.keys(paint)).toEqual(['kind', 'image', 'scaleMode', 'scale', 'flipX', 'crop']);
    expect(Object.keys(paint.crop!)).toEqual(['x', 'y', 'zoom']);
    expect(read({ ...base, crop: DEFAULT })).toEqual(base);
    expect(
      Object.is((read({ ...base, crop: { x: -0, y: 0.5, zoom: 1 } }) as ImagePaint).crop!.x, 0),
    ).toBe(true);
    const { raw } = withPaint({ ...base, crop: { x: 0, y: 1, zoom: 100 } });
    const text = serializeDocument(raw as never);
    const again = parseDocument(text);
    expect(again.ok && serializeDocument(again.document)).toBe(text);
    expect(text).toMatch(/"crop":\s*\{\s*"x":\s*0,\s*"y":\s*1,\s*"zoom":\s*100\s*\}/);
  });

  it('refuses other values, types and keys at their path', () => {
    const crop = (value: unknown) => read({ ...base, crop: value });
    expect(crop({ x: -0.01, y: 0, zoom: 1 })).toBe(at('/crop/x'));
    expect(crop({ x: 0, y: 1.01, zoom: 1 })).toBe(at('/crop/y'));
    expect(crop({ x: 0, y: 0, zoom: 0.99 })).toBe(at('/crop/zoom'));
    expect(crop({ x: 0, y: 0, zoom: 100.5 })).toBe(at('/crop/zoom'));
    expect(crop({ x: '0', y: 0, zoom: 1 })).toBe(at('/crop/x'));
    expect(crop({ x: 0, y: 0 })).toBe(at('/crop'));
    expect(crop({ x: 0, y: 0, zoom: 1, w: 1 })).toBe(at('/crop'));
    expect(crop(null)).toBe(at('/crop'));
    expect(read({ ...base, cropp: DEFAULT })).toBe(at(''));
  });

  it('travels in an instance override and in a fragment', () => {
    const target = editor();
    const id = picture(target, 100, 100, wide, { x: 0.3, zoom: 2 });
    ok(target, { type: 'setSelection', ids: [id] });
    ok(target, { type: 'copy' });
    const text = target.query({ type: 'clipboard' })!;
    const second = editor();
    const [copy] = ok(second, { type: 'paste', text });
    expect(cropOf(second, copy!)).toEqual({ x: 0.3, y: 0.5, zoom: 2 });

    const [symbol] = ok(target, { type: 'createSymbol', ids: [id] });
    const [instance] = ok(target, {
      type: 'createInstance',
      symbol: symbol!,
      frame: { x: 300, y: 0, width: 100, height: 100 },
    });
    const child = Object.values(doc(target).nodes).find((found) => found.type === 'rectangle')!;
    const paint = { ...paintOf(target, child.id), crop: { x: 0.7, y: 0.5, zoom: 3 } };
    ok(target, {
      type: 'setInstanceOverride',
      id: instance!,
      node: child.id,
      props: { fills: [{ paint, visible: true, opacity: 1, blendMode: 'normal' }] },
    });
    const again = parseDocument(serializeDocument(doc(target)));
    expect(again.ok && again.document).toEqual(doc(target));
    expect(JSON.stringify(node(target, instance!))).toContain('"zoom":3');
  });
});

describe('V83-A02 placement', () => {
  const images = { [wide.key]: entry(wide), [other.key]: entry(makeAsset(2, 10, 10)) };
  const tall = makeAsset(5, 100, 200);
  const all = { ...images, [tall.key]: entry(tall) };
  const boxes = [
    [300, 100],
    [100, 300],
    [100, 100],
  ] as const;
  const clamp = (v: number, p: number) => Math.min(1 - p, Math.max(p, v));

  it('maps the image as P1 says, always over the whole box, mirrored after', () => {
    for (const asset of [wide, tall]) {
      for (const [w, h] of boxes) {
        for (const zoom of [1, 2.5, 100]) {
          for (const c of [0, 0.3, 1]) {
            const paint = {
              kind: 'image',
              image: asset.key,
              scaleMode: 'fill',
              scale: 1,
              crop: { x: c, y: 1 - c, zoom },
            } as const;
            const s = Math.max(w / asset.width, h / asset.height) * zoom;
            const [W, H] = [asset.width * s, asset.height * s];
            const x = w / 2 - clamp(c, w / W / 2) * W;
            const y = h / 2 - clamp(1 - c, h / H / 2) * H;
            const scene = composePaint(paint, w, h, all)!;
            if (!('transform' in scene) || scene.kind !== 'image') throw new Error('no image');
            const [a, b, d, e, f, g] = scene.transform;
            expect([b, d]).toEqual([0, 0]);
            expect(a).toBeCloseTo(W, 9);
            expect(e).toBeCloseTo(H, 9);
            expect(Math.abs(f - x) / W).toBeLessThan(1e-9);
            expect(Math.abs(g - y) / H).toBeLessThan(1e-9);
            expect([scene.wrapX, scene.wrapY]).toEqual(['extend', 'extend']);
            expect(f / W).toBeLessThan(1e-9);
            expect(g / H).toBeLessThan(1e-9);
            expect((w - f) / W).toBeLessThan(1 + 1e-9);
            expect((h - g) / H).toBeLessThan(1 + 1e-9);
            const flipped = composePaint({ ...paint, flipX: true, flipY: true }, w, h, all)!;
            if (!('transform' in flipped)) throw new Error('no image');
            expect(flipped.transform[0]).toBe(-a);
            expect(flipped.transform[4]).toBeCloseTo(w - f, 9);
            expect(flipped.transform[5]).toBeCloseTo(h - g, 9);
          }
        }
      }
    }
  });

  it('acts in mode fill only, and leaves a paint without a crop as it was', () => {
    const crop = { x: 0.1, y: 0.2, zoom: 3 };
    for (const scaleMode of ['fit', 'stretch', 'tile'] as const) {
      const paint = { kind: 'image', image: wide.key, scaleMode, scale: 0.5 } as const;
      expect(composePaint({ ...paint, crop }, 70, 90, all)).toEqual(
        composePaint(paint, 70, 90, all),
      );
    }
    const plain = { kind: 'image', image: wide.key, scaleMode: 'fill', scale: 1 } as const;
    const s = Math.max(70 / 200, 90 / 100);
    expect(composePaint(plain, 70, 90, all)).toMatchObject({
      transform: [200 * s, 0, 0, 100 * s, (70 - 200 * s) / 2, (90 - 100 * s) / 2],
    });
  });

  it('shows centre 0.5 on a side that just fits, rounding included', () => {
    // 333 · (7 / 333) is not 7 in binary64, and neither side of the second pair is exact.
    expect(cropPlacement({ x: 0, y: 0.5, zoom: 1 }, 7, 1, 333, 333).cx).toBe(0.5);
    const near = cropPlacement({ x: 0, y: 0, zoom: 1 }, 101, 151.65165165165166, 333, 500);
    expect([near.cx, near.cy]).toEqual([0.5, 0.5]);
  });
});

describe('V83-A03 commands', () => {
  it('merges a crop into each paint in one step, and removes it', () => {
    const target = editor();
    const a = picture(target, 100, 100, wide, { x: 0.2 });
    const b = picture(target);
    const before = depth(target);
    ok(target, { type: 'setImagePaint', ids: [a, b], crop: { zoom: 4, y: undefined } as never });
    expect(cropOf(target, a)).toEqual({ x: 0.2, y: 0.5, zoom: 4 });
    expect(cropOf(target, b)).toEqual({ x: 0.5, y: 0.5, zoom: 4 });
    expect(depth(target)).toBe(before + 1);
    ok(target, { type: 'setImagePaint', ids: [b], crop: { zoom: 1 } });
    expect('crop' in paintOf(target, b)).toBe(false);
    ok(target, { type: 'setImagePaint', ids: [a], crop: null });
    expect('crop' in paintOf(target, a)).toBe(false);
    const steps = depth(target);
    ok(target, { type: 'setImagePaint', ids: [a], crop: null });
    expect(depth(target)).toBe(steps);
  });

  it('refuses empty, unknown and out-of-range patches', () => {
    const target = editor();
    const id = picture(target);
    const run = (crop: unknown) =>
      refusal(target, { type: 'setImagePaint', ids: [id], crop } as Command);
    for (const crop of [{}, { x: undefined }, { w: 1 }, 1, [], 'x']) {
      expect(run(crop)).toBe('editor.invalid-command /crop');
    }
    expect(run(undefined)).toBe('editor.invalid-command /scaleMode');
    expect(run({ x: 2 })).toBe(`document.invalid-field /nodes/${id}/fills/0/paint/crop/x`);
    expect(run({ zoom: 0.5 })).toBe(`document.invalid-field /nodes/${id}/fills/0/paint/crop/zoom`);
  });

  it('keeps the crop through other edits, and drops it with the picture', () => {
    const target = editor();
    const crop = { x: 0.3, y: 0.5, zoom: 2 };
    const id = picture(target, 100, 100, wide, crop);
    ok(target, { type: 'setImagePaint', ids: [id], scaleMode: 'fit' });
    ok(target, { type: 'setImagePaint', ids: [id], scaleMode: 'fill' });
    ok(target, { type: 'flipNodes', ids: [id], axis: 'horizontal' });
    expect(paintOf(target, id)).toMatchObject({ crop, flipX: true });
    const [copy] = ok(target, { type: 'duplicateNodes', ids: [id] });
    expect(cropOf(target, copy!)).toEqual(crop);
    const plain = picture(target, 50, 50, other);
    ok(target, { type: 'setSelection', ids: [id] });
    ok(target, { type: 'copyStyle' });
    ok(target, { type: 'pasteStyle', ids: [plain] });
    expect(cropOf(target, plain)).toEqual(crop);
    // A detached instance keeps its layers' fills, and a boolean result its base's.
    const [symbol] = ok(target, { type: 'createSymbol', ids: [copy!] });
    const frame = { x: 300, y: 0, width: 100, height: 100 };
    const [instance] = ok(target, { type: 'createInstance', symbol: symbol!, frame });
    const cropped = () => JSON.stringify(doc(target)).split('"zoom":2').length;
    const count = cropped();
    ok(target, { type: 'detachInstances', ids: [instance!] });
    expect(cropped()).toBe(count + 1);
    const [one, two] = [0, 50].map((x) => {
      const [made] = ok(target, { type: 'createRectangle', frame: { ...frame, x } });
      ok(target, { type: 'setImageFill', ids: [made!], asset: wide });
      ok(target, { type: 'setImagePaint', ids: [made!], crop });
      return made!;
    });
    const [union] = ok(target, { type: 'booleanNodes', ids: [one!, two!], op: 'union' });
    expect(cropOf(target, union!)).toEqual(crop);
    // The same picture chosen again starts centred too (V83-E2).
    ok(target, { type: 'setImageFill', ids: [id], asset: wide });
    expect('crop' in paintOf(target, id)).toBe(false);
    expect(paintOf(target, id).flipX).toBe(true);
  });
});

describe('V83-A04 crop mode', () => {
  it('starts by command, double-click and Enter on a rectangle, an ellipse and a path', () => {
    const target = editor();
    const id = picture(target);
    const events: string[] = [];
    target.subscribe((event) => {
      if (event.type === 'session') events.push(event.field);
    });
    ok(target, { type: 'setSelection', ids: [] });
    ok(target, { type: 'enterImageCrop', id });
    expect(mode(target)).toEqual({ id });
    expect(target.getSnapshot().imageCrop).toEqual({ id });
    expect(events).toContain('imageCrop');
    expect(selection(target)).toEqual([id]);
    expect(target.query({ type: 'handles' })).toBeNull();
    const steps = depth(target);
    const snapshot = target.getSnapshot();
    ok(target, { type: 'enterImageCrop', id });
    expect(target.getSnapshot()).toBe(snapshot);
    ok(target, { type: 'exitImageCrop' });
    expect(mode(target)).toBeNull();
    expect(target.query({ type: 'imageCropOverlay' })).toBeNull();
    expect(selection(target)).toEqual([id]);
    expect(target.query({ type: 'handles' })).not.toBeNull();
    expect(depth(target)).toBe(steps);

    ok(target, { type: 'setSelection', ids: [] });
    expect(doubleClick(target, { x: 60, y: 70 })).toMatchObject({ ok: true, consumed: true });
    expect(mode(target)).toEqual({ id });
    key(target, 'Enter');
    expect(mode(target)).toBeNull();
    key(target, 'Enter');
    expect(mode(target)).toEqual({ id });
    key(target, 'Escape');
    expect(mode(target)).toBeNull();
    expect(selection(target)).toEqual([id]);

    const [ellipse] = ok(target, {
      type: 'createEllipse',
      frame: { x: 200, y: 0, width: 50, height: 50 },
    });
    ok(target, { type: 'setImageFill', ids: [ellipse!], asset: wide });
    doubleClick(target, { x: 225, y: 25 });
    expect(mode(target)).toEqual({ id: ellipse });

    // A path keeps path editing for the double-click; the command crops it.
    const path = pathOf(target);
    doubleClick(target, { x: 310, y: 10 });
    expect([mode(target), target.query({ type: 'pathEdit' })?.id]).toEqual([null, path]);
    ok(target, { type: 'enterImageCrop', id: path });
    expect([mode(target), target.query({ type: 'pathEdit' })]).toEqual([{ id: path }, null]);
    ok(target, { type: 'enterPathEdit', id: path });
    expect([mode(target), target.query({ type: 'pathEdit' })?.id]).toEqual([null, path]);
  });

  function pathOf(target: Editor): string {
    const [path] = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [300, 0, 350, 0, 300, 50],
      fill: { r: 1, g: 0, b: 0, a: 1 },
    });
    ok(target, { type: 'setImageFill', ids: [path!], asset: wide });
    return path!;
  }

  it('refuses every node that E3 does not take', () => {
    const target = editor();
    const id = picture(target);
    const enter = (node: unknown) =>
      refusal(target, { type: 'enterImageCrop', id: node } as Command);
    const NO = 'editor.image-no-target /id';
    expect(enter(1)).toBe('editor.invalid-command /id');
    expect(enter('nope')).toBe('editor.unknown-node');
    const [plain] = ok(target, {
      type: 'createRectangle',
      frame: { x: 0, y: 0, width: 5, height: 5 },
    });
    expect(enter(plain)).toBe(NO);
    ok(target, { type: 'setImagePaint', ids: [id], scaleMode: 'fit' });
    expect(enter(id)).toBe(NO);
    ok(target, { type: 'setImagePaint', ids: [id], scaleMode: 'fill' });
    for (const state of [{ locked: true }, { visible: false }]) {
      ok(target, { type: 'setLayerState', ids: [id], ...state });
      expect(enter(id)).toBe(NO);
      ok(target, { type: 'undo' });
    }
    const [group] = ok(target, { type: 'groupNodes', ids: [id, plain!], kind: 'group' });
    ok(target, { type: 'setLayerState', ids: [group!], visible: false });
    expect(enter(id)).toBe(NO);
    ok(target, { type: 'undo' });
    ok(target, { type: 'setFill', ids: [id], index: 0, patch: { visible: false } });
    expect(enter(id)).toBe(NO);
    ok(target, { type: 'undo' });
    const [page] = ok(target, { type: 'addPage' });
    ok(target, { type: 'setActivePage', id: page! });
    expect(enter(id)).toBe('editor.unknown-node');
  });

  const enders: [
    string,
    (target: Editor, id: string, rest: string, saved: DocumentV8) => unknown,
  ][] = [
    ['selection', (t, _, rest) => ok(t, { type: 'setSelection', ids: [rest] })],
    ['tool', (t) => ok(t, { type: 'setTool', tool: 'rectangle' })],
    ['delete', (t, id) => ok(t, { type: 'deleteNodes', ids: [id] })],
    ['mode', (t, id) => ok(t, { type: 'setImagePaint', ids: [id], scaleMode: 'tile' })],
    ['lock', (t, id) => ok(t, { type: 'setLayerState', ids: [id], locked: true })],
    ['hide', (t, id) => ok(t, { type: 'setLayerState', ids: [id], visible: false })],
    ['load', (t, _, __, saved) => ok(t, { type: 'loadDocument', document: saved })],
    ['colour', (t, id) => ok(t, { type: 'setStyle', ids: [id], style: { fill: RED } })],
    ['exit', (t) => ok(t, { type: 'exitImageCrop' })],
    [
      'text',
      (t) => {
        const run = { text: 'ab', family: 'Noto Sans KR', size: 16, color: RED };
        const frame = { x: 0, y: 300, width: 50, height: 20 };
        const [text] = ok(t, { type: 'createText', frame, runs: [run] });
        ok(t, { type: 'enterTextEdit', id: text! });
        expect(selection(t)).toEqual([text]);
      },
    ],
    [
      'path',
      (t) => {
        const path = pathOf(t);
        ok(t, { type: 'enterPathEdit', id: path });
        expect(t.query({ type: 'pathEdit' })?.id).toBe(path);
      },
    ],
    [
      'page',
      (t) => ok(t, { type: 'addPage' }).forEach((id) => ok(t, { type: 'setActivePage', id })),
    ],
  ];
  it.each(enders)('ends by %s, also during a drag, which leaves nothing', (name, end) => {
    for (const dragging of [false, true]) {
      const target = editor();
      const rest = picture(target, 20, 20, other);
      const id = picture(target);
      ok(target, { type: 'enterImageCrop', id });
      const steps = depth(target);
      const saved = doc(target);
      if (dragging) {
        pointer(target, 'pointerdown', { x: 60, y: 70 });
        pointer(target, 'pointermove', { x: 80, y: 70 });
        expect(cropOf(target, id)).toBeDefined();
      }
      end(target, id, rest, saved);
      expect(mode(target)).toBeNull();
      const left = doc(target).nodes[id];
      if (left !== undefined) expect(JSON.stringify(left)).not.toContain('"crop"');
      if (name === 'selection') expect(selection(target)).toEqual([rest]);
      const now = doc(target);
      pointer(target, 'pointermove', { x: 90, y: 70 });
      pointer(target, 'pointerup', { x: 90, y: 70 });
      expect(doc(target)).toBe(now);
      expect(depth(target)).toBeLessThanOrEqual(steps + (name === 'path' ? 2 : 1));
    }
  });

  it('ends when a document change takes the scope away', () => {
    const target = editor();
    const id = picture(target);
    const [a, b] = [picture(target, 5, 5, other), picture(target, 5, 5, other)];
    const [group] = ok(target, { type: 'groupNodes', ids: [a, b], kind: 'group' });
    ok(target, { type: 'setScope', id: group! });
    ok(target, { type: 'enterImageCrop', id });
    ok(target, { type: 'ungroupNodes', id: group! });
    expect([target.query({ type: 'scope' }), mode(target)]).toEqual([null, null]);
  });

  it('a new scope during a drag stays', () => {
    const target = editor();
    const id = picture(target);
    const [group] = ok(target, { type: 'groupNodes', ids: [id], kind: 'group' });
    ok(target, { type: 'enterImageCrop', id });
    pointer(target, 'pointerdown', { x: 60, y: 70 });
    pointer(target, 'pointermove', { x: 80, y: 70 });
    ok(target, { type: 'setScope', id: group! });
    expect([mode(target), target.query({ type: 'scope' })]).toEqual([null, group]);
    expect(cropOf(target, id)).toBeUndefined();
  });

  it('commits a composition on entering, and stays through undo and redo', () => {
    const target = editor();
    const id = picture(target);
    const [text] = ok(target, {
      type: 'createText',
      frame: { x: 0, y: 200, width: 50, height: 20 },
      runs: [{ text: 'ab', family: 'Noto Sans KR', size: 16, color: RED }],
    });
    ok(target, { type: 'enterTextEdit', id: text! });
    target.execute({ type: 'input', event: { kind: 'compositionstart' } });
    target.execute({ type: 'input', event: { kind: 'compositionupdate', data: 'xy' } });
    ok(target, { type: 'enterImageCrop', id });
    expect(mode(target)).toEqual({ id });
    expect(target.query({ type: 'textEdit' })).toBeNull();
    expect(JSON.stringify(node(target, text!))).toContain('xy');
    drag(target, [
      { x: 60, y: 70 },
      { x: 80, y: 70 },
    ]);
    ok(target, { type: 'undo' });
    expect([mode(target), cropOf(target, id)]).toEqual([{ id }, undefined]);
    ok(target, { type: 'redo' });
    expect(mode(target)).toEqual({ id });
    expect(cropOf(target, id)).toBeDefined();
  });

  it('gives the corners in the image order under rotation and a flip, and the outline', () => {
    const target = editor();
    const id = picture(target);
    ok(target, { type: 'enterImageCrop', id });
    expect(overlay(target)).toEqual({
      id,
      image: wide.key,
      corners: [
        { x: -40, y: 20 },
        { x: 160, y: 20 },
        { x: 160, y: 120 },
        { x: -40, y: 120 },
      ],
      box: [
        { x: 10, y: 20 },
        { x: 110, y: 20 },
        { x: 110, y: 120 },
        { x: 10, y: 120 },
      ],
      outline: {
        verbs: ['move', 'line', 'line', 'line', 'close'],
        points: [
          { x: 10, y: 20 },
          { x: 110, y: 20 },
          { x: 110, y: 120 },
          { x: 10, y: 120 },
        ],
      },
      fillRule: 'nonzero',
    });
    ok(target, { type: 'flipNodes', ids: [id], axis: 'horizontal' });
    ok(target, { type: 'rotateNodes', ids: [id], angle: Math.PI / 2 });
    expect(mode(target)).toEqual({ id });
    // A quarter turn about (60, 70): (x, y) goes to (130 − y, x + 10).
    const turned = [
      { x: 110, y: 170 },
      { x: 110, y: -30 },
      { x: 10, y: -30 },
      { x: 10, y: 170 },
    ];
    overlay(target).corners.forEach((corner, index) => close(corner, turned[index]!));
  });
});

describe('V83-A05 dragging', () => {
  let target: Editor;
  beforeEach(() => {
    target = editor();
  });
  const enter = (id: string) => ok(target, { type: 'enterImageCrop', id });

  it.each([
    [0, false],
    [0.7, false],
    [-2.5, true],
  ])('a move keeps the image point under the pointer (rotation %s, flipped %s)', (angle, flip) => {
    const id = picture(target, 100, 100, wide, { zoom: 3 });
    if (flip) ok(target, { type: 'flipNodes', ids: [id], axis: 'vertical' });
    ok(target, { type: 'rotateNodes', ids: [id], angle });
    enter(id);
    const steps = depth(target);
    const start = { x: 50, y: 60 };
    const grabbed = under(target, start);
    pointer(target, 'pointerdown', start);
    for (const to of [
      { x: 70, y: 40 },
      { x: 30, y: 65 },
    ]) {
      pointer(target, 'pointermove', to);
      close(under(target, to), grabbed);
    }
    pointer(target, 'pointerup', { x: 30, y: 65 });
    expect(depth(target)).toBe(steps + 1);
    ok(target, { type: 'undo' });
    expect(cropOf(target, id)).toEqual({ x: 0.5, y: 0.5, zoom: 3 });
  });

  it('follows the pointer inside a turned group', () => {
    const id = picture(target, 100, 100, wide, { zoom: 3 });
    const [group] = ok(target, { type: 'groupNodes', ids: [id], kind: 'group' });
    ok(target, { type: 'rotateNodes', ids: [id], angle: 0.4 });
    ok(target, { type: 'rotateNodes', ids: [group!], angle: 0.6 });
    enter(id);
    const before = overlay(target).corners;
    const grab = overlay(target).box[0];
    const centre = { x: (before[0].x + before[2].x) / 2, y: (before[0].y + before[2].y) / 2 };
    expect(Math.hypot(grab.x - centre.x, grab.y - centre.y)).toBeCloseTo(Math.hypot(50, 50), 9);
    const [o, r] = before;
    expect(Math.atan2(r.y - o.y, r.x - o.x)).toBeCloseTo(1, 9);
    drag(target, [centre, { x: centre.x + 10, y: centre.y + 7 }]);
    overlay(target).corners.forEach((corner, i) =>
      close(corner, { x: before[i]!.x + 10, y: before[i]!.y + 7 }),
    );
    key(target, 'ArrowRight');
    close(overlay(target).corners[0], { x: o.x + 11, y: o.y + 7 });
  });

  it('stops at the edge, and moves again where it stopped', () => {
    const id = picture(target);
    enter(id);
    pointer(target, 'pointerdown', { x: 60, y: 70 });
    pointer(target, 'pointermove', { x: 160, y: 70 });
    expect(cropOf(target, id)).toEqual({ x: 0.25, y: 0.5, zoom: 1 });
    pointer(target, 'pointermove', { x: 111, y: 70 });
    expect(cropOf(target, id)!.x).toBe(0.25);
    pointer(target, 'pointermove', { x: 100, y: 70 });
    expect(cropOf(target, id)!.x).toBeCloseTo(0.3, 12);
    pointer(target, 'pointermove', { x: 60, y: 70 });
    expect(cropOf(target, id)).toBeUndefined();
    const steps = depth(target);
    pointer(target, 'pointerup', { x: 60, y: 70 });
    expect(depth(target)).toBe(steps);
  });

  it.each([0, 1, 2, 3] as const)('corner %s follows the pointer on its diagonal', (index) => {
    for (const [angle, flip] of [
      [0, false],
      [0.7, true],
    ] as const) {
      const id = picture(target, 100, 100, wide, { zoom: 2 });
      if (flip) ok(target, { type: 'flipNodes', ids: [id], axis: 'horizontal' });
      ok(target, { type: 'rotateNodes', ids: [id], angle });
      enter(id);
      const before = overlay(target).corners;
      const corner = before[index];
      const fixed = before[(index + 2) % 4]!;
      const d = { x: corner.x - fixed.x, y: corner.y - fixed.y };
      const length = Math.hypot(d.x, d.y);
      const off = { x: -d.y / length, y: d.x / length };
      // 10% longer along the diagonal, and 7 units beside it.
      const to = { x: fixed.x + 1.1 * d.x + 7 * off.x, y: fixed.y + 1.1 * d.y + 7 * off.y };
      pointer(target, 'pointerdown', corner);
      pointer(target, 'pointermove', to);
      close(overlay(target).corners[(index + 2) % 4]!, fixed);
      close(overlay(target).corners[index], {
        x: fixed.x + 1.1 * d.x,
        y: fixed.y + 1.1 * d.y,
      });
      expect(cropOf(target, id)!.zoom).toBeCloseTo(2.2, 12);
      // Alt pressed at the same pointer: the centre of the box stays.
      const steps = depth(target);
      key(target, 'Alt', alt);
      const centre = { x: 60, y: 70 };
      close(under(target, centre), { x: 0.5, y: 0.5 });
      key(target, 'Alt', none, 'keyup');
      close(overlay(target).corners[(index + 2) % 4]!, fixed);
      pointer(target, 'pointerup', to);
      expect(depth(target)).toBe(steps + 1);
      ok(target, { type: 'deleteNodes', ids: [id] });
    }
  });

  it('keeps the image over the box and the zoom in range', () => {
    const id = picture(target);
    enter(id);
    // Corner 1 is (160, 20), the fixed one (−40, 120): far in, zoom stays 1 and nothing is stored.
    pointer(target, 'pointerdown', { x: 160, y: 20 });
    pointer(target, 'pointermove', { x: 0, y: 100 });
    expect(cropOf(target, id)).toBeUndefined();
    pointer(target, 'pointermove', { x: -500, y: 400 });
    expect(cropOf(target, id)).toBeUndefined();
    pointer(target, 'pointermove', { x: 1e6, y: -5e5 });
    expect(cropOf(target, id)!.zoom).toBe(100);
    pointer(target, 'pointermove', { x: 160, y: 20 });
    expect(cropOf(target, id)).toBeUndefined();
    const steps = depth(target);
    pointer(target, 'pointerup', { x: 160, y: 20 });
    expect(depth(target)).toBe(steps);
  });

  it('an edit that moves nothing stores nothing', () => {
    // A side that just fits: with a stored x of 0, and with two pairs that round.
    const cases: [number, number, AssetInput, number][] = [
      [400, 100, makeAsset(3, 1000, 500), 0],
      [7, 1, makeAsset(4, 333, 333), 0.5],
      [101, 151.65165165165166, makeAsset(6, 333, 500), 0.5],
    ];
    for (const [w, h, asset, x] of cases) {
      const id = picture(target, w, h, asset, ...(x === 0.5 ? [] : [{ x }]));
      enter(id);
      const at = { x: 10 + w / 2, y: 20 + h / 2 };
      const steps = depth(target);
      const before = node(target, id);
      drag(target, [at, { x: at.x + 5, y: at.y }]);
      key(target, 'ArrowLeft');
      expect(node(target, id)).toEqual(before);
      if (asset.height === 500 && w === 101) {
        drag(target, [at, { x: at.x + 5, y: at.y + 5 }]);
        expect(node(target, id)).toEqual(before);
      }
      expect(depth(target)).toBe(steps);
      if (x === 0) {
        drag(target, [at, { x: at.x, y: at.y + 10 }]);
        expect(cropOf(target, id)).toEqual({ x: 0, y: 0.45, zoom: 1 });
      }
      ok(target, { type: 'deleteNodes', ids: [id] });
    }
    // Inwards at zoom 1 from centre 0.3, about the fixed corner on the right.
    const id = picture(target, 100, 100, wide, { x: 0.3 });
    enter(id);
    const steps = depth(target);
    const [first] = overlay(target).corners;
    drag(target, [first, { x: first.x + 30, y: first.y + 15 }]);
    // Out and back.
    drag(target, [first, { x: first.x - 33.3, y: first.y - 17 }, first]);
    expect(cropOf(target, id)).toEqual({ x: 0.3, y: 0.5, zoom: 1 });
    expect(depth(target)).toBe(steps);
  });

  it('a new zoom writes a stored centre that it would let show', () => {
    const id = picture(target, 100, 100, wide, { x: 0 });
    enter(id);
    // Shown centre 0.25: the image spans (10, 20) to (210, 120), and the box centre is (60, 70).
    const steps = depth(target);
    pointer(target, 'pointerdown', { x: 210, y: 120 }, alt);
    pointer(target, 'pointermove', { x: 360, y: 170 }, alt);
    expect(cropOf(target, id)!.zoom).toBeCloseTo(2, 12);
    expect(cropOf(target, id)!.x).toBeCloseTo(0.25, 12);
    pointer(target, 'pointermove', { x: 210, y: 120 }, alt);
    pointer(target, 'pointerup', { x: 210, y: 120 }, alt);
    expect(cropOf(target, id)).toEqual({ x: 0, y: 0.5, zoom: 1 });
    expect(depth(target)).toBe(steps);
  });

  it('Escape restores the crop, a click changes nothing, arrows nudge by one step each', () => {
    const id = picture(target);
    enter(id);
    const steps = depth(target);
    pointer(target, 'pointerdown', { x: 60, y: 70 });
    pointer(target, 'pointermove', { x: 80, y: 70 });
    key(target, 'Escape');
    expect([mode(target), cropOf(target, id)]).toEqual([{ id }, undefined]);
    pointer(target, 'pointerup', { x: 80, y: 70 });
    drag(target, [{ x: 60, y: 70 }]);
    expect(
      target.execute({
        type: 'input',
        event: { kind: 'doubleclick', point: { x: 60, y: 70 }, modifiers: none },
      }),
    ).toMatchObject({ consumed: true });
    expect([mode(target), depth(target)]).toEqual([{ id }, steps]);
    key(target, 'ArrowRight');
    expect(cropOf(target, id)!.x).toBeCloseTo(0.495, 12);
    key(target, 'ArrowDown');
    expect(depth(target)).toBe(steps + 1);
    expect(node(target, id).frame).toEqual({ x: 10, y: 20, width: 100, height: 100 });
  });

  it('a press outside the image ends the mode and selects what is there', () => {
    const rest = picture(target, 20, 20, other);
    ok(target, {
      type: 'setFrames',
      frames: [{ id: rest, frame: { x: 200, y: 20, width: 20, height: 20 } }],
    });
    const id = picture(target);
    enter(id);
    // On the faint part of the image, outside the shape: still a move.
    drag(target, [
      { x: 150, y: 70 },
      { x: 140, y: 70 },
    ]);
    expect(mode(target)).toEqual({ id });
    expect(cropOf(target, id)!.x).toBeCloseTo(0.55, 12);
    drag(target, [{ x: 210, y: 30 }]);
    expect([mode(target), selection(target)]).toEqual([null, [rest]]);
  });
});

describe('V83-A06 exports', () => {
  it('writes the cropped placement of a rectangle and an ellipse', () => {
    const target = editor();
    const id = picture(target, 100, 100, wide, { x: 0.25, zoom: 2 });
    const [ellipse] = ok(target, {
      type: 'createEllipse',
      frame: { x: 200, y: 0, width: 50, height: 50 },
    });
    ok(target, { type: 'setImageFill', ids: [ellipse!], asset: wide });
    ok(target, { type: 'setImagePaint', ids: [ellipse!], crop: { x: 1, zoom: 2 } });
    const svg = target.query({ type: 'exportSvg', ids: [id, ellipse!] })!;
    // 400 × 200 with its point (0.25, 0.5) at (50, 50); 200 × 100, right-aligned at 50.
    expect(svg).toContain('matrix(400 0 0 200 -50 -50)');
    expect(svg).toContain('matrix(200 0 0 100 -150 -25)');
  });
});
