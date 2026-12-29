import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  DEFAULT_KEYMAP,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import { runItem } from '../../packages/ui/src/context-menu.js';
import {
  contextMenuItems,
  layerMenuItems,
  withSubmenus,
  type ContextMenuItem,
} from '../../packages/ui/src/context-menu-model.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { instance, symbol } from '../support/v122-nested.js';
import { documentWith } from '../support/v129-documents.js';
import { makeAsset } from '../support/v32-images.js';
import {
  at,
  depths,
  eventsOf,
  noop,
  press,
  select,
  selection,
  send,
} from '../support/v145-input.js';
import { autoLayout, box, ok } from '../support/v78-layout-documents.js';

// V-156 contract (docs/plans/viz-v156-layer-commands-contract.md), V156-A05 and the unit part of
// A07: the actions `rotate90`, `fitFrame` and `goToMainComponent`, and their entries; V156-A06 and
// the unit part of A08: the same for `pasteReplace`.

type Page = Parameters<typeof documentWith>[0];
type Spec = Page[string];

const RED = { r: 1, g: 0, b: 0, a: 1 };
const r = (x: number, y: number, width: number, height: number, more = {}): Spec => ({
  frame: box(x, y, width, height),
  ...more,
});
const f = (children: Page, at = box(0, 0, 200, 200), more = {}): Spec => ({
  type: 'frame',
  frame: at,
  children,
  ...more,
});

function editor(
  pages: Page | Page[],
  { platform = 'other', sized = true }: { platform?: 'mac' | 'other'; sized?: boolean } = {},
): Editor {
  const target = createEditor({
    document: documentWith(...(Array.isArray(pages) ? pages : [pages])),
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    platform,
  });
  if (sized) ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  return target;
}

const act = (target: Editor, action: string, args?: object) =>
  target.execute({ type: 'runAction', action, ...(args === undefined ? {} : { args }) } as Command);
const turn = (target: Editor, direction: unknown) => act(target, 'rotate90', { direction });
const nodeOf = (target: Editor, id: string) => target.getSnapshot().document.nodes[id]!;
const F = { key: 'F', code: 'KeyF' };
const chord = (target: Editor, key: object = {}) =>
  press(target, { ...F, ...key }, 'ctrl', 'alt', 'shift');

/** `run` changes nothing: no event and the same snapshot. */
function idle(target: Editor, run: () => void): void {
  const before = target.getSnapshot();
  expect(eventsOf(target, run)).toEqual([]);
  expect(target.getSnapshot()).toBe(before);
}
const nothing = { ok: true, ids: [] };

/** The path, crop and gradient edit modes, each entered on an editor of its own. */
function modes(): Editor[] {
  const page = () => editor({ a: f({ b: r(5, 5, 10, 10) }), i: r(0, 0, 50, 50) });
  const path = page();
  const [line] = ok(path, {
    type: 'createPath',
    verbs: ['move', 'line', 'line', 'close'],
    points: [0, 0, 50, 0, 50, 50],
    fill: RED,
  });
  ok(path, { type: 'enterPathEdit', id: line! });
  const crop = page();
  ok(crop, { type: 'setImageFill', ids: ['i'], asset: makeAsset(1, 200, 100) });
  ok(crop, { type: 'enterImageCrop', id: 'i' });
  const gradient = page();
  const stops = [
    { offset: 0, color: RED },
    { offset: 1, color: { ...RED, r: 0 } },
  ];
  ok(gradient, {
    type: 'setStyle',
    ids: ['i'],
    style: { fill: { kind: 'linear', transform: [1, 0, 0, 1, 0, 0], spread: 'pad', stops } },
  } as never);
  ok(gradient, { type: 'enterGradientEdit', id: 'i', paint: { kind: 'fill', index: 0 } });
  expect(path.getSnapshot().pathEdit).not.toBeNull();
  expect(crop.getSnapshot().imageCrop).not.toBeNull();
  expect(gradient.getSnapshot().gradientEdit).not.toBeNull();
  return [path, crop, gradient];
}

