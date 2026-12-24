import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type EditorEvent,
  type EditorOptions,
  type Extension,
} from '@vector-studio/editor-core';
import { describe, expect, it } from 'vitest';
import { CanvasInput, type KeyLike } from '../../packages/react/src/canvas-input.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-73 (docs/plans/viz-v73-opacity-keys-contract.md): opacity by number keys, V73-A01 to A05. The
// ten default bindings also run in m2-keymap.test.ts. Every digit goes through `input`.

const none = { shift: false, alt: false, meta: false, ctrl: false };
const consumed = { ok: true, ids: [], consumed: true };

const editor = (options: Partial<EditorOptions> = {}): Editor =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout(), ...options });

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

const doc = (target: Editor) => target.getSnapshot().document;
const depth = (target: Editor) => target.getSnapshot().history.undoDepth;
const opacity = (target: Editor, id: string) => doc(target).nodes[id]!.opacity;
const select = (target: Editor, ...ids: string[]) => ok(target, { type: 'setSelection', ids });

const rect = (target: Editor, value = 1): string => {
  const [id] = ok(target, {
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 10, height: 10 },
  });
  if (value !== 1) ok(target, { type: 'setStyle', ids: [id!], style: { opacity: value } });
  return id!;
};

const press = (target: Editor, key: string, time?: number, extra: object = {}) =>
  target.execute({
    type: 'input',
    event: {
      kind: 'keydown',
      key,
      modifiers: none,
      ...(time === undefined ? {} : { time }),
      ...extra,
    },
  });

/** Types the digits 100 ms apart. */
const type = (target: Editor, digits: string, from = 5000) =>
  [...digits].forEach((digit, i) => press(target, digit, from + 100 * i));

/** An editor with one selected rectangle, and its undo depth. */
function one(value = 1, options: Partial<EditorOptions> = {}) {
  const target = editor(options);
  const id = rect(target, value);
  select(target, id);
  return { target, id, start: depth(target), before: doc(target) };
}

describe('V73-A01 one digit', () => {
  it.each([
    ['0', 1],
    ['1', 0.1],
    ['2', 0.2],
    ['3', 0.3],
    ['4', 0.4],
    ['5', 0.5],
    ['6', 0.6],
    ['7', 0.7],
    ['8', 0.8],
    ['9', 0.9],
  ])('%s sets %d on every selected layer in one step', (key, value) => {
    const target = editor();
    const ids = [rect(target, 0.33), rect(target, 0.44)];
    const other = rect(target, 0.55);
    select(target, ...ids);
    const start = depth(target);
    expect(press(target, key)).toEqual(consumed);
    expect(ids.map((id) => opacity(target, id))).toEqual([value, value]);
    expect(opacity(target, other)).toBe(0.55);
    expect(depth(target)).toBe(start + 1);
  });

  it('drops a variable bound to the opacity', () => {
    const { target, id } = one();
    const [half] = ok(target, { type: 'createVariable', name: 'V', kind: 'number', value: 0.5 });
    ok(target, { type: 'bindProperty', ids: [id], key: 'opacity', ref: { variable: half! } });
    press(target, '4');
    expect(opacity(target, id)).toBe(0.4);
    expect(doc(target).nodes[id]!.bindings).toBeUndefined();
  });

  it('refuses a malformed digit', () => {
    const target = editor();
    for (const args of [
      undefined,
      {},
      { digit: 10 },
      { digit: -1 },
      { digit: 1.5 },
      { digit: '1' },
    ]) {
      const binding = {
        chord: 'Q',
        action: 'opacityDigit',
        ...(args === undefined ? {} : { args }),
      };
      expect(target.execute({ type: 'setKeymap', bindings: [binding] })).toMatchObject({
        ok: false,
        code: 'editor.invalid-keymap',
        path: '/bindings/0/args',
      });
    }
  });

  it('gives way to a host binding, and a digit can be unbound', () => {
    const { target, id, before } = one(1, {
      keymap: [
        { chord: '5', action: 'setTool', args: { tool: 'frame' } },
        { chord: '6', action: null },
        { chord: 'Alt+7', action: 'opacityDigit', args: { digit: 7 } },
      ],
    });
    expect(press(target, '5')).toEqual(consumed);
    expect(target.getSnapshot().tool).toBe('frame');
    expect(press(target, '6')).toMatchObject({ consumed: false });
    expect(doc(target)).toBe(before);
    // Option+7 on a Mac types `¶`; the chord then matches by `code`, as for any action.
    for (const key of ['7', '¶']) {
      press(target, '9');
      press(target, key, undefined, { code: 'Digit7', modifiers: { ...none, alt: true } });
      expect(opacity(target, id)).toBe(0.7);
    }
  });

  it.each(['shift', 'ctrl', 'alt', 'meta'])('does not run with %s', (modifier) => {
    const { target, before } = one();
    const result = press(target, '5', undefined, { modifiers: { ...none, [modifier]: true } });
    expect(result).toMatchObject({ consumed: false });
    expect(doc(target)).toBe(before);
  });

  it('follows the typed character, except under an IME', () => {
    const { target, id, before } = one();
    // The French `é` key is `Digit2`; its neighbours type ASCII characters and do nothing either.
    expect(press(target, 'é', undefined, { code: 'Digit2' })).toMatchObject({ consumed: false });
    expect(press(target, '&', undefined, { code: 'Digit1', composing: true })).toMatchObject({
      consumed: false,
    });
    expect(doc(target)).toBe(before);
    press(target, 'Process', undefined, { code: 'Digit2' });
    expect(opacity(target, id)).toBe(0.2);
    // An Arabic layout's own digit.
    press(target, '٤', undefined, { code: 'Digit4' });
    expect(opacity(target, id)).toBe(0.4);
  });
});

