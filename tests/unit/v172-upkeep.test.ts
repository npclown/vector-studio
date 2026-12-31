import {
  overridePath,
  serializeDocument,
  type DocumentV8,
  type InstanceNodeV8,
  type OverrideTypography,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { editorOn, fresh, onStage, stageOf } from '../support/v147-instances.js';
import { doc, instance, ok, step, symbol, valid } from '../support/v147-numbers.js';
import { box, text, type Loose } from '../support/v78-layout-documents.js';
import {
  boundTo,
  button,
  freed,
  HEAD,
  loaded,
  nodesShown,
  oracle,
  records,
  run,
  TALL,
} from '../support/v172-typography.js';
import { expansionOf } from '../support/v124-layout.js';

// V-172 contract (docs/plans/viz-v172-instance-text-style-overrides-contract.md), unit U1: the
// records of a text style follow it (K2) and never stay bound to what they do not equal (K5), A15.

const DEEP = overridePath(['btn', 'label']);
const GONE = overridePath(['btn', 'gone']);
const typographyOf = (of: DocumentV8, id: string, key = 'label'): OverrideTypography | undefined =>
  (of.nodes[id] as InstanceNodeV8).overrides?.[key]?.typography;

/** A button, a card with one, and an instance of each, with records on three of them. */
const nodes = (): Loose[] => [
  ...button({ overrides: { label: { opacity: 0.5, typography: boundTo(HEAD) } } }),
  symbol('card', box(200, 0, 100, 80), ['title', 'btn']),
  text('title', 'card', box(0, 0, 50, 20), 'Title'),
  instance('btn', 'card', 'button', box(0, 40, 100, 40), records({ label: boundTo(HEAD) })),
  instance('two', 'p1', 'card', box(200, 100, 100, 80), {
    ...records({ [DEEP]: boundTo(TALL), [GONE]: boundTo(HEAD), title: { size: 9 } }),
  }),
];
const PLACES = [
  ['one', 'label'],
  ['btn', 'label'],
  ['two', GONE],
] as const;
const open = () => onStage(editorOn(loaded(nodes(), [HEAD, TALL])));
const saves = (editor: Editor) => {
  const now = doc(editor);
  expect(valid(JSON.parse(serializeDocument(now)))).toEqual(now);
};

describe('V172-A15 K2 a text style and its records', () => {
  it('updateTextStyle rewrites every bound record in one step', () => {
    const stage = open();
    const { editor } = stage;
    const style = { size: 44, weight: 400 as const, lineHeightPx: 60 };
    step(editor, { type: 'updateTextStyle', id: 'head', style });
    const { weight: _weight, ...now } = { ...HEAD, ...style };
    void _weight;
    for (const [id, key] of PLACES) {
      expect(typographyOf(doc(editor), id, key), id).toEqual(boundTo(now));
    }
    expect((doc(editor).nodes.one as InstanceNodeV8).overrides!.label!.opacity).toBe(0.5);
    // The others keep theirs.
    expect(typographyOf(doc(editor), 'two', DEEP)).toEqual(boundTo(TALL));
    expect(typographyOf(doc(editor), 'two', 'title')).toEqual({ size: 9 });
    saves(editor);
    fresh(stage, 'updated');
    expect(nodesShown(expansionOf(doc(editor), undefined, 'one'))).toEqual(
      nodesShown(expansionOf(oracle(doc(editor), 'one'), undefined, 'one')),
    );
  });

  it('also when texts are bound to the style, which are rewritten first', () => {
    const of = loaded(nodes(), [HEAD, TALL]);
    const { family, size, weight, letterSpacing, lineHeight } = HEAD;
    const runs = [run('Page', { family, size, weight: weight!, italic: true })];
    const look = { runs, letterSpacing, lineHeight, bindings: { textStyle: { style: 'head' } } };
    const page = text('page', 'p1', box(0, 300, 50, 20), '', look);
    const pages = [{ ...of.pages[0]!, children: [...of.pages[0]!.children, 'page'] }];
    const value = {
      ...of,
      pages,
      nodes: { ...of.nodes, page, title: { ...of.nodes.title!, ...look } },
    };
    for (const change of [
      { type: 'updateTextStyle', id: 'head', style: { size: 44 } },
      { type: 'removeTextStyle', id: 'head' },
    ]) {
      const editor = editorOn(value);
      step(editor, change);
      saves(editor);
      const wanted =
        change.style === undefined ? freed(boundTo(HEAD)) : boundTo({ ...HEAD, ...change.style });
      for (const [id, key] of PLACES) {
        expect(typographyOf(doc(editor), id, key), `${change.type} ${id}`).toEqual(wanted);
      }
    }
  });

  it('a style without a px line height takes it from the records', () => {
    const { editor } = open();
    step(editor, { type: 'updateTextStyle', id: 'tall', style: { lineHeight: 2 } });
    const { lineHeightPx: _px, ...now } = { ...TALL, lineHeight: 2 };
    void _px;
    expect(typographyOf(doc(editor), 'two', DEEP)).toEqual(boundTo(now));
  });

  it('a new name changes no node', () => {
    const { editor } = open();
    const before = doc(editor).nodes;
    step(editor, { type: 'updateTextStyle', id: 'head', name: 'Big' });
    for (const id of Object.keys(before)) expect(doc(editor).nodes[id], id).toBe(before[id]);
  });

  it('removeTextStyle leaves free records with the values', () => {
    const stage = open();
    const { editor } = stage;
    step(editor, { type: 'removeTextStyle', id: 'head' });
    for (const [id, key] of PLACES) {
      expect(typographyOf(doc(editor), id, key), id).toEqual(freed(boundTo(HEAD)));
    }
    expect(typographyOf(doc(editor), 'two', DEEP)).toEqual(boundTo(TALL));
    saves(editor);
    fresh(stage, 'removed');
  });

  it('an instance on another page follows too', () => {
    const of = loaded(nodes(), [HEAD, TALL]);
    const { one, ...rest } = of.nodes;
    const pages = [
      { ...of.pages[0]!, children: of.pages[0]!.children.filter((id) => id !== 'one') },
      { ...of.pages[0]!, id: 'p2', name: 'P2', children: ['one'] },
    ];
    const editor = editorOn({
      ...of,
      pages,
      nodes: { ...rest, one: { ...one!, parent: 'p2' } },
    });
    step(editor, { type: 'updateTextStyle', id: 'head', style: { size: 44 } });
    expect(typographyOf(doc(editor), 'one')!.size).toBe(44);
  });
});

describe('V172-A15 K5 a paste in place after the style changed', () => {
  /** `ids` copied, then `change`, then pasted: the document before the paste and after it. */
  const pasted = (ids: string[], change: object) => {
    const stage = open();
    const { editor } = stage;
    ok(editor, { type: 'copy', ids });
    ok(editor, change);
    const before = doc(editor);
    step(editor, { type: 'paste' });
    saves(editor);
    fresh(stage, 'pasted');
    const after = doc(editor);
    return Object.keys(after.nodes).filter((id) => !Object.hasOwn(before.nodes, id));
  };
  const changes = [
    { type: 'updateTextStyle', id: 'head', style: { size: 44 } },
    { type: 'removeTextStyle', id: 'head' },
  ];

  it('gives a free record with the copied values', () => {
    for (const change of changes) {
      const stage = open();
      const { editor } = stage;
      ok(editor, { type: 'copy', ids: ['one'] });
      ok(editor, change);
      const [id] = step(editor, { type: 'paste' });
      expect(typographyOf(doc(editor), id!), change.type).toEqual(freed(boundTo(HEAD)));
      expect((doc(editor).nodes[id!] as InstanceNodeV8).overrides!.label!.opacity).toBe(0.5);
      saves(editor);
      fresh(stage, 'pasted');
      // The instance it was copied from is as K2 left it.
      const own = typographyOf(doc(editor), 'one')!;
      expect(own.style).toBe(change.type === 'removeTextStyle' ? undefined : 'head');
    }
  });

  it('a paste of an unchanged style keeps it bound', () => {
    const { editor } = open();
    ok(editor, { type: 'copy', ids: ['one'] });
    const [id] = step(editor, { type: 'paste' });
    expect(typographyOf(doc(editor), id!)).toEqual(boundTo(HEAD));
  });

  it('also on a nested instance of a pasted component', () => {
    for (const change of changes) {
      const { editor } = open();
      ok(editor, { type: 'copy', ids: ['card'] });
      ok(editor, change);
      const before = doc(editor);
      step(editor, { type: 'paste' });
      const after = doc(editor);
      const added = Object.values(after.nodes).filter(
        ({ id, type }) => type === 'instance' && !Object.hasOwn(before.nodes, id),
      );
      expect(added).toHaveLength(1);
      expect(typographyOf(after, added[0]!.id), change.type).toEqual(freed(boundTo(HEAD)));
      saves(editor);
    }
    expect(pasted(['card'], changes[0]!)).not.toHaveLength(0);
  });

  it('a record whose style a fragment does not carry is freed in another document', () => {
    const { editor } = open();
    ok(editor, { type: 'copy', ids: ['one', 'button'] });
    const [marker, body] = (editor.query({ type: 'clipboard' }) as string).split('\n');
    const { tables: _tables, ...rest } = JSON.parse(body!) as Record<string, unknown>;
    expect(_tables).toEqual({ textStyles: [HEAD] });
    const fragment = `${marker}\n${JSON.stringify(rest)}`;
    const other = stageOf([], null);
    const ids = step(other.editor, { type: 'paste', text: fragment });
    const placed = ids.map((id) => doc(other.editor).nodes[id]!);
    const one = placed.find(({ type }) => type === 'instance')!;
    expect(
      typographyOf(doc(other.editor), one.id, Object.keys((one as InstanceNodeV8).overrides!)[0]),
    ).toEqual(freed(boundTo(HEAD)));
    saves(other.editor);
  });
});
