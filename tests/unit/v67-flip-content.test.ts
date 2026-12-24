import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type EditorOptions,
} from '@vector-studio/editor-core';
import {
  parseDocument,
  serializeDocument,
  validateAnyDocument,
  type DocumentV8,
  type Fill,
  type Gradient,
  type ImageScaleMode,
  type InstanceNodeV8,
  type NodeV8,
  type TextNodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { apply } from '../../packages/editor-core/src/geometry.js';
import { composePaint } from '../../packages/editor-core/src/projector.js';
import { anchoredFrame } from '../../packages/editor-core/src/text.js';
import { FLIP_NOTE, keepsDirection } from '../../packages/ui/src/flip-model.js';
import { imageOverrideCommand } from '../../packages/ui/src/variant-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { entry, makeAsset } from '../support/v32-images.js';

// V-67 contract (docs/plans/viz-v67-flip-content-contract.md), V67-A01 to A06. The fake layout
// port advances `a` to `z` by 0.5 em and a space by 0.25 em.

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- fixtures are edited as untyped JSON */
type Loose = Record<string, any>;

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const none = { shift: false, alt: false, meta: false, ctrl: false };
const picture = makeAsset(1, 64, 32);
const f = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
/** A gradient along x whose offset 0.1 does not survive `1 - (1 - e)`. */
const GRADIENT: Gradient = {
  kind: 'linear',
  transform: [0.8, 0, 0, 1, 0.1, 0.3],
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: BLUE },
  ],
  spread: 'pad',
};
const fill = (paint: Fill['paint']): Fill => ({
  paint,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
});

const editor = (options: Partial<EditorOptions> = {}): Editor =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout(), ...options });

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const node = (target: Editor, id: string) => doc(target).nodes[id]!;
const flips = (value: unknown) => {
  const { flipX, flipY } = value as { flipX?: boolean; flipY?: boolean };
  return [flipX, flipY];
};
const paintOf = (target: Editor, id: string) => {
  const found = node(target, id);
  if (!('fills' in found)) throw new Error('no fills');
  return found.fills[0]!.paint;
};
const flip = (target: Editor, ids: readonly string[], axis: 'horizontal' | 'vertical') =>
  ok(target, { type: 'flipNodes', ids, axis });

type PointerKind = 'pointerdown' | 'pointermove' | 'pointerup';
const pointer = (target: Editor, kind: PointerKind, x: number, y: number) =>
  ok(target, { type: 'input', event: { kind, point: { x, y }, modifiers: none } });

const image = (target: Editor) =>
  ok(target, { type: 'insertImages', assets: [picture], at: { x: 32, y: 16 } })[0]!;

function text(target: Editor, content = 'ab', more: Record<string, unknown> = {}): string {
  return ok(target, {
    type: 'createText',
    frame: f(50, 0, 40, 20),
    sizing: 'fixed',
    runs: [{ text: content, family: 'Test', size: 10, color: RED }],
    ...more,
  })[0]!;
}

const triangle = (target: Editor, x: number, parent?: string) =>
  ok(target, {
    type: 'createPath',
    verbs: ['move', 'line', 'line', 'close'],
    points: [x, 0, x + 10, 0, x + 10, 10],
    fill: RED,
    ...(parent === undefined ? {} : { parent }),
  })[0]!;

