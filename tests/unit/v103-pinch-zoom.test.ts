import { describe, expect, it } from 'vitest';
import {
  ZOOM_MAX,
  ZOOM_MIN,
  createCounterIdSource,
  createEditor,
  type Command,
  type InputEvent,
} from '../../packages/editor-core/src/index.js';
import { CanvasInput, PINCH_MIN_DISTANCE } from '../../packages/react/src/canvas-input.js';

// V-103 (docs/plans/viz-v103-pinch-zoom-contract.md), V103-A01 to A05: two fingers on the canvas
// pan and zoom the view and are no press. The fake events carry what a browser's pointer events
// of a touch screen carry: `pointerType` `touch`, one id per finger, `isPrimary` on the first.

const NO_KEYS = { shiftKey: false, altKey: false, metaKey: false, ctrlKey: false };
type Init = Readonly<{ type?: string; primary?: boolean; button?: number }>;

/** An editor at zoom 1 with a 100 × 100 rectangle at (0, 0); the canvas's content box at (10, 20). */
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
  run({ type: 'setSnapping', enabled: false });
  run({ type: 'setViewportSize', width: 800, height: 600 });
  const sent: InputEvent[] = [];
  const commands: string[] = [];
  const execute = editor.execute.bind(editor);
  editor.execute = (command) => {
    if (command.type === 'input') sent.push(command.event);
    else commands.push(command.type);
    return execute(command);
  };
  const captures: number[] = [];
  const canvas = {
    getBoundingClientRect: () => ({ left: 8, top: 17 }),
    clientLeft: 2,
    clientTop: 3,
    setPointerCapture: (id: number) => void captures.push(id),
    focus: () => undefined,
  };
  const input = new CanvasInput(
    editor,
    () => 600,
    () => canvas,
  );
  const presses: boolean[] = [];
  input.onPressChange = (value) => presses.push(value);
  /** A pointer event at a point of the canvas's content box. */
  const event = (id: number, x: number, y: number, init: Init = {}) => ({
    ...NO_KEYS,
    button: init.button ?? 0,
    pointerId: id,
    pointerType: init.type ?? 'touch',
    isPrimary: init.primary ?? false,
    clientX: x + 10,
    clientY: y + 20,
    currentTarget: canvas,
    preventDefault: () => undefined,
  });
  const down = (id: number, x: number, y: number, init?: Init) =>
    input.pointerDown(event(id, x, y, init));
  const move = (id: number, x: number, y: number, init?: Init) =>
    input.pointerMove(event(id, x, y, init));
  const up = (id: number, x: number, y: number, init?: Init) =>
    input.pointerUp(event(id, x, y, init));
  const cancel = (id: number) => input.pointerCancel({ ...NO_KEYS, pointerId: id });
  /** A pointer event as the window's capture listener sees it, before any canvas handler. */
  const seen = (type: string, id: number, x: number, y: number, init: Init = {}) =>
    input.viewPointer({
      ...event(id, x, y, init),
      type,
      buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
    });
  const view = () => editor.getSnapshot().viewport;
  /** The page point under a point of the canvas's content box. */
  const pageAt = (x: number, y: number) => {
    const { position, zoom } = view();
    return { x: position.x + x / zoom, y: position.y + y / zoom };
  };
  const frame = () => editor.getSnapshot().document.nodes[rect!]!.frame;
  const kinds = () => sent.map((entry) => entry.kind);
  return {
    editor,
    run,
    input,
    sent,
    commands,
    captures,
    presses,
    down,
    move,
    up,
    cancel,
    seen,
    view,
    pageAt,
    frame,
    kinds,
  };
}

function near(actual: { x: number; y: number }, expected: { x: number; y: number }) {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.y).toBeCloseTo(expected.y, 9);
}

