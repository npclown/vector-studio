import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { RenderChangeSet } from '@vector-studio/contracts';
import {
  overridePath,
  validateNode,
  type DocumentV8,
  type Fill,
  type NodeV8,
} from '@vector-studio/model';
import type { RetainedSceneMirrorOptions } from '@vector-studio/renderer-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyEdit } from '../../packages/editor-core/src/edits.js';
import { sampleColor } from '../../packages/editor-core/src/eyedropper.js';
import {
  ExpansionCache,
  sourceAppearance,
  type Expansion,
} from '../../packages/editor-core/src/expansion.js';
import {
  buildExportScene,
  exportSceneToSvg,
  type ExportSource,
} from '../../packages/editor-core/src/export.js';
import {
  deepestHit,
  hitsAt,
  instanceLayerAt,
  instanceLayerCorners,
} from '../../packages/editor-core/src/hit-test.js';
import type { DocumentCommand, Editor, PagePoint } from '../../packages/editor-core/src/index.js';
import {
  SceneProjector,
  documentIdOf,
  type CustomProjection,
  expandedId,
  type ProjectionMemo,
  projectPage,
} from '../../packages/editor-core/src/projector.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
import { documentOf, editorOn, fixtureText, ok } from '../support/v122-nested.js';
import { entry, makeAsset } from '../support/v32-images.js';

// V-122 unit U2 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, sections
// 3 and 9): the projector, hit testing, visual bounds and the SVG and PDF writers for an instance
// inside a component. Most documents here are built without document validation and handed to `editor-core`'s functions, not to an editor.
// Every scoped change below is also run against the whole page
// (`tests/setup/e26-scoped-projection-check.ts`).

/** A card holds a button, the button holds an icon twice, once at 40 × 20 and flipped. */
const LEVELS = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, '../fixtures/v122/three-levels.json'), 'utf8'),
) as DocumentV8;
/** The page instances of the card. */
const CARDS = ['equal', 'double', 'wide', 'mirror-x', 'mirror-y'];

const PAGE = 'page-1';
const C = '\u0000content';
const BG = '\u0000background';
const BD = '\u0000border';
/** The scene ID of the copy that `ids` lead to: a page instance, then a layer per level. */
const at = (...ids: string[]) => ids.join('\u0000@');
const noCustom = () => null;
const black = { r: 0, g: 0, b: 0, a: 1 };
const green = { r: 0, g: 1, b: 0, a: 1 };
const fillOf = (paint: Fill['paint']): Fill => ({
  paint,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
});

/** `document` with some nodes changed or added, every other node object kept; undefined drops a key. */
function edited(
  document: DocumentV8,
  changes: Record<string, Record<string, unknown>>,
): DocumentV8 {
  const nodes = { ...document.nodes };
  for (const [id, change] of Object.entries(changes)) {
    const next = Object.entries({ ...nodes[id], ...change }).filter(
      ([, value]) => value !== undefined,
    );
    const result = validateNode(Object.fromEntries(next));
    if (!result.ok) throw new Error(`${id}: ${result.code} ${result.path}`);
    nodes[id] = result.node;
  }
  return { ...document, nodes };
}

const project = (document: DocumentV8, page = PAGE) => projectPage(document, page, noCustom);

const FEATURES = {
  paints: 'image',
  groupOpacity: 'supported',
  textNodes: 'supported',
  blendModes: 'supported',
} as const;

/** A projector on `document`, as an editor holds one, with what the renderer was sent. */
function projecting(
  start: DocumentV8,
  options: {
    renderer?: Partial<RetainedSceneMirrorOptions>;
    images?: boolean;
    custom?: CustomProjection;
  } = {},
) {
  const renderer = new RecordingRenderer('supported', { ...FEATURES, ...options.renderer });
  const reports: { nodeIds?: readonly string[] }[] = [];
  const expansions = new ExpansionCache();
  const port = createFakeTextLayout();
  const texts = new TextLayoutCache(port);
  const custom = options.custom ?? noCustom;
  const projector = new SceneProjector(
    renderer,
    custom,
    (event) => reports.push(event),
    expansions,
    (node) => texts.layout(node),
    false,
    false,
    options.images ?? false,
  );
  let document = start;
  projector.replace(document, PAGE);
  const changes = (): RenderChangeSet | null => {
    const call = renderer.calls[renderer.calls.length - 1];
    if (call === undefined) return null;
    if (call.method !== 'applyChanges') throw new Error(call.method);
    return call.input;
  };
  const change = (next: DocumentV8, touched: readonly string[]) => {
    document = next;
    renderer.calls.length = 0;
    projector.change(document, PAGE, touched);
    return changes();
  };
  return {
    projector,
    renderer,
    reports,
    port,
    changes,
    change,
    /** Runs `command` as an editor does. */
    run: (command: DocumentCommand) => {
      const result = applyEdit(document, command, {
        ids: () => 'new',
        activePage: PAGE,
        expansions,
      });
      if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
      return change(result.document, result.touched);
    },
    held: () => renderer.mirror.readRetainedScene()!.nodes.map((node) => node.id),
    /** The renderer holds a fresh projection of the page. */
    expectSynchronized: () => {
      const fresh = projectPage(
        document,
        PAGE,
        custom,
        new Set(),
        undefined,
        new ExpansionCache(),
        undefined,
        (node) => new TextLayoutCache(port).layout(node),
        false,
        false,
        options.images ?? false,
      );
      const scene = renderer.mirror.readRetainedScene()!;
      expect(scene.rootOrder).toEqual(fresh.rootOrder);
      expect(scene.nodes.length).toBe(fresh.nodes.size);
      for (const [id, snapshot] of fresh.nodes) expect(scene.getNode(id)).toEqual(snapshot);
    },
  };
}
const sent = (changes: RenderChangeSet | null) => ({
  inserted: (changes?.inserted ?? []).map((node) => node.id).sort(),
  updated: (changes?.updated ?? []).map((node) => node.id).sort(),
  removed: [...(changes?.removed ?? [])].sort(),
});

