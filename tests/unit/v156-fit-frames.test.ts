import type { DocumentV8, LayoutSizing } from '@vector-studio/model';
import { describe, expect, it, vi } from 'vitest';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { isFittingFrame as isFitting } from '../../packages/editor-core/src/fit-command.js';
import { createEditor, type Command, type Editor } from '../../packages/editor-core/src/index.js';
import { isFittingFrame } from '../../packages/ui/src/layer-command-model.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { depths, documentIn } from '../support/v145-input.js';
import {
  documentOf as layoutDocument,
  autoLayout,
  box,
  editorOf,
  frame,
  frameIn,
  nodeIn,
  ok,
  rect,
  sizing,
  type Loose,
} from '../support/v78-layout-documents.js';
import {
  documentOf,
  editorOn,
  fails,
  instance,
  oneStep,
  textOf,
  symbol,
} from '../support/v122-nested.js';
import { close, corners, documentWith, valid } from '../support/v129-documents.js';
import { instance as copyOf, raw, refsOf } from '../support/v147-numbers.js';
import { outlineEditor, randomDocument } from '../support/v155-random-documents.js';

// V-156 contract (docs/plans/viz-v156-layer-commands-contract.md), V156-A04: `fitFrames`.

type Page = Parameters<typeof documentWith>[0];
const fit = (...ids: string[]): Command => ({ type: 'fitFrames', ids });
const edges = ({ x, y, width, height }: ReturnType<typeof box>) => [x, y, width, height];

/** The extent of the frames of `id`'s children in `id`'s space, from their page corners. */
function childBox(document: DocumentV8, id: string): number[] {
  const points: number[][] = [];
  for (const child of (document.nodes[id] as unknown as { children: string[] }).children) {
    const { frame: at, rotation } = document.nodes[child]!;
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const [dx, dy] = [(sx * at.width) / 2, (sy * at.height) / 2];
      points.push([
        at.x + at.width / 2 + dx * Math.cos(rotation) - dy * Math.sin(rotation),
        at.y + at.height / 2 + dx * Math.sin(rotation) + dy * Math.cos(rotation),
      ]);
    }
  }
  const [xs, ys] = [points.map((p) => p[0]!), points.map((p) => p[1]!)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}

/** `id`'s box is the box of its children. */
function expectFitted(document: DocumentV8, id: string): void {
  const { width, height } = document.nodes[id]!.frame;
  close(childBox(document, id), [0, 0, width, height]);
}

/** Runs `fitFrames` as one step; the listed layers' descendants keep their page corners. */
function fitted(page: Page, ids: string[], kept: string[]): DocumentV8 {
  const target = editorOn(documentWith(page));
  const before = documentOf(target);
  // A selection holds no layer inside another selected one.
  ok(target, { type: 'setSelection', ids: ids.slice(0, 1) });
  expect(oneStep(target, fit(...ids))).toEqual([]);
  const after = documentOf(target);
  valid(after);
  for (const id of kept) close(corners(after, id), corners(before, id));
  expect(target.getSnapshot().selection).toEqual(ids.slice(0, 1));
  return after;
}

/** Runs `fitFrames`, which changes nothing: the same document object and no step. */
function unchanged(target: Editor, ...ids: string[]): void {
  const [before, undo] = [documentIn(target), depths(target)];
  expect(target.execute(fit(...ids))).toEqual({ ok: true, ids: [] });
  expect(documentIn(target)).toBe(before);
  expect(depths(target)).toEqual(undo);
}

const f = (children: Page, at = box(100, 100, 200, 200), more = {}) => ({
  type: 'frame',
  frame: at,
  children,
  ...more,
});
const r = (x: number, y: number, width: number, height: number, more = {}) => ({
  frame: box(x, y, width, height),
  ...more,
});

