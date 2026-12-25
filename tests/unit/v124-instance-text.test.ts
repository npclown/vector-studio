import type { TextLayoutPort } from '@vector-studio/contracts';
import type { DocumentV8, NodeV8, TextNodeV8 } from '@vector-studio/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type EditorEvent,
} from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { applyEdit } from '../../packages/editor-core/src/edits.js';
import {
  ExpansionCache,
  expandInstance,
  type Expansion,
} from '../../packages/editor-core/src/expansion.js';
import {
  expandedId,
  frameContentId,
  projectPage,
} from '../../packages/editor-core/src/projector.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
import {
  SOURCES,
  box,
  expansionOf,
  frameIn,
  geometry,
  inSource,
  loaded,
  probe,
  runsOf,
  withNodes,
  withProbe,
  type Change,
  type Place,
} from '../support/v124-layout.js';

// V-124 unit U2 (docs/plans/viz-v124-instance-auto-layout-contract.md, sections 3 and 8): the
// editor measures the texts an instance changes, and everything that reads the instance agrees
// (A07); a new text layout generation expands and draws it again (A08).

const write = (text: string, ...at: string[]): Change => ({ at, text });
const hide = (...at: string[]): Change => ({ at, visible: false });
const swap = (symbol: string, ...at: string[]): Change => ({ at, symbol });

const documentOf = (editor: Editor): DocumentV8 => editor.getSnapshot().document;

function ok(editor: Editor, command: Command): void {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
}

/** An editor on `document` with a fake port and a renderer that keeps the scene. */
function open(document: DocumentV8, port: TextLayoutPort = createFakeTextLayout()) {
  const editor = createEditor({ document, ids: createCounterIdSource('n'), textLayout: port });
  const events: EditorEvent[] = [];
  editor.subscribe((event) => events.push(event));
  const renderer = new RecordingRenderer('supported', {
    pathFills: 'supported',
    paints: 'gradient',
    dashes: 'supported',
    groupOpacity: 'supported',
    textNodes: 'supported',
  });
  editor.attachRenderer(renderer);
  return { editor, renderer, events, expansions: internalsOf(editor).expansions };
}

/** The scene `renderer` holds is the one a fresh projection of the editor's document gives. */
function expectFresh({ editor, renderer }: ReturnType<typeof open>, port: TextLayoutPort): void {
  const layouts = new TextLayoutCache(port);
  const layout = (node: TextNodeV8) => layouts.layout(node);
  const fresh = projectPage(
    documentOf(editor),
    'page-1',
    () => null,
    new Set(),
    undefined,
    new ExpansionCache(undefined, { layout, generation: () => port.generation }),
    undefined,
    layout,
  );
  const scene = renderer.mirror.readRetainedScene()!;
  // A text whose family did not change keeps the generation it was laid out in.
  const plain = (node: object) => ({ ...node, generation: undefined });
  expect(scene.nodes.length).toBe(fresh.nodes.size);
  for (const [id, node] of fresh.nodes) expect(plain(scene.getNode(id)!), id).toEqual(plain(node));
}

/** Seeded instances with a measured text: of every fixture that holds one. */
const CASES: readonly (readonly [source: string, changes: readonly Change[]])[] = [
  ['stack', [write('A longer label', 'label')]],
  ['stack', [{ ...write('Property', 'label'), property: 'pLabel' }, hide('icon')]],
  ['column', [write('aaaa bbbb cccc dddd eeee', 'para')]],
  // Held between a minimum and a maximum width, and broken in lines.
  ['chips', [write('a long chip', 'c3')]],
  ['shares', [write('abc def ghi jkl', 's3'), hide('s2')]],
  ['absolute', [write('A long mail', 'alabel')]],
  ['turned', [write('Turned', 't2'), write('T', 't3')]],
  ['grouped', [write('A long group', 'glabel')]],
  ['plain', [write('Deeper', 'plabel')]],
  ['card', [write('Pay now', 'btn', 'SLabel')]],
  ['card', [swap('bL', 'btn'), write('Go on', 'btn', 'LLabel')]],
];
const PLACES: readonly (Place & Readonly<{ rotation?: number }>)[] = [
  {},
  { rotation: 0.4 },
  { sx: 0.75, sy: 1.5, flipX: true },
  { sx: 2, sy: 2, flipY: true, rotation: -1.1 },
];

