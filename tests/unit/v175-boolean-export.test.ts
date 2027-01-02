import type { BooleanNode, DocumentV8 } from '@vector-studio/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { buildExportScene, exportSceneToSvg } from '../../packages/editor-core/src/export.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { documentOf, ok } from '../support/v122-nested.js';
import {
  custom,
  drawing,
  drawn,
  editorOn,
  equalOf,
  equalPathOf,
  expectFresh,
  near,
} from '../support/v129-oracle.js';
import { bool, box, stroke } from '../support/v129-documents.js';
import { group, line, readPage, sourcesDocument } from '../support/v175-documents.js';

// V-175 U1 (docs/plans/viz-v175-boolean-sources-contract.md): the drawing, exports and copies of a
// boolean of lines and groups (A08), and what the engine runs for an editor (A03).

const PAGE = readPage();
const EQUAL = equalOf(PAGE);
const roots = PAGE.pages[0]!.children;

afterEach(() => vi.unstubAllGlobals());

describe('V175-A08 the drawing and the exports', () => {
  const sceneOf = (document: DocumentV8, ids: readonly string[]) =>
    buildExportScene(
      { document, pageId: 'page-1', custom, expansions: new ExpansionCache(), layout: undefined },
      ids,
    )!;

  it('draws one path for each boolean, that of its equal path', () => {
    const [mine, equal] = [drawn(PAGE), drawn(EQUAL)];
    expect([...mine.nodes.keys()].sort()).toEqual([...equal.nodes.keys()].sort());
    for (const [id, node] of equal.nodes) {
      // A resized instance keeps the width of a line in it, which its scaled path cannot.
      if (!id.startsWith('wide')) near(mine.nodes.get(id), node, 1e-9, id);
    }
  });

  it('draws the copy in a resized instance as the equal path of the copy (I3)', () => {
    const expanded = new ExpansionCache().expand(PAGE, 'wide');
    if (expanded?.ok !== true) throw new Error('no expansion');
    const { nodes } = expanded.expansion;
    const copy = [...nodes.values()].find((node) => node.type === 'boolean')!;
    const line = [...nodes.values()].find((node) => node.type === 'line')!;
    expect([copy.frame.width, line.stroke!.width]).toEqual([240, 3]);
    const path = equalPathOf(copy, (id) => nodes.get(id))!;
    const shown = [...drawn(PAGE).nodes].find(([id]) => /^wide.*cut$/u.test(id))![1];
    const { width, height } = copy.frame;
    const points = path.path.points.map((value, i) => value * (i % 2 === 0 ? width : height));
    near([...(shown as never as { geometry: { points: number[] } }).geometry.points], points, 1e-9);
  });

  it('writes the SVG and the PDF of the equal path', async () => {
    const some = roots.filter((id) => id !== 'wide');
    for (const ids of [some, ...some.map((id) => [id])]) {
      const [mine, equal] = [sceneOf(PAGE, ids), sceneOf(EQUAL, ids)];
      const same = { ...mine, bounds: equal.bounds };
      expect(exportSceneToSvg(same), ids.join()).toBe(exportSceneToSvg(equal));
    }
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return new Proxy({ filter: 'none' }, { get: () => () => undefined, set: () => true });
        }
      },
    );
    const pdf = async (built: unknown) =>
      new Uint8Array(
        await (await exportPdf({ query: () => built } as unknown as Editor))!.arrayBuffer(),
      );
    const [mine, equal] = [sceneOf(PAGE, some), sceneOf(EQUAL, some)];
    expect(await pdf({ ...mine, bounds: equal.bounds })).toEqual(await pdf(equal));
    const single = editorOn(PAGE).query({ type: 'exportSvg', ids: ['deep'] })!;
    expect(single.match(/<path/gu)).toHaveLength(1);
  });

  it('exports nothing for a line or a group in a boolean alone', () => {
    const editor = editorOn(PAGE);
    for (const ids of [['dL'], ['dG'], ['dInner'], ['dE']]) {
      expect(editor.query({ type: 'exportSvg', ids }), ids.join()).toBeNull();
    }
  });
});

describe('V175-A08 copy and paste', () => {
  it.each(['deep', 'dashed', 'nested'])('keeps %s with all it holds', (id) => {
    const editor = editorOn(PAGE);
    ok(editor, { type: 'copy', ids: [id] });
    const text = editor.query({ type: 'clipboard' })!;
    const other = editorOn({
      schemaVersion: 8,
      id: 'other',
      pages: [{ id: 'page-1', name: 'Page', children: [] }],
      nodes: {},
    });
    const svg = (from: Editor, key: string) => from.query({ type: 'exportSvg', ids: [key] })!;
    for (const into of [editor, other]) {
      const [copy] = ok(into, { type: 'paste', text });
      const types = (document: DocumentV8, key: string): unknown => {
        const node = document.nodes[key]!;
        const inner = 'children' in node ? node.children : [];
        return [node.type, inner.map((child) => types(document, child))];
      };
      expect(types(documentOf(into), copy!)).toEqual(types(PAGE, id));
      // The same outline, in another place.
      const outline = (value: string) => / d="([^"]+)"/u.exec(value)![1];
      expect(outline(svg(into, copy!))).toBe(outline(svg(editor, id)));
    }
  });
});

