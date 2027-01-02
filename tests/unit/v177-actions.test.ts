import type { DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createEditor,
  type Command,
  type Editor,
  type Modifiers,
  type PagePoint,
} from '../../packages/editor-core/src/index.js';
import { createQueryStore } from '../../packages/react/src/store.js';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import { KO_MESSAGES } from '../../packages/ui/src/messages.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { ok, textOf } from '../support/v122-nested.js';
import { bool, box, documentWith } from '../support/v129-documents.js';
import { drawn, expectNear, expectPath, pathOf } from '../support/v177-paths.js';
import { makeAsset } from '../support/v32-images.js';

// V-177 U2 (docs/plans/viz-v177-path-bend-cut-join-contract.md, section 5): the actions `joinPaths`
// and `cutPath`, their key and the query `pathCommands` (A06).

type Ref = readonly [subpath: number, anchor: number];
const refs = (...list: Ref[]) => list.map(([subpath, anchor]) => ({ subpath, anchor }));
const consumed = { ok: true, ids: [], consumed: true };
const RIGHT = box(200, 0, 100, 100);
const neither = { cut: false, join: false };

function editorOn(document: DocumentV8): Editor {
  let count = 0;
  return createEditor({ document, ids: () => `n${++count}`, platform: 'other' });
}
/** An editor in path edit mode on one path of `text` with `anchors` selected. */
function editing(text: string, ...anchors: Ref[]): Editor {
  const editor = editorOn(documentWith({ a: drawn(text) }));
  ok(editor, { type: 'enterPathEdit', id: 'a' });
  ok(editor, { type: 'setPathSelection', anchors: refs(...anchors) });
  return editor;
}
/** An editor with `ids` selected, outside path edit mode. */
function selecting(document: DocumentV8, ...ids: string[]): Editor {
  const editor = editorOn(document);
  ok(editor, { type: 'setSelection', ids });
  return editor;
}
const pressJ = (editor: Editor, repeat = false) => {
  const modifiers: Modifiers = { shift: false, alt: false, meta: false, ctrl: true };
  return editor.execute({
    type: 'input',
    event: { kind: 'keydown', key: 'j', code: 'KeyJ', repeat, modifiers },
  });
};
const cut = (editor: Editor) => editor.execute({ type: 'runAction', action: 'cutPath' });
const commands = (editor: Editor) => editor.query({ type: 'pathCommands' });
const documentOf = (editor: Editor) => editor.query({ type: 'document' });
const anchors = (editor: Editor) => editor.query({ type: 'pathEdit' })?.anchors;
const steps = (editor: Editor) => editor.getSnapshot().history.undoDepth;
/** The page points of the selected anchors, in order. */
const places = (editor: Editor): PagePoint[] =>
  editor
    .query({ type: 'pathOverlay' })!
    .subpaths.flatMap((subpath) => subpath.anchors)
    .filter((anchor) => anchor.selected)
    .map(({ point }) => point);

/** Runs `run` and expects it to change no state and raise no event. */
function changesNothing(editor: Editor, run: () => unknown): void {
  const before = editor.getSnapshot();
  const seen: unknown[] = [];
  const stop = editor.subscribe((event) => seen.push(event));
  run();
  stop();
  expect(seen).toEqual([]);
  expect(editor.getSnapshot()).toBe(before);
}