const colour = (index: number) => ({ r: (index % 7) / 7, g: (index % 5) / 5, b: 0.5, a: 1 });
/** The fixtures with a fill on every rectangle and frame, which have none. */
const PAINTED = loaded({
  ...SOURCES,
  nodes: Object.fromEntries(
    Object.entries(SOURCES.nodes).map(([id, node], index) => [
      id,
      node.type === 'rectangle' || node.type === 'frame'
        ? {
            ...node,
            fills: [{ paint: colour(index), visible: true, opacity: 1, blendMode: 'normal' }],
          }
        : node,
    ]),
  ),
});

/** The layers of an expansion as the `node` of a query names them, nested ones by a path. */
function layersOf({ nodes, nested }: Expansion, above = ''): [string, NodeV8][] {
  return [...nodes.values()].flatMap((node): [string, NodeV8][] => {
    const inner = nested.get(node.id);
    const own: [string, NodeV8] = [above + node.id, node];
    return inner === undefined ? [own] : [own, ...layersOf(inner, `${above}${node.id}\u0000`)];
  });
}

/** The names of the nested instances of the fixtures. */
const NESTED = new Set(['t5', 'btn', 'cfill']);

/** A browser canvas for `exportPdf` that shows nothing and records what is drawn on it. */
const drawn: unknown[][] = [];
const stubCanvas = () =>
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        const held: Record<string, unknown> = {
          filter: 'none',
          getImageData: (_x: number, _y: number, width: number, height: number) => ({
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4),
          }),
        };
        return new Proxy(held, {
          get: (of, name: string) =>
            of[name] ?? ((...args: unknown[]) => void drawn.push([name, ...args])),
          set: (of, name: string, value) => {
            of[name] = value;
            drawn.push([`set ${name}`, value]);
            return true;
          },
        });
      }
    },
  );
/** The file's bytes, and what was drawn for the pictures of its texts. */
async function pdfOf(editor: Editor) {
  drawn.length = 0;
  const blob = await exportPdf(editor, { ids: ['probe'] });
  return {
    file: Buffer.from(await blob!.arrayBuffer()).toString('latin1'),
    texts: JSON.stringify(drawn),
  };
}

