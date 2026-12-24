import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Editor,
  type PagePoint,
} from '../../packages/editor-core/src/index.js';
import {
  box,
  documentOf,
  frame,
  nodeIn,
  ok,
  rect,
  type Box,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-84 contract (docs/plans/viz-v84-clip-content-contract.md), V84-A05: which container takes a
// node that is drawn, dropped or nudged at an open frame (V84-E3).

const OPEN = { clipContent: false };
const none = { shift: false, alt: false, meta: false, ctrl: false };
const at = (x: number, y: number): PagePoint => ({ x, y });

function editorOf(nodes: readonly Loose[]): Editor {
  const target = createEditor({
    document: JSON.parse(JSON.stringify(documentOf(nodes))) as unknown,
    ids: createCounterIdSource('n'),
    adoptIntoFrames: true,
  });
  ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  ok(target, { type: 'setSnapping', enabled: false });
  return target;
}

function drag(target: Editor, from: PagePoint, to: PagePoint, alt = false): void {
  const modifiers = { ...none, alt };
  const send = (kind: 'pointerdown' | 'pointermove' | 'pointerup', point: PagePoint) =>
    ok(target, { type: 'input', event: { kind, point, modifiers } });
  send('pointerdown', from);
  send('pointermove', at((from.x + to.x) / 2, (from.y + to.y) / 2));
  send('pointermove', to);
  send('pointerup', to);
}

/** The parent of a rectangle drawn at `point`, in the session scope `scope` if given. */
function drawnIn(nodes: readonly Loose[], point: PagePoint, scope?: string): string {
  const target = editorOf(nodes);
  if (scope !== undefined) {
    ok(target, { type: 'setScope', id: scope });
    expect(target.query({ type: 'scope' })).toBe(scope);
  }
  ok(target, { type: 'setTool', tool: 'rectangle' });
  drag(target, point, at(point.x + 4, point.y + 4));
  return nodeIn(target, target.getSnapshot().selection[0]!).parent;
}

/** Card f (100..200 square) with badge a at 180..220 × 80..120, and frame h hanging out at its right. */
const card = (extra: Record<string, unknown> = OPEN, parent = 'p1'): Loose[] => [
  frame('f', parent, box(100, 100, 100, 100), ['a', 'h'], extra),
  rect('a', 'f', box(80, -20, 40, 40)),
  frame('h', 'f', box(80, 60, 60, 30), []),
];

describe('V84-A05 drawing', () => {
  it('a frame takes a node only inside its own box', () => {
    expect(drawnIn(card(), at(110, 110))).toBe('f');
    expect(drawnIn(card(), at(210, 85))).toBe('p1');
    expect(drawnIn(card(), at(300, 300))).toBe('p1');
  });

  it('a frame hanging out of an open frame takes one there, of a clipping frame not', () => {
    expect(drawnIn(card(), at(220, 170))).toBe('h');
    expect(drawnIn(card({}), at(220, 170))).toBe('p1');
  });

  it('a clipping frame above still hides the point', () => {
    const nodes = [frame('o', 'p1', box(0, 0, 210, 300), ['f']), ...card(OPEN, 'o')];
    expect(drawnIn(nodes, at(203, 170))).toBe('h');
    expect(drawnIn(nodes, at(220, 170))).toBe('p1');
  });

  it('an open frame as the scope: its children first, then itself inside, then the page', () => {
    // The page frame q lies over the part of h outside the card.
    const nodes = [...card(), frame('q', 'p1', box(205, 0, 300, 300), [])];
    expect(drawnIn(nodes, at(220, 170))).toBe('q');
    expect(drawnIn(nodes, at(220, 170), 'f')).toBe('h');
    expect(drawnIn(nodes, at(110, 110), 'f')).toBe('f');
    expect(drawnIn(nodes, at(300, 20), 'f')).toBe('q');
    expect(drawnIn(nodes, at(700, 20), 'f')).toBe('p1');
  });

  it('a group in an open frame as the scope takes any point the frame does not hide', () => {
    const group = (extra: Record<string, unknown>): Loose[] => {
      const { fill: _f, stroke: _s, ...plain } = frame('g', 'f', box(10, 10, 20, 20), ['b']);
      void [_f, _s];
      return [
        frame('f', 'p1', box(100, 100, 100, 100), ['g'], extra),
        { ...plain, type: 'group' },
        rect('b', 'g', box(0, 0, 20, 20)),
      ];
    };
    expect(drawnIn(group(OPEN), at(300, 300), 'g')).toBe('g');
    expect(drawnIn(group({}), at(300, 300), 'g')).toBe('p1');
  });
});

describe('V84-A05 dropping', () => {
  it('an artboard moves into an open frame only as a whole', () => {
    const nodes = (y: number) => [
      frame('f', 'p1', box(100, 100, 100, 100), [], OPEN),
      frame('b', 'p1', box(400, y, 40, 40), [], { fill: { r: 1, g: 0, b: 0, a: 1 } }),
    ];
    const half = editorOf(nodes(400));
    ok(half, { type: 'setSelection', ids: ['b'] });
    drag(half, at(405, 405), at(185, 125));
    expect(nodeIn(half, 'b').parent).toBe('p1');
    const whole = editorOf(nodes(400));
    ok(whole, { type: 'setSelection', ids: ['b'] });
    drag(whole, at(405, 405), at(125, 125));
    expect(nodeIn(whole, 'b').parent).toBe('f');
  });

  it('an artboard is not taken where a clipping frame above hides a corner', () => {
    const nodes = [
      frame('o', 'p1', box(0, 0, 150, 300), ['f']),
      frame('f', 'o', box(100, 100, 100, 100), [], OPEN),
      frame('b', 'p1', box(400, 400, 40, 40), [], { fill: { r: 1, g: 0, b: 0, a: 1 } }),
    ];
    const target = editorOf(nodes);
    ok(target, { type: 'setSelection', ids: ['b'] });
    drag(target, at(405, 405), at(125, 125));
    expect(nodeIn(target, 'b').parent).toBe('p1');
  });
});

describe('V84-A05 dragging by the part outside', () => {
  /** Drags badge `a`, selected in the card, and returns its parent and the undo steps. */
  function moved(nodes: readonly Loose[], from: PagePoint, to: PagePoint) {
    const target = editorOf(nodes);
    ok(target, { type: 'setSelection', ids: ['a'] });
    const start = target.getSnapshot().history.undoDepth;
    drag(target, from, to);
    expect(target.getSnapshot().history.undoDepth).toBe(start + 1);
    return nodeIn(target, 'a').parent;
  }
  const OUT = at(215, 85);

  it('a nudge keeps the badge in its card, on the page', () => {
    expect(moved(card(), OUT, at(220, 80))).toBe('f');
  });

  it('a nudge keeps it in a card on an artboard, and across its edge both ways', () => {
    const board = (width: number) => [
      frame('o', 'p1', box(0, 0, width, 400), ['f'], OPEN),
      ...card(OPEN, 'o'),
    ];
    expect(moved(board(400), OUT, at(220, 80))).toBe('f');
    // The press is inside the artboard and the release outside, then the other way.
    expect(moved(board(217), OUT, at(222, 85))).toBe('f');
    expect(moved(board(213), OUT, at(210, 85))).toBe('f');
  });

  it('dragged clear of the card it leaves', () => {
    expect(moved(card(), OUT, at(400, 85))).toBe('p1');
    const board = [frame('o', 'p1', box(0, 0, 800, 400), ['f']), ...card(OPEN, 'o')];
    expect(moved(board, OUT, at(400, 85))).toBe('o');
  });

  it('dropped on another frame it moves there, though it still meets the card', () => {
    const nodes = [...card(), frame('q', 'p1', box(230, 0, 300, 90), [])];
    expect(moved(nodes, OUT, at(232, 85))).toBe('q');
  });

  it('pressed inside the card and released outside it leaves, as today', () => {
    expect(moved(card(), at(190, 110), at(210, 110))).toBe('p1');
  });

  it('a clipping parent keeps the rule of today', () => {
    // Selected, the badge can be dragged from anywhere in its box.
    expect(moved(card({}), OUT, at(220, 80))).toBe('p1');
  });

  it('copies of an Alt-drag follow the same rule', () => {
    const copyOf = (to: PagePoint) => {
      const target = editorOf(card());
      ok(target, { type: 'setSelection', ids: ['a'] });
      drag(target, OUT, to, true);
      expect(nodeIn(target, 'a').parent).toBe('f');
      const [copy] = target.getSnapshot().selection;
      expect(copy).not.toBe('a');
      return nodeIn(target, copy!).parent;
    };
    expect(copyOf(at(220, 80))).toBe('f');
    expect(copyOf(at(400, 85))).toBe('p1');
  });

  it('the original of an Alt-drag, itself a frame, still takes part in the search', () => {
    // The badge is a frame: at the press the innermost frame is the original, at the release q.
    const red = { r: 1, g: 0, b: 0, a: 1 };
    const badge = frame('a', 'f', box(80, -20, 40, 40), [], { fill: red });
    const copyOf = (to: PagePoint) => {
      const target = editorOf([
        frame('f', 'p1', box(100, 100, 100, 100), ['a'], OPEN),
        badge,
        frame('q', 'p1', box(230, 0, 300, 90), []),
      ]);
      ok(target, { type: 'setSelection', ids: ['a'] });
      drag(target, OUT, to, true);
      return nodeIn(target, target.getSnapshot().selection[0]!).parent;
    };
    // Released over the original, which is the owner at the press too, so the copy stays.
    expect(copyOf(at(218, 85))).toBe('f');
    expect(copyOf(at(240, 85))).toBe('q');
  });

  const variant = (id: string, parent: string, bounds: Box, value?: string): Loose => ({
    ...frame(id, parent, bounds, []),
    type: 'symbol',
    fill: { r: 0, g: 0, b: 1, a: 1 },
    ...(value === undefined ? {} : { variant: { Kind: value } }),
  });

  it('a component dropped on a set joins it first', () => {
    const set: Box = box(210, 60, 200, 60);
    const nodes = [
      frame('f', 'p1', box(100, 100, 100, 100), ['a'], OPEN),
      variant('a', 'f', box(80, -20, 40, 40)),
      { ...frame('s', 'p1', set, ['v']), type: 'symbolSet' },
      variant('v', 's', box(150, 10, 20, 20), 'One'),
    ];
    expect(moved(nodes, at(205, 90), at(215, 90))).toBe('s');
  });

  // V-90: card f (100..200 square) with set s at 150..350 × 120..180, and component a below it.
  const hanging = (extra: Record<string, unknown>, more: readonly Loose[] = []): Loose[] => [
    frame('f', 'p1', box(100, 100, 100, 100), ['s'], extra),
    { ...frame('s', 'f', box(50, 20, 200, 60), ['v', 'w']), type: 'symbolSet' },
    variant('v', 's', box(10, 10, 20, 20), 'One'),
    variant('w', 's', box(150, 10, 20, 20), 'Two'),
    variant('a', 'p1', box(300, 400, 20, 20)),
    ...more,
  ];

  it('a component dropped on the part of a set outside its open frame joins it (V-90)', () => {
    expect(moved(hanging(OPEN), at(310, 410), at(180, 160))).toBe('s');
    expect(moved(hanging(OPEN), at(310, 410), at(260, 160))).toBe('s');
    expect(moved(hanging(OPEN), at(310, 410), at(260, 200))).toBe('p1');
    // Nothing shows there when the card clips.
    expect(moved(hanging({}), at(310, 410), at(180, 160))).toBe('s');
    expect(moved(hanging({}), at(310, 410), at(260, 160))).toBe('p1');
  });

  it('whatever lies in front takes it, and only components join a set (V-90)', () => {
    const behind = frame('q', 'p1', box(220, 0, 300, 300), []);
    // The page's order is the list's: q in front of the card, then behind it.
    expect(moved(hanging(OPEN, [behind]), at(310, 410), at(260, 160))).toBe('p1');
    expect(moved([behind, ...hanging(OPEN)], at(310, 410), at(260, 160))).toBe('s');
    const plain = hanging(OPEN).filter(({ id }) => id !== 'a');
    const shape = rect('a', 'p1', box(300, 400, 20, 20));
    expect(moved([...plain, shape], at(310, 410), at(260, 160))).toBe('p1');
    const locked = hanging(OPEN).map((n) => (n.id === 's' ? { ...n, locked: true } : n));
    expect(moved(locked, at(310, 410), at(260, 160))).toBe('p1');
  });

  it('a set in a group takes it, and a component together with a shape does not join (V-90)', () => {
    const { fill: _f, stroke: _s, ...plain } = frame('g', 'f', box(50, 20, 200, 60), ['s']);
    void [_f, _s];
    const group = (extra: Record<string, unknown>): Loose[] => [
      frame('f', 'p1', box(100, 100, 100, 100), ['g'], OPEN),
      { ...plain, type: 'group', ...extra },
      { ...frame('s', 'g', box(0, 0, 200, 60), ['v']), type: 'symbolSet' },
      variant('v', 's', box(10, 10, 20, 20), 'One'),
      variant('a', 'p1', box(300, 400, 20, 20)),
    ];
    expect(moved(group({}), at(310, 410), at(260, 160))).toBe('s');
    expect(moved(group({ locked: true }), at(310, 410), at(260, 160))).toBe('p1');
    const target = editorOf(hanging(OPEN, [rect('b', 'p1', box(330, 400, 20, 20))]));
    ok(target, { type: 'setSelection', ids: ['a', 'b'] });
    drag(target, at(310, 410), at(260, 160));
    expect(['a', 'b'].map((id) => nodeIn(target, id).parent)).toEqual(['p1', 'p1']);
    expect(nodeIn(target, 'b').frame.x).toBe(280);
  });

  it("the scope's sets are searched before the page, as its frames are (V-90)", () => {
    const cover = frame('q', 'p1', box(220, 100, 300, 200), []);
    const target = editorOf(hanging(OPEN, [cover]));
    ok(target, { type: 'setScope', id: 's' });
    ok(target, { type: 'setSelection', ids: ['w'] });
    drag(target, at(310, 140), at(280, 145));
    expect(nodeIn(target, 'w').parent).toBe('s');
  });

  it('a variant moved within the part outside stays in its set (V-90)', () => {
    const target = editorOf(hanging(OPEN));
    ok(target, { type: 'setSelection', ids: ['w'] });
    drag(target, at(310, 140), at(280, 145));
    expect(nodeIn(target, 'w').parent).toBe('s');
  });
});