/**
 * `document` with every instance on the page turned into frames at every level, by the fields that
 * detaching gives (M7 contract, section 5.2). A copy's ID is its scene ID, so that the projection
 * of the result has the IDs of the instances it stands for.
 */
function flattened(document: DocumentV8): DocumentV8 {
  const nodes = { ...document.nodes };
  const expansions = new ExpansionCache();
  const flatten = (
    id: string,
    parent: string,
    node: Extract<NodeV8, { type: 'instance' }>,
    { children, nodes: copies, nested }: Expansion,
  ) => {
    const source = document.nodes[node.symbol] as Extract<NodeV8, { type: 'symbol' }>;
    for (const [key, copy] of copies) {
      const own = expandedId(id, key);
      const above = copy.parent === source.id ? id : expandedId(id, copy.parent);
      if (copy.type === 'instance') flatten(own, above, copy, nested.get(key)!);
      else {
        nodes[own] = {
          ...copy,
          id: own,
          parent: above,
          ...('children' in copy
            ? { children: copy.children.map((child) => expandedId(id, child)) }
            : {}),
        };
      }
    }
    nodes[id] = {
      id,
      name: node.name,
      parent,
      frame: node.frame,
      rotation: node.rotation,
      constraints: node.constraints,
      opacity: node.opacity * source.opacity,
      visible: node.visible,
      type: 'frame',
      children: children.map((child) => expandedId(id, child)),
      ...sourceAppearance(node, source),
      effects: node.effects.length > 0 ? node.effects : source.effects,
      blendMode: node.blendMode,
      ...(source.clipContent === false ? { clipContent: false } : {}),
    };
  };
  for (const [id, node] of Object.entries(document.nodes)) {
    if (node.type !== 'instance') continue;
    const result = expansions.expand(document, id);
    if (result?.ok !== true) throw new Error(id);
    flatten(id, node.parent, node, result.expansion);
  }
  return { ...document, nodes };
}

const shadow = (more: object) => ({
  kind: 'dropShadow',
  visible: true,
  color: black,
  offsetX: 3,
  offsetY: 5,
  radius: 4,
  ...more,
});
/** The fixture with a look of its own on each level. */
const STYLED = edited(LEVELS, {
  // The icon shows its content outside its box, on every side of the button and the card.
  icon: { clipContent: false, opacity: 0.8 },
  'icon-dot': { frame: { x: -30, y: -25, width: 90, height: 6 } },
  button: { clipContent: false, cornerRadii: [2, 4, 6, 8], opacity: 0.5 },
  'button-label': { visible: false },
  'button-icon': { rotation: Math.PI / 6, opacity: 0.5, blendMode: 'multiply' },
  'button-badge': {
    overrides: {
      icon: { stroke: { ...stroke(), width: 6 } },
      'icon-dot': { fills: [fillOf(green), { ...fillOf(black), opacity: 0.25 }] },
    },
  },
  card: { clipContent: false },
  'card-button': { rotation: -0.35, flipY: true },
  equal: { rotation: Math.PI / 4 },
});
function stroke() {
  return { color: black, width: 2, cap: 'butt', join: 'miter', miterLimit: 4, dash: null };
}
/** The same with effects on each level. */
const SHADOWED = edited(STYLED, {
  icon: { effects: [shadow({ offsetX: 40 })] },
  'icon-dot': { effects: [shadow({ spread: 2 })] },
  'card-button': { effects: [{ kind: 'layerBlur', visible: true, radius: 3 }] },
});

/** The fixture with a text in the icon; one object, as an editor holds its document. */
const WORDED = edited(LEVELS, {
  icon: { children: ['icon-dot', 'icon-text'] },
  'icon-text': {
    ...LEVELS.nodes['icon-dot'],
    cornerRadii: undefined,
    fills: undefined,
    stroke: undefined,
    id: 'icon-text',
    name: 'icon-text',
    type: 'text',
    runs: [{ text: 'A', family: 'Inter', size: 4, color: black }],
    align: 'left',
    letterSpacing: 0,
    lineHeight: 1.2,
    sizing: 'fixed',
  },
});

