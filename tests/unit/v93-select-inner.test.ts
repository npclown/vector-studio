import { serializeDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type CommandResult,
  type Editor,
  type EditorOptions,
  type Modifiers,
  type PagePoint,
} from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';
import {
  autoLayout,
  box,
  documentOf,
  frame,
  ok,
  rect,
  text,
  type Box,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-93 contract (docs/plans/viz-v93-select-inner-contract.md), V93-A01 to A05: the deep click, the
// waiting press, the parent and sibling keys, and how Tab leaves the canvas.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const mods = (...names: (keyof Modifiers)[]): Modifiers => ({
  ...none,
  ...Object.fromEntries(names.map((name) => [name, true])),
});
const CTRL = mods('ctrl');
const at = (x: number, y: number): PagePoint => ({ x, y });

const without = (node: Loose, ...keys: string[]): Loose =>
  Object.fromEntries(Object.entries(node).filter(([name]) => !keys.includes(name))) as Loose;

/** A path node over `outline`, x then y of each corner as a part of the box. */
function path(id: string, parent: string, bounds: Box, outline: readonly number[]): Loose {
  const verbs = ['move', ...Array.from({ length: outline.length / 2 - 1 }, () => 'line'), 'close'];
  return {
    ...without(rect(id, parent, bounds), 'cornerRadii'),
    type: 'path',
    path: { verbs, points: outline, fillRule: 'nonzero' },
  };
}

function group(
  id: string,
  parent: string,
  bounds: Box,
  children: string[],
  extra: Record<string, unknown> = {},
): Loose {
  const node = frame(id, parent, bounds, children);
  return { ...without(node, 'fill', 'stroke'), type: 'group', ...extra };
}

function editorOf(nodes: readonly Loose[], options: EditorOptions = {}): Editor {
  const target = createEditor({
    document: JSON.parse(JSON.stringify(documentOf(nodes))) as unknown,
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    ...options,
  });
  ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  return target;
}

type Pointer = 'pointerdown' | 'pointermove' | 'pointerup' | 'doubleclick';
const send = (target: Editor, kind: Pointer, point: PagePoint, modifiers = none): CommandResult =>
  target.execute({ type: 'input', event: { kind, point, modifiers } });

function click(target: Editor, point: PagePoint, modifiers = CTRL): void {
  send(target, 'pointerdown', point, modifiers);
  send(target, 'pointerup', point, modifiers);
}

function doubleClick(target: Editor, point: PagePoint, modifiers = CTRL): void {
  click(target, point, modifiers);
  click(target, point, modifiers);
  send(target, 'doubleclick', point, modifiers);
}

function drag(target: Editor, points: readonly PagePoint[], modifiers = CTRL): void {
  send(target, 'pointerdown', points[0]!, modifiers);
  points.slice(1, -1).forEach((point) => send(target, 'pointermove', point, modifiers));
  send(target, 'pointerup', points.at(-1)!, modifiers);
}

function key(
  target: Editor,
  name: string,
  modifiers = none,
  extra: { kind?: 'keydown' | 'keyup'; repeat?: boolean } = {},
): boolean {
  const { kind = 'keydown', repeat } = extra;
  const result = target.execute({
    type: 'input',
    event: { kind, key: name, modifiers, ...(repeat === undefined ? {} : { repeat }) },
  });
  if (!result.ok) throw new Error(result.code);
  return result.consumed === true;
}
const tab = (target: Editor, ...names: (keyof Modifiers)[]) => key(target, 'Tab', mods(...names));

const selected = (target: Editor) => target.query({ type: 'selection' });
const scope = (target: Editor) => target.query({ type: 'scope' });
const select = (target: Editor, ...ids: string[]) => ok(target, { type: 'setSelection', ids });
const documentText = (target: Editor) => serializeDocument(target.query({ type: 'document' }));

/**
 * Group g (in it b, and group h of c and d) at 0..200; frame f at 300..500 with a nested frame n
 * (holding e) and a rectangle k.
 */
