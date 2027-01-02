import type { DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createEditor,
  type Editor,
  type Modifiers,
  type PagePoint,
  type Platform,
} from '../../packages/editor-core/src/index.js';
import { ok, textOf } from '../support/v122-nested.js';
import { after, box, documentWith } from '../support/v129-documents.js';
import { drawn, expectNear, pagePoints, pathOf } from '../support/v177-paths.js';

// V-177 U2 (docs/plans/viz-v177-path-bend-cut-join-contract.md, section 6): the bend drag of the
// select tool in path edit mode (A07), through `input`.

const held = (...names: (keyof Modifiers)[]): Modifiers => ({
  shift: false,
  alt: false,
  meta: false,
  ctrl: false,
  ...Object.fromEntries(names.map((name) => [name, true])),
});
const none = held();
const ctrl = held('ctrl');
const at = (x: number, y: number): PagePoint => ({ x, y });
const ref = (subpath: number, anchor: number) => ({ subpath, anchor });

/** A cubic from (0, 0) to (400, 400), then the line down to (400, 0). */
const SHAPE = () => ({ a: drawn('M 0 0 C 0.3 0 0.7 1 1 1 L 1 0', box(0, 0, 400, 400)) });

/** An editor in path edit mode on `a`. */
function editing(document: DocumentV8 = documentWith(SHAPE()), platform: Platform = 'other') {
  let count = 0;
  const editor = createEditor({ document, ids: () => `n${++count}`, platform });
  ok(editor, { type: 'enterPathEdit', id: 'a' });
  return editor;
}
const pointer = (
  editor: Editor,
  kind: 'pointerdown' | 'pointermove' | 'pointerup',
  point: PagePoint,
  modifiers: Modifiers,
) => expect(editor.execute({ type: 'input', event: { kind, point, modifiers } }).ok).toBe(true);
const down = (editor: Editor, point: PagePoint, modifiers = ctrl) =>
  pointer(editor, 'pointerdown', point, modifiers);
const move = (editor: Editor, point: PagePoint, modifiers = ctrl) =>
  pointer(editor, 'pointermove', point, modifiers);
const up = (editor: Editor, point: PagePoint, modifiers = ctrl) =>
  pointer(editor, 'pointerup', point, modifiers);

const documentOf = (editor: Editor) => editor.query({ type: 'document' });
const selected = (editor: Editor) => editor.query({ type: 'pathEdit' })?.anchors;
const steps = (editor: Editor) => editor.getSnapshot().history.undoDepth;
const verbs = (editor: Editor) => pathOf(documentOf(editor), 'a').path.verbs.join(' ');

/** The point at `t` of the cubic whose start is stored point `first` of `a`, on the page. */
function curveAt(document: DocumentV8, first: number, t: number): PagePoint {
  const points = pagePoints(document, 'a').slice(first, first + 4);
  const weights = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
  const sum = (axis: 'x' | 'y') => points.reduce((all, p, i) => all + weights[i]! * p[axis], 0);
  return at(sum('x'), sum('y'));
}