describe('V156-A05 rotate90', () => {
  it('turns one layer about its middle by exactly a quarter, on both platforms', () => {
    for (const platform of ['other', 'mac'] as const) {
      const target = editor({ a: r(10, 20, 200, 100) }, { platform });
      select(target, 'a');
      expect(turn(target, 'right')).toEqual(nothing);
      expect(nodeOf(target, 'a')).toMatchObject({
        ...{ rotation: Math.PI / 2, frame: { x: 10, y: 20, width: 200, height: 100 } },
      });
      expect(depths(target)).toEqual([1, 0]);
      expect(selection(target)).toEqual(['a']);
      turn(target, 'left');
      turn(target, 'left');
      expect(nodeOf(target, 'a').rotation).toBe(-Math.PI / 2);
    }
  });

  const three = (): Page => ({
    a: r(10, 20, 200, 100, { rotation: 0.3 }),
    b: r(300, 50, 33, 47),
    c: f({ d: r(1, 2, 3, 4) }, box(80, 400, 70, 90), { rotation: -1.1 }),
  });
  const middle = ({ frame }: ReturnType<typeof nodeOf>) => [
    frame.x + frame.width / 2,
    frame.y + frame.height / 2,
  ];

  it('turns several layers about the middle of their box', () => {
    const target = editor({ a: r(0, 0, 40, 20), b: r(100, 60, 20, 20) });
    select(target, 'a', 'b');
    turn(target, 'right');
    // The box is 120 by 80 about (60, 40); (20, 10) goes to (90, 0) and (110, 70) to (30, 90).
    const [a, b] = ['a', 'b'].map((id) => middle(nodeOf(target, id)));
    [90, 0].forEach((value, i) => expect(a![i]).toBeCloseTo(value, 9));
    [30, 90].forEach((value, i) => expect(b![i]).toBeCloseTo(value, 9));
  });

  it('comes back after four turns, and after a turn each way', () => {
    for (const turns of [
      ['right', 'right', 'right', 'right'],
      ['right', 'left'],
      ['left', 'right'],
    ]) {
      const target = editor(three());
      const ids = ['a', 'b', 'c'];
      select(target, ...ids);
      const before = ids.map((id) => nodeOf(target, id));
      for (const direction of turns) turn(target, direction);
      ids.forEach((id, i) => {
        const [now, was] = [nodeOf(target, id), before[i]!];
        const off = (now.rotation - was.rotation) / (2 * Math.PI);
        expect(Math.abs(off - Math.round(off)) * 2 * Math.PI).toBeLessThan(1e-12);
        for (const key of ['x', 'y', 'width', 'height'] as const) {
          expect(Math.abs(now.frame[key] - was.frame[key])).toBeLessThan(1e-9);
        }
      });
    }
  });

  it('refuses another direction, in a host binding and by runAction', () => {
    for (const args of [undefined, {}, { direction: 'up' }]) {
      const bindings = [{ chord: 'Mod+KeyJ', action: 'rotate90', ...(args && { args }) }];
      const target = editor({ a: r(0, 0, 10, 10) });
      expect(target.execute({ type: 'setKeymap', bindings } as never)).toEqual({
        ...{ ok: false, code: 'editor.invalid-keymap', path: '/bindings/0/args' },
      });
      select(target, 'a');
      idle(target, () =>
        expect(act(target, 'rotate90', args)).toMatchObject({ ok: false, path: '/args' }),
      );
    }
    const target = editor({ a: r(0, 0, 10, 10) });
    const args = { direction: 'left' };
    ok(target, { type: 'setKeymap', bindings: [{ chord: 'Mod+KeyJ', action: 'rotate90', args }] });
    select(target, 'a');
    const J = { key: 'j', code: 'KeyJ' };
    expect(press(target, J, 'ctrl')).toMatchObject({ ok: true, consumed: true });
    expect(nodeOf(target, 'a').rotation).toBe(-Math.PI / 2);
    // Once for a held key.
    expect(press(target, { ...J, repeat: true }, 'ctrl')).toEqual(noop);
    expect(depths(target)).toEqual([1, 0]);
  });

  it('leaves locked layers out', () => {
    const target = editor({
      a: r(0, 0, 10, 20, { locked: true }),
      b: r(50, 0, 10, 20),
      g: f({ c: r(0, 0, 5, 5) }, undefined, { locked: true }),
    });
    select(target, 'a', 'b');
    turn(target, 'right');
    expect(['a', 'b'].map((id) => nodeOf(target, id).rotation)).toEqual([0, Math.PI / 2]);
    expect(nodeOf(target, 'b').frame).toEqual(box(50, 0, 10, 20));
    for (const only of ['a', 'c']) {
      select(target, only);
      idle(target, () => expect(turn(target, 'right')).toEqual(nothing));
    }
  });
});

