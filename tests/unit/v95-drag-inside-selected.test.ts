import { serializeDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Editor,
  type EditorOptions,
  type Modifiers,
  type PagePoint,
} from '../../packages/editor-core/src/index.js';
import {
  box,
  documentOf,
  frame,
  frameIn,
  ok,
  rect,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-95 contract (docs/plans/viz-v95-drag-inside-selected-contract.md), V95-A01 to A04: a drag from
// a layer inside a selected one moves the selection, and a click there still selects that layer.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const mods = (...names: (keyof Modifiers)[]): Modifiers => ({
  ...none,
  ...Object.fromEntries(names.map((name) => [name, true])),
});
const at = (x: number, y: number): PagePoint => ({ x, y });
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

function editorOf(nodes: readonly Loose[], options: EditorOptions = {}): Editor {
  const target = createEditor({
    document: JSON.parse(JSON.stringify(documentOf(nodes))) as unknown,
    ids: createCounterIdSource('n'),
    ...options,
  });
  ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  ok(target, { type: 'setSnapping', enabled: false });
  return target;
}

type Kind = 'pointerdown' | 'pointermove' | 'pointerup' | 'doubleclick';
function send(target: Editor, kind: Kind, point: PagePoint, modifiers = none): void {
  const result = target.execute({ type: 'input', event: { kind, point, modifiers } });
  if (!result.ok) throw new Error(result.code);
}

/** A press at the first point, a move to each one between, a release at the last. */
function drag(target: Editor, points: readonly PagePoint[], modifiers = none): void {
  send(target, 'pointerdown', points[0]!, modifiers);
  points.slice(1, -1).forEach((point) => send(target, 'pointermove', point, modifiers));
  send(target, 'pointerup', points.at(-1)!, modifiers);
}

const selected = (target: Editor) => target.query({ type: 'selection' });
const scope = (target: Editor) => target.query({ type: 'scope' });
const select = (target: Editor, ...ids: string[]) => ok(target, { type: 'setSelection', ids });
const documentText = (target: Editor) => serializeDocument(target.query({ type: 'document' }));
const placeOf = (target: Editor, id: string) => {
  const { x, y } = frameIn(target, id);
  return [x, y];
};

/**
 * Frame f at 0..200 with a rectangle k, a nested frame n (holding e) and no fill of its own;
 * component c at 300..400, covered by its child m; a rectangle r on the page.
 */
type Extra = Record<string, unknown>;
const scene = (extra: { f?: Extra; k?: Extra } = {}): Loose[] => [
  { ...frame('f', 'p1', box(0, 0, 200, 200), ['k', 'n']), ...extra.f },
  { ...rect('k', 'f', box(20, 20, 60, 60)), ...extra.k },
  frame('n', 'f', box(100, 100, 80, 80), ['e'], { fill: WHITE }),
  rect('e', 'n', box(10, 10, 30, 30)),
  { ...frame('c', 'p1', box(300, 0, 100, 100), ['m'], { fill: WHITE }), type: 'symbol' },
  rect('m', 'c', box(0, 0, 100, 100)),
  rect('r', 'p1', box(500, 0, 50, 50)),
];
const K = at(50, 50);
const E = at(125, 125);
const M = at(350, 50);

