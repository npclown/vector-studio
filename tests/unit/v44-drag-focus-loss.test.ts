import { describe, expect, it, vi } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type InputEvent,
} from '../../packages/editor-core/src/index.js';
import {
  CanvasInput,
  attachCanvasListeners,
  type ListenerTarget,
} from '../../packages/react/src/canvas-input.js';
import { textHost } from '../support/m6b-text-host.js';

// V-44 (docs/plans/viz-v44-drag-focus-loss-contract.md), A1 to A4: a drag goes on through a blur
// or a lost pointer capture, and a missed release applies it. The events go the browser's way:
// the window's capture listeners first, then the canvas handlers when the canvas is the target.

type Mods = Readonly<{ shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean }>;
const NO_KEYS: Mods = { shiftKey: false, altKey: false, metaKey: false, ctrlKey: false };
type Init = Partial<Mods> &
  Readonly<{ id?: number; buttons?: number; button?: number; outside?: boolean }>;

function fakeTarget() {
  const listeners: { type: string; listener: (event: Event) => void; capture: boolean }[] = [];
  const target: ListenerTarget = {
    addEventListener: (type, listener, options) =>
      listeners.push({ type, listener, capture: options?.capture === true }),
    removeEventListener: (type, listener, options) => {
      const index = listeners.findIndex(
        (entry) =>
          entry.type === type &&
          entry.listener === listener &&
          entry.capture === (options?.capture === true),
      );
      if (index >= 0) listeners.splice(index, 1);
    },
  };
  const fire = (type: string, event: object) =>
    listeners
      .filter((entry) => entry.type === type)
      .forEach((entry) => entry.listener(event as Event));
  return { target, listeners, fire };
}

/** An editor at zoom 1 with a filled 100 × 100 rectangle at (0, 0); page = client. */
function setup() {
  const editor = createEditor({ ids: createCounterIdSource('n') });
  const run = (command: Command) => {
    const result = editor.execute(command);
    if (!result.ok) throw new Error(result.code);
    return result.ids;
  };
  const [rect] = run({
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 100, height: 100 },
    fill: { r: 1, g: 0, b: 0, a: 1 },
  });
  run({ type: 'setSelection', ids: [] });
  // Off, so that the values below are the pointer's.
  run({ type: 'setSnapping', enabled: false });
  const sent: InputEvent[] = [];
  const execute = editor.execute.bind(editor);
  editor.execute = (command) => {
    if (command.type === 'input') sent.push(command.event);
    return execute(command);
  };
  const box = { left: 0, top: 0 };
  const captures: number[] = [];
  let refuse = false;
  const canvas = {
    getBoundingClientRect: () => ({ ...box }),
    clientLeft: 0,
    clientTop: 0,
    setPointerCapture: (id: number) => {
      if (refuse) throw new Error('NotFoundError');
      captures.push(id);
    },
    focus: () => undefined,
  };
  const input = new CanvasInput(
    editor,
    () => 600,
    () => canvas,
  );
  const presses: string[] = [];
  input.onPressChange = (value) => presses.push(`${value ? 'press' : 'release'}@${sent.length}`);
  const canvasTarget = fakeTarget();
  const view = fakeTarget();
  const cleanup = attachCanvasListeners(canvasTarget.target, view.target, input, () => false);
  const pointer = (type: string, x: number, y: number, init: Init = {}) => {
    const { id = 1, outside = false, ...rest } = init;
    const event = {
      ...NO_KEYS,
      button: 0,
      buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
      ...rest,
      type,
      pointerId: id,
      clientX: x,
      clientY: y,
      currentTarget: canvas,
      preventDefault: () => undefined,
    };
    view.fire(type, { ...event, currentTarget: null });
    if (outside) return;
    if (type === 'pointerdown') input.pointerDown(event);
    if (type === 'pointermove') input.pointerMove(event);
    if (type === 'pointerup') input.pointerUp(event);
    if (type === 'pointercancel') input.pointerCancel(event);
  };
  const lose = (id = 1) => input.lostPointerCapture({ ...NO_KEYS, pointerId: id });
  const frame = () => editor.getSnapshot().document.nodes[rect!]!.frame;
  const at = () => ({ x: frame().x, y: frame().y });
  const undoDepth = () => editor.getSnapshot().history.undoDepth;
  return {
    editor,
    run,
    input,
    sent,
    box,
    captures,
    presses,
    canvasTarget,
    view,
    cleanup,
    pointer,
    lose,
    at,
    undoDepth,
    refuse: (value: boolean) => (refuse = value),
  };
}

