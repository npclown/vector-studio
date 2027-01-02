// V-182 contract (docs/plans/viz-v182-file-previews-contract.md), V182-A2: the top-level nodes of an
// export are found in time that grows with the nodes asked for, and are the ones they were.
import { describe, expect, it } from 'vitest';
import {
  createEditor,
  type DocumentV8,
  type Editor,
} from '../../packages/editor-core/src/index.js';

type Node = DocumentV8['nodes'][string];

function templates(): { document: DocumentV8; frame: Node; rectangle: Node } {
  const editor = createEditor();
  const box = { x: 0, y: 0, width: 10, height: 10 };
  const of = (type: 'createFrame' | 'createRectangle') => {
    const result = editor.execute({ type, frame: box });
    if (!result.ok) throw new Error(result.code);
    return editor.getSnapshot().document.nodes[result.ids[0]!]!;
  };
  return {
    frame: of('createFrame'),
    rectangle: of('createRectangle'),
    document: editor.getSnapshot().document,
  };
}
const { document, frame, rectangle } = templates();
const page = document.pages[0]!;

/** An editor on nodes given as [id, parent or null, is a frame, visible]. */
function load(entries: readonly (readonly [string, string | null, boolean, boolean])[]): Editor {
  const children = new Map<string | null, string[]>();
  for (const [id, parent] of entries) children.set(parent, [...(children.get(parent) ?? []), id]);
  const nodes: Record<string, Node> = {};
  entries.forEach(([id, parent, framed, visible], at) => {
    nodes[id] = {
      ...(framed ? { ...frame, children: children.get(id) ?? [] } : rectangle),
      id,
      parent: parent ?? page.id,
      visible,
      frame: { x: (at % 100) * 13, y: Math.floor(at / 100) * 13, width: 10, height: 10 },
    };
  });
  const editor = createEditor();
  const result = editor.execute({
    type: 'loadDocument',
    document: { ...document, nodes, pages: [{ ...page, children: children.get(null) ?? [] }] },
  });
  if (!result.ok) throw new Error(`${result.code} ${result.path}`);
  return editor;
}

/** A repeatable random number in [0, 1). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    return state / 2 ** 31;
  };
}

describe('V182-A2', () => {
  it('keeps the nodes no asked ancestor holds, as the filter of before', () => {
    let nested = 0;
    for (let seed = 1; seed <= 60; seed += 1) {
      const next = random(seed);
      const entries: [string, string | null, boolean, boolean][] = [];
      for (let at = 0; at < 24; at += 1) {
        const frames = entries.filter(([, , framed]) => framed);
        const parent = next() < 0.6 ? frames[Math.floor(next() * frames.length)] : undefined;
        entries.push([`n${at}`, parent?.[0] ?? null, next() < 0.5, next() < 0.85]);
      }
      const editor = load(entries);
      const of = new Map(entries.map((entry) => [entry[0], entry]));
      const above = (id: string): string[] => {
        const parent = of.get(id)![1];
        return parent === null ? [] : [parent, ...above(parent)];
      };
      const asked = [...entries, ...entries.slice(0, 5)]
        .filter(() => next() < 0.5)
        .map(([id]) => id)
        .sort(() => next() - 0.5);
      // Asked alone, a node is drawn or not whatever else is asked for.
      const drawn = [...new Set(asked)].filter(
        (id) => editor.query({ type: 'exportScene', ids: [id] }) !== null,
      );
      const roots = drawn.filter((id) => !drawn.some((other) => above(id).includes(other)));
      nested += drawn.length - roots.length;
      const scene = editor.query({ type: 'exportScene', ids: asked });
      expect(new Set(scene?.rootOrder ?? [])).toEqual(new Set(roots));
      expect(scene).toEqual(
        roots.length === 0 ? null : editor.query({ type: 'exportScene', ids: roots }),
      );
    }
    expect(nested).toBeGreaterThan(50);
  });

  it('takes 8,000 top-level nodes in at most 5 times the time of the same in one frame', () => {
    const flat = load(Array.from({ length: 8000 }, (_, at) => [`n${at}`, null, false, true]));
    const framed = load([
      ['f', null, true, true],
      ...Array.from({ length: 8000 }, (_, at) => [`n${at}`, 'f', false, true] as const),
    ]);
    const median = (editor: Editor): number => {
      const times = Array.from({ length: 6 }, () => {
        const start = performance.now();
        expect(editor.query({ type: 'exportScene' })!.nodes.size).toBeGreaterThanOrEqual(8000);
        return performance.now() - start;
      });
      // The first run warms up.
      return times.slice(1).sort((a, b) => a - b)[2]!;
    };
    const [one, many] = [median(framed), median(flat)];
    console.log(`V182-A2: in one frame ${one.toFixed(1)} ms, top level ${many.toFixed(1)} ms`);
    expect(many / one).toBeLessThanOrEqual(5);
  }, 30_000);
});
