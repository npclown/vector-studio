// V-109 contract (docs/plans/viz-v109-shadow-spread-contract.md), V109-A01 to A06: the document
// key, the commands, the projection of a layer that shows spread, the bounds and the panel.
import type { RenderNodeSnapshot } from '@vector-studio/contracts';
import {
  parseDocument,
  serializeDocument,
  validateDocument,
  validateStyleEffects,
  type DocumentV8,
  type Effect,
} from '@vector-studio/model';
import { sameEffects } from '../../packages/model/src/bindings.js';
import { EditorProvider, PropertySections } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { frameSceneCount, leafSceneCount } from '../../packages/editor-core/src/fills.js';
import {
  dropShadowId,
  expandedId,
  fillLeafId,
  frameBackgroundId,
  frameContentId,
  innerShadowId,
  projectPage,
  shadowBodyId,
  strokeLeafId,
  type EffectProjection,
  type PageProjection,
} from '../../packages/editor-core/src/projector.js';
import {
  fillCoverage,
  grownOutline,
  layerOutline,
  nodeShowsSpread,
  spreadIgnored,
} from '../../packages/editor-core/src/shadow-spread.js';
import {
  documentTree,
  documentClipViolation,
  documentIsolationViolation,
  isolationBreaks,
  isolationCount,
} from '../../packages/editor-core/src/tree.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { PrimitiveSceneSource } from '../../packages/renderer-core/src/primitive-scene-source.js';
import { RetainedSceneMirror } from '../../packages/renderer-core/src/scene-mirror.js';
import {
  SPREAD_IGNORED_NOTE,
  editedEffects,
  effectNumberCommand,
  effectRows,
  spreadIgnored as rowSpreadIgnored,
} from '../../packages/ui/src/effects-model.js';

type Json = Record<string, unknown>;

const START = { horizontal: 'start', vertical: 'start' };
const red = { r: 1, g: 0, b: 0, a: 1 };
const shade = { r: 0, g: 0, b: 0, a: 0.5 };
const DROP: Effect = {
  kind: 'dropShadow',
  visible: true,
  color: shade,
  offsetX: 2,
  offsetY: 4,
  radius: 8,
};
const INNER: Effect = { ...DROP, kind: 'innerShadow', radius: 6 };
const BLUR: Effect = { kind: 'layerBlur', visible: true, radius: 4 };
const BACKDROP: Effect = { kind: 'backgroundBlur', visible: true, radius: 4 };
const spread = (effect: Effect, value: number) => ({ ...effect, spread: value }) as Effect;

const fill = (paint: unknown, extra: Json = {}) => ({
  paint,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
  ...extra,
});
const stroke = (extra: Json = {}) => ({
  color: red,
  width: 4,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
  ...extra,
});

function node(id: string, parent: string, type: string, extra: Json = {}): Json {
  const container = ['group', 'maskGroup', 'frame', 'symbol', 'instance'].includes(type);
  return {
    id,
    name: id,
    parent,
    frame: { x: 10, y: 20, width: 40, height: 30 },
    rotation: 0,
    constraints: START,
    opacity: 1,
    visible: true,
    type,
    ...(type === 'rectangle' ? { cornerRadii: [0, 0, 0, 0] } : {}),
    ...(['rectangle', 'ellipse', 'path', 'frame', 'symbol'].includes(type)
      ? { fills: [fill(red)], stroke: null }
      : {}),
    ...(['group', 'maskGroup', 'frame', 'symbol'].includes(type) ? { children: [] } : {}),
    blendMode: container ? 'passThrough' : 'normal',
    effects: [],
    ...extra,
  };
}

function raw(nodes: Json[], extra: Json = {}): Json {
  return {
    schemaVersion: 8,
    id: 'd',
    pages: [
      {
        id: 'p',
        name: 'P',
        children: nodes.filter((n) => n.parent === 'p').map((n) => n.id as string),
      },
    ],
    nodes: Object.fromEntries(nodes.map((n) => [n.id as string, n] as const)),
    ...extra,
  };
}

function doc(nodes: Json[], extra: Json = {}): DocumentV8 {
  const result = validateDocument(raw(nodes, extra));
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
}

function project(document: DocumentV8, effects: EffectProjection = 'v1'): PageProjection {
  return projectPage(
    document,
    'p',
    () => null,
    new Set(),
    undefined,
    new ExpansionCache(),
    undefined,
    undefined,
    effects,
    true,
  );
}

/** The projection, which the renderer's own mirror and layer plan must accept. */
function accepted(document: DocumentV8): PageProjection {
  const projection = project(document);
  const nodes = [...projection.nodes.values()];
  const mirror = new RetainedSceneMirror(undefined, {
    pathNodes: 'supported',
    pathStrokes: 'supported',
    clips: 'supported',
    paints: 'image',
    dashes: 'supported',
    groupOpacity: 'supported',
    effects: 'v1',
    blend: 'v0',
  });
  mirror.setCamera({ position: { x: 0, y: 0 }, zoom: 1 });
  const result = mirror.replaceSnapshot({
    identity: { documentId: 'd', pageId: 'p' },
    revision: 1,
    nodes,
    rootOrder: projection.rootOrder,
  });
  expect(result).toMatchObject({ status: 'applied' });
  new PrimitiveSceneSource(mirror).prepare({
    generation: 1,
    surfaceRevision: 1,
    width: 400,
    height: 300,
    devicePixelRatio: 1,
    sampleCount: 1,
    targetFormat: 'bgra8unorm',
  });
  return projection;
}

const at = (projection: PageProjection, id: string): RenderNodeSnapshot => {
  const found = projection.nodes.get(id);
  if (found === undefined) throw new Error(`not projected: ${JSON.stringify(id)}`);
  return found;
};
const children = (projection: PageProjection, id: string) => {
  const found = at(projection, id);
  if (found.kind !== 'container') throw new Error(`not a container: ${JSON.stringify(id)}`);
  return found.children;
};