describe('V177-A06 Mod+J in path edit mode', () => {
  // Two open pieces of three anchors each, whose ends are all apart.
  const PIECES = 'M 0 0 L 0.1 0.5 L 0 1 M 1 0 L 0.9 0.5 L 1 1';

  it('joins two ends and selects the two anchors of the added line', () => {
    const cases = [
      // The last end and the first, the first and the last, two last ones, two first ones.
      [[0, 2], [1, 0], 2],
      [[0, 0], [1, 2], 2],
      [[0, 2], [1, 2], 2],
      [[0, 0], [1, 0], 2],
    ] as const;
    for (const [a, b, first] of cases) {
      const editor = editing(PIECES, a, b);
      const before = textOf(editor);
      const wanted = places(editor);
      expect(commands(editor).join).toBe(true);
      expect(pressJ(editor)).toEqual({ ok: true, ids: ['a'], consumed: true });
      expect(steps(editor)).toBe(1);
      expect(anchors(editor)).toEqual(refs([0, first], [0, first + 1]));
      const byX = (list: PagePoint[]) => [...list].sort((p, q) => p.x - q.x);
      expectNear(byX(places(editor)), byX(wanted));
      ok(editor, { type: 'undo' });
      expect(textOf(editor)).toBe(before);
    }
  });

  it('gives refs of the joined piece where pieces of other lengths stand around it', () => {
    const editor = editing(
      'M 0 0 L 1 0 M 0 0.2 L 1 0.2 L 0 0.3 M 0.5 0.5 M 0 1 L 1 1',
      [1, 2],
      [3, 1],
    );
    pressJ(editor);
    expect(anchors(editor)).toEqual(refs([1, 2], [1, 3]));
    expectNear(places(editor), [
      { x: 0, y: 30 },
      { x: 100, y: 100 },
    ]);
    // A lone anchor is both ends of its piece, which follows the joined one.
    ok(editor, { type: 'setPathSelection', anchors: refs([0, 0], [2, 0]) });
    pressJ(editor);
    expect(anchors(editor)).toEqual(refs([0, 0], [0, 1]));
    expectNear(places(editor), [
      { x: 50, y: 50 },
      { x: 0, y: 0 },
    ]);
  });

  it('closes one piece, and selects the one anchor of ends at one place', () => {
    const open = editing('M 0 0 L 1 0 L 1 1', [0, 0], [0, 2]);
    pressJ(open);
    expectPath(documentOf(open), 'a', 'M 0 0 L 1 0 L 1 1 Z');
    expect(anchors(open)).toEqual(refs([0, 0], [0, 2]));

    const met = editing('M 0 0 L 1 0 L 1 1 L 0 0', [0, 0], [0, 3]);
    pressJ(met);
    expectPath(documentOf(met), 'a', 'M 0 0 L 1 0 L 1 1 L 0 0 Z');
    expect(anchors(met)).toEqual(refs([0, 0]));

    for (const [text, a, b] of [
      ['M 0 0 L 0.5 0.5 M 0.5 0.5 L 1 1', [0, 1], [1, 0]],
      ['M 0.5 0.5 L 0 0 M 0.5 0.5 L 1 1', [0, 0], [1, 0]],
    ] as const) {
      const pieces = editing(text, a, b);
      pressJ(pieces);
      expect(pathOf(documentOf(pieces), 'a').path.verbs).toEqual(['move', 'line', 'line']);
      expect(anchors(pieces)).toEqual(refs([0, 1]));
      expectNear(places(pieces), [{ x: 50, y: 50 }]);
    }
  });

  it('does nothing for another selection of anchors', () => {
    for (const selection of [
      [],
      [[0, 0]],
      [
        [0, 0],
        [0, 2],
        [1, 0],
      ],
      [
        [0, 1],
        [1, 0],
      ],
      [
        [0, 0],
        [1, 1],
      ],
      [
        [0, 0],
        [2, 0],
      ],
    ] as Ref[][]) {
      const editor = editing(`${PIECES} M 0.4 0.4 L 0.6 0.4 L 0.6 0.6 Z`, ...selection);
      expect(commands(editor).join).toBe(false);
      changesNothing(editor, () => expect(pressJ(editor)).toEqual(consumed));
    }
  });

  it('joins once for a held key, and does not close what it joined', () => {
    const editor = editing('M 0 0 M 1 1', [0, 0], [1, 0]);
    pressJ(editor);
    expectPath(documentOf(editor), 'a', 'M 0 0 L 1 1');
    expect(anchors(editor)).toEqual(refs([0, 0], [0, 1]));
    changesNothing(editor, () => expect(pressJ(editor, true)).toEqual(consumed));
    // The next press closes it.
    pressJ(editor);
    expectPath(documentOf(editor), 'a', 'M 0 0 L 1 1 Z');
  });
});