describe('V156-A04 the box of the children', () => {
  it('shrinks a larger frame and grows a smaller one', () => {
    const shrunk = fitted(
      { a: f({ b: r(20, 30, 40, 10), c: r(50, 60, 40, 20) }) },
      ['a'],
      ['b', 'c'],
    );
    expect(edges(shrunk.nodes.a!.frame)).toEqual([120, 130, 70, 50]);
    const grown = fitted(
      { a: f({ b: r(-30, 10, 60, 60), c: r(150, 150, 90, 80) }) },
      ['a'],
      ['b', 'c'],
    );
    expect(edges(grown.nodes.a!.frame)).toEqual([70, 110, 270, 220]);
  });

  it('fits a rotated frame around a rotated child', () => {
    const page = {
      a: f({ b: r(20, 30, 40, 10, { rotation: 0.7 }), g: f({ d: r(5, 5, 5, 5) }) }, undefined, {
        rotation: -0.4,
      }),
    };
    const after = fitted(page, ['a'], ['b', 'g', 'd']);
    expectFitted(after, 'a');
    expect(after.nodes.a!.rotation).toBe(-0.4);
    expect(after.nodes.b!.rotation).toBe(0.7);
  });

  it('counts a hidden child', () => {
    const page = { a: f({ b: r(0, 0, 10, 10), c: r(900, 0, 10, 10, { visible: false }) }) };
    expect(fitted(page, ['a'], ['b', 'c']).nodes.a!.frame.width).toBe(910);
  });

  it('does not apply constraints', () => {
    const held = Object.fromEntries(
      (['end', 'center', 'scale', 'start'] as const).map((side, i) => [
        side,
        r(20 + 30 * i, 20, 20, 20, { constraints: { horizontal: side, vertical: side } }),
      ]),
    );
    const after = fitted({ a: f(held) }, ['a'], Object.keys(held));
    expect(edges(after.nodes.a!.frame)).toEqual([120, 120, 110, 20]);
  });

  it('keeps the corner radii, the clipping and the layout grids', () => {
    const more = {
      cornerRadii: [1, 2, 3, 4],
      clipContent: false,
      layoutGrids: [{ type: 'grid', size: 8, visible: true, color: { r: 1, g: 0, b: 0, a: 0.1 } }],
    };
    const page: Page = { a: f({ b: r(20, 30, 40, 10) }, undefined, more) };
    const before = documentWith(page).nodes.a!;
    const after = fitted(page, ['a'], ['b']).nodes.a!;
    expect({ ...after, frame: null }).toEqual({ ...before, frame: null });
    expect(edges(after.frame)).toEqual([120, 130, 40, 10]);
  });
});

describe('V156-A04 what is skipped', () => {
  it('skips an empty frame, a group, a rectangle and an instance', () => {
    const target = editorOn(
      documentWith({
        empty: f({}),
        g: { type: 'group', frame: box(0, 0, 10, 10), children: { x: r(0, 0, 10, 10) } },
        s: r(5, 5, 50, 50),
        m: symbol({ y: r(0, 0, 10, 10) }, { frame: box(300, 0, 10, 10) }),
        i: instance('m', { frame: box(400, 0, 30, 30) }),
      }),
    );
    unchanged(target, 'empty', 'g', 's', 'i');
  });

  it('skips an auto layout frame', () => {
    unchanged(
      editorOf([
        frame('a', 'p1', box(0, 0, 100, 100), ['b'], { autoLayout: autoLayout() }),
        rect('b', 'a', box(0, 0, 10, 10)),
      ]),
      'a',
    );
  });

  it('skips a frame whose limits its parent applies, and fits it on the page', () => {
    const limits = { layoutLimits: { minWidth: 80 } };
    const nodes = (parent: string): Loose[] => [
      frame('row', 'p1', box(0, 0, 300, 100), parent === 'row' ? ['a'] : ['c'], {
        autoLayout: autoLayout(),
      }),
      ...(parent === 'row' ? [] : [rect('c', 'row', box(0, 0, 10, 10))]),
      frame('a', parent, box(0, 0, 100, 100), ['b'], limits),
      rect('b', 'a', box(5, 5, 10, 10)),
    ];
    unchanged(editorOf(nodes('row')), 'a');
    const onPage = editorOf(nodes('p1'));
    ok(onPage, fit('a'));
    expect(edges(frameIn(onPage, 'a'))).toEqual([5, 5, 10, 10]);
  });

  it('leaves a frame that already fits as it is', () => {
    unchanged(editorOn(documentWith({ a: f({ b: r(0, 0, 40, 10) }, box(7, 9, 40, 10)) })), 'a');
  });

  it('leaves a frame that was just fitted as it is, in random documents', () => {
    let changed = 0;
    for (let seed = 1; seed <= 120; seed += 1) {
      const target = outlineEditor(randomDocument(mulberry32(1560 + seed)));
      const { nodes } = documentOf(target);
      const ids = Object.keys(nodes).filter((id) => isFitting(documentOf(target), nodes[id]));
      if (ids.length === 0) continue;
      const before = documentOf(target);
      ok(target, fit(...ids));
      const after = documentOf(target);
      if (after !== before) changed += 1;
      valid(after);
      const largest = Math.max(
        1,
        ...Object.values(after.nodes).flatMap(({ frame: at }) => edges(at).map(Math.abs)),
      );
      for (const [id, node] of Object.entries(after.nodes)) {
        // A group's own box may follow its contents; everything else stays on the page.
        if (ids.includes(id) || node.type === 'group' || node.type === 'maskGroup') continue;
        close(corners(after, id), corners(before, id), 1e-8 * largest);
      }
      ok(target, fit(...ids));
      expect(documentOf(target), `seed ${seed}`).toBe(after);
    }
    expect(changed).toBeGreaterThan(30);
  });

  it('refuses a wrong list', () => {
    const target = editorOn(documentWith({ a: f({ b: r(1, 1, 5, 5) }) }, { z: r(0, 0, 5, 5) }));
    for (const ids of [[], ['a', 'a'], 'a', undefined, [1]]) {
      fails(target, { type: 'fitFrames', ids } as Command, 'editor.invalid-command', '/ids');
    }
    const at = target.execute(fit('a', 'nope'));
    expect(at).toMatchObject({ ok: false, code: 'editor.unknown-node' });
    expect(target.execute(fit('z'))).toMatchObject({ ok: false, code: 'editor.unknown-node' });
  });
});

