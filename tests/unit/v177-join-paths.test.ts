import { requiredRevision, serializeDocument, type DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import type { DocumentCommand } from '../../packages/editor-core/src/index.js';
import { documentOf, editorOn, instance, ok, oneStep, symbol } from '../support/v122-nested.js';
import {
  after,
  bool,
  box,
  documentWith,
  edit,
  failure,
  fill,
  shadow,
  stroke,
} from '../support/v129-documents.js';
import { arc, copies, shaped } from '../support/v131-shapes.js';
import { data, drawn, expectNear, expectPath, pagePoints, pathOf } from '../support/v177-paths.js';

// V-177 U1 (docs/plans/viz-v177-path-bend-cut-join-contract.md, section 4): `joinPaths` (A04), and
// the format revision after the four commands (A10).

const join = (...ids: string[]) => ({ type: 'joinPaths', ids }) as unknown as DocumentCommand;
const RIGHT = box(200, 0, 100, 100);
const selectionOf = (editor: ReturnType<typeof editorOn>) => editor.getSnapshot().selection;

describe('V177-A04 joinPaths', () => {
  it('joins the nearest ends of two paths into the lower one, whatever the order', () => {
    // The last end of `a` at (100, 100) is nearest to the last one of `b` at (200, 100).
    const document = documentWith({
      a: drawn('M 0 0 C 0 0.5 0.5 1 1 1'),
      between: box(0, 0, 5, 5),
      b: drawn('M 1 0 C 0.8 0 0 0.5 0 1', RIGHT),
    });
    for (const ids of [
      ['a', 'b'],
      ['b', 'a'],
    ]) {
      const result = after(document, join(...ids));
      expect(result.pages[0]!.children).toEqual(['a', 'between']);
      expect(result.nodes.b).toBeUndefined();
      expect(pathOf(result, 'a').frame).toEqual(box(0, 0, 300, 100).frame);
      const [a, b] = [pagePoints(document, 'a'), pagePoints(document, 'b')];
      expectNear(pagePoints(result, 'a'), [...a, ...b.reverse()]);
      expect(pathOf(result, 'a').path.verbs).toEqual(['move', 'cubic', 'line', 'cubic']);
    }
  });

  it('takes the lowest ends of equal distances, and one anchor for ends at one place', () => {
    // Every end of `a` is 100 from one of `b`; `a`'s first and `b`'s first win.
    const tie = documentWith({
      a: drawn('M 1 0 L 0 0.5 L 1 1'),
      b: drawn('M 0 0 L 1 0.5 L 0 1', RIGHT),
    });
    // `b` reversed, then `a`: units of the joined box, 300 by 100.
    const points = pagePoints(after(tie, join('a', 'b')), 'a');
    const [a, b] = [pagePoints(tie, 'a'), pagePoints(tie, 'b')];
    expectNear(points, [...b.reverse(), ...a]);
    // The one nearest end of `a` is as far from both ends of `b`: its first wins.
    const fork = documentWith({
      a: drawn('M 0 0.5 L 1 0.5', box(0, 0, 100, 0)),
      b: drawn('M 0 0 L 1 0.5 L 0 1', box(200, -50, 100, 100)),
    });
    expectNear(pagePoints(after(fork, join('a', 'b')), 'a'), [
      ...pagePoints(fork, 'a'),
      ...pagePoints(fork, 'b'),
    ]);
    const touching = documentWith({
      a: drawn('M 0 0 L 1 1'),
      b: drawn('M 0 1 L 1 0', box(100, 0, 100, 100)),
    });
    expectPath(after(touching, join('a', 'b')), 'a', 'M 0 0 L 0.5 1 L 1 0');
  });

  it('keeps every subpath: the joined one in its place, the others of the upper layer last', () => {
    const document = documentWith({
      a: drawn('M 0 0 L 0.1 0 M 0.5 0.5 L 1 0.5 M 0 0.9 L 0.1 1 Z'),
      b: drawn('M 1 1 L 0.9 1 M 0 0.5 L 0.5 0.5 M 0.2 0 L 0.3 0 L 0.3 0.1 Z', RIGHT),
    });
    const [a, b] = [pagePoints(document, 'a'), pagePoints(document, 'b')];
    const result = after(document, join('a', 'b'));
    expect(pathOf(result, 'a').path.verbs.join(' ')).toBe(
      'move line move line line line move line close move line move line line close',
    );
    expectNear(pagePoints(result, 'a'), [
      ...a.slice(0, 4),
      ...b.slice(2, 4),
      ...a.slice(4),
      ...b.slice(0, 2),
      ...b.slice(4),
    ]);
  });

  it('keeps the page places through turned layers and groups', () => {
    const document = after(
      documentWith({
        g: {
          ...{ type: 'group', ...box(50, 50, 300, 100), rotation: 0.4 },
          children: {
            a: drawn('M 0 0 C 0 0.5 0.5 1 1 1', { rotation: 0.2 }),
            r: box(0, 0, 40, 40),
            b: drawn('M 0 0.3 L 1 0 L 0.4 1', { ...RIGHT, rotation: -0.9 }),
          },
        },
      }),
      { type: 'nudgeNodes', ids: ['r'], dx: 1, dy: 0 },
    );
    const [a, b] = [pagePoints(document, 'a'), pagePoints(document, 'b')];
    const result = after(document, join('a', 'b'));
    const points = pagePoints(result, 'a');
    // `a`'s last end and `b`'s first are the nearest pair here.
    expectNear(points, [...a, ...b]);
    expect(pathOf(result, 'a').rotation).toBe(0.2);
    expect(oneStep(editorOn(document), join('a', 'b'))).toEqual(['a']);
  });

  it('keeps every field of the lower layer but its frame, path and recipe', () => {
    const style = {
      ...{ name: 'Mine', fills: [fill(1)], stroke: stroke(3), effects: [shadow()] },
      ...{ opacity: 0.5, blendMode: 'multiply', startArrow: 'triangle', locked: true },
    };
    const document = documentWith({
      a: drawn('M 0 0 L 1 1', { ...style, path: { ...data('M 0 0 L 1 1'), fillRule: 'evenodd' } }),
      b: drawn('M 0 0 L 1 1', { ...RIGHT, fills: [fill(0)], name: 'Other' }),
      pie: shaped(arc(0, 90, 0.5), box(0, 300, 80, 60)),
    });
    const before = pathOf(document, 'a');
    const result = pathOf(after(document, join('b', 'a')), 'a');
    expect(result).toEqual({ ...before, frame: result.frame, path: result.path });
    expect(result.path.fillRule).toBe('evenodd');
    // A recipe ends; an arc is closed, so it is opened first.
    const open = after(document, { type: 'openPathSubpath', id: 'pie', subpath: 0 });
    expect(pathOf(after(open, join('pie', 'a')), 'a').shape).toBeUndefined();
  });

  it('selects the joined layer, and undo gives the selection back', () => {
    const editor = editorOn(
      documentWith({ a: drawn('M 0 0 L 1 1'), b: drawn('M 0 0 L 1 1', RIGHT) }),
    );
    ok(editor, { type: 'setSelection', ids: ['b', 'a'] });
    const before = selectionOf(editor);
    expect(ok(editor, join('a', 'b'))).toEqual(['a']);
    expect(selectionOf(editor)).toEqual(['a']);
    ok(editor, { type: 'undo' });
    expect(selectionOf(editor)).toEqual(before);
    ok(editor, { type: 'redo' });
    expect(selectionOf(editor)).toEqual(['a']);
  });

  it('is taken by `update` in a gesture, where the selection stays', () => {
    const editor = editorOn(
      documentWith({ a: drawn('M 0 0 L 1 1'), b: drawn('M 0 0 L 1 1', RIGHT), c: box(0, 0, 9, 9) }),
    );
    ok(editor, { type: 'setSelection', ids: ['c'] });
    const { gesture } = internalsOf(editor);
    expect(gesture.begin()).toBe(true);
    expect(gesture.update(join('a', 'b')).ok).toBe(true);
    gesture.commit();
    expect(documentOf(editor).nodes.b).toBeUndefined();
    expect(selectionOf(editor)).toEqual(['c']);
  });

  it('reaches the instances, and an override of the removed layer goes as after a delete', () => {
    const document = documentWith({
      s: symbol({ a: drawn('M 0 0 L 1 1'), b: drawn('M 0 0 L 1 1', RIGHT) }, box(0, 0, 300, 100)),
      i: instance('s', {
        ...box(0, 200, 300, 100),
        overrides: { a: { opacity: 0.5 }, b: { opacity: 0.4 } },
      }),
    });
    const result = after(document, join('a', 'b'));
    const deleted = after(document, { type: 'deleteNodes', ids: ['b'] });
    expect(result.nodes.i).toMatchObject({ overrides: { a: { opacity: 0.5 } } });
    expect(result.nodes.i).toEqual(deleted.nodes.i);
    // The instance shows the joined path alone, where the component has it.
    const shown = new ExpansionCache().expand(result, 'i');
    if (shown?.ok !== true) throw new Error('the instance does not expand');
    const paths = [...copies(shown.expansion)].filter((node) => node.type === 'path');
    expect(paths).toMatchObject([
      { frame: pathOf(result, 'a').frame, path: pathOf(result, 'a').path, opacity: 0.5 },
    ]);
    expect(oneStep(editorOn(document), join('a', 'b'))).toEqual(['a']);
  });

  it('joins the masked layers of a mask group, not its source', () => {
    const document = documentWith({
      m: {
        ...{ type: 'maskGroup', ...box(0, 0, 300, 100) },
        children: {
          source: drawn('M 0 0 L 1 1'),
          a: drawn('M 0 0 L 1 1'),
          b: drawn('M 0 0 L 1 1', RIGHT),
        },
      },
    });
    expect(after(document, join('a', 'b')).nodes.m).toMatchObject({ children: ['source', 'a'] });
    for (const ids of [
      ['source', 'a'],
      ['b', 'source'],
    ]) {
      expect(failure(edit(document, join(...ids)))).toEqual(['editor.invalid-parent', '/ids']);
    }
  });

  it('refuses in the order of the contract and changes nothing', () => {
    const open = (more: object = {}) => drawn('M 0 0 L 1 1', more);
    const closed = drawn('M 0 0 L 1 0 L 1 1 Z');
    const document: DocumentV8 = documentWith(
      {
        ...{ a: open(), b: open(RIGHT), r: box(0, 0, 9, 9), z: closed, y: closed },
        g: { type: 'group', ...box(0, 0, 100, 100), children: { inG: open() } },
        u: bool(
          {
            u1: open(),
            u2: closed,
            h: { type: 'group', ...box(0, 0, 100, 100), children: { h1: open(), h2: closed } },
          },
          box(0, 0, 100, 100),
        ),
        m: {
          type: 'maskGroup',
          ...box(0, 0, 100, 100),
          children: { source: closed, masked: open() },
        },
      },
      { far: open() },
    );
    const shape = ['editor.invalid-command', '/ids'];
    const parent = ['editor.invalid-parent', '/ids'];
    for (const [ids, wanted] of [
      [undefined, shape],
      ['ab', shape],
      [[], shape],
      [['a'], shape],
      [['a', 'a'], shape],
      [['a', 3], shape],
      [['a', 'b', 'nope'], shape],
      [
        ['r', 'nope'],
        ['editor.unknown-node', undefined],
      ],
      [
        ['a', 'far'],
        ['editor.unknown-node', undefined],
      ],
      [
        ['inG', 'r'],
        ['editor.not-a-path', undefined],
      ],
      [
        ['u1', 'z'],
        ['editor.not-siblings', undefined],
      ],
      [
        ['a', 'inG'],
        ['editor.not-siblings', undefined],
      ],
      [['u1', 'u2'], parent],
      [['h2', 'h1'], parent],
      [['masked', 'source'], parent],
      [
        ['z', 'a'],
        ['editor.invalid-path-ref', '/ids/0'],
      ],
      [
        ['a', 'z'],
        ['editor.invalid-path-ref', '/ids/1'],
      ],
      [
        ['z', 'y'],
        ['editor.invalid-path-ref', '/ids/0'],
      ],
    ] as const) {
      const result = edit(document, { type: 'joinPaths', ids } as unknown as DocumentCommand);
      expect(failure(result), JSON.stringify(ids)).toEqual(wanted);
    }
  });
});

describe('V177-A10 the format', () => {
  it('needs the same revision after all four commands', () => {
    const document = documentWith({
      a: drawn('M 0 0 L 1 0 L 1 1 Z'),
      b: drawn('M 0 0 L 1 1', RIGHT),
    });
    let result = document;
    for (const command of [
      { type: 'bendPathSegment', id: 'a', subpath: 0, segment: 0, t: 0.5, dx: 0, dy: -9 },
      {
        type: 'cutPathAnchors',
        id: 'a',
        anchors: [0, 2].map((anchor) => ({ subpath: 0, anchor })),
      },
      { type: 'joinPathEnds', id: 'a', a: { subpath: 0, anchor: 0 }, b: { subpath: 1, anchor: 1 } },
      { type: 'joinPaths', ids: ['a', 'b'] },
    ] as const) {
      result = after(result, command);
      expect(requiredRevision(result)).toBe(requiredRevision(document));
    }
    expect(serializeDocument(result)).not.toBe(serializeDocument(document));
  });
});