describe('V73-A02 two digits', () => {
  it.each([
    ['45', 0.45, 1],
    ['05', 0.05, 1],
    ['00', 0, 1],
    ['10', 0.1, 1],
    ['07', 0.07, 1],
    ['456', 0.6, 2],
    ['4567', 0.67, 2],
    ['100', 1, 2],
  ])('%s gives %d in %d steps', (digits, value, steps) => {
    // From 33%, so that every first digit changes something.
    const { target, id, start } = one(0.33);
    type(target, digits);
    expect(opacity(target, id)).toBe(value);
    expect(depth(target)).toBe(start + steps);
  });

  it.each([
    [1000, 0.45, 1],
    [0, 0.45, 1],
    [1001, 0.5, 2],
    [-1, 0.5, 2],
  ])('a second digit %d ms later gives %d', (later, value, steps) => {
    const { target, id, start } = one();
    press(target, '4', 5000);
    press(target, '5', 5000 + later);
    expect(opacity(target, id)).toBe(value);
    expect(depth(target)).toBe(start + steps);
  });

  it('needs the time of both digits', () => {
    for (const [first, second] of [
      [undefined, undefined],
      [5000, undefined],
      [undefined, 5000],
    ]) {
      const { target, id } = one();
      press(target, '4', first);
      press(target, '5', second);
      expect(opacity(target, id)).toBe(0.5);
    }
  });

  it('ignores repeats between the digits', () => {
    const { target, id, start } = one();
    press(target, '4', 5000);
    expect(press(target, '4', 5500, { repeat: true })).toEqual(consumed);
    expect(opacity(target, id)).toBe(0.4);
    press(target, '5', 5900);
    expect(opacity(target, id)).toBe(0.45);
    expect(depth(target)).toBe(start + 1);
  });

  it('completes a first digit that changed nothing', () => {
    const { target, id, start } = one(0.4);
    press(target, '4', 5000);
    expect(depth(target)).toBe(start);
    press(target, '5', 5100);
    expect(opacity(target, id)).toBe(0.45);
    expect(depth(target)).toBe(start + 1);
  });

  it.each<[string, (target: Editor, id: string) => void]>([
    [
      'another selection and back',
      (target, id) => {
        select(target);
        select(target, id);
      },
    ],
    ['an edit', (target, id) => ok(target, { type: 'nudgeNodes', ids: [id], dx: 1, dy: 0 })],
    ['an undo', (target) => ok(target, { type: 'undo' })],
    [
      'an undo and its redo',
      (target) => {
        ok(target, { type: 'undo' });
        ok(target, { type: 'redo' });
      },
    ],
    ['a zoom key', (target) => press(target, '=')],
  ])('starts a new number after %s', (_, between) => {
    const { target, id } = one();
    press(target, '4', 5000);
    between(target, id);
    const at = depth(target);
    press(target, '5', 5100);
    expect(opacity(target, id)).toBe(0.5);
    expect(depth(target)).toBe(at + 1);
  });

  it('starts a new number when a listener of the first digit edits', () => {
    const { target, id, start } = one();
    let edited = false;
    target.subscribe((event) => {
      if (event.type !== 'document' || edited) return;
      edited = true;
      ok(target, { type: 'nudgeNodes', ids: [id], dx: 1, dy: 0 });
    });
    type(target, '45');
    expect(opacity(target, id)).toBe(0.5);
    expect(doc(target).nodes[id]!.frame.x).toBe(1);
    expect(depth(target)).toBe(start + 3);
  });
});