describe('V156-A04 listed frames in each other', () => {
  const inner = f({ c: r(50, 50, 10, 10) }, box(40, 40, 100, 100));

  it('fits both, the inner one first', () => {
    for (const ids of [
      ['a', 'b'],
      ['b', 'a'],
    ]) {
      const after = fitted({ a: f({ b: inner }) }, ids, ['c']);
      expect(edges(after.nodes.a!.frame)).toEqual([190, 190, 10, 10]);
      expect(edges(after.nodes.b!.frame)).toEqual([0, 0, 10, 10]);
    }
  });

  const grouped = {
    a: f({
      g: {
        type: 'group',
        frame: box(40, 40, 100, 100),
        children: { b: { ...inner, frame: box(0, 0, 100, 100) } },
      },
    }),
  };

  it('measures a group again after a frame inside it changed, also inside a gesture', () => {
    const after = fitted(grouped, ['a', 'b'], ['c']);
    expect(edges(after.nodes.a!.frame)).toEqual([190, 190, 10, 10]);
    expectFitted(after, 'g');

    const target = editorOn(documentWith(grouped));
    const start = textOf(target);
    const gesture = target.beginGesture()!;
    expect(gesture.update({ type: 'fitFrames', ids: ['a'] })).toMatchObject({
      ok: false,
      code: 'editor.invalid-command',
    });
    expect(gesture.replace([{ type: 'fitFrames', ids: ['a', 'b'] }])).toEqual({
      ok: true,
      ids: [],
    });
    expect(documentOf(target).nodes).toEqual(after.nodes);
    gesture.commit();
    expect(documentOf(target).nodes).toEqual(after.nodes);
    expect(depths(target)).toEqual([1, 0]);
    ok(target, { type: 'undo' });
    expect(textOf(target)).toBe(start);
  });

  it('measures an auto layout frame again after a frame inside it changed', () => {
    const target = editorOf([
      frame('a', 'p1', box(0, 0, 300, 300), ['row'], {}),
      frame('row', 'a', box(20, 20, 0, 0), ['b', 'd'], {
        autoLayout: autoLayout({ gap: 5 }),
        layoutSizing: sizing('hug', 'hug'),
      }),
      frame('b', 'row', box(0, 0, 100, 100), ['c']),
      rect('c', 'b', box(30, 30, 10, 20)),
      rect('d', 'row', box(0, 0, 40, 8)),
    ]);
    ok(target, fit('a', 'b'));
    expect(edges(frameIn(target, 'b'))).toEqual([0, 0, 10, 20]);
    expect(edges(frameIn(target, 'row'))).toEqual([0, 0, 55, 20]);
    expect(edges(frameIn(target, 'a')).slice(2)).toEqual([55, 20]);
    expect(depths(target)).toEqual([1, 0]);
  });

  it('is one step for three frames', () => {
    const page = Object.fromEntries(
      ['a', 'b', 'c'].map((id, i) => [
        id,
        f({ [`${id}1`]: r(9, 9, 9, 9) }, box(i * 300, 0, 99, 99)),
      ]),
    );
    const after = fitted(page, ['a', 'b', 'c'], ['a1', 'b1', 'c1']);
    expect(['a', 'b', 'c'].map((id) => after.nodes[id]!.frame.width)).toEqual([9, 9, 9]);
  });
});

