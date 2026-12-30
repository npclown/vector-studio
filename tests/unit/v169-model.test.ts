import {
  crossAlignOf,
  FORMAT_REVISION,
  parseDocument,
  serializeDocument,
  validateDocument,
  type AutoLayout,
  type DocumentV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import {
  documentOf,
  fails,
  fixtureText,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
  textOf,
} from '../support/v122-nested.js';
import { drawn } from '../support/v122-properties.js';
import {
  auto,
  BASELINE,
  box,
  docOf,
  editorOf,
  FIRST,
  HUG,
  laidOut,
  ROOM,
  row,
  shape,
  type Specs,
} from '../support/v169-layout.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), unit U1: the
// format and the copies (V169-A01).

const layoutOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as { autoLayout?: AutoLayout }).autoLayout;
const childrenOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as { children: readonly string[] }).children;

const ALL = { ...BASELINE, ...ROOM, ...FIRST } as const;
const EACH: Readonly<Record<string, Partial<AutoLayout>>> = {
  baseline: BASELINE,
  strokesInLayout: ROOM,
  firstOnTop: FIRST,
  'all three': ALL,
};
const AROUND: Readonly<Record<string, Partial<AutoLayout>>> = {
  plain: {},
  wrap: { wrap: true },
  'wrap and counterGap': { wrap: true, counterGap: 3 },
};

describe('V169-A01 the format', () => {
  it.each(Object.keys(EACH))('round-trips %s in its place on a frame and a component', (name) => {
    for (const [around, more] of Object.entries(AROUND)) {
      const layout = { ...more, ...EACH[name] };
      const document = docOf({
        f: row(layout, { a: shape(10, 10) }),
        c: symbol({ b: shape(10, 10) }, { autoLayout: auto(layout) }),
      });
      const read = validateDocument(document);
      if (!read.ok) throw new Error(`${read.code} ${read.path}`);
      const text = serializeDocument(read.document);
      const { nodes } = JSON.parse(text) as { nodes: Record<string, { autoLayout: AutoLayout }> };
      const order = [
        ...['direction', 'gap', 'padding', 'primaryAlign', 'counterAlign', 'wrap', 'counterGap'],
        ...['strokesInLayout', 'firstOnTop'],
      ];
      for (const id of ['f', 'c']) {
        expect(nodes[id]!.autoLayout, around).toEqual(auto(layout));
        expect(Object.keys(nodes[id]!.autoLayout), around).toEqual(
          order.filter((key) => Object.hasOwn(auto(layout), key)),
        );
      }
      const back = parseDocument(text);
      expect(back.ok && back.document).toEqual(document);
      expect(back.ok && serializeDocument(back.document)).toBe(text);
    }
  });

  const withLayout = (more: object) =>
    docOf({ f: { ...row({}, {}), autoLayout: { ...auto(), ...more } } });

  it('drops `false`', () => {
    const read = validateDocument(withLayout({ strokesInLayout: false, firstOnTop: false }));
    expect(read.ok && serializeDocument(read.document)).toBe(serializeDocument(withLayout({})));
  });

  it.each([
    ['strokesInLayout', 1],
    ['strokesInLayout', 'true'],
    ['strokesInLayout', null],
    ['firstOnTop', 0],
    ['firstOnTop', 'yes'],
    ['firstOnTop', null],
    ['counterAlign', 'baselines'],
    ['counterAlign', 'spaceBetween'],
  ])('refuses %s: %j at its place', (key, value) => {
    expect(validateDocument(withLayout({ [key]: value }))).toMatchObject({
      ...{ ok: false, code: 'document.invalid-field', path: `/nodes/f/autoLayout/${key}` },
    });
  });

  it('is unknown below version 8, as every auto layout', () => {
    const { nodes, ...rest } = withLayout(ALL);
    const { fills, blendMode, ...node } = nodes.f as unknown as Record<string, unknown>;
    void [fills, blendMode];
    const older = { ...rest, schemaVersion: 7, nodes: { f: { ...node, fill: null } } };
    expect(parseDocument(JSON.stringify(older))).toMatchObject({
      ...{ ok: false, code: 'document.invalid-field', path: '/nodes/f/autoLayout' },
    });
  });

  it('raises the format revision, and only where a layout has one of the three', () => {
    const { revision } = REVISION_RULES.find(({ item }) => item.startsWith('V-169'))!;
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(revision);
    const before = REVISION_RULES.filter((rule) => rule.revision < revision);
    for (const layout of [BASELINE, ROOM, FIRST, { ...BASELINE, direction: 'vertical' as const }]) {
      for (const holder of [
        { f: row({}, { g: row(layout, {}) }) },
        { c: symbol({}, { autoLayout: auto(layout) }) },
      ] as Specs[]) {
        const document = docOf(holder);
        const text = serializeDocument(document);
        expect(JSON.parse(text)).toMatchObject({ formatRevision: revision });
        expect(requiredRevision(document, before)).toBeLessThan(revision);
        expect(parseDocumentAt(text, revision - 1)).toMatchObject({
          ...{ ok: false, code: 'document.newer-version' },
        });
        const newer = JSON.stringify({ ...document, formatRevision: FORMAT_REVISION + 1 });
        expect(parseDocument(newer)).toMatchObject({ ok: false, code: 'document.newer-version' });
      }
    }
    expect(serializeDocument(withLayout({ wrap: true }))).not.toContain('formatRevision');
    const locked = docOf({ f: row({}, { r: shape(9, 9, { aspectLock: true }) }) });
    expect(JSON.parse(serializeDocument(locked))).toMatchObject({ formatRevision: 21 });
    for (const name of ['three-levels.json', 'styled-levels.json']) {
      const bytes = fixtureText(name);
      const read = parseDocument(bytes);
      expect(read.ok && serializeDocument(read.document), name).toBe(bytes);
    }
  });

  it('acts as `start` in a column', () => {
    expect(crossAlignOf(auto(BASELINE))).toBe('baseline');
    expect(crossAlignOf(auto({ ...BASELINE, direction: 'vertical' }))).toBe('start');
    for (const direction of ['horizontal', 'vertical'] as const) {
      for (const counterAlign of ['start', 'center', 'end'] as const) {
        expect(crossAlignOf(auto({ direction, counterAlign }))).toBe(counterAlign);
      }
    }
  });
});

