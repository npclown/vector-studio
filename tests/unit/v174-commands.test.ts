import {
  serializeDocument,
  validateDocument,
  type DocumentV8,
  type SectionNode,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import { documentOf, fails, nodeOf, ok, oneStep, symbol } from '../support/v122-nested.js';
import { box, fill, pathSpec, shadow, stroke } from '../support/v129-documents.js';
import { press, select } from '../support/v145-input.js';
import { BLUE, documentWith, frame, RED, rect } from '../support/v153-colours.js';
import { drawing } from '../support/v129-oracle.js';
import {
  expectOracle,
  PLACES,
  placesDocument,
  projected,
  section,
  studioEditor,
} from '../support/v174-sections.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), unit U1, criterion A09 as far as the
// commands exist: what refuses a section (C4, K3), what no command stores (K1), and the commands
// that take a section as they take a frame.

type Case = readonly [name: string, command: (ids: readonly string[]) => object];

const GRID = { type: 'grid', size: 8, color: BLUE, visible: true };
/** K3: `editor.invalid-command` at the section's place in `ids`. */
const VALUES: readonly Case[] = [
  ['opacity', (ids) => ({ type: 'setStyle', ids, style: { opacity: 0.5 } })],
  ['a blend mode', (ids) => ({ type: 'setStyle', ids, style: { blendMode: 'multiply' } })],
  ['corner radii', (ids) => ({ type: 'setStyle', ids, style: { cornerRadii: [1, 1, 1, 1] } })],
  ['corner smoothing', (ids) => ({ type: 'setStyle', ids, style: { cornerSmoothing: 0.5 } })],
  ['clip content', (ids) => ({ type: 'setStyle', ids, style: { clipContent: false } })],
  ['a fill beside opacity', (ids) => ({ type: 'setStyle', ids, style: { opacity: 1, fills: [] } })],
  ['a new effect', (ids) => ({ type: 'addEffect', ids, kind: 'dropShadow' })],
  ['an effect', (ids) => ({ type: 'setEffect', ids, index: 0, patch: { visible: false } })],
  ['an effect less', (ids) => ({ type: 'removeEffect', ids, index: 0 })],
  ['the ratio lock', (ids) => ({ type: 'setAspectLock', ids, lock: true })],
  ['the ratio unlock', (ids) => ({ type: 'setAspectLock', ids, lock: false })],
  ['auto layout', (ids) => ({ type: 'setLayout', ids, autoLayout: { gap: 4 } })],
  ['no auto layout', (ids) => ({ type: 'setLayout', ids, autoLayout: null })],
  ['a sizing', (ids) => ({ type: 'setLayout', ids, layoutSizing: { horizontal: 'fixed' } })],
  ['a position', (ids) => ({ type: 'setLayout', ids, layoutPosition: 'absolute' })],
  ['auto layout off', (ids) => ({ type: 'removeAutoLayout', ids })],
  ['a mode', (ids) => ({ type: 'setNodeVariableMode', ids, mode: 'dark' })],
  ['no mode', (ids) => ({ type: 'setNodeVariableMode', ids, mode: null })],
  ['a rotation', (ids) => ({ type: 'rotateNodes', ids, angle: 1 })],
  ['a flip', (ids) => ({ type: 'flipNodes', ids, axis: 'horizontal' })],
  ['a scale', (ids) => ({ type: 'scaleNodes', ids, factor: 2 })],
  ['a fit', (ids) => ({ type: 'fitFrames', ids })],
  ['an effect style', (ids) => ({ type: 'updateEffectStyle', id: 'soft', ids })],
];
/** C4: `editor.invalid-parent` at `/ids`. */
const PARENTS: readonly Case[] = [
  ['a group', (ids) => ({ type: 'groupNodes', ids, kind: 'group' })],
  ['a mask group', (ids) => ({ type: 'groupNodes', ids, kind: 'maskGroup' })],
  ['a frame', (ids) => ({ type: 'groupNodes', ids, kind: 'frame' })],
  ['a component', (ids) => ({ type: 'createSymbol', ids })],
  ['a set', (ids) => ({ type: 'combineAsVariants', ids })],
  ['a boolean', (ids) => ({ type: 'booleanNodes', ids, op: 'union' })],
  ['an auto layout wrap', (ids) => ({ type: 'addAutoLayout', ids })],
  ['a flattening', (ids) => ({ type: 'flattenNodes', ids })],
  ['stroke outlines', (ids) => ({ type: 'outlineStrokes', ids })],
];

/** Two sections beside a rectangle, a component and a frame with a stroke and an effect. */
const beside = (): DocumentV8 => {
  const document = documentWith({
    one: rect(undefined, { stroke: stroke(2), effects: [shadow()] }),
    ...{ button: symbol({}, { fills: [], stroke: null }), path: pathSpec() },
    area: section({ in: section({}, box(10, 10, 20, 20)), low: rect() }),
    late: frame({ inFrame: rect() }, { effects: [shadow()] }),
  });
  return {
    ...document,
    effectStyles: [{ id: 'soft', name: 'Soft', effects: [shadow()] }],
  } as DocumentV8;
};
const refuses = (command: object, code: string, at: string) => {
  const editor = studioEditor(beside());
  const { undoDepth } = editor.getSnapshot().history;
  fails(editor, command as Command, code, at);
  expect(editor.getSnapshot().history.undoDepth).toBe(undoDepth);
};

describe('V174-A09 what refuses a section', () => {
  it.each(VALUES)('a value it cannot hold: %s (K3)', (_name, command) => {
    refuses(command(['area']), 'editor.invalid-command', '/ids/0');
    refuses(command(['one', 'area', 'late']), 'editor.invalid-command', '/ids/1');
    refuses(command(['late', 'button', 'in']), 'editor.invalid-command', '/ids/2');
  });

  it.each(PARENTS)('a parent it cannot have: %s (C4)', (name, command) => {
    refuses(command(['area', 'late']), 'editor.invalid-parent', '/ids');
    refuses(command(['button', 'area']), 'editor.invalid-parent', '/ids');
    // A set and a boolean need two layers, which they check before.
    const alone = name !== 'a set' && name !== 'a boolean';
    if (alone) refuses(command(['area']), 'editor.invalid-parent', '/ids');
  });

  it('props it lacks, at their key (K3)', () => {
    const lacks: object[] = [
      { opacity: 0.5 },
      { blendMode: 'multiply' },
      { layoutGrids: [GRID] },
      { cornerRadii: [1, 1, 1, 1] },
    ];
    for (const props of lacks) {
      const command = { type: 'setNodeProps', id: 'area', props };
      refuses(command, 'editor.invalid-command', `/props/${Object.keys(props)[0]!}`);
    }
    const shape = { kind: 'polygon', sides: 5 };
    const editor = studioEditor(beside());
    const answer = (id: string) => editor.execute({ type: 'setNodeShape', id, shape } as Command);
    expect(answer('area')).toEqual(answer('late'));
    expect(answer('area').ok).toBe(false);
  });

  it('a binding of a key outside its four (K3)', () => {
    for (const key of ['opacity', 'cornerRadius', 'width', 'gap']) {
      const command = { type: 'bindProperty', ids: ['area'], key, ref: { variable: 'see' } };
      refuses(command, 'editor.invalid-command', '/key');
    }
  });

  it('a move into what is no ground (C4)', () => {
    for (const parent of ['late', 'button']) {
      for (const ids of [['area'], ['one', 'area']]) {
        const command = { type: 'moveNodes', ids, parent, index: 0 };
        refuses(command, 'editor.invalid-parent', '/parent');
      }
    }
    const editor = studioEditor(beside());
    oneStep(editor, { type: 'moveNodes', ids: ['one', 'late'], parent: 'in', index: 0 });
    oneStep(editor, { type: 'moveNodes', ids: ['in'], parent: 'page-1', index: 0 });
    expectOracle(documentOf(editor));
  });

  it('a value that a command has no case for (K1)', () => {
    // No command writes one, so the draft is asked itself.
    const document = beside();
    const turned = (more: object) => {
      const draft = new Draft(document);
      draft.setChecked({ ...document.nodes.area!, ...more });
      return draft.finish(() => null);
    };
    expect(turned({ rotation: 1 })).toEqual({
      ...{ ok: false, code: 'document.invalid-field', path: '/nodes/area/rotation' },
    });
    expect(turned({ name: 'Other' })).toHaveProperty('nodes.area.name', 'Other');
  });

  it('a rotation by setFrames (E7)', () => {
    const { frame: held } = box(5, 5, 50, 50);
    const entry = (id: string, rotation: number) => ({ id, frame: held, rotation });
    const frames = [entry('one', 1), entry('area', 1)];
    refuses({ type: 'setFrames', frames }, 'editor.invalid-command', '/frames/1/rotation');
    const editor = studioEditor(beside());
    ok(editor, { type: 'setFrames', frames: [entry('one', 1), entry('area', 0)] });
    // What is no finite number is refused as on any layer.
    for (const rotation of [Number.NaN, Infinity, '1' as unknown as number]) {
      const bad = { type: 'setFrames', frames: [entry('area', rotation)] };
      refuses(bad, 'document.invalid-field', '/nodes/area/rotation');
    }
  });
});

describe('V174-A09 what takes a section as it takes a frame', () => {
  const TAKES: readonly (readonly [string, object])[] = [
    ['its name', { type: 'setNodeProps', id: 'outer', props: { name: 'Area' } }],
    ['its fills', { type: 'setStyle', ids: ['outer', 'free'], style: { fills: [fill(0.3)] } }],
    ['a stroke', { type: 'setStyle', ids: ['inner'], style: { stroke: stroke(3) } }],
    ['one more fill', { type: 'addFill', ids: ['outer', 'card'] }],
    ['the lock', { type: 'setLayerState', ids: ['outer'], locked: true }],
    ['the eye', { type: 'setLayerState', ids: ['inner'], visible: false }],
    [
      'export settings',
      { type: 'setExportSettings', ids: ['outer'], settings: [{ format: 'pdf' }] },
    ],
    ['a style', { type: 'bindProperty', ids: ['outer'], key: 'fill', ref: { style: 'brand' } }],
    ['another order', { type: 'reorderNodes', ids: ['outer'], op: 'back' }],
    ['a nudge', { type: 'nudgeNodes', ids: ['inner', 'dot'], dx: 3, dy: 4 }],
    ['a delete', { type: 'deleteNodes', ids: ['inner'] }],
    ['a duplicate', { type: 'duplicateNodes', ids: ['outer'] }],
    ['a duplicate inside', { type: 'duplicateNodes', ids: ['inner', 'leaf'] }],
    ['a copy of the page', { type: 'duplicatePage', id: 'page-1' }],
    ['an alignment', { type: 'alignNodes', ids: ['inner', 'dot'], edge: 'top' }],
    ['a rectangle', { type: 'createRectangle', parent: 'inner', frame: box(0, 0, 9, 9).frame }],
  ];

  it.each(TAKES)('%s', (_name, command) => {
    const editor = studioEditor(placesDocument());
    oneStep(editor, command as Command);
    const document = documentOf(editor);
    expect(validateDocument(JSON.parse(serializeDocument(document))).ok).toBe(true);
    expectOracle(document);
    const held = drawing(editor);
    expect(held.scene().rootOrder).toEqual(
      projected(document, editor.query({ type: 'activePage' })).rootOrder,
    );
  });

  it('a duplicate holds copies of everything in it, right above it', () => {
    const editor = studioEditor(placesDocument());
    const [copy] = ok(editor, { type: 'duplicateNodes', ids: ['outer'], offset: { x: 5, y: 6 } });
    const { pages, nodes } = documentOf(editor);
    expect(pages[0]!.children).toEqual(['free', 'outer', copy]);
    expect(nodes[copy!]).toMatchObject({ type: 'section', frame: { x: 305, y: 206 } });
    expect(Object.keys(nodes)).toHaveLength(7 + 6);
  });

  it('an instance made in it has the page place that was asked for', () => {
    const editor = studioEditor(
      documentWith({ ...PLACES(), button: symbol({}, { fills: [], stroke: null }) }),
    );
    const { frame: asked } = box(520, 370, 10, 10);
    const made = { type: 'createInstance', symbol: 'button', parent: 'inner', frame: asked };
    const [id] = oneStep(editor, made as Command);
    expect(nodeOf(editor, id!)).toMatchObject({
      parent: 'inner',
      frame: box(20, 20, 10, 10).frame,
    });
    expect(boundsOf(documentOf(editor), [id!])).toEqual(asked);
  });

  it('a pasted style gives it the fills and the strokes alone', () => {
    const editor = studioEditor(
      documentWith({
        from: rect(BLUE, { opacity: 0.4, stroke: stroke(5), effects: [shadow()] }),
        ...{ to: rect(), area: section({}) },
      }),
    );
    const before = nodeOf(editor, 'area');
    ok(editor, { type: 'copyStyle', id: 'from' });
    oneStep(editor, { type: 'pasteStyle', ids: ['area', 'to'] });
    const { fills, stroke: line } = nodeOf(editor, 'from') as { fills: unknown; stroke: unknown };
    expect(nodeOf(editor, 'area')).toEqual({ ...before, fills, stroke: line });
    expect(nodeOf(editor, 'to')).toMatchObject({ opacity: 0.4, effects: [shadow()] });
    // And from a section to a rectangle.
    ok(editor, { type: 'copyStyle', id: 'area' });
    ok(editor, { type: 'pasteStyle', ids: ['to'] });
    expect(nodeOf(editor, 'to')).toMatchObject({ fills });
  });
});

describe('V174-A09 the keys (K3)', () => {
  const KEYS = [
    ['the opacity keys', '5', 'Digit5', []],
    ['the flip keys', 'H', 'KeyH', ['shift']],
  ] as const;
  it.each(KEYS)('%s do nothing to a section and act on the others', (_name, key, code, held) => {
    const editor = studioEditor(placesDocument());
    const before = documentOf(editor);
    select(editor, 'outer');
    press(editor, { key, code }, ...held);
    expect(documentOf(editor)).toBe(before);
    select(editor, 'free', 'outer');
    press(editor, { key, code }, ...held);
    expect(nodeOf(editor, 'outer')).toBe(before.nodes.outer);
    if (key === '5') expect(nodeOf(editor, 'free').opacity).toBe(0.5);
  });

  it.each(['rotate90', 'fitFrame', 'flip'])('the action %s leaves it alone', (action) => {
    const editor = studioEditor(placesDocument());
    const before = documentOf(editor);
    select(editor, 'outer');
    const args: Record<string, object> = {
      rotate90: { args: { direction: 'right' } },
      flip: { args: { axis: 'horizontal' } },
    };
    ok(editor, { type: 'runAction', action, ...args[action] });
    expect(documentOf(editor)).toBe(before);
  });
});

describe('V174-A09 the clipboard (C4, C5)', () => {
  const copied = (id: string) => {
    const editor = studioEditor(placesDocument());
    ok(editor, { type: 'copy', ids: [id] });
    return editor;
  };
  const sections = (editor: Editor) =>
    Object.values(documentOf(editor).nodes).filter(({ type }) => type === 'section').length;

  it('a copied section pastes on the page with its subtree', () => {
    const editor = copied('outer');
    const [root] = oneStep(editor, { type: 'paste' });
    expect(nodeOf(editor, root!)).toMatchObject({ type: 'section', parent: 'page-1' });
    expect(sections(editor)).toBe(4);
    expectOracle(documentOf(editor));
  });

  it('into another file it brings the styles and variables it is bound to (V-157)', () => {
    const red = [{ ...fill(0), paint: RED }];
    const from = studioEditor(
      documentWith({
        area: section(
          {
            in: section({ dot: rect() }, { fills: red, bindings: { fill: { variable: 'ink' } } }),
          },
          { fills: red, bindings: { fill: { style: 'brand' } }, locked: true },
        ),
      }),
    );
    ok(from, { type: 'copy', ids: ['area'] });
    const text = from.query({ type: 'clipboard' })!;
    const empty = {
      ...{ schemaVersion: 8, id: 'other', nodes: {} },
      pages: [{ id: 'page-1', name: 'Page 1', children: [] }],
    } as unknown as DocumentV8;
    const into = studioEditor(empty);
    const [root] = oneStep(into, { type: 'paste', text });
    const pasted = documentOf(into);
    expect(validateDocument(JSON.parse(serializeDocument(pasted))).ok).toBe(true);
    const [style] = pasted.colorStyles!;
    const [variable] = pasted.variables!.items;
    expect([style!.name, variable!.name]).toEqual(['Brand', 'Ink']);
    const outer = nodeOf(into, root!);
    expect(outer).toMatchObject({ type: 'section', bindings: { fill: { style: style!.id } } });
    const inner = nodeOf(into, (outer as SectionNode).children[0]!);
    expect(inner).toMatchObject({
      ...{ type: 'section', parent: root, bindings: { fill: { variable: variable!.id } } },
    });
    expectOracle(pasted);
  });

  it('a pasted text with a section that has a wrong value is refused whole', () => {
    const editor = copied('outer');
    const text = editor.query({ type: 'clipboard' })!;
    const cut = text.indexOf('\n');
    const wrong: Record<string, unknown> = {
      ...{ opacity: 0.5, rotation: 1, blendMode: 'normal', clipContent: true, layout: {} },
      ...{ effects: [shadow()], bindings: { opacity: { variable: 'see' } } },
    };
    for (const [key, value] of Object.entries(wrong)) {
      const held = JSON.parse(text.slice(cut)) as { nodes: Record<string, { type: string }> };
      for (const node of Object.values(held.nodes)) {
        if (node.type === 'section') Object.assign(node, { [key]: value });
      }
      const before = documentOf(editor);
      const result = editor.execute({
        type: 'paste',
        text: `${text.slice(0, cut)}\n${JSON.stringify(held)}`,
      });
      expect(result, key).toMatchObject({ ok: false, code: 'document.invalid-field' });
      expect(result.ok ? '' : result.path, key).toMatch(new RegExp(`^/nodes/[^/]+/${key}`, 'u'));
      expect(documentOf(editor)).toBe(before);
    }
  });

  it('a copy out of a section lands at its page place, in this file and in another', () => {
    const other = () => studioEditor(documentWith({ alone: rect() }));
    for (const id of ['inner', 'dot', 'card']) {
      const from = copied(id);
      const source = documentOf(from);
      const text = from.query({ type: 'clipboard' })!;
      for (const into of [from, other()]) {
        const [root] = ok(into, { type: 'paste', text });
        expect(nodeOf(into, root!).parent).toBe('page-1');
        expect(boundsOf(documentOf(into), [root!]), id).toEqual(boundsOf(source, [id]));
        const held = nodeOf(into, root!);
        if (held.type !== 'section') continue;
        const [leaf] = held.children;
        expect(boundsOf(documentOf(into), [leaf!])).toEqual(boundsOf(source, ['leaf']));
      }
    }
  });

  it('no paste gives a section a frame as its parent', () => {
    const editor = copied('inner');
    select(editor, 'card');
    const [root] = oneStep(editor, { type: 'paste' });
    expect(nodeOf(editor, root!)).toMatchObject({ type: 'section', parent: 'outer' });
  });

  it('a section replaces a layer on a ground and none in a frame', () => {
    const editor = copied('inner');
    fails(
      ...([editor, { type: 'pasteReplace', ids: ['free', 'inside'] }] as const),
      ...(['editor.invalid-parent', '/ids/1'] as const),
    );
    const [root] = oneStep(editor, { type: 'pasteReplace', ids: ['dot'] });
    expect(nodeOf(editor, root!)).toMatchObject({ type: 'section', parent: 'outer' });
  });

  it('a layer pasted over one in a section takes its place on the page', () => {
    const editor = copied('free');
    const [root] = oneStep(editor, { type: 'pasteReplace', ids: ['dot'] });
    const bounds = boundsOf(documentOf(editor), [root!])!;
    const old = boundsOf(placesDocument(), ['dot'])!;
    expect([bounds.x, bounds.y]).toEqual([old.x, old.y]);
    expect(Object.keys(PLACES())).toEqual(['free', 'outer']);
  });
});