describe('V156-A04 components', () => {
  it('fits a component and does not write its instance', () => {
    const page = {
      m: symbol({ b: r(20, 20, 100, 50) }, { frame: box(0, 0, 200, 200) }),
      i: instance('m', { frame: box(300, 0, 200, 200) }),
    };
    const before = documentWith(page).nodes.i;
    const after = fitted(page, ['m'], ['b', 'i']);
    expect(edges(after.nodes.m!.frame)).toEqual([20, 20, 100, 50]);
    expect(after.nodes.i).toEqual(before);
  });

  it('fits a variant in a set, and the set', () => {
    const page = {
      set: {
        type: 'symbolSet',
        frame: box(0, 0, 500, 500),
        children: {
          v: symbol(
            { b: r(5, 5, 50, 20) },
            { frame: box(10, 10, 200, 200), variant: { Size: 'S' } },
          ),
          w: symbol({ c: r(0, 0, 9, 9) }, { frame: box(300, 10, 9, 9), variant: { Size: 'L' } }),
        },
      },
    };
    const one = fitted(page, ['v'], ['b', 'c', 'w']);
    expect(edges(one.nodes.v!.frame)).toEqual([15, 15, 50, 20]);
    expect(edges(one.nodes.set!.frame)).toEqual([0, 0, 500, 500]);
    const both = fitted(page, ['set', 'v'], ['b', 'c', 'w']);
    expectFitted(both, 'v');
    expect(edges(both.nodes.set!.frame)).toEqual([15, 10, 294, 25]);
  });
});

describe('V156-A04 in an auto layout parent', () => {
  const scale = { constraints: { horizontal: 'scale', vertical: 'scale' } };
  const fill = { layoutSizing: sizing('fill', 'fill') };

  it('stops filling and gets the size of its content', () => {
    const target = editorOf([
      frame('row', 'p1', box(0, 0, 400, 200), ['x', 'a'], { autoLayout: autoLayout({ gap: 10 }) }),
      rect('x', 'row', box(0, 0, 30, 30)),
      frame('a', 'row', box(40, 0, 360, 200), ['b'], fill),
      rect('b', 'a', box(60, 40, 50, 20), scale),
    ]);
    ok(target, fit('a'));
    expect(nodeIn(target, 'a').layoutSizing ?? sizing('fixed', 'fixed')).toEqual(
      sizing('fixed', 'fixed'),
    );
    expect(edges(frameIn(target, 'a'))).toEqual([40, 0, 50, 20]);
    expect(edges(frameIn(target, 'b'))).toEqual([0, 0, 50, 20]);
    expect(depths(target)).toEqual([1, 0]);
  });

  it('stops filling also when the frame fits already', () => {
    const target = editorOf([
      frame('row', 'p1', box(0, 0, 400, 200), ['a'], { autoLayout: autoLayout() }),
      frame('a', 'row', box(0, 0, 400, 200), ['b'], fill),
      rect('b', 'a', box(0, 0, 400, 200)),
    ]);
    ok(target, fit('a'));
    expect(nodeIn(target, 'a').layoutSizing ?? sizing('fixed', 'fixed')).toEqual(
      sizing('fixed', 'fixed'),
    );
    expect(edges(frameIn(target, 'a'))).toEqual([0, 0, 400, 200]);
    expect(depths(target)).toEqual([1, 0]);
  });

  it('gives two filling siblings their own content, in either paint order', () => {
    for (const order of [
      ['a', 'c'],
      ['c', 'a'],
    ]) {
      const target = editorOf([
        frame('row', 'p1', box(0, 0, 400, 200), order, { autoLayout: autoLayout() }),
        frame('a', 'row', box(order[0] === 'a' ? 0 : 200, 0, 200, 200), ['b'], fill),
        rect('b', 'a', box(60, 40, 50, 20), scale),
        frame('c', 'row', box(order[0] === 'c' ? 0 : 200, 0, 200, 200), ['d'], fill),
        rect('d', 'c', box(10, 10, 30, 90), scale),
      ]);
      ok(target, fit('a', 'c'));
      expect(edges(frameIn(target, 'b'))).toEqual([0, 0, 50, 20]);
      expect(edges(frameIn(target, 'd'))).toEqual([0, 0, 30, 90]);
      expect(edges(frameIn(target, 'a'))).toEqual([order[0] === 'a' ? 0 : 30, 0, 50, 20]);
      expect(edges(frameIn(target, 'c'))).toEqual([order[0] === 'c' ? 0 : 50, 0, 30, 90]);
    }
  });
});