describe('V124-A07 every reader sees the measured layout', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('canvas, hits, bounds, SVG and PDF are those of the changed component', async () => {
    stubCanvas();
    for (const [source, changes] of CASES) {
      for (const { rotation = 0, ...place } of PLACES) {
        const turned = (document: DocumentV8) =>
          loaded(withNodes(document, { probe: { ...document.nodes.probe, rotation } }));
        const document = turned(withProbe(PAINTED, source, changes, place));
        const wanted = turned(inSource(PAINTED, source, changes, place));
        const name = `${source} ${JSON.stringify([changes, place, rotation])}`;
        const seen = open(document);
        const oracle = open(wanted);
        const shown = expansionOf(document, seen.expansions);
        expect(geometry(shown), name).toEqual(geometry(expansionOf(wanted)));
        expect(seen.expansions.measures, name).toBeGreaterThan(0);

        // The canvas.
        const scene = seen.renderer.mirror.readRetainedScene()!;
        const other = oracle.renderer.mirror.readRetainedScene()!;
        const own = scene.nodes.filter(({ id }) => id.startsWith('probe'));
        expect(own.length).toBeGreaterThan(5);
        for (const node of own) expect(node, name).toEqual(other.getNode(node.id));

        // The focus box and the hits, at each layer's middle.
        for (const [node] of layersOf(shown)) {
          const query = { type: 'instanceLayerCorners', id: 'probe', node } as const;
          const corners = seen.editor.query(query);
          expect(corners, name).toEqual(oracle.editor.query(query));
          if (corners === null) continue;
          const at = corners as readonly Readonly<{ x: number; y: number }>[];
          const point = { x: (at[0]!.x + at[2]!.x) / 2, y: (at[0]!.y + at[2]!.y) / 2 };
          const hit = { type: 'instanceLayerAt', id: 'probe', point } as const;
          expect(seen.editor.query(hit), name).toEqual(oracle.editor.query(hit));
        }

        // Files.
        const file = { ids: ['probe'] };
        expect(seen.editor.query({ type: 'exportSvg', ...file }), name).toBe(
          oracle.editor.query({ type: 'exportSvg', ...file }),
        );
        const pdf = await pdfOf(seen.editor);
        expect(pdf.texts).toContain('fillText');
        expect(pdf, name).toEqual(await pdfOf(oracle.editor));
      }
    }
  });

  it('a row held at its maximum width shows what the component shows with the same text', () => {
    const text = 'A label much longer than the row';
    for (const primaryAlign of ['start', 'center', 'end', 'spaceBetween'] as const) {
      const row = SOURCES.nodes.row as Extract<NodeV8, { type: 'frame' }>;
      const base = loaded(
        withNodes(SOURCES, {
          row: {
            ...row,
            autoLayout: { ...row.autoLayout!, primaryAlign },
            layoutLimits: { minWidth: 60, maxWidth: 150 },
          },
        }),
      );
      const seen = open(withProbe(base, 'stack', [write(text, 'label')]));
      // The same text typed into the component, beside an instance that changes nothing.
      const edited = open(withProbe(base, 'stack', []));
      ok(edited.editor, { type: 'setText', id: 'label', start: 0, end: 5, text });

      const shown = expansionOf(documentOf(seen.editor), seen.expansions);
      const { nodes } = documentOf(edited.editor);
      for (const id of ['col', 'title', 'row', 'icon', 'label', 'badge', 'extra']) {
        expect(shown.nodes.get(id)!.frame, `${primaryAlign} ${id}`).toEqual(nodes[id]!.frame);
      }
      // The row stops at 150 and the label, 290 wide, pushes the badge past its edge.
      expect(frameIn(shown, 'row')[2]).toBe(150);
      expect(frameIn(shown, 'label')[2]).toBe(290);
      if (primaryAlign === 'start') expect(frameIn(shown, 'badge')[0]).toBe(33 + 290 + 5);

      const scene = seen.renderer.mirror.readRetainedScene()!;
      const other = edited.renderer.mirror.readRetainedScene()!;
      const own = scene.nodes.filter(({ id }) => id.startsWith('probe'));
      expect(own.length).toBeGreaterThan(5);
      for (const node of own) expect(node, primaryAlign).toEqual(other.getNode(node.id));
    }
  });

  it('the bounds of an open instance reach what the longer label pushed out', () => {
    // Of a component that does not clip and has no look of its own.
    const base = loaded(
      withNodes(SOURCES, { stack: { ...SOURCES.nodes.stack, clipContent: false } }),
    );
    const changes = [write('A label much longer than the component', 'label')];
    const { editor, expansions } = open(withProbe(base, 'stack', changes));
    const document = documentOf(editor);
    const bounds = visualBounds(document, document.nodes.probe!, expansions);
    const width = frameIn(expansionOf(document, expansions), 'col')[2]!;
    // The label is 350 wide in place of 50.
    expect(width).toBe(128 + 300);
    expect(bounds.x + bounds.width).toBe(50 + 5 + width);
    expect(editor.query({ type: 'exportScene', ids: ['probe'] })!.bounds).toMatchObject({
      width: 5 + width,
    });
  });

  it('a detach, a deleted component and a detached paste start from the same frames', () => {
    // The detached row lays out once more, which can change the last bit beside a rotated layer.
    const look = ({ frame, visible, rotation }: NodeV8) => ({
      frame: Object.fromEntries(
        Object.entries(frame).map(([key, at]) => [key, Number(at.toFixed(9))]),
      ),
      visible,
      rotation,
    });
    /** What an expansion shows, by the names of the layers, those of a nested instance below it. */
    const content = ({ nodes, nested }: Expansion, above = ''): Record<string, unknown> =>
      Object.fromEntries(
        [...nodes.values()].flatMap((node) => {
          const inner = nested.get(node.id);
          const own = [[above + node.name, look(node)]] as [string, unknown][];
          return inner === undefined
            ? own
            : [...own, ...Object.entries(content(inner, `${above}${node.name}/`))];
        }),
      );
    /**
     * The same of the layers below `id`, of which some instances may be frames now. By name, as a
     * detach can put a hidden layer of an auto-layout frame elsewhere among its siblings.
     */
    const below = (document: DocumentV8, id: string, above = ''): Record<string, unknown> => {
      const node = document.nodes[id]!;
      const out: Record<string, unknown> = {};
      for (const child of 'children' in node ? node.children : []) {
        const { [child]: layer } = document.nodes;
        out[above + layer!.name] = look(layer!);
        // A frame in place of a nested instance: its layers go below it, as the instance's.
        const inside = NESTED.has(layer!.name) ? `${above}${layer!.name}/` : above;
        if (layer!.type === 'instance') {
          Object.assign(out, content(expansionOf(document, undefined, child), inside));
        } else Object.assign(out, below(document, child, inside));
      }
      return out;
    };
    for (const [source, changes] of CASES) {
      const document = withProbe(SOURCES, source, changes);
      const wanted = content(expansionOf(document));
      const name = `${source} ${JSON.stringify(changes)}`;

      const detached = open(document).editor;
      ok(detached, { type: 'detachInstances', ids: ['probe'] });
      expect(documentOf(detached).nodes.probe!.type).toBe('frame');
      expect(below(documentOf(detached), 'probe'), `detach ${name}`).toEqual(wanted);

      const gone = open(document).editor;
      ok(gone, { type: 'deleteNodes', ids: [source] });
      expect(documentOf(gone).nodes.probe!.type).toBe('frame');
      expect(below(documentOf(gone), 'probe'), `delete ${name}`).toEqual(wanted);

      const from = open(document).editor;
      ok(from, { type: 'copy', ids: ['probe'] });
      const text = from.query({ type: 'clipboard' });
      if (typeof text !== 'string') throw new Error('no clipboard');
      const empty = {
        schemaVersion: 8,
        id: 'other',
        pages: [{ id: 'page-1', name: 'Page 1', children: [] }],
        nodes: {},
      };
      const to = open(loaded(empty)).editor;
      ok(to, { type: 'paste', text });
      const [root] = documentOf(to).pages[0]!.children;
      expect(documentOf(to).nodes[root!]!.type).toBe('frame');
      // A nested instance of another size than its source, which is detached in turn, lays out its
      // scaled content anew, as before V-124 (V67-E4).
      const unscaled = (all: Record<string, unknown>) =>
        Object.fromEntries(Object.entries(all).filter(([key]) => !key.startsWith('cfill/')));
      expect(unscaled(below(documentOf(to), root!)), `paste ${name}`).toEqual(unscaled(wanted));
    }
  });

  it('no expansion of an editor with a layouter is made without one', () => {
    const spies = (['expand', 'validity', 'levels'] as const).map((method) =>
      vi.spyOn(ExpansionCache.prototype, method),
    );
    const { editor } = open(withProbe(SOURCES, 'stack', [write('A longer label', 'label')]));
    const at = { x: 90, y: 940 };
    const pointer = (kind: 'pointerdown' | 'pointermove' | 'pointerup', x: number) =>
      ({
        type: 'input',
        event: {
          kind,
          pointerId: 1,
          button: 0,
          buttons: kind === 'pointerup' ? 0 : 1,
          x,
          y: at.y,
          modifiers: { shift: false, alt: false, ctrl: false, meta: false },
        },
      }) as unknown as Command;
    // A drag by the select tool, hits, distances, a colour, export and every command that detaches.
    for (const event of ['pointerdown', 'pointermove', 'pointerup'] as const) {
      editor.execute(pointer(event, event === 'pointerdown' ? at.x : at.x + 30));
    }
    ok(editor, { type: 'setSelection', ids: ['probe'] });
    editor.query({ type: 'distances', point: { x: 5, y: 5 }, deep: true });
    editor.query({ type: 'sampleColor', point: at });
    editor.query({ type: 'exportSvg', ids: ['probe'] });
    ok(editor, { type: 'copy', ids: ['probe'] });
    const text = editor.query({ type: 'clipboard' }) as string;
    ok(editor, { type: 'duplicateNodes', ids: ['probe'] });
    ok(editor, { type: 'groupNodes', kind: 'group', ids: ['probe'] });
    ok(editor, { type: 'deleteNodes', ids: ['stack'] });
    ok(editor, { type: 'paste', text });
    const caches = spies.flatMap((spy) => spy.mock.contexts as unknown as { text?: object }[]);
    expect(new Set(caches).size).toBeGreaterThan(1);
    expect(caches.filter(({ text }) => text === undefined)).toEqual([]);
  });

  it('a command without an expansion cache measures with its layouter', () => {
    const document = withProbe(SOURCES, 'stack', [write('A longer label', 'label')]);
    const layouts = new TextLayoutCache(createFakeTextLayout());
    const layout = (node: TextNodeV8) => layouts.layout(node);
    const wanted = frameIn(expansionOf(document), 'badge');
    const alone = expandInstance(document, 'probe', undefined, layout);
    expect(alone?.ok === true && frameIn(alone.expansion, 'badge')).toEqual(wanted);
    const ids = createCounterIdSource('n');
    const result = applyEdit(
      document,
      { type: 'detachInstances', ids: ['probe'] },
      { ids, activePage: 'page-1', layout },
    );
    if (!result.ok) throw new Error(result.code);
    const badge = result.created
      .map((id) => result.document.nodes[id]!)
      .concat(result.touched.map((id) => result.document.nodes[id]!))
      .find((node) => node?.name === 'badge');
    expect(badge?.frame).toMatchObject({ x: wanted[0] });
  });

  it('a load and a check measure nothing', () => {
    const port = createFakeTextLayout();
    const document = withProbe(SOURCES, 'stack', [write('A longer label', 'label')]);
    const editor = createEditor({ document, textLayout: port });
    ok(editor, { type: 'setNodeProps', id: 'probe', props: { opacity: 0.5 } });
    expect(port.layoutCalls).toBe(0);
  });
});