type Setup = ReturnType<typeof setup>;
const BLURS: [string, (s: Setup) => void][] = [
  ['a window blur', (s) => s.view.fire('blur', {})],
  ['a canvas blur', (s) => s.canvasTarget.fire('blur', { relatedTarget: null })],
  [
    'both blurs',
    (s) => {
      s.canvasTarget.fire('blur', { relatedTarget: null });
      s.view.fire('blur', {});
    },
  ],
];

describe.each(BLURS)('V44-A1 a drag goes on through %s', (_name, blur) => {
  it('a move is applied at the release, as one undo step', () => {
    const s = setup();
    const before = s.undoDepth();
    s.pointer('pointerdown', 50, 50);
    s.pointer('pointermove', 80, 50);
    blur(s);
    expect(s.at()).toEqual({ x: 30, y: 0 });
    s.pointer('pointermove', 90, 60);
    s.pointer('pointerup', 100, 70);
    expect(s.at()).toEqual({ x: 50, y: 20 });
    expect(s.undoDepth()).toBe(before + 1);
    expect(s.sent.map((event) => event.kind)).toEqual([
      'pointerdown',
      'pointermove',
      'keyup',
      'pointermove',
      'pointerup',
    ]);
    expect(s.presses).toEqual(['press@0', 'release@5']);
    s.run({ type: 'undo' });
    expect(s.at()).toEqual({ x: 0, y: 0 });
  });

  it('a box draw ends at the release', () => {
    const s = setup();
    s.run({ type: 'setTool', tool: 'rectangle' });
    s.pointer('pointerdown', 200, 200);
    s.pointer('pointermove', 220, 220);
    blur(s);
    s.pointer('pointermove', 260, 240);
    s.pointer('pointerup', 260, 240);
    const [id] = s.editor.query({ type: 'selection' });
    expect(s.editor.getSnapshot().document.nodes[id!]!.frame).toMatchObject({
      x: 200,
      y: 200,
      width: 60,
      height: 40,
    });
  });

  it.each([
    ['Space', 0, 1],
    ['middle-button', 1, 4],
  ] as const)('a %s pan goes on; Space is released', (name, button, buttons) => {
    const s = setup();
    const space = {
      ...NO_KEYS,
      key: ' ',
      code: 'Space',
      repeat: false,
      isComposing: false,
      preventDefault: () => undefined,
    };
    if (name === 'Space') s.input.keyDown(space);
    s.pointer('pointerdown', 50, 50, { button, buttons });
    s.pointer('pointermove', 60, 50, { buttons });
    blur(s);
    s.pointer('pointermove', 80, 50, { buttons });
    s.pointer('pointerup', 80, 50);
    expect(s.editor.query({ type: 'viewport' }).position).toEqual({ x: -30, y: 0 });
    // The next press selects instead of panning.
    s.pointer('pointerdown', 300, 300);
    s.pointer('pointermove', 320, 320);
    expect(s.editor.query({ type: 'overlay' })?.kind).toBe('marquee');
  });
});