/**
 * A row on the page, four levels deep at most, of auto layouts, plain frames, rectangles and
 * hugging instances of the component `s`, with absolute children; `ids` are the frames to fit.
 */
function randomLayout(next: () => number): { nodes: Loose[]; ids: string[] } {
  const pick = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)]!;
  const size = () => 5 + Math.floor(next() * 200);
  const side = () => pick(['start', 'end', 'center', 'scale', 'startEnd']);
  const nodes: Loose[] = [];
  const ids: string[] = [];
  let count = 0;
  const layer = (parent: string, depth: number, inLayout: boolean): string => {
    count += 1;
    const id = `n${count}`;
    const more = {
      constraints: { horizontal: side(), vertical: side() },
      ...(inLayout && next() < 0.3 ? { layoutPosition: 'absolute' } : {}),
    };
    const flows = inLayout && !('layoutPosition' in more);
    const at = box(size() - 50, size() - 50, size(), size());
    const kind = depth > 3 ? 1 : next();
    if (kind > 0.75) {
      nodes.push(
        next() < 0.7
          ? rect(id, parent, at, more)
          : copyOf(id, parent, 's', at, { ...more, layoutSizing: sizing('hug', 'hug') }),
      );
      return id;
    }
    const auto = kind < 0.35;
    const spot = nodes.push(frame(id, parent, at, [])) - 1;
    const children = Array.from({ length: 1 + Math.floor(next() * 3) }, () =>
      layer(id, depth + 1, auto),
    );
    const own = () => (flows && next() < 0.5 ? 'fill' : 'fixed');
    const axis = (): LayoutSizing['horizontal'] => (auto && next() < 0.6 ? 'hug' : own());
    nodes[spot] = frame(id, parent, at, children, {
      ...more,
      ...(auto
        ? { autoLayout: autoLayout({ direction: pick(['horizontal', 'vertical']), gap: 3 }) }
        : {}),
      ...(auto || flows ? { layoutSizing: sizing(axis(), axis()) } : {}),
    });
    if (!auto) ids.push(id);
    return id;
  };
  const top = Array.from({ length: 4 }, () => layer('row', 0, true));
  const hug = { autoLayout: autoLayout(), layoutSizing: sizing('hug', 'hug') };
  nodes.push(
    frame('row', 'p1', box(0, 0, 500, 200), top, hug),
    { ...frame('s', 'p1', box(0, 900, 120, 90), ['sf'], hug), type: 'symbol' },
    frame('sf', 's', box(0, 0, 120, 90), ['sr']),
    rect('sr', 'sf', box(10, 10, 30, 20)),
  );
  return { nodes, ids: [...ids, 'sf'].filter((id) => id === 'sf' || next() < 0.6) };
}