describe('V103-A01 two fingers zoom and pan the view', () => {
  it('spreading the fingers zooms in about their middle', () => {
    const s = setup();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 500, 300);
    const middle = s.pageAt(400, 300);
    s.move(1, 200, 300);
    s.move(2, 600, 300);
    expect(s.view().zoom).toBeCloseTo(2, 12);
    near(s.pageAt(400, 300), middle);
    s.up(1, 200, 300);
    s.up(2, 600, 300);
    expect(s.view().zoom).toBeCloseTo(2, 12);
  });

  it('closing the fingers zooms out, and each finger keeps its page point', () => {
    const s = setup();
    s.down(1, 100, 100, { primary: true });
    s.down(2, 500, 400);
    const first = s.pageAt(100, 100);
    const second = s.pageAt(500, 400);
    s.move(1, 260, 220);
    s.move(2, 420, 340);
    expect(s.view().zoom).toBeCloseTo(0.4, 12);
    near(s.pageAt(260, 220), first);
    near(s.pageAt(420, 340), second);
  });

  it('moving both fingers the same way pans without a zoom', () => {
    const s = setup();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 500, 300);
    s.move(1, 340, 270);
    s.move(2, 540, 270);
    expect(s.view()).toEqual({ position: { x: -40, y: 30 }, zoom: 1 });
  });

  it('a pinch that also moves keeps the page point under the middle', () => {
    const s = setup();
    s.run({ type: 'setViewport', camera: { position: { x: 37, y: -12 }, zoom: 1.5 } });
    s.down(1, 300, 300, { primary: true });
    s.down(2, 400, 300);
    const middle = s.pageAt(350, 300);
    s.move(1, 310, 350);
    s.move(2, 610, 450);
    near(s.pageAt(460, 400), middle);
    expect(s.view().zoom).toBeCloseTo(1.5 * (Math.hypot(300, 100) / 100), 9);
  });

  it('the zoom stops at both bounds and comes back at once', () => {
    const s = setup();
    s.down(1, 0, 300, { primary: true });
    s.down(2, 10, 300);
    s.move(2, 1000, 300);
    expect(s.view().zoom).toBeCloseTo(100, 9);
    s.move(2, 10, 300);
    s.move(2, 1000, 300);
    s.up(2, 1000, 300);
    s.down(2, 10, 300);
    s.move(2, 1000, 300);
    expect(s.view().zoom).toBe(ZOOM_MAX);
    const atMax = s.pageAt(500, 300);
    s.move(2, 2000, 300);
    expect(s.view().zoom).toBe(ZOOM_MAX);
    // At the bound the view still pans: the page point follows the middle.
    near(s.pageAt(1000, 300), atMax);
    s.move(2, 1000, 300);
    expect(s.view().zoom).toBe(ZOOM_MAX / 2);
    for (let step = 0; step < 4; step += 1) {
      s.move(2, 10, 300);
      s.up(2, 10, 300);
      s.down(2, 1000, 300);
    }
    expect(s.view().zoom).toBe(ZOOM_MIN);
    const atMin = s.pageAt(500, 300);
    s.move(2, 600, 300);
    expect(s.view().zoom).toBe(ZOOM_MIN);
    near(s.pageAt(300, 300), atMin);
    s.move(2, 1200, 300);
    expect(s.view().zoom).toBe(ZOOM_MIN * 2);
  });

  it(`fingers closer than ${PINCH_MIN_DISTANCE} px pan but do not zoom`, () => {
    const s = setup();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 302, 300);
    s.move(2, 306, 300);
    expect(s.view()).toEqual({ position: { x: -2, y: 0 }, zoom: 1 });
    // The first step past the limit does not zoom either: the distance before it was too small.
    s.move(2, 400, 300);
    expect(s.view().zoom).toBe(1);
    s.move(2, 500, 300);
    expect(s.view().zoom).toBeCloseTo(2, 12);
  });

  it('a pinch enters no history and leaves the document as it was', () => {
    const s = setup();
    const { document, history } = s.editor.getSnapshot();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 500, 300);
    s.move(2, 600, 350);
    s.up(2, 600, 350);
    s.up(1, 300, 300);
    expect(s.editor.getSnapshot().document).toBe(document);
    expect(s.editor.getSnapshot().history).toEqual(history);
    expect(new Set(s.commands)).toEqual(new Set(['zoomBy', 'setViewport']));
  });
});