describe('V122-A07 projection of nested instances (V122-X6)', () => {
  const projection = project(LEVELS);
  /** The scene IDs of a nested icon instance under `prefix`. */
  const icon = (...prefix: string[]) => [
    at(...prefix),
    `${at(...prefix)}${C}`,
    `${at(...prefix)}${BG}`,
    at(...prefix, 'icon-dot'),
  ];
  const button = (...prefix: string[]) => [
    at(...prefix),
    `${at(...prefix)}${C}`,
    `${at(...prefix)}${BG}`,
    `${at(...prefix)}${BD}`,
    at(...prefix, 'button-bg'),
    ...icon(...prefix, 'button-icon'),
    at(...prefix, 'button-label'),
    ...icon(...prefix, 'button-badge'),
  ];
  const card = (id: string) => [
    id,
    `${id}${C}`,
    `${id}${BG}`,
    at(id, 'card-photo'),
    `${at(id, 'card-photo')}${C}`,
    `${at(id, 'card-photo')}${BG}`,
    at(id, 'card-photo-dot'),
    ...button(id, 'card-button'),
  ];

  it('gives each level its scene IDs, 21 nodes for a card instance (A04)', () => {
    expect(projection.rootOrder).toEqual(LEVELS.pages[0]!.children);
    expect(projection.invalid).toEqual([]);
    for (const id of CARDS) {
      expect(projection.unitIds.get(id)).toEqual(card(id));
      expect(projection.unitIds.get(id)).toHaveLength(21);
      expect(new ExpansionCache().count(LEVELS, 'card')).toBe(21);
      for (const scene of projection.unitIds.get(id)!) expect(documentIdOf(scene)).toBe(id);
    }
    // An instance inside a component is a document node of its own where the component is drawn.
    expect(projection.unitIds.get('button-icon')).toEqual(icon('button-icon'));
    expect(projection.unitIds.get('card-button')).toEqual(button('card-button'));
  });

  it('places and paints each level as the instance it is', () => {
    const inner = { transform: [1, 0, 0, 1, 0, 0], visible: true, opacity: 1 };
    const shape = (id: string, parentId: string, transform: number[], more: object) => ({
      ...inner,
      id,
      parentId,
      transform,
      ...more,
    });
    const node = (id: string) => projection.nodes.get(id);
    // Twice the size: the button's box, and in it the flipped badge with its mirrored icon.
    const b = at('double', 'card-button');
    const badge = at('double', 'card-button', 'button-badge');
    expect(node(b)).toEqual(
      shape(b, `double${C}`, [1, 0, 0, 1, 120, 80], {
        kind: 'container',
        children: [`${b}${C}`, `${b}${BD}`],
        clip: null,
      }),
    );
    expect(node(`${b}${C}`)).toEqual(
      shape(`${b}${C}`, b, [1, 0, 0, 1, 0, 0], {
        kind: 'container',
        children: [
          `${b}${BG}`,
          at(b, 'button-bg'),
          at(b, 'button-icon'),
          at(b, 'button-label'),
          badge,
        ],
        clip: { kind: 'rect', x: 0, y: 0, width: 200, height: 80 },
      }),
    );
    expect(node(`${b}${BD}`)).toMatchObject({
      parentId: b,
      transform: [1, 0, 0, 1, 0, 0],
      kind: 'path',
      geometry: { points: [0, 0, 200, 0, 200, 80, 0, 80] },
      style: { fill: null, stroke: { color: black, width: 2 } },
    });
    expect(node(badge)).toEqual(
      shape(badge, `${b}${C}`, [1, 0, 0, 1, 140, 10], {
        kind: 'container',
        children: [`${badge}${C}`],
        clip: null,
      }),
    );
    // The icon at 80 × 40 is scaled by 4 and 2: its dot is 40 × 12 at (8, 8), mirrored to 32.
    const dot = at(badge, 'icon-dot');
    expect(node(dot)).toMatchObject({
      parentId: `${badge}${C}`,
      transform: [1, 0, 0, 1, 32, 8],
      kind: 'primitive',
      geometry: { kind: 'rectangle', width: 40, height: 12 },
      style: { fill: { r: 1, g: 0, b: 0, a: 1 }, stroke: null },
    });
  });

  it('is accepted by the renderer-core mirror', () => {
    for (const document of [LEVELS, STYLED]) {
      const { renderer, reports, expectSynchronized } = projecting(document);
      expect(renderer.calls.map((call) => call.result.status)).toEqual(['applied']);
      expect(reports).toEqual([]);
      expectSynchronized();
    }
  });

  it('equals the projection of the page with frames in place of the instances, every level', () => {
    for (const document of [LEVELS, STYLED, SHADOWED]) {
      const full = (value: DocumentV8) =>
        projectPage(
          value,
          PAGE,
          noCustom,
          new Set(),
          undefined,
          new ExpansionCache(),
          undefined,
          undefined,
          'v1',
          true,
        ).nodes;
      const nested = full(document);
      expect([...full(flattened(document))]).toEqual([...nested]);
      expect(nested.has(at('double', 'card-button', 'button-badge', 'icon-dot'))).toBe(true);
    }
  });

  it('a scoped change on each level equals the whole page', () => {
    const { run, expectSynchronized } = projecting(LEVELS);
    const commands: DocumentCommand[] = [
      { type: 'setNodeProps', id: 'icon-dot', props: { opacity: 0.5 } },
      { type: 'setNodeProps', id: 'icon', props: { fill: green } },
      { type: 'setNodeProps', id: 'button-label', props: { visible: false } },
      { type: 'setNodeProps', id: 'button', props: { cornerRadii: [4, 4, 4, 4] } },
      {
        type: 'setFrames',
        frames: [{ id: 'button-icon', frame: { x: 4, y: 4, width: 30, height: 10 } }],
      },
      { type: 'deleteNodes', ids: ['button-badge'] },
      {
        type: 'setFrames',
        frames: [{ id: 'card-button', frame: { x: 0, y: 0, width: 50, height: 80 } }],
      },
      { type: 'setNodeProps', id: 'card-photo-dot', props: { fill: green } },
      { type: 'setNodeProps', id: 'card', props: { opacity: 0.5 } },
      {
        type: 'setFrames',
        frames: [{ id: 'wide', frame: { x: 0, y: 460, width: 30, height: 10 } }],
      },
    ];
    // The setup file throws when the scoped change set differs from the whole page's.
    for (const command of commands) {
      expect(run(command)).not.toBeNull();
      expectSynchronized();
    }
  });

  it('text on the innermost level is laid out again with a new layout generation', () => {
    const { projector, port, changes, renderer, expectSynchronized } = projecting(WORDED);
    expectSynchronized();
    renderer.calls.length = 0;
    port.bump();
    expect(projector.relayout(WORDED, () => false)).toBe(false);
    expect(renderer.calls).toEqual([]);
    // Two icons in each button, one button in each card, and the components themselves.
    const words = [
      'icon-text',
      ...['button-icon', 'button-badge'].flatMap((id) => [
        at(id, 'icon-text'),
        at('card-button', id, 'icon-text'),
        ...CARDS.map((card) => at(card, 'card-button', id, 'icon-text')),
      ]),
    ].sort();
    for (const stale of [() => true, null]) {
      expect(projector.relayout(WORDED, stale)).toBe(true);
      expect(sent(changes())).toEqual({ inserted: [], updated: words, removed: [] });
      expectSynchronized();
    }
  });

  it('without a layouter, names the text left out on every level', () => {
    const document = WORDED;
    const { textless, nodes } = project(document);
    expect(textless).toHaveLength(15);
    expect(textless).toContain(at('equal', 'card-button', 'button-badge', 'icon-text'));
    expect([...nodes.keys()].some((id) => id.endsWith('icon-text'))).toBe(false);
  });

  it('names it again from kept entries', () => {
    const memo: ProjectionMemo = new Map();
    const expansions = new ExpansionCache();
    const textless = () =>
      projectPage(WORDED, PAGE, noCustom, new Set(), memo, expansions).textless;
    const first = textless();
    expect(first).toHaveLength(15);
    expect(textless()).toEqual(first);
  });

  it('a custom layer of the icon that gets its shape appears on every level', () => {
    // The icon's own node does not change, only which of its layers draw.
    const custom: CustomProjection = (node) =>
      node.type === 'custom' && (node.data as { on: boolean }).on
        ? {
            verbs: ['move', 'line', 'line', 'close'],
            points: [0, 0, 5, 0, 0, 5],
            fillRule: 'nonzero',
          }
        : null;
    const mark = (on: boolean) => ({
      'icon-dot': { type: 'custom', cornerRadii: undefined, customType: 'test.mark', data: { on } },
    });
    const start = edited(LEVELS, mark(false));
    const { change, reports, held, expectSynchronized } = projecting(start, { custom });
    const drawn = at('equal', 'card-button', 'button-badge', 'icon-dot');
    expect(held()).not.toContain(drawn);
    change(edited(start, mark(true)), ['icon-dot']);
    expect(reports).toEqual([]);
    expect(held()).toContain(drawn);
    expectSynchronized();
  });

  it('a layer that fails on the third level leaves the page instance out, reported once', () => {
    const renderer = new RecordingRenderer();
    const reports: unknown[] = [];
    const failing = new ExpansionCache((node) =>
      node.id === 'icon-dot' && node.frame.width > 30
        ? { code: 'editor.extension-failed', path: '' }
        : null,
    );
    const projector = new SceneProjector(
      renderer,
      noCustom,
      (event) => reports.push(event),
      failing,
    );
    projector.replace(LEVELS, PAGE);
    // Only the badge of `double` draws the dot wider than 30.
    expect(reports).toEqual([
      {
        type: 'diagnostic',
        code: 'editor.scene-rejected',
        reason: 'invalid-value',
        nodeIds: ['double'],
      },
    ]);
    expect(renderer.mirror.readRetainedScene()!.rootOrder).toEqual(
      LEVELS.pages[0]!.children.filter((id) => id !== 'double'),
    );
  });
});