describe('V156-C5 hidden frames, absolute children and many frames', () => {
  const HIDDEN = { visible: false };

  it('counts a hidden frame as flowing', () => {
    const nodes = (more: object): Loose[] => [
      frame('row', 'p1', box(0, 0, 400, 200), ['a'], { autoLayout: autoLayout() }),
      frame('a', 'row', box(0, 0, 100, 100), ['b'], { ...HIDDEN, ...more }),
      rect('b', 'a', box(0, 0, 100, 100)),
    ];
    const filling = editorOf(nodes({ layoutSizing: sizing('fill', 'fill') }));
    ok(filling, fit('a'));
    expect(nodeIn(filling, 'a').layoutSizing ?? sizing('fixed', 'fixed')).toEqual(
      sizing('fixed', 'fixed'),
    );
    unchanged(editorOf(nodes({ layoutLimits: { minWidth: 80 } })), 'a');
  });

  /** A hugging row 220 wide: `b` 200 around 10 of content, `c` 20, and `x` stretched over it. */
  const stretched = (): Loose[] => [
    frame('row', 'p1', box(0, 0, 220, 50), ['b', 'c', 'x'], {
      autoLayout: autoLayout(),
      layoutSizing: sizing('hug', 'hug'),
    }),
    frame('b', 'row', box(0, 0, 200, 50), ['k']),
    rect('k', 'b', box(0, 0, 10, 50)),
    rect('c', 'row', box(200, 0, 20, 50)),
    rect('x', 'row', box(50, 0, 100, 50), {
      layoutPosition: 'absolute',
      constraints: { horizontal: 'startEnd', vertical: 'start' },
    }),
  ];
  const wider = { id: 'c', frame: box(10, 0, 210, 50) };

  it('keeps what an absolute child started from, for the next change of the gesture', () => {
    for (const mixed of [false, true]) {
      const target = editorOf(stretched());
      const gesture = target.beginGesture()!;
      const grow = { type: 'setFrames', frames: [wider] } as const;
      if (mixed) {
        expect(gesture.replace([{ type: 'fitFrames', ids: ['b'] }, grow]).ok).toBe(true);
      } else {
        expect(gesture.replace([{ type: 'fitFrames', ids: ['b'] }]).ok).toBe(true);
        expect(frameIn(target, 'row').width).toBe(30);
        expect(frameIn(target, 'x').width).toBe(0);
        expect(gesture.update(grow).ok).toBe(true);
      }
      gesture.commit();
      expect(frameIn(target, 'row').width).toBe(220);
      expect(edges(frameIn(target, 'x'))).toEqual([50, 0, 100, 50]);
    }
  });

  it('gives the same in a gesture, also after an earlier replace, as outside one', () => {
    for (const ids of [['b'], ['b', 'y'], ['b', 'y', 'z']]) {
      const nodes = [
        ...stretched().map((node) =>
          node.id === 'row' ? { ...node, children: ['b', 'c', 'x', 'y', 'z'] } : node,
        ),
        frame('y', 'row', box(20, 0, 60, 50), ['ky'], {
          layoutPosition: 'absolute',
          constraints: { horizontal: 'scale', vertical: 'start' },
        }),
        rect('ky', 'y', box(5, 0, 90, 20)),
        frame('z', 'row', box(220, 0, 10, 50), ['kz']),
        rect('kz', 'z', box(0, 0, 400, 50)),
      ];
      const plain = editorOf(nodes);
      const target = editorOf(nodes);
      ok(plain, fit(...ids));
      const gesture = target.beginGesture()!;
      const command = { type: 'fitFrames', ids } as const;
      gesture.replace([{ type: 'fitFrames', ids: ['b'] }]);
      expect(gesture.replace([command]).ok).toBe(true);
      gesture.commit();
      expect(documentIn(target).nodes).toEqual(documentIn(plain).nodes);
      valid(documentIn(plain));
    }
  });

  const HUG = { autoLayout: autoLayout(), layoutSizing: sizing('hug', 'hug') };
  /** Runs `fitFrames` directly and in a gesture, which give the same. */
  const both = (nodes: readonly Loose[], ids: string[]): Editor => {
    const target = editorOf(nodes);
    ok(target, fit(...ids));
    const held = editorOf(nodes);
    const gesture = held.beginGesture()!;
    expect(gesture.replace([{ type: 'fitFrames', ids }]).ok).toBe(true);
    gesture.commit();
    expect(documentIn(held).nodes).toEqual(documentIn(target).nodes);
    return target;
  };

  it('maps a fitted frame in an absolute child once for each new size of the row', () => {
    for (const [horizontal, x, width] of [
      ['start', 70, 100],
      ['scale', 98 / 3, 140 / 3],
      ['end', -90, 100],
      ['startEnd', 55, 15],
    ] as const) {
      const only = (side: string) => ({ constraints: { horizontal: side, vertical: 'start' } });
      const target = both(
        [
          frame('R', 'p1', box(0, 0, 300, 50), ['W1', 'X', 'W2'], HUG),
          frame('W1', 'R', box(0, 0, 200, 50), ['d'], HUG),
          frame('d', 'W1', box(0, 0, 200, 50), ['d1']),
          rect('d1', 'd', box(0, 0, 50, 50)),
          frame('X', 'R', box(0, 0, 300, 50), ['B'], {
            layoutPosition: 'absolute',
            ...only('scale'),
          }),
          frame('B', 'X', box(50, 0, 200, 50), ['k'], only(horizontal)),
          rect('k', 'B', box(20, 0, 100, 50), only('scale')),
          frame('W2', 'R', box(200, 0, 100, 50), ['e'], HUG),
          frame('e', 'W2', box(0, 0, 100, 50), ['e1']),
          rect('e1', 'e', box(0, 0, 90, 50)),
        ],
        ['d', 'B', 'e'],
      );
      expect(frameIn(target, 'R').width).toBe(140);
      expect(frameIn(target, 'B').x).toBeCloseTo(x, 9);
      expect(frameIn(target, 'B').width).toBeCloseTo(width, 9);
    }
  });

  it('keeps an instance in an absolute child at the size of its fitted component', () => {
    const target = both(
      [
        { ...frame('s', 'p1', box(0, 200, 200, 50), ['m'], HUG), type: 'symbol' },
        frame('m', 's', box(0, 0, 200, 50), ['f']),
        frame('f', 'm', box(0, 0, 150, 40), ['f1']),
        rect('f1', 'f', box(0, 0, 50, 30)),
        frame('R', 'p1', box(0, 0, 300, 50), ['i1', 'a', 'X'], HUG),
        copyOf('i1', 'R', 's', box(0, 0, 200, 50), { layoutSizing: sizing('hug', 'hug') }),
        frame('a', 'R', box(200, 0, 100, 50), ['a1']),
        rect('a1', 'a', box(0, 0, 90, 50)),
        frame('X', 'R', box(0, 0, 300, 60), ['i2'], { layoutPosition: 'absolute' }),
        copyOf('i2', 'X', 's', box(0, 0, 200, 50), { layoutSizing: sizing('hug', 'hug') }),
      ],
      ['m', 'f', 'a'],
    );
    for (const id of ['s', 'i1', 'i2']) {
      expect(edges(frameIn(target, id)).slice(2), id).toEqual([50, 30]);
    }
  });

  it('keeps the starts of absolute children as the same resize by setFrames does', () => {
    const stretch = { constraints: { horizontal: 'startEnd', vertical: 'start' } };
    const end = { constraints: { horizontal: 'end', vertical: 'start' } };
    const hugs = { layoutSizing: sizing('hug', 'hug') };
    const scene = () => [
      frame('row', 'p1', box(0, 0, 300, 50), ['b', 'c', 'x'], HUG),
      frame('b', 'row', box(0, 0, 200, 50), ['k']),
      rect('k', 'b', box(0, 0, 10, 50)),
      rect('c', 'row', box(200, 0, 100, 50)),
      frame('x', 'row', box(50, 0, 100, 50), ['r', 'q', 'i'], {
        layoutPosition: 'absolute',
        ...stretch,
      }),
      rect('r', 'x', box(10, 0, 80, 10), stretch),
      rect('q', 'x', box(0, 20, 10, 10)),
      copyOf('i', 'x', 's', box(60, 30, 40, 10), { ...hugs, ...end }),
      { ...frame('s', 'p1', box(0, 900, 40, 10), ['s1'], HUG), type: 'symbol' },
      rect('s1', 's', box(0, 0, 40, 10)),
    ];
    const size = (id: string, width: number) =>
      ({ type: 'setFrames', frames: [{ id, frame: box(0, 0, width, 50) }] }) as const;
    const move = { type: 'setFrames', frames: [{ id: 'q', frame: box(55, 20, 10, 10) }] } as const;
    const fitB = { type: 'fitFrames', ids: ['b'] } as const;
    for (const before of [[], [size('c', 20)], [size('c', 20), move], [move]]) {
      const [made, wanted] = [fitB, size('b', 10)].map((change) => {
        const target = editorOf(scene());
        const gesture = target.beginGesture()!;
        expect(gesture.replace([...before, change]).ok).toBe(true);
        expect(gesture.update(size('c', 290)).ok).toBe(true);
        gesture.commit();
        return target;
      });
      for (const id of ['row', 'x', 'r', 'q', 'i']) {
        expect(edges(frameIn(made!, id)), id).toEqual(edges(frameIn(wanted!, id)));
      }
      expect(frameIn(made!, 'x').width).toBe(100);
      expect(frameIn(made!, 'r').width).toBe(80);
    }
  });

  it('starts a child with a fitted frame in it from the fit, also when it was mapped before', () => {
    const scale = { constraints: { horizontal: 'scale', vertical: 'start' } };
    const target = editorOf([
      frame('R', 'p1', box(0, 0, 300, 50), ['b', 'c', 'X'], HUG),
      rect('b', 'R', box(0, 0, 200, 50)),
      rect('c', 'R', box(200, 0, 100, 50)),
      frame('X', 'R', box(0, 0, 300, 50), ['B'], { layoutPosition: 'absolute', ...scale }),
      frame('B', 'X', box(0, 0, 120, 50), ['k'], scale),
      rect('k', 'B', box(0, 0, 60, 50), scale),
    ]);
    const size = (width: number) =>
      ({ type: 'setFrames', frames: [{ id: 'c', frame: box(200, 0, width, 50) }] }) as const;
    const gesture = target.beginGesture()!;
    expect(gesture.replace([size(40), { type: 'fitFrames', ids: ['B'] }, size(100)]).ok).toBe(true);
    gesture.commit();
    expect(frameIn(target, 'X').width).toBeCloseTo(300, 9);
    expect(frameIn(target, 'B').width).toBeCloseTo(60, 9);
    expect(frameIn(target, 'k').width).toBeCloseTo(60, 9);
  });

  it('is the same in a gesture for random auto layouts, and keeps their instances right', () => {
    let absolute = 0;
    for (let seed = 1; seed <= 150; seed += 1) {
      const { nodes, ids } = randomLayout(mulberry32(15600 + seed));
      const target = both(nodes, ids);
      valid(documentIn(target));
      const { width, height } = frameIn(target, 's');
      for (const node of Object.values(documentIn(target).nodes)) {
        if (node.type !== 'instance') continue;
        expect(edges(node.frame).slice(2), `seed ${seed} ${node.id}`).toEqual([width, height]);
      }
      if (ids.some((id) => nodes.some((node) => node.id === id && 'layoutPosition' in node))) {
        absolute += 1;
      }
    }
    expect(absolute).toBeGreaterThan(20);
    // 150 documents: 2 s here, but 3.4 to 5 s on the Windows runner of CI (V-132).
  }, 30_000);

  it('runs one layout for the frames of one row', () => {
    const count = 200;
    const ids = Array.from({ length: count }, (_, i) => `f${i}`);
    const target = editorOf([
      frame('row', 'p1', box(0, 0, count * 20, 20), ids, { autoLayout: autoLayout() }),
      ...ids.flatMap((id, i) => [
        frame(id, 'row', box(i * 20, 0, 20, 20), [`${id}k`]),
        rect(`${id}k`, id, box(5, 5, 7, 7)),
      ]),
    ]);
    const passes = vi.spyOn(Draft.prototype, 'finish');
    try {
      ok(target, fit(...ids));
      expect(passes).toHaveBeenCalledTimes(1);
    } finally {
      passes.mockRestore();
    }
    expect(edges(frameIn(target, 'f199'))).toEqual([199 * 7, 0, 7, 7]);
  });
});