describe('V103-A02 the second finger cancels the first finger`s press', () => {
  it('a move drag is undone and nothing is committed', () => {
    const s = setup();
    const before = s.editor.getSnapshot().history.undoDepth;
    s.down(1, 50, 50, { primary: true });
    s.move(1, 80, 60);
    expect(s.frame()).toMatchObject({ x: 30, y: 10 });
    s.down(2, 250, 60);
    expect(s.frame()).toMatchObject({ x: 0, y: 0 });
    expect(s.kinds()).toEqual(['pointerdown', 'pointermove', 'pointercancel']);
    expect(s.presses).toEqual([true, false]);
    expect(s.captures).toEqual([1, 2]);
    s.move(1, 60, 60);
    s.move(2, 270, 60);
    s.up(1, 60, 60);
    s.up(2, 270, 60);
    expect(s.frame()).toMatchObject({ x: 0, y: 0 });
    expect(s.editor.getSnapshot().history.undoDepth).toBe(before);
    expect(s.kinds()).toEqual(['pointerdown', 'pointermove', 'pointercancel']);
    expect(s.presses).toEqual([true, false]);
  });

  it('a shape being drawn is dropped', () => {
    const s = setup();
    s.run({ type: 'setTool', tool: 'rectangle' });
    const count = () => Object.keys(s.editor.getSnapshot().document.nodes).length;
    const before = count();
    s.down(1, 200, 200, { primary: true });
    s.move(1, 260, 260);
    s.down(2, 400, 260);
    s.move(2, 500, 260);
    s.up(2, 500, 260);
    s.up(1, 260, 260);
    expect(count()).toBe(before);
    expect(s.view().zoom).not.toBe(1);
  });
});

describe('V103-A03 after a pinch', () => {
  it('the finger left on the canvas does nothing, and a new second finger pinches again', () => {
    const s = setup();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 500, 300);
    s.move(2, 700, 300);
    s.up(2, 700, 300);
    const after = s.view();
    s.move(1, 100, 100);
    s.move(1, 350, 320);
    expect(s.view()).toEqual(after);
    expect(s.kinds()).toEqual(['pointerdown', 'pointercancel']);
    s.down(3, 550, 320);
    s.move(3, 750, 320);
    expect(s.view().zoom).toBeCloseTo(after.zoom * 2, 9);
    s.cancel(3);
    s.move(1, 0, 0);
    expect(s.view().zoom).toBeCloseTo(after.zoom * 2, 9);
    s.up(1, 0, 0);
    expect(s.kinds()).toEqual(['pointerdown', 'pointercancel']);
  });

  it('the next single finger is a press again', () => {
    const s = setup();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 500, 300);
    s.up(1, 300, 300);
    s.up(2, 500, 300);
    s.down(4, 50, 50, { primary: true });
    s.move(4, 70, 50);
    s.up(4, 70, 50);
    expect(s.frame()).toMatchObject({ x: 20, y: 0 });
    expect(s.kinds().slice(2)).toEqual(['pointerdown', 'pointermove', 'pointerup']);
  });

  it('a third finger does nothing, during the pinch and after it', () => {
    const s = setup();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 500, 300);
    s.down(3, 100, 100);
    s.move(3, 150, 500);
    expect(s.view()).toEqual({ position: { x: 0, y: 0 }, zoom: 1 });
    s.move(2, 700, 300);
    expect(s.view().zoom).toBeCloseTo(2, 12);
    s.up(1, 300, 300);
    s.move(2, 500, 300);
    s.move(3, 100, 100);
    expect(s.view().zoom).toBeCloseTo(2, 12);
    s.up(3, 100, 100);
    s.up(2, 500, 300);
    expect(s.kinds()).toEqual(['pointerdown', 'pointercancel']);
    expect(s.presses).toEqual([true, false]);
  });

  it('a finger whose release was never seen does not turn the next touch into a pinch', () => {
    const s = setup();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 500, 300);
    s.up(1, 300, 300);
    // Finger 2 lifts unseen. The next first finger is primary.
    s.down(5, 50, 50, { primary: true });
    s.move(5, 60, 50);
    s.up(5, 60, 50);
    expect(s.frame()).toMatchObject({ x: 10, y: 0 });
  });
});