describe('V44-A1 other blur cases', () => {
  it('a text selection drag goes on through a window blur', () => {
    const host = textHost();
    host.editor.execute({ type: 'enterTextEdit', id: 't', anchor: 0, focus: 0 });
    // Page (x, y) is client (x + 11, y + 21); letters advance 5 from page x 10.
    host.press(21, 47, 'pointerdown');
    const move = (clientX: number) =>
      host.input.pointerMove({ ...NO_KEYS, clientX, clientY: 47, currentTarget: host.canvas });
    move(26);
    host.doc.hasFocus = false;
    host.textarea.browserBlur(null);
    host.view.fire('blur', {});
    move(31);
    host.press(31, 47, 'pointerup');
    expect(host.editor.getSnapshot().textEdit).toMatchObject({ anchor: 0, focus: 2 });
  });

  it('without a press the reset is as before', () => {
    const s = setup();
    s.pointer('pointerdown', 50, 50);
    s.pointer('pointerup', 50, 50);
    s.sent.length = 0;
    s.view.fire('blur', {});
    s.canvasTarget.fire('blur', { relatedTarget: null });
    expect(s.sent.map((event) => event.kind)).toEqual(['pointercancel', 'keyup']);
  });
});

describe('V44-A2 a lost pointer capture', () => {
  it('keeps the drag and captures again once, at the next held move anywhere', () => {
    const s = setup();
    s.pointer('pointerdown', 50, 50);
    s.pointer('pointermove', 60, 50);
    s.lose();
    expect(s.at()).toEqual({ x: 10, y: 0 });
    expect(s.captures).toEqual([1]);
    s.pointer('pointermove', 900, 50, { outside: true });
    s.pointer('pointermove', 80, 50);
    expect(s.captures).toEqual([1, 1]);
    s.pointer('pointerup', 80, 50);
    s.lose();
    expect(s.at()).toEqual({ x: 30, y: 0 });
    expect(s.presses).toEqual(['press@0', 'release@4']);
  });

  it('tries again after the browser refuses the capture', () => {
    const s = setup();
    s.pointer('pointerdown', 50, 50);
    s.lose();
    s.refuse(true);
    s.pointer('pointermove', 60, 50);
    s.refuse(false);
    s.pointer('pointermove', 70, 50);
    expect(s.captures).toEqual([1, 1]);
    expect(s.at()).toEqual({ x: 20, y: 0 });
  });

  it('ends on a release or a cancel outside the canvas', () => {
    const s = setup();
    s.pointer('pointerdown', 50, 50);
    s.pointer('pointermove', 60, 50);
    s.lose();
    s.pointer('pointerup', 90, 50, { outside: true });
    expect(s.at()).toEqual({ x: 40, y: 0 });
    s.pointer('pointerdown', 90, 50);
    s.pointer('pointermove', 190, 50);
    s.lose();
    s.pointer('pointercancel', 0, 0, { outside: true });
    expect(s.at()).toEqual({ x: 40, y: 0 });
    expect(s.presses).toEqual(['press@0', 'release@3', 'press@3', 'release@6']);
  });
});

