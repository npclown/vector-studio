import type { Frame } from '@vector-studio/model';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DistanceShapes,
  distanceLabel,
  distanceShapes,
  placePagePoint,
} from '../../apps/next-host/src/v100-distances.js';
import { distanceLines } from '../../packages/editor-core/src/distances.js';
import type {
  DistanceOverlay,
  Editor,
  Modifiers,
  PagePoint,
  ToolName,
} from '../../packages/editor-core/src/index.js';
import { makeAsset } from '../support/v32-images.js';
import {
  box,
  editorOf as bareEditor,
  frame,
  ok,
  rect,
  text,
  type Box,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-100 contract (docs/plans/viz-v100-distances-contract.md), V100-A01 to A04: the lines between
// two boxes, the node measured to, when the query answers, and what the host draws.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const at = (x: number, y: number): PagePoint => ({ x, y });
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

const without = (node: Loose, ...keys: string[]): Loose =>
  Object.fromEntries(Object.entries(node).filter(([name]) => !keys.includes(name))) as Loose;

function group(id: string, parent: string, bounds: Box, children: string[]): Loose {
  return { ...without(frame(id, parent, bounds, children), 'fill', 'stroke'), type: 'group' };
}

/** A closed path over `outline`, x then y of each corner as a part of the box. */
function path(id: string, parent: string, bounds: Box, outline: readonly number[]): Loose {
  const verbs = ['move', ...Array.from({ length: outline.length / 2 - 1 }, () => 'line'), 'close'];
  return {
    ...without(rect(id, parent, bounds), 'cornerRadii'),
    type: 'path',
    path: { verbs, points: outline, fillRule: 'nonzero' },
  };
}

function editorOf(nodes: readonly Loose[]): Editor {
  const target = bareEditor(nodes);
  ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  return target;
}

const select = (target: Editor, ...ids: string[]) => ok(target, { type: 'setSelection', ids });
const measure = (target: Editor, point: PagePoint, deep = false) =>
  target.query({ type: 'distances', point, ...(deep ? { deep } : {}) });

/** Each line as `[ax, ay, bx, by, distance]`, rounded so that float noise does not show. */
const rows = (lines: DistanceOverlay['lines']) =>
  lines.map(({ a, b, distance }) =>
    [a.x, a.y, b.x, b.y, distance].map((value) => Math.round(value * 1000) / 1000),
  );
const segments = (list: DistanceOverlay['extensions']) =>
  list.map(({ a, b }) => [a.x, a.y, b.x, b.y]);
const between = (from: Frame, to: Frame) => {
  const { lines, extensions } = distanceLines(from, to);
  return { lines: rows(lines), extensions: segments(extensions) };
};

const S = box(0, 0, 100, 100);

describe('V100-A01 the lines between two boxes', () => {
  it('gives the one gap for a target on each side, at the middle of the shared part', () => {
    expect(between(S, box(150, 20, 100, 40))).toEqual({
      lines: [[100, 40, 150, 40, 50]],
      extensions: [],
    });
    expect(between(S, box(-250, 60, 100, 100)).lines).toEqual([[0, 80, -150, 80, 150]]);
    expect(between(S, box(20, 130, 40, 40)).lines).toEqual([[40, 100, 40, 130, 30]]);
    expect(between(S, box(-50, -80, 100, 20)).lines).toEqual([[25, 0, 25, -60, 60]]);
  });

  it('gives two gaps and two extensions for a diagonal target', () => {
    expect(between(S, box(150, 200, 60, 40))).toEqual({
      lines: [
        [100, 50, 150, 50, 50],
        [50, 100, 50, 200, 100],
      ],
      extensions: [
        [150, 50, 150, 200],
        [50, 200, 150, 200],
      ],
    });
    // Up and to the left: the extensions end at the target's nearest corner.
    expect(between(S, box(-90, -70, 40, 30))).toEqual({
      lines: [
        [0, 50, -50, 50, 50],
        [50, 0, 50, -40, 40],
      ],
      extensions: [
        [-50, 50, -50, -40],
        [50, -40, -50, -40],
      ],
    });
  });

  it('gives four lines when one box lies inside the other', () => {
    const outer = box(-20, -30, 200, 300);
    expect(between(S, outer)).toEqual({
      lines: [
        [0, 50, -20, 50, 20],
        [100, 50, 180, 50, 80],
        [50, 0, 50, -30, 30],
        [50, 100, 50, 270, 170],
      ],
      extensions: [],
    });
    expect(between(outer, S).lines).toEqual([
      [-20, 50, 0, 50, 20],
      [180, 50, 100, 50, 80],
      [50, -30, 50, 0, 30],
      [50, 270, 50, 100, 170],
    ]);
  });

  it('joins the like sides of crossing boxes, and leaves out a side they share', () => {
    expect(between(S, box(60, 40, 100, 100)).lines).toEqual([
      [0, 70, 60, 70, 60],
      [100, 70, 160, 70, 60],
      [80, 0, 80, 40, 40],
      [80, 100, 80, 140, 40],
    ]);
    expect(between(S, box(0, 20, 50, 80)).lines).toEqual([
      [100, 60, 50, 60, 50],
      [25, 0, 25, 20, 20],
    ]);
  });

  it('gives no line for touching and for equal boxes, also when they touch but for rounding', () => {
    expect(between(S, box(100, 0, 50, 100)).lines).toEqual([]);
    expect(between(S, S).lines).toEqual([]);
    // 1.1 + 2.2 is 3.3000000000000003.
    expect(between(box(1.1, 0, 2.2, 10), box(3.3, 0, 5, 10)).lines).toEqual([]);
    expect(between(S, box(100.004, 0, 50, 100)).lines).toEqual([]);
    expect(between(S, box(100.01, 0, 50, 100)).lines).toEqual([[100, 50, 100.01, 50, 0.01]]);
  });

  it('measures a straight line, selected or pointed at, by where it lies', () => {
    const outer = box(0, 0, 200, 200);
    // A divider across a frame, and an upright one.
    expect(between(box(20, 50, 100, 0), outer).lines).toEqual([
      [20, 50, 0, 50, 20],
      [120, 50, 200, 50, 80],
      [70, 50, 70, 0, 50],
      [70, 50, 70, 200, 150],
    ]);
    expect(between(box(50, 20, 0, 100), outer).lines).toEqual([
      [50, 70, 0, 70, 50],
      [50, 70, 200, 70, 150],
      [50, 20, 50, 0, 20],
      [50, 120, 50, 200, 80],
    ]);
    expect(between(outer, box(20, 50, 100, 0)).lines).toEqual([
      [0, 50, 20, 50, 20],
      [200, 50, 120, 50, 80],
      [70, 0, 70, 50, 50],
      [70, 200, 70, 50, 150],
    ]);
    expect(between(outer, box(50, 20, 0, 100)).lines).toEqual([
      [0, 70, 50, 70, 50],
      [200, 70, 50, 70, 150],
      [50, 0, 50, 20, 20],
      [50, 200, 50, 120, 80],
    ]);
    // Beside a box, within its height: the gap alone, at the line's own height.
    expect(between(S, box(150, 20, 100, 0))).toEqual({
      lines: [[100, 20, 150, 20, 50]],
      extensions: [],
    });
    expect(between(box(150, 20, 100, 0), S).lines).toEqual([[150, 20, 100, 20, 50]]);
    // An upright line beside the box, and one below it.
    expect(between(S, box(150, 20, 0, 40)).lines).toEqual([[100, 40, 150, 40, 50]]);
    expect(between(S, box(30, 120, 0, 40)).lines).toEqual([[30, 100, 30, 120, 20]]);
    // A line on the box's own side is within it (section 5): its far side and its ends count.
    expect(between(S, box(100, 20, 0, 40)).lines).toEqual([
      [0, 40, 100, 40, 100],
      [100, 0, 100, 20, 20],
      [100, 100, 100, 60, 40],
    ]);
    // On the frame's own side: the far side is still measured.
    expect(between(box(0, 50, 0, 20), outer).lines).toEqual([
      [0, 60, 200, 60, 200],
      [0, 50, 0, 0, 50],
      [0, 70, 0, 200, 130],
    ]);
  });

  it('measures a turned layer, a path and several selected layers by their boxes', () => {
    const target = editorOf([
      rect('r', 'p1', box(0, 0, 100, 40), { rotation: Math.PI / 2 }),
      // The curve is a triangle in the left half of its frame.
      path('q', 'p1', box(200, 0, 100, 100), [0, 0, 0.5, 0.5, 0, 1]),
      rect('a', 'p1', box(400, 0, 20, 20)),
      rect('b', 'p1', box(400, 60, 40, 40)),
      rect('t', 'p1', box(500, 20, 50, 50)),
    ]);
    select(target, 'q');
    // The turned rectangle's box is 40 wide and 100 high round its centre (50, 20).
    expect(measure(target, at(50, 20))).toMatchObject({
      target: 'r',
      from: box(200, 0, 50, 100),
      to: box(30, -30, 40, 100),
    });
    expect(rows(measure(target, at(50, 20))!.lines)).toEqual([[200, 35, 70, 35, 130]]);
    select(target, 'a', 'b');
    const several = measure(target, at(520, 40))!;
    expect(several.from).toEqual(box(400, 0, 40, 100));
    expect(rows(several.lines)).toEqual([[440, 45, 500, 45, 60]]);
  });
});

/**
 * On the page: a, s, hidden x, locked l. Frame f at 300..500 holds k, the nested frame n (holding
 * e) and group g, which holds c and group h, which holds d.
 */
const scene = (): Loose[] => [
  rect('a', 'p1', box(0, 0, 100, 100)),
  rect('s', 'p1', box(150, 20, 100, 40)),
  rect('x', 'p1', box(0, 300, 50, 50), { visible: false }),
  rect('l', 'p1', box(100, 300, 50, 50), { locked: true }),
  frame('f', 'p1', box(300, 0, 200, 200), ['k', 'n', 'g'], { fill: WHITE }),
  rect('k', 'f', box(20, 20, 40, 40)),
  frame('n', 'f', box(20, 100, 60, 60), ['e'], { fill: { r: 1, g: 0, b: 1, a: 1 } }),
  rect('e', 'n', box(10, 10, 20, 20)),
  group('g', 'f', box(100, 100, 80, 80), ['c', 'h']),
  rect('c', 'g', box(0, 0, 30, 30)),
  group('h', 'g', box(40, 40, 40, 40), ['d']),
  rect('d', 'h', box(0, 0, 20, 20)),
];
const A = at(50, 50);
const ON_S = at(200, 40);
const K = at(340, 40);
const F = at(310, 190);
const C = at(410, 110);
const D = at(450, 150);
const E = at(340, 120);
const N = at(322, 155);
const lengths = (overlay: DistanceOverlay | null) =>
  overlay === null ? null : rows(overlay.lines).map((row) => row[4]);

describe('V100-A02 the node measured to', () => {
  it('is the sibling on the page', () => {
    const target = editorOf(scene());
    select(target, 'a');
    const overlay = measure(target, ON_S)!;
    expect([overlay.target, overlay.from, overlay.to]).toEqual(['s', S, box(150, 20, 100, 40)]);
    expect(rows(overlay.lines)).toEqual([[100, 40, 150, 40, 50]]);
  });

  it("is a top-level frame's child, or the frame on its background", () => {
    const target = editorOf(scene());
    select(target, 'a');
    expect(measure(target, K)?.target).toBe('k');
    expect(measure(target, F)?.target).toBe('f');
    select(target, 'k');
    expect([measure(target, F)?.target, lengths(measure(target, F))]).toEqual([
      'f',
      [20, 140, 20, 140],
    ]);
    // The group, as a plain press there selects it; with `deep` the layer two groups down.
    expect(measure(target, D)?.target).toBe('g');
    expect(measure(target, D, true)?.target).toBe('d');
    expect(measure(target, C, true)?.target).toBe('c');
  });

  it('follows the session scope inside it, the page rule outside, and takes the scope itself', () => {
    const target = editorOf(scene());
    ok(target, { type: 'setScope', id: 'g' });
    select(target, 'c');
    expect(measure(target, D)?.target).toBe('h');
    expect(measure(target, D, true)?.target).toBe('d');
    expect(measure(target, ON_S)?.target).toBe('s');
    expect(measure(target, K)?.target).toBe('k');
    ok(target, { type: 'setScope', id: 'n' });
    select(target, 'e');
    expect([measure(target, N)?.target, lengths(measure(target, N))]).toEqual([
      'n',
      [10, 30, 10, 30],
    ]);
    expect(target.query({ type: 'scope' })).toBe('n');
  });

  it('passes over hidden and locked nodes and gives null on empty canvas', () => {
    const target = editorOf(scene());
    select(target, 'a');
    expect(measure(target, at(25, 325))).toBeNull();
    expect(measure(target, at(125, 325))).toBeNull();
    expect(measure(target, at(250, 500))).toBeNull();
  });

  it('measures to the frame round the selection when the selection is pointed at', () => {
    const target = editorOf(scene());
    select(target, 'a');
    expect(measure(target, A)).toBeNull();
    select(target, 'k');
    expect([measure(target, K)?.target, lengths(measure(target, K))]).toEqual([
      'f',
      [20, 140, 20, 140],
    ]);
    // In a group in a frame: the frame, not the group.
    ok(target, { type: 'setScope', id: 'g' });
    select(target, 'c');
    expect(measure(target, C)?.target).toBe('f');
    // Two selected layers of different containers share the frame f; with one on the page, none.
    ok(target, { type: 'setScope', id: null });
    select(target, 'k', 'e');
    expect(measure(target, K)?.target).toBe('f');
    expect(measure(target, E, true)?.target).toBe('f');
    select(target, 'k', 'a');
    expect(measure(target, K)).toBeNull();
    // A selected top-level frame on its own background has no frame round it.
    select(target, 'f');
    expect(measure(target, F)).toBeNull();
  });

  it('measures a child of the selected frame, and keeps the target past a selected node', () => {
    const target = editorOf(scene());
    select(target, 'f');
    expect([measure(target, K)?.target, lengths(measure(target, K))]).toEqual([
      'k',
      [20, 140, 20, 140],
    ]);
    // h is selected and lies between the hit d and the target g.
    select(target, 'h');
    expect([measure(target, D)?.target, lengths(measure(target, D))]).toEqual(['g', [40, 40]]);
  });
});

describe('V100-A03 when the query answers', () => {
  it('is null with every other tool', () => {
    const tools: ToolName[] = [
      'rectangle',
      'ellipse',
      'line',
      'frame',
      'path',
      'text',
      'pencil',
      'polygon',
      'eyedropper',
    ];
    const target = editorOf(scene());
    select(target, 'a');
    for (const tool of tools) {
      ok(target, { type: 'setTool', tool });
      expect([tool, measure(target, ON_S)]).toEqual([tool, null]);
    }
    ok(target, { type: 'setTool', tool: 'select' });
    expect(measure(target, ON_S)?.target).toBe('s');
  });

  it('is null in path edit, text edit, crop and gradient edit mode', () => {
    const stops = [
      { offset: 0, color: WHITE },
      { offset: 1, color: { ...WHITE, r: 0 } },
    ];
    const fill = { kind: 'linear', transform: [1, 0, 0, 1, 0, 0.5], stops, spread: 'pad' };
    const nodes = [
      rect('s', 'p1', box(150, 20, 100, 40)),
      path('q', 'p1', box(0, 0, 100, 100), [0, 0, 1, 0, 1, 1]),
      text('t', 'p1', box(0, 200, 100, 40), 'abc'),
      rect('i', 'p1', box(0, 300, 100, 100)),
      rect('j', 'p1', box(0, 450, 100, 100), { fill }),
    ];
    const modes = [
      { id: 'q', enter: { type: 'enterPathEdit', id: 'q' } },
      { id: 't', enter: { type: 'enterTextEdit', id: 't' } },
      { id: 'i', enter: { type: 'enterImageCrop', id: 'i' } },
      { id: 'j', enter: { type: 'enterGradientEdit', id: 'j', paint: { kind: 'fill', index: 0 } } },
    ] as const;
    for (const { id, enter } of modes) {
      const target = editorOf(nodes);
      ok(target, { type: 'setImageFill', ids: ['i'], asset: makeAsset(1, 200, 100) });
      select(target, id);
      expect([id, measure(target, ON_S)?.target]).toEqual([id, 's']);
      ok(target, enter);
      expect([id, measure(target, ON_S)]).toEqual([id, null]);
    }
  });

  it('is null during a gesture, with nothing selected and for a bad point', () => {
    const target = editorOf(scene());
    expect(measure(target, ON_S)).toBeNull();
    select(target, 'a');
    for (const point of [null, 5, {}, { x: 1 }, { x: Number.NaN, y: 0 }, { x: 0, y: Infinity }]) {
      expect(target.query({ type: 'distances', point: point as never })).toBeNull();
    }
    const send = (kind: 'pointerdown' | 'pointermove' | 'pointerup', point: PagePoint) =>
      target.execute({ type: 'input', event: { kind, point, modifiers: none } });
    send('pointerdown', A);
    send('pointermove', at(60, 50));
    expect(measure(target, ON_S)).toBeNull();
    send('pointerup', at(60, 50));
    expect(measure(target, ON_S)?.target).toBe('s');
  });

  it('changes nothing and raises no event', () => {
    const target = editorOf(scene());
    select(target, 'k');
    const events: unknown[] = [];
    target.subscribe((event) => events.push(event));
    const before = target.getSnapshot();
    measure(target, F);
    measure(target, D, true);
    measure(target, at(250, 500));
    expect(target.getSnapshot()).toBe(before);
    expect([events, target.query({ type: 'revision' })]).toEqual([[], before.revision]);
  });
});

describe('V100-A04 what the host draws', () => {
  it('writes a length with at most two decimals and no trailing zeros', () => {
    expect([50, 12.5, 0.126, 3.3000000000000003, 100.004, 0.005].map(distanceLabel)).toEqual([
      '50',
      '12.5',
      '0.13',
      '3.3',
      '100',
      '0.01',
    ]);
  });

  it('places lines, ticks and labels under a camera with a zoom and an offset', () => {
    const overlay: DistanceOverlay = {
      target: 't',
      from: box(0, 0, 100, 100),
      to: box(150, 200, 60, 40),
      ...distanceLines(box(0, 0, 100, 100), box(150, 200, 60, 40)),
    };
    const camera = { position: at(-10, 20), zoom: 2 };
    const shapes = distanceShapes(overlay, camera);
    expect(shapes.box).toEqual({ x: 320, y: 360, width: 120, height: 80 });
    expect(shapes.lines).toEqual([
      {
        line: { x1: 220, y1: 60, x2: 320, y2: 60 },
        ticks: [
          { x1: 220, y1: 56.5, x2: 220, y2: 63.5 },
          { x1: 320, y1: 56.5, x2: 320, y2: 63.5 },
        ],
        label: { x: 270, y: 60, text: '50' },
        distance: 50,
      },
      {
        line: { x1: 120, y1: 160, x2: 120, y2: 360 },
        ticks: [
          { x1: 116.5, y1: 160, x2: 123.5, y2: 160 },
          { x1: 116.5, y1: 360, x2: 123.5, y2: 360 },
        ],
        label: { x: 120, y: 260, text: '100' },
        distance: 100,
      },
    ]);
    expect(shapes.extensions).toEqual([
      { x1: 320, y1: 60, x2: 320, y2: 360 },
      { x1: 120, y1: 360, x2: 320, y2: 360 },
    ]);
    expect(placePagePoint({ x: 220, y: 60 }, camera)).toEqual(at(100, 50));

    const html = renderToString(createElement(DistanceShapes, { overlay, camera }));
    expect(html).toContain('data-testid="distances" data-target="t"');
    expect(html.match(/data-testid="distance-line"/gu)).toHaveLength(2);
    expect(html.match(/data-testid="distance-label"/gu)).toHaveLength(2);
    expect(html.match(/data-testid="distance-extension"/gu)).toHaveLength(2);
    expect(html.match(/stroke-dasharray="3 3"/gu)).toHaveLength(2);
    // Each line and its two ticks have a white casing.
    expect(html.match(/stroke="#fff" stroke-width="3"/gu)).toHaveLength(6);
    expect(html).toContain('data-distance="50"');
    // The outline of the node measured to.
    expect(html).toMatch(
      /<rect data-testid="distance-target" x="320" y="360" width="120" height="80" fill="none"/u,
    );
  });
});
