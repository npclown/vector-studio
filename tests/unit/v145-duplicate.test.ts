import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { documentTree, spaceOf } from '../../packages/editor-core/src/tree.js';
import { apply } from '../../packages/editor-core/src/geometry.js';
import { contextMenuItems } from '../../packages/ui/src/context-menu-model.js';
import {
  at,
  depths,
  documentIn,
  drag,
  editorOf,
  mods,
  press,
  select,
  selection,
  send,
} from '../support/v145-input.js';
import { autoLayout, box, frame, frameIn, ok, rect } from '../support/v78-layout-documents.js';

// V-145 contract (docs/plans/viz-v145-component-words-keys-contract.md), V145-A04.

const A = rect('a', 'p1', box(0, 0, 10, 10));
const B = rect('b', 'p1', box(20, 0, 10, 10));
const again = (target: Editor): string => {
  press(target, { key: 'd', code: 'KeyD' }, 'ctrl');
  return selection(target)[0]!;
};
const nudge = (target: Editor, dx: number, dy: number) =>
  ok(target, { type: 'nudgeNodes', ids: selection(target), dx, dy });
const place = (target: Editor, id: string) => {
  const { x, y } = frameIn(target, id);
  return [x, y];
};
/** The page position of a layer's frame corner. */
const onPage = (target: Editor, id: string) => {
  const document = documentIn(target);
  const node = document.nodes[id]!;
  return apply(spaceOf(documentTree(document), node.parent).matrix, node.frame.x, node.frame.y);
};