describe('V73-A03 one undo step', () => {
  it('undoes and redoes the whole number', () => {
    const { target, id, before } = one();
    type(target, '45');
    ok(target, { type: 'undo' });
    expect(doc(target)).toBe(before);
    ok(target, { type: 'redo' });
    expect(opacity(target, id)).toBe(0.45);
  });

  it('leaves no step when the number is the opacity from before', () => {
    const { target, before, start } = one(0.45);
    type(target, '45');
    expect(doc(target)).toBe(before);
    expect(target.getSnapshot().history).toEqual({ undoDepth: start, redoDepth: 0 });
  });

  it('draws a layer again that the second digit puts back', () => {
    const target = editor();
    const a = rect(target, 0.45);
    const b = rect(target);
    select(target, a, b);
    const before = doc(target);
    const events: EditorEvent[] = [];
    target.subscribe((event) => events.push(event));
    type(target, '45');
    expect([a, b].map((id) => opacity(target, id))).toEqual([0.45, 0.45]);
    expect(events.filter((event) => event.type === 'document')).toMatchObject([
      { cause: 'command', touched: [a, b] },
      { cause: 'command', touched: [a, b] },
    ]);
    ok(target, { type: 'undo' });
    expect(doc(target)).toBe(before);
  });

  it('keeps the first digit when the second fails, and starts anew', () => {
    let refuse = false;
    const extension: Extension = {
      id: 'ext',
      nodeTypes: [
        {
          customType: 'ext.shape',
          validate: () => !refuse,
          defaults: () => ({}),
          toScene: (_, frame) => ({
            verbs: ['move', 'line', 'line', 'close'],
            points: [0, 0, frame.width, 0, frame.width, frame.height],
            fillRule: 'nonzero',
          }),
        },
      ],
    };
    const target = editor({ extensions: [extension] });
    const [id] = ok(target, {
      type: 'createCustomNode',
      customType: 'ext.shape',
      frame: { x: 0, y: 0, width: 10, height: 10 },
    });
    select(target, id!);
    const start = depth(target);
    press(target, '4', 5000);
    refuse = true;
    expect(press(target, '5', 5100)).toMatchObject({ ok: false, consumed: true });
    expect(opacity(target, id!)).toBe(0.4);
    refuse = false;
    press(target, '6', 5200);
    expect(opacity(target, id!)).toBe(0.6);
    expect(depth(target)).toBe(start + 2);
  });
});

describe('V73-A04 selection and modes', () => {
  it('does nothing without a selection', () => {
    const { target, before } = one();
    select(target);
    expect(press(target, '5', 5000)).toEqual(consumed);
    expect(doc(target)).toBe(before);
  });

  it('types in text editing', () => {
    const target = editor();
    const [id] = ok(target, {
      type: 'createText',
      frame: { x: 0, y: 0, width: 40, height: 20 },
      runs: [{ text: 'ab', family: 'Test', size: 10, color: { r: 0, g: 0, b: 0, a: 1 } }],
    });
    select(target, id!);
    ok(target, { type: 'enterTextEdit', id: id! });
    expect(press(target, '5')).toMatchObject({ consumed: false, passThrough: true });
    expect(opacity(target, id!)).toBe(1);
  });

  it('sets the whole path in path editing and keeps the mode and the selected points', () => {
    const target = editor();
    const [id] = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 10, 0, 10, 10],
    });
    select(target, id!);
    ok(target, { type: 'enterPathEdit', id: id! });
    const anchors = [{ subpath: 0, anchor: 1 }];
    ok(target, { type: 'setPathSelection', anchors });
    type(target, '45');
    expect(opacity(target, id!)).toBe(0.45);
    expect(target.getSnapshot().pathEdit).toMatchObject({ id, anchors });
  });

  it('sets a locked layer, and an instance without touching its symbol', () => {
    const { target, id } = one();
    ok(target, { type: 'setLayerState', ids: [id], locked: true });
    press(target, '5');
    expect(opacity(target, id)).toBe(0.5);
    const [symbol] = ok(target, { type: 'createSymbol', ids: [rect(target)] });
    const [instance] = ok(target, { type: 'createInstance', symbol: symbol! });
    select(target, instance!);
    press(target, '5');
    expect(opacity(target, instance!)).toBe(0.5);
    expect(opacity(target, symbol!)).toBe(1);
  });
});

describe('V73-A05 the time of a key', () => {
  it.each([Number.NaN, Infinity, '5', null])('refuses %s', (time) => {
    const { target, before } = one();
    expect(press(target, '5', undefined, { time })).toEqual({
      ok: false,
      code: 'editor.invalid-command',
      path: '/event',
    });
    expect(doc(target)).toBe(before);
  });

  it('comes from the key event on the canvas', () => {
    const { target, id } = one();
    const input = new CanvasInput(
      target,
      () => 600,
      () => null,
      () => null,
    );
    const key = (digit: string, timeStamp: number) => {
      const event: KeyLike = {
        key: digit,
        code: `Digit${digit}`,
        repeat: false,
        isComposing: false,
        timeStamp,
        shiftKey: false,
        altKey: false,
        metaKey: false,
        ctrlKey: false,
        preventDefault: () => undefined,
      };
      input.keyDown(event);
    };
    key('4', 5000);
    key('5', 5400);
    expect(opacity(target, id)).toBe(0.45);
    key('4', 7000);
    key('5', 8400);
    expect(opacity(target, id)).toBe(0.5);
  });
});
