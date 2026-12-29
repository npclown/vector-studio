// V-150 contract (docs/plans/viz-v150-label-drag-contract.md), V150-A01 and A02: the number a drag of
// a field's name gives, and `EditorGesture.replace`.
import { createEditor, type Command, type Editor } from '@vector-studio/editor-core';
import { describe, expect, it } from 'vitest';
import {
  beginTravel,
  draggedNumber,
  moveTravel,
  travelFactor,
  type Travel,
} from '../../packages/ui/src/label-drag.js';
import {
  dragNumber,
  NUMBERS,
  ruleText,
  type NumberRule,
} from '../../packages/ui/src/number-input.js';

describe('V150-A01 the number of a drag', () => {
  it.each<[string, NumberRule, number, number, number]>([
    ['up', NUMBERS.any, 33.33, 5, 38.33],
    ['down', NUMBERS.any, 5, -10, -5],
    ['nowhere', NUMBERS.opacity, 150, 0, 150],
    ['to a maximum', NUMBERS.opacity, 95, 300, 100],
    ['to a minimum', NUMBERS.length, 4, -300, 0],
    ['to the last step above an exclusive minimum', NUMBERS.size, 100, -300, 1],
    ['to a fraction above it', NUMBERS.size, 10.5, -300, 0.5],
    ['nowhere from the last step above it', NUMBERS.size, 1, -5, 1],
    ['nowhere at an exclusive minimum', NUMBERS.size, 0, -5, 0],
    ['up from an exclusive minimum', NUMBERS.size, 0, 5, 5],
    ['nowhere against the drag above a maximum', NUMBERS.opacity, 150, 5, 150],
    ['back from above a maximum', NUMBERS.opacity, 150, -5, 100],
    ['nowhere against the drag below a minimum', NUMBERS.length, -20, -5, -20],
    ['back from below a minimum', NUMBERS.length, -20, 5, 0],
    ['without noise', NUMBERS.alpha, 0.1, 20, 0.3],
  ])('goes %s', (_, rule, start, steps, value) => {
    expect(dragNumber(start, steps, rule)).toBe(value);
  });

  it('gives the same past an exclusive limit in one far move and in many', () => {
    for (const start of [3, 7.3, 0.4]) {
      let last = start;
      for (let steps = 0; steps > -40; steps -= 1) last = dragNumber(start, steps, NUMBERS.size);
      expect(last).toBe(dragNumber(start, -5000, NUMBERS.size));
      expect(last).toBeGreaterThan(0);
      expect(last).toBeLessThanOrEqual(1);
    }
  });

  /** The number after the pointer went from 0 through `path`, with Shift where `true` follows. */
  const after = (rule: NumberRule, start: number, path: readonly [number, boolean?][]) => {
    let travel: Travel | null = null;
    for (const [x, shift = false] of path) {
      const factor = travelFactor(rule, shift);
      travel = travel === null ? beginTravel(0, x, factor) : moveTravel(travel, x, factor);
    }
    return travel === null ? null : draggedNumber(start, travel.sum, rule);
  };

  it('counts from 3 pixels on, on the side the drag began', () => {
    expect(after(NUMBERS.any, 10, [[3], [-3]])).toBeNull();
    expect(after(NUMBERS.any, 10, [[4]])).toBe(11);
    expect(after(NUMBERS.any, 10, [[-4]])).toBe(9);
    expect(after(NUMBERS.any, 10, [[23]])).toBe(30);
    expect(after(NUMBERS.any, 10, [[23], [500], [3]])).toBe(10);
    expect(after(NUMBERS.any, 10, [[23], [0]])).toBe(7);
    // Beyond a limit the way goes on counting.
    expect(after(NUMBERS.opacity, 95, [[203], [13]])).toBe(100);
    expect(after(NUMBERS.opacity, 95, [[203], [3]])).toBe(95);
  });

  it('gives whole steps for fractions of a pixel and for slow fields', () => {
    expect(after(NUMBERS.any, 10, [[4.7]])).toBe(11);
    expect(after(NUMBERS.any, 10, [[3.4], [3.9]])).toBe(10);
    expect(after(NUMBERS.gridCount, 6, [[6.9]])).toBe(6);
    expect(after(NUMBERS.gridCount, 6, [[7]])).toBe(7);
    expect(after(NUMBERS.gridCount, 6, [[4, true]])).toBe(8);
    expect(after({ ...NUMBERS.any, step: 0.1, dragPixels: 4 }, 1.2, [[4, true]])).toBe(1.4);
  });

  it('changes its speed with Shift and does not jump', () => {
    expect(after(NUMBERS.any, 0, [[13], [13, true]])).toBe(10);
    expect(after(NUMBERS.any, 0, [[13], [14, true]])).toBe(20);
    expect(after(NUMBERS.any, 0, [[13], [14, true], [15]])).toBe(21);
    expect(after({ ...NUMBERS.any, shiftSteps: 15 }, 0, [[4, true]])).toBe(15);
  });

  it('keeps the rule text that `data-number` carries', () => {
    expect(ruleText(NUMBERS.gridCount)).toBe('value 1 1 1000');
  });
});