const scene = (): Loose[] => [
  group('g', 'p1', box(0, 0, 200, 100), ['b', 'h']),
  rect('b', 'g', box(0, 0, 40, 40)),
  group('h', 'g', box(100, 0, 100, 100), ['c', 'd']),
  rect('c', 'h', box(0, 0, 40, 40)),
  rect('d', 'h', box(60, 60, 40, 40)),
  frame('f', 'p1', box(300, 0, 200, 200), ['n', 'k'], { fill: WHITE }),
  frame('n', 'f', box(20, 20, 100, 100), ['e'], { fill: { r: 1, g: 0, b: 1, a: 1 } }),
  rect('e', 'n', box(10, 10, 30, 30)),
  rect('k', 'f', box(140, 140, 40, 40)),
];
const B = at(20, 20);
const C = at(120, 20);
const WHITE = { r: 1, g: 1, b: 1, a: 1 };
const D = at(180, 80);
const E = at(345, 45);
const N = at(400, 100);
const K = at(460, 160);
const F = at(310, 180);
const EMPTY = at(250, 300);

describe('V93-A01 a click with the deep key', () => {
  it('selects the inner layer and sets the scope to its container', () => {
    const target = editorOf(scene());
    click(target, C, none);
    expect(selected(target)).toEqual(['g']);
    for (const [point, id, inside] of [
      [C, 'c', 'h'],
      [B, 'b', 'g'],
      [E, 'e', 'n'],
      [N, 'n', null],
      [K, 'k', null],
      [F, 'f', null],
    ] as const) {
      click(target, point);
      expect([selected(target), scope(target)]).toEqual([[id], inside]);
    }
  });

  it('is Ctrl on other platforms and Meta on a Mac, never with Alt', () => {
    const other = editorOf(scene());
    click(other, C, mods('meta'));
    expect(selected(other)).toEqual(['g']);
    const mac = editorOf(scene(), { platform: 'mac' });
    click(mac, C, CTRL);
    expect(selected(mac)).toEqual(['g']);
    click(mac, C, mods('meta'));
    expect(selected(mac)).toEqual(['c']);
    const alt = editorOf(scene());
    const plainAlt = editorOf(scene());
    click(alt, C, mods('ctrl', 'alt'));
    click(plainAlt, C, mods('alt'));
    expect(selected(alt)).toEqual(selected(plainAlt));
  });

  it('is not limited by the scope, whose own background it takes, and a plain click goes on there', () => {
    const target = editorOf(scene());
    ok(target, { type: 'setScope', id: 'n' });
    click(target, N);
    expect([selected(target), scope(target)]).toEqual([['n'], null]);
    ok(target, { type: 'setScope', id: 'n' });
    click(target, C);
    expect([selected(target), scope(target)]).toEqual([['c'], 'h']);
    click(target, D, none);
    expect([selected(target), scope(target)]).toEqual([['d'], 'h']);
  });

  it('passes a locked or hidden layer, and on nothing acts as a plain click', () => {
    for (const extra of [{ locked: true }, { visible: false }]) {
      const over = [...scene(), rect('z', 'p1', box(100, 0, 60, 60), extra)];
      const target = editorOf(over);
      click(target, C);
      expect(selected(target)).toEqual(['c']);
    }
    const target = editorOf(scene());
    select(target, 'b');
    ok(target, { type: 'setScope', id: 'g' });
    click(target, EMPTY);
    const plain = editorOf(scene());
    select(plain, 'b');
    ok(plain, { type: 'setScope', id: 'g' });
    click(plain, EMPTY, none);
    expect([selected(target), scope(target)]).toEqual([selected(plain), scope(plain)]);
  });

  it('takes an instance as a whole, and a layer inside a component', () => {
    const target = editorOf(scene());
    ok(target, { type: 'setScope', id: null });
    const [symbol] = ok(target, { type: 'createSymbol', ids: ['k'] });
    const [instance] = ok(target, {
      type: 'createInstance',
      symbol: symbol!,
      frame: box(600, 0, 40, 40),
    });
    select(target);
    click(target, at(620, 20));
    expect(selected(target)).toEqual([instance]);
    click(target, K);
    expect(selected(target)).toEqual(['k']);
  });

  it('takes a layer of a variant in a top-level set, and never the source of a mask', () => {
    const set = editorOf([
      { ...frame('s', 'p1', box(0, 0, 200, 100), ['v']), type: 'symbolSet' },
      {
        ...frame('v', 's', box(10, 10, 100, 80), ['b'], { fill: WHITE, variant: { state: 'on' } }),
        type: 'symbol',
      },
      rect('b', 'v', box(0, 0, 40, 40)),
    ]);
    click(set, at(30, 30));
    expect([selected(set), scope(set)]).toEqual([['b'], 'v']);
    click(set, at(100, 80));
    expect([selected(set), scope(set)]).toEqual([['v'], null]);
    const mask = editorOf([
      group('g', 'p1', box(0, 0, 100, 100), ['m', 'b'], { type: 'maskGroup' }),
      path('m', 'g', box(0, 0, 100, 100), [0, 0, 1, 0, 1, 1, 0, 1]),
      rect('b', 'g', box(0, 0, 40, 40)),
    ]);
    click(mask, at(20, 20));
    expect(selected(mask)).toEqual(['b']);
    click(mask, at(80, 80));
    expect(selected(mask)).toEqual([]);
  });

  it('with Shift toggles, and its selected ancestors and descendants leave', () => {
    const both = mods('ctrl', 'shift');
    const target = editorOf(scene());
    select(target, 'g', 'k');
    click(target, C, both);
    expect(new Set(selected(target))).toEqual(new Set(['k', 'c']));
    click(target, C, both);
    expect(selected(target)).toEqual(['k']);
    select(target, 'e');
    click(target, N, both);
    expect(selected(target)).toEqual(['n']);
    // The scope stays while it holds the selection, else it becomes the page.
    select(target, 'c');
    ok(target, { type: 'setScope', id: 'g' });
    click(target, B, both);
    expect([new Set(selected(target)), scope(target)]).toEqual([new Set(['c', 'b']), 'g']);
    click(target, K, both);
    expect(scope(target)).toBe(null);
  });
});

