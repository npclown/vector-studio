import type { Frame, NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type CommandResult,
  type Editor,
  type Modifiers,
} from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-47 contract (docs/plans/viz-v47-drag-modifiers-contract.md): Shift and Alt while drawing and
// resizing, through editor `input`.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const shift: Modifiers = { ...none, shift: true };
const alt: Modifiers = { ...none, alt: true };
const both: Modifiers = { ...none, shift: true, alt: true };
const red = { r: 1, g: 0, b: 0, a: 1 };

type XY = readonly [number, number];

function editor(options: { snapping?: boolean; adoptIntoFrames?: boolean } = {}): Editor {
  const target = createEditor({
    ids: createCounterIdSource('n'),
    ...(options.adoptIntoFrames === true ? { adoptIntoFrames: true } : {}),
  });
  ok(target, { type: 'setSnapping', enabled: options.snapping === true });
  return target;
}

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

function pointer(
  target: Editor,
  kind: 'pointerdown' | 'pointermove' | 'pointerup',
  [x, y]: XY,
  modifiers: Modifiers = none,
) {
  ok(target, { type: 'input', event: { kind, point: { x, y }, modifiers } });
}

function key(
  target: Editor,
  kind: 'keydown' | 'keyup',
  name: string,
  modifiers: Modifiers,
  code?: string,
): CommandResult {
  return target.execute({
    type: 'input',
    event: { kind, key: name, ...(code === undefined ? {} : { code }), modifiers },
  });
}

/** Press, one move and release, all with `modifiers`. */
function drag(target: Editor, from: XY, to: XY, modifiers: Modifiers = none) {
  pointer(target, 'pointerdown', from, modifiers);
  pointer(target, 'pointermove', to, modifiers);
  pointer(target, 'pointerup', to, modifiers);
}

const node = (target: Editor, id: string): NodeV8 => target.query({ type: 'node', id })!;
const frameOf = (target: Editor, id: string): Frame => node(target, id).frame;
const document = (target: Editor) => target.query({ type: 'document' });
const children = (target: Editor) => document(target).pages[0]!.children;
const undoDepth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
const box = (x: number, y: number, width: number, height: number): Frame => ({
  x,
  y,
  width,
  height,
});

function near(actual: Frame, expected: Frame) {
  for (const field of ['x', 'y', 'width', 'height'] as const) {
    expect(actual[field], field).toBeCloseTo(expected[field], 9);
  }
}

function rect(target: Editor, frame: Frame, more: { rotation?: number; parent?: string } = {}) {
  return ok(target, { type: 'createRectangle', frame, fill: red, stroke: null, ...more })[0]!;
}

function selectedRect(frame: Frame = box(0, 0, 100, 50), options = {}) {
  const target = editor(options);
  const id = rect(target, frame);
  ok(target, { type: 'setSelection', ids: [id] });
  return { target, id };
}