describe('V109-A01 the document key (S1, S2)', () => {
  it('round-trips after `radius`, drops 0 and keeps a document without it byte-identical', () => {
    const document = doc([
      node('a', 'p', 'rectangle', { effects: [spread(DROP, 6), spread(INNER, -3), BLUR] }),
      node('b', 'p', 'rectangle', { effects: [spread(DROP, 0), DROP] }),
    ]);
    expect(document.nodes.a!.effects).toEqual([spread(DROP, 6), spread(INNER, -3), BLUR]);
    expect(document.nodes.b!.effects).toEqual([DROP, DROP]);
    const text = serializeDocument(document);
    expect(text).toContain('"radius": 8,\n          "spread": 6\n');
    expect(text).toContain('"radius": 6,\n          "spread": -3\n');
    const again = parseDocument(text) as { ok: true; document: DocumentV8 };
    expect(again.ok).toBe(true);
    expect(serializeDocument(again.document)).toBe(text);
    const plain = serializeDocument(doc([node('a', 'p', 'rectangle', { effects: [DROP, INNER] })]));
    expect(plain).not.toContain('spread');
  });

  it.each([
    ['above the range', spread(DROP, 1000.5), '/nodes/a/effects/0/spread'],
    ['below the range', spread(INNER, -1001), '/nodes/a/effects/0/spread'],
    ['not finite', { ...DROP, spread: Number.NaN }, '/nodes/a/effects/0/spread'],
    ['not a number', { ...DROP, spread: '4' }, '/nodes/a/effects/0/spread'],
    ['on a layer blur', { ...BLUR, spread: 4 }, '/nodes/a/effects/0/spread'],
    ['on a background blur', { ...BACKDROP, spread: 4 }, '/nodes/a/effects/0/spread'],
  ])('refuses a spread %s', (_name, effect, path) => {
    const result = validateDocument(raw([node('a', 'p', 'rectangle', { effects: [effect] })]));
    expect(result).toMatchObject({ ok: false, code: 'document.invalid-field', path });
  });

  it('reads it in an effect style and refuses it in a v7 document', () => {
    expect(validateStyleEffects([spread(DROP, 5)])).toEqual([spread(DROP, 5)]);
    expect(validateStyleEffects([{ ...DROP, spread: 2000 }])).toEqual({
      bad: 'field',
      path: '/0/spread',
    });
    const document = doc([node('a', 'p', 'rectangle')], {
      effectStyles: [{ id: 's', name: 'S', effects: [spread(DROP, 5)] }],
    });
    expect(document.effectStyles![0]!.effects).toEqual([spread(DROP, 5)]);
    const old = {
      schemaVersion: 7,
      id: 'd',
      pages: [{ id: 'p', name: 'P', children: ['a'] }],
      nodes: {
        a: {
          id: 'a',
          name: 'a',
          parent: 'p',
          frame: { x: 0, y: 0, width: 10, height: 10 },
          rotation: 0,
          constraints: START,
          opacity: 1,
          visible: true,
          type: 'rectangle',
          cornerRadii: [0, 0, 0, 0],
          fill: red,
          stroke: null,
          effects: [{ ...DROP, spread: 0 }],
        },
      },
    };
    expect(parseDocument(JSON.stringify(old))).toMatchObject({
      ok: false,
      path: '/nodes/a/effects/0/spread',
    });
  });

  it('S3: two lists that differ only in a spread are different', () => {
    expect(sameEffects([DROP], [spread(DROP, 0)])).toBe(true);
    expect(sameEffects([DROP], [spread(DROP, 2)])).toBe(false);
    expect(sameEffects([spread(INNER, 2)], [spread(INNER, 2)])).toBe(true);
  });
});