describe('V177-A06 cutPath', () => {
  it('selects the end that arrives at each cut, so a move takes the earlier piece', () => {
    const editor = editing('M 0 0 L 0.5 0.5 L 1 1', [0, 1]);
    const before = textOf(editor);
    expect(commands(editor)).toEqual({ cut: true, join: false });
    expect(cut(editor)).toEqual({ ok: true, ids: ['a'] });
    expect(steps(editor)).toBe(1);
    expectPath(documentOf(editor), 'a', 'M 0 0 L 0.5 0.5 M 0.5 0.5 L 1 1');
    expect(anchors(editor)).toEqual(refs([0, 1]));
    // An end is not cut again.
    expect(commands(editor)).toEqual(neither);
    changesNothing(editor, () => cut(editor));
    // The two ends of the cut, as a marquee selects them, join to what was cut.
    ok(editor, { type: 'setPathSelection', anchors: refs([0, 1], [1, 0]) });
    expect(commands(editor)).toEqual({ cut: false, join: true });
    pressJ(editor);
    expect(textOf(editor)).toBe(before);
    expect(anchors(editor)).toEqual(refs([0, 1]));
  });

  it('opens a closed piece at the lowest anchor and cuts it at the others', () => {
    const one = editing('M 0 0 L 1 0 L 1 1 L 0 1 Z', [0, 2]);
    cut(one);
    expectPath(documentOf(one), 'a', 'M 1 1 L 0 1 L 0 0 L 1 0 L 1 1');
    expect(anchors(one)).toEqual(refs([0, 4]));

    const two = editing('M 0 0 L 1 0 L 1 1 L 0 1 Z', [0, 1], [0, 3]);
    cut(two);
    expectPath(documentOf(two), 'a', 'M 1 0 L 1 1 L 0 1 M 0 1 L 0 0 L 1 0');
    expect(anchors(two)).toEqual(refs([0, 2], [1, 2]));
  });

  it('counts the pieces before a later one, and leaves ends and a lone closed anchor alone', () => {
    const editor = editing(
      'M 0 0 L 0.5 0 L 1 0 M 0.5 0.5 Z M 0 1 L 0.3 1 L 0.6 1 L 1 1',
      [0, 0],
      [0, 1],
      [1, 0],
      [2, 1],
      [2, 2],
    );
    cut(editor);
    expectPath(
      documentOf(editor),
      'a',
      'M 0 0 L 0.5 0 M 0.5 0 L 1 0 M 0.5 0.5 Z M 0 1 L 0.3 1 M 0.3 1 L 0.6 1 M 0.6 1 L 1 1',
    );
    expect(anchors(editor)).toEqual(refs([0, 1], [3, 1], [4, 1]));
  });

  it('cuts once for a held key that a host gives it', () => {
    let count = 0;
    const editor = createEditor({
      document: documentWith({ a: drawn('M 0 0 L 0.5 0.5 L 1 1') }),
      ids: () => `n${++count}`,
      platform: 'other',
      keymap: [{ chord: 'Mod+J', action: 'cutPath' }],
    });
    ok(editor, { type: 'enterPathEdit', id: 'a' });
    ok(editor, { type: 'setPathSelection', anchors: refs([0, 1]) });
    // A repeat does not cut, whatever is selected.
    changesNothing(editor, () => expect(pressJ(editor, true)).toEqual(consumed));
    expect(pressJ(editor)).toEqual({ ok: true, ids: ['a'], consumed: true });
  });

  it('does nothing without an anchor to cut at and outside path edit mode', () => {
    for (const selection of [[], [[0, 0]], [[1, 0]]] as Ref[][]) {
      const editor = editing('M 0 0 L 1 0 L 1 1 M 0.5 0.5 Z', ...selection);
      expect(commands(editor).cut).toBe(false);
      changesNothing(editor, () => expect(cut(editor)).toEqual({ ok: true, ids: [] }));
    }
    const outside = selecting(documentWith({ a: drawn('M 0 0 L 0.5 0.5 L 1 1') }), 'a');
    expect(commands(outside)).toEqual(neither);
    changesNothing(outside, () => cut(outside));
  });
});

describe('V177-A06 Mod+J on layers', () => {
  const LAYERS = () =>
    documentWith({
      a: drawn('M 0 0 L 1 1'),
      b: drawn('M 0 0 L 1 1', RIGHT),
      c: drawn('M 0 0 L 1 1', box(400, 0, 100, 100)),
      round: drawn('M 0 0 L 1 0 L 1 1 Z', box(600, 0, 100, 100)),
      ring: drawn('M 0 0 L 1 0 L 1 1 Z', box(800, 0, 100, 100)),
      r: box(0, 300, 50, 50),
      u: bool({ x: drawn('M 0 0 L 1 1'), y: drawn('M 1 0 L 0 1') }, box(0, 500, 100, 100)),
      m: {
        ...{ type: 'maskGroup', ...box(0, 700, 300, 100) },
        children: {
          source: drawn('M 0 0 L 1 0 L 1 1'),
          masked: drawn('M 0 0 L 1 1', RIGHT),
        },
      },
    });

  it('makes one layer of two open paths, selected, in one step', () => {
    for (const ids of [
      ['a', 'b'],
      ['b', 'a'],
    ]) {
      const editor = selecting(LAYERS(), ...ids);
      const before = textOf(editor);
      expect(commands(editor)).toEqual({ cut: false, join: true });
      expect(pressJ(editor)).toEqual({ ok: true, ids: ['a'], consumed: true });
      expect(steps(editor)).toBe(1);
      expect(editor.getSnapshot().selection).toEqual(['a']);
      expect(documentOf(editor).nodes.b).toBeUndefined();
      // One open path is left, which a held key does not join or close.
      expect(commands(editor)).toEqual(neither);
      changesNothing(editor, () => pressJ(editor, true));
      changesNothing(editor, () => pressJ(editor));
      ok(editor, { type: 'undo' });
      expect(textOf(editor)).toBe(before);
    }
  });

  it('leaves everything for any other selection', () => {
    for (const ids of [
      [],
      ['a'],
      ['a', 'r'],
      ['a', 'b', 'c'],
      ['round', 'ring'],
      ['a', 'round'],
      ['x', 'y'],
      ['source', 'masked'],
    ]) {
      const editor = selecting(LAYERS(), ...ids);
      expect(commands(editor), ids.join()).toEqual(neither);
      changesNothing(editor, () => expect(pressJ(editor)).toMatchObject({ consumed: true }));
    }
  });

  it('does nothing in crop and gradient edit mode, which go on', () => {
    const stops = [0, 1].map((offset) => ({ offset, color: { r: offset, g: 0, b: 0, a: 1 } }));
    const paint = { kind: 'linear', transform: [1, 0, 0, 1, 0, 0], stops, spread: 'pad' } as const;
    const modes: Command[][] = [
      [
        { type: 'setImageFill', ids: ['r'], asset: makeAsset(1, 200, 100) },
        { type: 'enterImageCrop', id: 'r' },
      ],
      [
        { type: 'setStyle', ids: ['r'], style: { fill: paint } },
        { type: 'enterGradientEdit', id: 'r', paint: { kind: 'fill', index: 0 } },
      ],
    ];
    for (const mode of modes) {
      const editor = selecting(LAYERS(), 'r');
      for (const command of mode) ok(editor, command);
      expect(commands(editor)).toEqual(neither);
      changesNothing(editor, () => {
        expect(pressJ(editor)).toEqual(consumed);
        cut(editor);
      });
    }
  });
});