describe('V47-A1 drawing', () => {
  const cases: [string, Modifiers, XY, Frame][] = [
    ['Shift, down right', shift, [130, 110], box(100, 100, 30, 30)],
    ['Shift, up left', shift, [90, 60], box(60, 60, 40, 40)],
    ['Shift, up right', shift, [110, 60], box(100, 60, 40, 40)],
    ['Shift, down left', shift, [70, 110], box(70, 100, 30, 30)],
    ['Shift, straight right', shift, [130, 100], box(100, 100, 30, 30)],
    ['Alt, down right', alt, [130, 110], box(70, 90, 60, 20)],
    ['Alt, up left', alt, [90, 60], box(90, 60, 20, 80)],
    ['Shift and Alt, up right', both, [110, 60], box(60, 60, 80, 80)],
    ['no key', none, [130, 110], box(100, 100, 30, 10)],
  ];
  for (const tool of ['rectangle', 'ellipse', 'frame', 'polygon'] as const) {
    it.each(cases)(`${tool}: %s`, (_, modifiers, to, expected) => {
      const target = editor();
      ok(target, { type: 'setTool', tool });
      drag(target, [100, 100], to, modifiers);
      expect(children(target)).toHaveLength(1);
      near(frameOf(target, children(target)[0]!), expected);
      expect(undoDepth(target)).toBe(1);
    });
  }

  it('draws square and centred in the axes of a rotated adopting frame', () => {
    const target = editor({ adoptIntoFrames: true });
    const [frame] = ok(target, { type: 'createFrame', frame: box(0, 0, 400, 400) });
    ok(target, { type: 'rotateNodes', ids: [frame!], angle: Math.PI / 6 });
    ok(target, { type: 'setTool', tool: 'rectangle' });
    drag(target, [200, 200], [240, 200], both);
    const parent = node(target, frame!) as Extract<NodeV8, { type: 'frame' }>;
    const child = node(target, parent.children[0]!);
    expect(child.rotation).toBe(0);
    const side = 80 * Math.cos(Math.PI / 6);
    near(child.frame, box(200 - side / 2, 200 - side / 2, side, side));
  });

  it('is square in page axes when the frame under the press refuses the shape', () => {
    const target = editor({ adoptIntoFrames: true });
    const [outer] = ok(target, { type: 'createFrame', frame: box(0, 0, 400, 400) });
    let parent = outer!;
    for (;;) {
      const next = target.execute({ type: 'createFrame', frame: box(0, 0, 400, 400), parent });
      if (!next.ok) break;
      parent = next.ids[0]!;
    }
    ok(target, { type: 'rotateNodes', ids: [outer!], angle: Math.PI / 6 });
    ok(target, { type: 'setTool', tool: 'frame' });
    drag(target, [200, 200], [240, 210], both);
    expect(children(target)).toHaveLength(2);
    near(frameOf(target, children(target)[1]!), box(160, 160, 80, 80));
  });

  it('keeps the modifiers when an arrow key changes the side count', () => {
    const target = editor();
    ok(target, { type: 'setTool', tool: 'polygon' });
    pointer(target, 'pointerdown', [100, 100], both);
    pointer(target, 'pointermove', [130, 110], both);
    key(target, 'keydown', 'ArrowUp', both);
    near(frameOf(target, children(target)[0]!), box(70, 70, 60, 60));
  });

  it('creates nothing on a click and restores the document on Escape', () => {
    const target = editor();
    const before = document(target);
    for (const tool of ['rectangle', 'polygon'] as const) {
      ok(target, { type: 'setTool', tool });
      drag(target, [10, 10], [10, 10], both);
      pointer(target, 'pointerdown', [10, 10]);
      pointer(target, 'pointermove', [50, 30]);
      key(target, 'keydown', 'Shift', shift);
      expect(children(target)).toHaveLength(1);
      key(target, 'keydown', 'Escape', shift);
      pointer(target, 'pointerup', [50, 30]);
      expect(document(target)).toBe(before);
    }
    expect(undoDepth(target)).toBe(0);
  });
});

describe('V47-A2 resizing one page-root box (0, 0, 100, 50)', () => {
  const cases: [string, Modifiers, XY, XY, Frame][] = [
    ['Shift corner grows by the larger axis', shift, [100, 50], [150, 55], box(0, 0, 150, 75)],
    ['Shift corner shrinks', shift, [100, 50], [50, 10], box(0, 0, 50, 25)],
    ['Shift corner, top left', shift, [0, 0], [-100, 0], box(-100, -50, 200, 100)],
    ['Shift corner flips one axis', shift, [100, 50], [-50, 10], box(-50, 0, 50, 25)],
    ['Shift corner to scale 0 on x', shift, [100, 50], [0, 50], box(0, 0, 100, 50)],
    ['Shift right edge', shift, [100, 25], [200, 25], box(0, -25, 200, 100)],
    ['Shift bottom edge', shift, [50, 50], [50, 25], box(25, 0, 50, 25)],
    ['Shift right edge flips x only', shift, [100, 25], [-50, 25], box(-50, 12.5, 50, 25)],
    ['Alt corner', alt, [100, 50], [110, 45], box(-10, 5, 120, 40)],
    ['Alt left edge', alt, [0, 25], [-20, 40], box(-20, 0, 140, 50)],
    ['Alt corner flips past the centre', alt, [100, 50], [20, 60], box(20, -10, 60, 70)],
    ['both, corner', both, [100, 50], [125, 50], box(-25, -12.5, 150, 75)],
    ['both, right edge', both, [100, 25], [125, 25], box(-25, -12.5, 150, 75)],
    ['no key', none, [100, 50], [150, 55], box(0, 0, 150, 55)],
  ];
  it.each(cases)('%s', (_, modifiers, from, to, expected) => {
    const { target, id } = selectedRect();
    drag(target, from, to, modifiers);
    near(frameOf(target, id), expected);
  });

  it('mirrors the content of an axis flipped about the centre', () => {
    const target = editor();
    const [id] = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 100, 0, 100, 100],
      fill: red,
    });
    ok(target, { type: 'setSelection', ids: [id!] });
    drag(target, [100, 100], [0, 100], alt);
    near(frameOf(target, id!), box(0, 0, 100, 100));
    expect((node(target, id!) as Extract<NodeV8, { type: 'path' }>).path.points).toEqual([
      1, 0, 0, 0, 0, 1,
    ]);
  });
});

