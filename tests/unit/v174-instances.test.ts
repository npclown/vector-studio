import {
  serializeDocument,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { editorOn } from '../support/v147-instances.js';
import { doc, ok, step, valid } from '../support/v147-numbers.js';
import { box, type Loose } from '../support/v78-layout-documents.js';
import { expectOracle } from '../support/v174-sections.js';
import { boundTo, button, HEAD, loaded, TALL } from '../support/v172-typography.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), criterion A09, with V-172 (K1, K3,
// K4 of docs/plans/viz-v172-instance-text-style-overrides-contract.md): an instance in a section
// keeps the text style and the other overrides that it has of its own when the section is copied,
// as in an open frame of the same place, and the section stays one.

type Kind = 'section' | 'frame';
const record = { opacity: 0.5, typography: boundTo(HEAD) };

/** An area with another in it that holds an instance with a record; `inside` puts the component there too. */
function areas(kind: Kind, inside: boolean): DocumentV8 {
  const area = (id: string, parent: string, children: readonly string[], place: object): Loose => ({
    ...{ id, name: id, parent, rotation: 0, constraints: START, opacity: 1, visible: true },
    ...{ type: kind, children: [...children], fills: [], stroke: null, effects: [], frame: place },
    ...{ blendMode: 'passThrough', ...(kind === 'frame' ? { clipContent: false } : {}) },
  });
  const [source, ...rest] = button({ overrides: { label: record } }) as [Loose, ...Loose[]];
  const nodes = [source, ...rest].map((node) => {
    if (node.id === 'one') return { ...node, parent: 'inner' };
    return node.id === 'button' && inside ? { ...node, parent: 'outer' } : node;
  });
  return loaded(
    [
      ...nodes,
      area('outer', 'p1', [...(inside ? ['button'] : []), 'inner'], box(300, 200, 400, 300)),
      area('inner', 'outer', ['one'], box(40, 60, 200, 100)),
    ] as Loose[],
    [HEAD],
  );
}
const START = { horizontal: 'start', vertical: 'start' };

/** `document` with every section an open frame, to compare the two. */
const framed = (document: DocumentV8): DocumentV8 =>
  JSON.parse(
    serializeDocument(document).replaceAll(/"type":\s*"(?:section|frame)"/gu, '"type":"area"'),
    (key, value: unknown) => (key === 'clipContent' ? undefined : value),
  ) as DocumentV8;
const other = (): Editor => editorOn(loaded([], [TALL]));

const nodesOf = (editor: Editor): NodeV8[] => Object.values(doc(editor).nodes);
/** Runs `run` on sections and on frames, checks that the rest is the same, and gives the first. */
function both(inside: boolean, run: (editor: Editor) => Editor): Editor {
  const [sections, frames] = (['section', 'frame'] as const).map((kind) =>
    run(editorOn(areas(kind, inside))),
  );
  const now = doc(sections!);
  expect(valid(JSON.parse(serializeDocument(now)))).toEqual(now);
  const { formatRevision: _one, ...left } = framed(now) as unknown as Record<string, unknown>;
  const { formatRevision: _two, ...right } = framed(doc(frames!)) as unknown as typeof left;
  void [_one, _two];
  expect(left).toEqual(right);
  expectOracle(now);
  return sections!;
}
const recordsOf = (editor: Editor) =>
  nodesOf(editor)
    .filter((node): node is InstanceNodeV8 => node.type === 'instance')
    .map((node) => Object.values(node.overrides ?? {}));
const count = (editor: Editor) => nodesOf(editor).filter(({ type }) => type === 'section').length;

describe('V174-A09 sections with text styles of instances (V-172)', () => {
  const copies: Record<string, Command> = {
    'a duplicate': { type: 'duplicateNodes', ids: ['outer'] },
    'a duplicate of the inner one': { type: 'duplicateNodes', ids: ['inner'] },
    'a copy of the page': { type: 'duplicatePage', id: 'p1' },
  };
  it.each(Object.keys(copies))('%s keeps the record', (name) => {
    for (const inside of [true, false]) {
      const editor = both(inside, (into) => {
        step(into, copies[name]!);
        return into;
      });
      expect(recordsOf(editor)).toEqual([[record], [record]]);
      expect(count(editor)).toBe(name === 'a duplicate of the inner one' ? 3 : 4);
    }
  });

  it('a paste into the same file keeps it', () => {
    for (const inside of [true, false]) {
      const editor = both(inside, (into) => {
        ok(into, { type: 'copy', ids: ['outer'] });
        step(into, { type: 'paste' });
        return into;
      });
      expect(recordsOf(editor)).toEqual([[record], [record]]);
      expect(count(editor)).toBe(4);
    }
  });

  const pasted = (from: Editor) => {
    ok(from, { type: 'copy', ids: ['outer'] });
    const text = from.query({ type: 'clipboard' })!;
    const into = other();
    step(into, { type: 'paste', text });
    return into;
  };

  it('a paste into another file brings the component and the text style', () => {
    const editor = both(true, pasted);
    const style = doc(editor).textStyles!.find(({ name }) => name === HEAD.name)!;
    expect(style).toEqual({ ...HEAD, id: style.id });
    const typography = { ...boundTo(HEAD), style: style.id };
    expect(recordsOf(editor)).toEqual([[{ ...record, typography }]]);
    expect(count(editor)).toBe(2);
  });

  it('a paste without the component gives a text in that style', () => {
    const editor = both(false, pasted);
    const style = doc(editor).textStyles!.find(({ name }) => name === HEAD.name)!;
    expect(recordsOf(editor)).toEqual([]);
    const text = nodesOf(editor).find(({ type }) => type === 'text')!;
    expect(text).toMatchObject({
      ...{ opacity: 0.5, bindings: { textStyle: { style: style.id } } },
      runs: [{ family: HEAD.family, size: HEAD.size }],
    });
    expect(count(editor)).toBe(2);
  });
});