describe('V145-A04 repeat the copy', () => {
  it('makes a row: copy, move, copy, copy', () => {
    const target = editorOf([A]);
    select(target, 'a');
    expect(place(target, again(target))).toEqual([0, 0]);
    nudge(target, 30, 5);
    expect(place(target, again(target))).toEqual([60, 10]);
    expect(place(target, again(target))).toEqual([90, 15]);
    expect(depths(target)).toEqual([4, 0]);
    // A copy that was moved again repeats the new distance.
    nudge(target, 0, 100);
    expect(place(target, again(target))).toEqual([120, 220]);
  });

  it('goes on from an Alt-drag', () => {
    const target = editorOf([A]);
    select(target, 'a');
    drag(target, at(5, 5), at(45, 25), mods('alt'));
    expect(place(target, selection(target)[0]!)).toEqual([40, 20]);
    expect(place(target, again(target))).toEqual([80, 40]);
  });

  it('copies in place after a cancelled Alt-drag', () => {
    const target = editorOf([A]);
    select(target, 'a');
    send(target, 'pointerdown', at(5, 5), mods('alt'));
    send(target, 'pointermove', at(45, 25), mods('alt'));
    send(target, 'pointercancel', at(45, 25), mods('alt'));
    expect(selection(target)).toEqual(['a']);
    expect(place(target, again(target))).toEqual([0, 0]);
  });

  it('moves several layers together, or none when they moved apart', () => {
    const target = editorOf([A, B]);
    select(target, 'a', 'b');
    again(target);
    nudge(target, 0, 30);
    again(target);
    expect(selection(target).map((id) => place(target, id))).toEqual([
      [0, 60],
      [20, 60],
    ]);
    ok(target, {
      type: 'setFrames',
      frames: [{ id: selection(target)[0]!, frame: box(1, 60, 10, 10) }],
    });
    again(target);
    expect(selection(target).map((id) => place(target, id))).toEqual([
      [1, 60],
      [20, 60],
    ]);
  });

  it('measures on the page, inside a turned frame and into another one', () => {
    const inside = (id: string, x: number, rotation: number, children: string[]) =>
      frame(id, 'p1', box(x, 0, 200, 200), children, { rotation });
    const target = editorOf([
      A,
      inside('f', 100, 0.5, ['in']),
      rect('in', 'f', box(20, 20, 10, 10)),
      inside('g', 400, 0, []),
      inside('h', 700, Math.PI / 2, []),
    ]);
    select(target, 'in');
    const from = onPage(target, 'in');
    again(target);
    nudge(target, 30, 0);
    const third = onPage(target, again(target));
    expect(third.x - from.x).toBeCloseTo(60, 9);
    expect(third.y - from.y).toBeCloseTo(0, 9);
    // Dropped into a frame of the same turn: the distance is that on the page.
    select(target, 'a');
    let copy = again(target);
    nudge(target, 420, 30);
    ok(target, { type: 'moveNodes', ids: [copy], parent: 'g', index: 0 });
    select(target, 'a');
    copy = again(target);
    ok(target, { type: 'moveNodes', ids: [copy], parent: 'g', index: 0 });
    nudge(target, 420, 30);
    expect(place(target, copy)).toEqual([20, 30]);
    expect(place(target, again(target))).toEqual([440, 60]);
    // Into a turned frame: in place.
    select(target, 'a');
    copy = again(target);
    ok(target, { type: 'moveNodes', ids: [copy], parent: 'h', index: 0 });
    nudge(target, 0, 50);
    const there = place(target, copy);
    expect(place(target, again(target))).toEqual(there);
  });

  it('remembers a copy that a host moves before it selects it', () => {
    const target = editorOf([A, B]);
    select(target, 'a');
    const [copy] = ok(target, { type: 'duplicateNodes', ids: ['a'] });
    ok(target, { type: 'nudgeNodes', ids: [copy!], dx: 30, dy: 0 });
    select(target, copy!);
    expect(place(target, again(target))).toEqual([60, 0]);
  });

  it('forgets after another selection, a load and an undone copy', () => {
    const other = (target: Editor, act: (copy: string) => void) => {
      select(target, 'a');
      const copy = again(target);
      nudge(target, 30, 0);
      act(copy);
      return place(target, again(target));
    };
    const target = editorOf([A, B]);
    expect(
      other(target, (copy) => {
        select(target, 'b');
        select(target, copy);
      }),
    ).toEqual([30, 0]);
    const loaded = editorOf([A, B]);
    expect(
      other(loaded, (copy) => {
        ok(loaded, { type: 'loadDocument', document: documentIn(loaded) });
        select(loaded, copy);
      }),
    ).toEqual([30, 0]);
    const undone = editorOf([A, B]);
    expect(
      other(undone, (copy) => {
        ok(undone, { type: 'undo' });
        ok(undone, { type: 'undo' });
        ok(undone, { type: 'redo' });
        ok(undone, { type: 'redo' });
        select(undone, copy);
      }),
    ).toEqual([30, 0]);
    // The original gone: in place.
    const gone = editorOf([A, B]);
    expect(other(gone, () => ok(gone, { type: 'deleteNodes', ids: ['a'] }))).toEqual([30, 0]);
  });

  it('leaves layers that auto layout places, and an offset of its own, as they were', () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 300, 50), ['x'], { autoLayout: autoLayout({ gap: 5 }) }),
      rect('x', 'f', box(0, 0, 10, 10)),
    ]);
    select(target, 'x');
    again(target);
    expect(place(target, again(target))).toEqual([30, 0]);
    const own = editorOf([A]);
    ok(own, {
      type: 'setKeymap',
      bindings: [{ chord: 'Mod+D', action: 'duplicate', args: { offset: { x: 7, y: 0 } } }],
    });
    select(own, 'a');
    again(own);
    nudge(own, 100, 0);
    expect(place(own, again(own))).toEqual([114, 0]);
  });

  it("repeats from the menu's Duplicate; the command itself copies in place", () => {
    const target = editorOf([A]);
    select(target, 'a');
    again(target);
    nudge(target, 30, 0);
    const item = contextMenuItems({ snapshot: target.getSnapshot(), point: at(0, 0) })
      .flat()
      .find(({ testId }) => testId === 'context-duplicate')!;
    item.run!((command) => target.execute(command));
    const [copy] = selection(target);
    expect(place(target, copy!)).toEqual([60, 0]);
    const [plain] = ok(target, { type: 'duplicateNodes', ids: [copy!] });
    expect(place(target, plain!)).toEqual([60, 0]);
  });
});
