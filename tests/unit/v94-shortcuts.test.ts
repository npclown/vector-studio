import { parseDocument, serializeDocument, type NodeV8, type Paint } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type CommandResult,
  type Editor,
  type EditorEvent,
  type Modifiers,
} from '../../packages/editor-core/src/index.js';
import { BUILTIN_ACTIONS } from '../../packages/editor-core/src/keymap.js';
import { multiply } from '../../packages/editor-core/src/geometry.js';
import { projectPage } from '../../packages/editor-core/src/projector.js';
import { alignButtons } from '../../packages/ui/src/align-model.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';
import {
  autoLayout,
  box,
  documentOf,
  frame,
  nodeIn,
  ok,
  rect,
  text,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-94 contract (docs/plans/viz-v94-shortcuts-contract.md): V94-A01 to A06.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const GREEN = { r: 0, g: 1, b: 0, a: 1 };
const noop = { ok: true, ids: [], consumed: true };

const editorOf = (nodes: readonly Loose[], platform: 'mac' | 'other' = 'other') =>
  createEditor({
    document: documentOf(nodes),
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    platform,
  });

type Key = Readonly<{ key: string; code?: string; repeat?: boolean; composing?: boolean }>;
const press = (target: Editor, key: Key, ...held: (keyof Modifiers)[]): CommandResult =>
  target.execute({
    type: 'input',
    event: {
      kind: 'keydown',
      ...key,
      modifiers: { ...none, ...Object.fromEntries(held.map((name) => [name, true])) },
    },
  });
const select = (target: Editor, ...ids: string[]) => ok(target, { type: 'setSelection', ids });
const documentIn = (target: Editor) => target.getSnapshot().document;
const undoDepth = (target: Editor) => target.getSnapshot().history.undoDepth;
const RENAME = { key: 'F2' };
const frameKey = (target: Editor, repeat = false) =>
  press(target, { key: 'g', code: 'KeyG', repeat }, 'ctrl', 'alt');
const swapKey = (target: Editor, repeat = false) =>
  press(target, { key: 'X', code: 'KeyX', repeat }, 'shift');

/** Runs `run` and returns the events it raised. */
function eventsOf(target: Editor, run: () => void): EditorEvent[] {
  const seen: EditorEvent[] = [];
  const stop = target.subscribe((event) => seen.push(event));
  run();
  stop();
  return seen;
}

describe('V94-A01 align keys', () => {
  const EDGES = [
    ['a', 'KeyA', 'left'],
    ['d', 'KeyD', 'right'],
    ['w', 'KeyW', 'top'],
    ['s', 'KeyS', 'bottom'],
    ['h', 'KeyH', 'hcenter'],
    ['v', 'KeyV', 'vcenter'],
  ] as const;
  const layers = [
    rect('a', 'p1', box(0, 0, 40, 20)),
    rect('b', 'p1', box(100, 70, 60, 50), { rotation: 0.5 }),
    frame('f', 'p1', box(300, 0, 100, 100), ['in']),
    rect('in', 'f', box(20, 30, 10, 10)),
  ];

  it.each(EDGES)('Alt+%s does what its button does', (key, code, edge) => {
    for (const platform of ['other', 'mac'] as const) {
      // The character of a Latin layout, of a Mac with Option and of a Korean one.
      for (const typed of [key, 'å', 'ㅁ', 'Process']) {
        for (const ids of [['a', 'b'], ['in']]) {
          const target = editorOf(layers, platform);
          select(target, ...ids);
          const expected = editorOf(layers);
          ok(expected, { type: 'alignNodes', ids, edge });
          expect(press(target, { key: typed, code }, 'alt')).toMatchObject({ consumed: true });
          expect(documentIn(target)).toEqual(documentIn(expected));
          expect(undoDepth(target)).toBe(undoDepth(expected));
        }
      }
    }
  });

  it('does nothing exactly where the button is disabled', () => {
    const nodes = [
      frame('row', 'p1', box(0, 0, 200, 40), ['r1', 'r2', 'g', 'abs'], {
        autoLayout: autoLayout(),
      }),
      rect('r1', 'row', box(0, 0, 20, 20)),
      rect('r2', 'row', box(20, 0, 20, 30)),
      { ...frame('g', 'row', box(40, 0, 60, 40), ['g1', 'g2']), type: 'group' },
      rect('g1', 'g', box(0, 0, 20, 20)),
      rect('g2', 'g', box(30, 10, 30, 30)),
      rect('abs', 'row', box(150, 10, 10, 10), { layoutPosition: 'absolute' }),
      rect('page', 'p1', box(300, 300, 10, 10)),
      { ...frame('set', 'p1', box(400, 0, 90, 90), ['deep']), type: 'group' },
      rect('deep', 'set', box(0, 0, 90, 90)),
    ].map((node) => {
      const { fill, stroke, ...rest } = node as Loose & { fill?: unknown; stroke?: unknown };
      return node.type === 'group' ? rest : { ...rest, fill, stroke };
    }) as Loose[];
    const cases: readonly (readonly [ids: readonly string[], runs: boolean])[] = [
      [[], false],
      [['page'], false],
      [['deep'], false],
      [['r1'], false],
      [['r1', 'r2'], false],
      [['r1', 'page'], false],
      [['g1'], false],
      [['g1', 'g2'], true],
      [['abs'], true],
      [['abs', 'page'], true],
      [['row', 'page'], true],
    ];
    for (const [ids, runs] of cases) {
      const target = editorOf(nodes);
      select(target, ...ids);
      const { document, selection, keymap } = target.getSnapshot();
      expect(alignButtons(document, selection, keymap).align[2]!.command !== null, ids.join()).toBe(
        runs,
      );
      const pressed = press(target, { key: 'd', code: 'KeyD' }, 'alt');
      expect(pressed, ids.join()).toMatchObject({ ok: true, consumed: true });
      expect(undoDepth(target) > 0, ids.join()).toBe(runs);
      if (!runs) expect(documentIn(target)).toBe(document);
    }
  });
});

describe('V94-A02 requests and no-ops', () => {
  const layers = [
    rect('a', 'p1', box(0, 0, 40, 20)),
    rect('b', 'p1', box(100, 0, 40, 20), { locked: true }),
    text('t', 'p1', box(0, 100, 40, 20), 'abcd'),
  ];

  it('F2 asks for the name of the one selected layer and changes nothing', () => {
    const target = editorOf(layers);
    for (const id of ['a', 'b', 't']) {
      select(target, id);
      const before = target.getSnapshot();
      const seen = eventsOf(target, () => {
        expect(press(target, RENAME)).toEqual(noop);
        press(target, { ...RENAME, repeat: true });
      });
      expect(seen).toEqual([{ type: 'request', request: 'rename', id }]);
      expect(target.getSnapshot()).toBe(before);
    }
    for (const ids of [[], ['a', 'b']]) {
      select(target, ...ids);
      expect(eventsOf(target, () => expect(press(target, RENAME)).toEqual(noop))).toEqual([]);
    }
  });

  it('Ctrl+Shift+? asks for the list, by its key too, on both platforms and in every mode', () => {
    for (const platform of ['other', 'mac'] as const) {
      const target = editorOf(layers, platform);
      const request = [{ type: 'request', request: 'showShortcuts' }];
      const both = () => {
        const before = target.getSnapshot();
        for (const key of [
          { key: '?', code: 'Slash' },
          { key: 'Process', code: 'Slash' },
        ]) {
          const seen = eventsOf(target, () => {
            expect(press(target, key, 'ctrl', 'shift')).toEqual(noop);
            press(target, { ...key, repeat: true }, 'ctrl', 'shift');
          });
          expect(seen).toEqual(request);
        }
        expect(target.getSnapshot()).toBe(before);
      };
      both();
      for (const mode of modes) {
        mode(target);
        both();
      }
    }
  });

  const gradient: Paint = {
    kind: 'linear',
    transform: [1, 0, 0, 1, 0, 0],
    stops: [
      { offset: 0, color: RED },
      { offset: 1, color: BLUE },
    ],
    spread: 'pad',
  };
  /** Each enters one edit mode with its layer selected. */
  const modes: readonly ((target: Editor) => void)[] = [
    (target) => {
      const [id] = ok(target, {
        type: 'createPath',
        verbs: ['move', 'line', 'line', 'close'],
        points: [0, 0, 50, 0, 50, 50],
        fill: RED,
      });
      select(target, id!);
      ok(target, { type: 'enterPathEdit', id: id! });
    },
    (target) => {
      const [id] = ok(target, {
        type: 'createRectangle',
        frame: box(0, 0, 50, 50),
        fill: gradient,
      });
      select(target, id!);
      ok(target, { type: 'enterGradientEdit', id: id!, paint: { kind: 'fill', index: 0 } });
    },
    (target) => {
      const [id] = ok(target, { type: 'createRectangle', frame: box(0, 0, 50, 50) });
      ok(target, { type: 'setImageFill', ids: [id!], asset: makeAsset(1, 200, 100) });
      select(target, id!);
      ok(target, { type: 'enterImageCrop', id: id! });
      expect(target.query({ type: 'imageCrop' })?.id).toBe(id);
    },
  ];

  it('F2, Ctrl+Alt+G and Shift+X do nothing in the edit modes and without a layer for them', () => {
    const idle = (target: Editor) => {
      const before = target.getSnapshot();
      const seen = eventsOf(target, () => {
        expect([press(target, RENAME), frameKey(target), swapKey(target)]).toEqual([
          noop,
          noop,
          noop,
        ]);
      });
      expect(seen).toEqual([]);
      expect(target.getSnapshot()).toBe(before);
    };
    const target = editorOf(layers);
    select(target);
    idle(target);
    for (const mode of modes) {
      mode(target);
      idle(target);
    }
    select(target, 't');
    const before = documentIn(target);
    expect(swapKey(target)).toEqual(noop);
    expect(documentIn(target)).toBe(before);
  });

  it('nothing runs in text edit mode and during a drag', () => {
    const target = editorOf(layers);
    const all = () => {
      const before = documentIn(target);
      const seen = eventsOf(target, () => {
        press(target, RENAME);
        frameKey(target);
        press(target, { key: 'a', code: 'KeyA' }, 'alt');
        press(target, { key: '?', code: 'Slash' }, 'ctrl', 'shift');
      });
      expect(seen.filter((event) => event.type !== 'session')).toEqual([]);
      expect(documentIn(target)).toBe(before);
    };
    ok(target, { type: 'enterTextEdit', id: 't' });
    all();
    ok(target, { type: 'exitTextEdit' });
    select(target, 'a');
    const pointer = (kind: string, x: number) =>
      target.execute({
        type: 'input',
        event: { kind, point: { x, y: 10 }, button: 0, modifiers: none } as never,
      });
    pointer('pointerdown', 20);
    pointer('pointermove', 60);
    all();
    pointer('pointerup', 60);
  });
});

/** What the page draws, bottom first: each leaf with its transform to the page; nothing clips. */
function drawn(target: Editor) {
  const { nodes } = projectPage(documentIn(target), 'p1', () => null);
  return [...nodes.values()].flatMap((entry) => {
    if (entry.kind === 'container') {
      expect(entry.clip).toBeNull();
      return [];
    }
    let world = entry.transform;
    let up = nodes.get(entry.parentId ?? '');
    for (; up !== undefined; up = nodes.get(up.parentId ?? '')) {
      world = multiply(up.transform, world);
    }
    return [{ ...entry, parentId: null, transform: world }];
  });
}

describe('V94-A03 frame selection', () => {
  it('wraps the selection in an open frame at its place, as a group would', () => {
    const layers = [
      rect('under', 'p1', box(0, 0, 10, 10)),
      rect('a', 'p1', box(10, 20, 40, 20)),
      rect('mid', 'p1', box(0, 0, 10, 10)),
      rect('b', 'p1', box(100, 70, 60, 50), { rotation: 0.5 }),
      rect('over', 'p1', box(0, 0, 10, 10)),
    ];
    const target = editorOf(layers);
    const before = documentIn(target);
    select(target, 'b', 'a');
    expect(frameKey(target)).toMatchObject({ ok: true, consumed: true });
    frameKey(target, true);
    const [id] = target.getSnapshot().selection;
    const grouped = editorOf(layers);
    const [group] = ok(grouped, { type: 'groupNodes', ids: ['b', 'a'], kind: 'group' });
    expect(id).toBe(group);
    expect(nodeIn(target, id!)).toMatchObject({
      type: 'frame',
      name: 'Frame',
      fills: [],
      stroke: null,
      clipContent: false,
      children: ['a', 'b'],
      frame: nodeIn(grouped, group!).frame,
    });
    const others = (editor: Editor) =>
      Object.values(documentIn(editor).nodes).filter((node) => node.id !== id);
    expect(others(target)).toEqual(others(grouped));
    expect(documentIn(target).pages).toEqual(documentIn(grouped).pages);
    expect(drawn(target)).toEqual(drawn(grouped));
    expect(drawn(target)).toHaveLength(5);
    expect(parseDocument(serializeDocument(documentIn(target)))).toMatchObject({
      ok: true,
      document: documentIn(target),
    });
    expect(undoDepth(target)).toBe(1);
    ok(target, { type: 'undo' });
    expect(documentIn(target)).toEqual(before);
  });

  it('keeps its place in an auto layout, and takes a flat line', () => {
    const target = editorOf([
      frame('row', 'p1', box(0, 0, 200, 40), ['r1', 'r2', 'r3'], { autoLayout: autoLayout() }),
      rect('r1', 'row', box(0, 0, 20, 20)),
      rect('r2', 'row', box(20, 0, 20, 30)),
      rect('r3', 'row', box(40, 0, 20, 30)),
    ]);
    const [id] = ok(target, { type: 'groupNodes', ids: ['r1', 'r2'], kind: 'frame' });
    expect(nodeIn(target, 'row')).toMatchObject({ children: [id, 'r3'] });
    expect(nodeIn(target, id!).frame).toEqual(box(0, 0, 40, 30));
    expect(nodeIn(target, 'r3').frame.x).toBe(40);
    const [line] = ok(target, {
      type: 'createLine',
      start: { x: 300, y: 50 },
      end: { x: 400, y: 50 },
    });
    const [flat] = ok(target, { type: 'groupNodes', ids: [line!], kind: 'frame' });
    expect(nodeIn(target, flat!).frame).toMatchObject({ height: 0 });
  });

  it("refuses what a group refuses, and more than a mask group's depth", () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 100, 100), ['in']),
      rect('in', 'f', box(0, 0, 10, 10)),
      rect('a', 'p1', box(0, 0, 10, 10)),
    ]);
    const code = (command: unknown) => {
      const result = target.execute(command as Command);
      return result.ok ? 'ok' : result.code;
    };
    const wrap = (...ids: string[]) => ({ type: 'groupNodes', ids, kind: 'frame' });
    expect(code(wrap('in', 'a'))).toBe('editor.not-siblings');
    expect(code(wrap('zz'))).toBe('editor.unknown-node');
    expect(code(wrap())).toBe('editor.not-siblings');
    let id = 'a';
    for (let level = 0; level < 32; level += 1) {
      const result = target.execute(wrap(id) as Command);
      if (!result.ok) throw new Error(`${level}: ${result.code}`);
      [id] = result.ids as [string];
    }
    expect(code(wrap(id))).toBe('editor.clip-depth');
    expect(code({ type: 'groupNodes', ids: [id], kind: 'group' })).toBe('ok');
  });
});