describe('V122-A08 a change reaches every instance above it (V122-X5)', () => {
  /** The copies of an icon's layer or role `of` in a card instance, a button, or by itself. */
  const icons = (of: string, ...cards: string[]) =>
    ['button-icon', 'button-badge']
      .flatMap((id) => [
        `${id}${of}`,
        `${at('card-button', id)}${of}`,
        ...cards.map((card) => `${at(card, 'card-button', id)}${of}`),
      ])
      .sort();

  it('an edit inside the icon updates only the changed layer, in icon, button and card', () => {
    const { run, expectSynchronized } = projecting(LEVELS);
    const dot = run({ type: 'setNodeProps', id: 'icon-dot', props: { fill: green } });
    expect(sent(dot)).toEqual({
      inserted: [],
      updated: ['icon-dot', ...icons('\u0000@icon-dot', ...CARDS)].sort(),
      removed: [],
    });
    const background = run({ type: 'setNodeProps', id: 'icon', props: { fill: green } });
    expect(sent(background)).toEqual({
      inserted: [],
      updated: [`icon${BG}`, ...icons(BG, ...CARDS)].sort(),
      removed: [],
    });
    expectSynchronized();
  });

  it('also from a page the components are not on', () => {
    const document: DocumentV8 = {
      ...LEVELS,
      pages: [
        { id: PAGE, name: 'Page 1', children: ['equal'] },
        { id: 'page-2', name: 'Page 2', children: ['icon', 'button', 'card'] },
      ],
      nodes: Object.fromEntries(
        Object.entries(LEVELS.nodes)
          .filter(([id]) => id !== 'loose' && (id === 'equal' || !CARDS.includes(id)))
          .map(([id, node]) => [
            id,
            ['icon', 'button', 'card'].includes(id) ? { ...node, parent: 'page-2' } : node,
          ]),
      ),
    };
    const { change, expectSynchronized } = projecting(document);
    const next = edited(document, { 'icon-dot': { fills: [fillOf(green)] } });
    expect(sent(change(next, ['icon-dot']))).toEqual({
      inserted: [],
      updated: [
        at('equal', 'card-button', 'button-badge', 'icon-dot'),
        at('equal', 'card-button', 'button-icon', 'icon-dot'),
      ],
      removed: [],
    });
    expectSynchronized();
  });

  it('a layer that comes and goes in the icon does so everywhere', () => {
    const { run, expectSynchronized } = projecting(LEVELS);
    const dots = ['icon-dot', ...icons('\u0000@icon-dot', ...CARDS)].sort();
    expect(sent(run({ type: 'deleteNodes', ids: ['icon-dot'] })).removed).toEqual(dots);
    expectSynchronized();
  });

  it('releases a card instance the renderer refused when the icon changes', () => {
    // The renderer draws no stroked path, so a stroked path in the icon is refused.
    const document = edited(LEVELS, {
      button: { stroke: null },
      'icon-dot': {
        type: 'path',
        cornerRadii: undefined,
        path: {
          verbs: ['move', 'line', 'line', 'close'],
          points: [0, 0, 1, 0, 0, 1],
          fillRule: 'nonzero',
        },
        stroke: stroke(),
      },
    });
    const { run, reports, held, expectSynchronized } = projecting(document, {
      renderer: { pathStrokes: 'unsupported' },
    });
    const refused = [...CARDS, 'button-badge', 'button-icon', 'card-button', 'icon-dot'].sort();
    expect(reports).toMatchObject([{ code: 'editor.renderer-unsupported', nodeIds: refused }]);
    expect(held().some((id) => CARDS.includes(documentIdOf(id)))).toBe(false);
    reports.length = 0;
    run({ type: 'setNodeProps', id: 'icon-dot', props: { stroke: null } });
    expect(reports).toEqual([]);
    expectSynchronized();
    expect(held()).toContain(at('equal', 'card-button', 'button-icon', 'icon-dot'));
  });

  describe('images', () => {
    const asset = makeAsset(1);
    const image = fillOf({ kind: 'image', image: asset.key, scaleMode: 'fill', scale: 1 });
    const options = { images: true };
    const table = { images: { [asset.key]: entry(asset) } };

    it.each([
      ['a layer of the icon', 'button-badge', 'icon-dot', '\u0000@icon-dot'],
      ['the box of the icon', 'button-badge', 'icon', BG],
    ])('an image entry that returns draws again on %s', (_name, holder, layer, drawn) => {
      const lost = edited(LEVELS, { [holder]: { overrides: { [layer]: { fills: [image] } } } });
      const { change, expectSynchronized } = projecting(lost, options);
      // A change first, so that the restoring one starts from a scoped state.
      const faded = edited(lost, { loose: { opacity: 0.5 } });
      expect(sent(change(faded, ['loose'])).updated).toEqual(['loose']);
      const ids = [
        `${holder}${drawn}`,
        `${at('card-button', holder)}${drawn}`,
        ...CARDS.map((card) => `${at(card, 'card-button', holder)}${drawn}`),
      ].sort();
      expect(sent(change({ ...faded, ...table }, []))).toEqual({
        inserted: [],
        updated: ids,
        removed: [],
      });
      expectSynchronized();
      expect(sent(change(faded, [])).updated).toEqual(ids);
      expectSynchronized();
    });

    it('a renderer without images is told of a card whose nested button draws one', () => {
      const document = edited(LEVELS, {
        'button-badge': { overrides: { 'icon-dot': { fills: [image] } } },
      });
      const { reports } = projecting(
        { ...document, ...table },
        { renderer: { paints: 'gradient' } },
      );
      expect(reports).toMatchObject([
        {
          code: 'editor.renderer-unsupported',
          nodeIds: [...CARDS, 'button-badge', 'card-button'].sort(),
        },
      ]);
    });
  });
});

