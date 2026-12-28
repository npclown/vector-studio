import { describe, expect, it } from 'vitest';
import { canDistribute } from '../../packages/editor-core/src/arrange.js';
import type { Editor, TextNodeV8 } from '../../packages/editor-core/src/index.js';
import { alignEnabled } from '../../packages/ui/src/align-model.js';
import {
  at,
  depths,
  documentIn,
  drag,
  editorOf,
  eventsOf,
  noop,
  press,
  select,
  selection,
  send,
} from '../support/v145-input.js';
import {
  autoLayout,
  box,
  frame,
  frameIn,
  nodeIn,
  ok,
  rect,
  text,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-145 contract (docs/plans/viz-v145-component-words-keys-contract.md), V145-A02 and A03.

const ROW: readonly Loose[] = [
  rect('a', 'p1', box(0, 0, 10, 10)),
  rect('b', 'p1', box(20, 5, 10, 10)),
  rect('c', 'p1', box(80, 80, 10, 10)),
];
const K = { key: 'k', code: 'KeyK' };

describe('V145-A02 create component (K1)', () => {
  it('makes a component of the selection and selects it, in one step', () => {
    const target = editorOf(ROW);
    select(target, 'a', 'b');
    expect(press(target, K, 'ctrl', 'alt')).toEqual({ ok: true, ids: ['n1'], consumed: true });
    expect(selection(target)).toEqual(['n1']);
    expect(nodeIn(target, 'n1')).toMatchObject({ type: 'symbol', name: 'Component' });
    expect(depths(target)).toEqual([1, 0]);
  });

  it('acts once for a held key, by its key under an input method, and with Meta on a Mac', () => {
    const target = editorOf(ROW);
    select(target, 'a');
    expect(press(target, { ...K, repeat: true }, 'ctrl', 'alt')).toEqual(noop);
    expect(depths(target)).toEqual([0, 0]);
    press(target, { key: 'ㅏ', code: 'KeyK' }, 'ctrl', 'alt');
    expect(nodeIn(target, selection(target)[0]!).type).toBe('symbol');
    const mac = editorOf(ROW, 'mac');
    select(mac, 'a');
    press(mac, K, 'meta', 'alt');
    expect(nodeIn(mac, selection(mac)[0]!).type).toBe('symbol');
  });

  it('does nothing without a selection and while points are edited', () => {
    const target = editorOf(ROW);
    expect(press(target, K, 'ctrl', 'alt')).toEqual(noop);
    ok(target, { type: 'enterPathEdit', id: 'a' });
    expect(press(target, K, 'ctrl', 'alt')).toEqual(noop);
    expect(target.getSnapshot().pathEdit?.id).toBe('a');
  });
});

describe('V145-A02 distribute (K2)', () => {
  it.each([
    ['H', 'KeyH', 'x', 40],
    ['V', 'KeyV', 'y', 40],
  ] as const)('Alt+Shift+%s spaces three layers', (key, code, axis, value) => {
    for (const event of [
      { key, code },
      { key: 'ㅗ', code },
    ]) {
      const target = editorOf(ROW);
      select(target, 'a', 'b', 'c');
      expect(press(target, event, 'alt', 'shift')).toMatchObject({ ok: true, consumed: true });
      expect(frameIn(target, 'b')[axis]).toBe(value);
      expect(depths(target)).toEqual([1, 0]);
    }
  });

  it("follows the property panel's rule", () => {
    const target = editorOf([
      ...ROW,
      frame('f', 'p1', box(200, 0, 300, 100), ['x', 'y', 'z'], { autoLayout: autoLayout() }),
      rect('x', 'f', box(0, 0, 10, 10)),
      rect('y', 'f', box(10, 0, 10, 10)),
      rect('z', 'f', box(20, 0, 10, 10)),
    ]);
    const document = documentIn(target);
    for (const ids of [
      [],
      ['a'],
      ['a', 'b'],
      ['a', 'b', 'c'],
      ['x', 'y', 'z'],
      ['a', 'b', 'x'],
      ['f', 'x', 'a'],
      ['f', 'a', 'b'],
    ]) {
      const allowed = alignEnabled(document, ids).distribute;
      expect(canDistribute(document, ids), ids.join()).toBe(allowed);
      if (allowed) continue;
      select(target, ...ids);
      expect(press(target, { key: 'H', code: 'KeyH' }, 'alt', 'shift'), ids.join()).toEqual(noop);
      expect(documentIn(target)).toBe(document);
    }
  });
});

const LARGER = { key: '>', code: 'Period' };
const SMALLER = { key: '<', code: 'Comma' };
const sizes = (target: Editor, id: string) =>
  (nodeIn(target, id) as unknown as TextNodeV8).runs.map((run) => [run.text, run.size]);
const run = (value: string, size: number) => ({
  text: value,
  family: 'Inter',
  size,
  color: { r: 0, g: 0, b: 0, a: 1 },
});
const words = (id: string, x: number, ...runs: ReturnType<typeof run>[]) =>
  text(id, 'p1', box(x, 0, 100, 20), 'unused', { runs });

describe('V145-A02 text size (K3)', () => {
  it('steps every run of the selected, unlocked texts in one step', () => {
    const target = editorOf([
      words('t', 0, run('ab', 20), run('cd', 30.5)),
      words('u', 200, run('x', 12)),
      { ...words('l', 400, run('y', 12)), locked: true },
      ROW[1]!,
    ]);
    select(target, 't', 'u', 'l', 'b');
    press(target, LARGER, 'ctrl', 'shift');
    const larger = {
      t: [
        ['ab', 21],
        ['cd', 31.5],
      ],
      u: [['x', 13]],
      l: [['y', 12]],
    };
    for (const [id, runs] of Object.entries(larger)) expect(sizes(target, id)).toEqual(runs);
    expect(depths(target)).toEqual([1, 0]);
    press(target, { ...SMALLER, repeat: true }, 'ctrl', 'shift');
    expect(sizes(target, 't')).toEqual([
      ['ab', 20],
      ['cd', 30.5],
    ]);
    expect(depths(target)).toEqual([2, 0]);
    press(target, { key: 'Process', code: 'Period' }, 'ctrl', 'shift');
    expect(sizes(target, 'u')).toEqual([['x', 13]]);
    press(target, { key: 'Process', code: 'Comma' }, 'ctrl', 'shift');
    expect(sizes(target, 'u')).toEqual([['x', 12]]);
  });

  it('stays between 1 and 4,096', () => {
    const target = editorOf([
      words('t', 0, run('a', 1.5), run('b', 1), run('c', 0.5), run('d', 4095.5), run('e', 4096)),
    ]);
    select(target, 't');
    press(target, SMALLER, 'ctrl', 'shift');
    // The runs of 1.5 and 1 have one size now, so they are one run.
    expect(sizes(target, 't')).toEqual([
      ['ab', 1],
      ['c', 0.5],
      ['d', 4094.5],
      ['e', 4095],
    ]);
    ok(target, { type: 'undo' });
    press(target, LARGER, 'ctrl', 'shift');
    expect(sizes(target, 't')).toEqual([
      ['a', 2.5],
      ['b', 2],
      ['c', 1.5],
      ['de', 4096],
    ]);
    const top = editorOf([words('t', 0, run('a', 4096))]);
    select(top, 't');
    expect(press(top, LARGER, 'ctrl', 'shift')).toEqual(noop);
    expect(depths(top)).toEqual([0, 0]);
  });

  it('takes the range in text edit mode, or the whole text with a caret; the mode stays', () => {
    const target = editorOf([words('t', 0, run('ab', 20), run('cd', 30))]);
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 1, focus: 3 });
    press(target, LARGER, 'ctrl', 'shift');
    expect(sizes(target, 't')).toEqual([
      ['a', 20],
      ['b', 21],
      ['c', 31],
      ['d', 30],
    ]);
    expect(target.getSnapshot().textEdit).toMatchObject({ id: 't', anchor: 1, focus: 3 });
    ok(target, { type: 'undo' });
    expect(sizes(target, 't')).toEqual([
      ['ab', 20],
      ['cd', 30],
    ]);
    expect(target.getSnapshot().textEdit).toMatchObject({ id: 't', anchor: 1, focus: 3 });
    ok(target, { type: 'setTextSelection', anchor: 2, focus: 2 });
    press(target, SMALLER, 'ctrl', 'shift');
    expect(sizes(target, 't')).toEqual([
      ['ab', 19],
      ['cd', 29],
    ]);
    expect(target.getSnapshot().textEdit).toMatchObject({ id: 't', anchor: 2, focus: 2 });
    expect(depths(target)).toEqual([1, 0]);
    ok(target, { type: 'undo' });
    expect(target.getSnapshot().textEdit).toMatchObject({ id: 't', anchor: 2, focus: 2 });
  });

  it('sets the starting size of a text not yet typed', () => {
    const target = editorOf([]);
    ok(target, { type: 'setTool', tool: 'text' });
    send(target, 'pointerdown', at(50, 50));
    send(target, 'pointerup', at(50, 50));
    const before = target.getSnapshot().textEdit!.pending!.style.size;
    expect(press(target, LARGER, 'ctrl', 'shift')).toEqual(noop);
    expect(target.getSnapshot().textEdit!.pending!.style.size).toBe(before + 1);
    expect(depths(target)).toEqual([0, 0]);
  });

  it('does nothing without a text', () => {
    const target = editorOf(ROW);
    expect(press(target, LARGER, 'ctrl', 'shift')).toEqual(noop);
    select(target, 'a');
    expect(press(target, SMALLER, 'ctrl', 'shift')).toEqual(noop);
    expect(depths(target)).toEqual([0, 0]);
  });
});