const fill = (paint: Paint, extra: object = {}) => ({
  paint,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
  ...extra,
});
const stroke = (color: Paint, extra: object = {}) => ({
  color,
  width: 3,
  cap: 'round',
  join: 'bevel',
  miterLimit: 4,
  dash: { pattern: [4, 2], phase: 0 },
  align: 'inside',
  ...extra,
});
const swap = (target: Editor, ...ids: string[]) => ok(target, { type: 'swapFillStroke', ids });
type Painted = NodeV8 & {
  fills: { paint: Paint; opacity: number; visible: boolean }[];
  stroke: { color: Paint; width: number } | null;
  moreStrokes?: { color: Paint }[];
};
const at = (target: Editor, id = 'a') => nodeIn(target, id) as Painted;
/** One rectangle `a` with these fields. */
const layer = (extra: Record<string, unknown>, id = 'a') => {
  const { fill: _fill, ...rest } = rect(id, 'p1', box(0, 0, 40, 20));
  void _fill;
  return { ...rest, ...extra } as Loose;
};
const linear = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: { ...RED, a: 0.5 } },
    { offset: 1, color: BLUE },
  ],
  spread: 'pad',
} as Paint;

describe('V94-A04 swap fill and stroke', () => {
  it('exchanges the paints only, and a second press undoes the first', () => {
    const target = editorOf([
      layer({
        fills: [fill(GREEN), fill(linear, { opacity: 0.5, blendMode: 'multiply' })],
        stroke: stroke(GREEN),
        moreStrokes: [stroke(RED)],
      }),
    ]);
    const before = documentIn(target);
    select(target, 'a');
    expect(swapKey(target)).toEqual(noop);
    swapKey(target, true);
    expect(at(target)).toMatchObject({
      fills: [fill(GREEN), fill(RED, { opacity: 0.5, blendMode: 'multiply' })],
      stroke: stroke(GREEN),
      moreStrokes: [stroke(linear)],
    });
    expect(parseDocument(serializeDocument(documentIn(target)))).toMatchObject({
      ok: true,
      document: documentIn(target),
    });
    swapKey(target);
    expect(documentIn(target)).toEqual(before);
    expect(undoDepth(target)).toBe(2);
  });

  it('moves a fill alone to a default stroke, its opacity in the alpha', () => {
    const target = editorOf([layer({ fills: [fill(linear, { opacity: 0.5 })], stroke: null })]);
    swap(target, 'a');
    expect(at(target).fills).toEqual([]);
    expect(at(target).stroke).toMatchObject({
      width: 1,
      color: { kind: 'linear', stops: [{ color: { a: 0.25 } }, { color: { a: 0.5 } }] },
    });
  });

  it('moves a stroke alone to a fill on top; a hidden fill counts as none and stays', () => {
    const hidden = fill(GREEN, { visible: false });
    const target = editorOf([layer({ fills: [hidden], stroke: stroke(RED) })]);
    swap(target, 'a');
    expect(at(target)).toMatchObject({ fills: [hidden, fill(RED)], stroke: null });
    swap(target, 'a');
    expect(at(target)).toMatchObject({ fills: [hidden], stroke: { color: RED, width: 1 } });
  });

  it('does not come back with several fills or strokes alone (section 6)', () => {
    const target = editorOf([
      layer({ fills: [fill(RED), fill(BLUE)], stroke: null }),
      layer({ fills: [], stroke: stroke(RED), moreStrokes: [stroke(BLUE)] }, 'b'),
    ]);
    swap(target, 'a', 'b');
    swap(target, 'a', 'b');
    expect(at(target)).toMatchObject({ fills: [fill(BLUE)], stroke: { color: RED } });
    expect(at(target, 'b')).toMatchObject({ fills: [fill(RED)], stroke: { color: BLUE } });
    expect(undoDepth(target)).toBe(2);
  });

  it('leaves layers with nothing to exchange, images, texts and lines alone', () => {
    const target = editorOf([
      layer({ fills: [], stroke: null }),
      layer({ fills: [fill(RED)], stroke: stroke(BLUE) }, 'b'),
      text('t', 'p1', box(0, 100, 40, 20), 'abcd'),
    ]);
    ok(target, {
      type: 'setImageFill',
      ids: ['b'],
      asset: makeAsset(5),
    });
    const before = documentIn(target);
    const depth = undoDepth(target);
    swap(target, 'a', 'b', 't');
    expect(documentIn(target)).toBe(before);
    expect(undoDepth(target)).toBe(depth);
    const code = (ids: string[]) => {
      const result = target.execute({ type: 'swapFillStroke', ids });
      return result.ok ? 'ok' : [result.code, result.path];
    };
    expect(code(['t'])).toEqual(['editor.invalid-command', '/ids']);
    expect(code([])).toEqual(['editor.invalid-command', '/ids']);
    expect(code(['a', 'zz'])).toEqual(['editor.unknown-node', undefined]);
  });

  it('refuses a seventeenth fill', () => {
    const hidden = fill(GREEN, { visible: false });
    const target = editorOf([
      layer({ fills: Array.from({ length: 16 }, () => hidden), stroke: stroke(RED) }),
    ]);
    expect(target.execute({ type: 'swapFillStroke', ids: ['a'] })).toMatchObject({
      ok: false,
      code: 'editor.fill-limit',
    });
  });

  it('takes locked layers and frames', () => {
    const target = editorOf([
      layer({ fills: [fill(RED)], stroke: stroke(BLUE), locked: true }),
      frame('f', 'p1', box(0, 0, 9, 9), [], { fill: RED }),
    ]);
    swap(target, 'a', 'f');
    expect(at(target).stroke).toMatchObject({ color: RED });
    expect(at(target, 'f')).toMatchObject({ fills: [], stroke: { color: RED } });
  });
});