describe('V156-A05 fitFrame', () => {
  const page = (): Page => ({ a: f({ b: r(20, 30, 40, 10) }), x: r(300, 0, 10, 10) });

  it('fits by the chord, on a Mac too, and by runAction, in one step', () => {
    for (const [platform, run] of [
      ['other', (target: Editor) => chord(target)],
      ['other', (target: Editor) => chord(target, { key: 'ㄹ' })],
      ['mac', (target: Editor) => press(target, { ...F, key: 'Ï' }, 'meta', 'alt', 'shift')],
      ['other', (target: Editor) => act(target, 'fitFrame')],
    ] as const) {
      const target = editor(page(), { platform });
      select(target, 'a', 'x');
      expect(run(target)).toMatchObject({ ok: true, ids: [] });
      expect(nodeOf(target, 'a').frame).toEqual(box(20, 30, 40, 10));
      expect(nodeOf(target, 'b').frame).toEqual(box(0, 0, 40, 10));
      expect(depths(target)).toEqual([1, 0]);
      expect(selection(target)).toEqual(['a', 'x']);
    }
  });

  it('acts once for a held key', () => {
    const target = editor(page());
    select(target, 'a');
    expect(chord(target, { repeat: true })).toEqual(noop);
    expect(depths(target)).toEqual([0, 0]);
  });

  it('leaves locked frames out, and does nothing without a frame to fit', () => {
    const target = editor({
      ...page(),
      locked: f({ c: r(9, 9, 9, 9) }, box(500, 0, 99, 99), { locked: true }),
      empty: f({}, box(700, 0, 9, 9)),
      row: f({ d: r(0, 0, 9, 9) }, box(800, 0, 99, 99), { autoLayout: autoLayout() }),
    });
    for (const ids of [['x'], ['locked'], ['empty'], ['row'], ['x', 'locked', 'empty', 'row']]) {
      select(target, ...ids);
      idle(target, () => {
        expect(chord(target)).toEqual(noop);
        expect(act(target, 'fitFrame')).toEqual(nothing);
      });
    }
    select(target, 'a', 'locked');
    ok(target, { type: 'runAction', action: 'fitFrame' });
    expect(nodeOf(target, 'a').frame.width).toBe(40);
    expect(nodeOf(target, 'locked').frame.width).toBe(99);
  });
});

describe('V156-A05 the places where the actions do nothing', () => {
  it('nothing selected, and path, crop and gradient edit mode', () => {
    const empty = editor({ a: f({ b: r(5, 5, 5, 5) }) });
    for (const target of [empty, ...modes()]) {
      idle(target, () => {
        expect(chord(target)).toEqual(noop);
        expect(act(target, 'fitFrame')).toEqual(nothing);
        expect(turn(target, 'right')).toEqual(nothing);
        expect(act(target, 'goToMainComponent')).toEqual(nothing);
      });
    }
  });

  const bindings = [
    { chord: 'Mod+KeyJ', action: 'rotate90', args: { direction: 'right' } },
    { chord: 'Mod+KeyU', action: 'goToMainComponent' },
  ];
  const keys = (target: Editor) => {
    chord(target);
    press(target, { key: 'j', code: 'KeyJ' }, 'ctrl');
    press(target, { key: 'u', code: 'KeyU' }, 'ctrl');
  };

  it('by their keys not in text edit mode, by runAction they run there', () => {
    const run = { text: 'ab', family: 'Inter', size: 20, color: RED };
    const target = editor({});
    ok(target, { type: 'setKeymap', bindings } as never);
    const [id] = ok(target, { type: 'createText', frame: box(0, 0, 40, 20), runs: [run] });
    ok(target, { type: 'enterTextEdit', id: id! });
    const before = target.getSnapshot().document;
    keys(target);
    expect(target.getSnapshot().document).toBe(before);
    expect(target.getSnapshot().textEdit?.id).toBe(id);
    expect(turn(target, 'right')).toEqual(nothing);
    expect(nodeOf(target, id!).rotation).toBe(Math.PI / 2);
  });

  it('by their keys not during a drag, and runAction fails while a press is held', () => {
    const page = {
      a: f({ b: r(20, 30, 40, 10) }, box(300, 300, 100, 100)),
      m: symbol({ c: r(0, 0, 5, 5) }, { frame: box(0, 0, 20, 20) }),
      i: instance('m', { frame: box(600, 300, 50, 50) }),
    };
    for (const [id, x, y] of [
      ['a', 330, 335],
      ['i', 610, 310],
    ] as const) {
      const target = editor(page);
      ok(target, { type: 'setKeymap', bindings } as never);
      ok(target, { type: 'setSnapping', enabled: false });
      select(target, id);
      send(target, 'pointerdown', at(x, y));
      const failed = { ok: false, code: 'editor.gesture-active' };
      const refused = () => {
        expect(turn(target, 'right')).toEqual(failed);
        expect(act(target, 'fitFrame')).toEqual(failed);
        expect(act(target, 'goToMainComponent')).toEqual(failed);
      };
      idle(target, refused);
      send(target, 'pointermove', at(x + 50, y));
      idle(target, () => {
        refused();
        keys(target);
      });
      send(target, 'pointerup', at(x + 50, y));
      expect(nodeOf(target, id).rotation).toBe(0);
      expect(selection(target)).toEqual([id]);
      expect(depths(target)).toEqual([1, 0]);
    }
  });
});