/** A 100 by 40 symbol of a triangle, an image, a text and a group; and one instance of it. */
function component(target: Editor, frame?: ReturnType<typeof f>) {
  const [box] = ok(target, { type: 'createFrame', frame: f(0, 0, 100, 40) });
  const inside = triangle(target, 5, box);
  const img = image(target);
  ok(target, { type: 'setFrames', frames: [{ id: img, frame: f(20, 2, 16, 8) }] });
  const label = text(target, 'abc', { frame: f(40, 20, 30, 12) });
  ok(target, { type: 'moveNodes', ids: [img, label], parent: box!, index: 1 });
  const pair = [triangle(target, 80, box), triangle(target, 60, box)];
  ok(target, { type: 'groupNodes', ids: pair, kind: 'group' });
  ok(target, { type: 'createSymbol', ids: [box!] });
  ok(target, { type: 'setFill', ids: [box!], index: 0, patch: { paint: GRADIENT } });
  // The border runs from blue to red, against the background.
  const stops = GRADIENT.stops.map(({ offset }, i) => ({ offset, color: i === 0 ? BLUE : RED }));
  const stroke: Gradient = { ...GRADIENT, transform: [0.5, 0, 0, 1, 0.3, 0], stops };
  ok(target, { type: 'setStyle', ids: [box!], style: { stroke: { color: stroke, width: 2 } } });
  const [instance] = ok(target, {
    type: 'createInstance',
    symbol: box!,
    ...(frame === undefined ? {} : { frame }),
  });
  return { symbol: box!, instance: instance!, inside, img, label };
}

const svg = (target: Editor, id: string) => target.query({ type: 'exportSvg', ids: [id] });

/** `target` reloaded from its document changed by `edit`, which fails with the returned code. */
function reload(target: Editor, edit: (json: Loose) => void) {
  const json = JSON.parse(serializeDocument(doc(target))) as Loose;
  edit(json);
  return parseDocument(JSON.stringify(json));
}

describe('V67-A01 the document format', () => {
  it('reads, normalizes, writes and round-trips the fields in order', () => {
    const target = editor();
    const { instance, symbol, img } = component(target);
    const label = text(target);
    const loaded = reload(target, (json) => {
      Object.assign(json.nodes[label], { flipY: true, flipX: false, locked: true });
      Object.assign(json.nodes[instance], {
        flipY: true,
        flipX: true,
        overrides: {
          [symbol]: {
            fills: [fill({ ...json.nodes[img].fills[0].paint, flipY: true, flipX: false })],
          },
        },
      });
      Object.assign(json.nodes[img].fills[0].paint, { flipY: true, flipX: true });
    });
    if (!loaded.ok) throw new Error(`${loaded.code} ${loaded.path}`);
    const { nodes } = loaded.document;
    expect('flipX' in nodes[label]!).toBe(false);
    expect(flips(nodes[label])).toEqual([undefined, true]);
    const written = serializeDocument(loaded.document);
    const json = JSON.parse(written) as Loose;
    expect(Object.keys(json.nodes[label]).slice(-2)).toEqual(['locked', 'flipY']);
    expect(Object.keys(json.nodes[instance]).slice(-3)).toEqual(['flipX', 'flipY', 'overrides']);
    expect(Object.keys(json.nodes[img].fills[0].paint).slice(-3)).toEqual([
      'scale',
      'flipX',
      'flipY',
    ]);
    expect(Object.keys(json.nodes[instance].overrides[symbol].fills[0].paint).at(-1)).toBe('flipY');
    const again = parseDocument(written);
    expect(again.ok && serializeDocument(again.document)).toBe(written);
  });

  it('rejects a wrong value, other types and paints, and older inputs', () => {
    const target = editor();
    const { inside, img, instance, symbol, label } = component(target);
    const failure = (edit: (json: Loose) => void) => {
      const result = reload(target, edit);
      return result.ok ? null : `${result.code} ${result.path}`;
    };
    const at = (path: string) => `document.invalid-field /nodes/${path}`;
    expect(failure((j) => (j.nodes[label].flipX = 1))).toBe(at(`${label}/flipX`));
    expect(failure((j) => (j.nodes[instance].flipY = null))).toBe(at(`${instance}/flipY`));
    expect(failure((j) => (j.nodes[inside].flipX = true))).toBe(at(`${inside}/flipX`));
    expect(failure((j) => (j.nodes[symbol].flipY = true))).toBe(at(`${symbol}/flipY`));
    expect(failure((j) => (j.nodes[img].fills[0].paint.flipX = 'x'))).toBe(
      at(`${img}/fills/0/paint/flipX`),
    );
    expect(failure((j) => (j.nodes[img].fills[0].paint.flipZ = true))).toBe(
      at(`${img}/fills/0/paint`),
    );
    expect(failure((j) => (j.nodes[inside].fills[0].paint.flipX = true))).toBe(
      at(`${inside}/fills/0/paint`),
    );
    expect(
      failure((j) => {
        const paint = { ...j.nodes[img].fills[0].paint, flipX: 2 };
        j.nodes[instance].overrides = { [symbol]: { fills: [fill(paint)] } };
      }),
    ).toBe(at(`${instance}/overrides/${symbol}/fills/0/paint/flipX`));

    const plain = editor();
    const only = text(plain);
    const seven = (change: object) => {
      const json = JSON.parse(serializeDocument(doc(plain))) as Loose;
      const old = json.nodes[only];
      delete old.blendMode;
      Object.assign(old, change);
      return validateAnyDocument({ ...json, schemaVersion: 7 });
    };
    expect(seven({}).ok).toBe(true);
    expect(seven({ flipX: true })).toMatchObject({ ok: false, path: `/nodes/${only}/flipX` });
  });

  it('refuses a fragment below v8 with a flip, and pastes one at v8', () => {
    const target = editor();
    const id = text(target);
    flip(target, [id], 'horizontal');
    ok(target, { type: 'copy', ids: [id] });
    const written = String(target.query({ type: 'clipboard' }));
    const other = editor();
    const [pasted] = ok(other, { type: 'paste', text: written });
    expect(flips(node(other, pasted!))).toEqual([true, undefined]);
    const split = written.indexOf('\n') + 1;
    const old = JSON.parse(written.slice(split)) as Loose;
    old.schemaVersion = 7;
    for (const item of Object.values(old.nodes as Record<string, Loose>)) delete item.blendMode;
    const refused = other.execute({
      type: 'paste',
      text: written.slice(0, split) + JSON.stringify(old),
    });
    expect(refused).toMatchObject({ ok: false, code: 'document.invalid-field' });
    expect(!refused.ok && refused.path).toMatch(/\/flipX$/);
  });
});