describe('V93-A02 a press with the deep key waits', () => {
  const setups: [string, (target: Editor) => void, PagePoint][] = [
    ['an unselected group', () => {}, C],
    ['a selected group', (t) => select(t, 'g'), C],
    [
      'a selected inner layer',
      (t) => {
        select(t, 'c');
        ok(t, { type: 'setScope', id: 'h' });
      },
      C,
    ],
    ["the scope's background", (t) => ok(t, { type: 'setScope', id: 'n' }), N],
    ['a frame background', () => {}, F],
    ['empty canvas', () => {}, EMPTY],
  ];

  /** What today's Ctrl-drag gives: the platform whose deep key is Meta runs Ctrl presses as before. */
  it.each(setups)('a drag from %s gives what it gave before', (_, prepare, from) => {
    const paths = [
      [from, at(from.x + 3, from.y + 3), at(from.x + 33, from.y + 21)],
      // The release is the first move; the pointer comes back below the threshold.
      [from, at(from.x + 33, from.y + 21)],
      [from, at(from.x + 33, from.y + 21), at(from.x + 1, from.y)],
    ];
    for (const path of paths) {
      const target = editorOf(scene());
      const before = editorOf(scene(), { platform: 'mac' });
      [target, before].forEach((each) => {
        prepare(each);
        drag(each, path);
      });
      expect(documentText(target)).toBe(documentText(before));
      expect([selected(target), scope(target)]).toEqual([selected(before), scope(before)]);
    }
  });

  it('is a click below 4 CSS px at the zoom, and changes nothing before the release', () => {
    for (const zoom of [1, 2]) {
      for (const [distance, id] of [
        [3.9 / zoom, 'c'],
        [4 / zoom, 'g'],
      ] as const) {
        const target = editorOf(scene());
        ok(target, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom } });
        const before = documentText(target);
        send(target, 'pointerdown', C, CTRL);
        send(target, 'pointermove', at(C.x + 1 / zoom, C.y), CTRL);
        expect([selected(target), scope(target), documentText(target)]).toEqual([[], null, before]);
        send(target, 'pointerup', at(C.x + distance, C.y), CTRL);
        expect(selected(target)).toEqual([id]);
        expect(documentText(target) === before).toBe(id === 'c');
      }
    }
  });

  it('leaves the handles alone; a click on a resize edge selects the inner layer', () => {
    const corner = editorOf(scene());
    select(corner, 'g');
    drag(corner, [at(200, 100), at(210, 110), at(220, 110)]);
    expect(corner.query({ type: 'node', id: 'g' })?.frame.width).toBeGreaterThan(200);
    const turn = [at(206, 106), at(180, 140), at(150, 150)];
    const [now, before] = [editorOf(scene()), editorOf(scene(), { platform: 'mac' })];
    [now, before].forEach((each) => {
      select(each, 'g');
      drag(each, turn);
    });
    expect(now.query({ type: 'node', id: 'g' })?.rotation).not.toBe(0);
    expect(documentText(now)).toBe(documentText(before));
    const edge = editorOf([
      group('g', 'p1', box(0, 0, 200, 100), ['c', 'd']),
      rect('c', 'g', box(0, 0, 200, 60)),
      rect('d', 'g', box(0, 60, 200, 40)),
    ]);
    select(edge, 'g');
    click(edge, at(60, 1));
    expect(selected(edge)).toEqual(['c']);
  });
});