describe('V122-A09 hit testing (V122-X7)', () => {
  // `equal` is at (0, 120); its button at (60, 160), 100 × 40, with the icon at (70, 170), whose
  // dot is at (72, 174), 10 × 6.
  const DOT = { x: 75, y: 177 };
  const layerAt = (document: DocumentV8, point: PagePoint, id = 'equal') =>
    instanceLayerAt(document, PAGE, id, point, 1, noCustom);
  const hit = (document: DocumentV8, point: PagePoint) =>
    deepestHit(document, PAGE, point, 1, noCustom);
  const KEY = overridePath(['card-button', 'button-icon', 'icon-dot']);
  /** The button without its own rectangles, so that its own background shows. */
  const BARE = edited(LEVELS, {
    'button-bg': { visible: false },
    'button-label': { visible: false },
  });

  it('a point on the icon hits the card instance, once', () => {
    expect(hit(LEVELS, DOT)).toBe('equal');
    expect(hitsAt(LEVELS, PAGE, DOT, 1, noCustom)).toEqual(['equal']);
    // In the component itself the hit names the nested instance, a document node.
    expect(hit(LEVELS, { x: 160 + 75, y: 57 })).toBe('card-button');
  });

  it('instanceLayerAt answers the layer in the button by its path key, and the button for its own box', () => {
    expect(layerAt(LEVELS, DOT)).toBe(KEY);
    expect(layerAt(LEVELS, { x: 120, y: 180 })).toBe(overridePath(['card-button', 'button-label']));
    expect(layerAt(BARE, { x: 120, y: 180 })).toBe('card-button');
    // On its border, half outside its box, and on the card around it.
    expect(layerAt(BARE, { x: 59, y: 165 })).toBe('card-button');
    expect(layerAt(LEVELS, { x: 180, y: 200 })).toBe('card');
    expect(layerAt(LEVELS, { x: 17, y: 137 })).toBe('card-photo-dot');
    // From the button instance in the card component, the key starts at the icon.
    expect(layerAt(LEVELS, { x: 160 + 75, y: 57 }, 'card-button')).toBe(
      overridePath(['button-icon', 'icon-dot']),
    );
  });

  it('a hidden level is skipped', () => {
    const only = edited(BARE, { button: { fills: [], stroke: null } });
    expect(layerAt(only, DOT)).toBe(KEY);
    expect(layerAt(edited(only, { 'button-icon': { visible: false } }), DOT)).toBe('card');
    expect(layerAt(edited(LEVELS, { 'card-button': { visible: false } }), DOT)).toBe('card');
    const hidden = edited(LEVELS, { equal: { visible: false } });
    expect([layerAt(hidden, DOT), hit(hidden, DOT)]).toEqual([null, null]);
  });

  it("only the page instance's own lock counts, as for one level (V31-S2)", () => {
    const inside = edited(LEVELS, {
      'card-button': { locked: true },
      'button-icon': { locked: true },
      'icon-dot': { locked: true },
    });
    expect([layerAt(inside, DOT), hit(inside, DOT)]).toEqual([KEY, 'equal']);
    const locked = edited(LEVELS, { equal: { locked: true } });
    expect([layerAt(locked, DOT), hit(locked, DOT)]).toEqual([null, null]);
  });

  it('content is hit where each level shows it', () => {
    // The badge's box ends at x 170, past the button's right edge at 160, which cuts it.
    const only = edited(LEVELS, { button: { stroke: null }, card: { fills: [] } });
    expect(hit(only, { x: 165, y: 175 })).toBeNull();
    const open = edited(only, { button: { stroke: null, clipContent: false } });
    expect(layerAt(open, { x: 165, y: 175 })).toBe(
      overridePath(['card-button', 'button-badge', 'icon-dot']),
    );
  });

  it('the eyedropper reads the paint of the innermost level', () => {
    const colour = (document: DocumentV8) => sampleColor(document, PAGE, DOT, 1, noCustom);
    expect(colour(LEVELS)).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    const overridden = edited(LEVELS, {
      'button-icon': { overrides: { 'icon-dot': { fills: [fillOf(green)] } } },
    });
    expect(colour(overridden)).toEqual(green);
  });

  it('instanceLayerCorners gives the mapped box of the button', () => {
    const corners = (id: string, document = LEVELS) =>
      instanceLayerCorners(document, id, 'card-button')!.map(({ x, y }) => [
        Math.round(x * 1e6) / 1e6,
        Math.round(y * 1e6) / 1e6,
      ]);
    const box = (x: number, y: number, width: number, height: number) => [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ];
    expect(corners('equal')).toEqual(box(60, 160, 100, 40));
    expect(corners('double')).toEqual(box(120, 320, 200, 80));
    expect(corners('wide')).toEqual(box(90, 500, 150, 40));
    expect(corners('mirror-x')).toEqual(box(40, 620, 100, 40));
    expect(corners('mirror-y')).toEqual(box(60, 720, 100, 40));
    // A path key gives the box of a layer in the button.
    const label = overridePath(['card-button', 'button-label']);
    expect(instanceLayerCorners(LEVELS, 'double', label)).toMatchObject(
      box(200, 350, 100, 20).map(([x, y]) => ({ x, y })),
    );
    // A quarter turn about the centre (100, 170) of the card instance.
    expect(corners('equal', edited(LEVELS, { equal: { rotation: Math.PI / 2 } }))).toEqual([
      [110, 130],
      [110, 230],
      [70, 230],
      [70, 130],
    ]);
  });
});

