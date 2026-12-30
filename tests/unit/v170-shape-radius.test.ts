import {
  FORMAT_REVISION,
  parseDocument,
  serializeDocument,
  validateDocument,
  validateShapeRecipe,
  type DocumentV8,
  type PathNodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { contentBox } from '../../packages/editor-core/src/content-box.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { buildExportScene, exportSceneToSvg } from '../../packages/editor-core/src/export.js';
import { boundsOf, hitsAt } from '../../packages/editor-core/src/hit-test.js';
import type { DocumentCommand } from '../../packages/editor-core/src/index.js';
import { inStep, shapePath } from '../../packages/editor-core/src/shape-recipe.js';
import { starExtension } from '../../packages/editor-core/src/star.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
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
import { after, bool, box, documentWith, fill, stroke } from '../support/v129-documents.js';
import { custom, drawn, editorOn, newResults } from '../support/v129-oracle.js';
import {
  arc,
  copies,
  expectInStep,
  PAGE_TEXT,
  pathNode,
  polygon,
  shaped,
  twinOf,
} from '../support/v131-shapes.js';

// V-170 unit U2 (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md): the keys
// `radius` and `cornerRadius` in the format and in the commands that take them (V170-A10), a
// polygon that follows its frame (A12) and what reads the rounded points (A13).

const TURN = Math.PI / 6;
const BOTH = { constraints: { horizontal: 'scale', vertical: 'scale' } };
const round = (sides = 5, radius = 6, flips: object = {}) => polygon(sides, { radius, ...flips });
const star = (data: object = {}, more: object = {}) => ({
  ...{ type: 'custom', customType: 'ext.star', ...box(0, 0, 100, 100) },
  data: { points: 5, innerRatio: 0.5, ...data },
  fills: [fill(1)],
  ...more,
});
const frame = (id: string, x: number, y: number, width: number, height: number) =>
  ({ type: 'setFrames', frames: [{ id, ...box(x, y, width, height) }] }) as const;
const reload = (document: DocumentV8): DocumentV8 =>
  JSON.parse(JSON.stringify(document)) as DocumentV8;
const cubics = (node: Pick<PathNodeV8, 'path'>) =>
  node.path.verbs.filter((verb) => verb === 'cubic').length;

describe('V170-A10 the keys in the format', () => {
  it('are written in their place and read back', () => {
    const document = documentWith({
      p: shaped(round(5, 6.5, { flipX: true }), box(0, 0, 60, 60)),
      s: star({ cornerRadius: 4 }),
      square: star({ cornerRadius: 0 }),
    });
    const read = validateDocument(reload(document));
    if (!read.ok) throw new Error(`${read.code} ${read.path}`);
    const text = serializeDocument(read.document);
    expect(text).toMatch(/"sides":\s*5,\s*"radius":\s*6.5,\s*"flipX":\s*true/u);
    const again = parseDocument(text);
    expect(again).toMatchObject({ ok: true });
    expect(again.ok && serializeDocument(again.document)).toBe(text);
    expect(pathNode(read.document, 'p').shape).toEqual(round(5, 6.5, { flipX: true }));
    expect(read.document.nodes.s).toMatchObject({ data: { cornerRadius: 4 } });
  });

  it('refuse every other value with its path, and a radius on an arc', () => {
    for (const radius of [0, -1, '6', null, NaN, Infinity, true]) {
      expect(validateShapeRecipe({ kind: 'polygon', sides: 5, radius })).toEqual({
        ...{ ok: false, code: 'document.invalid-field', path: '/radius' },
      });
      const document = reload(documentWith({ p: shaped(polygon(5)) })) as unknown as {
        nodes: { p: { shape: object } };
      };
      document.nodes.p.shape = { ...document.nodes.p.shape, radius };
      expect(validateDocument(document)).toMatchObject({ path: '/nodes/p/shape/radius' });
    }
    expect(validateShapeRecipe({ ...arc(0, 90), radius: 3 })).toMatchObject({ ok: false });
    const editor = editorOn(documentWith({ s: star() }));
    for (const cornerRadius of [-1, '6', null, true]) {
      const data = { points: 5, innerRatio: 0.5, cornerRadius };
      const result = editor.execute({ type: 'setNodeProps', id: 's', props: { data } });
      expect(result, String(cornerRadius)).toMatchObject({ ok: false, path: '/nodes/s/data' });
    }
    const extra = { points: 5, innerRatio: 0.5, cornerRadius: 1, more: 1 };
    const refused = editor.execute({ type: 'setNodeProps', id: 's', props: { data: extra } });
    expect(refused.ok).toBe(false);
  });

  it('raise the format revision, each alone, and only where they are held', () => {
    const rule = REVISION_RULES.find(
      ({ item }) => item === 'V-170 polygon and star corner radius',
    )!;
    expect(rule.revision).toBe(26);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(26);
    const before = REVISION_RULES.filter(({ revision }) => revision < rule.revision);
    const newer = { ok: false, code: 'document.newer-version' };
    for (const [name, document] of Object.entries({
      polygon: documentWith({ g: { type: 'group', children: { p: shaped(round()) } } }),
      star: documentWith({ s: star({ cornerRadius: 1 }) }),
      // A build before this one refuses a third key whatever its value.
      zero: documentWith({ s: star({ cornerRadius: 0 }) }),
    })) {
      const text = serializeDocument(document);
      expect(JSON.parse(text), name).toMatchObject({ formatRevision: 26 });
      expect(requiredRevision(document, before), name).toBeLessThan(26);
      expect(parseDocumentAt(text, 25), name).toMatchObject(newer);
      const next = JSON.stringify({ ...document, formatRevision: FORMAT_REVISION + 1 });
      expect(parseDocument(next), name).toMatchObject(newer);
    }
    expect(requiredRevision(documentWith({ p: shaped(polygon(5)) }))).toBe(8);
    expect(requiredRevision(documentWith({ s: star() }))).toBe(1);
    // Another extension's data can use the word.
    const other = star({ cornerRadius: 1 }, { customType: 'acme.thing' });
    expect(requiredRevision(documentWith({ o: other }))).toBe(1);
    // Without the keys: the committed bytes, and what a page of recipes held before.
    const levels = parseDocument(fixtureText('three-levels.json'));
    expect(levels.ok && serializeDocument(levels.document)).toBe(fixtureText('three-levels.json'));
    const page = parseDocument(PAGE_TEXT);
    if (!page.ok) throw new Error(page.code);
    expect(JSON.parse(serializeDocument(page.document))).toEqual(JSON.parse(PAGE_TEXT));
  });

  it('are left out by a command that gives 0', () => {
    const at = { frame: box(0, 0, 60, 40).frame } as const;
    const made = after(documentWith({}), { type: 'createShape', shape: round(5, 0), ...at });
    expect(made).toEqual(
      after(documentWith({}), { type: 'createShape', shape: polygon(5), ...at }),
    );
    const rounder = after(made, { type: 'setNodeShape', id: 'n1', shape: round() });
    expect(pathNode(rounder, 'n1')).toMatchObject({
      ...{ shape: round(), path: shapePath(round(), at.frame) },
    });
    expect(after(rounder, { type: 'setNodeShape', id: 'n1', shape: round(5, 0) })).toEqual(made);
    const editor = editorOn(documentWith({ p: shaped(polygon(5)), a: shaped(arc(0, 90)) }));
    const bad = (id: string, shape: object) =>
      fails(
        editor,
        { type: 'setNodeShape', id, shape } as never,
        'editor.invalid-command',
        '/shape',
      );
    bad('p', round(5, -1));
    bad('a', { ...arc(0, 90), radius: 0 });
  });

  it('are stored where the drawn radius stays the same, and an equal recipe is no edit', () => {
    const editor = editorOn(documentWith({ p: shaped(round(5, 1000), box(0, 0, 60, 60)) }));
    const set = { type: 'setNodeShape', id: 'p', shape: round(5, 2000) } as const;
    const { path } = pathNode(documentOf(editor), 'p');
    ok(editor, set);
    const next = documentOf(editor);
    expect(pathNode(next, 'p')).toMatchObject({ shape: round(5, 2000), path });
    const depth = editor.getSnapshot().history.undoDepth;
    ok(editor, set);
    expect(documentOf(editor)).toBe(next);
    expect(editor.getSnapshot().history.undoDepth).toBe(depth);
  });

  it('are taken by `ext.star.create`, which writes the key only above 0', () => {
    const editor = editorOn(documentWith({}));
    const create = (args: object) =>
      editor.execute({
        ...{ type: 'runCommand', id: 'ext.star.create' },
        args: { frame: box(0, 0, 100, 100).frame, ...args },
      });
    const dataOf = (args: object) => {
      const made = create(args);
      if (!made.ok) throw new Error(made.code);
      return (nodeOf(editor, made.ids[0]!) as { data?: unknown }).data;
    };
    const plain = { points: 5, innerRatio: 0.5 };
    expect(dataOf({ cornerRadius: 7 })).toEqual({ ...plain, cornerRadius: 7 });
    expect(dataOf({ cornerRadius: 0 })).toEqual(plain);
    expect(dataOf({})).toEqual(plain);
    expect(create({ cornerRadius: -1 }).ok).toBe(false);
    expect(create({ cornerRadius: '7' }).ok).toBe(false);
    const { validate } = starExtension.nodeTypes![0]!;
    expect(validate({ ...plain, cornerRadius: 7 })).toBe(true);
    expect(validate({ ...plain, cornerRadius: Infinity })).toBe(false);
  });
});

describe('V170-A12 a rounded polygon follows its frame', () => {
  const inner = { ...box(10, 10, 40, 24), ...BOTH };
  const row = {
    ...{ direction: 'horizontal', gap: 0, padding: [0, 0, 0, 0] },
    ...{ primaryAlign: 'start', counterAlign: 'start' },
  };
  const page = documentWith({
    p: shaped(round(), box(100, 100, 60, 60)),
    turned: shaped(round(7), { ...box(300, 100, 60, 40), rotation: TURN }),
    g: {
      type: 'group',
      ...box(0, 300, 100, 80),
      children: { a: shaped(round(), { ...inner, rotation: TURN }), edge: box(0, 0, 100, 80) },
    },
    f: { type: 'frame', ...box(200, 300, 100, 80), children: { b: shaped(round(4), inner) } },
    row: {
      type: 'frame',
      ...box(400, 300, 100, 80),
      autoLayout: row,
      children: {
        c: shaped(round(8), {
          ...box(0, 0, 100, 40),
          layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
        }),
      },
    },
    s: symbol({ e: shaped(round(6, 4), inner) }, box(0, 500, 100, 80)),
    same: instance('s', box(200, 500, 100, 80)),
    wide: instance('s', box(400, 500, 250, 80)),
    tall: instance('s', box(900, 500, 100, 200)),
    flipped: instance('s', { ...box(700, 500, 100, 80), flipX: true }),
    outer: symbol(
      { nested: instance('s', { ...box(0, 0, 50, 90), ...BOTH }) },
      box(0, 700, 60, 90),
    ),
    deep: instance('outer', box(200, 700, 180, 90)),
  });
  const copyOf = (document: DocumentV8, id: string): PathNodeV8 => {
    const made = new ExpansionCache().expand(document, id);
    if (made?.ok !== true) throw new Error(`${id} does not expand`);
    return [...copies(made.expansion)].find((node) => node.type === 'path') as PathNodeV8;
  };

  it('starts in step, with circular corners in the copies of other sizes', () => {
    expect(expectInStep(page)).toBe(12);
    const { path } = pathNode(page, 'e');
    // At the component's size it has the component's very points.
    expect(copyOf(page, 'same')).toBe(page.nodes.e);
    for (const id of ['wide', 'tall', 'deep']) {
      const copy = copyOf(page, id);
      expect(copy.path, id).not.toEqual(path);
      expect(copy.path, id).toEqual(shapePath(round(6, 4), copy.frame));
    }
    expect(copyOf(page, 'flipped').path).toEqual(
      shapePath(round(6, 4, { flipX: true }), page.nodes.e!.frame),
    );
  });

  it.each<[string, DocumentCommand, string]>([
    ['a stretch', frame('p', 100, 100, 200, 13), 'p'],
    ['a stretch of a turned one', frame('turned', 300, 100, 13, 90), 'turned'],
    ['its frame', frame('f', 200, 300, 300, 20), 'b'],
    ['auto layout', frame('row', 400, 300, 33, 80), 'c'],
    ['its component', frame('s', 0, 500, 77, 200), 'e'],
  ])('in %s', (_, command, id) => {
    const editor = editorOn(page);
    ok(editor, command);
    const next = documentOf(editor);
    expect(pathNode(next, id).path).not.toEqual(pathNode(page, id).path);
    expect(pathNode(next, id).shape).toEqual(pathNode(page, id).shape);
    expect(expectInStep(next)).toBe(12);
    ok(editor, { type: 'undo' });
    expect(documentOf(editor)).toEqual(page);
    ok(editor, { type: 'redo' });
    expect(documentOf(editor)).toEqual(next);
  });

  it('in the instances of a component with auto layout, flipped and nested ones too', () => {
    const filling = {
      ...box(0, 0, 100, 40),
      layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
    };
    const document = documentWith({
      s: symbol({ e: shaped(round(8), filling) }, { ...box(0, 0, 100, 40), autoLayout: row }),
      wide: instance('s', box(0, 100, 230, 40)),
      flipped: instance('s', { ...box(0, 200, 230, 40), flipX: true }),
      outer: symbol(
        { inner: instance('s', { ...box(0, 0, 100, 40), ...BOTH }) },
        box(0, 300, 100, 40),
      ),
      deep: instance('outer', box(0, 400, 300, 80)),
    });
    expect(expectInStep(document)).toBe(5);
    for (const [id, width] of [
      ['wide', 230],
      ['flipped', 230],
      ['deep', 300],
    ] as const) {
      const copy = copyOf(document, id);
      expect(copy.frame.width, id).toBeCloseTo(width, 9);
      expect(copy.path, id).toEqual(shapePath(copy.shape!, copy.frame));
      expect(copy.path, id).not.toEqual(pathNode(document, 'e').path);
    }
  });

  it('becomes a plain path where one without a radius does (V131-E4)', () => {
    const anchor = { subpath: 0, anchor: 1 };
    const cases: [string, DocumentCommand][] = [
      ['p', { type: 'movePathAnchors', id: 'p', anchors: [anchor], dx: 1, dy: 0 }],
      ['p', { type: 'setPathHandle', id: 'p', anchor, side: 'in', to: { x: 120, y: 90 } }],
      ['p', { type: 'insertPathAnchor', id: 'p', subpath: 0, segment: 1, t: 0.5 }],
      ['p', { type: 'removePathAnchors', id: 'p', anchors: [anchor] }],
      ['p', { type: 'openPathSubpath', id: 'p', subpath: 0 }],
      ['p', { type: 'simplifyPaths', ids: ['p'], tolerance: 5 }],
      ['a', frame('g', 0, 300, 200, 80)],
    ];
    for (const [id, command] of cases) {
      const next = after(page, command);
      expect(pathNode(next, id).shape, command.type).toBeUndefined();
      expectInStep(next);
      // Its points are those its plain twin gets.
      expect(pathNode(next, id).path).toEqual(pathNode(after(twinOf(page), command), id).path);
    }
    // In an instance, too.
    const turned = documentWith({
      s: symbol({ e: shaped(round(), { ...inner, rotation: TURN }) }, box(0, 0, 100, 80)),
      i: instance('s', box(200, 0, 200, 80)),
      even: instance('s', box(200, 200, 200, 160)),
    });
    expect(copyOf(turned, 'i')).not.toHaveProperty('shape');
    expect(copyOf(turned, 'even')).toHaveProperty('shape', round());
    expectInStep(turned);
  });

  it('has its radius multiplied by a scale, and none where that leaves nothing', () => {
    const twice = after(page, { type: 'scaleNodes', ids: ['p', 'f', 's'], factor: 2 });
    expect(pathNode(twice, 'p')).toMatchObject({
      ...{ shape: round(5, 12), path: pathNode(page, 'p').path },
    });
    expect(pathNode(twice, 'b').shape).toEqual(round(4, 12));
    expect(pathNode(twice, 'e').shape).toEqual(round(6, 8));
    expectInStep(twice);
    const least = documentWith({ p: shaped(round(5, Number.MIN_VALUE), box(0, 0, 60, 60)) });
    const none = after(least, { type: 'scaleNodes', ids: ['p'], factor: 0.1 });
    expect(pathNode(none, 'p').shape).toEqual(polygon(5));
    expect(JSON.stringify(pathNode(none, 'p').shape)).not.toContain('radius');
    // A star's data is not scaled.
    const stars = documentWith({ s: star({ cornerRadius: 4 }) });
    const scaled = after(stars, { type: 'scaleNodes', ids: ['s'], factor: 2 });
    expect(scaled.nodes.s).toMatchObject({ data: { cornerRadius: 4 } });
  });

  it('has sharp corners in a frame without a width, and round ones again after it', () => {
    const flat = documentWith({ p: shaped(round(), box(0, 0, 0, 40)) });
    expect(pathNode(flat, 'p').path).toEqual(shapePath(polygon(5)));
    const wide = after(flat, frame('p', 0, 0, 60, 40));
    expect(pathNode(wide, 'p').path).toEqual(shapePath(round(), box(0, 0, 60, 40).frame));
  });

  it('draws stored points out of step until it is written, in an instance as well', () => {
    const stale = {
      ...shaped(round(4), { ...box(0, 0, 60, 60), ...BOTH }),
      path: shapePath(polygon(3)),
    };
    const document = documentWith({
      s: symbol({ o: stale }, box(0, 0, 60, 60)),
      i: instance('s', box(100, 0, 60, 60)),
      mirrored: instance('s', { ...box(200, 0, 60, 60), flipY: true }),
      large: instance('s', box(300, 0, 120, 60)),
      other: {},
    });
    const triangle = shapePath(polygon(3));
    // As its plain twin draws, but for the copy of another size.
    const scene = (from: DocumentV8) =>
      [...drawn(from).nodes].filter(([id]) => !id.startsWith('large'));
    expect(scene(document)).toEqual(scene(twinOf(document)));
    expect(copyOf(document, 'i').path).toEqual(triangle);
    expect(copyOf(document, 'mirrored').path).toEqual(shapePath(polygon(3, { flipY: true })));
    expect(copyOf(document, 'large').path).toEqual(shapePath(round(4), box(0, 0, 120, 60).frame));
    // An edit of another node leaves it, and an equal recipe writes it.
    const moved = after(document, { type: 'nudgeNodes', ids: ['other', 'i'], dx: 1, dy: 0 });
    expect(pathNode(moved, 'o').path).toEqual(triangle);
    for (const command of [
      { type: 'setNodeShape', id: 'o', shape: round(4) },
      { type: 'setNodeProps', id: 'o', props: { opacity: 0.5 } },
      { type: 'setStyle', ids: ['o'], style: { opacity: 0.5 } },
    ] as DocumentCommand[]) {
      const written = after(document, command);
      expect(expectInStep(written), command.type).toBe(4);
      expect(copyOf(written, 'i').path).toEqual(shapePath(round(4), box(0, 0, 60, 60).frame));
    }
  });

  it('takes the points of the size a variable mode gives it, on the page and in an instance', () => {
    // The variable gives the width of the frame around the polygon, which scales with it.
    const sized = (id: string) => ({
      type: 'frame',
      ...box(0, 0, 40, 60),
      children: { [id]: shaped(round(), { ...box(0, 0, 40, 60), ...BOTH }) },
    });
    const editor = editorOn(
      documentWith({
        around: sized('p'),
        s: symbol({ within: sized('e') }, box(0, 100, 100, 80)),
        f: {
          type: 'frame',
          ...box(200, 100, 100, 80),
          children: { i: instance('s', box(0, 0, 100, 80)) },
        },
      }),
    );
    const [width] = ok(editor, {
      ...{ type: 'createVariable', name: 'Width', kind: 'number', value: 40 },
    } as never);
    for (const id of ['around', 'within']) {
      ok(editor, {
        ...{ type: 'bindProperty', ids: [id], key: 'width', ref: { variable: width! } },
      } as never);
    }
    const [wide] = ok(editor, { type: 'addVariableMode', name: 'Wide' });
    const first = documentOf(editor).variables!.modes[0]!.id;
    ok(editor, {
      ...{ type: 'updateVariable', id: width!, values: { [first]: 40, [wide!]: 130 } },
    } as never);
    ok(editor, { type: 'setNodeVariableMode', ids: ['f'], mode: wide! });
    // The component keeps its size, and its instance in the frame shows the mode's.
    const placed = documentOf(editor);
    expect(pathNode(placed, 'e').frame.width).toBe(40);
    const copy = copyOf(placed, 'i');
    expect(copy.frame.width).toBe(130);
    expect(copy.path).toEqual(shapePath(round(), box(0, 0, 130, 60).frame));
    expectInStep(placed);
    ok(editor, { type: 'setVariableMode', id: wide! });
    for (const id of ['p', 'e']) {
      const node = pathNode(documentOf(editor), id);
      expect(node.frame.width).toBe(130);
      expect(node.path).toEqual(shapePath(round(), node.frame));
    }
    ok(editor, { type: 'undo' });
    expect(documentOf(editor)).toEqual(placed);
  });

  it('follows a drag of a handle, with the points of the command that ends it', () => {
    const editor = editorOn(page);
    ok(editor, { type: 'setSelection', ids: ['p'] });
    const modifiers = { shift: false, alt: false, meta: false, ctrl: false };
    const send = (kind: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number) =>
      ok(editor, { type: 'input', event: { kind, point: { x, y }, modifiers } });
    send('pointerdown', 160, 160);
    for (const [x, y] of [
      [200, 120],
      [90, 130],
      [260, 140],
    ] as const) {
      send('pointermove', x, y);
      expectInStep(documentOf(editor), `${x}, ${y}`);
    }
    send('pointerup', 260, 140);
    const node = pathNode(documentOf(editor), 'p');
    expect(node.frame).toMatchObject({ width: 160, height: 40 });
    expect(node.shape).toEqual(round());
    expect(inStep(node.path, round(), node.frame)).toBe(true);
  });

  it('stays in step in a copy, a pasted text, a detached instance and a copied page', () => {
    const editor = editorOn(page);
    ok(editor, { type: 'duplicateNodes', ids: ['p', 'g'] });
    ok(editor, { type: 'detachInstances', ids: ['wide', 'flipped'] });
    ok(editor, { type: 'duplicatePage', id: 'page-1' });
    expect(expectInStep(documentOf(editor))).toBe(28);
    ok(editor, { type: 'copy', ids: ['p', 'deep'] });
    const into = editorOn(documentWith({}));
    ok(into, { type: 'paste', text: editor.query({ type: 'clipboard' })! });
    expect(expectInStep(documentOf(into))).toBe(2);
    expect(JSON.parse(textOf(into))).toMatchObject({ formatRevision: 26 });
  });
});

describe('V170-A13 what reads the rounded points', () => {
  const at = (x: number, y: number, more: object = {}) => ({ ...box(x, y, 100, 100), ...more });
  const page = documentWith({
    p: shaped(round(4, 20), at(0, 0, { stroke: stroke(2) })),
    sharp: shaped(polygon(4), at(200, 0, { stroke: stroke(2) })),
    s: star({ cornerRadius: 6 }, at(400, 0)),
    plain: star({}, at(600, 0)),
    card: symbol({ inside: star({ cornerRadius: 6 }) }, at(0, 200)),
    i: instance('card', at(200, 200)),
    wide: instance('card', { ...box(400, 200, 200, 100) }),
  });

  it('leaves the frame, the content box and the selection box to the sharp polygon', () => {
    const editor = editorOn(page);
    const before = nodeOf(editor, 'sharp').frame;
    oneStep(editor, { type: 'setNodeShape', id: 'sharp', shape: round(4, 30) });
    const next = documentOf(editor);
    expect(next.nodes.sharp!.frame).toEqual(before);
    for (const id of ['p', 'sharp']) {
      const node = next.nodes[id]!;
      expect(contentBox(node, (key) => next.nodes[key])).toEqual({ ...node.frame, x: 0, y: 0 });
      expect(boundsOf(next, [id], newResults())).toEqual(node.frame);
      expect(visualBounds(next, node)).toEqual(visualBounds(page, page.nodes[id]!));
    }
  });

  it('is not hit in a corner, where the sharp shape is', () => {
    // The top corner of a square on its tip, and of a star; both are at the middle of the top.
    const hits = (id: string, y: number) =>
      hitsAt(page, 'page-1', { x: page.nodes[id]!.frame.x + 50, y }, 128, custom).includes(id);
    expect([hits('p', 3), hits('sharp', 3), hits('p', 20)]).toEqual([false, true, true]);
    expect([hits('s', 4), hits('plain', 4), hits('s', 25)]).toEqual([false, true, true]);
    expect([hits('i', 204), hits('i', 225)]).toEqual([false, true]);
  });

  it('gives a boolean and an export its rounded outline', () => {
    const union = documentWith({
      b: bool({ a: shaped(round(4, 20), at(0, 0)), c: box(60, 60, 60, 60) }, at(0, 0)),
    });
    const outcome = newResults().result(union.nodes.b as never, (id) => union.nodes[id]);
    if (outcome.state !== 'ok') throw new Error(outcome.state);
    expect(outcome.contours.flat().filter(({ kind }) => kind === 'cubic').length).toBeGreaterThan(
      2,
    );
    const scene = (ids: string[]) =>
      buildExportScene(
        {
          ...{ document: page, pageId: 'page-1', custom, expansions: new ExpansionCache() },
          layout: undefined,
        },
        ids,
      )!;
    const curves = (ids: string[]) => {
      const text = exportSceneToSvg(scene(ids));
      return (/ d="([^"]*)"/u.exec(text)?.[1]?.match(/C/gu) ?? []).length;
    };
    expect([curves(['p']), curves(['sharp'])]).toEqual([4, 0]);
    // The five points of a star take two cubics each, its inner corners one.
    expect([curves(['s']), curves(['plain']), curves(['i'])]).toEqual([15, 0, 15]);
    expect(cubics(pathNode(page, 'p'))).toBe(4);
  });

  it('rounds a star in an instance in the size it has there', () => {
    const outline = (width: number) =>
      custom(
        documentWith({ s: star({ cornerRadius: 6 }, box(0, 0, width, 100)) }).nodes.s as never,
      );
    for (const [id, width] of [
      ['s', 100],
      ['i', 100],
      ['wide', 200],
    ] as const) {
      const made = JSON.stringify(
        [...drawn(page).nodes].filter(([key]) => key === id || key.startsWith(`${id}\u0000`)),
      );
      expect(made, id).toContain(JSON.stringify(outline(width)!.points));
    }
  });

  it('draws a rounded star in an empty frame as a plain one', () => {
    const flat = (data: object) =>
      custom(documentWith({ s: star(data, box(0, 0, 0, 40)) }).nodes.s as never);
    expect(flat({ cornerRadius: 6 })).toEqual(flat({}));
  });
});
