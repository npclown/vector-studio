import { serializeDocument, type DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import { documentOf, fails, nodeOf, ok, oneStep } from '../support/v122-nested.js';
import { box, close, corners, fill, stroke } from '../support/v129-documents.js';
import { press, select, selection } from '../support/v145-input.js';
import { documentWith, frame, rect } from '../support/v153-colours.js';
import {
  expectOracle,
  PLACES,
  placesDocument,
  section,
  studioEditor,
} from '../support/v174-sections.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), unit U2: the commands that make and
// remove a section (A08), and the paste into and around one (A09, C5).

const { frame: AREA } = box(10, 20, 300, 200);
/** Undo gives back the document before the last command, byte for byte. */
const undone = (editor: ReturnType<typeof studioEditor>, before: DocumentV8) => {
  ok(editor, { type: 'undo' });
  expect(serializeDocument(documentOf(editor))).toBe(serializeDocument(before));
};

describe('V174-A08 createSection (C1)', () => {
  it('puts a grey section named "Section" on top of the page', () => {
    const editor = studioEditor(placesDocument());
    const before = documentOf(editor);
    const ids = oneStep(editor, { type: 'createSection', frame: AREA });
    expect(ids).toHaveLength(1);
    expect(before.pages[0]!.children.concat(ids)).toEqual(documentOf(editor).pages[0]!.children);
    expect(nodeOf(editor, ids[0]!)).toEqual({
      ...{ id: ids[0], name: 'Section', parent: 'page-1', type: 'section', frame: AREA },
      ...{ rotation: 0, constraints: { horizontal: 'start', vertical: 'start' }, opacity: 1 },
      ...{ visible: true, children: [], stroke: null, effects: [], blendMode: 'passThrough' },
      fills: [{ paint: { r: 0.5, g: 0.5, b: 0.5, a: 0.16 }, ...visibleFill }],
    });
    expectOracle(documentOf(editor));
    undone(editor, before);
  });

  it('takes a name, fills, a stroke, a section as parent and an index', () => {
    const editor = studioEditor(placesDocument());
    const [id] = oneStep(editor, {
      ...{ type: 'createSection', frame: AREA, parent: 'outer', index: 1, name: 'Flow' },
      ...{ fills: [fill(1), fill(0.2)], stroke: stroke(3) },
    } as Parameters<typeof oneStep>[1]);
    expect(nodeOf(editor, 'outer')).toMatchObject({ children: ['card', id, 'dot', 'inner'] });
    expect(nodeOf(editor, id!)).toMatchObject({
      ...{ name: 'Flow', fills: [fill(1), fill(0.2)], stroke: stroke(3) },
    });
    expect(boundsOf(documentOf(editor), [id!])).toEqual(AREA);
    expectOracle(documentOf(editor));
  });

  it('refuses a parent that is no ground and a rotation', () => {
    const editor = studioEditor(placesDocument());
    const made = { type: 'createSection', frame: AREA } as const;
    fails(editor, { ...made, parent: 'card' }, 'editor.invalid-parent', '/parent');
    fails(editor, { ...made, parent: 'dot' }, 'editor.invalid-parent', '/parent');
    fails(editor, { ...made, rotation: 0.5 }, 'editor.invalid-command', '/rotation');
    ok(editor, { ...made, rotation: 0 });
  });
});
const visibleFill = (({ paint, ...rest }) => (void paint, rest))(fill(0));

describe('V174-A08 groupNodes with a section (C2) and ungroupNodes (C3)', () => {
  const CASES = [
    ['on the page', ['outer', 'free'], 'page-1', [-80, -80, 860, 660]],
    ['in a section', ['inner', 'card'], 'outer', [240, 140, 490, 410]],
    ['around one layer', ['dot'], 'outer', [600, 220, 220, 220]],
  ] as const;
  it.each(CASES)('%s', (_name, ids, parent, [x, y, width, height]) => {
    const editor = studioEditor(placesDocument());
    const before = documentOf(editor);
    const [made] = oneStep(editor, { type: 'groupNodes', ids, kind: 'section' });
    const after = documentOf(editor);
    const held = nodeOf(editor, made!);
    expect(held).toMatchObject({ type: 'section', name: 'Section', parent, rotation: 0 });
    expect(boundsOf(after, [made!])).toEqual({ x, y, width, height });
    const order = (document: DocumentV8) =>
      parent === 'page-1'
        ? document.pages[0]!.children
        : (document.nodes[parent] as { children: readonly string[] }).children;
    const inOrder = order(before).filter((id) => (ids as readonly string[]).includes(id));
    expect(held).toMatchObject({ children: inOrder });
    const top = inOrder.at(-1);
    expect(order(after)).toEqual(
      order(before).flatMap((id) => (id === top ? [made] : inOrder.includes(id) ? [] : [id])),
    );
    for (const id of Object.keys(before.nodes)) {
      close(corners(after, id), corners(before, id));
    }
    expectOracle(after);

    expect(oneStep(editor, { type: 'ungroupNodes', id: made! })).toEqual([]);
    const left = documentOf(editor);
    const first = order(before).filter((id) => !inOrder.includes(id));
    first.splice(order(after).indexOf(made!), 0, ...inOrder);
    expect(order(left)).toEqual(first);
    for (const [id, node] of Object.entries(before.nodes)) {
      if (id !== parent) expect(left.nodes[id]).toEqual(node);
    }
    ok(editor, { type: 'undo' });
    undone(editor, before);
  });

  it('of neighbours restores the document byte for byte', () => {
    const editor = studioEditor(placesDocument());
    const before = serializeDocument(documentOf(editor));
    const wrap = { type: 'groupNodes', ids: ['card', 'dot'], kind: 'section' } as const;
    const [made] = ok(editor, wrap);
    ok(editor, { type: 'ungroupNodes', id: made! });
    expect(serializeDocument(documentOf(editor))).toBe(before);
  });

  it('refuses siblings in a frame, and no siblings', () => {
    const editor = studioEditor(placesDocument());
    const wrap = (...ids: string[]) => ({ type: 'groupNodes', ids, kind: 'section' }) as const;
    fails(editor, wrap('inside'), 'editor.invalid-parent', '/parent');
    const result = editor.execute(wrap('free', 'dot'));
    expect(result).toMatchObject({ ok: false, code: 'editor.not-siblings' });
  });

  it('an empty section is removed', () => {
    const editor = studioEditor(documentWith({ area: section({}), one: rect() }));
    oneStep(editor, { type: 'ungroupNodes', id: 'area' });
    expect(documentOf(editor).pages[0]!.children).toEqual(['one']);
  });

  it('by the actions of the keymap', () => {
    const editor = studioEditor(placesDocument());
    const before = documentOf(editor);
    ok(editor, { type: 'runAction', action: 'sectionSelection' });
    expect(documentOf(editor)).toBe(before);
    select(editor, 'card', 'dot');
    ok(editor, { type: 'runAction', action: 'sectionSelection' });
    const [made] = selection(editor);
    expect(nodeOf(editor, made!)).toMatchObject({ type: 'section', children: ['card', 'dot'] });
    ok(editor, { type: 'runAction', action: 'ungroup' });
    expect(selection(editor)).toEqual(['card', 'dot']);
    expect(documentOf(editor)).toEqual(before);
    press(editor, { key: 'S', code: 'KeyS' }, 'shift');
    expect(editor.getSnapshot().tool).toBe('section');
  });
});

describe('V174-A09 the paste target (C5)', () => {
  const copied = (...ids: string[]) => {
    const document = documentWith({
      ...PLACES(),
      board: frame({ held: rect() }, box(900, 0, 100, 100)),
    });
    const editor = studioEditor(document);
    ok(editor, { type: 'copy', ids });
    return editor;
  };
  const childrenIn = (editor: ReturnType<typeof studioEditor>, id: string) =>
    (nodeOf(editor, id) as { children: readonly string[] }).children;

  it('a rectangle goes into a selected section and keeps its page place', () => {
    const editor = copied('free');
    select(editor, 'outer');
    const [made] = oneStep(editor, { type: 'paste' });
    expect(childrenIn(editor, 'outer')).toEqual(['card', 'dot', 'inner', made]);
    expect(boundsOf(documentOf(editor), [made!])).toEqual(box(0, 0, 50, 50).frame);
    expect(nodeOf(editor, made!).frame).toMatchObject({ x: -300, y: -200 });
  });

  it('a section goes into a selected section', () => {
    const editor = copied('inner');
    select(editor, 'outer');
    const [made] = oneStep(editor, { type: 'paste' });
    expect(nodeOf(editor, made!)).toMatchObject({ type: 'section', parent: 'outer' });
    expect(boundsOf(documentOf(editor), [made!])).toEqual(box(500, 350, 150, 120).frame);
    expectOracle(documentOf(editor));
  });

  it('with a frame selected the section goes to the ground above and the rest into the frame', () => {
    for (const [target, ground] of [
      ['card', 'outer'],
      ['board', 'page-1'],
      ['leaf', 'inner'],
    ] as const) {
      const editor = copied('free', 'inner');
      const before = documentOf(editor);
      select(editor, target);
      const made = oneStep(editor, { type: 'paste', at: { x: 400, y: 300 } });
      expect(made).toHaveLength(2);
      const [low, area] = made;
      expect(nodeOf(editor, low!)).toMatchObject({ type: 'rectangle', parent: target });
      expect(nodeOf(editor, area!)).toMatchObject({ type: 'section', parent: ground });
      expect(childrenIn(editor, target).at(-1)).toBe(low);
      const order =
        ground === 'page-1' ? documentOf(editor).pages[0]!.children : childrenIn(editor, ground);
      expect(order.at(-1)).toBe(area);
      // Their joint bounds, 0..650 by 0..470, go around the point.
      expect(boundsOf(documentOf(editor), [low!])).toEqual(box(75, 65, 50, 50).frame);
      expect(boundsOf(documentOf(editor), [area!])).toEqual(box(575, 415, 150, 120).frame);
      expectOracle(documentOf(editor));
      undone(editor, before);
    }
  });
});