describe('V177-A06 the query and the names', () => {
  it('reaches a store when the anchor selection alone changes, and is one value while it is equal', () => {
    const editor = editing('M 0 0 L 0.5 0.5 L 1 1');
    const store = createQueryStore(editor, { type: 'pathCommands' });
    const first = store.getSnapshot();
    expect(first).toEqual(neither);
    ok(editor, { type: 'setPathSelection', anchors: refs([0, 0]) });
    expect(store.getSnapshot()).toBe(first);
    ok(editor, { type: 'setPathSelection', anchors: refs([0, 0], [0, 1]) });
    expect(store.getSnapshot()).toEqual({ cut: true, join: false });
    ok(editor, { type: 'setPathSelection', anchors: refs([0, 0], [0, 2]) });
    expect(store.getSnapshot()).toEqual({ cut: false, join: true });
  });

  it('is named in the shortcut list, which shows the key', () => {
    const keymap = editing('M 0 0 L 1 1').query({ type: 'keymap' });
    const row = (label: string, ...more: Parameters<typeof shortcutGroups>[3][]) =>
      shortcutGroups(keymap, true, true, ...more)
        .flatMap(({ rows }) => rows)
        .find((entry) => entry.label === label);
    expect(row('Join paths')?.chords).toEqual(['Ctrl+J']);
    expect(row('패스 연결', KO_MESSAGES)?.chords).toEqual(['Ctrl+J']);
    // Without a key it is not a shortcut.
    expect(row('Cut path at points')).toBeUndefined();
  });

  it('is in the command search, greyed unless the query allows it', () => {
    const entry = (editor: Editor, id: string, read = true) =>
      commandEntries(
        editor.getSnapshot(),
        true,
        true,
        [],
        true,
        KO_MESSAGES,
        ...(read ? [commands(editor)] : []),
      ).find((value) => value.id === id)!;
    const editor = editing('M 0 0 L 0.5 0.5 L 1 1', [0, 1]);
    expect(entry(editor, 'cutPath')).toMatchObject({
      ...{ label: '점에서 패스 자르기', keywords: ['Cut path at points'] },
      ...{ shortcut: null, disabled: false },
    });
    expect(entry(editor, 'joinPaths')).toMatchObject({
      ...{ label: '패스 연결', keywords: ['Join paths'], shortcut: 'Ctrl+J', disabled: true },
    });
    // A caller without the query sees both greyed.
    expect(entry(editor, 'cutPath', false).disabled).toBe(true);
    entry(editor, 'cutPath').run((command) => editor.execute(command));
    ok(editor, { type: 'setPathSelection', anchors: refs([0, 1], [1, 0]) });
    expect(entry(editor, 'cutPath').disabled).toBe(true);
    expect(entry(editor, 'joinPaths').disabled).toBe(false);
    entry(editor, 'joinPaths').run((command) => editor.execute(command));
    expectPath(documentOf(editor), 'a', 'M 0 0 L 0.5 0.5 L 1 1');
  });
});