describe('V145-A03 the hand tool (T1)', () => {
  const camera = (target: Editor) => target.getSnapshot().viewport.position;

  it('pans with a drag as Space does, and selects and changes nothing', () => {
    const byHand = editorOf(ROW);
    const bySpace = editorOf(ROW);
    for (const target of [byHand, bySpace]) select(target, 'c');
    expect(press(byHand, { key: 'h', code: 'KeyH' })).toEqual(noop);
    expect(byHand.getSnapshot().tool).toBe('hand');
    press(bySpace, { key: ' ', code: 'Space' });
    const document = documentIn(byHand);
    const seen = eventsOf(byHand, () => drag(byHand, at(5, 5), at(35, 45)));
    drag(bySpace, at(5, 5), at(35, 45));
    expect(camera(byHand)).toEqual(camera(bySpace));
    // The move and the release each bring the grabbed point under a pointer 30, 40 further on.
    expect(camera(byHand)).toEqual({ x: -60, y: -80 });
    expect(new Set(seen)).toEqual(new Set(['viewport']));
    send(byHand, 'doubleclick', at(5, 5));
    expect(documentIn(byHand)).toBe(document);
    expect(selection(byHand)).toEqual(['c']);
    expect(byHand.getSnapshot().tool).toBe('hand');
  });

  it('ends a pan with a cancelled pointer, and ignores a move without a press', () => {
    const target = editorOf(ROW);
    ok(target, { type: 'setTool', tool: 'hand' });
    send(target, 'pointerdown', at(0, 0));
    send(target, 'pointercancel', at(0, 0));
    send(target, 'pointermove', at(50, 50));
    expect(camera(target)).toEqual({ x: 0, y: 0 });
  });

  it('keeps the other keys, and ends an edit mode when picked', () => {
    const target = editorOf(ROW);
    ok(target, { type: 'enterPathEdit', id: 'a' });
    press(target, { key: 'h', code: 'KeyH' });
    expect(target.getSnapshot()).toMatchObject({ tool: 'hand', pathEdit: null });
    expect(nodeIn(target, 'a').type).toBe('rectangle');
    press(target, { key: 'ArrowRight' });
    expect(frameIn(target, 'a').x).toBe(1);
    press(target, { key: 'Escape' });
    expect(target.getSnapshot()).toMatchObject({ tool: 'hand', selection: [] });
    press(target, { key: 'v', code: 'KeyV' });
    expect(target.getSnapshot().tool).toBe('select');
  });
});