describe('V150-A02 EditorGesture.replace', () => {
  const ok = (editor: Editor, command: Command) => {
    const result = editor.execute(command);
    expect(result, command.type).toMatchObject({ ok: true });
    return result.ok ? result.ids : [];
  };
  const setup = () => {
    const editor = createEditor();
    const ids = [0, 200].map(
      (x) =>
        ok(editor, { type: 'createRectangle', frame: { x, y: 0, width: 100, height: 50 } })[0]!,
    );
    const xs = () =>
      ids.map(
        (id) =>
          (editor.getSnapshot().document.nodes[id] as unknown as { frame: { x: number } }).frame.x,
      );
    const nudge = (dx: number) => ({ type: 'nudgeNodes', ids, dx, dy: 0 }) as const;
    return { editor, xs, nudge, steps: () => editor.getSnapshot().history.undoDepth };
  };

  it('applies relative commands to the document from before the gesture', () => {
    const { editor, xs, nudge, steps } = setup();
    const [before, start] = [steps(), editor.getSnapshot().document];
    const gesture = editor.beginGesture()!;
    expect(gesture.replace([nudge(10)]).ok).toBe(true);
    expect(gesture.replace([nudge(30)]).ok).toBe(true);
    expect(xs()).toEqual([30, 230]);
    expect(gesture.replace([nudge(1), nudge(2)]).ok).toBe(true);
    expect(xs()).toEqual([3, 203]);
    expect(gesture.replace([]).ok).toBe(true);
    expect(editor.getSnapshot().document).toBe(start);
    gesture.replace([nudge(5)]);
    gesture.commit();
    expect(xs()).toEqual([5, 205]);
    expect(steps()).toBe(before + 1);
  });

  it('keeps the live document when a command is refused', () => {
    const { editor, xs, nudge } = setup();
    const gesture = editor.beginGesture()!;
    gesture.replace([nudge(10)]);
    const refused = gesture.replace([
      nudge(20),
      { type: 'setNodeProps', id: 'nothing', props: { name: 'x' } },
    ]);
    expect(refused.ok).toBe(false);
    expect(xs()).toEqual([10, 210]);
    expect(gesture.active).toBe(true);
    gesture.cancel();
    expect(xs()).toEqual([0, 200]);
  });

  it('changes nothing once its gesture has ended, also while another runs', () => {
    const { editor, xs, nudge } = setup();
    const first = editor.beginGesture()!;
    first.replace([nudge(10)]);
    ok(editor, nudge(1));
    const answer = { ok: false, code: 'editor.invalid-command' };
    expect(first.replace([nudge(50)])).toMatchObject(answer);
    const second = editor.beginGesture()!;
    second.replace([nudge(3)]);
    expect(first.replace([])).toMatchObject(answer);
    expect(xs()).toEqual([4, 204]);
    second.cancel();
  });
});
