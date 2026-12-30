import { writeFileSync } from 'node:fs';
import {
  overridePath,
  type DocumentV8,
  type InstanceNodeV8,
  type Stroke,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { documentOf, nodeOf, ok, symbol } from '../support/v122-nested.js';
import { expansionOf, loaded, withNodes } from '../support/v124-layout.js';
import { fresh, freshCache, onStage, settled as oracleHolds } from '../support/v147-instances.js';
import {
  BASELINE,
  box,
  editorOf,
  frameOf,
  HUG,
  laidOut,
  row,
  settled,
  stroke,
  words,
} from '../support/v169-layout.js';
import { SOURCES, sources, sourcesFile, sourcesText } from '../support/v169-sources.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), section 7: the
// three settings inside instances (V169-A06).

if (process.env.V169_FIXTURES === '1') writeFileSync(sourcesFile, sourcesText());

const inside = (width: number, more: object = {}) =>
  stroke(width, { align: 'inside', ...more }) as unknown as Stroke;

/** `SOURCES` with instance `i` of `of`, as large as that, and `more`. */
function placed(of: string, more: object = {}): DocumentV8 {
  const document = SOURCES();
  const { width, height } = document.nodes[of]!.frame;
  const node = {
    ...{ id: 'i', name: 'i', parent: 'page-1', type: 'instance', symbol: of },
    frame: box(50, 600, width, height),
    ...{ rotation: 0, opacity: 1, visible: true, effects: [], blendMode: 'passThrough' },
    constraints: { horizontal: 'start', vertical: 'start' },
    textOverrides: {},
    ...more,
  };
  return loaded(withNodes(document, { i: node }));
}

/** One change that an instance makes, and the same as an edit of the component itself. */
type Change = Readonly<{ at: readonly string[] }> &
  (
    | Readonly<{ text: string; size: number }>
    | Readonly<{ visible: boolean }>
    | Readonly<{ stroke: Stroke }>
    | Readonly<{ symbol: string }>
  );
const runs = (text: string, size: number) => [
  { text, family: 'Inter', size, color: { r: 0, g: 0, b: 0, a: 1 } },
];
const override = (change: Change): Command => {
  const node = overridePath(change.at);
  if ('text' in change) {
    return {
      type: 'setInstanceText',
      id: 'i',
      node,
      runs: runs(change.text, change.size),
    };
  }
  const { at: _at, ...props } = change;
  void _at;
  return { type: 'setInstanceOverride', id: 'i', node, props };
};
function direct(document: DocumentV8, change: Change): readonly Command[] {
  const id = change.at.at(-1)!;
  if ('visible' in change) return [{ type: 'setLayerState', ids: [id], visible: change.visible }];
  if ('symbol' in change) return [{ type: 'swapInstance', id, symbol: change.symbol }];
  if ('stroke' in change)
    return [{ type: 'setStyle', ids: [id], style: { stroke: change.stroke } }];
  const node = document.nodes[id]!;
  const end = node.type === 'text' ? node.runs[0]!.text.length : 0;
  return [
    { type: 'setText', id, start: 0, end, text: change.text },
    {
      ...{ type: 'setTextStyle', id, start: 0, end: change.text.length },
      style: { size: change.size },
    },
  ];
}

/** The box and visibility of each layer below instance `id`, by its path. */
function shown(document: DocumentV8, id: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const read = (expansion: ReturnType<typeof expansionOf>, above: string) => {
    for (const [key, node] of expansion.nodes) {
      const { x, y, width, height } = node.frame;
      const nested = expansion.nested.get(key);
      const size = nested?.size ?? { width, height };
      // A hidden layer keeps the place it had when it was last laid out.
      out[above + key] = node.visible ? [x, y, size.width, size.height] : 'hidden';
      if (!node.visible) continue;
      if (nested !== undefined) read(nested, `${above}${key}/`);
    }
  };
  const result = freshCache().expand(document, id);
  if (result?.ok !== true) throw new Error('no expansion');
  read(result.expansion, '');
  return out;
}

/** Instance `i` of `of` with `changes` shows what the component edited in place does. */
function equalsEdit(of: string, changes: readonly Change[], box_: object = HUG): Editor {
  const editor = editorOf(placed(of, { layoutSizing: (box_ as typeof HUG).layoutSizing }));
  for (const change of changes) ok(editor, override(change));
  const document = documentOf(editor);

  const other = editorOf(placed(of, HUG));
  for (const change of changes) {
    for (const command of direct(documentOf(other), change)) ok(other, command);
  }
  const edited = documentOf(other);
  settled(edited, 'the edited component');
  expect(frameOf(document, 'i').slice(2)).toEqual(frameOf(edited, of).slice(2));
  expect(shown(document, 'i')).toEqual(shown(edited, 'i'));
  // The instance of the edited component has the boxes of its layers.
  for (const [id, value] of Object.entries(shown(edited, 'i'))) {
    if (!id.includes('/') && value !== 'hidden') expect(value).toEqual(frameOf(edited, id));
  }
  fresh(onStage(editor), JSON.stringify(changes));
  return editor;
}

describe('V169-A06 the components', () => {
  it('are the committed file, laid out', () => {
    expect(SOURCES()).toEqual(sources());
    settled(SOURCES(), 'fixture');
    expect(Object.keys(shown(placed('card', HUG), 'i'))).toContain('go/label12');
  });
});

describe('V169-A06 an instance equals its component edited in place (X1, X2)', () => {
  const CASES: Record<string, readonly Change[]> = {
    nothing: [],
    'a longer text': [{ at: ['title'], text: 'A longer title', size: 24 }],
    'a larger text': [{ at: ['note'], text: 'note', size: 40 }],
    'a smaller text': [{ at: ['title'], text: 'Title', size: 8 }],
    'a hidden layer': [{ at: ['title'], visible: false }],
    'a hidden button': [{ at: ['go'], visible: false }],
    'a text in the button': [{ at: ['go', 'label12'], text: 'Go on', size: 36 }],
    'a swap of the button': [{ at: ['go'], symbol: 'large' }],
    'the stroke of a nested holder': [{ at: ['pane'], stroke: inside(9) }],
    'a stroke outside': [{ at: ['pane'], stroke: { ...inside(9), align: 'outside' } }],
    'the stroke of the root': [{ at: ['card'], stroke: inside(11) }],
    'several at once': [
      { at: ['card'], stroke: inside(1) },
      { at: ['note'], text: 'large note', size: 30 },
      { at: ['pane'], stroke: inside(5) },
      { at: ['left'], visible: false },
    ],
  };
  for (const [name, changes] of Object.entries(CASES)) {
    it(name, () => void equalsEdit('card', changes));
  }

  it('in a box of its own, its first layer on top', () => {
    const document = placed('card', { frame: box(0, 600, 500, 300) });
    const found = shown(document, 'i');
    // 3 of stroke and 4 of padding on each side.
    expect((found.line as number[]).slice(0, 2)).toEqual([7, 7]);
    expect((found.pane as number[])[2]).toBe(500 - 14);
    fresh(onStage(editorOf(document)), 'box');
  });

  it('has nothing to measure for its validity', () => {
    const cache = new ExpansionCache();
    const document = placed('card', {
      textOverrides: { title: { runs: runs('Other', 40) } },
      overrides: { pane: { stroke: inside(7) } },
    });
    expect(cache.levels(document, 'i')).toBeDefined();
    expect(cache.expand(document, 'i')).toMatchObject({ ok: true });
  });
});

describe('V169-A06 a baseline row around a frame that keeps its box (X2)', () => {
  it('is laid out when an override moves only the line of that frame', () => {
    const fixed = (id: string, size: number, height: number) =>
      words(id, size, { sizing: 'fixed', frame: box(0, 0, 40, height) });
    const document = loaded(
      laidOut({
        c: symbol(
          {
            line: row(BASELINE, {
              big: fixed('b', 20, 30),
              held: row({}, { small: fixed('s', 10, 30) }, { frame: box(0, 0, 50, 40) }),
            }),
          },
          { frame: box(0, 0, 400, 100) },
        ),
        i: {
          ...{ type: 'instance', symbol: 'c', textOverrides: {} },
          frame: box(0, 200, 400, 100),
        },
      }),
    );
    const top = (id: string) => (shown(documentOf(editor), 'i')[id] as number[])[1];
    const editor = editorOf(document);
    // The lines lie at 16 and 8.
    expect([top('big'), top('held')]).toEqual([0, 8]);
    ok(editor, override({ at: ['small'], text: 's', size: 30 }));
    expect([top('big'), top('held')]).toEqual([8, 0]);
    fresh(onStage(editor), 'line');
  });
});

describe('V169-A06 a stroke wide on one side, flipped', () => {
  it('has the room under the border that is drawn', () => {
    const at = (more: object) => {
      const found = shown(placed('tab', more), 'i');
      return [found.mark, found.body].map((value) => (value as number[])[0]);
    };
    // 8 of room on the left, then 10, 2 and 30, in 100.
    expect(at({})).toEqual([8, 20]);
    expect(at({ flipX: true })).toEqual([82, 50]);
    expect(at({ flipY: true })).toEqual([8, 20]);
    const wide = { overrides: { tab: { stroke: inside(20, { sides: undefined }) } } };
    expect(at({ ...wide, flipX: true })).toEqual([70, 38]);
    fresh(onStage(editorOf(placed('tab', { ...wide, flipX: true }))), 'flipped');
  });
});

describe('V169-A06 a stroke width that follows a variable', () => {
  const comfy = { variableMode: 'comfy' };
  const roomIn = (document: DocumentV8) => {
    const found = shown(document, 'i');
    return [(found.inner as number[])[0], (found.big as number[])[0]];
  };

  it('in the mode of its place', () => {
    expect(roomIn(placed('token'))).toEqual([2, 2]);
    expect(roomIn(placed('token', comfy))).toEqual([9, 9]);
    const editor = editorOf(placed('token', HUG));
    const stage = onStage(editor);
    oracleHolds(stage, 'compact');
    const [, , width, height] = frameOf(documentOf(editor), 'i');
    ok(editor, { type: 'setNodeVariableMode', ids: ['i'], mode: 'comfy' });
    oracleHolds(stage, 'comfy');
    // It hugs: two rooms wider by 7 on each side.
    expect(frameOf(documentOf(editor), 'i').slice(2)).toEqual([width + 28, height + 28]);
    ok(editor, { type: 'setNodeVariableMode', ids: ['i'], mode: null });
    ok(editor, { type: 'setVariableMode', id: 'comfy' });
    oracleHolds(stage, 'document');
    expect(frameOf(documentOf(editor), 'i').slice(2)).toEqual([width + 28, height + 28]);
  });

  it('under an override as wide as the stored stroke', () => {
    const overrides = { token: { stroke: inside(2) }, inner: { stroke: inside(2) } };
    expect(roomIn(placed('token', { ...comfy, overrides }))).toEqual([2, 2]);
    expect(roomIn(placed('token', { overrides: { inner: { stroke: inside(5) } } }))).toEqual([
      2, 5,
    ]);
    const root = { overrides: { token: { stroke: inside(2) } } };
    expect(roomIn(placed('token', { ...comfy, ...root }))).toEqual([2, 9]);
  });

  it('an instance that hugs, moved into a frame of the other mode', () => {
    const document = placed('token', HUG);
    const { i: _i, ...rest } = document.nodes;
    void _i;
    const base = loaded({ ...document, nodes: { ...rest, i: document.nodes.i } });
    const target = {
      ...(row({}, {}) as object),
      ...{ id: 'to', name: 'to', parent: 'page-1', type: 'frame', children: [] },
      ...{ rotation: 0, opacity: 1, visible: true, effects: [], fills: [], stroke: null },
      ...{ blendMode: 'passThrough', constraints: { horizontal: 'start', vertical: 'start' } },
      ...{ variableMode: 'comfy' },
      frame: box(0, 700, 400, 300),
    };
    const editor = editorOf(loaded(withNodes(base, { to: target })));
    const stage = onStage(editor);
    const [, , width, height] = frameOf(documentOf(editor), 'i');
    ok(editor, { type: 'moveNodes', ids: ['i'], parent: 'to', index: 0 });
    expect(nodeOf(editor, 'i').parent).toBe('to');
    expect(frameOf(documentOf(editor), 'i').slice(2)).toEqual([width + 28, height + 28]);
    oracleHolds(stage, 'moved');
  });
});

describe('V169-A06 a detach', () => {
  it('keeps what was shown, and stays laid out', () => {
    const editor = equalsEdit('card', [
      { at: ['title'], text: 'Longer', size: 30 },
      { at: ['pane'], stroke: inside(9) },
    ]);
    const before = shown(documentOf(editor), 'i');
    const instance = nodeOf(editor, 'i') as InstanceNodeV8;
    expect(Object.keys(instance.overrides ?? {})).toEqual(['pane']);
    ok(editor, { type: 'detachInstances', ids: ['i'] });
    const root = documentOf(editor).pages[0]!.children.at(-1)!;
    settled(documentOf(editor), 'detached');
    const { nodes } = documentOf(editor);
    const [line, pane] = (nodes[root] as unknown as { children: string[] }).children;
    expect(frameOf(documentOf(editor), line!)).toEqual(before.line);
    expect(frameOf(documentOf(editor), pane!)).toEqual(before.pane);
    expect(nodes[root]).toMatchObject({ autoLayout: { strokesInLayout: true, firstOnTop: true } });
  });
});