describe('V93-A03 modes, a lost press and double clicks', () => {
  const drawn = () => [
    group('g', 'p1', box(0, 0, 200, 100), ['c', 'd']),
    path('c', 'g', box(0, 0, 40, 40), [0, 0, 1, 0, 1, 1, 0, 1]),
    text('d', 'g', box(100, 0, 60, 20), 'hello'),
    rect('z', 'p1', box(300, 0, 50, 50)),
  ];

  it('ends an edit mode on a press at another layer, which it then selects', () => {
    const target = editorOf(drawn());
    ok(target, { type: 'enterPathEdit', id: 'c' });
    send(target, 'pointerdown', at(320, 20), CTRL);
    expect(target.query({ type: 'pathEdit' })).toBeNull();
    send(target, 'pointerup', at(320, 20), CTRL);
    expect(selected(target)).toEqual(['z']);
    ok(target, { type: 'enterTextEdit', id: 'd' });
    click(target, at(320, 20));
    expect([target.query({ type: 'textEdit' }), selected(target)]).toEqual([null, ['z']]);
  });

  it("keeps path edit's own presses", () => {
    const target = editorOf(drawn());
    ok(target, { type: 'enterPathEdit', id: 'c' });
    click(target, at(20, 20));
    expect(target.query({ type: 'pathEdit' })?.id).toBe('c');
    // Also its fill under another layer, and the background of the scope it lies in.
    const nested = (platform: 'mac' | 'other') => {
      const each = editorOf(
        [
          frame('f', 'p1', box(0, 0, 200, 100), ['c', 'o'], { fill: WHITE }),
          path('c', 'f', box(0, 0, 40, 40), [0, 0, 1, 0, 1, 1, 0, 1]),
          rect('o', 'f', box(10, 10, 20, 20)),
        ],
        { platform },
      );
      ok(each, { type: 'setScope', id: 'f' });
      ok(each, { type: 'enterPathEdit', id: 'c' });
      return each;
    };
    const state = (each: Editor) => [each.query({ type: 'pathEdit' }), selected(each), scope(each)];
    for (const [points, mode] of [
      [[at(20, 20), at(20, 20)], 'c'],
      [[at(150, 80), at(150, 80)], undefined],
      [[at(150, 80), at(30, 30), at(-5, -5)], 'c'],
    ] as const) {
      // On a Mac a Ctrl press is a plain one, as it was everywhere before.
      const [now, before] = [nested('other'), nested('mac')];
      [now, before].forEach((each) => drag(each, points));
      expect(state(now)).toEqual(state(before));
      expect(now.query({ type: 'pathEdit' })?.id).toBe(mode);
    }
  });

  it('in crop mode a press on the picture is the crop, one on another layer ends it', () => {
    const target = editorOf([rect('i', 'p1', box(0, 0, 100, 100)), ...scene().slice(5)]);
    ok(target, { type: 'setImageFill', ids: ['i'], asset: makeAsset(1, 200, 100) });
    ok(target, { type: 'enterImageCrop', id: 'i' });
    drag(target, [at(50, 50), at(60, 50), at(70, 50)]);
    expect([target.query({ type: 'imageCrop' })?.id, selected(target)]).toEqual(['i', ['i']]);
    click(target, E);
    expect([target.query({ type: 'imageCrop' }), selected(target)]).toEqual([null, ['e']]);
  });

  it('gradient edit mode does as crop mode does', () => {
    const stops = [
      { offset: 0, color: WHITE },
      { offset: 1, color: { ...WHITE, r: 0 } },
    ];
    const fill = { kind: 'linear', transform: [1, 0, 0, 1, 0, 0.5], stops, spread: 'pad' };
    const paint = { kind: 'fill', index: 0 } as const;
    const target = editorOf([
      group('g', 'p1', box(0, 0, 210, 100), ['i', 'j']),
      rect('i', 'g', box(0, 0, 100, 100), { fill }),
      rect('j', 'g', box(150, 0, 60, 60)),
    ]);
    const mode = () => target.query({ type: 'gradientEdit' })?.id;
    ok(target, { type: 'enterGradientEdit', id: 'i', paint });
    click(target, at(50, 90));
    expect([mode(), selected(target)]).toEqual(['i', ['i']]);
    expect([tab(target), mode()]).toEqual([false, 'i']);
    click(target, at(180, 30));
    expect([mode(), selected(target), scope(target)]).toEqual([undefined, ['j'], 'g']);
    ok(target, { type: 'enterGradientEdit', id: 'i', paint });
    expect(key(target, 'Enter', mods('shift'))).toBe(true);
    expect([mode(), selected(target)]).toEqual([undefined, ['g']]);
  });

  it.each<[string, (target: Editor) => void]>([
    ['Escape', (t) => expect(key(t, 'Escape')).toBe(true)],
    [
      'pointercancel',
      (t) => t.execute({ type: 'input', event: { kind: 'pointercancel', modifiers: none } }),
    ],
    [
      'a tool change',
      (t) => {
        ok(t, { type: 'setTool', tool: 'rectangle' });
        ok(t, { type: 'setTool', tool: 'select' });
      },
    ],
    [
      'a page change',
      (t) => {
        const [page] = ok(t, { type: 'addPage' });
        ok(t, { type: 'setActivePage', id: page! });
        ok(t, { type: 'setActivePage', id: 'p1' });
        select(t, 'k');
      },
    ],
  ])('%s drops the waiting press', (_, drop) => {
    const target = editorOf(scene());
    select(target, 'k');
    send(target, 'pointerdown', C, CTRL);
    drop(target);
    send(target, 'pointermove', at(C.x + 50, C.y), CTRL);
    send(target, 'pointerup', at(C.x + 50, C.y), CTRL);
    expect(selected(target)).toEqual(['k']);
  });

  it('other keys do nothing while it waits, and a layer removed by the host is not selected', () => {
    const target = editorOf(scene());
    select(target, 'k');
    const before = documentText(target);
    send(target, 'pointerdown', C, CTRL);
    for (const name of ['Delete', 'Tab', 'z', 'Shift', 'Alt', 'Control']) {
      expect([name, key(target, name, CTRL)]).toEqual([name, true]);
    }
    expect([documentText(target), selected(target)]).toEqual([before, ['k']]);
    ok(target, { type: 'deleteNodes', ids: ['c'] });
    send(target, 'pointerup', C, CTRL);
    expect(selected(target)).toEqual(['k']);
  });

  it('a double-click opens the inner path, text and frame', () => {
    const target = editorOf(drawn());
    doubleClick(target, at(20, 20));
    expect(target.query({ type: 'pathEdit' })?.id).toBe('c');
    const typed = editorOf(drawn());
    doubleClick(typed, at(110, 10));
    expect(typed.query({ type: 'textEdit' })).toMatchObject({ id: 'd' });
    const entered = editorOf(scene());
    doubleClick(entered, N);
    expect(scope(entered)).toBe('n');
    // With Shift the clicks toggle twice.
    const both = editorOf(scene());
    click(both, C, mods('ctrl', 'shift'));
    expect(selected(both)).toEqual(['c']);
    click(both, C, mods('ctrl', 'shift'));
    expect(selected(both)).toEqual([]);
  });
});

