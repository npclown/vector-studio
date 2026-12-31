import { describe, expect, it } from 'vitest';
import {
  boundsOf,
  hitsAt,
  marqueeHits,
  selectionTarget,
} from '../../packages/editor-core/src/hit-test.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { documentTree, scopeAbove } from '../../packages/editor-core/src/tree.js';
import { documentOf, nodeOf, ok } from '../support/v122-nested.js';
import { box } from '../support/v129-documents.js';
import { at, drag, press, select, selection, send } from '../support/v145-input.js';
import { documentWith, frame, rect } from '../support/v153-colours.js';
import { customOf, placesDocument, section, studioEditor } from '../support/v174-sections.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), unit U1: what a press and a marquee
// select in a document with sections (A04, A05), and that a section is no scope (E1).

const PAGE = 'page-1';
/** The points of A04, each with the innermost hit and the selection target there. */
const POINTS: readonly (readonly [string, number, number, string | null, string | null])[] = [
  ['the rectangle in the frame', 350, 250, 'inside', 'inside'],
  ['the background of the frame', 430, 310, 'card', 'card'],
  ['the ellipse in the box', 690, 330, 'dot', 'dot'],
  ['the ellipse outside the box', 725, 330, 'dot', 'dot'],
  ['the background of the inner section', 640, 460, 'inner', 'inner'],
  ['the frame of the inner section', 530, 380, 'leaf', 'leaf'],
  ['the background of the outer section', 310, 490, 'outer', 'outer'],
  ['the border of the outer section, outside its box', 299, 400, 'outer', 'outer'],
  ['the page beside it', 290, 400, null, null],
  ['the layer on the page', 25, 25, 'free', 'free'],
];

const ready = (more?: Parameters<typeof placesDocument>[0]): Editor => {
  const editor = studioEditor(placesDocument(more));
  ok(editor, { type: 'setViewportSize', width: 1200, height: 800 });
  ok(editor, { type: 'setSnapping', enabled: false });
  return editor;
};
const click = (editor: Editor, x: number, y: number) => {
  send(editor, 'pointerdown', at(x, y));
  send(editor, 'pointerup', at(x, y));
};

describe('V174-A04 hits and targets (D3, E1, T1)', () => {
  const document = placesDocument();

  it.each(POINTS)('%s', (_name, x, y, hit, target) => {
    const [first = null] = hitsAt(document, PAGE, { x, y }, 1, customOf);
    expect(first).toBe(hit);
    expect(first === null ? null : selectionTarget(document, first)).toBe(target);
    const editor = ready();
    click(editor, x, y);
    expect(selection(editor)).toEqual(target === null ? [] : [target]);
    expect(editor.query({ type: 'scope' })).toBeNull();
  });

  it('the background shows only with a fill', () => {
    const open = placesDocument({ inner: { fills: [] } });
    expect(hitsAt(open, PAGE, { x: 640, y: 460 }, 1, customOf)[0]).toBe('outer');
  });

  it('a locked or hidden section hides its subtree from hits', () => {
    for (const state of [{ locked: true }, { visible: false }]) {
      const inner = placesDocument({ inner: state });
      expect(hitsAt(inner, PAGE, { x: 530, y: 380 }, 1, customOf)).toEqual(['outer']);
      const outer = placesDocument({ outer: state });
      for (const [, x, y] of POINTS.slice(0, 8)) {
        expect(hitsAt(outer, PAGE, { x, y }, 1, customOf)).toEqual([]);
      }
    }
  });

  it('a layer deeper in a frame has its target in that frame', () => {
    const held = { up: frame({ low: rect() }, box(0, 0, 60, 60)) };
    const deep = documentWith({ a: section({ b: section({ card: frame(held) }) }) });
    expect(selectionTarget(deep, 'low')).toBe('up');
    expect(selectionTarget(deep, 'low', 'up')).toBe('low');
    expect(selectionTarget(deep, 'up')).toBe('up');
    expect(selectionTarget(deep, 'card')).toBe('card');
    expect(selectionTarget(deep, 'b')).toBe('b');
  });

  it('scopeAbove answers no section and no top frame', () => {
    const held = { up: frame({ low: rect() }, box(0, 0, 60, 60)) };
    const deep = documentWith({ a: section({ b: section({ card: frame(held), one: rect() }) }) });
    const tree = documentTree(deep);
    const answers = ['low', 'up', 'card', 'one', 'b', 'a'].map((id) => scopeAbove(tree, id));
    expect(answers).toEqual(['up', null, null, null, null, null]);
  });

  it('setScope refuses a section as it refuses a leaf', () => {
    const editor = ready();
    for (const id of ['outer', 'inner', 'dot']) {
      expect(editor.execute({ type: 'setScope', id })).toMatchObject({
        ok: false,
        code: 'editor.invalid-scope',
      });
    }
    expect(editor.query({ type: 'scope' })).toBeNull();
    ok(editor, { type: 'setScope', id: 'card' });
    expect(editor.query({ type: 'scope' })).toBe('card');
  });
});