describe('V169-A01 the patch of `setLayout` (E1, E2)', () => {
  const set = (autoLayout: object): Command => ({ type: 'setLayout', ids: ['f'], autoLayout });
  const page = (layout: Partial<AutoLayout> = {}) =>
    editorOf(laidOut({ f: row(layout, { a: shape(10, 10), b: shape(10, 20) }) }));

  it('sets and removes each, as one step', () => {
    const editor = page();
    oneStep(editor, set(ALL));
    expect(layoutOf(editor, 'f')).toEqual(auto(ALL));
    oneStep(editor, set({ strokesInLayout: false }));
    oneStep(editor, set({ firstOnTop: false }));
    expect(layoutOf(editor, 'f')).toStrictEqual(auto(BASELINE));
    const { history } = editor.getSnapshot();
    ok(editor, set({ firstOnTop: false }));
    expect(editor.getSnapshot().history).toEqual(history);
  });

  it('refuses another value as it does for `wrap`', () => {
    for (const key of ['wrap', 'strokesInLayout', 'firstOnTop']) {
      for (const value of [null, 1, 'true']) {
        fails(
          page(),
          set({ [key]: value }),
          'document.invalid-field',
          `/nodes/f/autoLayout/${key}`,
        );
      }
    }
    fails(
      page(),
      set({ counterAlign: 'top' }),
      'document.invalid-field',
      '/nodes/f/autoLayout/counterAlign',
    );
  });

  it('keeps the three through a change of direction', () => {
    const editor = page(ALL);
    ok(editor, set({ direction: 'vertical' }));
    expect(layoutOf(editor, 'f')).toEqual(auto({ ...ALL, direction: 'vertical' }));
    ok(editor, set({ direction: 'horizontal' }));
    expect(layoutOf(editor, 'f')).toEqual(auto(ALL));
  });
});

/** Overlapping layers; `badge` is out of the flow and `gone` hidden. */
const STACK: Specs = {
  a: shape(30, 30),
  badge: shape(8, 8, { layoutPosition: 'absolute', frame: box(2, 3, 8, 8) }),
  b: shape(30, 20),
  gone: shape(30, 10, { visible: false }),
  c: shape(30, 40),
};
const IN_PAINT_ORDER = ['c', 'badge', 'gone', 'b', 'a'];
const stack = (more: Partial<AutoLayout> = {}) => row({ gap: -10, ...FIRST, ...more }, STACK);

/** The children of the scene frame that `id` draws, as their numbers of the picture. */
const picture = (document: DocumentV8, id: string) => drawn(document, id);