describe('V156-A05 goToMainComponent', () => {
  const main = (more = {}, x = 0) =>
    symbol({ c: r(0, 0, 5, 5) }, { frame: box(x, 0, 100, 100), ...more });
  const go = (target: Editor) => act(target, 'goToMainComponent');
  const view = (target: Editor) => target.getSnapshot().viewport;
  /** Runs it; the document, its revision and the history stay. */
  const goes = (target: Editor, to: string) => {
    const { document, history } = target.getSnapshot();
    expect(go(target)).toMatchObject({ ok: true });
    expect(selection(target)).toEqual([to]);
    expect(target.getSnapshot().document).toBe(document);
    expect(target.getSnapshot().history).toEqual(history);
  };
  /** Whether the whole of `id`, on the page, is inside the 1200 by 800 view. */
  const inView = (target: Editor, id: string) => {
    const { position, zoom } = view(target);
    const { x, y, width, height } = nodeOf(target, id).frame;
    const [left, top] = [(x - position.x) * zoom, (y - position.y) * zoom];
    return left >= 0 && top >= 0 && left + width * zoom <= 1200 && top + height * zoom <= 800;
  };

  it('selects the component on the page, and moves the view only when it is out of sight', () => {
    const near = editor({ m: main(), i: instance('m', { frame: box(300, 0, 50, 50) }) });
    select(near, 'i');
    const before = view(near);
    goes(near, 'm');
    expect(view(near)).toEqual(before);

    const far = editor({ m: main({}, 9000), i: instance('m', { frame: box(300, 0, 50, 50) }) });
    select(far, 'i');
    expect(inView(far, 'm')).toBe(false);
    goes(far, 'm');
    expect(inView(far, 'm')).toBe(true);
  });

  it('gives the component its own scope', () => {
    const target = editor({
      m: main(),
      a: f({ i: instance('m', { frame: box(10, 10, 50, 50) }) }, box(300, 0, 200, 200)),
    });
    ok(target, { type: 'setSelection', ids: ['a'] });
    press(target, { key: 'Enter', code: 'Enter' });
    expect(target.query({ type: 'scope' })).toBe('a');
    select(target, 'i');
    goes(target, 'm');
    expect(target.query({ type: 'scope' })).toBeNull();
    press(target, { key: 'Escape', code: 'Escape' });
    expect(selection(target)).toEqual([]);
  });

  it('opens the page of the component', () => {
    const target = editor([
      { m: main({}, 9000) },
      { i: instance('m', { frame: box(0, 0, 50, 50) }) },
    ]);
    ok(target, { type: 'setActivePage', id: 'page-2' });
    select(target, 'i');
    goes(target, 'm');
    expect(target.getSnapshot().activePage).toBe('page-1');
    expect(inView(target, 'm')).toBe(true);
  });

  it('works without a viewport size', () => {
    const pages = [{ m: main() }, { i: instance('m') }];
    const target = editor(pages, { sized: false });
    ok(target, { type: 'setActivePage', id: 'page-2' });
    select(target, 'i');
    goes(target, 'm');
    expect(target.getSnapshot().activePage).toBe('page-1');
  });

  it('selects a variant inside its set', () => {
    const target = editor({
      set: {
        ...{ type: 'symbolSet', frame: box(0, 0, 300, 200) },
        children: { v: main({ variant: { Size: 'S' } }) },
      },
      i: instance('v', { frame: box(400, 0, 50, 50) }),
    });
    select(target, 'i');
    goes(target, 'v');
    // The children of a set on the page are targets without entering it.
    expect(target.query({ type: 'scope' })).toBeNull();
  });

  it('selects a hidden and a locked component, and from an instance inside a component', () => {
    for (const more of [{ visible: false }, { locked: true }]) {
      const target = editor({ m: main(more), i: instance('m', { frame: box(300, 0, 50, 50) }) });
      select(target, 'i');
      goes(target, 'm');
    }
    const nested = editor({
      m: main(),
      o: symbol({ i: instance('m') }, { frame: box(200, 0, 100, 100) }),
    });
    select(nested, 'i');
    goes(nested, 'm');
  });

  it('does nothing for two instances, a frame and a component', () => {
    const target = editor({
      m: main(),
      i: instance('m', { frame: box(200, 0, 50, 50) }),
      j: instance('m', { frame: box(300, 0, 50, 50) }),
      a: f({ b: r(0, 0, 5, 5) }, box(400, 0, 50, 50)),
    });
    for (const ids of [['i', 'j'], ['a'], ['m'], ['i', 'a']]) {
      select(target, ...ids);
      idle(target, () => expect(go(target)).toEqual(nothing));
    }
  });
});

