import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type InputEvent,
} from '../../packages/editor-core/src/index.js';
import { CanvasInput } from '../../packages/react/src/canvas-input.js';

// V-105 (docs/plans/viz-v105-pen-path-pinch-contract.md): a cancelled press takes back only what
// it began in the pen tool, so a pinch on a touch screen keeps the path being drawn.

const none = { shift: false, alt: false, meta: false, ctrl: false };
const NO_KEYS = { shiftKey: false, altKey: false, metaKey: false, ctrlKey: false };

function setup() {
  const editor = createEditor({ ids: createCounterIdSource('n') });
  const run = (command: Command) => {
    const result = editor.execute(command);
    if (!result.ok) throw new Error(result.code);
    return result.ids;
  };
  run({ type: 'setViewportSize', width: 800, height: 600 });
  run({ type: 'setSnapping', enabled: false });
  run({ type: 'setTool', tool: 'path' });
  const input = (event: InputEvent) => editor.execute({ type: 'input', event });
  const down = (x: number, y: number) =>
    input({ kind: 'pointerdown', point: { x, y }, button: 0, modifiers: none });
  const move = (x: number, y: number) =>
    input({ kind: 'pointermove', point: { x, y }, modifiers: none });
  const up = (x: number, y: number) =>
    input({ kind: 'pointerup', point: { x, y }, modifiers: none });
  const click = (x: number, y: number) => {
    down(x, y);
    up(x, y);
  };
  const cancel = () => input({ kind: 'pointercancel', modifiers: none });
  const key = (name: string) =>
    input({ kind: 'keydown', key: name, code: name, repeat: false, modifiers: none });
  /** The pending anchors' points, or null without a pending path. */
  const pending = () => {
    const overlay = editor.query({ type: 'overlay' });
    return overlay?.kind === 'path' ? overlay.anchors.map(({ point }) => [point.x, point.y]) : null;
  };
  const paths = () =>
    Object.values(editor.getSnapshot().document.nodes).filter((node) => node.type === 'path');
  return { editor, run, input, down, move, up, click, cancel, key, pending, paths };
}

describe('V105-A01 a cancelled press in the pen tool', () => {
  it('takes back the anchor it placed and keeps the anchors before it', () => {
    const s = setup();
    s.click(100, 100);
    s.click(200, 100);
    s.down(300, 200);
    s.move(340, 240);
    expect(s.pending()).toHaveLength(3);
    expect(s.cancel().consumed).toBe(true);
    expect(s.pending()).toEqual([
      [100, 100],
      [200, 100],
    ]);
    expect(s.paths()).toHaveLength(0);
    // The pointer events that the cancelled press still sends change nothing.
    s.move(360, 260);
    s.up(360, 260);
    expect(s.pending()).toHaveLength(2);
    // The path goes on from there.
    s.click(200, 200);
    s.key('Enter');
    const [path] = s.paths();
    expect(path).toMatchObject({ path: { verbs: ['move', 'line', 'line'] } });
    expect(s.pending()).toBeNull();
    expect(s.editor.getSnapshot().history.undoDepth).toBe(1);
  });

  it('keeps the anchors when the press placed none', () => {
    const s = setup();
    s.click(100, 100);
    s.click(200, 100);
    // A press on the last anchor adds none.
    s.down(201, 100);
    s.cancel();
    expect(s.pending()).toHaveLength(2);
    s.up(201, 100);
    s.key('Enter');
    expect(s.paths()).toHaveLength(1);
  });

  it('leaves no path when the cancelled press placed the first anchor', () => {
    const s = setup();
    s.down(100, 100);
    s.cancel();
    expect(s.pending()).toBeNull();
    s.click(300, 300);
    expect(s.pending()).toEqual([[300, 300]]);
  });

  it('a cancel straight after a cancelled press, as a blur sends it, resets', () => {
    const s = setup();
    s.click(100, 100);
    s.click(200, 100);
    s.down(300, 100);
    s.cancel();
    expect(s.pending()).toHaveLength(2);
    s.cancel();
    expect(s.pending()).toBeNull();
  });

  it('a later press is a press again, and a second cancel without one resets', () => {
    const s = setup();
    s.click(100, 100);
    s.down(200, 100);
    s.cancel();
    s.down(300, 100);
    s.up(300, 100);
    expect(s.pending()).toEqual([
      [100, 100],
      [300, 100],
    ]);
    s.cancel();
    expect(s.pending()).toBeNull();
  });
});