describe('V177-A07 the bend drag', () => {
  it('moves the pressed place of a line with the pointer and keeps its ends, in one step', () => {
    const editor = editing();
    const before = textOf(editor);
    // t = 0.25 of the line from (400, 400) to (400, 0).
    down(editor, at(400, 300));
    expect(selected(editor)).toEqual([ref(0, 1), ref(0, 2)]);
    for (const [x, y] of [
      [430, 290],
      [470, 350],
      [350, 260],
    ] as const) {
      move(editor, at(x, y));
      expect(verbs(editor)).toBe('move cubic cubic');
      expectNear([curveAt(documentOf(editor), 3, 0.25)], [at(x, y)]);
      const points = pagePoints(documentOf(editor), 'a');
      // The cubic before it and both ends stay.
      expectNear(points.slice(0, 4), [at(0, 0), at(120, 0), at(280, 400), at(400, 400)]);
      expectNear(points.slice(-1), [at(400, 0)]);
      expect(selected(editor)).toEqual([ref(0, 1), ref(0, 2)]);
    }
    up(editor, at(440, 300));
    expectNear([curveAt(documentOf(editor), 3, 0.25)], [at(440, 300)]);
    expect(steps(editor)).toBe(1);
    expect(selected(editor)).toEqual([ref(0, 1), ref(0, 2)]);
    ok(editor, { type: 'undo' });
    expect(textOf(editor)).toBe(before);
  });

  it('bends a cubic, the implicit closing segment and a path in turned layers', () => {
    const curve = editing();
    // The middle of the cubic, t = 0.5.
    const middle = curveAt(documentOf(curve), 0, 0.5);
    down(curve, middle);
    move(curve, at(middle.x + 30, middle.y - 50));
    expect(selected(curve)).toEqual([ref(0, 0), ref(0, 1)]);
    expectNear([curveAt(documentOf(curve), 0, 0.5)], [at(middle.x + 30, middle.y - 50)]);

    const closing = editing(documentWith({ a: drawn('M 0 0 L 1 0 L 1 1 Z', box(0, 0, 400, 400)) }));
    down(closing, at(200, 200));
    expect(selected(closing)).toEqual([ref(0, 0), ref(0, 2)]);
    move(closing, at(180, 260));
    expect(verbs(closing)).toBe('move line line cubic close');
    expectNear([curveAt(documentOf(closing), 2, 0.5)], [at(180, 260)]);

    const turned = documentWith({
      g: {
        ...{ type: 'group', ...box(50, 50, 400, 400), rotation: 0.4 },
        children: { a: drawn('M 0 0 L 1 1', { ...box(0, 0, 400, 400), rotation: -0.9 }) },
      },
    });
    const nested = editing(turned);
    const [p, q] = pagePoints(turned, 'a') as [PagePoint, PagePoint];
    down(nested, at((p.x + q.x) / 2, (p.y + q.y) / 2));
    const to = at((p.x + q.x) / 2 - 70, (p.y + q.y) / 2 + 20);
    move(nested, to);
    expectNear([curveAt(documentOf(nested), 0, 0.5)], [to]);
  });

  it('is a plain segment press without the key and with Shift or Alt too', () => {
    for (const modifiers of [none, held('ctrl', 'shift'), held('ctrl', 'alt'), held('meta')]) {
      const editor = editing();
      down(editor, at(400, 300), modifiers);
      move(editor, at(430, 290), modifiers);
      up(editor, at(430, 290), modifiers);
      // Both ends moved, and the line is still one.
      expect(verbs(editor)).toBe('move cubic line');
      expectNear(pagePoints(documentOf(editor), 'a').slice(3), [at(430, 390), at(430, -10)]);
    }
  });

  it('is Meta on a Mac', () => {
    const editor = editing(undefined, 'mac');
    down(editor, at(400, 300), held('meta'));
    move(editor, at(430, 290), held('meta'));
    expect(verbs(editor)).toBe('move cubic cubic');
    const other = editing(undefined, 'mac');
    down(other, at(400, 300), ctrl);
    move(other, at(430, 290), ctrl);
    expect(verbs(other)).toBe('move cubic line');
  });

  it('goes on when the key is let go', () => {
    const editor = editing();
    down(editor, at(400, 300));
    move(editor, at(430, 290));
    editor.execute({ type: 'input', event: { kind: 'keyup', key: 'Control', modifiers: none } });
    expectNear([curveAt(documentOf(editor), 3, 0.25)], [at(430, 290)]);
    move(editor, at(470, 350), none);
    up(editor, at(470, 350), none);
    expectNear([curveAt(documentOf(editor), 3, 0.25)], [at(470, 350)]);
    expect(steps(editor)).toBe(1);
  });

  it('bends near an end as at a tenth of the segment', () => {
    for (const [y, t] of [
      [380, 0.1],
      [20, 0.9],
    ] as const) {
      const document = documentWith(SHAPE());
      const editor = editing(document);
      down(editor, at(400, y));
      move(editor, at(440, y));
      const bend = { type: 'bendPathSegment', id: 'a', subpath: 0, segment: 1, t } as const;
      expect(documentOf(editor)).toEqual(after(document, { ...bend, dx: 40, dy: 0 }));
      // The curve's point at `t`, not the one pressed, moved by the pointer's way.
      const place = 400 - 400 * t;
      expectNear([curveAt(documentOf(editor), 3, t)], [at(440, place)]);
    }
  });

  it('records nothing for a click and for a way out and back, and leaves the two ends', () => {
    for (const way of [[], [at(430, 290), at(400, 300)]]) {
      const editor = editing();
      const before = documentOf(editor);
      ok(editor, { type: 'setPathSelection', anchors: [ref(0, 0), ref(0, 1), ref(0, 2)] });
      down(editor, at(400, 300));
      // Unlike a plain press, which keeps a larger selection that holds both ends.
      expect(selected(editor)).toEqual([ref(0, 1), ref(0, 2)]);
      for (const point of way) move(editor, point);
      up(editor, at(400, 300));
      expect(documentOf(editor)).toBe(before);
      expect(steps(editor)).toBe(0);
      expect(selected(editor)).toEqual([ref(0, 1), ref(0, 2)]);
    }
  });

  it('is undone by Escape and by a cancelled pointer, as a lost focus sends', () => {
    for (const event of [
      { kind: 'keydown', key: 'Escape', modifiers: none },
      { kind: 'pointercancel', modifiers: none },
    ] as const) {
      const editor = editing();
      const before = documentOf(editor);
      down(editor, at(400, 300));
      move(editor, at(430, 290));
      expect(documentOf(editor)).not.toBe(before);
      editor.execute({ type: 'input', event });
      expect(documentOf(editor)).toBe(before);
      expect(steps(editor)).toBe(0);
      expect(selected(editor)).toEqual([ref(0, 1), ref(0, 2)]);
      // The press has ended: the next move changes nothing.
      move(editor, at(470, 350));
      expect(documentOf(editor)).toBe(before);
    }
  });

  it('changes nothing for an anchor, a handle and empty canvas; nothing snaps', () => {
    // A layer whose left edge, at 433, is near the anchor's way.
    const document = documentWith({ ...SHAPE(), r: box(433, 600, 50, 50) });
    const snapping = editing(document);
    down(snapping, at(400, 0), none);
    move(snapping, at(430, 30), none);
    expect(snapping.query({ type: 'snap' })).not.toBeNull();
    const anchor = editing(document);
    down(anchor, at(400, 0));
    move(anchor, at(430, 30));
    expect(anchor.query({ type: 'snap' })).toBeNull();
    up(anchor, at(430, 30));
    expect(verbs(anchor)).toBe('move cubic line');
    expectNear(pagePoints(documentOf(anchor), 'a').slice(-1), [at(430, 30)]);

    const bend = editing(document);
    down(bend, at(400, 300));
    move(bend, at(430, 300));
    move(bend, at(430, 300), none);
    expect(bend.query({ type: 'snap' })).toBeNull();
    expectNear([curveAt(documentOf(bend), 3, 0.25)], [at(430, 300)]);

    const handle = editing(document);
    ok(handle, { type: 'setPathSelection', anchors: [ref(0, 0)] });
    down(handle, at(120, 0));
    move(handle, at(120, 50));
    up(handle, at(120, 50));
    expectNear(pagePoints(documentOf(handle), 'a').slice(1, 2), [at(120, 50)]);
    expect(selected(handle)).toEqual([ref(0, 0)]);

    const empty = editing(document);
    down(empty, at(-50, -50));
    move(empty, at(50, 50));
    up(empty, at(50, 50));
    expect(selected(empty)).toEqual([ref(0, 0)]);
    expect(steps(empty)).toBe(0);
  });
});