describe('V103-A04 other pointers are as before', () => {
  it('a finger during a mouse press is ignored, and the mouse drag goes on', () => {
    const s = setup();
    s.down(1, 50, 50, { type: 'mouse', primary: true });
    s.move(1, 60, 50, { type: 'mouse' });
    s.down(7, 300, 300, { primary: true });
    s.down(8, 500, 300);
    s.move(8, 700, 300);
    s.up(8, 700, 300);
    s.up(7, 300, 300);
    expect(s.view()).toEqual({ position: { x: 0, y: 0 }, zoom: 1 });
    s.move(1, 90, 50, { type: 'mouse' });
    s.up(1, 90, 50, { type: 'mouse' });
    expect(s.frame()).toMatchObject({ x: 40, y: 0 });
    expect(s.kinds()).toEqual(['pointerdown', 'pointermove', 'pointermove', 'pointerup']);
  });

  it('a second pen or mouse pointer starts no pinch', () => {
    const s = setup();
    s.down(1, 50, 50, { type: 'pen', primary: true });
    s.down(2, 300, 300, { type: 'pen' });
    s.move(2, 500, 300, { type: 'pen' });
    s.move(1, 70, 50, { type: 'pen' });
    s.up(1, 70, 50, { type: 'pen' });
    expect(s.view().zoom).toBe(1);
    expect(s.frame()).toMatchObject({ x: 20, y: 0 });
  });

  it('one finger alone is a press, as a mouse button is', () => {
    const s = setup();
    s.down(1, 50, 50, { primary: true });
    s.move(1, 75, 65);
    s.up(1, 75, 65);
    expect(s.frame()).toMatchObject({ x: 25, y: 15 });
    expect(s.view()).toEqual({ position: { x: 0, y: 0 }, zoom: 1 });
    expect(s.commands.filter((type) => type === 'zoomBy' || type === 'setViewport')).toEqual([]);
  });

  it('an unmount during a pinch forgets it', () => {
    const s = setup();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 500, 300);
    s.input.unmount();
    s.move(2, 700, 300);
    expect(s.view().zoom).toBe(1);
    s.down(3, 50, 50);
    expect(s.kinds().at(-1)).toBe('pointerdown');
  });
});

describe('V103-A05 a trackpad pinch (Ctrl+wheel) is as M2 has it', () => {
  it('zooms about the pointer by 2^(-deltaY / 100) and is prevented', () => {
    const s = setup();
    let prevented = 0;
    const wheel = (deltaY: number) =>
      s.input.wheel({
        ...NO_KEYS,
        ctrlKey: true,
        clientX: 410,
        clientY: 320,
        deltaX: 0,
        deltaY,
        deltaMode: 0,
        preventDefault: () => (prevented += 1),
      });
    const under = s.pageAt(400, 300);
    for (const delta of [-1.5, -4.25, -8, -6.25]) wheel(delta);
    expect(s.view().zoom).toBeCloseTo(2 ** 0.2, 12);
    near(s.pageAt(400, 300), under);
    wheel(20);
    expect(s.view().zoom).toBeCloseTo(1, 12);
    expect(prevented).toBe(5);
  });
});