describe('V105-A02 what stays as it was', () => {
  it('a cancel without a press drops the pending anchors, as M2 has it', () => {
    const s = setup();
    s.click(100, 100);
    s.click(200, 100);
    expect(s.cancel().consumed).toBe(true);
    expect(s.pending()).toBeNull();
  });

  it('a change of tool, and Escape with one anchor, drop them', () => {
    const s = setup();
    s.click(100, 100);
    s.down(200, 100);
    s.run({ type: 'setTool', tool: 'select' });
    s.run({ type: 'setTool', tool: 'path' });
    expect(s.pending()).toBeNull();
    s.up(200, 100);
    s.click(100, 100);
    s.key('Escape');
    expect(s.pending()).toBeNull();
    expect(s.paths()).toHaveLength(0);
  });

  it('a press that closed the path is not taken back', () => {
    const s = setup();
    s.click(100, 100);
    s.click(200, 100);
    s.click(200, 200);
    s.down(100, 100);
    expect(s.paths()).toHaveLength(1);
    s.cancel();
    expect(s.paths()).toHaveLength(1);
    expect(s.pending()).toBeNull();
  });

  it('a cancelled drag of the rectangle tool still leaves nothing', () => {
    const s = setup();
    s.run({ type: 'setTool', tool: 'rectangle' });
    const before = Object.keys(s.editor.getSnapshot().document.nodes).length;
    s.down(100, 100);
    s.move(200, 200);
    s.cancel();
    s.up(200, 200);
    expect(Object.keys(s.editor.getSnapshot().document.nodes)).toHaveLength(before);
    expect(s.editor.query({ type: 'overlay' })).toBeNull();
  });
});

describe('V105-A03 a pinch during a pen path', () => {
  it('keeps the anchors, zooms, and the path is finished afterwards', () => {
    const s = setup();
    const canvas = {
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      clientLeft: 0,
      clientTop: 0,
      setPointerCapture: () => undefined,
      focus: () => undefined,
    };
    const input = new CanvasInput(
      s.editor,
      () => 600,
      () => canvas,
    );
    const event = (id: number, x: number, y: number, primary = false) => ({
      ...NO_KEYS,
      button: 0,
      pointerId: id,
      pointerType: 'touch',
      isPrimary: primary,
      clientX: x,
      clientY: y,
      currentTarget: canvas,
      preventDefault: () => undefined,
    });
    const tap = (x: number, y: number) => {
      input.pointerDown(event(1, x, y, true));
      input.pointerUp(event(1, x, y, true));
    };
    tap(100, 100);
    tap(200, 100);
    tap(200, 200);
    input.pointerDown(event(1, 300, 300, true));
    input.pointerMove(event(1, 310, 300, true));
    input.pointerDown(event(2, 500, 300));
    expect(s.pending()).toEqual([
      [100, 100],
      [200, 100],
      [200, 200],
    ]);
    input.pointerMove(event(2, 690, 300));
    expect(s.editor.getSnapshot().viewport.zoom).toBeCloseTo(2, 12);
    input.pointerUp(event(2, 690, 300));
    input.pointerUp(event(1, 310, 300, true));
    expect(s.pending()).toHaveLength(3);
    s.key('Enter');
    expect(s.paths()).toHaveLength(1);
    expect(s.paths()[0]).toMatchObject({ path: { verbs: ['move', 'line', 'line'] } });
  });
});