/** Every kind of selection the menus and the search tell apart. */
const PAGE = (): Page => ({
  x: r(0, 0, 200, 100),
  lx: r(0, 200, 10, 10, { locked: true }),
  a: f({ b: r(20, 30, 40, 10) }, box(300, 0, 100, 100)),
  empty: f({}, box(500, 0, 50, 50)),
  row: f({ d: r(0, 0, 9, 9) }, box(600, 0, 99, 99), { autoLayout: autoLayout() }),
  m: symbol({ c: r(3, 3, 5, 5) }, { frame: box(700, 0, 50, 50) }),
  i: instance('m', { frame: box(800, 0, 50, 50) }),
});

describe('V156-A05 names and the command search (K3)', () => {
  it('names them beside the flips and the component commands', () => {
    const groups = shortcutGroups(editor(PAGE()).query({ type: 'keymap' }));
    const rows = groups.flatMap(({ rows }) => rows);
    expect(rows.find(({ label }) => label === 'Resize to fit')).toEqual({
      ...{ label: 'Resize to fit', chords: ['Ctrl+Alt+Shift+F'] },
    });
    const bindings = [
      { chord: 'Mod+KeyJ', action: 'rotate90', args: { direction: 'right' } },
      { chord: 'Mod+KeyU', action: 'rotate90', args: { direction: 'left' } },
      { chord: 'Mod+KeyM', action: 'goToMainComponent' },
    ];
    const target = editor(PAGE());
    ok(target, { type: 'setKeymap', bindings } as never);
    const named = shortcutGroups(target.query({ type: 'keymap' })).flatMap(({ title, rows }) =>
      rows.map(({ label }) => `${title}: ${label}`),
    );
    const at = named.indexOf('Arrange: Flip vertical');
    expect(named.slice(at + 1, at + 4)).toEqual([
      'Arrange: Rotate 90° right',
      'Arrange: Rotate 90° left',
      'Arrange: Resize to fit',
    ]);
    expect(named).toContain('Groups and layout: Go to main component');
  });

  const LABELS = [
    'Rotate 90° right',
    'Rotate 90° left',
    'Resize to fit',
    'Go to main component',
  ] as const;
  const greyed = (target: Editor) => {
    const entries = commandEntries(target.getSnapshot());
    return LABELS.map((label) => {
      const found = entries.filter((entry) => entry.label === label);
      expect(found, label).toHaveLength(1);
      return found[0]!.disabled;
    });
  };

  it('greys the entries where they do nothing', () => {
    const target = editor(PAGE());
    for (const [ids, states] of [
      [[], [true, true, true, true]],
      [['x'], [false, false, true, true]],
      [['lx'], [true, true, true, true]],
      [
        ['x', 'lx'],
        [false, false, true, true],
      ],
      [['a'], [false, false, false, true]],
      [
        ['a', 'x'],
        [false, false, false, true],
      ],
      [['empty'], [false, false, true, true]],
      [['row'], [false, false, true, true]],
      [['m'], [false, false, false, true]],
      [['i'], [false, false, true, false]],
      [
        ['i', 'x'],
        [false, false, true, true],
      ],
    ] as const) {
      select(target, ...ids);
      expect(greyed(target), ids.join()).toEqual(states);
    }
    for (const mode of modes()) expect(greyed(mode)).toEqual([true, true, true, true]);
  });

  it('runs the entries', () => {
    const run = (target: Editor, label: string) =>
      commandEntries(target.getSnapshot())
        .find((entry) => entry.label === label)!
        .run((command) => target.execute(command));
    const target = editor(PAGE());
    select(target, 'x');
    run(target, 'Rotate 90° right');
    expect(nodeOf(target, 'x').rotation).toBe(Math.PI / 2);
    run(target, 'Rotate 90° left');
    expect(nodeOf(target, 'x').rotation).toBe(0);
    select(target, 'a');
    run(target, 'Resize to fit');
    expect(nodeOf(target, 'a').frame).toEqual(box(320, 30, 40, 10));
    select(target, 'i');
    run(target, 'Go to main component');
    expect(selection(target)).toEqual(['m']);
  });
});