describe('V47-A3 handle modes', () => {
  const turn = Math.PI / 6;
  const ux = { x: Math.cos(turn), y: Math.sin(turn) };

  it('works in the own axes of a rotated node', () => {
    const target = editor();
    const id = rect(target, box(0, 0, 100, 50), { rotation: turn });
    ok(target, { type: 'setSelection', ids: [id] });
    const from: XY = [50 + 50 * ux.x, 25 + 50 * ux.y];
    const to: XY = [from[0] + 10 * ux.x, from[1] + 10 * ux.y];
    drag(target, from, to, alt);
    near(frameOf(target, id), box(-10, 0, 120, 50));
    ok(target, { type: 'undo' });
    drag(target, from, to, both);
    near(frameOf(target, id), box(-10, -5, 120, 60));
    ok(target, { type: 'undo' });
    drag(target, from, to, shift);
    const after = frameOf(target, id);
    expect(after.width).toBeCloseTo(110, 9);
    expect(after.height).toBeCloseTo(55, 9);
    // The middle of the left edge stays.
    expect(after.x + after.width / 2 - 55 * ux.x).toBeCloseTo(50 - 50 * ux.x, 9);
    expect(after.y + after.height / 2 - 55 * ux.y).toBeCloseTo(25 - 50 * ux.y, 9);
  });

  it('resizes a nested node, and a frame whose child follows its constraints', () => {
    const target = editor();
    const [frame] = ok(target, { type: 'createFrame', frame: box(100, 100, 200, 200) });
    const id = rect(target, box(20, 20, 100, 50), { parent: frame! });
    const inner = frameOf(target, id);
    const [x, y] = [100 + inner.x, 100 + inner.y];
    ok(target, { type: 'setSelection', ids: [id] });
    drag(target, [x + 100, y + 50], [x + 110, y + 50], both);
    near(frameOf(target, id), box(inner.x - 10, inner.y - 5, 120, 60));
    ok(target, { type: 'undo' });
    ok(target, {
      type: 'setNodeProps',
      id,
      props: { constraints: { horizontal: 'end', vertical: 'start' } },
    });
    ok(target, { type: 'setSelection', ids: [frame!] });
    drag(target, [300, 300], [320, 300], both);
    near(frameOf(target, frame!), box(80, 80, 240, 240));
    near(frameOf(target, id), box(inner.x + 40, inner.y, 100, 50));
  });

  it('maps a multi-selection, also flipped', () => {
    const target = editor();
    const a = rect(target, box(0, 0, 10, 10));
    const b = rect(target, box(30, 10, 10, 30), { rotation: Math.PI });
    ok(target, { type: 'setSelection', ids: [a, b] });
    drag(target, [40, 40], [60, 40], both);
    near(frameOf(target, a), box(-20, -20, 20, 20));
    near(frameOf(target, b), box(40, 0, 20, 60));
    ok(target, { type: 'undo' });
    drag(target, [40, 20], [-40, 20], shift);
    near(frameOf(target, a), box(-10, 0, 10, 10));
    near(frameOf(target, b), box(-40, 10, 10, 30));
  });

  it('uses the curve box of a path, not its frame', () => {
    const target = editor();
    // The curve spans y 0 to 30 of a frame 40 high.
    const [id] = ok(target, {
      type: 'createPath',
      verbs: ['move', 'cubic'],
      points: [0, 0, 0, 40, 100, 40, 100, 0],
    });
    ok(target, { type: 'setSelection', ids: [id!] });
    drag(target, [100, 30], [150, 30], both);
    // Scale 2 about the curve box's centre (50, 15).
    near(frameOf(target, id!), box(-50, -15, 200, 80));
  });

  it('keeps a zero-height line at height 0', () => {
    const target = editor();
    const [id] = ok(target, {
      type: 'createLine',
      start: { x: 0, y: 10 },
      end: { x: 100, y: 10 },
    });
    ok(target, { type: 'setSelection', ids: [id!] });
    drag(target, [100, 10], [150, 40], shift);
    near(frameOf(target, id!), box(0, 10, 150, 0));
    ok(target, { type: 'undo' });
    drag(target, [100, 10], [150, 40], both);
    near(frameOf(target, id!), box(-50, 10, 200, 0));
  });
});