describe('V175-A02 the state an editor names', () => {
  it('is that of a line with too many dashes, in a group too', () => {
    const many = line(box(0, 0, 9000, 0), {
      points: [0, 0, 1, 0],
      stroke: stroke(2, { dash: { pattern: [1, 1], phase: 0 } }),
    });
    const wide = box(0, 0, 9000, 20);
    const editor = editorOn(
      sourcesDocument({
        direct: bool({ r: box(0, 0, 20, 20), l: many }, wide),
        deep: bool({ q: box(0, 0, 20, 20), g: group(box(0, 0, 9000, 0), { m: many }) }, wide),
        // Dashes of a stroke that draws nothing are no reason.
        bare: bool(
          {
            b: box(0, 0, 20, 20),
            n: {
              ...many,
              stroke: stroke(0, { dash: { pattern: [1, 1], phase: 0 } }),
              moreStrokes: [stroke(4)],
            },
          },
          wide,
        ),
        fine: bool({ s: box(0, 0, 20, 20), k: line(box(0, 0, 9000, 0)) }, wide),
      }),
    );
    const states = ['direct', 'deep', 'bare', 'fine'].map((id) => editor.booleanState(id));
    expect(states).toEqual(['too-large', 'too-large', 'ok', 'ok']);
  });
});

describe('V175-A03 what an editor computes (R3, C1)', () => {
  it('a colour costs nothing, a moved group one run, a wider line its regions and one run', () => {
    const editor = editorOn(PAGE);
    const held = drawing(editor);
    const { booleans } = internalsOf(editor);
    const cost = (act: () => void) => {
      const { runs, regions } = booleans;
      act();
      editor.query({ type: 'exportScene' });
      const spent = [booleans.runs - runs, booleans.regions - regions];
      expectFresh(editor, held, 'after');
      return spent;
    };
    const style = (ids: string[], patch: object) => () =>
      ok(editor, { type: 'setStyle', ids, style: patch } as never);
    const nudge = (id: string) => () => ok(editor, { type: 'nudgeNodes', ids: [id], dx: 1, dy: 1 });
    expect(cost(style(['dL'], { stroke: { color: { r: 1, g: 0, b: 0, a: 1 } } }))).toEqual([0, 0]);
    expect(cost(style(['dE'], { fill: { r: 1, g: 0, b: 0, a: 1 } }))).toEqual([0, 0]);
    expect(cost(nudge('deep'))).toEqual([0, 0]);
    expect(cost(nudge('dG'))).toEqual([1, 0]);
    // The line, its group and the boolean.
    expect(cost(style(['dL'], { stroke: { width: 7 } }))).toEqual([1, 2]);
    expect(cost(nudge('solidR'))).toEqual([1, 0]);
    expect(cost(() => ok(editor, { type: 'undo' }))).toEqual([0, 0]);
  });

  it('a drag of 200 updates leaves what the last two states use', () => {
    const editor = editorOn(PAGE);
    drawing(editor);
    const { booleans, gesture } = internalsOf(editor);
    const before = booleans.size;
    const { runs, regions } = booleans;
    gesture.begin();
    for (let step = 1; step <= 200; step += 1) {
      const move = { type: 'nudgeNodes', ids: ['dG'], dx: step / 10, dy: step / 20 } as const;
      expect(gesture.replace([move]).ok).toBe(true);
      // One result more, of the state before.
      expect(booleans.size).toBeLessThanOrEqual(before + 1);
    }
    expect([booleans.runs - runs, booleans.regions - regions]).toEqual([200, 0]);
    gesture.commit();
    expect(booleans.size).toBeLessThanOrEqual(before + 1);
    // A node in the group: its groups are built anew, and none stays.
    gesture.begin();
    for (let step = 1; step <= 200; step += 1) {
      const move = { type: 'nudgeNodes', ids: ['dE'], dx: step / 10, dy: 0 } as const;
      expect(gesture.replace([move]).ok).toBe(true);
      expect(booleans.size).toBeLessThanOrEqual(before + 3);
    }
    gesture.commit();
    expect((documentOf(editor).nodes.deep as BooleanNode).children).toEqual(['dR', 'dG']);
  });

  it('leaves nothing when the last boolean goes', () => {
    const editor = editorOn(PAGE);
    drawing(editor);
    const { booleans } = internalsOf(editor);
    const all = Object.values(PAGE.nodes).filter(({ type }) => type === 'boolean');
    const top = [...new Set(all.map(({ id, parent }) => (roots.includes(id) ? id : parent)))];
    ok(editor, { type: 'deleteNodes', ids: [...roots].filter((id) => id !== 'card') });
    expect(top.length).toBeGreaterThan(1);
    ok(editor, { type: 'deleteNodes', ids: ['card'] });
    ok(editor, { type: 'addPage', name: 'Other' });
    ok(editor, { type: 'createRectangle', frame: { x: 0, y: 0, width: 9, height: 9 } } as never);
    expect(booleans.size).toBe(0);
  });
});