describe('V156-A07 the menu items (M1)', () => {
  const IDS = [
    'context-rotate-right',
    'context-rotate-left',
    'context-fit-frame',
    'context-go-to-main',
  ];
  const point = { x: 0, y: 0 };
  /** For each of the four items: whether it is enabled, or null without the item. */
  const states = (items: readonly ContextMenuItem[]) =>
    IDS.map((id) => {
      const found = items.filter(({ testId }) => testId === id);
      expect(found.length).toBeLessThanOrEqual(1);
      return found.length === 0 ? null : !found[0]!.disabled;
    });

  it('are there with their states, in the canvas menu and the layer menu', () => {
    const target = editor(PAGE());
    const both = (editorNow: Editor) => {
      const flat = contextMenuItems({ snapshot: editorNow.getSnapshot(), point }).flat();
      if (selection(editorNow).length > 0) {
        const layer = layerMenuItems(editorNow.getSnapshot(), () => {}).flat();
        expect(states(layer)).toEqual(states(flat));
      }
      return states(flat);
    };
    for (const [ids, wanted] of [
      [[], [null, null, null, null]],
      [['x'], [true, true, null, null]],
      [['lx'], [false, false, null, null]],
      [['a'], [true, true, true, null]],
      [['empty'], [true, true, false, null]],
      [['row'], [true, true, false, null]],
      [['m'], [true, true, true, null]],
      [['i'], [true, true, null, true]],
      [
        ['i', 'x'],
        [true, true, null, false],
      ],
    ] as const) {
      select(target, ...ids);
      expect(both(target), ids.join()).toEqual(wanted);
    }
    for (const mode of modes()) {
      expect(states(contextMenuItems({ snapshot: mode.getSnapshot(), point }).flat())).toEqual([
        ...[false, false, null, null],
      ]);
    }
  });

  it('stand last under "Arrange" and "Component"; the menu gets no item of its own', () => {
    const target = editor(PAGE());
    const under = (label: string) =>
      withSubmenus(contextMenuItems({ snapshot: target.getSnapshot(), point }))
        .flat()
        .find((entry) => entry.label === label)!
        .children!.flat()
        .map((entry) => [entry.label, entry.shortcut]);
    select(target, 'a', 'i');
    expect(under('Arrange').slice(-5)).toEqual([
      ['Flip horizontal', 'Shift+H'],
      ['Flip vertical', 'Shift+V'],
      ['Rotate 90° right', null],
      ['Rotate 90° left', null],
      ['Resize to fit', 'Ctrl+Alt+Shift+F'],
    ]);
    expect(under('Component').at(-1)).toEqual(['Go to main component', null]);
    for (const ids of [['x'], ['a'], ['m'], ['i'], ['a', 'i'], ['x', 'a', 'i', 'm']]) {
      select(target, ...ids);
      const top = withSubmenus(contextMenuItems({ snapshot: target.getSnapshot(), point })).flat();
      expect(top.length, ids.join()).toBeLessThanOrEqual(18);
      expect(top.map(({ testId }) => testId).filter((id) => IDS.includes(id))).toEqual([]);
    }
  });
});

const REPLACE = 'context-paste-replace';
const point = { x: 0, y: 0 };
const page1 = (target: Editor) => target.getSnapshot().document.pages[0]!.children;
/** Copies the ellipse `e`, 30 by 20, of a page with the rectangles `a`, `b` and the locked `l`. */
function copied(platform: 'mac' | 'other' = 'other'): Editor {
  const target = editor(
    {
      e: r(500, 500, 30, 20, { type: 'ellipse' }),
      a: r(0, 0, 200, 100),
      l: r(0, 200, 10, 10, { locked: true }),
      b: r(300, 40, 50, 50),
      g: f({ in: r(1, 1, 5, 5) }, box(700, 0, 50, 50), { locked: true }),
    },
    { platform },
  );
  ok(target, { type: 'copy', ids: ['e'] });
  return target;
}
/** The copy of `e` that stands at `index` of the page now. */
const copyAt = (target: Editor, index: number) => {
  const id = page1(target)[index]!;
  expect(['e', 'a', 'l', 'b', 'g']).not.toContain(id);
  expect(nodeOf(target, id)).toMatchObject({ type: 'ellipse' });
  return id;
};

