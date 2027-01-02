import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  bindingKeyAllowed,
  parseDocument,
  parseEnvelope,
  serializeDocument,
  validateAnyDocument,
  validateDocument,
  validateNode,
  type DocumentV8,
  type NodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { adoptionOwner, dropAdoption } from '../../packages/editor-core/src/adopt.js';
import { parseFragment, pasteTargetOf } from '../../packages/editor-core/src/clipboard.js';
import { copiedStyle } from '../../packages/editor-core/src/copy-style.js';
import { cropTarget } from '../../packages/editor-core/src/image-crop.js';
import { createEditor } from '../../packages/editor-core/src/index.js';
import {
  documentClipViolation,
  documentIsolationViolation,
} from '../../packages/editor-core/src/tree.js';
import type { DocumentCommand } from '../../packages/editor-core/src/types.js';
import {
  FORMAT_REVISION,
  REVISION_RULES,
  requiredRevision,
} from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { build, chain, symbol } from '../support/v122-nested.js';
import {
  after,
  bool,
  box,
  close,
  corners,
  documentWith,
  edit,
  failure,
  fill,
  flattened,
  grouped,
  node,
  PAGE_TEXT,
  PATH,
  pathSpec,
  shadow,
  STARS,
  stroke,
  two,
  valid,
} from '../support/v129-documents.js';

// V-129 units U2 and U3 (docs/plans/viz-v129-editable-booleans-contract.md), criteria V129-A04 and
// A06: the boolean as a structure of the document, and its reader and writer.

const refused = (document: DocumentV8) => {
  const result = validateDocument(document);
  // The reader of files answers the same.
  expect(validateAnyDocument(document)).toEqual(result);
  return result.ok ? 'ok' : [result.code, result.path];
};
const text = (more: object = {}) => ({
  type: 'text',
  runs: [{ text: 'A', family: 'Inter', size: 10, color: { r: 0, g: 0, b: 0, a: 1 } }],
  sizing: 'fixed',
  align: 'left',
  letterSpacing: 0,
  lineHeight: 1.2,
  ...more,
});
/** A text spec without the shape fields `build` gives. */
function withText(document: DocumentV8): DocumentV8 {
  const nodes = Object.entries(document.nodes).map(([id, value]) => {
    if (value.type !== 'text') return [id, value];
    const { fills, stroke: none, ...rest } = value as unknown as Record<string, unknown>;
    void [fills, none];
    return [id, rest];
  });
  return { ...document, nodes: Object.fromEntries(nodes) as DocumentV8['nodes'] };
}

describe('V129-S1 the type', () => {
  const own = (more: object = {}) =>
    ({ ...build({ b1: two() }).nodes.b1!, ...more }) as unknown as Record<string, unknown>;

  it('has every field of a path but its path, an operation and its sources', () => {
    const full = own({
      moreStrokes: [stroke(1, { align: 'outside' })],
      stroke: stroke(2),
      effects: [shadow()],
      locked: true,
      propertyRefs: { visible: 'p' },
      bindings: { fill: { style: 's' }, stroke: { style: 's' }, opacity: { variable: 'v' } },
      layoutPosition: 'absolute',
    });
    for (const op of ['union', 'subtract', 'intersect', 'exclude']) {
      const result = validateNode({ ...full, op });
      expect(result).toEqual({ ok: true, node: { ...full, op } });
    }
    const paths = [
      [{ op: 'xor' }, '/op'],
      [{ path: PATH }, '/path'],
      [{ blendMode: 'passThrough' }, '/blendMode'],
      [{ cornerRadii: [0, 0, 0, 0] }, '/cornerRadii'],
    ] as const;
    for (const [more, path] of paths) {
      expect(validateNode(own(more))).toEqual({ ok: false, code: 'document.invalid-field', path });
    }
    const { op, ...without } = own();
    void op;
    expect(validateNode(without)).toMatchObject({ ok: false, path: '/op' });
    for (const key of ['fill', 'stroke', 'strokeWidth', 'opacity', 'effectStyle'] as const) {
      expect(bindingKeyAllowed('boolean', key), key).toBe(true);
    }
    for (const key of ['cornerRadius', 'text', 'textStyle'] as const) {
      expect(bindingKeyAllowed('boolean', key), key).toBe(false);
    }
  });

  it('answers sizing as a group does', () => {
    for (const layoutSizing of [
      { horizontal: 'hug', vertical: 'fixed' },
      { horizontal: 'fill', vertical: 'fill' },
      { horizontal: 'fixed', vertical: 'hug' },
    ]) {
      const group = build({ b: { type: 'group', children: { a: {} } } }).nodes.b!;
      const [a, b] = [own(), group].map((base) => validateNode({ ...base, layoutSizing }));
      expect(a!.ok).toBe(b!.ok);
      if (!a!.ok) expect(a).toEqual(b);
    }
  });

  it('holds rectangles, ellipses, paths, custom shapes and booleans, and no frame, mask group or text', () => {
    const star = {
      type: 'custom',
      customType: 'star',
      data: { points: 5, innerRatio: 0.5 },
    };
    documentWith({
      b1: bool({ a: {}, e: { type: 'ellipse' }, p: pathSpec(), c: star, n: bool({ i: {} }) }),
    });
    const others = {
      frame: { type: 'frame', children: {} },
      mask: { type: 'maskGroup', children: { m: pathSpec(), x: {} } },
      text: text(),
    };
    for (const [type, spec] of Object.entries(others)) {
      const document = withText(build({ b1: bool({ a: {}, other: spec }) }));
      expect(refused(document), type).toEqual(['document.invalid-field', '/nodes/b1/children/1']);
    }
    expect(refused(build({ b1: bool({}) }))).toEqual([
      'document.invalid-field',
      '/nodes/b1/children',
    ]);
  });

  it('sits wherever a path does, except as the source of a mask group', () => {
    const inner = { b1: two() };
    documentWith({
      f: { type: 'frame', children: inner },
      s: symbol({ g: { type: 'group', children: { c: bool({ d: {} }) } } }),
      m: { type: 'maskGroup', children: { p: pathSpec(), q: bool({ r: {} }) } },
    });
    expect(refused(build({ m: { type: 'maskGroup', children: { ...inner, p: {} } } }))).toEqual([
      'document.invalid-mask-source',
      '/nodes/m/children/0',
    ]);
    expect(refused(build({ s: { type: 'symbolSet', children: inner } }))).toEqual([
      'document.invalid-symbol',
      '/nodes/b1/parent',
    ]);
  });
});