describe('V122 U2 bounds and export', () => {
  afterEach(() => vi.unstubAllGlobals());

  const sourceOf = (document: DocumentV8): ExportSource => ({
    document,
    pageId: PAGE,
    custom: noCustom,
    expansions: new ExpansionCache(),
    layout: undefined,
  });

  it('the bounds of an open card reach what the innermost level draws', () => {
    // Only the icon of `equal` sticks out: its dot from (70 - 200, 170) on.
    const document = edited(LEVELS, {
      icon: { clipContent: false },
      'icon-dot': { frame: { x: -200, y: 0, width: 10, height: 10 } },
      button: { clipContent: false, stroke: null },
      'button-badge': { visible: false },
      card: { clipContent: false },
    });
    const bounds = (value: DocumentV8, id = 'equal') => visualBounds(value, value.nodes[id]!);
    expect(bounds(document)).toEqual({ x: -130, y: 120, width: 330, height: 100 });
    // Each level that clips cuts it.
    for (const id of ['icon', 'button', 'card']) {
      const cut = edited(document, { [id]: { clipContent: undefined } });
      expect(bounds(cut)).toEqual({ x: 0, y: 120, width: 200, height: 100 });
    }
  });

  it('bounds, export scene and SVG equal those of frames in place of the instances', () => {
    for (const document of [LEVELS, STYLED, SHADOWED]) {
      const plain = flattened(document);
      for (const id of CARDS) {
        expect(visualBounds(document, document.nodes[id]!)).toEqual(
          visualBounds(plain, plain.nodes[id]!),
        );
      }
      for (const ids of [undefined, ['double'], ['card-button']]) {
        const scene = buildExportScene(sourceOf(document), ids)!;
        const expected = buildExportScene(sourceOf(plain), ids)!;
        expect(scene.bounds).toEqual(expected.bounds);
        expect([...scene.nodes]).toEqual([...expected.nodes]);
        expect(exportSceneToSvg(scene)).toBe(exportSceneToSvg(expected));
      }
    }
  });

  it('the SVG draws the innermost layer once for each instance that shows it', () => {
    const svg = exportSceneToSvg(buildExportScene(sourceOf(LEVELS), ['equal'])!);
    // The red dot, twice: a rounded 10 × 6 rectangle, and 20 × 6 in the flipped badge.
    expect(svg.match(/fill="#ff0000"/g)).toHaveLength(2);
  });

  it('the PDF equals that of frames in place of the instances', async () => {
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return new Proxy(
            { filter: 'none' },
            {
              get: (of, name) => (name === 'filter' ? of.filter : () => undefined),
              set: () => true,
            },
          );
        }
      },
    );
    const pdf = async (document: DocumentV8, ids?: string[]) => {
      const scene = buildExportScene(sourceOf(document), ids);
      const blob = await exportPdf({ query: () => scene } as unknown as Editor);
      return Buffer.from(await blob!.arrayBuffer()).toString('latin1');
    };
    for (const document of [LEVELS, STYLED]) {
      expect(await pdf(document)).toBe(await pdf(flattened(document)));
    }
    expect((await pdf(LEVELS)).length).toBeGreaterThan((await pdf(LEVELS, ['icon'])).length);
  });
});