describe('V103-A08 blurs, lost captures and missed releases', () => {
  it('a second finger after a blur still cancels the first finger`s drag and pinches', () => {
    const s = setup();
    const before = s.editor.getSnapshot().history.undoDepth;
    s.down(1, 50, 50, { primary: true });
    s.move(1, 80, 60);
    s.input.reset();
    s.seen('pointerdown', 2, 250, 60);
    s.down(2, 250, 60);
    expect(s.frame()).toMatchObject({ x: 0, y: 0 });
    expect(s.editor.getSnapshot().history.undoDepth).toBe(before);
    s.move(2, 480, 60);
    expect(s.view().zoom).toBeCloseTo(400 / 170, 9);
    expect(s.kinds()).toEqual(['pointerdown', 'pointermove', 'keyup', 'pointercancel']);
  });

  it('a new first finger after a blur ends a press whose release was missed', () => {
    const s = setup();
    s.down(1, 50, 50, { primary: true });
    s.move(1, 80, 60);
    s.input.reset();
    s.seen('pointerdown', 2, 300, 300, { primary: true });
    s.down(2, 300, 300, { primary: true });
    expect(s.frame()).toMatchObject({ x: 30, y: 10 });
    // Finger 2 is a press of its own, and a further finger pinches with it, not with finger 1.
    s.seen('pointerdown', 3, 500, 300);
    s.down(3, 500, 300);
    s.move(3, 700, 300);
    expect(s.view().zoom).toBeCloseTo(2, 12);
  });

  it('a blur during a pinch changes nothing', () => {
    const s = setup();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 500, 300);
    s.input.reset();
    s.move(2, 700, 300);
    expect(s.view().zoom).toBeCloseTo(2, 12);
  });

  it('a finger lifted outside the canvas after a lost capture is forgotten', () => {
    const s = setup();
    s.down(1, 50, 50, { primary: true });
    s.input.lostPointerCapture({ pointerId: 1 });
    // The release reaches only the window. The next finger is not primary in this made-up case.
    s.seen('pointerup', 1, 900, 900);
    expect(s.kinds()).toEqual(['pointerdown', 'pointerup']);
    s.down(2, 50, 50);
    s.move(2, 60, 50);
    s.up(2, 60, 50);
    expect(s.kinds().slice(2)).toEqual(['pointerdown', 'pointermove', 'pointerup']);
    expect(s.view().zoom).toBe(1);
  });

  it('a press ended as a missed release forgets its finger', () => {
    const s = setup();
    s.down(1, 50, 50, { primary: true });
    s.input.reset();
    // A move without a button shows the release was missed.
    s.input.viewPointer({
      ...NO_KEYS,
      type: 'pointermove',
      pointerId: 1,
      buttons: 0,
      clientX: 0,
      clientY: 0,
    });
    s.down(2, 300, 300);
    s.move(2, 500, 300);
    expect(s.view().zoom).toBe(1);
    expect(s.kinds().at(-1)).toBe('pointermove');
  });

  it('both releases of a pinch missed: the next single finger drags', () => {
    const s = setup();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 500, 300);
    s.down(6, 50, 50, { primary: true });
    s.move(6, 70, 50);
    s.up(6, 70, 50);
    expect(s.frame()).toMatchObject({ x: 20, y: 0 });
    expect(s.view().zoom).toBe(1);
  });

  it('a mouse press during a pinch ends the pinch', () => {
    const s = setup();
    s.down(1, 300, 300, { primary: true });
    s.down(2, 500, 300);
    s.down(9, 50, 50, { type: 'mouse', primary: true });
    s.move(2, 700, 300);
    expect(s.view().zoom).toBe(1);
    s.move(9, 60, 50, { type: 'mouse' });
    s.up(9, 60, 50, { type: 'mouse' });
    expect(s.frame()).toMatchObject({ x: 10, y: 0 });
  });

  it('a finger during a pen press is ignored', () => {
    const s = setup();
    s.down(1, 50, 50, { type: 'pen', primary: true });
    s.down(2, 300, 300, { primary: true });
    s.down(3, 500, 300);
    s.move(3, 700, 300);
    s.move(1, 65, 50, { type: 'pen' });
    s.up(1, 65, 50, { type: 'pen' });
    expect(s.view().zoom).toBe(1);
    expect(s.frame()).toMatchObject({ x: 15, y: 0 });
  });
});