function editor(): Editor {
  return createEditor({ ids: createCounterIdSource('n'), projectEffects: 'v1' });
}
function run(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const effectsOf = (target: Editor, id: string) => target.getSnapshot().document.nodes[id]!.effects;
const patch = (id: string, value: Json, index = 0): Command => ({
  type: 'setEffect',
  ids: [id],
  index,
  patch: value,
});

describe('V109-A02 commands (C1, C4, S3)', () => {
  it('sets, changes and removes a spread, one undo step each, none for the same value', () => {
    const target = editor();
    const id = run(target, {
      type: 'createRectangle',
      frame: { x: 0, y: 0, width: 20, height: 20 },
    })[0]!;
    run(target, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
    expect(effectsOf(target, id)[0]).not.toHaveProperty('spread');
    const steps = () => target.getSnapshot().history.undoDepth;
    const before = steps();
    run(target, patch(id, { spread: 0 }));
    expect(steps()).toBe(before);
    run(target, patch(id, { spread: 6 }));
    expect(effectsOf(target, id)[0]).toMatchObject({ spread: 6 });
    expect(steps()).toBe(before + 1);
    run(target, patch(id, { spread: 6 }));
    expect(steps()).toBe(before + 1);
    run(target, patch(id, { kind: 'innerShadow' }));
    expect(effectsOf(target, id)[0]).toMatchObject({ kind: 'innerShadow', spread: 6 });
    run(target, patch(id, { spread: 0 }));
    expect(effectsOf(target, id)[0]).not.toHaveProperty('spread');
    run(target, { type: 'undo' });
    expect(effectsOf(target, id)[0]).toMatchObject({ spread: 6 });
    expect(target.execute(patch(id, { spread: 1001 }))).toMatchObject({ ok: false });
    run(target, { type: 'addEffect', ids: [id], kind: 'layerBlur' });
    expect(target.execute(patch(id, { spread: 3 }, 1))).toMatchObject({
      ok: false,
      code: 'editor.invalid-command',
      path: '/patch/spread',
    });
  });

  it('a spread typed on a layer bound to an effect style detaches it', () => {
    const target = editor();
    const id = run(target, {
      type: 'createRectangle',
      frame: { x: 0, y: 0, width: 20, height: 20 },
    })[0]!;
    const style = run(target, {
      type: 'createEffectStyle',
      name: 'Card',
      effects: [spread(DROP, 4)],
    })[0]!;
    run(target, { type: 'bindProperty', ids: [id], key: 'effectStyle', ref: { style } });
    const node = () => target.getSnapshot().document.nodes[id]!;
    expect(node().effects).toEqual([spread(DROP, 4)]);
    expect(node().bindings).toMatchObject({ effectStyle: { style } });
    run(target, patch(id, { spread: 9 }));
    expect(node().effects).toEqual([spread(DROP, 9)]);
    expect(node().bindings?.effectStyle).toBeUndefined();
  });

  it("the panel model edits a list that is not a layer's own", () => {
    const list = [DROP, BLUR];
    // Without a cast: the public patch type takes `spread` (V109-C1).
    const set: Command = { type: 'setEffect', ids: ['x'], index: 0, patch: { spread: 5 } };
    expect(editedEffects(list, set)).toEqual([spread(DROP, 5), BLUR]);
    const clear: Command = { type: 'setEffect', ids: ['x'], index: 0, patch: { spread: 0 } };
    expect(editedEffects([spread(DROP, 5), BLUR], clear)).toEqual([DROP, BLUR]);
  });
});

describe('V109-A03 a layer that does not show spread projects as today (R1, R7)', () => {
  const with8 = [spread(DROP, 8), spread(INNER, 3)];
  const without = [DROP, INNER];
  const cases: readonly (readonly [string, (effects: Effect[]) => Json[], EffectProjection?])[] = [
    [
      'a fully transparent fill',
      (effects) => [node('a', 'p', 'rectangle', { fills: [fill({ ...red, a: 0 })], effects })],
    ],
    [
      'a line',
      (effects) => [
        node('a', 'p', 'line', {
          points: [0, 0, 1, 1],
          stroke: stroke(),
          startArrow: 'none',
          endArrow: 'none',
          effects,
        }),
      ],
    ],
    [
      'a component set',
      (effects) => [
        node('v', 's', 'symbol', { clipContent: false, variant: { Size: 'S' } }),
        node('s', 'p', 'symbolSet', { children: ['v'], fills: [fill(red)], stroke: null, effects }),
      ],
    ],
    [
      'a path',
      (effects) => [
        node('a', 'p', 'path', {
          path: {
            verbs: ['move', 'line', 'line', 'close'],
            points: [0, 0, 1, 0, 1, 1],
            fillRule: 'nonzero',
          },
          effects,
        }),
      ],
    ],
    [
      'a group',
      (effects) => [
        node('g', 'p', 'group', { children: ['a'], effects }),
        node('a', 'g', 'rectangle'),
      ],
    ],
    ['an open frame', (effects) => [node('a', 'p', 'frame', { clipContent: false, effects })]],
    [
      'a zero side',
      (effects) => [
        node('a', 'p', 'rectangle', { frame: { x: 0, y: 0, width: 0, height: 30 }, effects }),
      ],
    ],
    [
      'no fill that draws',
      (effects) => [
        node('a', 'p', 'rectangle', {
          fills: [fill(red, { visible: false })],
          stroke: stroke(),
          effects,
        }),
      ],
    ],
    [
      'a background blur',
      (effects) => [node('a', 'p', 'rectangle', { effects: [...effects, BACKDROP] })],
    ],
    ['effects not emitted', (effects) => [node('a', 'p', 'rectangle', { effects })], false],
    [
      'hidden shadows',
      (effects) => [
        node('a', 'p', 'rectangle', {
          effects: effects.map((entry) => ({ ...entry, visible: false })),
        }),
      ],
    ],
  ];
  for (const [name, build, emit = 'v1'] of cases)
    it(name, () => {
      const shown = project(doc(build(with8)), emit);
      const plain = project(doc(build(without)), emit);
      expect([...shown.nodes.values()]).toEqual([...plain.nodes.values()]);
      expect(shown.unitIds).toEqual(plain.unitIds);
    });

  it('a spread of 0, and an inner spread below v1, change nothing', () => {
    const zero = project(doc([node('a', 'p', 'rectangle', { effects: [spread(DROP, 0)] })]));
    expect(zero.unitIds.get('a')).toEqual(['a']);
    const innerOnly = [DROP, spread(INNER, 3)];
    const v0 = project(doc([node('a', 'p', 'rectangle', { effects: innerOnly })]), true);
    expect(v0.unitIds.get('a')).toEqual(['a']);
    expect(at(v0, 'a').effects).toHaveLength(1);
  });

  it('a component set does not show spread', () => {
    const projection = project(
      doc([
        node('v', 's', 'symbol', { clipContent: false, variant: { Size: 'S' } }),
        node('s', 'p', 'symbolSet', {
          children: ['v'],
          fills: [fill(red)],
          stroke: null,
          effects: [spread(DROP, 8)],
        }),
      ]),
    );
    expect(projection.nodes.has(shadowBodyId('s'))).toBe(false);
  });
});

describe('V109-A04 the nodes of a layer that shows spread (R2 to R6)', () => {
  it('a rectangle: drop shadows below a body, inner shadows clipped above', () => {
    const effects = [spread(DROP, 8), INNER, BLUR, spread(INNER, 3), { ...DROP, visible: false }];
    const projection = accepted(
      doc([
        node('a', 'p', 'rectangle', {
          cornerRadii: [10, 0, 0, 0],
          opacity: 0.5,
          blendMode: 'multiply',
          effects,
        }),
      ]),
    );
    const body = shadowBodyId('a');
    expect(projection.unitIds.get('a')).toEqual([
      'a',
      dropShadowId('a', 0),
      body,
      fillLeafId('a', 0),
      `${innerShadowId('a', 1)}c`,
      innerShadowId('a', 1),
      `${innerShadowId('a', 3)}c`,
      innerShadowId('a', 3),
    ]);
    // R6: opacity, mode and the layer blur stay on the container; R2: the shadows leave it.
    expect(at(projection, 'a')).toMatchObject({
      kind: 'container',
      opacity: 0.5,
      blendMode: 'multiply',
      effects: [{ kind: 'layerBlur', sigma: 2 }],
      children: [
        dropShadowId('a', 0),
        body,
        `${innerShadowId('a', 1)}c`,
        `${innerShadowId('a', 3)}c`,
      ],
      clip: null,
    });
    // R5: the body is an effect root of its own.
    expect(at(projection, body)).toMatchObject({
      parentId: 'a',
      opacity: 1,
      effects: [{ kind: 'layerBlur', sigma: 0 }],
      children: [fillLeafId('a', 0)],
    });
    expect(at(projection, fillLeafId('a', 0)).parentId).toBe(body);
    // R3: the outline grown by 8, at the offset, blurred, in the shadow's colour.
    expect(at(projection, dropShadowId('a', 0))).toEqual({
      id: dropShadowId('a', 0),
      parentId: 'a',
      transform: [1, 0, 0, 1, -8 + 2, -8 + 4],
      visible: true,
      opacity: 1,
      effects: [{ kind: 'layerBlur', sigma: 4 }],
      kind: 'primitive',
      geometry: { kind: 'rectangle', width: 56, height: 46, cornerRadii: [18, 0, 0, 0] },
      style: { fill: shade, stroke: null },
    });
    // R4: a clip of the outline, and a ring whose hole is the outline shrunk by the spread.
    expect(at(projection, `${innerShadowId('a', 3)}c`)).toMatchObject({
      parentId: 'a',
      children: [innerShadowId('a', 3)],
      clip: { kind: 'rect', x: 0, y: 0, width: 40, height: 30, cornerRadii: [10, 0, 0, 0] },
    });
    const ring = at(projection, innerShadowId('a', 3));
    expect(ring).toMatchObject({
      parentId: `${innerShadowId('a', 3)}c`,
      transform: [1, 0, 0, 1, 2, 4],
      effects: [{ kind: 'layerBlur', sigma: 3 }],
      kind: 'path',
      style: { fill: shade, stroke: null },
    });
    if (ring.kind !== 'path') throw new Error('not a path');
    expect(ring.geometry.fillRule).toBe('evenodd');
    // The far rectangle reaches 1.5 × 6 + 4 + 2 = 15 past the outline; the hole is 34 × 24.
    expect(ring.geometry.points.slice(0, 8)).toEqual([-15, -15, 55, -15, 55, 45, -15, 45]);
    const hole = ring.geometry.points.slice(8);
    const xs = hole.filter((_, index) => index % 2 === 0);
    const ys = hole.filter((_, index) => index % 2 === 1);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([
      3, 37, 3, 27,
    ]);
    // The other inner shadow has spread 0: its hole is the outline itself.
    const plain = at(projection, innerShadowId('a', 1));
    if (plain.kind !== 'path') throw new Error('not a path');
    expect(Math.min(...plain.geometry.points.slice(8))).toBe(0);
  });

  it('an ellipse: an ellipse primitive, and a mask group for the inner shadow', () => {
    const projection = accepted(
      doc([node('e', 'p', 'ellipse', { effects: [spread(DROP, -5), spread(INNER, 2)] })]),
    );
    expect(at(projection, dropShadowId('e', 0))).toMatchObject({
      transform: [1, 0, 0, 1, 5 + 2, 5 + 4],
      geometry: { kind: 'ellipse', width: 30, height: 20 },
    });
    const container = `${innerShadowId('e', 1)}c`;
    const mask = `${innerShadowId('e', 1)}m`;
    expect(at(projection, container)).toMatchObject({
      clip: { kind: 'mask' },
      children: [mask, innerShadowId('e', 1)],
    });
    expect(at(projection, mask)).toMatchObject({
      parentId: container,
      geometry: { kind: 'ellipse', width: 40, height: 30 },
    });
    expect(at(projection, innerShadowId('e', 1)).parentId).toBe(container);
  });

  it('strokes widen the outline; the fills set the strength', () => {
    const projection = accepted(
      doc([
        node('a', 'p', 'rectangle', {
          cornerRadii: [6, 6, 0, 0],
          fills: [fill({ ...red, a: 0.5 }), fill(red, { opacity: 0.5 })],
          stroke: stroke({ width: 4, align: 'outside' }),
          effects: [spread(DROP, 2)],
        }),
        node('b', 'p', 'rectangle', {
          stroke: stroke({ width: 6, join: 'round' }),
          effects: [spread({ ...DROP, radius: 0 }, 1)],
        }),
        node('c', 'p', 'rectangle', {
          stroke: stroke({ width: 6, align: 'inside' }),
          effects: [spread(DROP, 1)],
        }),
      ]),
    );
    // Outside by 4, then spread 2: 6 on every side; radii 6 + 4 + 2; coverage 1 − 0.5 × 0.5.
    expect(at(projection, dropShadowId('a', 0))).toMatchObject({
      transform: [1, 0, 0, 1, -6 + 2, -6 + 4],
      geometry: { width: 52, height: 42, cornerRadii: [12, 12, 0, 0] },
      style: { fill: { ...shade, a: 0.5 * 0.75 } },
    });
    expect(children(projection, shadowBodyId('a'))).toEqual([
      fillLeafId('a', 0),
      fillLeafId('a', 1),
      strokeLeafId('a'),
    ]);
    // A centred round-join stroke of 6 rounds the square corners by 3, CSS grows 3 by 1 to 4.
    const round = at(projection, dropShadowId('b', 0));
    expect(round).toMatchObject({ geometry: { width: 48, height: 38, cornerRadii: [4, 4, 4, 4] } });
    expect(round.effects).toBeUndefined();
    expect(at(projection, dropShadowId('c', 0))).toMatchObject({
      geometry: { width: 42, height: 32, cornerRadii: [0, 0, 0, 0] },
    });
  });

  it('the outline: CSS radii, clamped after shrinking, empty below a side of 0', () => {
    const outline = layerOutline(100, 100, [100, 0, 2, 40], []);
    // 140 + 80 would pass the 180 side: every radius scales by 180 / 220, as CSS does.
    const grown = grownOutline(outline, 40)!.radii;
    const raw = [140, 0, 2 + 40 * (1 + (2 / 40 - 1) ** 3), 80];
    grown.forEach((radius, index) => expect(radius).toBeCloseTo((raw[index]! * 180) / 220));
    const shrunk = grownOutline(outline, -10)!;
    expect(shrunk).toMatchObject({ x: 10, y: 10, width: 80, height: 80 });
    // 90 + 30 would pass the 80 side: both scale by 80 / 120.
    expect(shrunk.radii[0]).toBeCloseTo(60);
    expect(shrunk.radii[3]).toBeCloseTo(20);
    expect(grownOutline(outline, -50)).toBeNull();
    expect(fillCoverage([fill(red, { visible: false }), fill(red, { opacity: 0 })] as never)).toBe(
      0,
    );
    const empty = accepted(
      doc([node('a', 'p', 'rectangle', { effects: [spread(DROP, -15), spread(INNER, 15)] })]),
    );
    expect(empty.nodes.has(dropShadowId('a', 0))).toBe(false);
    const ring = at(empty, innerShadowId('a', 1));
    if (ring.kind !== 'path') throw new Error('not a path');
    expect(ring.geometry.verbs).toEqual(['move', 'line', 'line', 'line', 'close']);
  });

  it('a clipping frame: a body with its parts, inner shadows inside its content', () => {
    const projection = accepted(
      doc([
        node('f', 'p', 'frame', {
          children: ['k'],
          cornerRadii: [5, 5, 5, 5],
          stroke: stroke({ width: 2 }),
          effects: [spread(DROP, 4), spread(INNER, 2), BLUR],
        }),
        node('k', 'f', 'rectangle'),
      ]),
    );
    const body = shadowBodyId('f');
    const content = frameContentId('f');
    expect(at(projection, 'f')).toMatchObject({
      effects: [{ kind: 'layerBlur', sigma: 2 }],
      children: [dropShadowId('f', 0), body],
    });
    expect(children(projection, body)).toEqual([content, 'f\u0000border']);
    expect(at(projection, content).parentId).toBe(body);
    expect(at(projection, 'f\u0000border').parentId).toBe(body);
    expect(children(projection, content)).toEqual([
      frameBackgroundId('f'),
      'k',
      innerShadowId('f', 1),
    ]);
    // The drop shadow follows the border (1 outside), the inner shadow the box.
    expect(at(projection, dropShadowId('f', 0))).toMatchObject({
      geometry: { width: 50, height: 40, cornerRadii: [10, 10, 10, 10] },
    });
    const ring = at(projection, innerShadowId('f', 1));
    expect(ring.parentId).toBe(content);
    if (ring.kind !== 'path') throw new Error('not a path');
    const xs = ring.geometry.points.slice(8).filter((_, index) => index % 2 === 0);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([2, 38]);
  });

  it('a component, its instance and the layers inside it', () => {
    const projection = accepted(
      doc([
        node('s', 'p', 'symbol', {
          children: ['r', 'e'],
          frame: { x: 0, y: 0, width: 80, height: 60 },
          effects: [spread(DROP, 3)],
        }),
        node('r', 's', 'rectangle', { effects: [spread(DROP, 2), INNER] }),
        node('e', 's', 'ellipse', { effects: [spread(INNER, 2)] }),
        node('i', 'p', 'instance', {
          symbol: 's',
          frame: { x: 100, y: 0, width: 80, height: 60 },
          textOverrides: {},
        }),
      ]),
    );
    expect(children(projection, 's')).toEqual([dropShadowId('s', 0), shadowBodyId('s')]);
    // E41-S10: the instance draws its source's effects, on its own unit.
    expect(children(projection, 'i')).toEqual([dropShadowId('i', 0), shadowBodyId('i')]);
    const r = expandedId('i', 'r');
    const e = expandedId('i', 'e');
    expect(children(projection, r)).toEqual([
      dropShadowId(r, 0),
      shadowBodyId(r),
      `${innerShadowId(r, 1)}c`,
    ]);
    expect(at(projection, shadowBodyId(r)).parentId).toBe(r);
    expect(at(projection, fillLeafId(r, 0)).parentId).toBe(shadowBodyId(r));
    expect(at(projection, `${innerShadowId(r, 1)}c`)).toMatchObject({
      parentId: r,
      children: [innerShadowId(r, 1)],
    });
    expect(at(projection, innerShadowId(r, 1)).parentId).toBe(`${innerShadowId(r, 1)}c`);
    expect(at(projection, `${innerShadowId(e, 0)}c`)).toMatchObject({
      children: [`${innerShadowId(e, 0)}m`, innerShadowId(e, 0)],
    });
    expect(at(projection, `${innerShadowId(e, 0)}m`).parentId).toBe(`${innerShadowId(e, 0)}c`);
  });

  it('the scene counts are an upper bound of the nodes', () => {
    const effects = [spread(DROP, 2), INNER, { ...DROP, visible: false }];
    const document = doc([
      node('a', 'p', 'rectangle', { effects }),
      node('e', 'p', 'ellipse', { effects }),
      node('f', 'p', 'frame', { effects }),
    ]);
    const projection = project(document);
    for (const id of ['a', 'e']) {
      expect(leafSceneCount(document.nodes[id]!)).toBeGreaterThanOrEqual(
        projection.unitIds.get(id)!.length,
      );
    }
    const frame = document.nodes.f as Extract<DocumentV8['nodes'][string], { type: 'frame' }>;
    expect(frameSceneCount(frame.fills, [], frame.effects)).toBeGreaterThanOrEqual(
      projection.unitIds.get('f')!.length,
    );
    expect(leafSceneCount(doc([node('a', 'p', 'rectangle', { effects: [DROP] })]).nodes.a!)).toBe(
      1,
    );
  });

  it('the depth rules count the body and the inner clip', () => {
    // 31 frames deep, a rectangle sits at clip depth 31: an inner shadow with spread fits there
    // and not one frame deeper.
    const chain = (depth: number, effects: Effect[]) => {
      const nodes: Json[] = [];
      for (let i = 0; i < depth; i += 1) {
        nodes.push(
          node(`f${i}`, i === 0 ? 'p' : `f${i - 1}`, 'frame', {
            children: [i === depth - 1 ? 'a' : `f${i + 1}`],
          }),
        );
      }
      nodes.push(node('a', `f${depth - 1}`, 'rectangle', { effects }));
      return raw(nodes);
    };
    const check = (value: Json) => {
      const result = validateDocument(value);
      if (!result.ok) return result.code;
      return documentClipViolation(result.document);
    };
    expect(check(chain(31, [spread(INNER, 2)]))).toBeNull();
    expect(check(chain(32, [INNER]))).toBeNull();
    expect(check(chain(32, [spread(INNER, 2)]))).toBe('a');
    // Typing the spread there is refused, as any edit that passes the clip depth is.
    const target = createEditor({ document: chain(32, [INNER]), ids: createCounterIdSource('n') });
    const typed = target.execute(patch('a', { spread: 2 }));
    expect(typed).toMatchObject({ ok: false, code: 'editor.clip-depth' });
    expect(target.execute(patch('a', { radius: 2 }))).toMatchObject({ ok: true });
    // The same for the isolation count: a spread on a layer under opacity adds a level.
    const faded = (depth: number, effects: Effect[]) => {
      const value = chain(depth, effects) as { nodes: Record<string, Json> };
      for (const entry of Object.values(value.nodes)) entry.opacity = 0.5;
      return value;
    };
    const outcomes = new Set<string>();
    for (let depth = 28; depth <= 32; depth += 1) {
      const plain = validateDocument(faded(depth, [DROP]));
      const spreading = validateDocument(faded(depth, [spread(DROP, 2)]));
      if (!plain.ok || !spreading.ok) throw new Error('fixture');
      const before = documentTree(plain.document);
      if (isolationBreaks(before, before.node('a')!, isolationCount(before, 'a'))) continue;
      const after = documentTree(spreading.document);
      const breaks = isolationBreaks(after, after.node('a')!, isolationCount(after, 'a'));
      const result = createEditor({
        document: plain.document,
        ids: createCounterIdSource('n'),
      }).execute(patch('a', { spread: 2 }));
      expect([depth, result.ok]).toEqual([depth, !breaks]);
      outcomes.add(result.ok ? 'ok' : result.code);
    }
    expect([...outcomes].sort()).toEqual(['editor.isolation-depth', 'ok']);
    // A frame that shows spread under opacity takes two isolation levels.
    const document = doc([
      node('f', 'p', 'frame', { children: ['a'], opacity: 0.5, effects: [spread(DROP, 2)] }),
      node('a', 'f', 'rectangle'),
      node('g', 'p', 'frame', { children: ['b'], opacity: 0.5, effects: [DROP] }),
      node('b', 'g', 'rectangle'),
    ]);
    const tree = documentTree(document);
    expect(isolationCount(tree, 'a')).toBe(2);
    expect(isolationCount(tree, 'b')).toBe(1);
  });
});

describe('V109-A03 the isolation rule counts every shape of a layer that shows spread (R5b)', () => {
  const HALF = { opacity: 0.5 };
  const MULTIPLY = fill({ r: 0, g: 1, b: 0, a: 1 }, { blendMode: 'multiply' });
  /** `inside` under `depth` nested groups at opacity 0.5, `beside` on the page. */
  const under = (depth: number, inside: Json[], beside: Json[] = []) => {
    const nodes: Json[] = [...beside];
    for (let i = 0; i < depth; i += 1) {
      nodes.push(
        node(`g${i}`, i === 0 ? 'p' : `g${i - 1}`, 'group', {
          ...HALF,
          children: i === depth - 1 ? inside.map((entry) => entry.id as string) : [`g${i + 1}`],
        }),
      );
    }
    const last = `g${depth - 1}`;
    return raw([...nodes, ...inside.map((entry) => ({ ...entry, parent: last }))]);
  };
  const instance = (extra: Json = {}) =>
    node('i', '', 'instance', { symbol: 's', textOverrides: {}, ...extra });
  /** `free`: the edit adds no level, so it is never refused (the rule counted it before). */
  type Case = readonly [
    name: string,
    build: (depth: number) => Json,
    command: Command,
    free?: boolean,
  ];
  const cases: readonly Case[] = [
    [
      'a spread on a rectangle',
      (depth) => under(depth, [node('a', '', 'rectangle', { effects: [DROP] })]),
      patch('a', { spread: 2 }),
      true,
    ],
    [
      'a spread on a rectangle with an inner shadow under opacity',
      (depth) => under(depth, [node('a', '', 'rectangle', { ...HALF, effects: [INNER] })]),
      patch('a', { spread: 2 }),
    ],
    [
      "a spread on a clipping frame's inner shadow",
      (depth) => under(depth, [node('a', '', 'frame', { effects: [INNER] })]),
      patch('a', { spread: 2 }),
    ],
    [
      'a spread on a component with an instance under opacity',
      (depth) => under(depth, [instance(HALF)], [node('s', 'p', 'symbol', { effects: [DROP] })]),
      patch('s', { spread: 2 }),
    ],
    [
      'a fill on a component with a spread',
      (depth) =>
        under(
          depth,
          [instance(HALF)],
          [node('s', 'p', 'symbol', { fills: [], effects: [spread(INNER, 2)] })],
        ),
      { type: 'addFill', ids: ['s'] },
      true,
    ],
    [
      'clipping on a component with a spread',
      (depth) =>
        under(
          depth,
          [instance(HALF)],
          [node('s', 'p', 'symbol', { clipContent: false, effects: [spread(INNER, 2)] })],
        ),
      { type: 'setNodeProps', id: 's', props: { clipContent: true } },
    ],
    [
      'clipping on a component whose instance has a spread of its own',
      (depth) =>
        under(
          depth,
          [instance({ ...HALF, effects: [spread(DROP, 2)] })],
          [node('s', 'p', 'symbol', { clipContent: false })],
        ),
      { type: 'setNodeProps', id: 's', props: { clipContent: true } },
    ],
    [
      'a layer blur on a component with a mode and a spread',
      (depth) =>
        under(
          depth,
          [instance()],
          [node('s', 'p', 'symbol', { blendMode: 'multiply', effects: [spread(DROP, 2)] })],
        ),
      { type: 'addEffect', ids: ['s'], kind: 'layerBlur' },
    ],
    [
      // R5b's closed gap: no spread anywhere.
      'a drop shadow on a component with a mode',
      (depth) => under(depth, [instance()], [node('s', 'p', 'symbol', { blendMode: 'multiply' })]),
      { type: 'addEffect', ids: ['s'], kind: 'dropShadow' },
    ],
    [
      'a spread on a layered rectangle with a blended fill inside a component',
      (depth) =>
        under(
          depth,
          [instance()],
          [
            node('s', 'p', 'symbol', { children: ['a'] }),
            node('a', 's', 'rectangle', { ...HALF, fills: [fill(red), MULTIPLY], effects: [DROP] }),
          ],
        ),
      patch('a', { spread: 2 }),
    ],
    [
      'a spread on a component whose instance overrides its fill',
      (depth) =>
        under(
          depth,
          [instance({ ...HALF, overrides: { s: { fills: [fill(red)] } } })],
          [node('s', 'p', 'symbol', { fills: [], effects: [INNER] })],
        ),
      patch('s', { spread: 2 }),
    ],
  ];

  for (const [name, build, command, free = false] of cases) {
    it(`${name}: accepted only where the scene and the saved document still hold`, () => {
      const outcomes = new Set<string>();
      for (let depth = 27; depth <= 32; depth += 1) {
        const start = validateDocument(build(depth));
        if (!start.ok) throw new Error(`${start.code} at ${start.path}`);
        if (documentIsolationViolation(start.document) !== null) continue;
        accepted(start.document);
        const target = createEditor({
          document: start.document,
          ids: createCounterIdSource('n'),
        });
        const result = target.execute(command);
        outcomes.add(result.ok ? 'ok' : result.code);
        if (!result.ok) continue;
        const after = target.getSnapshot().document;
        expect([depth, documentIsolationViolation(after)]).toEqual([depth, null]);
        accepted(after);
      }
      expect([...outcomes].sort()).toEqual(free ? ['ok'] : ['editor.isolation-depth', 'ok']);
    });
  }
});

describe('V109 the rest of A01, A02, A04 to A06', () => {
  const rectangle = (target: Editor, effects: Effect[]) => {
    const id = run(target, {
      type: 'createRectangle',
      frame: { x: 0, y: 0, width: 20, height: 20 },
    })[0]!;
    effects.forEach((effect, index) => {
      const { kind, ...rest } = effect as Effect & Json;
      run(target, { type: 'addEffect', ids: [id], kind });
      run(target, patch(id, rest, index));
    });
    return id;
  };
  const strip = (effect: Json) =>
    Object.fromEntries(Object.entries(effect).filter(([key]) => key !== 'visible'));

  it('A01: a fragment keeps it, an older fragment is refused also at 0; an override takes it', () => {
    const from = editor();
    const id = rectangle(from, [strip(spread(DROP, 6)) as Effect]);
    run(from, { type: 'copy', ids: [id] });
    const copied = from.query({ type: 'clipboard' })!;
    const into = editor();
    const pasted = run(into, { type: 'paste', text: copied })[0]!;
    expect(effectsOf(into, pasted)).toEqual([spread(DROP, 6)]);

    const start = copied.indexOf('{');
    for (const value of [6, 0]) {
      const body = JSON.parse(copied.slice(start)) as { schemaVersion: number; nodes: Json };
      body.schemaVersion = 7;
      for (const entry of Object.values(body.nodes) as Json[]) {
        entry.fill = red;
        delete entry.fills;
        delete entry.blendMode;
        (entry.effects as Json[])[0]!.spread = value;
      }
      const result = editor().execute({
        type: 'paste',
        text: copied.slice(0, start) + JSON.stringify(body),
      });
      expect(result).toMatchObject({ ok: false, code: 'document.invalid-field' });
      expect((result as { path: string }).path).toMatch(/\/effects\/0\/spread$/u);
    }

    const document = doc([
      node('s', 'p', 'symbol', { children: ['a'] }),
      node('a', 's', 'rectangle'),
      node('i', 'p', 'instance', {
        symbol: 's',
        textOverrides: {},
        overrides: { a: { effects: [spread(DROP, 3), { ...spread(INNER, 0) }] } },
      }),
    ]);
    const held = document.nodes.i as unknown as { overrides: { a: { effects: Effect[] } } };
    expect(held.overrides.a.effects).toEqual([spread(DROP, 3), INNER]);
    const text = serializeDocument(document);
    const again = parseDocument(text);
    if (!again.ok) throw new Error(again.code);
    expect(serializeDocument(again.document)).toBe(text);
    const bad = raw([
      node('s', 'p', 'symbol', { children: ['a'] }),
      node('a', 's', 'rectangle'),
      node('i', 'p', 'instance', {
        symbol: 's',
        textOverrides: {},
        overrides: { a: { effects: [spread(DROP, 1001)] } },
      }),
    ]);
    expect(validateDocument(bad)).toMatchObject({
      ok: false,
      path: '/nodes/i/overrides/a/effects/0/spread',
    });
  });

  it('A02: a copied style, a duplicate and an updated effect style carry it', () => {
    const target = editor();
    const from = rectangle(target, [strip(spread(DROP, 6)) as Effect]);
    const to = rectangle(target, []);
    run(target, { type: 'copyStyle', id: from });
    run(target, { type: 'pasteStyle', ids: [to] });
    expect(effectsOf(target, to)).toEqual([spread(DROP, 6)]);
    const copy = run(target, { type: 'duplicateNodes', ids: [from] })[0]!;
    expect(effectsOf(target, copy)).toEqual([spread(DROP, 6)]);

    const style = run(target, {
      type: 'createEffectStyle',
      name: 'Card',
      effects: [DROP],
    })[0]!;
    run(target, { type: 'bindProperty', ids: [to], key: 'effectStyle', ref: { style } });
    expect(effectsOf(target, to)).toEqual([DROP]);
    run(target, {
      type: 'updateEffectStyle',
      id: style,
      effects: [spread(DROP, 7)],
    });
    expect(effectsOf(target, to)).toEqual([spread(DROP, 7)]);
    expect(target.getSnapshot().document.nodes[to]!.bindings).toMatchObject({
      effectStyle: { style },
    });
  });

  it("A04: an inner shadow of a stroked rectangle is cut at the stroke's outer edge", () => {
    const projection = accepted(
      doc([
        node('a', 'p', 'rectangle', {
          stroke: stroke({ align: 'outside' }),
          effects: [spread(INNER, 3)],
        }),
      ]),
    );
    // The outline is the 40 × 30 box grown by the 4-unit outside stroke; square corners stay.
    expect(at(projection, `${innerShadowId('a', 0)}c`)).toMatchObject({
      clip: { kind: 'rect', x: -4, y: -4, width: 48, height: 38 },
    });
    const ring = at(projection, innerShadowId('a', 0));
    if (ring.kind !== 'path') throw new Error('not a path');
    // The hole: the outline shrunk by 3.
    expect(ring.geometry.points.slice(8, 16)).toEqual([-1, -1, 41, -1, 41, 31, -1, 31]);
  });

  it('R1, S7: a fully transparent fill shows no spread; a hidden shadow adds no scene node', () => {
    const clear = fill({ ...red, a: 0 });
    const document = doc([
      node('a', 'p', 'rectangle', { fills: [clear], effects: [spread(INNER, 3)] }),
      node('b', 'p', 'rectangle', { effects: [{ ...spread(DROP, 3), visible: false }] }),
    ]);
    expect(nodeShowsSpread(document, document.nodes.a!)).toBe(false);
    expect(
      rowSpreadIgnored(document, [document.nodes.a!], effectRows([document.nodes.a!])[0]!),
    ).toBe(true);
    expect(project(document).nodes.has(shadowBodyId('a'))).toBe(false);
    expect(leafSceneCount(document.nodes.b!)).toBe(
      leafSceneCount({ ...document.nodes.b!, effects: [] }),
    );
  });

  it("R8, C3: an instance's fill override decides, as in the projection", () => {
    const effects = [spread(DROP, 9)];
    const over = { overrides: { s: { fills: [fill(red)] } } };
    const none = { overrides: { t: { fills: [] } } };
    const document = doc([
      node('s', 'p', 'symbol', { fills: [], effects }),
      node('i', 'p', 'instance', { symbol: 's', textOverrides: {}, ...over }),
      node('t', 'p', 'symbol', { effects }),
      node('j', 'p', 'instance', { symbol: 't', textOverrides: {}, ...none }),
      node('k', 'p', 'instance', { symbol: 't', textOverrides: {}, effects }),
      node('l', 'p', 'instance', { symbol: 't', textOverrides: {}, effects, ...none }),
    ]);
    const projection = project(document);
    for (const [id, shows] of [
      ['i', true],
      ['j', false],
      ['k', true],
      ['l', false],
    ] as const) {
      const value = document.nodes[id]!;
      expect([id, projection.nodes.has(shadowBodyId(id))]).toEqual([id, shows]);
      expect([id, nodeShowsSpread(document, value)]).toEqual([id, shows]);
      const row = effectRows([value])[0];
      if (row !== undefined) {
        expect([id, rowSpreadIgnored(document, [value], row)]).toEqual([id, !shows]);
      }
    }
  });
});

describe('V109-A05 bounds (R8)', () => {
  it('grow by a positive spread on a layer that shows it only', () => {
    const bounds = (type: string, effects: Effect[]) => {
      const document = doc([
        node('a', 'p', type, type === 'group' ? { children: [] } : { effects }),
      ]);
      return visualBounds(document, document.nodes.a!).width;
    };
    // 40 wide; the reach is 1.5 × 8 + 4.
    expect(bounds('rectangle', [DROP])).toBe(40 + 2 * 16);
    expect(bounds('rectangle', [spread(DROP, 5)])).toBe(40 + 2 * 21);
    expect(bounds('rectangle', [spread(DROP, -5)])).toBe(40 + 2 * 16);
    expect(bounds('rectangle', [spread(DROP, 5), BACKDROP])).toBe(40 + 2 * 16);
    expect(bounds('rectangle', [spread(INNER, 5)])).toBe(40);
  });
});

describe('V109-A06 the panel (C2, C3)', () => {
  const panel = (target: Editor) =>
    renderToString(
      createElement(EditorProvider, { editor: target }, createElement(PropertySections)),
    );

  it('a shadow row has a Spread field; a blur row has none', () => {
    const target = editor();
    const id = run(target, {
      type: 'createRectangle',
      frame: { x: 0, y: 0, width: 20, height: 20 },
    })[0]!;
    run(target, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
    run(target, { type: 'addEffect', ids: [id], kind: 'layerBlur' });
    run(target, patch(id, { spread: 7 }));
    run(target, { type: 'setSelection', ids: [id] });
    const html = panel(target);
    expect(html).toMatch(/aria-label="Effect 1 Spread"[^>]*value="7"/u);
    expect(html).not.toContain('Effect 2 Spread');
    expect(html).not.toContain(SPREAD_IGNORED_NOTE);
  });

  it('the row model: values, mixed, and commits in range', () => {
    const a = { id: 'a', effects: [spread(DROP, 4), BLUR] };
    const b = { id: 'b', effects: [DROP] };
    expect(effectRows([a])[0]!.spread).toEqual({ state: 'one', value: 4 });
    expect(effectRows([b])[0]!.spread).toEqual({ state: 'one', value: 0 });
    expect(effectRows([a, b])[0]!.spread).toEqual({ state: 'mixed' });
    expect(effectRows([a])[1]!.spread).toEqual({ state: 'none' });
    const row = effectRows([a, b])[0]!;
    expect(effectNumberCommand([a, b], row, 'spread', '-12')).toEqual({
      type: 'setEffect',
      ids: ['a', 'b'],
      index: 0,
      patch: { spread: -12 },
    });
    expect(effectNumberCommand([a, b], row, 'spread', '1001')).toBeNull();
    expect(effectNumberCommand([a, b], row, 'spread', '-1000.5')).toBeNull();
  });

  it('the note shows where the spread does not, as the projector decides', () => {
    const effects = [spread(DROP, 5)];
    const document = doc([
      node('rect', 'p', 'rectangle', { effects }),
      node('zero', 'p', 'rectangle', { effects: [spread(DROP, 0)] }),
      node('hidden', 'p', 'rectangle', { effects: [{ ...spread(DROP, 5), visible: false }] }),
      node('ellipse', 'p', 'ellipse', { effects }),
      node('frame', 'p', 'frame', { effects }),
      node('open', 'p', 'frame', { clipContent: false, effects }),
      node('nofill', 'p', 'rectangle', { fills: [], effects }),
      node('glass', 'p', 'rectangle', { effects: [...effects, BACKDROP] }),
      node('flat', 'p', 'rectangle', { frame: { x: 0, y: 0, width: 0, height: 9 }, effects }),
      node('group', 'p', 'group', { children: ['gc'], effects }),
      node('gc', 'group', 'rectangle'),
      node('s', 'p', 'symbol', { children: [], effects }),
      node('i', 'p', 'instance', { symbol: 's', textOverrides: {} }),
      node('own', 'p', 'instance', { symbol: 's', textOverrides: {}, effects }),
      node('so', 'p', 'symbol', { children: [], clipContent: false }),
      node('io', 'p', 'instance', { symbol: 'so', textOverrides: {}, effects }),
    ]);
    const ignored = ['open', 'nofill', 'glass', 'flat', 'group', 'io'];
    for (const [id, value] of Object.entries(document.nodes)) {
      const row = effectRows([value])[0];
      const shown = row !== undefined && rowSpreadIgnored(document, [value], row);
      expect([id, shown]).toEqual([id, ignored.includes(id)]);
      expect([id, spreadIgnored(document, value, 0)]).toEqual([id, shown]);
      if (value.effects.some((effect) => effect.visible && 'spread' in effect)) {
        expect([id, nodeShowsSpread(document, value)]).toEqual([id, !ignored.includes(id)]);
      }
    }
  });

  it('the panel shows the note for a layer without a fill', () => {
    const target = editor();
    const id = run(target, {
      type: 'createEllipse',
      frame: { x: 0, y: 0, width: 20, height: 20 },
      fill: null,
    })[0]!;
    run(target, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
    run(target, patch(id, { spread: 3 }));
    run(target, { type: 'setSelection', ids: [id] });
    expect(panel(target)).toContain(SPREAD_IGNORED_NOTE);
  });
});