describe('V67-A02 what a flip toggles', () => {
  it.each(['image', 'text', 'instance'] as const)('an %s, per axis, twice and undone', (kind) => {
    const target = editor();
    const id =
      kind === 'image'
        ? image(target)
        : kind === 'text'
          ? text(target)
          : component(target).instance;
    const state = () => flips(kind === 'image' ? paintOf(target, id) : node(target, id));
    const before = doc(target);
    flip(target, [id], 'horizontal');
    expect(state()).toEqual([true, undefined]);
    expect(node(target, id).frame).toEqual(before.nodes[id]!.frame);
    flip(target, [id], 'vertical');
    expect(state()).toEqual([true, true]);
    ok(target, { type: 'undo' });
    expect(state()).toEqual([true, undefined]);
    flip(target, [id], 'horizontal');
    expect(doc(target)).toEqual(before);
  });

  it('reaches into groups, frames and a flipped symbol', () => {
    const target = editor();
    const { symbol, img, label } = component(target);
    flip(target, [symbol], 'horizontal');
    expect(flips(paintOf(target, img))).toEqual([true, undefined]);
    expect(flips(node(target, label))).toEqual([true, undefined]);
    const free = text(target);
    const [group] = ok(target, {
      type: 'groupNodes',
      ids: [free, triangle(target, 300)],
      kind: 'group',
    });
    flip(target, [group!], 'vertical');
    expect(flips(node(target, free))).toEqual([undefined, true]);
  });

  it('toggles once over many updates of a resize past the side, and back when dragged back', () => {
    const target = editor();
    const id = text(target);
    ok(target, { type: 'setSelection', ids: [id] });
    const before = node(target, id);
    const send = (kind: PointerKind, x: number) => pointer(target, kind, x, 10);
    send('pointerdown', 90);
    for (const x of [60, 30, 20]) send('pointermove', x);
    expect(flips(node(target, id))).toEqual([true, undefined]);
    send('pointermove', 10);
    expect(flips(node(target, id))).toEqual([true, undefined]);
    send('pointermove', 70);
    expect(flips(node(target, id))).toEqual([undefined, undefined]);
    send('pointermove', 90);
    send('pointerup', 90);
    expect(node(target, id)).toEqual(before);
  });
});