/**
 * V122-A10 (unit U3): `detachInstances` itself, level by level, on a fixture whose icon shows its
 * content outside its box and holds a fill bound to a variable, a text with a text style, a layer
 * with an effect style, a hidden and a locked layer; its badge and a card instance are flipped.
 */
describe('V122-A10 a page drawn as before after every instance is detached', () => {
  afterEach(() => vi.unstubAllGlobals());

  const STYLES = JSON.parse(fixtureText('styled-levels.json')) as unknown;
  const port = createFakeTextLayout();
  /** The fixture, then the document after each round of detaching instances, until none is left. */
  const rounds = (() => {
    const editor = editorOn(STYLES);
    const out = [documentOf(editor)];
    for (;;) {
      const { nodes } = documentOf(editor);
      const ids = Object.keys(nodes).filter((id) => nodes[id]!.type === 'instance');
      if (ids.length === 0) return out;
      // The page's own instances first, so that each round leaves the next level.
      const outer = ids.filter((id) => nodes[id]!.parent === PAGE);
      ok(editor, { type: 'detachInstances', ids: outer.length > 0 ? outer : ids });
      out.push(documentOf(editor));
    }
  })();
  const layout = () => {
    const texts = new TextLayoutCache(port);
    return (node: Parameters<TextLayoutCache['layout']>[0]) => texts.layout(node);
  };
  const source = (document: DocumentV8): ExportSource => ({
    document,
    pageId: PAGE,
    custom: noCustom,
    expansions: new ExpansionCache(),
    layout: layout(),
  });
  /** The scene in drawing order, each ID replaced by its place. */
  const scene = (document: DocumentV8) => {
    const { nodes, rootOrder, invalid } = projectPage(
      document,
      PAGE,
      noCustom,
      new Set(),
      undefined,
      new ExpansionCache(),
      undefined,
      layout(),
      'v1',
      true,
    );
    expect(invalid).toEqual([]);
    const place = new Map<string, string>();
    const visit = (id: string) => {
      place.set(id, `#${place.size}`);
      const node = nodes.get(id)!;
      if (node.kind === 'container') node.children.forEach(visit);
    };
    rootOrder.forEach(visit);
    expect(place.size).toBe(nodes.size);
    return [...place.keys()].map(
      (id) =>
        JSON.parse(
          JSON.stringify(nodes.get(id), (_key, value: unknown) =>
            typeof value === 'string' ? (place.get(value) ?? value) : value,
          ),
        ) as unknown,
    );
  };

  it('takes a round for each level, and keeps the styles of the innermost layers', () => {
    const left = rounds.map(
      ({ nodes }) => Object.values(nodes).filter((node) => node.type === 'instance').length,
    );
    // Three cards on the page and three instances in the components; the cards' buttons in place of
    // the cards; two icons for each of the four buttons detached with the two in the button; none.
    expect(left).toEqual([6, 6, 8, 0]);
    const { nodes, variables } = rounds[rounds.length - 1]!;
    const bound = (ref: object) =>
      Object.values(nodes).filter((node) => JSON.stringify(node.bindings) === JSON.stringify(ref));
    // The icon itself, two in the button, two in the card and six in the page's cards.
    expect(variables?.items).toHaveLength(1);
    expect(bound({ fill: { variable: 'brand' } })).toHaveLength(11);
    // A text that an instance scaled has another size than its style: the badge's, and `wide`'s.
    expect(bound({ textStyle: { style: 'tiny' } })).toHaveLength(5);
    expect(bound({ effectStyle: { style: 'lift' } })).toHaveLength(11);
    expect(Object.values(nodes).filter((node) => node.locked === true)).toHaveLength(11);
    expect(Object.values(nodes).filter((node) => !node.visible)).toHaveLength(11);
  });

  it('the projection and the bounds are the same after every round', () => {
    const [first, ...later] = rounds;
    const bounds = (document: DocumentV8) =>
      document.pages[0]!.children.map((id) =>
        visualBounds(document, document.nodes[id]!, new ExpansionCache()),
      );
    const drawn = scene(first!);
    for (const document of later) {
      expect(scene(document)).toEqual(drawn);
      expect(bounds(document)).toEqual(bounds(first!));
    }
  });

  it('the SVG and the PDF are the same text', async () => {
    // The PDF holds a shadow as a picture: every call that paints one is recorded, and each
    // picture reads as painted all over.
    let calls: string[] = [];
    const record = (name: string, args: unknown[]) =>
      calls.push(
        `${name} ${args.map((arg) => (typeof arg === 'object' ? '' : String(arg as string | number))).join(' ')}`,
      );
    class Recorded {
      constructor(
        readonly width = 0,
        readonly height = 0,
      ) {}
      getContext() {
        const state: Record<string, unknown> = { filter: 'none' };
        return new Proxy(state, {
          get: (of, name: string) =>
            name in of
              ? of[name]
              : (...args: number[]) => {
                  record(name, args);
                  return name === 'getImageData'
                    ? { data: new Uint8ClampedArray(args[2]! * args[3]! * 4).fill(255) }
                    : undefined;
                },
          set: (of, name: string, value: unknown) => {
            record(name, [value]);
            of[name] = value;
            return true;
          },
        });
      }
    }
    vi.stubGlobal('OffscreenCanvas', Recorded);
    vi.stubGlobal(
      'Path2D',
      class {
        constructor() {
          return new Proxy(this, {
            get:
              (_of, name) =>
              (...args: unknown[]) =>
                void record(String(name), args),
          });
        }
      },
    );
    const svg = (document: DocumentV8) =>
      exportSceneToSvg(buildExportScene(source(document), undefined)!);
    const pdf = async (document: DocumentV8) => {
      const built = buildExportScene(source(document), undefined);
      calls = [];
      const blob = await exportPdf({ query: () => built } as unknown as Editor);
      return { text: Buffer.from(await blob!.arrayBuffer()).toString('latin1'), calls };
    };
    const [first, ...later] = rounds;
    expect(svg(first!)).toContain('#0080ff');
    const written = await pdf(first!);
    expect(written.calls.some((call) => call.startsWith('lineTo'))).toBe(true);
    for (const document of later) {
      expect(svg(document)).toBe(svg(first!));
      expect(await pdf(document)).toEqual(written);
    }
  });
});