describe('V156-C6 variables', () => {
  it('ends the binding of a width that changes, and keeps the one that does not', () => {
    const refs = { bindings: { width: { variable: 'side' }, height: { variable: 'side' } } };
    const target = createEditor({
      document: raw([
        frame('a', 'p1', box(0, 0, 40, 40), ['b'], refs),
        rect('b', 'a', box(0, 0, 25, 40)),
      ]),
    });
    ok(target, fit('a'));
    expect(edges(frameIn(target, 'a'))).toEqual([0, 0, 25, 40]);
    expect(refsOf(target, 'a')).toEqual(['height']);
  });
});

describe('V156-K3 the rule the menus use', () => {
  it('is the rule of the command', () => {
    const agree = (document: DocumentV8) => {
      for (const id of Object.keys(document.nodes)) {
        expect(isFittingFrame(document, id), id).toBe(isFitting(document, document.nodes[id]));
      }
    };
    for (let seed = 1; seed <= 40; seed += 1) agree(randomDocument(mulberry32(1560 + seed)));
    const seen = new Set<boolean>();
    for (const rotation of [0, 0.5, Math.PI / 2, Math.PI, -Math.PI, -Math.PI / 2]) {
      for (const layoutPosition of [undefined, 'absolute']) {
        for (const parent of ['row', 'p1']) {
          const inRow = parent === 'row';
          const document = layoutDocument([
            frame('row', 'p1', box(0, 0, 300, 100), inRow ? ['x', 'a'] : ['x'], {
              autoLayout: autoLayout(),
            }),
            rect('x', 'row', box(0, 0, 10, 10)),
            frame('a', parent, box(10, 0, 100, 100), ['b'], {
              rotation,
              layoutLimits: { minWidth: 80 },
              ...(layoutPosition === undefined || !inRow ? {} : { layoutPosition }),
            }),
            rect('b', 'a', box(5, 5, 10, 10)),
          ]);
          agree(document);
          seen.add(isFittingFrame(document, 'a'));
        }
      }
    }
    expect(seen).toEqual(new Set([true, false]));
  });
});