describe('V44-A3 a missed release', () => {
  const dragged = () => {
    const s = setup();
    s.pointer('pointerdown', 50, 50);
    s.pointer('pointermove', 80, 50);
    s.view.fire('blur', {});
    return s;
  };

  it('a move without buttons applies the drag at its last point, once', () => {
    const s = dragged();
    const before = s.undoDepth();
    s.pointer('pointermove', 300, 300, { buttons: 0 });
    s.pointer('pointermove', 310, 300, { buttons: 0 });
    expect(s.at()).toEqual({ x: 30, y: 0 });
    expect(s.undoDepth()).toBe(before + 1);
    expect(s.presses).toEqual(['press@0', 'release@4']);
  });

  it('also outside the canvas, and with only another button down', () => {
    const outside = dragged();
    outside.pointer('pointermove', 900, 300, { buttons: 0, outside: true });
    expect(outside.presses).toHaveLength(2);
    const other = dragged();
    other.pointer('pointermove', 300, 300, { buttons: 2 });
    expect(other.at()).toEqual({ x: 30, y: 0 });
    expect(other.presses).toHaveLength(2);
  });

  it.each([
    ['a move without buttons', 'pointermove', 0],
    ['a new press', 'pointerdown', 1],
  ])('%s shows it without a blur or a lost capture too', (_name, type, buttons) => {
    const s = setup();
    s.pointer('pointerdown', 50, 50);
    s.pointer('pointermove', 80, 50);
    s.pointer(type, 300, 300, { buttons });
    expect(s.at()).toEqual({ x: 30, y: 0 });
    expect(s.presses.slice(0, 2)).toEqual(['press@0', 'release@3']);
  });

  it('after a lost capture, a move with only another button down shows it', () => {
    const s = setup();
    s.pointer('pointerdown', 50, 50);
    s.pointer('pointermove', 80, 50);
    s.lose();
    s.pointer('pointermove', 300, 300, { buttons: 2 });
    expect(s.at()).toEqual({ x: 30, y: 0 });
    expect(s.presses).toHaveLength(2);
  });

  it('a held move ends the doubt: a chord then ends at its last button', () => {
    const s = dragged();
    s.pointer('pointermove', 90, 50);
    s.pointer('pointermove', 100, 50, { buttons: 2 });
    s.pointer('pointerup', 110, 50);
    expect(s.at()).toEqual({ x: 60, y: 0 });
  });

  it('a second blur puts the press in doubt again, also with nothing forwarded between', () => {
    const s = dragged();
    s.pointer('pointermove', 900, 50, { outside: true });
    s.view.fire('blur', {});
    s.pointer('pointermove', 300, 300, { buttons: 2 });
    expect(s.at()).toEqual({ x: 30, y: 0 });
    expect(s.presses).toHaveLength(2);
  });

  it('maps the point with the current camera, so a pan does not jump', () => {
    const s = setup();
    s.pointer('pointerdown', 50, 50, { button: 1, buttons: 4 });
    s.pointer('pointermove', 80, 50, { buttons: 4 });
    s.pointer('pointermove', 300, 300, { buttons: 0 });
    expect(s.sent.at(-1)).toMatchObject({ kind: 'pointerup', point: { x: 50, y: 50 } });
    expect(s.editor.query({ type: 'viewport' }).position).toEqual({ x: -30, y: 0 });
  });

  it('a chord in the page still ends at the last button', () => {
    const s = setup();
    s.pointer('pointerdown', 50, 50);
    s.pointer('pointermove', 60, 50, { buttons: 3 });
    s.pointer('pointermove', 70, 50, { buttons: 2 });
    s.pointer('pointerup', 80, 50);
    expect(s.at()).toEqual({ x: 30, y: 0 });
  });

  it.each([
    ['the same pointer', 1],
    ['a pointer with a new ID', 9],
  ])('a new press of %s applies the drag, then starts its own', (_name, id) => {
    const s = dragged();
    s.pointer('pointerdown', 100, 50, { id });
    expect(s.at()).toEqual({ x: 30, y: 0 });
    s.pointer('pointermove', 110, 50, { id });
    s.pointer('pointerup', 110, 50, { id });
    expect(s.at()).toEqual({ x: 40, y: 0 });
    expect(s.presses).toEqual(['press@0', 'release@4', 'press@4', 'release@7']);
  });

  it('keeps the modifiers of the drag and follows a canvas that moved on the page', () => {
    const s = setup();
    s.run({ type: 'setTool', tool: 'rectangle' });
    s.pointer('pointerdown', 200, 200, { shiftKey: true });
    s.pointer('pointermove', 260, 240, { shiftKey: true });
    s.view.fire('blur', {});
    s.box.left = 100;
    s.pointer('pointermove', 0, 0, { buttons: 0 });
    expect(s.sent.at(-1)).toEqual({
      kind: 'pointerup',
      point: { x: 260, y: 240 },
      modifiers: { shift: true, alt: false, meta: false, ctrl: false },
    });
  });

  it('Escape and a browser pointercancel still cancel', () => {
    const escape = dragged();
    escape.input.keyDown({
      ...NO_KEYS,
      key: 'Escape',
      code: 'Escape',
      repeat: false,
      isComposing: false,
      preventDefault: () => undefined,
    });
    escape.pointer('pointerup', 90, 50);
    expect(escape.at()).toEqual({ x: 0, y: 0 });
    const cancel = dragged();
    cancel.pointer('pointercancel', 90, 50);
    expect(cancel.at()).toEqual({ x: 0, y: 0 });
  });

  it('ends the press even when the editor throws', () => {
    const s = dragged();
    s.editor.execute = () => {
      throw new Error('boom');
    };
    expect(() => s.pointer('pointermove', 0, 0, { buttons: 0 })).toThrow('boom');
    expect(s.presses).toHaveLength(2);
  });
});