describe('V129-S4 every entry from outside takes the type', () => {
  const document = documentWith({ f: { type: 'frame', children: { b1: two() } } });
  const written = serializeDocument(document);
  const rule = REVISION_RULES.find((entry) => entry.item === 'V-129 boolean node')!;

  it('as a document, an envelope and an editor', () => {
    expect(validateAnyDocument(document)).toEqual({ ok: true, document });
    expect(parseDocument(written)).toEqual({ ok: true, document });
    const envelope = `{"envelopeVersion":1,"lastOpenPageId":"page-1","document":${written}}`;
    expect(parseEnvelope(envelope)).toMatchObject({ ok: true });
    expect(createEditor({ document }).getSnapshot().document).toEqual(document);
    const editor = createEditor({ document: build({}) });
    expect(editor.execute({ type: 'loadDocument', document }).ok).toBe(true);
    expect(editor.getSnapshot().document).toEqual(document);
  });

  it('and writes every field of a boolean', () => {
    const full = documentWith({
      s: symbol(
        {
          f: {
            type: 'frame',
            children: {
              b1: two({
                op: 'exclude',
                fills: [fill(1), fill(0.5, { opacity: 0.5, blendMode: 'multiply' })],
                stroke: stroke(2, { align: 'inside', dash: { pattern: [3, 1], phase: 1 } }),
                moreStrokes: [stroke(5)],
                effects: [shadow()],
                blendMode: 'screen',
                opacity: 0.75,
                locked: true,
                constraints: { horizontal: 'end', vertical: 'scale' },
                propertyRefs: { visible: 'v' },
                layoutPosition: 'absolute',
              }),
            },
          },
        },
        { properties: [{ id: 'v', name: 'Shown', type: 'boolean' }] },
      ),
    });
    const text = serializeDocument(full);
    const read = parseDocument(text);
    expect(read).toEqual({ ok: true, document: full });
    if (read.ok) expect(serializeDocument(read.document)).toBe(text);
  });

  it('reads and writes the committed document with every value in its place', () => {
    // The file is formatted as the repository's others are, so white space does not count.
    const values = (text: string) => JSON.stringify(JSON.parse(text));
    const read = parseDocument(PAGE_TEXT);
    if (!read.ok) throw new Error(`${read.code} at ${read.path}`);
    expect(values(serializeDocument(read.document))).toBe(values(PAGE_TEXT));
  });

  it('in a clipboard fragment, among its nodes and its sources, from schema 8 on', () => {
    const MARKER = 'vector-studio/fragment\n';
    const source = documentWith({ s: symbol({ b1: two() }) });
    const strip = (held: DocumentV8, root: string) =>
      Object.fromEntries(
        Object.entries(held.nodes)
          .filter(([id]) => id !== 'f')
          .map(([id, value]) => [id, id === root ? { ...value, parent: '' } : value]),
      );
    const fragment = (more: object) =>
      MARKER +
      JSON.stringify({
        fragmentVersion: 2,
        schemaVersion: 8,
        roots: ['b1'],
        nodes: strip(document, 'b1'),
        sources: [],
        sourceNodes: {},
        ...more,
      });
    const at = (body: string) => {
      const result = parseFragment(body, STARS);
      return 'ok' in result ? [result.code, result.path] : 'read';
    };
    expect(at(fragment({}))).toBe('read');
    const instance = { ...build({ i: { type: 'instance', symbol: 's' } }).nodes.i, parent: '' };
    const carried = { roots: ['i'], nodes: { i: instance }, sources: ['s'] };
    expect(at(fragment({ ...carried, sourceNodes: strip(source, 's') }))).toBe('read');

    // An earlier schema has no such type, though its fields are those of schema 6 and 7.
    const older = (type: string) => {
      const node = (id: string, parent: string, more: object) => ({
        ...{ id, name: id, parent, ...box(0, 0, 10, 10), rotation: 0, opacity: 1, visible: true },
        ...{ constraints: { horizontal: 'start', vertical: 'start' }, effects: [], ...more },
      });
      const own = type === 'group' ? {} : { op: 'union', fill: null, stroke: null };
      return {
        b1: node('b1', '', { type, children: ['a'], ...own }),
        a: node('a', 'b1', { type: 'ellipse', fill: null, stroke: null }),
      };
    };
    expect(at(fragment({ schemaVersion: 7, nodes: older('group') }))).toBe('read');
    expect(at(fragment({ schemaVersion: 7, nodes: older('boolean') }))).toEqual([
      'document.invalid-field',
      '/nodes/b1/type',
    ]);
  });

  it('writes revision 7 with a boolean, on a page or in a component, and not without one', () => {
    expect(rule.revision).toBe(7);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
    for (const held of [document, documentWith({}, { s: symbol({ b1: two() }) })]) {
      expect(requiredRevision(held)).toBe(7);
      expect(serializeDocument(held)).toMatch(
        /^\{\n {2}"schemaVersion": 8,\n {2}"formatRevision": 7,/u,
      );
      // The clipboard's holder has no pages.
      expect(rule.uses({ ...held, pages: [] })).toBe(true);
      expect(requiredRevision(grouped(held))).toBe(1);
      expect(serializeDocument(flattened(held))).not.toContain('formatRevision');
    }
  });

  it('is newer to a build of the revision before, and the next one is newer to this build', () => {
    const newer = { ok: false, code: 'document.newer-version', path: '/formatRevision' };
    expect(parseDocumentAt(written, rule.revision - 1)).toMatchObject(newer);
    const next = { ...document, formatRevision: FORMAT_REVISION + 1 };
    expect(parseDocument(JSON.stringify(next))).toMatchObject(newer);
  });

  it('gives no earlier fixture the new revision, and writes each as before', () => {
    const root = path.resolve(import.meta.dirname, '../fixtures');
    const read = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.json') && !/^v(?:129|131|133|134|169|175)/u.test(file))
      .flatMap((file) => {
        const text = readFileSync(path.join(root, file), 'utf8');
        const result = parseDocument(text);
        return result.ok ? [result.document] : [];
      });
    expect(read.length).toBeGreaterThan(10);
    for (const earlier of read) {
      expect(requiredRevision(earlier)).toBeLessThan(rule.revision);
      const text = serializeDocument(earlier);
      expect(text).not.toContain('"formatRevision": 7');
    }
  });
});

/** The commands that treat a boolean and its sources as a group and its children (S2, E6). */
const LIKE_A_GROUP: Record<string, DocumentCommand> = {
  'moves a source': { type: 'nudgeNodes', ids: ['a'], dx: -20, dy: 5 },
  'moves the boolean': { type: 'nudgeNodes', ids: ['b1'], dx: 7, dy: -5 },
  'resizes a source': { type: 'setFrames', frames: [{ id: 'a', ...box(-10, 0, 120, 30) }] },
  'resizes the boolean': { type: 'setFrames', frames: [{ id: 'b1', ...box(90, 210, 200, 30) }] },
  'turns a source': { type: 'rotateNodes', ids: ['b'], angle: 0.7 },
  'turns the boolean': { type: 'rotateNodes', ids: ['b1'], angle: 0.7 },
  'flips a source': { type: 'flipNodes', ids: ['a'], axis: 'horizontal' },
  'reorders a source': { type: 'reorderNodes', ids: ['a'], op: 'front' },
  'hides a source': { type: 'setLayerState', ids: ['a'], visible: false },
  'locks a source': { type: 'setLayerState', ids: ['a'], locked: true },
  'renames a source': { type: 'setNodeProps', id: 'a', props: { name: 'Base' } },
  'styles a source': { type: 'setStyle', ids: ['a'], style: { opacity: 0.25 } },
  'rounds a source': {
    type: 'setNodeProps',
    id: 'a',
    props: { cornerRadii: [1, 2, 3, 4] },
  },
  'edits the path of a source': {
    type: 'movePathAnchors',
    id: 'p',
    anchors: [{ subpath: 0, anchor: 1 }],
    dx: 30,
    dy: -10,
  },
  'simplifies a source': { type: 'simplifyPaths', ids: ['p'], tolerance: 5 },
  'duplicates a source': { type: 'duplicateNodes', ids: ['a'], offset: { x: 100, y: 0 } },
  'duplicates the boolean': { type: 'duplicateNodes', ids: ['b1'], offset: { x: 9, y: 9 } },
  'deletes a source': { type: 'deleteNodes', ids: ['a'] },
  'moves a source out': { type: 'moveNodes', ids: ['a'], parent: 'page-1', index: 0 },
  'moves a shape in': { type: 'moveNodes', ids: ['r'], parent: 'b1', index: 1 },
  'draws a shape in': { type: 'createRectangle', parent: 'b1', ...box(300, 300, 10, 10) },
  'moves the boolean into a frame': { type: 'moveNodes', ids: ['b1'], parent: 'f', index: 0 },
  'groups it': { type: 'groupNodes', ids: ['b1', 'r'], kind: 'group' },
};

/** A triangle with a point on one side, which Simplify removes. */
const BENT = (more: object) =>
  pathSpec({
    path: {
      verbs: ['move', 'line', 'line', 'line', 'close'],
      points: [0, 0, 0.5, 0, 1, 0, 0, 1],
      fillRule: 'nonzero',
    },
    ...more,
  });

/** A turned boolean of three sources among other layers. */
const SCENE = () => ({
  b1: bool(
    {
      a: { ...box(0, 0, 60, 40), fills: [fill(1)], cornerRadii: [5, 0, 0, 0] },
      b: { type: 'ellipse', ...box(30, 20, 50, 40), rotation: 0 },
      p: BENT({ ...box(10, 10, 20, 20), stroke: stroke(1) }),
    },
    { ...box(100, 200, 80, 60), rotation: 0.4, fills: [fill(0.25)], opacity: 0.5 },
  ),
  r: box(5, 5, 20, 20),
  f: { type: 'frame', ...box(400, 0, 100, 100), children: {} },
});

describe('V129-S2, E6 a boolean and its sources are edited as a group and its children', () => {
  const document = documentWith(SCENE());

  for (const [name, command] of Object.entries(LIKE_A_GROUP)) {
    it(name, () => {
      const result = after(document, command);
      expect(result).not.toEqual(document);
      expect(grouped(result)).toEqual(after(grouped(document), command));
    });
  }

  it('fits its frame to every source, a hidden one too', () => {
    const plain = documentWith({ b1: two() });
    const hidden = after(plain, { type: 'setLayerState', ids: ['a'], visible: false });
    expect(hidden.nodes.b1!.frame).toEqual(plain.nodes.b1!.frame);
    const moved = after(hidden, { type: 'nudgeNodes', ids: ['a'], dx: -10, dy: 0 });
    expect(moved.nodes.b1!.frame).toEqual({ x: 90, y: 200, width: 90, height: 60 });
    expect(moved.nodes.a!.frame).toEqual({ x: 0, y: 0, width: 60, height: 40 });
    expect(moved.nodes.b!.frame).toEqual({ x: 40, y: 20, width: 50, height: 40 });
  });

  it('refits through a boolean in a boolean, and not during a gesture', () => {
    const nested = documentWith({
      o: bool(
        { n: bool({ a: box(0, 0, 10, 10), b: box(5, 5, 10, 10) }, box(0, 0, 15, 15)) },
        {
          ...box(50, 50, 15, 15),
        },
      ),
    });
    const command: DocumentCommand = { type: 'nudgeNodes', ids: ['b'], dx: 10, dy: 0 };
    const result = after(nested, command);
    expect(result.nodes.n!.frame).toEqual({ x: 0, y: 0, width: 25, height: 15 });
    expect(result.nodes.o!.frame).toEqual({ x: 50, y: 50, width: 25, height: 15 });
    const during = after(nested, command, { refit: false });
    expect(during.nodes.o!.frame).toEqual(nested.nodes.o!.frame);
  });

  it('goes with its last source, and so does one around it', () => {
    const nested = documentWith({ o: bool({ n: bool({ a: {}, b: {} }) }), r: {} });
    const result = after(nested, { type: 'deleteNodes', ids: ['a', 'b'] });
    expect(Object.keys(result.nodes)).toEqual(['r']);
    const emptied = after(nested, {
      type: 'moveNodes',
      ids: ['a', 'b'],
      parent: 'page-1',
      index: 0,
    });
    expect(Object.keys(emptied.nodes).sort()).toEqual(['a', 'b', 'r']);
  });

  it('mirrors its sources and its own paints when it is flipped', () => {
    const gradient = {
      kind: 'linear',
      transform: [1, 0, 0, 1, 0, 0],
      stops: [
        { offset: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
        { offset: 1, color: { r: 1, g: 1, b: 1, a: 1 } },
      ],
      spread: 'pad',
    };
    const flipping = documentWith({ b1: two({ fills: [{ ...fill(0), paint: gradient }] }) });
    const command: DocumentCommand = { type: 'flipNodes', ids: ['b1'], axis: 'horizontal' };
    const result = after(flipping, command);
    expect(grouped(result)).toEqual(after(grouped(flipping), command));
    expect(result.nodes.a!.frame.x).toBe(20);
    const path = after(flattened(flipping), command);
    expect(node(result, 'b1', 'boolean').fills).toEqual(node(path, 'b1', 'path').fills);
    expect(node(result, 'b1', 'boolean').fills).not.toEqual(node(flipping, 'b1', 'boolean').fills);
  });

  it('scales its own strokes and effects with its sources', () => {
    const scaled = documentWith({ b1: two({ stroke: stroke(2), effects: [shadow()] }) });
    const command: DocumentCommand = {
      type: 'scaleNodes',
      ids: ['b1'],
      factor: 2,
      origin: { x: 0, y: 0 },
    };
    const result = after(scaled, command);
    expect(grouped(result)).toEqual(after(grouped(scaled), command));
    const own = node(result, 'b1', 'boolean');
    expect(own.frame).toEqual({ x: 200, y: 400, width: 160, height: 120 });
    expect(own.stroke!.width).toBe(4);
    expect(own.effects).toEqual([shadow({ offsetX: 4, offsetY: 6, radius: 8 })]);
    expect(node(result, 'a', 'rectangle').stroke!.width).toBe(6);
  });
});

describe('V129-E6 a boolean is styled as a path', () => {
  const styled = {
    b1: two({ rotation: 0.2 }),
    q: { ...box(0, 0, 9, 9), fills: [fill(0.9), fill(0.8)], stroke: stroke(5), opacity: 0.3 },
    g: { type: 'group', children: { r: {} }, blendMode: 'passThrough' },
  };
  const document: DocumentV8 = {
    ...documentWith(styled),
    colorStyles: [{ id: 'red', name: 'Red', paint: { r: 1, g: 0, b: 0, a: 1 } }],
  };
  const commands: Record<string, DocumentCommand> = {
    fills: { type: 'setNodeProps', id: 'b1', props: { fills: [fill(0.1)] as never } },
    'a new stroke': { type: 'addStroke', ids: ['b1'] },
    'a stroke position': {
      type: 'setNodeProps',
      id: 'b1',
      props: {
        stroke: stroke(4, { align: 'inside', dash: { pattern: [2, 1], phase: 0 } }) as never,
      },
    },
    'a stroke colour alone': {
      type: 'setStyle',
      ids: ['b1'],
      style: { stroke: { color: { r: 1, g: 1, b: 0, a: 1 } } },
    },
    'a blend mode': { type: 'setStyle', ids: ['b1'], style: { blendMode: 'screen' } },
    'an effect': { type: 'addEffect', ids: ['b1'], kind: 'innerShadow' },
    'a colour style': { type: 'bindProperty', ids: ['b1'], key: 'fill', ref: { style: 'red' } },
    'the swap of fill and stroke': { type: 'swapFillStroke', ids: ['b1'] },
  };
  /** The style fields of a node. */
  const look = (value: NodeV8) => {
    const {
      fills,
      stroke: bottom,
      moreStrokes,
      opacity,
      blendMode,
      effects,
      bindings,
    } = value as Extract<NodeV8, { type: 'path' }>;
    return { fills, bottom, moreStrokes, opacity, blendMode, effects, bindings };
  };

  for (const [name, command] of Object.entries(commands)) {
    it(`takes ${name}`, () => {
      const result = after(document, command);
      expect(look(result.nodes.b1!)).not.toEqual(look(document.nodes.b1!));
      const path = after({ ...flattened(document), colorStyles: document.colorStyles! }, command);
      expect(look(result.nodes.b1!)).toEqual(look(path.nodes.b1!));
      expect(result.nodes.a).toEqual(document.nodes.a);
    });
  }

  it('gives and takes a copied style', () => {
    const paste: DocumentCommand = { type: 'pasteStyle', ids: ['b1'] };
    for (const from of ['q', 'g']) {
      const context = { copiedStyle: copiedStyle(document, document.nodes[from]!) };
      const result = after(document, paste, context);
      const path = after(flattened(document), paste, context);
      expect(look(result.nodes.b1!), from).toEqual(look(path.nodes.b1!));
      expect(result.nodes.a).toEqual(document.nodes.a);
    }
    expect(copiedStyle(document, document.nodes.b1!)).toEqual(
      copiedStyle(flattened(document), flattened(document).nodes.b1!),
    );
  });

  it('has no corner radii or path to set', () => {
    for (const props of [{ cornerRadii: [1, 1, 1, 1] }, { path: PATH }, { clipContent: false }]) {
      const command = { type: 'setNodeProps', id: 'b1', props } as unknown as DocumentCommand;
      expect(failure(edit(document, command))).toEqual([
        'editor.invalid-command',
        `/props/${Object.keys(props)[0]}`,
      ]);
    }
  });
});

describe('V129-E4 a release', () => {
  it('gives each source back as it was, the opacity of the boolean aside', () => {
    const shapes = {
      a: {
        ...box(110.3, 205.7, 60, 40),
        rotation: 0.3,
        opacity: 0.6,
        stroke: stroke(3),
        effects: [shadow()],
        blendMode: 'multiply',
        locked: true,
      },
      b: { type: 'ellipse', ...box(130, 220, 50.1, 40), fills: [fill(0.5)] },
    };
    const start = documentWith({ under: {}, ...shapes, over: {} });
    // A create wraps its inputs as `groupNodes` does (E1); the command is U4's.
    const group = after(start, { type: 'groupNodes', ids: ['a', 'b'], kind: 'group' });
    const id = group.pages[0]!.children[1]!;
    const made = valid({
      ...group,
      nodes: {
        ...group.nodes,
        [id]: {
          ...group.nodes[id],
          type: 'boolean',
          op: 'union',
          fills: [fill(1)],
          stroke: null,
          opacity: 0.5,
          blendMode: 'normal',
        } as unknown as NodeV8,
      },
    });
    const released = after(made, { type: 'ungroupNodes', id });
    expect(released.pages).toEqual(start.pages);
    for (const source of ['a', 'b']) {
      const { frame, ...rest } = released.nodes[source]!;
      const { frame: before, ...stored } = start.nodes[source]!;
      expect(rest).toEqual(stored);
      expect([frame.width, frame.height]).toEqual([before.width, before.height]);
      close([frame.x, frame.y], [before.x, before.y]);
    }
    // A group's opacity goes into its children.
    const plain = after(grouped(made), { type: 'ungroupNodes', id });
    expect(plain.nodes.a!.opacity).toBe(0.3);
  });

  it('keeps the page placement of the sources of a turned boolean', () => {
    const turned = documentWith(SCENE());
    const released = after(turned, { type: 'ungroupNodes', id: 'b1' });
    expect(released.pages[0]!.children).toEqual(['a', 'b', 'p', 'r', 'f']);
    for (const id of ['a', 'b', 'p']) close(corners(released, id), corners(turned, id));
  });
});

describe('V129-E5 membership', () => {
  const document = valid(
    withText(
      build({
        g: {
          type: 'group',
          ...box(0, 0, 80, 60),
          children: { o: bool({ b1: two(box(0, 0, 80, 60)) }, box(0, 0, 80, 60)) },
        },
        t: text(),
        l: { type: 'frame', children: { r: {} } },
        s: symbol({ c: bool({ d: {}, e: {} }) }),
      }),
    ),
  );
  const refusals: Record<string, [DocumentCommand, string]> = {
    'a move of a text': [{ type: 'moveNodes', ids: ['t'], parent: 'b1', index: 0 }, '/parent'],
    'a move of a frame in a list drop': [
      { type: 'moveNodes', ids: ['l'], parent: 'b1', index: 0, order: 'index' },
      '/parent',
    ],
    'a frame made in it': [
      { type: 'createFrame', ...box(0, 0, 5, 5), parent: 'b1' } as never,
      '/parent',
    ],
    'a frame of its sources': [{ type: 'groupNodes', ids: ['a', 'b'], kind: 'frame' }, '/parent'],
    'a frame of one source': [{ type: 'groupNodes', ids: ['a'], kind: 'frame' }, '/parent'],
    'a component of its sources': [{ type: 'createSymbol', ids: ['a', 'b'] }, '/parent'],
    'a component of sources inside a component': [{ type: 'createSymbol', ids: ['d'] }, '/parent'],
    'auto layout around its sources': [{ type: 'addAutoLayout', ids: ['a', 'b'] }, '/parent'],
  };

  for (const [name, [command, path]] of Object.entries(refusals)) {
    it(`refuses ${name}`, () => {
      let drawn = 0;
      const ids = () => `n${++drawn}`;
      const answer = failure(edit(document, command, { ids }));
      expect(answer).toEqual(['editor.invalid-parent', path]);
      expect(drawn).toBe(0);
    });
  }

  it('is never the parent the editor chooses', () => {
    const inside = { x: 50, y: 30 };
    for (const scope of ['b1', 'o', 'g']) {
      expect(adoptionOwner(document, 'page-1', scope, inside), scope).toBe('g');
      expect(pasteTargetOf(document, { ids: () => 'x', activePage: 'page-1', scope }), scope).toBe(
        'g',
      );
    }
    // Directly on a page, and in a frame.
    const top = documentWith({
      f: { type: 'frame', ...box(0, 0, 500, 500), children: { b1: two() } },
      u: bool({ v: {} }),
    });
    const pasted = (scope: string) =>
      pasteTargetOf(top, { ids: () => 'x', activePage: 'page-1', scope });
    expect(adoptionOwner(top, 'page-1', 'u', { x: 900, y: 900 })).toBe('page-1');
    expect(pasted('u')).toBe('page-1');
    expect(adoptionOwner(top, 'page-1', 'b1', { x: 120, y: 220 })).toBe('f');
    expect(pasted('b1')).toBe('f');
  });

  it('keeps a source that is dragged inside its open scope', () => {
    const framed = documentWith({
      f: { type: 'frame', ...box(0, 0, 500, 500), children: { b1: two() } },
      h: { type: 'frame', ...box(600, 0, 500, 500), children: {} },
    });
    expect(dropAdoption(framed, 'page-1', 'b1', ['a'], { x: 120, y: 220 })).toBeNull();
    // The boolean itself is dropped as any layer is.
    expect(dropAdoption(framed, 'page-1', null, ['b1'], { x: 700, y: 50 })).toEqual({
      ids: ['b1'],
      parent: 'h',
    });
    // A shape dropped over it does not join it.
    const over = documentWith({ b1: two(), r: box(110, 210, 10, 10) });
    expect(dropAdoption(over, 'page-1', 'b1', ['r'], { x: 115, y: 215 })).toBeNull();
  });

  it('is refused as the source of a mask group', () => {
    const command: DocumentCommand = { type: 'groupNodes', ids: ['g', 't'], kind: 'maskGroup' };
    expect(failure(edit(document, command))[0]).toBe('editor.invalid-mask-source');
    const masks = documentWith({ b1: two(), r: {} });
    expect(
      failure(edit(masks, { type: 'groupNodes', ids: ['b1', 'r'], kind: 'maskGroup' }))[0],
    ).toBe('editor.invalid-mask-source');
  });
});

describe('V129-E6 commands with no target in a boolean', () => {
  const path = () => pathSpec({ ...box(0, 0, 30, 30), stroke: stroke(2) });
  const document = documentWith({
    f: {
      type: 'frame',
      ...box(0, 0, 300, 300),
      children: {
        r: { ...box(200, 200, 20, 20), stroke: stroke(2) },
        b1: bool(
          {
            a: { ...box(0, 0, 40, 40), stroke: stroke(2) },
            p: path(),
            n: bool({ q: path() }, box(0, 0, 30, 30)),
          },
          {
            ...box(0, 0, 40, 40),
            stroke: stroke(6),
          },
        ),
      },
    },
  });

  it('crops no image fill of a boolean, but one of a source', () => {
    const image = { kind: 'image', image: 'k', scaleMode: 'fill', scale: 1 };
    const fills = [fill(0, { paint: image })];
    const document = {
      ...build({
        b1: bool({ a: { ...box(0, 0, 80, 60), fills } }, { ...box(0, 0, 80, 60), fills }),
      }),
      images: { k: { width: 4, height: 4, mime: 'image/png', data: 'AAAA' } },
    } as unknown as DocumentV8;
    expect(cropTarget(document, 'page-1', 'b1')).toBeNull();
    expect(cropTarget(document, 'page-1', 'a')).not.toBeNull();
  });

  it('outlines no stroke of a boolean or its sources', () => {
    const outlined = after(document, { type: 'outlineStrokes', ids: ['f'] });
    expect(outlined.nodes.r).toBeUndefined();
    for (const id of ['b1', 'a', 'p', 'n', 'q']) {
      expect(outlined.nodes[id]).toEqual(document.nodes[id]);
    }
    for (const ids of [['b1'], ['a'], ['q'], ['b1', 'p']]) {
      expect(failure(edit(document, { type: 'outlineStrokes', ids }))[0]).toBe('editor.no-stroke');
    }
  });

  it('simplifies a source only when it is listed itself', () => {
    const simplify = (ids: string[]) =>
      edit(document, { type: 'simplifyPaths', ids, tolerance: 5 });
    expect(failure(simplify(['b1']))[0]).toBe('editor.not-a-path');
    expect(failure(simplify(['f']))[0]).toBe('editor.not-a-path');
    expect(simplify(['p']).ok).toBe(true);
    expect(simplify(['b1', 'q']).ok).toBe(true);
  });
});

describe('V129-E7 auto layout', () => {
  const row = {
    direction: 'horizontal',
    gap: 10,
    padding: [0, 0, 0, 0],
    primaryAlign: 'start',
    counterAlign: 'start',
  };
  const document = after(
    documentWith({
      f: {
        type: 'frame',
        ...box(0, 0, 500, 100),
        autoLayout: row,
        children: { b1: two(box(0, 0, 80, 60)), r: box(90, 0, 20, 20) },
      },
    }),
    { type: 'setNodeProps', id: 'f', props: { name: 'Row' } },
  );

  it('places a boolean by its frame, and never its sources', () => {
    const wider: DocumentCommand = {
      type: 'setFrames',
      frames: [{ id: 'b', ...box(30, 20, 100, 40) }],
    };
    const result = after(document, wider);
    expect(result.nodes.b1!.frame).toEqual({ x: 0, y: 0, width: 130, height: 60 });
    expect(result.nodes.r!.frame.x).toBe(140);
    expect(result.nodes.b!.frame).toEqual({ x: 30, y: 20, width: 100, height: 40 });
    expect(grouped(result)).toEqual(after(grouped(document), wider));
  });

  it('gives it no share of the free space', () => {
    const command: DocumentCommand = {
      type: 'setLayout',
      ids: ['b1'],
      layoutSizing: { horizontal: 'fill' },
    };
    const result = after(document, command);
    expect(result.nodes.b1!.frame.width).toBe(80);
    expect(grouped(result)).toEqual(after(grouped(document), command));
  });
});

describe('V129-S5 the counts of a boolean are those of a path', () => {
  const spread = [shadow({ kind: 'innerShadow', spread: 3 })];
  /** Sources that would pass every limit if they counted. */
  const sources = () => ({
    a: { ...box(0, 0, 80, 60), effects: spread, opacity: 0.5, fills: [fill(1)] },
    n: bool(
      {
        c: { ...box(0, 0, 9, 9), blendMode: 'multiply', fills: [fill(1, { blendMode: 'screen' })] },
      },
      { ...box(0, 0, 9, 9), opacity: 0.5, effects: spread, blendMode: 'multiply' },
    ),
  });
  const looks: Record<string, object> = {
    plain: {},
    'at half opacity': { opacity: 0.5 },
    'at half opacity with two fills': { opacity: 0.5, fills: [fill(1), fill(0)] },
    'with a blend mode': { blendMode: 'multiply' },
    'with a blended fill': { fills: [fill(1, { blendMode: 'multiply' })] },
    'with a blended fill and an opacity': {
      fills: [fill(1, { blendMode: 'multiply' })],
      opacity: 0.5,
    },
    'with a shadow': { effects: [shadow()] },
    'with a spread shadow': { effects: spread, fills: [fill(1)] },
  };
  /** `levels` of `type` around `inner`, each a clip level or an isolation level. */
  const around = (
    type: string,
    levels: number,
    more: object,
    inner: Parameters<typeof build>[0],
  ) => {
    let held = inner;
    for (let at = levels; at > 0; at -= 1) {
      held = { [`w${at}`]: { type, children: held, ...more } };
    }
    return build(held);
  };

  for (const [name, more] of Object.entries(looks)) {
    it(`${name}: isolation and clip depth`, () => {
      const verdicts: string[] = [];
      for (let levels = 28; levels <= 34; levels += 1) {
        const inner = { b1: bool(sources(), { ...box(0, 0, 80, 60), ...more }) };
        const layers = valid(around('group', levels, { opacity: 0.5 }, inner));
        const frames = valid(around('frame', levels, { clipContent: true }, inner));
        for (const [document, check] of [
          [layers, documentIsolationViolation],
          [frames, documentClipViolation],
        ] as const) {
          const found = check(document);
          expect(found, `${levels}`).toBe(check(flattened(document)));
          verdicts.push(found === null ? 'fits' : 'breaks');
        }
      }
      expect(verdicts).toContain('fits');
      expect(verdicts).toContain('breaks');
    });
  }

  it('lets an edit of a source pass at the deepest place a path has', () => {
    const inner = { b1: bool(sources(), box(0, 0, 80, 60)) };
    const layers = valid(around('group', 32, { opacity: 0.5 }, inner));
    expect(documentIsolationViolation(layers)).toBeNull();
    const styles: DocumentCommand[] = [
      { type: 'setStyle', ids: ['a'], style: { opacity: 0.1 } },
      { type: 'setStyle', ids: ['a', 'c'], style: { blendMode: 'screen' } },
      { type: 'addEffect', ids: ['n'], kind: 'dropShadow' },
      {
        type: 'createRectangle',
        parent: 'b1',
        ...box(0, 0, 5, 5),
        fills: [fill(1, { blendMode: 'multiply' })] as never,
      },
      { type: 'duplicateNodes', ids: ['n'] },
    ];
    for (const command of styles) after(layers, command);
    // The boolean itself is a leaf layer there, which a path is refused too.
    const blend: DocumentCommand = {
      type: 'setNodeProps',
      id: 'b1',
      props: { blendMode: 'multiply' },
    };
    const answer = failure(edit(layers, blend));
    expect(answer[0]).toBe('editor.isolation-depth');
    expect(answer).toEqual(failure(edit(flattened(layers), blend)));
    const frames = valid(around('frame', 32, {}, inner));
    after(frames, {
      type: 'setEffect',
      ids: ['a'],
      index: 0,
      patch: { spread: 9 },
    } as never);
    after(frames, { type: 'createRectangle', parent: 'b1', ...box(0, 0, 5, 5) });
  });

  it('counts no clip level for a source that a command makes, moves or gives a spread', () => {
    const inner = (effects: object[]) => ({
      b1: bool({ a: { ...box(0, 0, 80, 60), effects, fills: [fill(1)] } }, box(0, 0, 80, 60)),
    });
    const flat = valid(around('frame', 32, {}, inner([shadow({ kind: 'innerShadow' })])));
    after(flat, { type: 'setEffect', ids: ['a'], index: 0, patch: { spread: 9 } });
    let held: Parameters<typeof build>[0] = inner(spread);
    for (let at = 32; at > 0; at -= 1) held = { [`w${at}`]: { type: 'frame', children: held } };
    const r = { ...box(0, 0, 9, 9), effects: spread, fills: [fill(1)] };
    const deep = documentWith({ ...held, r });
    const commands: DocumentCommand[] = [
      { type: 'duplicateNodes', ids: ['a'] },
      { type: 'duplicateNodes', ids: ['b1'] },
      { type: 'duplicateNodes', ids: ['w2'] },
      { type: 'duplicatePage', id: 'page-1' },
      { type: 'moveNodes', ids: ['r'], parent: 'b1', index: 1 },
    ];
    for (const command of commands) after(deep, command);
    // Beside the boolean the same layer sits too deep.
    const beside: DocumentCommand = { type: 'moveNodes', ids: ['r'], parent: 'w32', index: 1 };
    expect(failure(edit(deep, beside))).toEqual(['editor.clip-depth', '/nodes/r/parent']);
  });

  it('counts a level of the tree for a boolean', () => {
    const at = (levels: number) => refused(build(chain('g', levels, { b1: bool({ a: {} }) })));
    expect(at(255)).toBe('ok');
    expect(at(256)).toEqual(['document.invalid-field', '/nodes/a/parent']);
  });
});