describe('V67-A03 images', () => {
  const images = { [picture.key]: entry(picture) };
  const modes: ImageScaleMode[] = ['fill', 'fit', 'stretch', 'tile'];
  it.each(modes)('mirrors the placed image in the box: %s', (scaleMode) => {
    const paint = { kind: 'image', image: picture.key, scaleMode, scale: 0.5 } as const;
    const corners = (flipped: object) => {
      const scene = composePaint({ ...paint, ...flipped }, 100, 80, images);
      if (scene === null || !('transform' in scene)) throw new Error('no image');
      return [
        [0, 0],
        [1, 0],
        [0, 1],
      ].map(([u, v]) => apply(scene.transform, u!, v!));
    };
    const upright = corners({});
    const mirrored = (x: boolean, y: boolean) =>
      upright.map((p) => ({ x: x ? 100 - p.x : p.x, y: y ? 80 - p.y : p.y }));
    expect(corners({ flipX: true })).toEqual(mirrored(true, false));
    expect(corners({ flipY: true })).toEqual(mirrored(false, true));
    expect(corners({ flipX: true, flipY: true })).toEqual(mirrored(true, true));
  });

  it('keeps the flips through a mode change and a new picture, not onto a colour', () => {
    const target = editor();
    const id = image(target);
    flip(target, [id], 'horizontal');
    ok(target, { type: 'setImagePaint', ids: [id], scaleMode: 'fit' });
    expect(paintOf(target, id)).toMatchObject({ scaleMode: 'fit', flipX: true });
    const asset = makeAsset(2, 10, 10);
    ok(target, { type: 'setImageFill', ids: [id], asset });
    expect(paintOf(target, id)).toEqual({
      kind: 'image',
      image: asset.key,
      scaleMode: 'fill',
      scale: 1,
      flipX: true,
    });
    const shape = triangle(target, 0);
    ok(target, { type: 'setImageFill', ids: [shape], asset });
    expect(flips(paintOf(target, shape))).toEqual([undefined, undefined]);
  });
});