describe('V169-A01 copies (S6)', () => {
  it('duplicate, paste, `createSymbol` and `duplicatePage` keep the three', () => {
    const editor = editorOf(laidOut({ f: stack({ ...BASELINE, ...ROOM }) }));
    const kept = layoutOf(editor, 'f');
    const [twin] = ok(editor, { type: 'duplicateNodes', ids: ['f'] });
    expect(layoutOf(editor, twin!)).toEqual(kept);
    ok(editor, { type: 'copy', ids: ['f'] });
    const [pasted] = ok(editor, { type: 'paste', text: editor.query({ type: 'clipboard' })! });
    expect(layoutOf(editor, pasted!)).toEqual(kept);
    ok(editor, { type: 'duplicatePage', id: 'page-1' });
    const layouts = Object.values(documentOf(editor).nodes).flatMap((node) =>
      node.type === 'frame' ? [node.autoLayout] : [],
    );
    expect(layouts).toHaveLength(6);
    for (const layout of layouts) expect(layout).toEqual(kept);
    ok(editor, { type: 'createSymbol', ids: ['f'] });
    const symbols = Object.values(documentOf(editor).nodes).filter(({ type }) => type === 'symbol');
    expect(symbols.map((node) => (node as { autoLayout?: AutoLayout }).autoLayout)).toEqual([kept]);
  });

  it.each([
    { type: 'removeAutoLayout', ids: ['f'] },
    { type: 'setLayout', ids: ['f'], autoLayout: null },
    {
      ...{ type: 'setLayout', ids: ['f', 'a'], autoLayout: null },
      layoutPosition: 'absolute',
    },
  ] as Command[])('writes the children in paint order: $type', (command) => {
    const document = laidOut({ f: stack() });
    const editor = editorOf(document);
    oneStep(editor, command);
    expect(layoutOf(editor, 'f')).toBeUndefined();
    expect(childrenOf(editor, 'f')).toEqual(IN_PAINT_ORDER);
    expect(picture(documentOf(editor), 'f')).toEqual(picture(document, 'f'));
  });

  it('writes them as they are without the key', () => {
    const editor = editorOf(laidOut({ f: row({ gap: -10 }, STACK) }));
    ok(editor, { type: 'removeAutoLayout', ids: ['f'] });
    expect(childrenOf(editor, 'f')).toEqual(Object.keys(STACK));
  });

  const component = (more: object) =>
    laidOut({
      s: { ...stack(), type: 'symbol', ...HUG },
      i: instance('s', { frame: box(0, 200, 400, 100), ...more }),
    });
  /** The names of the children of the frame that instance `i` became. */
  const names = (editor: Editor) => {
    const frame = Object.values(documentOf(editor).nodes).find(
      ({ type, name }) => type === 'frame' && name === 'i',
    )!;
    return {
      id: frame.id,
      layout: layoutOf(editor, frame.id),
      children: childrenOf(editor, frame.id).map((id) => nodeOf(editor, id).name),
    };
  };
  const ways: Readonly<Record<string, (editor: Editor) => Editor>> = {
    detachInstances: (editor) => {
      ok(editor, { type: 'detachInstances', ids: ['i'] });
      return editor;
    },
    'the deletion of the component': (editor) => {
      ok(editor, { type: 'deleteNodes', ids: ['s'] });
      return editor;
    },
    'a detached paste': (editor) => {
      ok(editor, { type: 'copy', ids: ['i'] });
      const other = editorOf(docOf({}));
      ok(other, { type: 'paste', text: editor.query({ type: 'clipboard' })! });
      return other;
    },
  };

  it.each(Object.keys(ways))('of an instance by %s', (way) => {
    for (const flips of [{}, { flipX: true }, { flipY: true }]) {
      const document = component(flips);
      const editor = ways[way]!(editorOf(document));
      const { id, layout, children } = names(editor);
      const flipped = Object.keys(flips).length > 0;
      expect(layout === undefined).toBe(flipped);
      expect(children).toEqual(flipped ? IN_PAINT_ORDER : Object.keys(STACK));
      if (way !== 'a detached paste') {
        expect(picture(documentOf(editor), id).length).toBe(picture(document, 'i').length);
      }
    }
  });

  it('leaves the text of a document it does not touch', () => {
    const document = laidOut({ f: row({ gap: 4 }, { a: shape(9, 9) }) });
    expect(textOf(editorOf(document))).toBe(serializeDocument(document));
  });
});