describe('V94-A05 bindings go along', () => {
  function bound(extra: Record<string, unknown>, keys: readonly ('fill' | 'stroke')[]) {
    const target = editorOf([layer(extra)]);
    const [red] = ok(target, { type: 'createColorStyle', name: 'Red', paint: RED });
    const [blue] = ok(target, { type: 'createColorStyle', name: 'Blue', paint: BLUE });
    const ref = { fill: { style: red! }, stroke: { style: blue! } };
    for (const key of keys) ok(target, { type: 'bindProperty', ids: ['a'], key, ref: ref[key] });
    return { target, ...ref };
  }

  it('with a fill and a stroke, and the styles still act', () => {
    const paints = { fills: [fill(RED)], stroke: stroke(BLUE) };
    const both = bound(paints, ['fill', 'stroke']);
    const before = at(both.target);
    swap(both.target, 'a');
    expect(at(both.target).bindings).toEqual({ fill: both.stroke, stroke: both.fill });
    ok(both.target, { type: 'updateColorStyle', id: both.fill.style, paint: GREEN });
    expect(at(both.target)).toMatchObject({ fills: [{ paint: BLUE }], stroke: { color: GREEN } });
    ok(both.target, { type: 'undo' });
    swap(both.target, 'a');
    expect(at(both.target)).toEqual(before);
    const one = bound(paints, ['fill']);
    swap(one.target, 'a');
    expect(at(one.target).bindings).toEqual({ stroke: one.fill });
    swap(one.target, 'a');
    expect(at(one.target).bindings).toEqual({ fill: one.fill });
  });

  it('with one of them alone; not when the opacity changed the paint', () => {
    const full = bound({ fills: [fill(RED)], stroke: null }, ['fill']);
    swap(full.target, 'a');
    expect(at(full.target).bindings).toEqual({ stroke: full.fill });
    swap(full.target, 'a');
    expect(at(full.target).bindings).toEqual({ fill: full.fill });
    const half = bound({ fills: [fill(RED, { opacity: 0.5 })], stroke: null }, ['fill']);
    swap(half.target, 'a');
    expect(at(half.target).bindings).toBeUndefined();
  });

  it('a colour variable goes along too, and not at half opacity', () => {
    for (const [opacity, kept] of [
      [1, true],
      [0.5, false],
    ] as const) {
      const target = editorOf([layer({ fills: [fill(RED, { opacity })], stroke: null })]);
      const [red] = ok(target, { type: 'createVariable', name: 'R', kind: 'color', value: RED });
      ok(target, { type: 'bindProperty', ids: ['a'], key: 'fill', ref: { variable: red! } });
      swap(target, 'a');
      expect(at(target).bindings).toEqual(kept ? { stroke: { variable: red } } : undefined);
    }
  });

  it("never gives a new fill the hidden one's binding", () => {
    // The stroke has the very paint of the hidden fill's style.
    const { target } = bound({ fills: [fill(RED, { visible: false })], stroke: stroke(RED) }, [
      'fill',
    ]);
    swap(target, 'a');
    expect(at(target).fills).toHaveLength(2);
    expect(at(target).bindings).toBeUndefined();
  });

  it('several strokes: the bottom one keeps its binding, the fill loses its own', () => {
    const { target, stroke: ref } = bound(
      { fills: [fill(RED)], stroke: stroke(BLUE), moreStrokes: [stroke(GREEN)] },
      ['fill', 'stroke'],
    );
    swap(target, 'a');
    expect(at(target)).toMatchObject({ stroke: { color: BLUE }, moreStrokes: [{ color: RED }] });
    expect(at(target).bindings).toEqual({ stroke: ref });
  });

  it('a width binding stays with a stroke that stays and goes with one that goes', () => {
    for (const [fills, kept] of [
      [[fill(RED)], true],
      [[], false],
    ] as const) {
      const { target } = bound({ fills, stroke: stroke(BLUE) }, []);
      const [width] = ok(target, {
        type: 'createVariable',
        name: 'W',
        kind: 'number',
        value: 3,
      });
      ok(target, {
        type: 'bindProperty',
        ids: ['a'],
        key: 'strokeWidth',
        ref: { variable: width! },
      });
      swap(target, 'a');
      expect(at(target).bindings).toEqual(kept ? { strokeWidth: { variable: width } } : undefined);
    }
  });
});

