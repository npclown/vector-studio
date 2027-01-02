import type { DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { hitsAt, openScopes, boundsOf } from '../../packages/editor-core/src/hit-test.js';
import type { Editor, Modifiers, PagePoint } from '../../packages/editor-core/src/index.js';
import { bool, box, fill, stroke } from '../support/v129-documents.js';
import { custom, editorOn, newResults } from '../support/v129-oracle.js';
import { ellipse, group, line, sourcesDocument } from '../support/v175-documents.js';

// V-175 U1 (docs/plans/viz-v175-boolean-sources-contract.md), A05: how the lines and groups in a
// boolean are hit (H1), and the boxes (B1).

/** A rectangle, a level line above it, and a group of two circles, one of them in a group. */
const document = (more: object = {}, thick: object = {}): DocumentV8 =>
  sourcesDocument({
    b1: bool(
      {
        base: box(0, 0, 200, 100),
        l: line(box(10, 20, 180, 0), { points: [0, 0, 1, 0], stroke: stroke(12), ...thick }),
        bare: line(box(10, 90, 180, 0), { points: [0, 0, 1, 0], stroke: null }),
        g: group(box(20, 40, 160, 40), {
          e: { ...ellipse(box(0, 0, 40, 40)), ...more },
          g2: group(box(120, 0, 40, 40), { deep: ellipse(box(0, 0, 40, 40)) }),
        }),
      },
      { ...box(300, 0, 200, 100), fills: [fill(1)] },
    ),
  });
const E = { x: 340, y: 60 };
const DEEP = { x: 460, y: 60 };
const ON_LINE = { x: 400, y: 20 };
const BARE = { x: 400, y: 90 };

const hits = (held: DocumentV8, open: string, point: PagePoint) =>
  hitsAt(
    held,
    'page-1',
    point,
    1,
    custom,
    undefined,
    undefined,
    open === 'all' ? open : openScopes(held, open),
  );

const NONE: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const send = (
  editor: Editor,
  kind: 'pointerdown' | 'pointerup' | 'doubleclick',
  point: PagePoint,
  modifiers = NONE,
) => editor.execute({ type: 'input', event: { kind, point, modifiers } });
const click = (editor: Editor, point: PagePoint, modifiers = NONE) => {
  send(editor, 'pointerdown', point, modifiers);
  send(editor, 'pointerup', point, modifiers);
};
const doubleClick = (editor: Editor, point: PagePoint) => {
  click(editor, point);
  click(editor, point);
  send(editor, 'doubleclick', point);
};
const state = (editor: Editor) => [
  editor.query({ type: 'scope' }),
  editor.query({ type: 'selection' }),
];

describe('V175-A05 hits inside an opened boolean (H1)', () => {
  it('take a line by its band and a node in a group at any depth, also where nothing shows', () => {
    const held = document();
    for (const open of ['b1', 'all']) {
      expect(hits(held, open, ON_LINE), open).toEqual(['l', 'base']);
      // Near the edge, which is the boolean's too.
      expect(hits(held, open, { x: 400, y: 25 }), open).toEqual(['l', 'base', 'b1']);
      expect(hits(held, open, E), open).toEqual(['e', 'base']);
      expect(hits(held, open, DEEP), open).toEqual(['deep', 'base']);
      // Between the circles there is no group to hit.
      expect(hits(held, open, { x: 400, y: 60 }), open).toEqual(['base', 'b1']);
    }
  });

  it('take nothing for a line without a stroke that draws', () => {
    expect(hits(document(), 'b1', BARE)).toEqual(['base', 'b1']);
    const thin = document({}, { stroke: stroke(0) });
    expect(hits(thin, 'b1', ON_LINE)).toEqual(['base', 'b1']);
  });

  it('take a line whose colour is clear, and by its widest stroke', () => {
    const clear = {
      stroke: stroke(2, { color: { r: 0, g: 0, b: 0, a: 0 } }),
      moreStrokes: [stroke(30)],
    };
    expect(hits(document({}, clear), 'b1', { x: 400, y: 33 })[0]).toBe('l');
  });

  it('look at no source of a closed boolean', () => {
    expect(hits(document(), 'base', ON_LINE)[0]).toBe('l');
    expect(hitsAt(document(), 'page-1', ON_LINE, 1, custom)).toEqual([]);
  });

  it('skip a locked node of a group, which still cuts', () => {
    const locked = document({ locked: true });
    expect(hits(locked, 'b1', E)).toEqual(['base']);
    expect(hitsAt(locked, 'page-1', E, 1, custom)).toEqual([]);
    const hidden = document({ visible: false });
    expect(hits(hidden, 'b1', E)).toEqual(['base', 'b1']);
  });

  it('name the group, or the node in it once the group is open', () => {
    const editor = editorOn(document());
    doubleClick(editor, { x: 400, y: 60 });
    expect(state(editor)).toEqual(['b1', ['base']]);
    click(editor, DEEP);
    expect(state(editor)).toEqual(['b1', ['g']]);
    doubleClick(editor, DEEP);
    expect(state(editor)).toEqual(['g', ['g2']]);
    doubleClick(editor, DEEP);
    expect(state(editor)).toEqual(['g2', ['deep']]);
  });

  it('give a double-click the source that is, or holds, the topmost hit', () => {
    // Where the boolean shows its stroke over a hole.
    const held = document();
    const wide = { ...held.nodes.b1!, stroke: stroke(30) } as never;
    const open = (point: PagePoint) => {
      const editor = editorOn({ ...held, nodes: { ...held.nodes, b1: wide } });
      doubleClick(editor, point);
      return state(editor);
    };
    expect(open({ x: 322, y: 60 })).toEqual(['b1', ['g']]);
    expect(open({ x: 478, y: 60 })).toEqual(['b1', ['g']]);
    expect(open({ x: 400, y: 24 })).toEqual(['b1', ['l']]);
    expect(open({ x: 290, y: 60 })).toEqual(['b1', []]);
  });

  it('take a node in a group by a deep click', () => {
    const editor = editorOn(document());
    click(editor, DEEP, { ...NONE, ctrl: true });
    expect(editor.query({ type: 'selection' })).toEqual(['deep']);
  });
});

describe('V175-A05 the boxes (B1)', () => {
  it('a thick line widens the content box, and not the frame', () => {
    const held = (width: number) =>
      sourcesDocument({
        b1: bool(
          {
            base: box(0, 0, 200, 100),
            l: line(box(0, 100, 200, 0), { points: [0, 0, 1, 0], stroke: stroke(width) }),
          },
          { ...box(0, 0, 200, 100), op: 'union', fills: [fill(1)] },
        ),
      });
    const bounds = (width: number) => boundsOf(held(width), ['b1'], newResults());
    expect(bounds(2)).toEqual(box(0, 0, 200, 101).frame);
    expect(bounds(40)).toEqual(box(0, 0, 200, 120).frame);
  });
});