describe('V47-A4 snapping', () => {
  it('does not snap a square, and snaps again when Shift is released', () => {
    const target = editor({ snapping: true });
    rect(target, box(200, 0, 50, 50));
    ok(target, { type: 'setTool', tool: 'rectangle' });
    pointer(target, 'pointerdown', [100, 100]);
    pointer(target, 'pointermove', [197, 130]);
    const id = children(target)[1]!;
    expect(frameOf(target, id).width).toBe(100);
    expect(target.query({ type: 'snap' })).not.toBeNull();
    key(target, 'keydown', 'Shift', shift);
    near(frameOf(target, id), box(100, 100, 97, 97));
    expect(target.query({ type: 'snap' })).toBeNull();
    key(target, 'keyup', 'Shift', none);
    near(frameOf(target, id), box(100, 100, 100, 30));
    key(target, 'keydown', 'Alt', alt);
    near(frameOf(target, id), box(0, 70, 200, 60));
    expect(target.query({ type: 'snap' })).not.toBeNull();
  });

  it('snaps the dragged edge of an Alt resize and spans its guide over the symmetric box', () => {
    const { target, id } = selectedRect(box(0, 0, 100, 100), { snapping: true });
    rect(target, box(200, 40, 50, 20));
    pointer(target, 'pointerdown', [100, 100]);
    pointer(target, 'pointermove', [197, 150], alt);
    near(frameOf(target, id), box(-100, -50, 300, 200));
    expect(target.query({ type: 'snap' })?.guides).toEqual([
      { a: { x: 200, y: -50 }, b: { x: 200, y: 150 } },
    ]);
    key(target, 'keydown', 'Shift', both);
    near(frameOf(target, id), box(-97, -97, 294, 294));
    expect(target.query({ type: 'snap' })).toBeNull();
  });
});