describe('V67-A04 text', () => {
  const sceneText = (target: Editor, id: string) => {
    const found = target.query({ type: 'exportScene', ids: [id] })!.nodes.get(id)!;
    if (found.kind !== 'text') throw new Error(found.kind);
    return found;
  };

  it('draws the same layout through a mirrored transform, and a shadow keeps its side', () => {
    const target = editor();
    const id = text(target);
    ok(target, { type: 'rotateNodes', ids: [id], angle: 0.5 });
    ok(target, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
    const before = sceneText(target, id);
    const shadow = before.effects![0]!;
    if (shadow.kind !== 'dropShadow') throw new Error(shadow.kind);
    const offset = (m: readonly number[], x: number, y: number) => ({
      x: m[0]! * x + m[2]! * y,
      y: m[1]! * x + m[3]! * y,
    });
    for (const [axis, x, y] of [
      ['horizontal', true, false],
      ['vertical', true, true],
      ['horizontal', false, true],
    ] as const) {
      flip(target, [id], axis);
      const after = sceneText(target, id);
      expect(after.runs).toEqual(before.runs);
      const angle = node(target, id).rotation;
      const cast = after.effects![0]!;
      if (cast.kind !== 'dropShadow') throw new Error(cast.kind);
      const drawn = offset(after.transform, cast.offsetX, cast.offsetY);
      // As an unflipped node at the same angle casts it.
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const plain = offset([c, s, -s, c], shadow.offsetX, shadow.offsetY);
      expect(drawn.x).toBeCloseTo(plain.x, 9);
      expect(drawn.y).toBeCloseTo(plain.y, 9);
      // The layout's top-left lands on the frame's mirrored corner.
      const { frame } = node(target, id);
      const corner = apply(after.transform, x ? 40 : 0, y ? 20 : 0);
      const half = { x: frame.x + 20, y: frame.y + 10 };
      expect(corner.x).toBeCloseTo(half.x - 20 * c + 10 * s, 9);
      expect(corner.y).toBeCloseTo(half.y - 20 * s - 10 * c, 9);
    }
  });

  it('grows away from the drawn anchor', () => {
    const at = f(10, 20, 40, 10);
    const x = { flipX: true };
    const grown = (align: 'left' | 'center' | 'right', flip: object) =>
      anchoredFrame(at, 0, align, 60, 30, flip);
    expect(grown('left', {})).toEqual(f(10, 20, 60, 30));
    expect(grown('left', x)).toEqual(f(-10, 20, 60, 30));
    expect(grown('center', x)).toEqual(f(0, 20, 60, 30));
    expect(grown('right', x)).toEqual(f(10, 20, 60, 30));
    expect(grown('left', { flipY: true })).toEqual(f(10, 0, 60, 30));
    // Rotated: the drawn bottom-right corner stays.
    const turned = anchoredFrame(at, 0.7, 'left', 60, 30, { flipX: true, flipY: true });
    const corner = (b: typeof at) => {
      const [cx, cy] = [b.x + b.width / 2, b.y + b.height / 2];
      const [c, s] = [Math.cos(0.7), Math.sin(0.7)];
      const [w, h] = [b.width / 2, b.height / 2];
      return { x: cx + w * c - h * s, y: cy + w * s + h * c };
    };
    expect(corner(turned).x).toBeCloseTo(corner(at).x, 9);
    expect(corner(turned).y).toBeCloseTo(corner(at).y, 9);

    const target = editor();
    const id = text(target, 'ab', { sizing: 'autoWidth' });
    flip(target, [id], 'horizontal');
    const before = node(target, id).frame;
    ok(target, { type: 'setText', id, start: 2, end: 2, text: 'cd' });
    const after = node(target, id).frame;
    expect(after.width).toBe(before.width * 2);
    expect(after.x + after.width).toBe(before.x + before.width);
  });

  it('maps the caret through both mirrors of a rotated text', () => {
    const target = editor();
    const id = text(target);
    ok(target, { type: 'rotateNodes', ids: [id], angle: 0.5 });
    ok(target, { type: 'enterTextEdit', id, anchor: 1, focus: 1 });
    const caret = () => target.query({ type: 'textEditOverlay' })!.caret!;
    const upright = caret();
    ok(target, { type: 'exitTextEdit' });
    flip(target, [id], 'horizontal');
    flip(target, [id], 'vertical');
    ok(target, { type: 'enterTextEdit', id, anchor: 1, focus: 1 });
    // Both mirrors are a half turn about the box's centre.
    const { frame } = node(target, id);
    const [cx, cy] = [frame.x + frame.width / 2, frame.y + frame.height / 2];
    caret().forEach((point, i) => {
      expect(point.x).toBeCloseTo(2 * cx - upright[i]!.x, 9);
      expect(point.y).toBeCloseTo(2 * cy - upright[i]!.y, 9);
    });
  });

  it('maps the caret, the selection and a click through the mirror', () => {
    const target = editor();
    const id = text(target);
    flip(target, [id], 'horizontal');
    ok(target, { type: 'enterTextEdit', id, anchor: 0, focus: 1 });
    const overlay = target.query({ type: 'textEditOverlay' })!;
    // `a` is 5 wide from the drawn right edge, x 90.
    expect(overlay.selection[0]!.map((p) => p.x)).toEqual([90, 85, 85, 90]);
    ok(target, { type: 'setTextSelection', anchor: 1, focus: 1 } as never);
    expect(target.query({ type: 'textEditOverlay' })!.caret![0].x).toBe(85);
    pointer(target, 'pointerdown', 81, 5);
    pointer(target, 'pointerup', 81, 5);
    expect(target.query({ type: 'textEditOverlay' })!.caret![0].x).toBe(80);
  });
});

describe('V67-A05 instances', () => {
  const corners = (target: Editor, id: string, layer: string) =>
    target.query({ type: 'instanceLayerCorners', id, node: layer })!;

  it.each([
    ['at the symbol’s size', undefined],
    ['scaled', f(200, 100, 150, 80)],
  ])('mirrors the drawn content, %s', (_name, frame) => {
    const target = editor();
    const { instance, inside, img, label, symbol } = component(target, frame);
    const box = node(target, instance).frame;
    const layers = [inside, img, label];
    const before = layers.map((layer) => corners(target, instance, layer));
    const spot = before[0]![2]!;
    const sample = { x: spot.x - 1, y: spot.y - 4 };
    expect(target.query({ type: 'instanceLayerAt', id: instance, point: sample })).toBe(inside);
    // On the background and on the border's left edge.
    const spots = [box.x + 3, box.x].map((x) => ({ x, y: box.y + 30 }));
    const colours = spots.map((point) => target.query({ type: 'sampleColor', point }));
    flip(target, [instance], 'horizontal');
    const mirror = 2 * box.x + box.width;
    layers.forEach((layer, i) => {
      const after = corners(target, instance, layer);
      // Corner k of the node's own axes lands where its left-right neighbour was, mirrored.
      [1, 0, 3, 2].forEach((from, to) => {
        expect(after[to]!.x).toBeCloseTo(mirror - before[i]![from]!.x, 9);
        expect(after[to]!.y).toBeCloseTo(before[i]![from]!.y, 9);
      });
    });
    const opposite = { x: mirror - sample.x, y: sample.y };
    expect(target.query({ type: 'instanceLayerAt', id: instance, point: opposite })).toBe(inside);
    spots.forEach(({ x, y }, i) => {
      const seen = target.query({ type: 'sampleColor', point: { x: mirror - x, y } })!;
      for (const key of ['r', 'g', 'b'] as const) {
        expect(seen[key]).toBeCloseTo(colours[i]![key], 9);
      }
    });
    expect(colours[0]).not.toEqual(colours[1]);
    // An edit of the symbol reaches the mirrored copy.
    const old = corners(target, instance, inside)[0]!.x;
    ok(target, { type: 'nudgeNodes', ids: [inside], dx: 4, dy: 0 } as never);
    expect(corners(target, instance, inside)[0]!.x).toBeCloseTo(
      old - (4 * box.width) / node(target, symbol).frame.width,
      9,
    );
  });

  it('mirrors overrides, and the eyedropper reads the override', () => {
    const target = editor();
    const { instance, symbol, img } = component(target);
    ok(target, {
      type: 'setInstanceOverride',
      id: instance,
      node: symbol,
      props: { fills: [fill(BLUE)] },
    });
    ok(target, {
      type: 'setInstanceOverride',
      id: instance,
      node: img,
      props: { fills: [fill(GRADIENT)] },
    });
    flip(target, [instance], 'horizontal');
    const { frame } = node(target, instance);
    const point = { x: frame.x + 2, y: frame.y + 38 };
    expect(target.query({ type: 'sampleColor', point })).toEqual(BLUE);
    const override = (node(target, instance) as InstanceNodeV8).overrides![img]!.fills![0]!.paint;
    expect(override).toEqual(GRADIENT);
    expect(svg(target, instance)).toContain('matrix(-');
  });

  it.each([
    ['detachInstances', undefined],
    ['detachInstances', f(200, 100, 150, 80)],
    ['deleteNodes', undefined],
  ] as const)('%s keeps the picture', (type, frame) => {
    const target = editor();
    const { instance, symbol } = component(target, frame);
    flip(target, [instance], 'horizontal');
    flip(target, [instance], 'vertical');
    const before = svg(target, instance);
    ok(target, { type, ids: [type === 'deleteNodes' ? symbol : instance] });
    expect(node(target, instance).type).toBe('frame');
    expect(flips(node(target, instance))).toEqual([undefined, undefined]);
    expect(svg(target, instance)).toBe(before);
  });

  it('keeps the slots of an auto-layout frame, so detaching moves nothing', () => {
    const target = editor();
    const [box] = ok(target, { type: 'createFrame', frame: f(0, 0, 200, 60) });
    const [row] = ok(target, { type: 'createFrame', frame: f(10, 5, 90, 40), parent: box! });
    const a = triangle(target, 12, row);
    const b = triangle(target, 40, row);
    ok(target, { type: 'addAutoLayout', ids: [row!] });
    ok(target, {
      type: 'setLayout',
      ids: [row!],
      autoLayout: { padding: [3, 20, 5, 7] },
    });
    ok(target, { type: 'createSymbol', ids: [box!] });
    const [instance] = ok(target, { type: 'createInstance', symbol: box! });
    const left = (layer: string) =>
      Math.min(...corners(target, instance!, layer).map((p) => p.x)) -
      Math.min(...corners(target, instance!, row!).map((p) => p.x));
    const slots = [left(a), left(b)];
    flip(target, [instance!], 'horizontal');
    expect([left(a), left(b)]).toEqual(slots);
    const before = svg(target, instance!);
    ok(target, { type: 'detachInstances', ids: [instance!] });
    expect(svg(target, instance!)).toBe(before);
  });

  it('is carried by copy and paste, linked and detached', () => {
    const target = editor();
    const { instance, symbol } = component(target);
    flip(target, [instance], 'horizontal');
    const drawn = svg(target, instance);
    ok(target, { type: 'copy', ids: [instance] });
    const [linked] = ok(target, { type: 'paste' });
    expect(node(target, linked!).type).toBe('instance');
    expect(flips(node(target, linked!))).toEqual([true, undefined]);
    expect(svg(target, linked!)).toBe(drawn);
    // Without its symbol the paste brings its own content.
    ok(target, { type: 'deleteNodes', ids: [symbol] });
    const [detached] = ok(target, { type: 'paste' });
    expect(node(target, detached!).type).toBe('frame');
    expect(flips(node(target, detached!))).toEqual([undefined, undefined]);
    expect(svg(target, detached!)).toBe(drawn);
  });

  it('reuses the expansion of a flipped instance until its flips change', () => {
    const target = editor();
    const { instance } = component(target);
    flip(target, [instance], 'horizontal');
    const cache = new ExpansionCache();
    const expand = () => {
      cache.expand(doc(target), instance);
      return cache.computed;
    };
    const first = expand();
    expect(first).toBeGreaterThan(0);
    ok(target, { type: 'nudgeNodes', ids: [instance], dx: 5, dy: 5 });
    expect(expand()).toBe(first);
    flip(target, [instance], 'vertical');
    expect(expand()).toBe(2 * first);
  });

  it('keeps the flips when the variant changes', () => {
    const target = editor();
    const symbols = [0, 100].map((x) => {
      const [box] = ok(target, { type: 'createFrame', frame: f(x, 0, 40, 40) });
      ok(target, { type: 'createSymbol', ids: [box!] });
      return box!;
    });
    const [instance] = ok(target, { type: 'createInstance', symbol: symbols[0]! });
    flip(target, [instance!], 'vertical');
    ok(target, { type: 'combineAsVariants', ids: symbols });
    ok(target, {
      type: 'setVariantProperties',
      updates: symbols.map((id, i) => ({ id, variant: { Size: `S${i}` } })),
    });
    ok(target, { type: 'setInstanceVariant', id: instance!, values: { Size: 'S1' } });
    expect((node(target, instance!) as InstanceNodeV8).symbol).toBe(symbols[1]);
    expect(flips(node(target, instance!))).toEqual([undefined, true]);
  });
});

describe('V67-A06 copied styles and the note', () => {
  it('copies paints as drawn, and leaves no override behind on the same symbol', () => {
    const target = editor();
    const { instance, symbol } = component(target);
    const [second] = ok(target, { type: 'createInstance', symbol });
    flip(target, [instance, second!], 'horizontal');
    const shape = triangle(target, 500);
    ok(target, { type: 'copyStyle', id: instance });
    ok(target, { type: 'pasteStyle', ids: [shape, second!] });
    const drawn = paintOf(target, shape) as Gradient;
    expect(drawn.transform[0]).toBe(-0.8);
    expect(drawn.transform[4]).toBe(0.9);
    expect((node(target, second!) as InstanceNodeV8).overrides).toBeUndefined();
    // A shape's gradient on a flipped instance is stored mirrored back.
    ok(target, { type: 'setFill', ids: [shape], index: 0, patch: { paint: GRADIENT } });
    ok(target, { type: 'copyStyle', id: shape });
    ok(target, { type: 'pasteStyle', ids: [second!] });
    const stored = (node(target, second!) as InstanceNodeV8).overrides![symbol]!.fills![0]!
      .paint as Gradient;
    expect(stored.transform[0]).toBe(-0.8);
    // The colour of a flipped text is style, its flip is not.
    const label = text(target);
    flip(target, [label], 'horizontal');
    const plain = text(target);
    ok(target, { type: 'copyStyle', id: label });
    ok(target, { type: 'pasteStyle', ids: [plain] });
    expect(flips(node(target, plain) as TextNodeV8)).toEqual([undefined, undefined]);
  });

  it('pastes an image style onto a flipped instance as it was drawn (V68-C2)', () => {
    const target = editor();
    const { instance, symbol } = component(target);
    flip(target, [instance], 'horizontal');
    const source = image(target);
    const plain = paintOf(target, source);
    ok(target, { type: 'copyStyle', id: source });
    ok(target, { type: 'pasteStyle', ids: [instance] });
    const stored = () => (node(target, instance) as InstanceNodeV8).overrides![symbol]!.fills![0]!;
    expect(stored().paint).toEqual({ ...plain, flipX: true });
    const shape = triangle(target, 500);
    ok(target, { type: 'copyStyle', id: instance });
    ok(target, { type: 'pasteStyle', ids: [shape] });
    expect(paintOf(target, shape)).toEqual(plain);
    // Another picture for the layer keeps the flip.
    const asset = makeAsset(2, 10, 10);
    ok(target, imageOverrideCommand(doc(target), instance, symbol, asset)!);
    expect(stored().paint).toMatchObject({ image: asset.key, flipX: true });
    expect('flipY' in stored().paint).toBe(false);
  });

  it('leaves an instance as it is when its own style is pasted back', () => {
    const target = editor();
    const { instance, symbol } = component(target);
    // Not the symbol's own paints, and a gradient whose mirror rounds.
    const paint: Gradient = { ...GRADIENT, spread: 'repeat' };
    const stroke = { color: paint, width: 3 };
    ok(target, {
      type: 'setInstanceOverride',
      id: instance,
      node: symbol,
      props: { fills: [fill(paint)] },
    });
    const shape = triangle(target, 500);
    ok(target, { type: 'setStyle', ids: [shape], style: { fill: paint, stroke } });
    flip(target, [instance], 'horizontal');
    ok(target, { type: 'copyStyle', id: instance });
    const before = doc(target);
    ok(target, { type: 'pasteStyle', ids: [instance] });
    expect(doc(target)).toBe(before);
    // The same for a stroke, once it is on the instance.
    ok(target, { type: 'copyStyle', id: shape });
    ok(target, { type: 'pasteStyle', ids: [instance] });
    ok(target, { type: 'copyStyle', id: instance });
    const styled = doc(target);
    expect(styled).not.toBe(before);
    ok(target, { type: 'pasteStyle', ids: [instance] });
    expect(doc(target)).toBe(styled);
  });

  it('notes custom shapes only, through groups and symbols', () => {
    const target = editor();
    const { instance, symbol, img, label } = component(target);
    expect(keepsDirection(doc(target), [instance, symbol, img, label])).toBe(false);
    const custom = { type: 'custom', id: 'c' } as unknown as NodeV8;
    const source = { ...doc(target).nodes[symbol]!, children: ['c'] } as NodeV8;
    const changed = {
      ...doc(target),
      nodes: { ...doc(target).nodes, c: custom, [symbol]: source },
    } as DocumentV8;
    expect(keepsDirection(changed, [instance])).toBe(true);
    expect(FLIP_NOTE).toBe('Custom shapes keep their direction.');
  });
});