describe('V93-A04 the parent and sibling keys', () => {
  const parent = (target: Editor, repeat = false) =>
    key(target, 'Enter', mods('shift'), { repeat });

  it('Shift+Enter goes up to the page child, once per press', () => {
    const target = editorOf(scene());
    select(target, 'c');
    expect(parent(target)).toBe(true);
    expect([selected(target), scope(target)]).toEqual([['h'], 'g']);
    expect(parent(target, true)).toBe(true);
    expect(selected(target)).toEqual(['h']);
    parent(target);
    expect([selected(target), scope(target)]).toEqual([['g'], null]);
    expect(parent(target)).toBe(true);
    expect(selected(target)).toEqual(['g']);
    select(target);
    expect(parent(target)).toBe(true);
    expect(selected(target)).toEqual([]);
  });

  it('several layers: each parent, and one inside another drops out', () => {
    const target = editorOf(scene());
    select(target, 'c', 'e');
    parent(target);
    expect([new Set(selected(target)), scope(target)]).toEqual([new Set(['h', 'n']), null]);
    // Parents h and g: h lies in g.
    select(target, 'c', 'b');
    parent(target);
    expect([selected(target), scope(target)]).toEqual([['g'], null]);
    select(target, 'c', 'g');
    parent(target);
    expect(selected(target)).toEqual(['g']);
  });

  it('ends path edit for an inner path and keeps it for a page child', () => {
    const shape = (id: string, owner: string) =>
      path(id, owner, box(0, 0, 40, 40), [0, 0, 1, 0, 1, 1]);
    const target = editorOf([
      group('g', 'p1', box(0, 0, 40, 40), ['c']),
      shape('c', 'g'),
      shape('q', 'p1'),
    ]);
    ok(target, { type: 'enterPathEdit', id: 'q' });
    expect([parent(target), target.query({ type: 'pathEdit' })?.id]).toEqual([true, 'q']);
    ok(target, { type: 'enterPathEdit', id: 'c' });
    parent(target);
    expect([target.query({ type: 'pathEdit' }), selected(target)]).toEqual([null, ['g']]);
  });

  it('ends crop mode for an inner picture; breaks the line in a text', () => {
    const target = editorOf([
      group('g', 'p1', box(0, 0, 100, 100), ['i', 'd']),
      rect('i', 'g', box(0, 0, 100, 100)),
      text('d', 'g', box(0, 0, 60, 20), 'hello'),
      rect('q', 'p1', box(200, 0, 100, 100)),
    ]);
    ok(target, { type: 'setImageFill', ids: ['i', 'q'], asset: makeAsset(1, 200, 100) });
    ok(target, { type: 'enterImageCrop', id: 'q' });
    expect([parent(target), target.query({ type: 'imageCrop' })?.id]).toEqual([true, 'q']);
    expect([tab(target), key(target, 'm', CTRL), tab(target)]).toEqual([false, true, false]);
    ok(target, { type: 'enterImageCrop', id: 'i' });
    parent(target);
    expect([target.query({ type: 'imageCrop' }), selected(target)]).toEqual([null, ['g']]);
    ok(target, { type: 'enterTextEdit', id: 'd' });
    parent(target);
    expect(target.query({ type: 'textEdit' })).toMatchObject({ id: 'd' });
    // `releaseTab` does nothing there: after the text, Tab selects siblings.
    key(target, 'm', CTRL);
    ok(target, { type: 'exitTextEdit' });
    select(target, 'd');
    expect([tab(target), selected(target)]).toEqual([true, ['i']]);
  });

  it('two siblings give their one parent; the pen takes the key for its path', () => {
    const target = editorOf(scene());
    select(target, 'c', 'd');
    parent(target);
    expect([selected(target), scope(target)]).toEqual([['h'], 'g']);
    ok(target, { type: 'setTool', tool: 'path' });
    for (const point of [at(20, 200), at(60, 240)]) click(target, point, none);
    const count = Object.keys(target.query({ type: 'document' }).nodes).length;
    parent(target);
    expect(Object.keys(target.query({ type: 'document' }).nodes)).toHaveLength(count + 1);
  });

  const row = (extra: Record<string, unknown> = {}, last: Record<string, unknown> = {}) => [
    frame('f', 'p1', box(0, 0, 400, 100), ['w', 'x', 'y', 'z'], extra),
    ...['w', 'x', 'y', 'z'].map((id, index) =>
      rect(id, 'f', box(index * 50, 0, 40, 40), id === 'y' ? last : {}),
    ),
  ];
  const walk = (target: Editor, count: number, ...names: (keyof Modifiers)[]) =>
    Array.from({ length: count }, () => {
      expect(tab(target, ...names)).toBe(true);
      return selected(target).join();
    }).join(' ');

  it('Tab goes down the layer list and round, Shift+Tab up; auto layout goes in its flow', () => {
    const target = editorOf(row());
    select(target, 'z');
    expect(walk(target, 4)).toBe('y x w z');
    expect(walk(target, 4, 'shift')).toBe('w x y z');
    const flow = editorOf(row({ autoLayout: autoLayout() }, { layoutPosition: 'absolute' }));
    select(flow, 'w');
    expect(walk(flow, 4)).toBe('x y z w');
    expect(walk(flow, 4, 'shift')).toBe('z y x w');
  });

  it('goes on from the last selected layer, past the selected ones, and repeats when held', () => {
    const target = editorOf(row());
    select(target, 'z', 'x');
    expect(walk(target, 1)).toBe('w');
    select(target, 'w', 'y');
    expect(walk(target, 1)).toBe('z');
    select(target, 'y', 'x');
    expect(walk(target, 1, 'shift')).toBe('z');
    tab(target);
    key(target, 'Tab', none, { repeat: true });
    expect(selected(target)).toEqual(['x']);
  });

  it('passes hidden and locked siblings, sets the scope and works between page children', () => {
    for (const extra of [{ locked: true }, { visible: false }]) {
      const target = editorOf(row({}, extra));
      select(target, 'z');
      expect(walk(target, 1)).toBe('x');
      select(target, 'y');
      expect(walk(target, 1)).toBe('x');
    }
    const target = editorOf(scene());
    select(target, 'c');
    expect(walk(target, 1)).toBe('d');
    expect(scope(target)).toBe('h');
    select(target, 'g');
    expect(walk(target, 2)).toBe('f g');
    expect(scope(target)).toBe(null);
  });
});