describe('V95-A01 a drag from a layer inside a selected one', () => {
  it('moves a selected frame from its child, and the child keeps its place in it', () => {
    const target = editorOf(scene());
    select(target, 'f');
    drag(target, [K, at(60, 55), at(80, 90)]);
    expect(selected(target)).toEqual(['f']);
    expect(placeOf(target, 'f')).toEqual([30, 40]);
    expect(placeOf(target, 'k')).toEqual([20, 20]);
    ok(target, { type: 'undo' });
    expect(placeOf(target, 'f')).toEqual([0, 0]);
    expect(target.query({ type: 'history' }).undoDepth).toBe(0);
  });

  it('moves a selected component that its child covers', () => {
    const target = editorOf(scene());
    select(target, 'c');
    drag(target, [M, at(360, 70)]);
    expect(selected(target)).toEqual(['c']);
    expect(placeOf(target, 'c')).toEqual([310, 20]);
    expect(placeOf(target, 'm')).toEqual([0, 0]);
  });

  it('works from any depth, and with other layers selected beside it', () => {
    const target = editorOf(scene());
    select(target, 'f', 'r');
    drag(target, [E, at(135, 130)]);
    expect(selected(target)).toEqual(['f', 'r']);
    expect(placeOf(target, 'f')).toEqual([10, 5]);
    expect(placeOf(target, 'r')).toEqual([510, 5]);
    expect(placeOf(target, 'e')).toEqual([10, 10]);
  });

  it('gives the document of a drag by the frame itself', () => {
    const inside = editorOf(scene({ f: { fill: WHITE } }));
    const own = editorOf(scene({ f: { fill: WHITE } }));
    [inside, own].forEach((each) => select(each, 'f'));
    drag(inside, [K, at(70, 80)]);
    drag(own, [at(10, 150), at(30, 180)]);
    expect(documentText(inside)).toBe(documentText(own));
  });

  it('without a selected layer above it, a drag moves the child as before', () => {
    const target = editorOf(scene());
    select(target, 'r');
    drag(target, [K, at(60, 55)]);
    expect(selected(target)).toEqual(['k']);
    expect(placeOf(target, 'k')).toEqual([30, 25]);
    expect(placeOf(target, 'f')).toEqual([0, 0]);
    // A selected nested frame already moved from its child: it is the press's target.
    select(target, 'n');
    drag(target, [E, at(127, 126)]);
    expect(selected(target)).toEqual(['n']);
    expect(placeOf(target, 'n')).toEqual([102, 101]);
  });

  it('a locked selected frame does not move, and a locked or hidden child is passed', () => {
    const locked = editorOf(scene({ f: { locked: true } }));
    select(locked, 'f');
    const before = documentText(locked);
    drag(locked, [K, at(70, 80)]);
    expect(documentText(locked)).toBe(before);
    for (const extra of [{ locked: true }, { visible: false }]) {
      // With the child out of the way the press meets the frame's own fill.
      const target = editorOf(scene({ f: { fill: WHITE }, k: extra }));
      select(target, 'f');
      drag(target, [K, at(51, 51)]);
      expect(selected(target)).toEqual(['f']);
      expect(placeOf(target, 'f')).toEqual([1, 1]);
    }
  });
});

describe('V95-A02 a click, and the 4 px before a drag', () => {
  it('a click selects the inner layer, at the release and not before', () => {
    const target = editorOf(scene());
    select(target, 'f');
    send(target, 'pointerdown', K);
    expect(selected(target)).toEqual(['f']);
    send(target, 'pointerup', K);
    expect(selected(target)).toEqual(['k']);
    expect(target.query({ type: 'history' }).undoDepth).toBe(0);
  });

  it('below 4 CSS px at the zoom nothing moves and the release is a click', () => {
    for (const [zoom, near, far] of [
      [1, 3.9, 4],
      [2, 1.9, 2],
      [0.5, 7.9, 8],
    ] as const) {
      const target = editorOf(scene());
      ok(target, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom } });
      select(target, 'f');
      const before = documentText(target);
      send(target, 'pointerdown', K);
      send(target, 'pointermove', at(K.x + near, K.y));
      expect(documentText(target)).toBe(before);
      send(target, 'pointerup', at(K.x + near, K.y));
      expect(documentText(target)).toBe(before);
      expect(selected(target)).toEqual(['k']);

      select(target, 'f');
      drag(target, [K, at(K.x + far, K.y)]);
      expect(selected(target)).toEqual(['f']);
      expect(placeOf(target, 'f')).toEqual([far, 0]);
    }
  });

  it('once it moves it follows the pointer, also back to the press point', () => {
    const target = editorOf(scene());
    select(target, 'f');
    send(target, 'pointerdown', K);
    send(target, 'pointermove', at(70, 50));
    send(target, 'pointermove', at(51, 50));
    expect(placeOf(target, 'f')).toEqual([1, 0]);
    send(target, 'pointerup', at(51, 50));
    expect(selected(target)).toEqual(['f']);
    expect(placeOf(target, 'f')).toEqual([1, 0]);
  });

  it('Escape during the drag puts the frame back and keeps it selected', () => {
    const target = editorOf(scene());
    select(target, 'f');
    const before = documentText(target);
    send(target, 'pointerdown', K);
    send(target, 'pointermove', at(90, 90));
    ok(target, { type: 'input', event: { kind: 'keydown', key: 'Escape', modifiers: none } });
    send(target, 'pointerup', at(90, 90));
    expect(documentText(target)).toBe(before);
    expect(selected(target)).toEqual(['f']);
  });

  it('a double-click on a child of a selected frame still opens the child', () => {
    const target = editorOf(scene());
    select(target, 'f');
    drag(target, [E, E]);
    drag(target, [E, E]);
    send(target, 'doubleclick', E);
    expect([selected(target), scope(target)]).toEqual([['e'], 'n']);
  });
});