describe('V156-A06 pasteReplace', () => {
  it('replaces the selection by what was copied, in one step', () => {
    const target = copied();
    select(target, 'a', 'b');
    const result = act(target, 'pasteReplace');
    const [first, second] = [copyAt(target, 1), copyAt(target, 3)];
    expect(result).toEqual({ ok: true, ids: [first, second] });
    expect(page1(target)).toEqual(['e', first, 'l', second, 'g']);
    expect(nodeOf(target, second).frame).toEqual(box(300, 40, 30, 20));
    expect(selection(target)).toEqual([first, second]);
    expect(depths(target)).toEqual([1, 0]);
  });

  it('gives the failure of the command with nothing copied and with plain text', () => {
    const run = { text: 'ab', family: 'Inter', size: 20, color: RED };
    const target = editor({ a: r(0, 0, 10, 10) });
    const [t] = ok(target, { type: 'createText', frame: box(50, 0, 40, 20), runs: [run] });
    select(target, 'a');
    idle(target, () =>
      expect(act(target, 'pasteReplace')).toMatchObject({
        ...{ ok: false, code: 'editor.empty-clipboard' },
      }),
    );
    ok(target, { type: 'enterTextEdit', id: t! });
    ok(target, { type: 'setTextSelection', anchor: 0, focus: 2 });
    ok(target, { type: 'copy' });
    ok(target, { type: 'exitTextEdit' });
    select(target, 'a');
    idle(target, () =>
      expect(act(target, 'pasteReplace')).toMatchObject({
        ...{ ok: false, code: 'editor.unsupported-clipboard' },
      }),
    );
  });

  it('leaves locked layers out, and does nothing with locked ones only', () => {
    const target = copied();
    select(target, 'l', 'b');
    ok(target, { type: 'runAction', action: 'pasteReplace' });
    expect(page1(target)).toEqual(['e', 'a', 'l', copyAt(target, 3), 'g']);
    for (const only of ['l', 'in']) {
      select(target, only);
      idle(target, () => expect(act(target, 'pasteReplace')).toEqual(nothing));
    }
  });

  const bindings = [{ chord: 'Mod+KeyJ', action: 'pasteReplace' }];
  const J = { key: 'j', code: 'KeyJ' };

  it('does nothing with nothing selected and in path, crop and gradient edit mode', () => {
    for (const target of [copied(), ...modes()]) {
      ok(target, { type: 'setKeymap', bindings });
      idle(target, () => {
        expect(act(target, 'pasteReplace')).toEqual(nothing);
        expect(press(target, J, 'ctrl')).toEqual(noop);
      });
    }
  });

  it('has no default chord, and runs once by the binding of a host', () => {
    expect(DEFAULT_KEYMAP.filter(({ action }) => action === 'pasteReplace')).toEqual([]);
    for (const [platform, key] of [
      ['other', 'ctrl'],
      ['mac', 'meta'],
    ] as const) {
      const target = copied(platform);
      ok(target, { type: 'setKeymap', bindings });
      select(target, 'a');
      expect(press(target, J, key)).toMatchObject({ ok: true, consumed: true });
      const id = copyAt(target, 1);
      expect(press(target, { ...J, repeat: true }, key)).toEqual(noop);
      expect(page1(target)[1]).toBe(id);
      expect(depths(target)).toEqual([1, 0]);
    }
  });

  it('not by its key in text edit mode or during a drag; runAction runs in the first', () => {
    const target = copied();
    ok(target, { type: 'setKeymap', bindings });
    ok(target, { type: 'setSnapping', enabled: false });
    select(target, 'a');
    send(target, 'pointerdown', at(100, 50));
    const failed = { ok: false, code: 'editor.gesture-active' };
    idle(target, () => expect(act(target, 'pasteReplace')).toEqual(failed));
    send(target, 'pointermove', at(150, 50));
    idle(target, () => {
      expect(act(target, 'pasteReplace')).toEqual(failed);
      press(target, J, 'ctrl');
    });
    send(target, 'pointerup', at(150, 50));
    expect(page1(target)).toContain('a');

    const run = { text: 'ab', family: 'Inter', size: 20, color: RED };
    const [t] = ok(target, { type: 'createText', frame: box(0, 600, 40, 20), runs: [run] });
    ok(target, { type: 'enterTextEdit', id: t! });
    press(target, J, 'ctrl');
    expect(target.getSnapshot().textEdit?.id).toBe(t);
    expect(page1(target)).toContain(t);
    ok(target, { type: 'runAction', action: 'pasteReplace' });
    expect(target.getSnapshot().textEdit).toBeNull();
    expect(page1(target)).not.toContain(t);
    copyAt(target, 5);
  });

  const entry = (target: Editor) => {
    const found = commandEntries(target.getSnapshot()).filter(
      ({ label }) => label === 'Paste to replace',
    );
    expect(found).toHaveLength(1);
    return found[0]!;
  };

  it('is named after Paste, and greyed in the search by the selection, locks and modes', () => {
    const target = copied();
    ok(target, { type: 'setKeymap', bindings });
    const named = shortcutGroups(target.query({ type: 'keymap' })).flatMap(({ title, rows }) =>
      rows.map(({ label, chords }) => [title, label, ...chords]),
    );
    expect(named).toContainEqual(['Edit', 'Paste to replace', 'Ctrl+J']);
    for (const [ids, off] of [
      [[], true],
      [['a'], false],
      [['l'], true],
      [['in'], true],
      [['a', 'l'], false],
    ] as const) {
      select(target, ...ids);
      expect(entry(target).disabled, ids.join()).toBe(off);
    }
    for (const mode of modes()) expect(entry(mode).disabled).toBe(true);
    select(target, 'a');
    entry(target).run((command) => target.execute(command));
    copyAt(target, 1);
  });
});