describe('V44-A4 other pointers and listeners', () => {
  it('another pointer neither moves nor ends a drag', () => {
    const s = setup();
    s.pointer('pointerdown', 50, 50);
    s.pointer('pointermove', 60, 50);
    s.pointer('pointerdown', 300, 300, { id: 2 });
    s.pointer('pointermove', 320, 300, { id: 2 });
    s.pointer('pointermove', 320, 300, { id: 2, buttons: 0 });
    s.pointer('pointerup', 320, 300, { id: 2 });
    s.pointer('pointercancel', 320, 300, { id: 2 });
    s.lose(2);
    expect(s.captures).toEqual([1]);
    s.pointer('pointerup', 70, 50);
    expect(s.at()).toEqual({ x: 20, y: 0 });
    expect(s.sent.map((event) => event.kind)).toEqual(['pointerdown', 'pointermove', 'pointerup']);
  });

  it('the paste point does not follow another pointer during a press', () => {
    const s = setup();
    s.pointer('pointerdown', 250, 250);
    s.pointer('pointermove', 260, 260);
    s.pointer('pointermove', 400, 400, { id: 2 });
    s.input.pointerLeave({ pointerId: 2 });
    s.pointer('pointerup', 260, 260);
    const commands: Command[] = [];
    s.editor.execute = (command) => {
      commands.push(command);
      return { ok: true, ids: [] };
    };
    s.input.clipboardPaste({ clipboardData: null, preventDefault: () => undefined });
    expect(commands).toEqual([{ type: 'paste', text: '', pointer: { x: 260, y: 260 } }]);
  });

  it('listens in the capture phase and removes every listener', () => {
    const s = setup();
    const pointers = s.view.listeners.filter((entry) => entry.type.startsWith('pointer'));
    expect(pointers.map((entry) => entry.type).sort()).toEqual([
      'pointercancel',
      'pointerdown',
      'pointermove',
      'pointerup',
    ]);
    expect(pointers.every((entry) => entry.capture)).toBe(true);
    s.cleanup();
    expect(s.view.listeners).toEqual([]);
  });
});

describe('V44-I7 selected page text', () => {
  const press = (button: number, isCollapsed: boolean) => {
    const s = setup();
    const removeAllRanges = vi.fn();
    const currentTarget = {
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      clientLeft: 0,
      clientTop: 0,
      setPointerCapture: () => undefined,
      focus: () => undefined,
      ownerDocument: { getSelection: () => ({ isCollapsed, removeAllRanges }) },
    };
    const event = { ...NO_KEYS, button, clientX: 50, clientY: 50, pointerId: 1 };
    s.input.pointerDown({ ...event, currentTarget, preventDefault: () => undefined });
    return removeAllRanges.mock.calls.length;
  };

  it('a press clears it, and leaves a collapsed selection, as a text field has, alone', () => {
    expect(press(0, false)).toBe(1);
    expect(press(0, true)).toBe(0);
  });

  it('a right press, which opens the menu, leaves it', () => {
    expect(press(2, false)).toBe(0);
  });
});