/** A fake port whose glyphs of a family are `factors[family]` times as large. */
function scaled(factors: Record<string, number>) {
  const inner = createFakeTextLayout({ changedSince: true });
  const port: TextLayoutPort = {
    portVersion: 0,
    get generation() {
      return inner.generation;
    },
    layout: (request) =>
      inner.layout({
        ...request,
        runs: request.runs.map((run) => ({ ...run, size: run.size * (factors[run.family] ?? 1) })),
      }),
    subscribe: (listener) => inner.subscribe(listener),
    changedSince: (since) => inner.changedSince!(since),
  };
  return { port, inner, factors };
}

/** `change` in another font family. */
const inFamily = (instance: object, family: string): object => {
  const { textOverrides } = instance as { textOverrides: Record<string, { runs: object[] }> };
  return {
    ...instance,
    textOverrides: Object.fromEntries(
      Object.entries(textOverrides).map(([key, { runs }]) => [
        key,
        { runs: runs.map((run) => ({ ...run, family })) },
      ]),
    ),
  };
};

/** `absolute` with a text of 49,900 beside a nested instance that fills the rest of a row. */
function wideRow(): DocumentV8 {
  const { arow, alabel, btn, bS, aword } = SOURCES.nodes;
  const absolute = { ...SOURCES.nodes.absolute!, children: ['arow'] };
  const place = { layoutPosition: undefined, layoutLimits: undefined };
  const nodes = {
    absolute,
    arow: {
      ...arow,
      children: ['alabel', 'fill'],
      frame: box(0, 0, 50000, 20),
      autoLayout: {
        direction: 'horizontal',
        gap: 0,
        padding: [0, 0, 0, 0],
        primaryAlign: 'start',
        counterAlign: 'start',
      },
      layoutSizing: { horizontal: 'fixed', vertical: 'fixed' },
    },
    alabel: { ...alabel, frame: box(0, 0, 49900, 20), runs: runsOf('x'.repeat(4990)) },
    fill: {
      ...btn,
      ...place,
      id: 'fill',
      name: 'fill',
      parent: 'arow',
      symbol: 'dot',
      propertyRefs: undefined,
      frame: box(49900, 0, 100, 1),
      layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
    },
    dot: {
      ...bS,
      variant: undefined,
      id: 'dot',
      name: 'dot',
      parent: 'page-1',
      frame: box(0, 0, 1, 1),
      children: ['word'],
    },
    word: {
      ...aword,
      id: 'word',
      name: 'word',
      parent: 'dot',
      frame: box(0, 0, 1, 1),
      sizing: 'fixed',
    },
  };
  return loaded({
    ...SOURCES,
    pages: [{ ...SOURCES.pages[0], children: ['absolute', 'dot'] }],
    nodes,
  });
}