describe('V95-A03 with keys', () => {
  it('Shift toggles the inner layer as before', () => {
    const target = editorOf(scene());
    const before = editorOf(scene(), { platform: 'mac' });
    for (const each of [target, before]) {
      select(each, 'f');
      drag(each, [K, at(70, 80)], mods('shift'));
    }
    expect(placeOf(target, 'f')).toEqual([0, 0]);
    expect(selected(target)).toEqual(selected(before));
    expect(documentText(target)).toBe(documentText(before));
  });

  it('an Alt-drag copies the selected frame; an Alt-click cycles as before', () => {
    const target = editorOf(scene());
    select(target, 'f');
    const count = () => Object.keys(target.query({ type: 'document' }).nodes).length;
    const nodes = count();
    send(target, 'pointerdown', K, mods('alt'));
    send(target, 'pointermove', at(K.x + 3, K.y), mods('alt'));
    expect(count()).toBe(nodes);
    send(target, 'pointermove', at(K.x + 300, K.y + 300), mods('alt'));
    send(target, 'pointerup', at(K.x + 300, K.y + 300), mods('alt'));
    const [copy] = selected(target);
    expect(copy).not.toBe('f');
    expect(target.query({ type: 'node', id: copy! })!.type).toBe('frame');
    expect(placeOf(target, copy!)).toEqual([300, 300]);
    expect(placeOf(target, 'f')).toEqual([0, 0]);
    expect(count()).toBe(nodes + 4);

    const click = editorOf(scene());
    select(click, 'f');
    drag(click, [K, at(K.x + 2, K.y)], mods('alt'));
    expect(selected(click)).toEqual(['k']);
    expect(Object.keys(click.query({ type: 'document' }).nodes)).toHaveLength(nodes);
  });

  it('a Ctrl-drag moves the selected frame without snapping; a Ctrl+click takes the child', () => {
    const target = editorOf(scene());
    ok(target, { type: 'setSnapping', enabled: true });
    select(target, 'f');
    drag(target, [K, at(53, 50), at(60.5, 50)], mods('ctrl'));
    expect(selected(target)).toEqual(['f']);
    expect(placeOf(target, 'f')).toEqual([10.5, 0]);
    drag(target, [at(60, 60), at(60, 60)], mods('ctrl'));
    expect(selected(target)).toEqual(['k']);
  });
});

describe('V95-A04 scope and small boxes', () => {
  it('leaves a scope that does not hold the pressed layer, at the press', () => {
    const target = editorOf(scene());
    ok(target, { type: 'setScope', id: 'n' });
    select(target, 'c');
    send(target, 'pointerdown', M);
    expect(scope(target)).toBeNull();
    send(target, 'pointermove', at(360, 50));
    send(target, 'pointerup', at(360, 50));
    expect(selected(target)).toEqual(['c']);
    expect(placeOf(target, 'c')).toEqual([310, 0]);
  });

  it('keeps a scope that holds the pressed layer, and moves the selected scope frame', () => {
    const target = editorOf(scene());
    ok(target, { type: 'setScope', id: 'n' });
    select(target, 'n');
    drag(target, [E, at(130, 125)]);
    expect([selected(target), scope(target)]).toEqual([['n'], 'n']);
    expect(placeOf(target, 'n')).toEqual([105, 100]);
  });

  it('on a box too small for its handles a press on the child moves the frame', () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 16, 16), ['k']),
      rect('k', 'f', box(0, 0, 16, 16)),
    ]);
    select(target, 'f');
    // Within reach of the handle in the middle of the left side.
    drag(target, [at(2, 8), at(12, 8)]);
    expect(selected(target)).toEqual(['f']);
    expect(frameIn(target, 'f')).toMatchObject({ x: 10, y: 0, width: 16, height: 16 });
  });

  it('a drop on another frame moves the selected frame into it, not its child', () => {
    const target = editorOf(
      [
        frame('f', 'p1', box(0, 0, 50, 50), ['k']),
        rect('k', 'f', box(0, 0, 50, 50)),
        frame('g', 'p1', box(200, 0, 300, 300), [], { fill: WHITE }),
      ],
      { adoptIntoFrames: true },
    );
    select(target, 'f');
    drag(target, [at(25, 25), at(100, 100), at(325, 125)]);
    expect(target.query({ type: 'node', id: 'f' })!.parent).toBe('g');
    expect(target.query({ type: 'node', id: 'k' })!.parent).toBe('f');
    expect(selected(target)).toEqual(['f']);
  });
});
