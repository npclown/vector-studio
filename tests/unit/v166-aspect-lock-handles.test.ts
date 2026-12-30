import type { DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { handleBoxOf, handlePoint } from '../../packages/editor-core/src/handles.js';
import { createEditor, type Editor, type Modifiers } from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { build, documentOf, nodeOf, ok, textOf } from '../support/v122-nested.js';
import { box, run, solid, text } from '../support/v122-properties.js';

// V-166 contract (docs/plans/viz-v166-aspect-lock-contract.md), section 4 (V166-A05): a drag of a
// resize handle with a layer locked in ratio equals the same drag with Shift held without the lock.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const alt: Modifiers = { ...none, alt: true };
const shifted = (modifiers: Modifiers): Modifiers => ({ ...modifiers, shift: true });
const RED = solid(1, 0, 0);
type XY = readonly [number, number];
type Handle = Parameters<typeof handlePoint>[1];

const documentWith = (...args: Parameters<typeof build>) =>
  JSON.parse(JSON.stringify(build(...args))) as DocumentV8;
/** `document` with `ids` locked in ratio. */
const lockedIn = (document: DocumentV8, ids: readonly string[]): DocumentV8 => ({
  ...document,
  nodes: Object.fromEntries(
    Object.entries(document.nodes).map(([id, node]) => [
      id,
      ids.includes(id) ? { ...node, aspectLock: true } : node,
    ]),
  ),
});
/** The nodes without the key itself. */
const bare = (editor: Editor) => {
  const { nodes, ...rest } = documentOf(editor);
  const free = Object.entries(nodes).map(([id, node]) => {
    const copy: Record<string, unknown> = { ...node };
    delete copy.aspectLock;
    return [id, copy];
  });
  return { ...rest, nodes: Object.fromEntries(free) as object };
};

function editorOn(document: DocumentV8, selection: readonly string[], snapping = false): Editor {
  const editor = createEditor({ document, textLayout: createFakeTextLayout() });
  ok(editor, { type: 'setSnapping', enabled: snapping });
  ok(editor, { type: 'setSelection', ids: selection });
  return editor;
}
const boxOf = (editor: Editor) =>
  handleBoxOf(documentOf(editor), 'page-1', editor.getSnapshot().selection)!;
const input = (
  editor: Editor,
  kind: 'pointerdown' | 'pointermove' | 'pointerup',
  { x, y }: { x: number; y: number },
  modifiers: Modifiers,
) => ok(editor, { type: 'input', event: { kind, point: { x, y }, modifiers } });
const key = (editor: Editor, kind: 'keydown' | 'keyup', name: string, modifiers: Modifiers) =>
  editor.execute({ type: 'input', event: { kind, key: name, modifiers } });

/** Moves outward, back, past the opposite side (a flip, with Alt too), and out again. */
const PATH: readonly XY[] = [
  [13, 4],
  [-7, 9],
  [-260, -190],
  [-240, 30],
  [21, -6],
];
const CORNER: Handle = [1, 1];
const EDGE: Handle = [1, 0.5];
const HANDLES: readonly (readonly [string, Handle])[] = [
  ['a corner', CORNER],
  ['the top left corner', [0, 0]],
  ['the right edge', EDGE],
  ['the top edge', [0.5, 0]],
];

/**
 * Runs one pointer path on the locked document without Shift and on the free one with Shift, and
 * compares every update, the snap overlay and the step after the release.
 */
function same(
  free: DocumentV8,
  lock: readonly string[],
  selection: readonly string[],
  handle: Handle,
  modifiers: Modifiers,
  path: readonly XY[] = PATH,
  snapping = false,
): { held: Editor; frames: string[] } {
  const held = editorOn(lockedIn(free, lock), selection, snapping);
  const reference = editorOn(free, selection, snapping);
  const from = handlePoint(boxOf(reference), handle);
  const before = textOf(held);
  input(held, 'pointerdown', from, modifiers);
  input(reference, 'pointerdown', from, shifted(modifiers));
  const frames: string[] = [];
  const at = (kind: 'pointermove' | 'pointerup', [dx, dy]: XY) => {
    const point = { x: from.x + dx, y: from.y + dy };
    input(held, kind, point, modifiers);
    input(reference, kind, point, shifted(modifiers));
    expect(bare(held), `${kind} ${dx} ${dy}`).toEqual(bare(reference));
    expect(held.query({ type: 'snap' })).toBeNull();
    frames.push(JSON.stringify(nodeOf(held, selection[0]!).frame));
  };
  for (const step of path) at('pointermove', step);
  at('pointerup', path.at(-1)!);
  expect(held.getSnapshot().history.undoDepth).toBe(1);
  ok(held, { type: 'undo' });
  expect(textOf(held)).toBe(before);
  ok(held, { type: 'redo' });
  // The drag did something at every step, so the comparison means something.
  expect(new Set(frames).size).toBeGreaterThan(1);
  return { held, frames };
}

const TRIANGLE = {
  type: 'path',
  fills: RED,
  // The curve spans the upper three quarters of the frame, so the content box is inside it.
  path: { verbs: ['move', 'cubic'], points: [0, 0, 0, 1, 1, 1, 1, 0], fillRule: 'nonzero' },
};
const scenes: Record<string, readonly [DocumentV8, readonly string[], readonly string[], string]> =
  {
    'a rectangle of the page': [
      documentWith({ r: { frame: box(300, 300, 100, 50) } }),
      ...[['r'], ['r'], 'p5'],
    ] as never,
    'a rotated rectangle in a rotated frame': [
      documentWith({
        f: {
          ...{ type: 'frame', frame: box(200, 200, 300, 300), rotation: 0.4 },
          children: { r: { frame: box(60, 70, 100, 50), rotation: 0.3 } },
        },
      }),
      ...[['r'], ['r'], 'single'],
    ] as never,
    'a path with a content box': [
      documentWith({ r: { ...TRIANGLE, frame: box(300, 300, 100, 40), rotation: 0.5 } }),
      ...[['r'], ['r'], 'single'],
    ] as never,
    'several layers, one locked': [
      documentWith({ r: { frame: box(300, 300, 60, 30) }, s: { frame: box(380, 340, 20, 40) } }),
      ...[['s'], ['r', 's'], 'p5'],
    ] as never,
    'several layers of which one is rotated, one locked': [
      documentWith({
        r: { ...TRIANGLE, frame: box(300, 300, 60, 30) },
        s: { frame: box(380, 340, 20, 40), rotation: 0.7 },
      }),
      ...[['r'], ['r', 's'], 'map'],
    ] as never,
  };

describe('V166-A05 a locked drag equals a Shift drag', () => {
  for (const [name, [document, lock, selection, mode]] of Object.entries(scenes)) {
    for (const [which, handle] of HANDLES) {
      it.each([
        ['', none],
        [' with Alt', alt],
      ])(`${name}, ${which}%s`, (_with, modifiers) => {
        expect(boxOf(editorOn(document, selection)).mode).toBe(mode);
        same(document, lock, selection, handle, modifiers);
      });
    }
  }

  it('and with Shift held on the locked layer too', () => {
    const [document, lock, selection] = scenes['a rectangle of the page']!;
    same(document, lock, selection, CORNER, shifted(none));
  });

  it('gives a rectangle of 200 by 100 a width of twice the height', () => {
    const document = documentWith({ r: { frame: box(0, 0, 200, 100), aspectLock: true } });
    const editor = editorOn(document, ['r']);
    input(editor, 'pointerdown', { x: 200, y: 100 }, none);
    input(editor, 'pointermove', { x: 300, y: 104 }, none);
    input(editor, 'pointerup', { x: 300, y: 104 }, none);
    expect(nodeOf(editor, 'r').frame).toEqual(box(0, 0, 300, 150));
  });

  it('a lock inside a selected container does not count, only one of the resized layers', () => {
    const free = documentWith({
      f: { type: 'frame', frame: box(0, 0, 100, 100), children: { r: {} } },
    });
    const run = (document: DocumentV8) => {
      const editor = editorOn(document, ['f']);
      input(editor, 'pointerdown', { x: 100, y: 100 }, none);
      input(editor, 'pointermove', { x: 150, y: 125 }, none);
      expect(nodeOf(editor, 'f').frame).toEqual(box(0, 0, 150, 125));
      return bare(editor);
    };
    expect(run(lockedIn(free, ['r']))).toEqual(run(free));
  });
});

describe('V166-A05 keys during a locked drag', () => {
  it('pressing and releasing Shift changes no update; Alt acts at once', () => {
    const [free] = scenes['a rectangle of the page']!;
    const document = lockedIn(free, ['r']);
    const plain = editorOn(document, ['r']);
    const keyed = editorOn(document, ['r']);
    const from = handlePoint(boxOf(plain), CORNER);
    for (const editor of [plain, keyed]) input(editor, 'pointerdown', from, none);
    let held = false;
    for (const [dx, dy] of PATH) {
      const point = { x: from.x + dx, y: from.y + dy };
      input(plain, 'pointermove', point, none);
      input(keyed, 'pointermove', point, held ? shifted(none) : none);
      expect(documentOf(keyed)).toEqual(documentOf(plain));
      held = !held;
      const at = documentOf(keyed);
      const pressed = key(keyed, held ? 'keydown' : 'keyup', 'Shift', held ? shifted(none) : none);
      expect(pressed).toMatchObject({ ok: true, consumed: true });
      // Not even computed again: the update works with Shift either way.
      expect(documentOf(keyed)).toBe(at);
    }
    const reference = editorOn(free, ['r']);
    input(reference, 'pointerdown', from, shifted(none));
    const [dx, dy] = PATH.at(-1)!;
    input(reference, 'pointermove', { x: from.x + dx, y: from.y + dy }, shifted(alt));
    key(keyed, 'keydown', 'Alt', held ? shifted(alt) : alt);
    expect(bare(keyed)).toEqual(bare(reference));
  });
});

describe('V166-A05 snapping', () => {
  it('a locked drag shows no guide where a free one snaps', () => {
    const free = documentWith({
      r: { frame: box(0, 0, 100, 50) },
      other: { frame: box(200, 0, 50, 50) },
    });
    const editor = editorOn(free, ['r'], true);
    input(editor, 'pointerdown', { x: 100, y: 50 }, none);
    input(editor, 'pointermove', { x: 198, y: 80 }, none);
    expect(editor.query({ type: 'snap' })).not.toBeNull();
    expect(nodeOf(editor, 'r').frame.width).toBe(200);
    // Two steps, each near the edge of the other layer.
    const near: readonly XY[] = [
      [98, 30],
      [99, 30],
    ];
    const { held } = same(free, ['r'], ['r'], CORNER, none, near, true);
    expect(nodeOf(held, 'r').frame.width).toBeCloseTo(199, 9);
    same(free, ['r'], ['r'], EDGE, alt, near, true);
  });
});

describe('V166-A05 what a Shift drag does to the other axis', () => {
  const STEPS: readonly XY[] = [
    [10, 3],
    [30, 5],
  ];
  const AUTO = {
    ...{ direction: 'horizontal', gap: 0, padding: [0, 0, 0, 0] },
    ...{ primaryAlign: 'start', counterAlign: 'start' },
  };

  it('a line of height 0 keeps height 0', () => {
    const line = {
      ...{ type: 'line', frame: box(0, 10, 100, 0), points: [0, 0, 1, 0], fills: undefined },
      stroke: {
        ...{ width: 2, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
        color: { r: 0, g: 0, b: 0, a: 1 },
      },
      ...{ startArrow: 'none', endArrow: 'none' },
    };
    const { held } = same(documentWith({ l: line }), ['l'], ['l'], CORNER, none, STEPS);
    expect(nodeOf(held, 'l').frame).toEqual(box(0, 10, 130, 0));
  });

  it('a layer with a maximum width stops there on that axis alone', () => {
    const limits = { layoutLimits: { maxWidth: 110 } };
    const layer = { frame: box(10, 10, 100, 50), ...limits };
    const document = documentWith({
      f: {
        ...{ type: 'frame', frame: box(0, 0, 400, 200), autoLayout: AUTO },
        children: { r: layer },
      },
    });
    const { held } = same(document, ['r'], ['r'], CORNER, none, [
      [5, 0],
      [100, 0],
    ]);
    expect(nodeOf(held, 'r').frame).toMatchObject({ width: 110, height: 100 });
  });

  it('a frame that hugs, and a layer in it, end fixed where their size changed', () => {
    const document = documentWith({
      f: {
        ...{ type: 'frame', frame: box(0, 0, 100, 50), autoLayout: AUTO },
        layoutSizing: { horizontal: 'hug', vertical: 'hug' },
        children: { r: { frame: box(0, 0, 100, 50) } },
      },
    });
    const { held } = same(document, ['f'], ['f'], EDGE, none, STEPS);
    expect(nodeOf(held, 'f')).toMatchObject({ frame: { width: 130, height: 65 } });
    expect(nodeOf(held, 'f')).not.toHaveProperty('layoutSizing');
    const child = same(document, ['r'], ['r'], EDGE, none, STEPS).held;
    expect(nodeOf(child, 'r').frame).toMatchObject({ width: 130, height: 65 });
    expect(nodeOf(child, 'f').frame).toMatchObject({ width: 130, height: 65 });
  });

  it('a height given by a variable ends when the width’s edge is dragged', () => {
    const variables = {
      modes: [{ id: 'm', name: 'M' }],
      mode: 'm',
      items: [{ id: 'v', name: 'V', type: 'number' as const, values: { m: 50 } }],
    };
    const bound = { frame: box(0, 0, 100, 50), bindings: { height: { variable: 'v' } } };
    const document = { ...documentWith({ r: bound }), variables } as DocumentV8;
    const { held } = same(document, ['r'], ['r'], EDGE, none, STEPS);
    expect(nodeOf(held, 'r')).not.toHaveProperty('bindings');
    expect(nodeOf(held, 'r').frame).toMatchObject({ width: 130, height: 65 });
  });

  it('a text ends its automatic sizes', () => {
    const words = text([run('aaaa aaaa', { family: 'Test' })], { sizing: 'autoWidth' });
    const { held } = same(documentWith({ t: words }), ['t'], ['t'], EDGE, none, STEPS);
    expect(nodeOf(held, 't')).toMatchObject({ sizing: 'fixed' });
  });
});

describe('V166-A05 what does not read the lock', () => {
  const [free] = scenes['a rectangle of the page']!;

  it('the scale tool gives a locked layer what it gives a free one', () => {
    const run = (document: DocumentV8) => {
      const editor = editorOn(document, ['r']);
      const from = handlePoint(boxOf(editor), CORNER);
      ok(editor, { type: 'setTool', tool: 'scale' });
      const seen: object[] = [];
      input(editor, 'pointerdown', from, none);
      for (const [dx, dy] of PATH) {
        input(editor, 'pointermove', { x: from.x + dx, y: from.y + dy }, none);
        seen.push(bare(editor));
      }
      key(editor, 'keydown', 'Alt', alt);
      seen.push(bare(editor));
      return seen;
    };
    expect(run(lockedIn(free, ['r']))).toEqual(run(free));
  });

  it('setFrames sets a locked layer to any size', () => {
    const editor = editorOn(lockedIn(free, ['r']), ['r']);
    ok(editor, { type: 'setFrames', frames: [{ id: 'r', frame: box(0, 0, 7, 90) }] });
    expect(nodeOf(editor, 'r')).toMatchObject({ frame: box(0, 0, 7, 90), aspectLock: true });
  });
});