describe('V94-A06 the list', () => {
  const groupsOf = (platform: 'mac' | 'other') =>
    shortcutGroups(editorOf([], platform).query({ type: 'keymap' }));
  const row = (groups: ReturnType<typeof shortcutGroups>, label: string) =>
    groups.flatMap(({ rows }) => rows).find((entry) => entry.label === label)?.chords;

  it.each(['mac', 'other'] as const)('names every default shortcut on %s, once', (platform) => {
    const groups = groupsOf(platform);
    expect(groups.map(({ title }) => title)).toEqual([
      'Tools',
      'View',
      'Selection',
      'Edit',
      'Arrange',
      'Groups and layout',
      'Shape',
      'Text',
    ]);
    const labels = groups.flatMap(({ rows }) => rows.map(({ label }) => label));
    expect(new Set(labels).size).toBe(labels.length);
    const mod = platform === 'mac' ? '⌘' : 'Ctrl';
    expect(row(groups, 'Let Tab leave the canvas')).toEqual(['Ctrl+M']);
    expect(row(groups, 'Keyboard shortcuts')).toEqual(['Ctrl+Shift+/']);
    expect(row(groups, 'Bullet list')).toEqual([`${mod}+Shift+8`]);
    expect(row(groups, 'Opacity in tens, 0 for 100%')).toEqual(['0 to 9']);
    expect(row(groups, 'Move by 1')).toEqual(['←', '→', '↑', '↓']);
    expect(row(groups, 'Rename')).toEqual(['F2']);
    expect(row(groups, 'Copy')).toEqual([`${mod}+C`]);
    expect(row(groups, 'Place image')).toEqual([`${mod}+Shift+K`]);
  });

  it('gives a taken chord to what runs on it', () => {
    const keymap = editorOf([]).query({ type: 'keymap' });
    const taken = [
      ...keymap,
      { chord: 'Ctrl+KeyC', action: 'duplicate' },
      { chord: 'Ctrl+Shift+KeyK', action: 'undo' },
      { chord: 'Space', action: 'undo' },
    ];
    // EditorCanvas takes the Place image key before the keymap, the clipboard's after it; the
    // editor takes Space before it.
    const placing = shortcutGroups(taken);
    expect(row(placing, 'Copy')).toBeUndefined();
    expect(row(placing, 'Duplicate')).toEqual(['Ctrl+D', 'Ctrl+C']);
    expect(row(placing, 'Undo')).toEqual(['Ctrl+Z']);
    expect(row(placing, 'Place image')).toEqual(['Ctrl+Shift+K']);
    expect(row(shortcutGroups(taken, false), 'Undo')).toEqual(['Ctrl+Z', 'Ctrl+Shift+K']);
  });

  it('has a name for every built-in action a host may bind', () => {
    const args: Readonly<Record<string, object>> = {
      setTool: { tool: 'polygon' },
      nudge: { dx: 3, dy: 4 },
      reorder: { op: 'front' },
      align: { edge: 'left' },
      distribute: { axis: 'vertical' },
      flip: { axis: 'vertical' },
      rotate90: { direction: 'right' },
      boolean: { op: 'union' },
      toggleTextStyle: { key: 'bold' },
      toggleTextList: { list: 'bullet' },
      shiftTextListLevel: { by: 1 },
      stepTextSize: { by: 1 },
      opacityDigit: { digit: 4 },
      selectSibling: { direction: 'next' },
    };
    for (const action of BUILTIN_ACTIONS) {
      const target = editorOf([]);
      ok(target, {
        type: 'setKeymap',
        bindings: [
          { chord: 'F7', action, ...(args[action] ? { args: args[action] } : {}) },
        ] as never,
      });
      const groups = shortcutGroups(target.query({ type: 'keymap' }));
      const [found] = groups.filter(({ rows }) => rows.some(({ chords }) => chords.includes('F7')));
      expect(found?.title, action).toBeDefined();
      expect(found?.title, action).not.toBe('Other');
    }
  });

  it('follows rebinding, unbinding and an extension', () => {
    const target = editorOf([]);
    ok(target, {
      type: 'setKeymap',
      bindings: [
        { chord: 'F2', action: null },
        { chord: 'Mod+E', action: 'rename' },
        { chord: '7', action: null },
        { chord: 'Mod+C', action: 'copy' },
      ],
    });
    const keymap = target.query({ type: 'keymap' });
    const groups = shortcutGroups(
      [
        ...keymap,
        { chord: 'F8', action: 'acme.star', args: { points: 5 } },
        { chord: 'F9', action: 'setTool', args: { tool: 'acme.tool' } },
        { chord: 'F10', action: 'acme.text', args: 'abc' },
        { chord: 'F11', action: 'acme.list', args: [1, 2] },
      ],
      false,
    );
    expect(row(groups, 'Rename')).toEqual(['Ctrl+E']);
    expect(row(groups, 'Opacity in tens, 0 for 100%')).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '8',
      '9',
    ]);
    expect(row(groups, 'Copy')).toEqual(['Ctrl+C']);
    expect(row(groups, 'Place image')).toBeUndefined();
    expect(groups.at(-1)).toEqual({
      title: 'Other',
      rows: [
        { label: 'acme.star', chords: ['F8'] },
        { label: 'acme.tool', chords: ['F9'] },
        { label: 'acme.text', chords: ['F10'] },
        { label: 'acme.list', chords: ['F11'] },
      ],
    });
  });
});
