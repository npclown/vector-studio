import { describe, expect, it } from 'vitest';
import type { DocumentCommand, Editor } from '../../packages/editor-core/src/index.js';
import { isAbsolute, linesOf } from '../../packages/editor-core/src/auto-layout.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { rotatedBounds } from '../../packages/editor-core/src/geometry.js';
import { HOLDERS, useHolder } from '../support/v125-holders.js';
import {
  autoLayout,
  box,
  editorOf,
  frame,
  frameIn,
  nodeIn,
  ok,
  rect,
  type LaidNode,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-127 (docs/plans/viz-v127-drop-keeps-hidden-contract.md): a layer moved, grouped or copied in
// an auto-layout frame without passing a visible one leaves the hidden layers in their places.

const HIDDEN = 'hij';
const ABSOLUTE = 'yz';

/**
 * The frame `f` at the page's origin with a layer per letter of `order`: `h`, `i`, `j` hidden,
 * `y`, `z` absolute, the others 40 × 20 in a row with gap 10, two to a line when it wraps.
 */
function row(order: string, wrap = false): Loose[] {
  let next = 0;
  return [
    frame('f', 'p1', box(0, 0, wrap ? 90 : 600, 200), [...order], {
      autoLayout: autoLayout({ gap: 10, ...(wrap ? { wrap } : {}) }),
    }),
    ...[...order].map((id) => {
      if (HIDDEN.includes(id)) return rect(id, 'f', box(20, 0, 40, 20), { visible: false });
      if (ABSOLUTE.includes(id)) {
        return rect(id, 'f', box(300, 100, 20, 10), { layoutPosition: 'absolute' });
      }
      const at = next;
      next += 1;
      return rect(
        id,
        'f',
        wrap ? box((at % 2) * 50, Math.floor(at / 2) * 30, 40, 20) : box(at * 50, 0, 40, 20),
      );
    }),
  ];
}

/** The children of `f`, a node that is not of the fixture by its number: `G`, `G2`. */
function order(target: Editor, id = 'f'): string {
  let made = 0;
  return nodeIn(target, id)
    .children!.map((child) =>
      /^[a-z]$/.test(child) ? child : (made++, `G${made > 1 ? made : ''}`),
    )
    .join('');
}

const lastIndex = (list: readonly string[], test: (id: string) => boolean) =>
  list.reduce((last, id, i) => (test(id) ? i : last), -1);
const nudge = (ids: string, dx = 1): DocumentCommand => ({
  type: 'nudgeNodes',
  ids: [...ids],
  dx,
  dy: 0,
});
const group = (ids: string): DocumentCommand => ({
  type: 'groupNodes',
  ids: [...ids],
  kind: 'group',
});
const set = (target: Editor, places: Record<string, readonly [number, number]>) =>
  ({
    type: 'setFrames',
    frames: Object.entries(places).map(([id, [x, y]]) => ({
      id,
      frame: { ...frameIn(target, id), x, y },
    })),
  }) as DocumentCommand;
const after = (start: string, command: DocumentCommand, wrap = false) => {
  const target = editorOf(row(start, wrap));
  ok(target, command);
  return order(target);
};

describe.each(HOLDERS)('V127-A01 moves that pass nothing, on a %s', (holder) => {
  useHolder(holder);

  it.each([
    ['ah', 'a'],
    ['ha', 'a'],
    ['ahbi', 'ab'],
    ['habi', 'ab'],
    ['hiab', 'ab'],
    ['ahb', 'a'],
    ['abh', 'b'],
    ['ahbi', 'b'],
    ['azb', 'ab'],
    ['azb', 'b'],
    ['ahzb', 'a'],
  ])('keeps %s when %s moves', (start, ids) => {
    const target = editorOf(row(start));
    const before = target.getSnapshot().document;
    ok(target, nudge(ids));
    expect(target.getSnapshot().document).toEqual(before);

    const steps = target.query({ type: 'history' });
    const { gesture } = internalsOf(target);
    gesture.begin();
    for (const dx of [3, 2]) {
      const places = [...ids].map((id) => [id, [before.nodes[id]!.frame.x + dx, 0]] as const);
      expect(gesture.update(set(target, Object.fromEntries(places))).ok).toBe(true);
    }
    gesture.commit();
    expect(target.getSnapshot().document).toEqual(before);
    expect(target.query({ type: 'history' })).toEqual(steps);
  });

  it('keeps the order when layers are aligned', () => {
    expect(after('ahbi', { type: 'alignNodes', ids: ['a', 'b'], edge: 'left' })).toBe('ahbi');
  });

  it.each([
    ['ahbi', 'hGi'],
    ['ahbic', 'hGic'],
    ['azb', 'zG'],
  ])('puts a container around a and b of %s in the place of b', (start, expected) => {
    expect(after(start, group('ab'))).toBe(expected);
    expect(after(start, { type: 'addAutoLayout', ids: ['a', 'b'] })).toBe(expected);
  });
});

describe('V127-A02 the other commands that make or split a container', () => {
  const commands: readonly DocumentCommand[] = [
    { type: 'booleanNodes', ids: ['a', 'b'], op: 'union' },
    { type: 'createSymbol', ids: ['a', 'b'] },
  ];
  it.each(commands)('$type', (command) => {
    expect(after('ahbi', command)).toBe('hGi');
    expect(after('ahbic', command)).toBe('hGic');
    expect(after('chazb', command)).toBe('chGz');
  });

  it('combineAsVariants', () => {
    const target = editorOf(row('ahbic'));
    const symbols = ['a', 'b'].flatMap((id) => ok(target, { type: 'createSymbol', ids: [id] }));
    expect(order(target)).toBe('GhG2ic');
    ok(target, { type: 'combineAsVariants', ids: symbols });
    expect(order(target)).toBe('hGic');
    const all = editorOf(row('ahbi'));
    const both = ['a', 'b'].flatMap((id) => ok(all, { type: 'createSymbol', ids: [id] }));
    ok(all, { type: 'combineAsVariants', ids: both });
    expect(order(all)).toBe('hGi');
  });

  it.each([
    ['ahbi', 'habi'],
    ['chabi', 'chabi'],
  ])('ungroupNodes of a and b in %s', (start, expected) => {
    const target = editorOf(row(start));
    const [made] = ok(target, group('ab'));
    ok(target, { type: 'ungroupNodes', id: made! });
    expect(order(target)).toBe(expected);
  });
});

describe('V127-A03 a frame that wraps', () => {
  it('keeps its order when nothing is passed', () => {
    expect(after('ahbicd', nudge('abcd'), true)).toBe('ahbicd');
    expect(after('ahbicd', nudge('c'), true)).toBe('ahbicd');
    expect(after('ahbicd', group('cd'), true)).toBe('ahbiG');
  });

  it.each([
    ['ahbicjd', 'chdiajb'],
    ['ahbzcd', 'chdzab'],
  ])('puts the layers of %s that swap lines into their indices', (start, expected) => {
    const target = editorOf(row(start, true));
    ok(target, set(target, { a: [0, 31], b: [50, 31], c: [0, 1], d: [50, 1] }));
    expect(order(target)).toBe(expected);
  });
});

describe('V127-A04 layers new to the frame', () => {
  const loose = (id: string, x: number) => rect(id, 'p1', box(x, 0, 40, 20));
  const into = (start: string, index: number, x: number, ids = 'x') => {
    const target = editorOf([...row(start), ...[...ids].map((id, i) => loose(id, x + i))]);
    ok(target, { type: 'moveNodes', ids: [...ids], parent: 'f', index });
    return order(target);
  };

  it.each([
    ['hi', 0, 0, 'xhi'],
    ['hi', 1, 0, 'hxi'],
    ['hi', 2, 0, 'hix'],
    // The index fits: x is right of a.
    ['ahi', 1, 90, 'axhi'],
    ['ahi', 2, 90, 'ahxi'],
    // It does not: x is left of a, then right of it.
    ['hai', 3, -90, 'hxai'],
    ['hai', 0, 90, 'haix'],
  ])('moves x into %s at %i, x = %i', (start, index, x, expected) => {
    expect(into(start, index, x)).toBe(expected);
  });

  it.each([
    ['hi', 0, 0, 'Ghi'],
    ['hi', 1, 0, 'hGi'],
    ['hi', 2, 0, 'hiG'],
    // Right of a, then left of it.
    ['ahi', 2, 90, 'ahGi'],
    ['ahi', 2, -90, 'Gahi'],
  ])('creates a layer in %s at %i, x = %i', (start, index, x, expected) => {
    const at = { frame: box(x, 0, 10, 10), parent: 'f', index };
    const command = { type: 'createRectangle', ...at } as DocumentCommand;
    expect(after(start, command)).toBe(expected);
  });

  it.each([
    ['hi', 0, 'hiG'],
    ['ahi', 90, 'ahiG'],
    ['hai', -90, 'hGai'],
  ])('pastes into %s from x = %i', (start, x, expected) => {
    const target = editorOf([...row(start), loose('x', x)]);
    ok(target, { type: 'copy', ids: ['x'] });
    ok(target, { type: 'setSelection', ids: ['f'] } as unknown as DocumentCommand);
    ok(target, { type: 'paste' });
    expect(order(target)).toBe(expected);
  });

  it('puts the copy of one layer after it, and copies of two as before', () => {
    expect(after('ahb', { type: 'duplicateNodes', ids: ['a'] })).toBe('aGhb');
    expect(after('ah', { type: 'duplicateNodes', ids: ['a'] })).toBe('aGh');
    expect(after('ahb', { type: 'duplicateNodes', ids: ['a', 'b'] })).toBe('ahGbG2');
  });

  it('keeps an absolute child above new layers only', () => {
    expect(into('ahbz', 4, 500)).toBe('ahbxz');
    expect(into('ahbiz', 5, 500, 'xw')).toBe('ahbixwz');
    expect(into('ahbz', 3, 500)).toBe('ahbxz');
    expect(into('zhab', 4, 500)).toBe('zhabx');
    expect(into('azb', 3, 500)).toBe('azbx');
  });

  it('keeps a hidden absolute child above a new layer too', () => {
    const nodes = row('ahbz').map((node) => (node.id === 'z' ? { ...node, visible: false } : node));
    const target = editorOf([...nodes, loose('x', 500)]);
    ok(target, { type: 'moveNodes', ids: ['x'], parent: 'f', index: 4 });
    expect(order(target)).toBe('ahbxz');
  });

  it('keeps the order in a column', () => {
    const nodes = [
      frame('f', 'p1', box(0, 0, 40, 200), ['a', 'h', 'b'], {
        autoLayout: autoLayout({ gap: 10, direction: 'vertical' }),
      }),
      rect('a', 'f', box(0, 0, 40, 20)),
      rect('h', 'f', box(0, 0, 40, 20), { visible: false }),
      rect('b', 'f', box(0, 30, 40, 20)),
    ];
    const target = editorOf(nodes);
    ok(target, { type: 'nudgeNodes', ids: ['a'], dx: 60, dy: 1 });
    expect(order(target)).toBe('ahb');
    ok(target, { type: 'nudgeNodes', ids: ['a'], dx: 0, dy: 40 });
    expect(order(target)).toBe('hba');
  });
});

describe('V127-A05 several updates in one gesture', () => {
  const enter = (index: number, extra: object = {}) =>
    ({ type: 'moveNodes', ids: ['x'], parent: 'f', index, ...extra }) as DocumentCommand;
  const nodes = (start: string, wrap: boolean) => [
    ...row(start, wrap),
    rect('x', 'p1', box(wrap ? 100 : 500, wrap ? 150 : 0, 40, 20)),
  ];

  it.each([false, true])('commits the order of the last update (wrap %s)', (wrap) => {
    for (const updates of [
      ['x', 'a'],
      ['a', 'x'],
    ]) {
      const start = wrap ? 'ahbic' : 'ahbi';
      const target = editorOf(nodes(start, wrap));
      const { gesture } = internalsOf(target);
      gesture.begin();
      for (const id of updates) {
        const update = id === 'x' ? enter(start.length) : set(target, { a: [1, 0] });
        expect(gesture.update(update).ok).toBe(true);
      }
      const live = order(target);
      expect(live).toBe(`${start}x`);
      gesture.commit();
      expect(order(target)).toBe(live);
    }
  });

  it('judges an entered layer by the lines of the beginning, as before (section 3)', () => {
    const target = editorOf(nodes('ab', true));
    const { gesture } = internalsOf(target);
    gesture.begin();
    expect(gesture.update(enter(2)).ok).toBe(true);
    expect(order(target)).toBe('abx');
    gesture.commit();
    // x is on a second line by now, left of b.
    expect(order(target)).toBe('axb');
  });

  it('puts a dropped layer behind an absolute child, also at the commit', () => {
    const target = editorOf(nodes('ahbz', false));
    const { gesture } = internalsOf(target);
    gesture.begin();
    expect(gesture.update(enter(4)).ok).toBe(true);
    expect(order(target)).toBe('ahbxz');
    expect(gesture.update(set(target, { b: [51, 0] })).ok).toBe(true);
    gesture.commit();
    expect(order(target)).toBe('ahbxz');
  });

  it("keeps a layer moved in with order 'index' above an absolute child", () => {
    const target = editorOf(nodes('az', false));
    const { gesture } = internalsOf(target);
    gesture.begin();
    expect(gesture.update(enter(2, { order: 'index' })).ok).toBe(true);
    expect(gesture.update(set(target, { a: [1, 0] })).ok).toBe(true);
    gesture.commit();
    expect(order(target)).toBe('azx');
  });

  it('drops every candidate as before when one passes a visible layer (section 3)', () => {
    const target = editorOf(row('ahbcd'));
    ok(target, set(target, { a: [1, 0], c: [151, 0] }));
    expect(order(target)).toBe('habdc');
    expect(after('abh', nudge('a', 60))).toBe('bha');
  });
});

/** The drop of V-34 section 4.1 and V78-E2, E2a as it was before V-127. */
function oldDrop(
  children: readonly string[],
  now: (id: string) => LaidNode,
  moving: readonly string[],
  lines: readonly (readonly LaidNode[])[] | null,
): string[] {
  const visible = (id: string) => now(id).visible && !isAbsolute(now(id));
  const centre = (id: string) => {
    const b = rotatedBounds(now(id));
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const list = children.filter((id) => !moving.includes(id));
  const insertLast = (id: string) => {
    if (!list.some((other) => isAbsolute(now(other)))) return void list.push(id);
    const at = lastIndex(list, visible) + 1;
    list.splice(at > 0 ? at : children.findIndex((other) => moving.includes(other)), 0, id);
  };
  if (lines === null) {
    for (const id of moving) {
      const at = list.findIndex(
        (other) => visible(other) && !moving.includes(other) && centre(other).x > centre(id).x,
      );
      if (at < 0) insertLast(id);
      else list.splice(at, 0, id);
    }
    return list;
  }
  const spans = lines.map((line) => {
    const boxes = line.map((node) => rotatedBounds(node));
    return [Math.min(...boxes.map((b) => b.y)), Math.max(...boxes.map((b) => b.y + b.height))];
  });
  const lineOf = new Map(lines.flatMap((line, i) => line.map((node) => [node.id, i] as const)));
  for (const id of moving) {
    const own = centre(id);
    const found = spans.findIndex(
      ([, bottom], i) => i < spans.length - 1 && own.y < (bottom! + spans[i + 1]![0]!) / 2,
    );
    const line = found < 0 ? spans.length - 1 : found;
    const inLine = (other: string) => lineOf.get(other) === line && visible(other);
    let at = list.findIndex((other) => inLine(other) && centre(other).x > own.x);
    if (at < 0) at = lastIndex(list, inLine) + 1;
    if (at === 0 && !(list.length > 0 && inLine(list[0]!))) {
      at = list.findIndex((other) => (lineOf.get(other) ?? -1) > line && visible(other));
    }
    lineOf.set(id, line);
    if (at < 0) insertLast(id);
    else list.splice(at, 0, id);
  }
  return list;
}

describe('V127-A06 random frames and commands', () => {
  let state = 127;
  const random = (n: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * n);
  };

  it.each([false, true])(
    'keeps the sequence of the old drop (wrap %s)',
    (wrap) => {
      const seen = { kept: 0, badge: 0, shared: 0, dropped: 0 };
      for (let run = 0; run < 3000; run += 1) {
        const start = [...'abcdhijyz']
          .filter(() => random(3) > 0)
          .map((id) => [random(1000), id] as const)
          .sort((a, b) => a[0] - b[0])
          .map(([, id]) => id)
          .join('');
        const nodes = row(start, wrap).map((node) =>
          node.id !== 'f' && random(8) === 0 ? { ...node, rotation: 90 } : node,
        );
        const outside = [...'xw'].map((id) =>
          rect(id, 'p1', box(random(200), random(100), 40, 20)),
        );
        const target = editorOf([...nodes, ...outside]);
        // A first layout, so that the stored frames are those of the engine.
        ok(target, { type: 'setLayout', ids: ['f'], autoLayout: { gap: 11 } });
        const before = nodeIn(target, 'f');
        const parts = before
          .children!.map((id) => nodeIn(target, id))
          .filter((node) => node.visible && !isAbsolute(node));
        const lines = wrap && parts.length > 0 ? (linesOf(before, parts) as LaidNode[][]) : null;

        const flow = parts.map((node) => node.id);
        const entering = random(2) === 0 || flow.length === 0;
        const ids = (entering ? ['x', 'w'] : flow).filter(() => random(2) === 0);
        if (ids.length === 0) continue;
        const placed = new Map<string, LaidNode>();
        const left = [...before.children!];
        if (entering) {
          const index = random(left.length + 1);
          left.splice(index, 0, ...ids);
          ok(target, { type: 'moveNodes', ids, parent: 'f', index });
          for (const id of ids) {
            placed.set(id, {
              ...nodeIn(target, id),
              frame: outside.find((n) => n.id === id)!.frame as never,
            });
          }
        } else {
          const small = random(2) === 0;
          const frames = ids.map((id) => {
            const own = frameIn(target, id);
            const by = () => (small ? 1 : random(201) - 100);
            return { id, frame: { ...own, x: own.x + by(), y: own.y + (wrap ? by() : 0) } };
          });
          for (const { id, frame: to } of frames)
            placed.set(id, { ...nodeIn(target, id), frame: to });
          ok(target, { type: 'setFrames', frames });
        }
        const old = new Map(parts.map((node) => [node.id, node] as const));
        const now = (id: string) => placed.get(id) ?? old.get(id) ?? nodeIn(target, id);
        const visible = (id: string) => now(id).visible && !isAbsolute(now(id));
        const moving = left.filter((id) => {
          const from = old.get(id)?.frame;
          const to = placed.get(id)?.frame;
          return to !== undefined && (from === undefined || from.x !== to.x || from.y !== to.y);
        });
        if (moving.length === 0) continue;
        const dropped = oldDrop(left, now, moving, lines);
        const result = nodeIn(target, 'f').children!;
        const sequence = (list: readonly string[]) => list.filter(visible).join('');
        const note = `${start}: ${left.join('')}, ${moving.join('')}`;
        expect(sequence(result), note).toBe(sequence(dropped));
        if (sequence(dropped) !== sequence(left)) {
          if (left.some((id) => visible(id) && !moving.includes(id))) {
            seen.dropped += 1;
            expect(result, note).toEqual(dropped);
          } else {
            seen.shared += 1;
            expect(result.map((id) => (visible(id) ? '.' : id))).toEqual(
              left.map((id) => (visible(id) ? '.' : id)),
            );
          }
          continue;
        }
        // E1's exception, step by step: a new layer above an absolute child, over an old layer.
        const expected = [...left];
        const isNew = (id: string) => entering && moving.includes(id);
        const p = lastIndex(expected, (id) => visible(id) && !isNew(id));
        const badge = expected.findIndex((id, i) => i > p && isAbsolute(now(id)));
        if (p >= 0 && badge >= 0) {
          let at = badge;
          for (const id of left.slice(badge).filter(isNew)) {
            expected.splice(expected.indexOf(id), 1);
            expected.splice(at, 0, id);
            at += 1;
          }
        }
        expect(result, note).toEqual(expected);
        if (expected.join('') === left.join('')) seen.kept += 1;
        else seen.badge += 1;
      }
      expect(seen.kept).toBeGreaterThan(300);
      expect(seen.badge).toBeGreaterThan(10);
      expect(seen.dropped).toBeGreaterThan(100);
      if (wrap) expect(seen.shared).toBeGreaterThan(20);
      else expect(seen.shared).toBe(0);
    },
    30_000,
  );
});