describe('V124-A08 a new text layout generation', () => {
  const document = loaded(
    withNodes(SOURCES, {
      page: { ...inFamily(probe(SOURCES, 'stack', [write('Longer', 'label')]), 'A'), id: 'page' },
      deep: {
        ...inFamily(probe(SOURCES, 'card', [write('Pay', 'btn', 'SLabel')]), 'A'),
        id: 'deep',
      },
      other: { ...inFamily(probe(SOURCES, 'stack', [write('Longer', 'label')]), 'B'), id: 'other' },
      bare: { ...probe(SOURCES, 'stack', [hide('icon')]), id: 'bare' },
    }),
  );
  const sent = ({ renderer }: ReturnType<typeof open>, from: number) =>
    renderer.calls.slice(from).flatMap((call) => {
      if (call.method !== 'applyChanges') throw new Error(call.method);
      expect(call.result.status).toBe('applied');
      const { inserted, updated, removed } = call.input;
      expect([inserted, removed]).toEqual([[], []]);
      return updated.map(({ id }) => id);
    });

  it('draws again the instances whose measured text changed, at every level', () => {
    const { port, inner, factors } = scaled({});
    const seen = open(document, port);
    expectFresh(seen, port);
    const before = documentOf(seen.editor);
    const held = ['page', 'deep', 'other', 'bare'].map((id) =>
      expansionOf(before, seen.expansions, id),
    );
    const from = seen.renderer.calls.length;
    seen.events.length = 0;
    factors.A = 2;
    inner.bump(['A']);
    const ids = sent(seen, from);
    // The label, the layer beside it and the frames around them; inside the card too.
    for (const id of ['label', 'badge']) expect(ids).toContain(expandedId('page', id));
    for (const id of ['row', 'col']) {
      expect(ids).toContain(frameContentId(expandedId('page', id)));
    }
    const button = expandedId('deep', 'btn');
    expect(ids).toContain(expandedId(button, 'SLabel'));
    expect(ids).toContain(frameContentId(expandedId(button, 'SRow')));
    expect(ids.filter((id) => /^(other|bare)/.test(id))).toEqual([]);
    expect(seen.events).toEqual([{ type: 'session', field: 'textLayout' }]);
    expect(documentOf(seen.editor)).toBe(before);
    const shown = (id: string) => expansionOf(before, seen.expansions, id);
    expect(frameIn(shown('page'), 'label')).toEqual([33, 2, 120, 40]);
    expect(frameIn(shown('deep'), 'btn', 'SLabel').slice(2)).toEqual([60, 40]);
    expect(shown('page')).not.toBe(held[0]);
    // The one without a measured text is not expanded again.
    expect(shown('bare')).toBe(held[3]);
    expectFresh(seen, port);
  });

  it('sends nothing for an instance whose result is equal', () => {
    const { port, inner } = scaled({});
    const seen = open(document, port);
    const from = seen.renderer.calls.length;
    // No text names the family.
    inner.bump(['Nobody']);
    expect(seen.renderer.calls.length).toBe(from);
    // The font is another one with the same measures: the texts alone are sent.
    inner.bump(['A']);
    const button = expandedId('deep', 'btn');
    expect(sent(seen, from).sort()).toEqual(
      [expandedId('page', 'label'), expandedId(button, 'SLabel')].sort(),
    );
    expectFresh(seen, port);
  });

  it('expands again only what measured a text', () => {
    const { port, inner } = scaled({});
    const kept = loaded(
      withNodes(SOURCES, {
        bare: { ...probe(SOURCES, 'stack', [hide('icon')]), id: 'bare' },
        // Nothing reads the box of this text (V124-Q7).
        free: { ...probe(SOURCES, 'stack', [write('Free text', 'loose')]), id: 'free' },
      }),
    );
    const { expansions, renderer } = open(kept, port);
    const { computed, layouts } = expansions;
    const from = renderer.calls.length;
    inner.bump(null);
    expect(renderer.calls.length).toBe(from + 1);
    expect([expansions.computed, expansions.layouts, expansions.measures]).toEqual([
      computed,
      layouts,
      0,
    ]);
  });

  it('judges again an instance that a measured text made fall back', () => {
    // A row of 50,000: what the text leaves goes to a nested instance, whose text grows with it
    // past the bound when that is more than about 42,000.
    const base = wideRow();
    const changes = [write('x'.repeat(100), 'alabel')];
    const { port, inner, factors } = scaled({ A: 1 });
    const start = withProbe(base, 'absolute', []);
    const seeded = loaded(
      withNodes(start, { probe: inFamily(probe(base, 'absolute', changes), 'A') }),
    );
    const seen = open(seeded, port);
    const text = () => frameIn(expansionOf(documentOf(seen.editor), seen.expansions), 'alabel')[2];
    expect(seen.expansions.fallbacks).toBe(1);
    expect(text()).toBe(49900);
    factors.A = 20;
    inner.bump(['A']);
    expect(text()).toBe(20000);
    expect(seen.expansions.fallbacks).toBe(1);
    expectFresh(seen, port);
    factors.A = 1;
    inner.bump(['A']);
    expect(text()).toBe(49900);
    expect(seen.expansions.fallbacks).toBe(2);
    expectFresh(seen, port);
  });

  it('keeps the document and generation of a run whose measure raises the generation', () => {
    const { port: plain, inner } = scaled({});
    let armed = false;
    const port: TextLayoutPort = Object.create(plain, {
      layout: {
        value: (request: Parameters<TextLayoutPort['layout']>[0]) => {
          const result = plain.layout(request);
          if (armed) {
            armed = false;
            inner.bump(null);
          }
          return result;
        },
      },
    }) as TextLayoutPort;
    // The one instance: the scoped walk of a change is compared with a whole one (E26-A09), which
    // would read any other in the new generation.
    const single = loaded(withNodes(SOURCES, { page: document.nodes.page! }));
    const seen = open(single, port);
    armed = true;
    ok(seen.editor, {
      type: 'setInstanceText',
      id: 'page',
      node: 'label',
      runs: runsOf('Quite another label'),
    });
    expect(armed).toBe(false);
    expectFresh(seen, port);
    // Outside a projection the listener reads the cache at once, inside the run.
    armed = true;
    const third = { ...probe(SOURCES, 'stack', [write('The third', 'label')]), id: 'page' };
    const other = loaded(withNodes(documentOf(seen.editor), { page: third }));
    const shown = expansionOf(other, seen.expansions, 'page');
    expect(armed).toBe(false);
    expect(geometry(shown)).toEqual(geometry(expansionOf(other, undefined, 'page')));
    const computed = seen.expansions.computed;
    // It was measured in the generation before, so it is made again.
    expect(geometry(expansionOf(other, seen.expansions, 'page'))).toEqual(geometry(shown));
    expect(seen.expansions.computed).toBeGreaterThan(computed);

    // The document of the run has another component to swap in than the editor's, which shows it on
    // the page and on one that is not drawn. The run leaves neither document the other's sources.
    const card = (id: string, text: string) => ({
      ...probe(SOURCES, 'card', [swap('bL', 'btn'), write(text, 'btn', 'LLabel')]),
      id,
    });
    const later = { ...card('later', 'Later'), parent: 'page-2' };
    const second = { id: 'page-2', name: 'Page 2', children: ['later'] };
    const start = loaded({
      ...SOURCES,
      pages: [{ ...SOURCES.pages[0], children: [...SOURCES.pages[0]!.children, 'first'] }, second],
      nodes: { ...SOURCES.nodes, first: card('first', 'First'), later },
    });
    const nested = open(start, port);
    const drawnFrom = documentOf(nested.editor);
    const wider = withNodes(drawnFrom, {
      page: card('page', 'Fourth text'),
      LIcon: { ...SOURCES.nodes.LIcon, frame: box(9, 13, 30, 12) },
    });
    armed = true;
    const inside = expansionOf(wider, nested.expansions, 'page');
    expect(armed).toBe(false);
    expect(geometry(inside)).toEqual(geometry(expansionOf(wider, undefined, 'page')));
    for (const document of [wider, drawnFrom]) {
      expect(geometry(expansionOf(document, nested.expansions, 'later'))).toEqual(
        geometry(expansionOf(document, undefined, 'later')),
      );
    }
  });
});