describe('V156-A08 the menu item (M1)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const itemOf = (target: Editor) =>
    contextMenuItems({ snapshot: target.getSnapshot(), point })
      .flat()
      .find(({ testId }) => testId === REPLACE);

  it('is there with a selection, enabled when a layer is not locked', () => {
    const target = editor(PAGE());
    for (const [ids, enabled] of [
      [[], undefined],
      [['x'], true],
      [['lx'], false],
      [['x', 'lx'], true],
      [['a'], true],
      [['empty'], true],
      [['row'], true],
      [['m'], true],
      [['i'], true],
    ] as const) {
      select(target, ...ids);
      const found = itemOf(target);
      expect(found && !found.disabled, ids.join()).toBe(enabled);
      if (ids.length === 0) continue;
      const layer = layerMenuItems(target.getSnapshot(), () => {}).flat();
      expect(layer.filter(({ testId }) => testId === REPLACE).map((e) => !e.disabled)).toEqual([
        enabled,
      ]);
    }
    for (const mode of modes()) expect(itemOf(mode)?.disabled).toBe(true);
  });

  it('stands under "Copy/Paste as" after "Paste style", with the chord of a host', () => {
    const target = editor(PAGE());
    select(target, 'x');
    const under = () =>
      withSubmenus(contextMenuItems({ snapshot: target.getSnapshot(), point }))
        .flat()
        .find(({ label }) => label === 'Copy/Paste as')!
        .children!.map(({ label, shortcut }) => [label, shortcut]);
    expect(under().slice(-2)).toEqual([
      ['Paste style', 'Ctrl+Alt+V'],
      ['Paste to replace', null],
    ]);
    const bindings = [{ chord: 'Mod+KeyJ', action: 'pasteReplace' }];
    ok(target, { type: 'setKeymap', bindings });
    expect(under().at(-1)).toEqual(['Paste to replace', 'Ctrl+J']);
  });

  /** Runs the item with `a`, `b` and the locked `l` selected and returns what was sent. */
  async function sent(readText: (() => Promise<string>) | undefined, target = copied()) {
    vi.stubGlobal('navigator', readText === undefined ? {} : { clipboard: { readText } });
    select(target, 'a', 'l', 'b');
    const commands: Command[] = [];
    const result = await runItem(
      target,
      (command) => {
        commands.push(command);
        return target.execute(command);
      },
      itemOf(target)!,
      point,
    );
    return { commands, result, target };
  }

  it('sends the text of the system clipboard with the unlocked layers', async () => {
    // A copy made in another tab: this editor's own clipboard holds the ellipse.
    const other = editor({ z: r(0, 0, 7, 9) });
    ok(other, { type: 'copy', ids: ['z'] });
    const text = other.query({ type: 'clipboard' })!;
    const { commands, target } = await sent(() => Promise.resolve(text));
    expect(commands).toEqual([{ type: 'pasteReplace', ids: ['a', 'b'], text }]);
    expect(nodeOf(target, page1(target)[1]!)).toMatchObject({
      ...{ type: 'rectangle', frame: box(0, 0, 7, 9) },
    });
    expect(page1(target)[2]).toBe('l');
  });

  it('gives the refusal of a text that is no copy, and changes nothing', async () => {
    const target = copied();
    const before = target.getSnapshot().document;
    const { result } = await sent(() => Promise.resolve('hello'), target);
    expect(result).toMatchObject({ ok: false, code: 'editor.unsupported-clipboard' });
    expect(target.getSnapshot().document).toBe(before);
  });

  it('uses the editor clipboard when the system one is empty, unreadable or missing', async () => {
    for (const readText of [
      () => Promise.resolve(''),
      () => Promise.reject(new Error('denied')),
      undefined,
    ]) {
      const { commands, target } = await sent(readText);
      expect(commands).toEqual([{ type: 'pasteReplace', ids: ['a', 'b'] }]);
      copyAt(target, 1);
      copyAt(target, 3);
    }
  });
});
