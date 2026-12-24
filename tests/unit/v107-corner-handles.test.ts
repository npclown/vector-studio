import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Editor,
  type Modifiers,
  type NodeV8,
  type PagePoint,
} from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';
import {
  box,
  documentOf,
  frame,
  ok,
  rect,
  text,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-107 contract (docs/plans/viz-v107-corner-handles-contract.md), V107-A01 to A04: the handles
// inside the corners of a selected rectangle, frame or component, and the drag that rounds them.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const alt: Modifiers = { ...none, alt: true };
const ctrl: Modifiers = { ...none, ctrl: true };
const at = (x: number, y: number): PagePoint => ({ x, y });
const plus = (p: PagePoint, x: number, y: number) => at(p.x + x, p.y + y);
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

/**
 * Rectangle r at (100, 100), 200 × 100; frame f at (400, 0), 200 × 200, covered by its layer k;
 * component c at (700, 0); a square q of 100 at (0, 300), fully rounded; an ellipse e, a text t
 * and a small rectangle s of 40.
 */
const scene = (extra: Record<string, Record<string, unknown>> = {}): Loose[] =>
  [
    rect('r', 'p1', box(100, 100, 200, 100)),
    frame('f', 'p1', box(400, 0, 200, 200), ['k'], { fill: WHITE }),
    rect('k', 'f', box(0, 0, 200, 200)),
    { ...frame('c', 'p1', box(700, 0, 100, 100), [], { fill: WHITE }), type: 'symbol' },
    rect('q', 'p1', box(0, 300, 100, 100), { cornerRadii: [50, 50, 50, 50] }),
    { ...rect('e', 'p1', box(0, 600, 100, 100)), type: 'ellipse', cornerRadii: undefined },
    text('t', 'p1', box(300, 600, 100, 100), 'word'),
    rect('s', 'p1', box(900, 0, 40, 200)),
  ].map((node) => {
    const merged: Loose = { ...node, ...extra[node.id] };
    if (merged.cornerRadii === undefined) delete merged.cornerRadii;
    return merged;
  });

function editorOf(nodes: readonly Loose[] = scene()): Editor {
  const target = createEditor({
    document: JSON.parse(JSON.stringify(documentOf(nodes))) as unknown,
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
  ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  ok(target, { type: 'setSnapping', enabled: false });
  return target;
}

type Kind = 'pointerdown' | 'pointermove' | 'pointerup';
function send(target: Editor, kind: Kind, point: PagePoint, modifiers = none): void {
  const result = target.execute({ type: 'input', event: { kind, point, modifiers } });
  if (!result.ok) throw new Error(result.code);
}
/** A press at the first point, a move to each later one, a release at the last. */
function drag(target: Editor, points: readonly PagePoint[], modifiers = none): void {
  send(target, 'pointerdown', points[0]!, modifiers);
  points.slice(1).forEach((point) => send(target, 'pointermove', point, modifiers));
  send(target, 'pointerup', points.at(-1)!, modifiers);
}
const key = (target: Editor, kind: 'keydown' | 'keyup', name: string, modifiers: Modifiers) =>
  target.execute({ type: 'input', event: { kind, key: name, modifiers } });

const select = (target: Editor, ...ids: string[]) => ok(target, { type: 'setSelection', ids });
const selected = (target: Editor) => target.query({ type: 'selection' });
const handles = (target: Editor) => target.query({ type: 'cornerHandles' });
const node = (target: Editor, id: string) => target.query({ type: 'document' }).nodes[id]!;
const radii = (target: Editor, id: string) =>
  (node(target, id) as Extract<NodeV8, { type: 'rectangle' }>).cornerRadii;
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
const zoom = (target: Editor, value: number) =>
  ok(target, { type: 'setViewport', camera: { position: at(0, 0), zoom: value } });

describe('V107-A01 the handles', () => {
  it('lie 16 screen pixels inside square corners', () => {
    const target = editorOf();
    select(target, 'r');
    expect(handles(target)).toEqual({
      id: 'r',
      points: [at(116, 116), at(284, 116), at(284, 184), at(116, 184)],
      radii: [0, 0, 0, 0],
      max: 50,
    });
    zoom(target, 2);
    expect(handles(target)!.points).toEqual([
      at(108, 108),
      at(292, 108),
      at(292, 192),
      at(108, 192),
    ]);
  });

  it('lie at the centres of round corners, with the radii as drawn', () => {
    const target = editorOf(scene({ r: { cornerRadii: [30, 0, 40, 20] } }));
    select(target, 'r');
    expect(handles(target)).toMatchObject({
      points: [at(130, 130), at(284, 116), at(260, 160), at(120, 180)],
      radii: [30, 0, 40, 20],
    });
    // Radii above the limit are drawn smaller, and the handles meet.
    const high = editorOf(scene({ r: { cornerRadii: [100, 100, 100, 100] } }));
    select(high, 'r');
    expect(handles(high)).toEqual({
      id: 'r',
      points: [at(150, 150), at(250, 150), at(250, 150), at(150, 150)],
      radii: [50, 50, 50, 50],
      max: 50,
    });
  });

  it('keep a radius above half the shorter side that is drawn so', () => {
    const target = editorOf(scene({ r: { cornerRadii: [80, 0, 0, 0] } }));
    select(target, 'r');
    expect(handles(target)).toMatchObject({ radii: [80, 0, 0, 0], max: 50 });
    expect(handles(target)!.points[0]).toEqual(at(180, 180));
  });

  it('need 64 screen pixels on both sides', () => {
    const target = editorOf(scene({ s: { frame: box(900, 0, 64, 200) } }));
    select(target, 's');
    expect(handles(target)).not.toBeNull();
    const under = editorOf(scene({ s: { frame: box(900, 0, 63.9, 200) } }));
    select(under, 's');
    expect(handles(under)).toBeNull();
    zoom(under, 64 / 63.9);
    expect(handles(under)).not.toBeNull();
  });

  it('exist for a frame and a component', () => {
    const target = editorOf(scene({ f: { cornerRadii: [20, 20, 20, 20] } }));
    select(target, 'f');
    expect(handles(target)).toMatchObject({ id: 'f', radii: [20, 20, 20, 20], max: 100 });
    expect(handles(target)!.points[0]).toEqual(at(420, 20));
    select(target, 'c');
    expect(handles(target)).toMatchObject({ id: 'c', radii: [0, 0, 0, 0], max: 50 });
  });

  it('follow a rotated node in a rotated parent', () => {
    const target = editorOf(
      scene({ f: { rotation: 0.5 }, k: { rotation: 0.3, frame: box(20, 30, 150, 100) } }),
    );
    select(target, 'k');
    const { corners } = target.query({ type: 'handles' })!;
    const [tl, tr, , bl] = corners;
    const along = at((tr.x - tl.x) / 150, (tr.y - tl.y) / 150);
    const down = at((bl.x - tl.x) / 100, (bl.y - tl.y) / 100);
    const { points } = handles(target)!;
    expect(points[0].x).toBeCloseTo(tl.x + 16 * (along.x + down.x), 9);
    expect(points[0].y).toBeCloseTo(tl.y + 16 * (along.y + down.y), 9);
    expect(points[2].x).toBeCloseTo(corners[2].x - 16 * (along.x + down.x), 9);
    expect(points[2].y).toBeCloseTo(corners[2].y - 16 * (along.y + down.y), 9);
  });

  it('are absent where the contract says', () => {
    const target = editorOf();
    expect(handles(target)).toBeNull();
    select(target, 'r', 'q');
    expect(handles(target)).toBeNull();
    for (const id of ['e', 't', 's']) {
      select(target, id);
      expect(handles(target)).toBeNull();
    }
    // The small one gets them after zooming in, the large one loses them after zooming out.
    zoom(target, 2);
    expect(handles(target)).not.toBeNull();
    select(target, 'r');
    zoom(target, 0.5);
    expect(handles(target)).toBeNull();
    zoom(target, 1);
    const [instance] = ok(target, { type: 'createInstance', symbol: 'c' });
    select(target, instance!);
    expect(handles(target)).toBeNull();
    select(target, 'r');
    ok(target, { type: 'setLayerState', ids: ['r'], locked: true });
    expect(handles(target)).toBeNull();
    ok(target, { type: 'setLayerState', ids: ['r'], locked: false });
    expect(handles(target)).not.toBeNull();
    ok(target, { type: 'setTool', tool: 'rectangle' });
    expect(handles(target)).toBeNull();
    ok(target, { type: 'setTool', tool: 'select' });
    // A layer in a locked frame.
    ok(target, { type: 'setLayerState', ids: ['f'], locked: true });
    select(target, 'k');
    expect(handles(target)).toBeNull();
  });

  it('are absent in gradient edit, crop and text edit mode', () => {
    const paint = {
      kind: 'linear',
      transform: [1, 0, 0, 1, 0, 0],
      stops: [
        { offset: 0, color: WHITE },
        { offset: 1, color: { r: 0, g: 0, b: 0, a: 1 } },
      ],
      spread: 'pad',
    } as const;
    const target = editorOf();
    ok(target, { type: 'setStyle', ids: ['r'], style: { fill: paint } });
    select(target, 'r');
    expect(handles(target)).not.toBeNull();
    ok(target, { type: 'enterGradientEdit', id: 'r', paint: { kind: 'fill', index: 0 } });
    expect(handles(target)).toBeNull();
    ok(target, { type: 'exitGradientEdit' });
    expect(handles(target)).not.toBeNull();
    ok(target, { type: 'setImageFill', ids: ['r'], asset: makeAsset(1, 200, 100) });
    ok(target, { type: 'enterImageCrop', id: 'r' });
    expect(selected(target)).toEqual(['r']);
    expect(handles(target)).toBeNull();
    ok(target, { type: 'exitImageCrop' });
    expect(handles(target)).not.toBeNull();
    ok(target, { type: 'enterTextEdit', id: 't' });
    expect(handles(target)).toBeNull();
  });
});

describe('V107-A02 the press', () => {
  it('rounds instead of moving, also over a layer of a selected frame and with the deep key', () => {
    const target = editorOf();
    select(target, 'r');
    drag(target, [at(116, 116), at(126, 126)]);
    expect(radii(target, 'r')).toEqual([10, 10, 10, 10]);
    expect(node(target, 'r').frame).toEqual(box(100, 100, 200, 100));

    for (const modifiers of [none, ctrl]) {
      const framed = editorOf();
      select(framed, 'f');
      drag(framed, [at(416, 16), at(440, 40)], modifiers);
      expect(radii(framed, 'f')).toEqual([24, 24, 24, 24]);
      expect(node(framed, 'f').frame).toEqual(box(400, 0, 200, 200));
      expect(node(framed, 'k').frame).toEqual(box(0, 0, 200, 200));
      expect(selected(framed)).toEqual(['f']);
    }
  });

  it('leaves the resize handles, the rotate zones and the rest of the layer alone', () => {
    const target = editorOf();
    select(target, 'r');
    drag(target, [at(100, 100), at(90, 90)]);
    expect(node(target, 'r').frame.width).toBeCloseTo(210, 9);
    expect(node(target, 'r').frame.height).toBeCloseTo(110, 9);
    expect(radii(target, 'r')).toEqual([0, 0, 0, 0]);
    ok(target, { type: 'undo' });
    drag(target, [at(90, 90), at(90, 110)]);
    expect(node(target, 'r').rotation).not.toBe(0);
    expect(radii(target, 'r')).toEqual([0, 0, 0, 0]);
    ok(target, { type: 'undo' });
    // Nine pixels from a handle the layer moves.
    drag(target, [at(125, 116), at(135, 126)]);
    expect(node(target, 'r').frame).toEqual(box(110, 110, 200, 100));
    expect(radii(target, 'r')).toEqual([0, 0, 0, 0]);
    // A layer of a selected frame, away from the handles, still moves the frame (V-95).
    select(target, 'f');
    drag(target, [at(500, 100), at(520, 100)]);
    expect(node(target, 'f').frame).toEqual(box(420, 0, 200, 200));
  });

  it('reaches 8 screen pixels, and takes the nearer of two handles', () => {
    const target = editorOf();
    select(target, 'r');
    drag(target, [at(124, 116), at(134, 126)]);
    expect(radii(target, 'r')).toEqual([10, 10, 10, 10]);
    ok(target, { type: 'undo' });
    drag(target, [at(124.1, 116), at(134.1, 126)]);
    expect(radii(target, 'r')).toEqual([0, 0, 0, 0]);
    expect(node(target, 'r').frame).toEqual(box(110, 110, 200, 100));
    zoom(target, 2);
    drag(target, [at(114.1, 126), at(124.1, 136)]);
    expect(radii(target, 'r')).toEqual([0, 0, 0, 0]);
    // Handles 8 apart at (128, 128) and (136, 128): a press between them takes the nearer one.
    for (const [x, corner] of [
      [131, 0],
      [133, 1],
    ] as const) {
      const near = editorOf(
        scene({ s: { frame: box(100, 100, 64, 200), cornerRadii: [28, 28, 28, 28] } }),
      );
      select(near, 's');
      expect(handles(near)!.points.slice(0, 2)).toEqual([at(128, 128), at(136, 128)]);
      // Toward the top-left corner: its radius shrinks, the top-right one's grows to its limit.
      drag(near, [at(x, 128), at(x - 10, 118)], alt);
      const expected = [28, 28, 28, 28];
      expected[corner] = corner === 0 ? 18 : 28;
      expect(radii(near, 's')).toEqual(expected);
      expect(depth(near)).toBe(corner === 0 ? 1 : 0);
    }
  });

  it('takes, of handles at one place, the one whose corner the pointer is toward', () => {
    for (const [dx, dy, corner] of [
      [-3, -3, 0],
      [3, -3, 1],
      [3, 3, 2],
      [-3, 3, 3],
    ] as const) {
      const target = editorOf();
      select(target, 'q');
      const from = at(50 + dx, 350 + dy);
      // Twenty units toward the corner.
      drag(target, [from, plus(from, Math.sign(dx) * 20, Math.sign(dy) * 20)], alt);
      const expected = [50, 50, 50, 50];
      expected[corner] = 30;
      expect(radii(target, 'q')).toEqual(expected);
    }
  });
});

describe('V107-A03 the drag', () => {
  it('projects the movement on the diagonal and rounds to whole units', () => {
    const target = editorOf();
    select(target, 'r');
    send(target, 'pointerdown', at(116, 116));
    send(target, 'pointermove', at(126, 116));
    expect(radii(target, 'r')).toEqual([5, 5, 5, 5]);
    send(target, 'pointermove', at(123, 116));
    expect(radii(target, 'r')).toEqual([4, 4, 4, 4]);
    send(target, 'pointermove', at(116.6, 116));
    expect(radii(target, 'r')).toEqual([0, 0, 0, 0]);
    // Across the diagonal nothing changes.
    send(target, 'pointermove', at(136, 96));
    expect(radii(target, 'r')).toEqual([0, 0, 0, 0]);
    send(target, 'pointermove', at(146, 146));
    expect(radii(target, 'r')).toEqual([30, 30, 30, 30]);
    send(target, 'pointerup', at(146, 146));
    expect(handles(target)!.points[0]).toEqual(at(130, 130));
    // The other corners point the other way.
    drag(target, [at(270, 130), at(280, 120)]);
    expect(radii(target, 'r')).toEqual([20, 20, 20, 20]);
    drag(target, [at(280, 180), at(270, 170)]);
    expect(radii(target, 'r')).toEqual([30, 30, 30, 30]);
    drag(target, [at(130, 170), at(120, 180)]);
    expect(radii(target, 'r')).toEqual([20, 20, 20, 20]);
  });

  it('stays within 0 and half the shorter side', () => {
    const target = editorOf();
    select(target, 'r');
    send(target, 'pointerdown', at(116, 116));
    send(target, 'pointermove', at(400, 400));
    expect(radii(target, 'r')).toEqual([50, 50, 50, 50]);
    send(target, 'pointermove', at(0, 0));
    expect(radii(target, 'r')).toEqual([0, 0, 0, 0]);
    send(target, 'pointerup', at(0, 0));
    // An odd side: the limit is not whole.
    const odd = editorOf(scene({ r: { frame: box(100, 100, 200, 75) } }));
    select(odd, 'r');
    drag(odd, [at(116, 116), at(300, 300)]);
    expect(radii(odd, 'r')).toEqual([37.5, 37.5, 37.5, 37.5]);
    expect(depth(odd)).toBe(1);
    // From there a small movement inward changes nothing.
    drag(odd, [at(137.5, 137.5), at(137.9, 137.9)]);
    expect(depth(odd)).toBe(1);
  });

  it('works in the axes of a rotated layer in a rotated frame, and on a component', () => {
    const part = editorOf();
    select(part, 'c');
    drag(part, [at(716, 16), at(726, 26)]);
    expect(radii(part, 'c')).toEqual([10, 10, 10, 10]);

    const target = editorOf(
      scene({
        f: { rotation: Math.PI / 2, children: ['k', 'r'] },
        r: { parent: 'f', frame: box(0, 0, 200, 100), rotation: 0.4 },
      }),
    );
    select(target, 'r');
    const { points } = handles(target)!;
    const [from, , opposite] = points;
    const length = Math.hypot(opposite.x - from.x, opposite.y - from.y);
    // Along the corner's diagonal: 12 units on both of the layer's axes.
    const step = (12 * Math.SQRT2) / length;
    drag(target, [from, plus(from, (opposite.x - from.x) * step, (opposite.y - from.y) * step)]);
    // A diagonal of a box that is not square is not the corner's own, so compare by projection.
    const [value] = radii(target, 'r');
    expect(radii(target, 'r')).toEqual([value, value, value, value]);
    const own = { x: 1, y: 1 };
    const boxDiagonal = { x: 200 - 32, y: 100 - 32 };
    const expected = Math.round(
      ((12 * Math.SQRT2) / Math.hypot(boxDiagonal.x, boxDiagonal.y)) *
        ((boxDiagonal.x * own.x + boxDiagonal.y * own.y) / 2),
    );
    expect(value).toBe(expected);
    expect(expected).toBeGreaterThan(0);
  });

  it('changes one corner with Alt, pressed and released during the drag', () => {
    const target = editorOf(scene({ r: { cornerRadii: [0, 8, 0, 4] } }));
    select(target, 'r');
    send(target, 'pointerdown', at(284, 184));
    send(target, 'pointermove', at(264, 164));
    expect(radii(target, 'r')).toEqual([20, 20, 20, 20]);
    key(target, 'keydown', 'Alt', alt);
    expect(radii(target, 'r')).toEqual([0, 8, 20, 4]);
    key(target, 'keyup', 'Alt', none);
    expect(radii(target, 'r')).toEqual([20, 20, 20, 20]);
    key(target, 'keydown', 'Alt', alt);
    send(target, 'pointerup', at(264, 164), alt);
    expect(radii(target, 'r')).toEqual([0, 8, 20, 4]);
    expect(depth(target)).toBe(1);
    // Before the pointer has moved Alt changes nothing.
    send(target, 'pointerdown', at(264, 164), alt);
    key(target, 'keyup', 'Alt', none);
    expect(radii(target, 'r')).toEqual([0, 8, 20, 4]);
    send(target, 'pointerup', at(264, 164));
    expect(depth(target)).toBe(1);
  });

  it('drops the field of a frame dragged back to square', () => {
    const target = editorOf(scene({ f: { cornerRadii: [10, 10, 10, 10] } }));
    select(target, 'f');
    drag(target, [at(416, 16), at(390, -10)]);
    expect('cornerRadii' in node(target, 'f')).toBe(false);
    expect(depth(target)).toBe(1);
  });

  it('records one step per drag, and none for a drag out and back or a cancelled one', () => {
    const target = editorOf(scene({ r: { cornerRadii: [6, 0, 0, 0] } }));
    select(target, 'r');
    const before = target.query({ type: 'document' });
    drag(target, [at(116, 116), at(140, 140), at(116, 116)]);
    expect(target.query({ type: 'document' })).toBe(before);
    expect(depth(target)).toBe(0);
    // A movement too small to change the value leaves the other corners as they are.
    drag(target, [at(116, 116), at(120, 120), at(116.4, 116.4)]);
    expect(radii(target, 'r')).toEqual([6, 0, 0, 0]);
    expect(depth(target)).toBe(0);
    send(target, 'pointerdown', at(116, 116));
    send(target, 'pointermove', at(140, 140));
    expect(radii(target, 'r')).toEqual([30, 30, 30, 30]);
    key(target, 'keydown', 'Escape', none);
    expect(target.query({ type: 'document' })).toBe(before);
    send(target, 'pointerup', at(140, 140));
    expect(depth(target)).toBe(0);
    drag(target, [at(116, 116), at(120, 120), at(130, 130), at(140, 140)]);
    expect(radii(target, 'r')).toEqual([30, 30, 30, 30]);
    expect(depth(target)).toBe(1);
    ok(target, { type: 'undo' });
    expect(target.query({ type: 'document' })).toBe(before);
  });
});

describe('V107-A03 radii that are not whole or above the limits', () => {
  it('restores them after a drag out and back, and across the diagonal', () => {
    for (const stored of [
      [10.4, 10.4, 10.4, 10.4],
      [10.5, 10.5, 10.5, 10.5],
      [80, 0, 0, 0],
      [90, 30, 60, 20],
      [999, 999, 999, 999],
    ]) {
      for (const modifiers of [none, alt]) {
        const target = editorOf(scene({ r: { cornerRadii: stored } }));
        select(target, 'r');
        const before = target.query({ type: 'document' });
        const from = handles(target)!.points[0];
        drag(target, [from, plus(from, 20, 20), from], modifiers);
        expect(target.query({ type: 'document' })).toBe(before);
        drag(target, [from, plus(from, 20, 20), plus(from, 9, -9)], modifiers);
        expect(target.query({ type: 'document' })).toBe(before);
        // Under half a unit along the diagonal.
        drag(target, [from, plus(from, 20, 20), plus(from, 0.4, 0.4)], modifiers);
        expect(target.query({ type: 'document' })).toBe(before);
        expect(depth(target)).toBe(0);
      }
    }
  });

  it('rounds from a radius that is not whole', () => {
    const target = editorOf(scene({ r: { cornerRadii: [10.4, 10.4, 10.4, 10.4] } }));
    select(target, 'r');
    send(target, 'pointerdown', at(116, 116));
    send(target, 'pointermove', at(126, 126));
    expect(radii(target, 'r')).toEqual([20, 20, 20, 20]);
    send(target, 'pointermove', at(115.4, 115.4));
    expect(radii(target, 'r')).toEqual([10, 10, 10, 10]);
    send(target, 'pointermove', at(116.5, 116.5));
    expect(radii(target, 'r')).toEqual([11, 11, 11, 11]);
    send(target, 'pointerup', at(116.5, 116.5));
  });

  it('with Alt, writes what is drawn and stops at the neighbours', () => {
    // A pill by a large number: the corner follows the pointer, the others keep their look.
    for (const stored of [100, 999]) {
      const target = editorOf(scene({ r: { cornerRadii: [stored, stored, stored, stored] } }));
      select(target, 'r');
      drag(target, [at(150, 150), at(140, 140)], alt);
      expect(radii(target, 'r')).toEqual([40, 50, 50, 50]);
      expect(handles(target)!.points[0]).toEqual(at(140, 140));
      expect(handles(target)!.radii).toEqual([40, 50, 50, 50]);
    }
    // Alone a corner passes half the shorter side, up to the arcs of its neighbours.
    const target = editorOf(scene({ r: { cornerRadii: [80, 30, 0, 10] } }));
    select(target, 'r');
    drag(target, [at(180, 180), at(176, 176)], alt);
    expect(radii(target, 'r')).toEqual([76, 30, 0, 10]);
    drag(target, [at(176, 176), at(300, 300)], alt);
    expect(radii(target, 'r')).toEqual([90, 30, 0, 10]);
    // Without Alt all four come to half the shorter side at most.
    drag(target, [at(184, 184), at(180, 180)]);
    expect(radii(target, 'r')).toEqual([50, 50, 50, 50]);
  });

  it('drags a corner as large as the box back by its handle', () => {
    for (const [width, handle] of [
      [100, at(184, 184)],
      [200, at(184, 184)],
      [300, at(184, 184)],
    ] as const) {
      const target = editorOf(scene({ r: { frame: box(100, 100, width, 100) } }));
      select(target, 'r');
      drag(target, [at(116, 116), at(400, 400)], alt);
      expect(radii(target, 'r')).toEqual([100, 0, 0, 0]);
      // 16 pixels from the far sides, not on their resize handles.
      expect(handles(target)!.points[0]).toEqual(handle);
      drag(target, [plus(handle, -3, -3), plus(handle, -23, -23)], alt);
      expect(radii(target, 'r')).toEqual([80, 0, 0, 0]);
      expect(node(target, 'r').frame).toEqual(box(100, 100, width, 100));
      expect(depth(target)).toBe(2);
    }
    // On a square it lies on the opposite corner's handle; the far side of it takes that one.
    const square = editorOf(scene({ q: { cornerRadii: [100, 0, 0, 0] } }));
    select(square, 'q');
    expect(handles(square)!.points[0]).toEqual(handles(square)!.points[2]);
    drag(square, [at(87, 387), at(77, 377)], alt);
    expect(radii(square, 'q')).toEqual([100, 0, 10, 0]);
    // Exactly on that place the larger corner is taken, whichever comes first.
    for (const stored of [
      [100, 0, 0, 0],
      [0, 0, 100, 0],
    ]) {
      const exact = editorOf(scene({ q: { cornerRadii: stored } }));
      select(exact, 'q');
      const large = stored.indexOf(100);
      const from = handles(exact)!.points[large]!;
      const out = large === 0 ? -10 : 10;
      drag(exact, [from, plus(from, out, out)], alt);
      expect(radii(exact, 'q')).toEqual(stored.map((radius) => (radius === 100 ? 90 : 0)));
    }
    // Stored so, and without Alt.
    const target = editorOf(scene({ q: { cornerRadii: [100, 0, 0, 0] } }));
    select(target, 'q');
    drag(target, [at(81, 381), at(71, 371)]);
    expect(radii(target, 'q')).toEqual([50, 50, 50, 50]);
    expect(node(target, 'q').frame).toEqual(box(0, 300, 100, 100));
  });

  it('records no step for an Alt-drag outward at the limit, from limited radii too', () => {
    const target = editorOf(scene({ r: { cornerRadii: [90, 30, 60, 20] } }));
    select(target, 'r');
    const before = target.query({ type: 'document' });
    const drawn = handles(target)!.radii;
    const grown: number[] = [];
    for (const index of [0, 1, 2, 3]) {
      const from = handles(target)!.points[index]!;
      const inward = [
        [20, 20],
        [-20, 20],
        [-20, -20],
        [20, -20],
      ][index]!;
      drag(target, [from, plus(from, inward[0]!, inward[1]!)], alt);
      // A corner that already meets a neighbour stays; another grows by a visible amount.
      if (target.query({ type: 'document' }) !== before) {
        expect(radii(target, 'r')[index]! - drawn[index]!).toBeGreaterThan(0.5);
        ok(target, { type: 'undo' });
        grown.push(index);
      }
      expect(target.query({ type: 'document' })).toBe(before);
    }
    expect(grown).toEqual([1, 2]);
    // The two corners that meet a neighbour on both sides cannot grow: no step at all.
    const tight = editorOf(scene({ r: { cornerRadii: [999, 999, 999, 999] } }));
    select(tight, 'r');
    drag(tight, [at(150, 150), at(170, 170)], alt);
    expect(depth(tight)).toBe(0);
    // Sides whose limits differ from the limited radii by rounding, with and without Alt.
    for (const [side, modifiers] of [
      [126, alt],
      [125, none],
      [127, alt],
      [67, none],
    ] as const) {
      const pill = editorOf(
        scene({ r: { frame: box(100, 100, side, side), cornerRadii: [999, 999, 999, 999] } }),
      );
      select(pill, 'r');
      const stored = pill.query({ type: 'document' });
      const from = handles(pill)!.points[0];
      drag(pill, [plus(from, -2, -2), plus(from, 18, 18)], modifiers);
      expect(pill.query({ type: 'document' })).toBe(stored);
      expect(depth(pill)).toBe(0);
    }
  });

  it('keeps the other corners when rounding puts a limit a hair under zero', () => {
    const target = editorOf(
      scene({ r: { frame: box(100, 100, 121, 188), cornerRadii: [211, 0, 151, 0] } }),
    );
    select(target, 'r');
    const { points, radii: drawn } = handles(target)!;
    const from = points[1];
    send(target, 'pointerdown', from);
    send(target, 'pointermove', plus(from, -20, 20));
    expect(radii(target, 'r')).toEqual([20, 20, 20, 20]);
    expect(drawn[0]).toBeGreaterThan(121);
    send(target, 'pointermove', plus(from, -21, 21), alt);
    send(target, 'pointerup', plus(from, -21, 21), alt);
    // Alone, the top-right corner has no room beside the top-left one: nothing changes.
    expect(radii(target, 'r')).toEqual([211, 0, 151, 0]);
    expect(depth(target)).toBe(0);
  });

  it('changes nothing within 4 screen pixels of the press', () => {
    const target = editorOf();
    select(target, 'r');
    send(target, 'pointerdown', at(116, 116));
    send(target, 'pointermove', at(118.5, 118.5));
    expect(radii(target, 'r')).toEqual([0, 0, 0, 0]);
    send(target, 'pointermove', at(119, 119));
    expect(radii(target, 'r')).toEqual([3, 3, 3, 3]);
    send(target, 'pointerup', at(119, 119));
    expect(depth(target)).toBe(1);
    zoom(target, 2);
    send(target, 'pointerdown', at(108, 108));
    send(target, 'pointermove', at(109, 109));
    expect(radii(target, 'r')).toEqual([3, 3, 3, 3]);
    send(target, 'pointermove', at(110, 110));
    expect(radii(target, 'r')).toEqual([5, 5, 5, 5]);
    send(target, 'pointerup', at(110, 110));
    expect(depth(target)).toBe(2);
  });
});

describe('V107-A04 a click on a handle', () => {
  it('selects the layer under it in a selected frame', () => {
    const target = editorOf();
    select(target, 'f');
    drag(target, [at(416, 16)]);
    expect(selected(target)).toEqual(['k']);
    expect(depth(target)).toBe(0);
  });

  it('selects it when the pointer slips, and acts with Shift and the deep key as beside it', () => {
    const target = editorOf();
    select(target, 'f');
    send(target, 'pointerdown', at(416, 16));
    send(target, 'pointermove', at(418, 18));
    send(target, 'pointerup', at(418.5, 18.5));
    expect(selected(target)).toEqual(['k']);
    expect(radii(target, 'f')).toBeUndefined();
    expect(depth(target)).toBe(0);
    for (const modifiers of [{ ...none, shift: true }, ctrl, alt]) {
      const [on, beside] = [at(416, 16), at(450, 50)].map((point) => {
        const probe = editorOf();
        select(probe, 'f');
        drag(probe, [point], modifiers);
        return [selected(probe), probe.query({ type: 'scope' }), depth(probe)];
      });
      expect(on).toEqual(beside);
    }
  });

  it('keeps a selected rectangle, and clears the selection on a frame without a fill', () => {
    const target = editorOf(scene({ f: { fill: null }, k: { frame: box(50, 50, 100, 100) } }));
    select(target, 'r');
    drag(target, [at(116, 116)]);
    expect(selected(target)).toEqual(['r']);
    select(target, 'f');
    drag(target, [at(416, 16)]);
    expect(selected(target)).toEqual([]);
    expect(depth(target)).toBe(0);
  });
});
