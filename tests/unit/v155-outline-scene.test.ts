import type { DocumentV8, NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { BooleanResults } from '../../packages/editor-core/src/boolean-result.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { apply } from '../../packages/editor-core/src/geometry.js';
import type { OutlineItem } from '../../packages/editor-core/src/index.js';
import { OutlineSceneReader } from '../../packages/editor-core/src/outline-scene.js';
import {
  clampedRadii,
  expandedId,
  rectangleOutline,
} from '../../packages/editor-core/src/projector.js';
import { TEXT_LAYOUT_CACHE_SIZE } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { instance, symbol } from '../support/v122-nested.js';
import { bool, box, PATH, stroke } from '../support/v129-documents.js';
import { base as modes } from '../support/v138-instances.js';
import { arc, polygon, shaped } from '../support/v131-shapes.js';
import {
  BLUE,
  documentWith,
  frame,
  RED,
  rect,
  run,
  text,
  type Spec,
} from '../support/v153-colours.js';
import { itemsOf, lineSpec, ok, outlineEditor, star } from '../support/v155-random-documents.js';

// V-155 contract (docs/plans/viz-v155-outline-view-pixel-grid-contract.md), V155-A02 and A04: the
// items of the `outlineScene` query for each kind of layer, and the objects it keeps.

const outlined = (page: Record<string, Spec>) => itemsOf(outlineEditor(documentWith(page)));
const ids = (items: readonly OutlineItem[]) => items.map(({ id }) => id);
const item = (items: readonly OutlineItem[], id: string): OutlineItem => {
  const found = items.filter((held) => held.id === id);
  if (found.length !== 1) throw new Error(`${found.length} items ${JSON.stringify(id)}`);
  return found[0]!;
};
const path = (items: readonly OutlineItem[], id: string) => {
  const held = item(items, id);
  if (held.kind !== 'path') throw new Error(`${id} is ${held.kind}`);
  return held;
};
const words = (items: readonly OutlineItem[], id: string) => {
  const held = item(items, id);
  if (held.kind !== 'text') throw new Error(`${id} is ${held.kind}`);
  return held.runs.map((part) => part.clusters.map((cluster) => cluster.text).join('')).join('|');
};
/** The outline of a square-cornered box, written out. */
const square = (width: number, height: number) => ({
  kind: 'path',
  verbs: ['move', 'line', 'line', 'line', 'close'],
  points: [0, 0, width, 0, width, height, 0, height],
  fillRule: 'nonzero',
});
const at = (x: number, y: number) => [1, 0, 0, 1, x, y];

describe('V155-A02 the items of the page', () => {
  it('gives a rectangle its box whatever its paint, opacity and lock', () => {
    const items = outlined({
      a: rect(RED, box(10, 20, 30, 40)),
      b: rect(null, box(1, 2, 3, 4)),
      c: rect(RED, { ...box(5, 5, 6, 6), opacity: 0 }),
      d: rect(RED, { ...box(7, 7, 8, 8), locked: true }),
    });
    expect(items).toEqual([
      { id: 'a', kind: 'path', transform: at(10, 20), geometry: square(30, 40) },
      { id: 'b', kind: 'path', transform: at(1, 2), geometry: square(3, 4) },
      { id: 'c', kind: 'path', transform: at(5, 5), geometry: square(6, 6) },
      { id: 'd', kind: 'path', transform: at(7, 7), geometry: square(8, 8) },
    ]);
  });

  it('leaves out hidden layers and what is in them', () => {
    const items = outlined({
      a: rect(RED, { visible: false }),
      f: frame({ b: rect() }, { visible: false }),
      g: { type: 'group', visible: false, children: { c: rect() } },
      h: frame({ d: rect(RED, { visible: false }), e: rect() }),
    });
    expect(ids(items)).toEqual(['h', 'e']);
  });

  it('gives a clipping frame its rounded box, and its child whole', () => {
    const items = outlined({
      f: frame(
        { r: rect(RED, box(80, 80, 40, 40)) },
        { ...box(10, 10, 100, 100), cornerRadii: [10, 0, 90, 20] },
      ),
    });
    expect(ids(items)).toEqual(['f', 'r']);
    // 0 + 90 fits the right side, 20 + 90 is over the bottom one: all are scaled by 100/110.
    const radii = clampedRadii([10, 0, 90, 20], 100, 100);
    expect(radii[2]).toBeCloseTo(900 / 11, 9);
    expect(path(items, 'f').geometry).toEqual(rectangleOutline(100, 100, radii));
    expect(item(items, 'r')).toMatchObject({ transform: at(90, 90), geometry: square(40, 40) });
  });

  it('turns a flipped text in a rotated frame with both', () => {
    const items = outlined({
      f: frame(
        { t: text([run('ab', RED)], { ...box(10, 20, 60, 30), flipX: true }) },
        { ...box(100, 200, 100, 100), rotation: Math.PI / 2 },
      ),
    });
    const { transform } = item(items, 't');
    // The text's own left edge is drawn at its right: (0, 0) is at (70, 20) in the frame, and a
    // quarter turn about (150, 250) puts that at (180, 270).
    const origin = apply(transform, 0, 0);
    expect(origin.x).toBeCloseTo(180, 9);
    expect(origin.y).toBeCloseTo(270, 9);
    const right = apply(transform, 60, 0);
    expect(right.x).toBeCloseTo(180, 9);
    expect(right.y).toBeCloseTo(210, 9);
  });

  it('gives nothing without a line or a curve, and the children of a flat frame', () => {
    const items = outlined({
      f: frame({ r: rect() }, box(5, 5, 0, 0)),
      z: rect(RED, box(0, 0, 0, 0)),
      m: { type: 'path', path: { verbs: ['move'], points: [0, 0], fillRule: 'nonzero' } },
      w: rect(RED, box(0, 0, 10, 0)),
    });
    expect(ids(items)).toEqual(['r', 'w']);
  });

  it('gives a component set a square box and each variant its own', () => {
    const items = outlined({
      set: {
        type: 'symbolSet',
        ...box(0, 0, 200, 100),
        children: {
          s: symbol(
            { a: rect() },
            { ...box(10, 10, 50, 50), variant: { Size: 'S' }, cornerRadii: [5, 5, 5, 5] },
          ),
          l: symbol({}, { ...box(90, 10, 80, 80), variant: { Size: 'L' } }),
        },
      },
    });
    expect(ids(items)).toEqual(['set', 's', 'a', 'l']);
    expect(path(items, 'set').geometry).toEqual(square(200, 100));
    expect(path(items, 's').geometry).toEqual(rectangleOutline(50, 50, [5, 5, 5, 5]));
    expect(path(items, 'l').geometry).toEqual(square(80, 80));
  });

  it('gives groups and mask groups their layers only, the mask source included', () => {
    const items = outlined({
      g: { type: 'group', ...box(10, 10, 40, 40), children: { a: rect() } },
      m: {
        type: 'maskGroup',
        ...box(20, 20, 40, 40),
        children: { source: { type: 'path', path: PATH, ...box(0, 0, 40, 40) }, b: rect() },
      },
    });
    expect(ids(items)).toEqual(['a', 'source', 'b']);
    expect(item(items, 'a').transform).toEqual(at(10, 10));
    expect(path(items, 'source').geometry.points.slice(0, 4)).toEqual([0, 0, 40, 0]);
  });

  it('gives a boolean its result, and none when that is empty', () => {
    const sources = (apart: number) => ({
      [`a${apart}`]: rect(RED, box(0, 0, 40, 40)),
      [`b${apart}`]: rect(RED, box(apart, 0, 40, 40)),
    });
    const items = outlined({
      u: bool(sources(20), { ...box(5, 5, 60, 40), op: 'intersect' }),
      e: bool(sources(60), { ...box(0, 0, 100, 40), op: 'intersect' }),
    });
    expect(ids(items)).toEqual(['u']);
    const { points, verbs } = path(items, 'u').geometry;
    expect(verbs.filter((verb) => verb === 'move')).toHaveLength(1);
    const xs = points.filter((_, lane) => lane % 2 === 0);
    expect([Math.min(...xs), Math.max(...xs)].map(Math.round)).toEqual([20, 40]);
  });

  it('gives a line its bare segment', () => {
    const dashed = stroke(6, { dash: { pattern: [6, 3], phase: 0 }, cap: 'round' });
    const items = outlined({
      l: lineSpec({ ...box(10, 10, 60, 40), stroke: dashed, endArrow: 'triangle' }),
      n: lineSpec({ points: [1, 0, 0, 1], stroke: null }),
    });
    const segment = (points: number[]) => ({
      ...{ kind: 'path', verbs: ['move', 'line'], points, fillRule: 'nonzero' },
    });
    expect(path(items, 'l').geometry).toEqual(segment([0, 0, 60, 40]));
    expect(path(items, 'n').geometry).toEqual(segment([60, 0, 0, 40]));
  });

  it('gives arcs, polygons, pen paths and custom shapes the path they are drawn as', () => {
    const two = {
      verbs: ['move', 'line', 'line', 'close', 'move', 'cubic'],
      points: [0, 0, 1, 0, 1, 1, 0, 1, 0, 0.5, 0.5, 0.5, 0.5, 0],
      fillRule: 'evenodd',
    };
    const page = {
      a: shaped(arc(30, 200, 0.4), box(0, 0, 60, 40)),
      p: shaped(polygon(5), box(0, 0, 60, 40)),
      t: { type: 'path', path: two, ...box(0, 0, 20, 10) },
      s: star(box(0, 0, 40, 40)),
    };
    const document = documentWith(page);
    const items = itemsOf(outlineEditor(document));
    for (const id of ['a', 'p']) {
      const node = document.nodes[id] as Extract<NodeV8, { type: 'path' }>;
      expect(path(items, id).geometry).toEqual({
        kind: 'path',
        verbs: node.path.verbs,
        points: node.path.points.map((value, lane) => value * (lane % 2 === 0 ? 60 : 40) + 0),
        fillRule: node.path.fillRule,
      });
    }
    expect(path(items, 't').geometry).toEqual({
      kind: 'path',
      verbs: two.verbs,
      points: [0, 0, 20, 0, 20, 10, 0, 10, 0, 5, 10, 5, 10, 0],
      fillRule: 'evenodd',
    });
    const { verbs, points } = path(items, 's').geometry;
    expect(verbs).toHaveLength(11);
    expect(points.slice(0, 2)).toEqual([20, 0]);
  });

  it('gives nothing for a page without layers', () => {
    expect(outlined({})).toEqual([]);
  });
});

describe('V155-A02 texts', () => {
  const FOUR = 'aaa bbb ccc ddd';
  const cut = text([run(FOUR, RED, { size: 10 })], {
    ...box(0, 0, 20, 24),
    ...{ truncate: true, maxLines: 2 },
  });

  it('gives the runs the canvas draws, without an ellipsis in edit mode', () => {
    const editor = outlineEditor(
      documentWith({ two: text([run('ab', RED), run('cd', BLUE)]), t: cut }),
    );
    const before = editor.query({ type: 'outlineScene' });
    expect(words(before.items, 'two')).toBe('ab|cd');
    expect(words(before.items, 't')).toContain('…');
    expect(words(before.items, 't')).not.toContain('ccc');
    ok(editor, { type: 'enterTextEdit', id: 't', anchor: 0 });
    const inside = editor.query({ type: 'outlineScene' });
    expect(inside).not.toBe(before);
    expect(words(inside.items, 't').replaceAll('|', '')).toBe(FOUR);
    ok(editor, { type: 'exitTextEdit' });
    const after = editor.query({ type: 'outlineScene' });
    expect(after).not.toBe(inside);
    expect(after).toEqual(before);
  });

  it('gives an edited text whole in the instances that show it unchanged', () => {
    const editor = outlineEditor(
      documentWith({
        card: symbol({ t: cut }, box(0, 0, 100, 60)),
        same: instance('card', box(0, 100, 100, 60)),
        other: instance('card', {
          ...box(0, 200, 100, 60),
          textOverrides: { t: { runs: [run('eee fff ggg hhh', RED, { size: 10 })] } },
        }),
      }),
    );
    ok(editor, { type: 'enterTextEdit', id: 't', anchor: 0 });
    const items = itemsOf(editor);
    expect(words(items, 't').replaceAll('|', '')).toBe(FOUR);
    expect(words(items, expandedId('same', 't')).replaceAll('|', '')).toBe(FOUR);
    expect(words(items, expandedId('other', 't'))).toContain('…');
  });

  it('gives none without a text layouter', () => {
    const editor = outlineEditor(documentWith({ t: cut, r: rect() }), null);
    expect(ids(itemsOf(editor))).toEqual(['r']);
  });
});

describe('V155-A02 instances', () => {
  const RADII = [4, 8, 12, 16];
  const page = {
    card: symbol({}, { ...box(0, 0, 100, 60), fills: rect().fills as object, cornerRadii: RADII }),
    plain: instance('card', box(200, 0, 100, 60)),
    flipped: instance('card', { ...box(200, 100, 100, 60), flipX: true }),
    holder: symbol(
      { inner: instance('card', box(10, 10, 100, 60)), dot: rect(RED, box(5, 5, 10, 10)) },
      box(0, 200, 150, 100),
    ),
    outer: instance('holder', box(300, 200, 150, 100)),
  };

  it('gives an instance its box with the radii it shows, then its content', () => {
    const items = outlined(page);
    const inner = expandedId('outer', 'inner');
    expect(ids(items)).toEqual([
      ...['card', 'plain', 'flipped', 'holder', 'inner', 'dot', 'outer'],
      ...[inner, expandedId('outer', 'dot')],
    ]);
    expect(path(items, 'plain').geometry).toEqual(rectangleOutline(100, 60, [4, 8, 12, 16]));
    expect(path(items, 'flipped').geometry).toEqual(rectangleOutline(100, 60, [8, 4, 16, 12]));
    expect(path(items, inner)).toMatchObject({
      transform: at(310, 210),
      geometry: rectangleOutline(100, 60, [4, 8, 12, 16]),
    });
    expect(item(items, expandedId('outer', 'dot')).transform).toEqual(at(305, 205));
  });

  it('names the content of a nested instance by both instances', () => {
    const items = outlined({
      ...page,
      card: symbol({ in: rect(RED, box(1, 1, 5, 5)) }, box(0, 0, 100, 60)),
    });
    const inner = expandedId('outer', 'inner');
    expect(item(items, expandedId(inner, 'in')).transform).toEqual(at(311, 211));
    expect(new Set(ids(items)).size).toBe(items.length);
  });

  it('rounds the box of an instance by the variable mode of its place', () => {
    const items = itemsOf(outlineEditor(modes({ button: { cornerRadii: [0, 0, 0, 0] } })));
    // `round` is 0 in Light and 8 in Dark; `lb` lies in a Light frame and `db` in a Dark one.
    expect(path(items, 'lb').geometry).toEqual(square(100, 40));
    expect(path(items, 'db').geometry).toEqual(rectangleOutline(100, 40, [8, 8, 8, 8]));
  });

  /** The reader on its own, for what no loaded document can hold. */
  const readOf = (document: DocumentV8, expansions: ExpansionCache) =>
    new OutlineSceneReader({
      custom: () => null,
      expansions,
      results: new BooleanResults({ geometry: () => null }),
      layout: undefined,
      generation: () => 0,
    }).read(document, 'page-1', null).items;

  it('gives an instance whose content is invalid nothing', () => {
    const document = documentWith({
      card: symbol(
        { s: star({ constraints: { horizontal: 'scale', vertical: 'scale' } }) },
        box(0, 0, 100, 60),
      ),
      i: instance('card', box(0, 0, 200, 60)),
      r: rect(),
    });
    const refused = new ExpansionCache((node) =>
      node.type === 'custom' ? { code: 'document.unknown-custom-type', path: '/customType' } : null,
    );
    expect(ids(readOf(document, refused))).toEqual(['card', 'r']);
  });

  it('gives a custom shape of a type nobody owns nothing', () => {
    expect(ids(readOf(documentWith({ s: star(), r: rect() }), new ExpansionCache()))).toEqual([
      'r',
    ]);
  });
});

describe('V155-A04 kept results', () => {
  const geometryOf = (held: OutlineItem) => (held.kind === 'path' ? held.geometry : held.runs);

  it('keeps every geometry but the changed one among 1,000 rectangles', () => {
    const page = Object.fromEntries(
      Array.from({ length: 1000 }, (_, index) => [`r${index}`, rect(RED, box(index, 0, 5, 5))]),
    );
    const editor = outlineEditor(documentWith(page));
    const before = editor.query({ type: 'outlineScene' });
    expect(editor.query({ type: 'outlineScene' })).toBe(before);
    // Neither the camera, the selection nor the flags are part of it.
    ok(editor, { type: 'setSelection', ids: ['r7'] });
    ok(editor, { type: 'setOutlineView', enabled: true });
    expect(editor.query({ type: 'outlineScene' })).toBe(before);
    ok(editor, { type: 'nudgeNodes', ids: ['r7'], dx: 3, dy: 1 });
    const after = editor.query({ type: 'outlineScene' });
    expect(after).not.toBe(before);
    expect(after.items).toHaveLength(1000);
    after.items.forEach((held, index) => {
      if (held.id === 'r7') expect(held.transform).toEqual(at(10, 1));
      else expect(geometryOf(held)).toBe(geometryOf(before.items[index]!));
    });
  });

  it('follows a boolean whose source moves alone, and keeps the others', () => {
    const editor = outlineEditor(
      documentWith({
        u: bool(
          { a: rect(RED, box(0, 0, 40, 40)), b: rect(RED, box(20, 0, 40, 40)) },
          { ...box(0, 0, 60, 40), op: 'union' },
        ),
        k: bool(
          { c: rect(RED, box(0, 0, 40, 40)), d: rect(RED, box(20, 0, 40, 40)) },
          { ...box(0, 100, 60, 40), op: 'union' },
        ),
        r: rect(),
        t: text([run('ab', RED)]),
      }),
    );
    let last = itemsOf(editor);
    const gesture = editor.beginGesture()!;
    for (const x of [22, 25, 31]) {
      const frames = [{ id: 'b', frame: { x, y: 0, width: 40, height: 40 } }];
      const result = gesture.update({ type: 'setFrames', frames });
      expect(result.ok).toBe(true);
      const now = itemsOf(editor);
      const { transform } = path(now, 'u');
      const { points } = path(now, 'u').geometry;
      const xs = points
        .filter((_, lane) => lane % 2 === 0)
        .map((value, index) => apply(transform, value, points[2 * index + 1]!).x);
      expect(Math.max(...xs)).toBeCloseTo(x + 40, 6);
      expect(geometryOf(item(now, 'u'))).not.toBe(geometryOf(item(last, 'u')));
      for (const id of ['k', 'r', 't']) {
        expect(geometryOf(item(now, id)), id).toBe(geometryOf(item(last, id)));
      }
      last = now;
    }
    gesture.cancel();
  });

  it('places the result of a boolean that a gesture began flat', () => {
    const editor = outlineEditor(
      documentWith({
        u: bool(
          { a: rect(RED, box(0, 0, 50, 0)), b: rect(RED, box(10, 0, 20, 0)) },
          { ...box(100, 100, 50, 0), op: 'union', fills: rect().fills },
        ),
      }),
    );
    expect(itemsOf(editor)).toEqual([]);
    const gesture = editor.beginGesture()!;
    const frames = [{ id: 'a', ...box(0, -5, 50, 30) }];
    expect(gesture.update({ type: 'setFrames', frames }).ok).toBe(true);
    const drawn = editor.query({ type: 'exportScene' })!.nodes.get('u')!;
    if (drawn.kind !== 'path') throw new Error(drawn.kind);
    expect(path(itemsOf(editor), 'u')).toMatchObject({
      transform: drawn.transform,
      geometry: drawn.geometry,
    });
    gesture.cancel();
  });

  it('keeps the boolean of a component that an instance shows over other sources', () => {
    const editor = outlineEditor(
      documentWith({
        card: symbol(
          {
            u: bool(
              { a: rect(RED, box(0, 0, 40, 40)), b: rect(RED, box(20, 0, 40, 40)) },
              { ...box(0, 0, 60, 40), op: 'union' },
            ),
          },
          box(0, 0, 100, 60),
        ),
        i: instance('card', {
          ...box(0, 100, 100, 60),
          overrides: { b: { visible: false } },
        }),
        r: rect(),
      }),
    );
    const before = itemsOf(editor);
    const copied = path(before, expandedId('i', 'u')).geometry;
    expect(copied).not.toEqual(path(before, 'u').geometry);
    ok(editor, { type: 'nudgeNodes', ids: ['r'], dx: 1, dy: 0 });
    const after = itemsOf(editor);
    expect(geometryOf(item(after, 'u'))).toBe(geometryOf(item(before, 'u')));
    expect(path(after, expandedId('i', 'u')).geometry).toEqual(copied);
  });

  it('keeps the runs of a text until its layout changes', () => {
    const port = createFakeTextLayout({ changedSince: true });
    const other = run('cd', RED, { family: 'Inter' });
    const editor = outlineEditor(
      documentWith({ t: text([run('ab', RED)]), o: text([other]) }),
      port,
    );
    const before = editor.query({ type: 'outlineScene' });
    ok(editor, { type: 'setNodeProps', id: 'o', props: { opacity: 0.5 } });
    expect(geometryOf(item(itemsOf(editor), 't'))).toBe(geometryOf(item(before.items, 't')));
    port.bump(['Inter']);
    const after = editor.query({ type: 'outlineScene' });
    expect(after).not.toBe(before);
    expect(geometryOf(item(after.items, 't'))).toBe(geometryOf(item(before.items, 't')));
    port.bump();
    expect(geometryOf(item(itemsOf(editor), 't'))).not.toBe(geometryOf(item(before.items, 't')));
  });

  it('gives the same object after a font answer that changes no text of the page', () => {
    const port = createFakeTextLayout({ changedSince: true });
    const document = documentWith({
      card: symbol({ t: text([run('ab', RED)]) }, box(0, 0, 100, 60)),
      i: instance('card', box(0, 100, 100, 60)),
      r: rect(),
    });
    const editor = outlineEditor(document, port);
    const before = editor.query({ type: 'outlineScene' });
    port.bump(['Nope']);
    expect(editor.query({ type: 'outlineScene' })).toBe(before);
    // The letters can look different at the same places, so a host has to draw again.
    port.bump(['Arial']);
    const after = editor.query({ type: 'outlineScene' });
    expect(after).toEqual(before);
    expect(after).not.toBe(before);
  });

  it('keeps the runs of more texts than the layout cache holds', () => {
    const count = TEXT_LAYOUT_CACHE_SIZE + 50;
    const page: Record<string, Spec> = { r: rect() };
    for (let index = 0; index < count; index += 1) page[`t${index}`] = text([run(`${index}`, RED)]);
    const editor = outlineEditor(documentWith(page));
    const before = itemsOf(editor);
    ok(editor, { type: 'nudgeNodes', ids: ['r'], dx: 1, dy: 0 });
    const after = itemsOf(editor);
    const kept = after.filter((held, index) => geometryOf(held) === geometryOf(before[index]!));
    expect(kept.length).toBeGreaterThanOrEqual(count);
  }, 30_000);

  it('gives the other page after a page change', () => {
    const editor = outlineEditor(documentWith({ a: rect() }, { b: rect() }));
    expect(ids(itemsOf(editor))).toEqual(['a']);
    ok(editor, { type: 'setActivePage', id: 'page-2' });
    expect(ids(itemsOf(editor))).toEqual(['b']);
  });

  it('is frozen and changes nothing', () => {
    const editor = outlineEditor(documentWith({ a: rect(), t: text([run('ab', RED)]) }));
    const snapshot = editor.getSnapshot();
    const scene = editor.query({ type: 'outlineScene' });
    expect(Object.isFrozen(scene) && Object.isFrozen(scene.items)).toBe(true);
    for (const held of scene.items) {
      expect(Object.isFrozen(held) && Object.isFrozen(held.transform)).toBe(true);
      expect(Object.isFrozen(geometryOf(held))).toBe(true);
    }
    expect(editor.getSnapshot()).toBe(snapshot);
  });
});