describe('V174-E1 keys and gestures around a section', () => {
  it('Enter selects the children that show and are not locked, and sets no scope', () => {
    const editor = ready({ dot: { locked: true } });
    select(editor, 'outer');
    press(editor, { key: 'Enter' });
    expect(selection(editor)).toEqual(['card', 'inner']);
    expect(editor.query({ type: 'scope' })).toBeNull();
  });

  it('the parent of a child of a section is the section', () => {
    const editor = ready();
    const steps = ['leaf', 'inner', 'outer', 'outer'];
    select(editor, steps[0]!);
    for (const next of steps.slice(1)) {
      press(editor, { key: 'Enter', code: 'Enter' }, 'shift');
      expect(selection(editor)).toEqual([next]);
      expect(editor.query({ type: 'scope' })).toBeNull();
    }
  });

  it('"Select all" selects the children of the page', () => {
    const editor = ready();
    press(editor, { key: 'a', code: 'KeyA' }, 'ctrl');
    expect(selection(editor)).toEqual(['free', 'outer']);
  });

  it('a double click on its background leaves it selected and sets no scope', () => {
    const editor = ready();
    click(editor, 640, 460);
    click(editor, 640, 460);
    send(editor, 'doubleclick', at(640, 460));
    expect(selection(editor)).toEqual(['inner']);
    expect(editor.query({ type: 'scope' })).toBeNull();
  });

  it('a press on a layer in a selected section drags that layer alone', () => {
    const editor = ready();
    select(editor, 'outer');
    drag(editor, at(725, 330), at(735, 350));
    expect(selection(editor)).toEqual(['dot']);
    expect(nodeOf(editor, 'outer').frame).toMatchObject(box(300, 200, 400, 300).frame);
    expect(boundsOf(documentOf(editor), ['dot'])).toEqual(box(690, 320, 60, 60).frame);
  });

  it('a drag of its background moves it with its content', () => {
    const editor = ready();
    drag(editor, at(310, 490), at(330, 495));
    expect(nodeOf(editor, 'outer').frame).toMatchObject({ x: 320, y: 205 });
    for (const id of ['card', 'dot', 'inner', 'leaf']) {
      expect(nodeOf(editor, id)).toEqual(placesDocument().nodes[id]);
    }
  });

  it('a removed set leaves the scope at the page, not at the section', () => {
    const variants = { a: { type: 'symbol', children: {} }, b: { type: 'symbol', children: {} } };
    const editor = studioEditor(
      documentWith({ area: section({ ...variants }, box(0, 0, 300, 300)) }),
    );
    const [set] = ok(editor, { type: 'combineAsVariants', ids: ['a', 'b'] });
    ok(editor, { type: 'setScope', id: set! });
    const result = editor.execute({ type: 'ungroupNodes', id: set! });
    if (!result.ok) ok(editor, { type: 'deleteNodes', ids: [set!] });
    expect(editor.query({ type: 'scope' })).toBeNull();
  });
});

describe('V174-A05 the marquee (E3)', () => {
  const RECTS: readonly (readonly [string, readonly [number, number, number, number], string[]])[] =
    [
      ['contains the section', [290, 190, 460, 320], ['outer']],
      ['contains exactly its box', [300, 200, 400, 300], ['outer']],
      ['contains the frame', [310, 210, 140, 120], ['card']],
      ['touches the frame', [310, 210, 100, 120], []],
      ['touches the ellipse in the box', [670, 310, 15, 15], ['dot']],
      ['touches the ellipse outside the box', [730, 310, 40, 15], ['dot']],
      ['contains the inner section', [490, 340, 170, 140], ['inner']],
      ['contains the frame in the inner section', [505, 355, 60, 60], ['leaf']],
      ['touches only backgrounds', [600, 440, 20, 20], []],
      ['takes several', [310, 210, 440, 280], ['card', 'dot', 'inner']],
      ['reaches from the page', [0, 0, 450, 330], ['free', 'card']],
    ];
  const around = ([x, y, width, height]: readonly number[]) =>
    ({ x, y, width, height }) as { x: number; y: number; width: number; height: number };

  it.each(RECTS)('%s', (_name, area, wanted) => {
    expect(marqueeHits(placesDocument(), PAGE, around(area))).toEqual(wanted);
  });

  it('takes nothing of a locked or hidden section', () => {
    for (const state of [{ locked: true }, { visible: false }]) {
      const document = placesDocument({ outer: state });
      for (const [, area] of RECTS.slice(0, 10)) {
        expect(marqueeHits(document, PAGE, around(area))).toEqual([]);
      }
      const inner = placesDocument({ inner: state });
      expect(marqueeHits(inner, PAGE, around([490, 340, 170, 140]))).toEqual([]);
    }
  });

  it('with a scope takes its children as today', () => {
    const area = around([325, 225, 10, 10]);
    expect(marqueeHits(placesDocument(), PAGE, area, 'card')).toEqual(['inside']);
  });

  it('by the pointer, from the page', () => {
    const editor = ready();
    drag(editor, at(780, 300), at(735, 340));
    expect(selection(editor)).toEqual(['dot']);
    drag(editor, at(780, 520), at(280, 180));
    expect(selection(editor)).toEqual(['outer']);
  });
});