describe('V93-A05 leaving the canvas', () => {
  const chosen = (...ids: string[]) => {
    const target = editorOf(scene());
    select(target, ...ids);
    return target;
  };
  const up = (target: Editor, ...names: (keyof Modifiers)[]) =>
    key(target, 'Tab', mods(...names), { kind: 'keyup' });
  const blur = (target: Editor) =>
    target.execute({ type: 'input', event: { kind: 'pointercancel', modifiers: none } });

  it('a Tab that selects nothing is not consumed', () => {
    const inside = (extra: Record<string, unknown>) => {
      const target = editorOf([
        group('g', 'p1', box(0, 0, 90, 40), ['b', 'c'], extra),
        rect('b', 'g', box(0, 0, 40, 40)),
        path('c', 'g', box(50, 0, 40, 40), [0, 0, 1, 0, 1, 1]),
      ]);
      select(target, 'b');
      return target;
    };
    const locked = inside({ locked: true });
    const hidden = inside({ visible: false });
    const editing = inside({});
    ok(editing, { type: 'enterPathEdit', id: 'c' });
    const drawing = chosen('c');
    ok(drawing, { type: 'setTool', tool: 'rectangle' });
    const cases = {
      none: chosen(),
      parents: chosen('c', 'k'),
      only: chosen('e'),
      locked,
      drawing,
      hidden,
      editing,
    };
    for (const [name, target] of Object.entries({ ...cases, all: chosen('c', 'd') })) {
      const before = selected(target);
      expect([name, tab(target), tab(target, 'shift')]).toEqual([name, false, false]);
      expect(selected(target)).toEqual(before);
    }
  });

  it('is released when the focus came by Tab, until a key or a press', () => {
    const target = chosen('c');
    up(target);
    expect([tab(target), selected(target)]).toEqual([false, ['c']]);
    // A held Tab comes in with a repeat.
    const held = chosen('c');
    expect(key(held, 'Tab', none, { repeat: true })).toBe(false);
    expect(selected(held)).toEqual(['c']);
    const typed = chosen('c');
    up(typed);
    key(typed, 'Shift', mods('shift'));
    expect(tab(typed, 'shift')).toBe(false);
    key(typed, 'ArrowLeft');
    expect(tab(typed)).toBe(true);
    const pressed = chosen('c');
    up(pressed);
    click(pressed, C);
    expect(tab(pressed)).toBe(true);
  });

  it('out by Tab, back by Shift+Tab and out again', () => {
    const target = chosen('c');
    up(target);
    expect(tab(target)).toBe(false);
    blur(target);
    up(target, 'shift');
    expect(tab(target, 'shift')).toBe(false);
    blur(target);
    // Focus given back by a program after that does not count as a Tab.
    expect(tab(target)).toBe(true);
  });

  it('forgets a Tab pressed during a gesture, which moved the focus on', () => {
    const target = chosen('c');
    send(target, 'pointerdown', K);
    send(target, 'pointermove', at(K.x + 20, K.y));
    expect(tab(target)).toBe(false);
    send(target, 'pointerup', at(K.x + 20, K.y));
    select(target, 'c');
    up(target);
    expect(tab(target)).toBe(false);
    // The same in a marquee, which is no gesture, and for a Tab held from before the drag.
    const marquee = chosen();
    send(marquee, 'pointerdown', EMPTY);
    expect(tab(marquee)).toBe(false);
    send(marquee, 'pointerup', EMPTY);
    select(marquee, 'c');
    up(marquee);
    expect(tab(marquee)).toBe(false);
    const held = chosen('c');
    expect(tab(held)).toBe(true);
    send(held, 'pointerdown', K);
    send(held, 'pointermove', at(K.x + 20, K.y));
    expect(key(held, 'Tab', none, { repeat: true })).toBe(false);
    send(held, 'pointerup', at(K.x + 20, K.y));
    select(held, 'c');
    up(held);
    expect(tab(held)).toBe(false);
  });

  it("a Ctrl+Tab's key-up and a Tab pressed here release nothing", () => {
    const target = chosen('c');
    up(target, 'ctrl');
    expect(tab(target)).toBe(true);
    up(target);
    expect(tab(target)).toBe(true);
    expect(selected(target)).toEqual(['c']);
  });

  it("counts a consumed Tab as seen, also when a host's command for it fails", () => {
    const run = () => ({ ok: false, code: 'editor.no-viewport-size' }) as const;
    const target = editorOf(scene(), {
      extensions: [
        {
          id: 'ext.f',
          commands: [{ id: 'ext.f', run }],
          bindings: [{ chord: 'Tab', action: 'ext.f' }],
        },
      ],
    });
    select(target, 'c');
    const event = { kind: 'keydown', key: 'Tab', modifiers: none } as const;
    expect(target.execute({ type: 'input', event })).toMatchObject({ ok: false, consumed: true });
    up(target);
    expect([tab(target, 'shift'), selected(target)]).toEqual([true, ['d']]);
  });

  it('Ctrl+M releases it and keeps the selection, also when held', () => {
    const target = chosen('c');
    expect(key(target, 'm', CTRL)).toBe(true);
    key(target, 'm', none, { repeat: true });
    expect([tab(target), selected(target)]).toEqual([false, ['c']]);
    const mac = editorOf(scene(), { platform: 'mac' });
    select(mac, 'c');
    key(mac, 'm', CTRL);
    expect(tab(mac)).toBe(false);
  });

  it('hosts rebind and unbind the actions; bad args are refused', () => {
    const target = editorOf(scene(), {
      keymap: [
        { chord: 'Tab', action: null },
        { chord: 'n', action: 'selectSibling', args: { direction: 'next' } },
      ],
    });
    select(target, 'c');
    expect(tab(target)).toBe(false);
    // A released Tab says nothing about another key.
    up(target);
    expect([key(target, 'n'), selected(target)]).toEqual([true, ['d']]);
    for (const args of [undefined, {}, { direction: 'up' }]) {
      const bad = { chord: 'n', action: 'selectSibling', ...(args && { args }) } as never;
      const result = target.execute({ type: 'setKeymap', bindings: [bad] });
      expect(result).toMatchObject({ ok: false, code: 'editor.invalid-keymap' });
    }
  });
});