describe('V47-A5 keys during a drag', () => {
  const steps: [string, 'keydown' | 'keyup', string, Modifiers, Modifiers][] = [
    ['press Shift', 'keydown', 'Shift', none, shift],
    ['release Shift', 'keyup', 'Shift', shift, none],
    ['press Alt', 'keydown', 'Alt', none, alt],
    ['release Alt', 'keyup', 'Alt', alt, none],
    ['add Alt to Shift', 'keydown', 'Alt', shift, both],
    ['release Shift from both', 'keyup', 'Shift', both, alt],
  ];

  it.each(steps)('resize: %s equals one move with the new modifiers', (_, kind, name, from, to) => {
    const { target, id } = selectedRect();
    const reference = selectedRect();
    // Past the centre and the opposite side, so a flip is taken back too.
    pointer(target, 'pointerdown', [100, 50], from);
    pointer(target, 'pointermove', [-30, 60], from);
    expect(key(target, kind, name, to)).toMatchObject({ ok: true, consumed: true });
    pointer(reference.target, 'pointerdown', [100, 50], to);
    pointer(reference.target, 'pointermove', [-30, 60], to);
    expect(node(target, id)).toEqual(node(reference.target, reference.id));
  });

  for (const tool of ['ellipse', 'polygon'] as const) {
    it.each(steps)(`${tool}: %s equals one move with the new modifiers`, (...step) => {
      const [, kind, name, from, to] = step;
      const run = (first: Modifiers, press: boolean) => {
        const target = editor();
        ok(target, { type: 'setTool', tool });
        pointer(target, 'pointerdown', [100, 50], first);
        pointer(target, 'pointermove', [30, 60], first);
        if (press) expect(key(target, kind, name, to)).toMatchObject({ consumed: true });
        // A polygon is created again on each update, so its ID differs.
        return Object.values(document(target).nodes).map((made) => ({ ...made, id: '' }));
      };
      expect(run(from, true)).toEqual(run(to, false));
    });
  }

  it('lets a Shift key remapped to Escape cancel the drag', () => {
    const { target, id } = selectedRect();
    pointer(target, 'pointerdown', [100, 50]);
    pointer(target, 'pointermove', [150, 50]);
    key(target, 'keydown', 'Escape', none, 'ShiftLeft');
    near(frameOf(target, id), box(0, 0, 100, 50));
  });

  it('recognises a key by its code when the platform names it otherwise', () => {
    const { target, id } = selectedRect();
    pointer(target, 'pointerdown', [100, 50], shift);
    pointer(target, 'pointermove', [125, 50], shift);
    expect(key(target, 'keydown', 'Meta', both, 'AltLeft')).toMatchObject({ consumed: true });
    near(frameOf(target, id), box(-25, -12.5, 150, 75));
  });

  it('changes nothing before the first move, and a repeat changes nothing', () => {
    const { target } = selectedRect();
    const before = document(target);
    pointer(target, 'pointerdown', [100, 50]);
    expect(key(target, 'keydown', 'Shift', shift)).toMatchObject({ consumed: true });
    expect(document(target)).toBe(before);
    pointer(target, 'pointermove', [150, 50], shift);
    const moved = document(target);
    expect(key(target, 'keydown', 'Shift', shift)).toMatchObject({ consumed: true });
    expect(document(target)).toBe(moved);
  });

  it('is one undo step over key changes, and none back at the start', () => {
    const { target } = selectedRect();
    const before = document(target);
    const depth = undoDepth(target);
    pointer(target, 'pointerdown', [100, 50]);
    pointer(target, 'pointermove', [150, 50]);
    key(target, 'keydown', 'Shift', shift);
    key(target, 'keydown', 'Alt', both);
    key(target, 'keyup', 'Shift', alt);
    pointer(target, 'pointerup', [150, 60], alt);
    expect(undoDepth(target)).toBe(depth + 1);
    ok(target, { type: 'undo' });
    expect(document(target)).toEqual(before);
    pointer(target, 'pointerdown', [100, 50]);
    pointer(target, 'pointermove', [100, 80]);
    pointer(target, 'pointerup', [100, 50], shift);
    expect(undoDepth(target)).toBe(depth);
  });

  it.each(['key', 'move'])('gives back a hug axis Shift had made fixed (%s)', (how) => {
    const target = editor();
    const [frame] = ok(target, { type: 'createFrame', frame: box(0, 0, 100, 100) });
    rect(target, box(10, 10, 80, 80), { parent: frame! });
    ok(target, { type: 'addAutoLayout', ids: [frame!] });
    ok(target, {
      type: 'setLayout',
      ids: [frame!],
      layoutSizing: { horizontal: 'hug', vertical: 'hug' },
    });
    const sizing = () => (node(target, frame!) as { layoutSizing?: unknown }).layoutSizing;
    const { x, y, width, height } = frameOf(target, frame!);
    ok(target, { type: 'setSelection', ids: [frame!] });
    pointer(target, 'pointerdown', [x + width, y + height / 2]);
    pointer(target, 'pointermove', [x + width + 50, y + height / 2], shift);
    expect(sizing()).toBeUndefined();
    if (how === 'key') key(target, 'keyup', 'Shift', none);
    else pointer(target, 'pointermove', [x + width + 50, y + height / 2]);
    expect(sizing()).toEqual({ horizontal: 'fixed', vertical: 'hug' });
    pointer(target, 'pointerup', [x + width + 50, y + height / 2]);
    expect(sizing()).toEqual({ horizontal: 'fixed', vertical: 'hug' });
    near(frameOf(target, frame!), box(x, y, width + 50, height));
  });

  it('gives back the auto sizing of a text that Shift on an edge had made fixed', () => {
    const target = createEditor({
      ids: createCounterIdSource('n'),
      textLayout: createFakeTextLayout(),
    });
    ok(target, { type: 'setSnapping', enabled: false });
    const runs = [{ text: 'aaaa aaaa', family: 'Test', size: 40, color: red }];
    const [id] = ok(target, {
      type: 'createText',
      frame: box(0, 0, 0, 0),
      runs,
      sizing: 'autoWidth',
    });
    const sizing = () => (node(target, id!) as Extract<NodeV8, { type: 'text' }>).sizing;
    expect(sizing()).toBe('autoWidth');
    const { width, height } = frameOf(target, id!);
    ok(target, { type: 'setSelection', ids: [id!] });
    pointer(target, 'pointerdown', [width, height / 2]);
    pointer(target, 'pointermove', [width + 50, height / 2], shift);
    expect(sizing()).toBe('fixed');
    key(target, 'keyup', 'Shift', none);
    expect(sizing()).toBe('autoHeight');
    near(frameOf(target, id!), box(0, 0, width + 50, height));
  });

  it('leaves the keys of move and rotate drags alone', () => {
    const { target } = selectedRect();
    for (const from of [
      [50, 25],
      [108, 58],
    ] as XY[]) {
      pointer(target, 'pointerdown', from);
      pointer(target, 'pointermove', [from[0] + 20, from[1] + 5]);
      const moved = document(target);
      expect(key(target, 'keydown', 'Shift', shift)).toMatchObject({ consumed: false });
      expect(key(target, 'keydown', 'Alt', both)).toMatchObject({ consumed: false });
      expect(document(target)).toBe(moved);
      key(target, 'keydown', 'Escape', none);
      pointer(target, 'pointerup', from);
    }
  });

  it('K2: consumes Alt until its key-up after a drag released with Alt held', () => {
    const { target } = selectedRect();
    drag(target, [100, 50], [120, 50], alt);
    expect(key(target, 'keydown', 'Alt', alt)).toMatchObject({ consumed: true });
    expect(key(target, 'keydown', 'Shift', both)).toMatchObject({ consumed: false });
    expect(key(target, 'keyup', 'Alt', none)).toMatchObject({ consumed: true });
    expect(key(target, 'keyup', 'Alt', none)).toMatchObject({ consumed: false });
    drag(target, [-20, 25], [-30, 25], none);
    expect(key(target, 'keyup', 'Alt', none)).toMatchObject({ consumed: false });
  });

  it('K2: ends at the next press, a pan included, and at pointercancel', () => {
    const { target } = selectedRect();
    drag(target, [100, 50], [120, 50], alt);
    ok(target, {
      type: 'input',
      event: { kind: 'pointerdown', point: { x: 0, y: 0 }, button: 1, modifiers: alt },
    });
    pointer(target, 'pointerup', [0, 0], alt);
    expect(key(target, 'keyup', 'Alt', none)).toMatchObject({ consumed: false });
    ok(target, { type: 'undo' });
    drag(target, [100, 50], [120, 50], alt);
    ok(target, { type: 'input', event: { kind: 'pointercancel', modifiers: none } });
    expect(key(target, 'keyup', 'Alt', none)).toMatchObject({ consumed: false });
  });
});

describe('V47-A8 presses with a key held', () => {
  it.each([
    ['Shift', shift, box(0, -5, 120, 60)],
    ['Alt', alt, box(-20, 0, 140, 50)],
    ['both', both, box(-20, -10, 140, 70)],
  ])('%s resizes from an edge between the handles', (_, modifiers, expected) => {
    const { target, id } = selectedRect();
    drag(target, [101, 12], [121, 12], modifiers);
    near(frameOf(target, id), expected);
    expect(children(target)).toHaveLength(1);
  });

  it('still duplicates with an Alt-drag inside a small box', () => {
    const { target, id } = selectedRect(box(0, 0, 20, 20));
    drag(target, [19, 19], [69, 19], alt);
    expect(children(target)).toHaveLength(2);
    near(frameOf(target, id), box(0, 0, 20, 20));
  });
});
