import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type ExportNode,
} from '@vector-studio/editor-core';
import {
  parseDocument,
  serializeDocument,
  validateAnyDocument,
  type DocumentV8,
  type NodeV8,
  type PathData,
  type Stroke,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { deepestHit, hitPart } from '../../packages/editor-core/src/hit-test.js';
import { pathTargetAt } from '../../packages/editor-core/src/path-edit.js';
import { projectLeaf } from '../../packages/editor-core/src/projector.js';
import { effectiveStrokeAlign } from '../../packages/editor-core/src/stroke-align.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { takesStrokeAlign } from '../../packages/ui/src/appearance-model.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
import { parseSvg } from '../support/svg-parse.js';
import { makeAsset } from '../support/v32-images.js';

// V-71 contract (docs/plans/viz-v71-stroke-position-contract.md), U3: V71-A01, A02, A07, A08 and
// the string part of A09. The renderer's part is in v71-stroke-align.test.ts.

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access -- fixtures are edited as untyped JSON */
type Loose = Record<string, any>;
type Align = 'inside' | 'outside' | undefined;

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const BOX = { x: 100, y: 100, width: 60, height: 40 };
const line = (align: Align, width = 10, extra: Partial<Stroke> = {}): Stroke => ({
  color: BLUE,
  width,
  cap: 'butt',
  join: 'round',
  miterLimit: 4,
  dash: null,
  ...extra,
  ...(align === undefined ? {} : { align }),
});

const editor = () => createEditor({ ids: createCounterIdSource('n') });
function ok(target: Editor, command: Command): string {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids[0] ?? '';
}
const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const node = (target: Editor, id: string) => doc(target).nodes[id]!;
const strokeOf = (target: Editor, id: string) =>
  (node(target, id) as { stroke: Stroke | null }).stroke;
const rectangle = (target: Editor, stroke: Stroke | null, extra: object = {}) =>
  ok(target, { type: 'createRectangle', frame: BOX, fill: RED, stroke, ...extra });
const path = (target: Editor, verbs: PathData['verbs'], points: number[], stroke: Stroke) =>
  ok(target, { type: 'createPath', verbs, points, fill: RED, stroke });

const TRIANGLE = {
  verbs: ['move', 'line', 'line', 'close'],
  points: [0, 0, 60, 0, 30, 40],
} as const;
const OPEN = { verbs: ['move', 'line', 'line'], points: [0, 0, 60, 0, 30, 40] } as const;

/** A document with one node of each stroked kind, each stroke changed by `edit`, as JSON. */
function edited(edit: (stroke: Loose) => void, version = 8): unknown {
  const target = editor();
  rectangle(target, line(undefined));
  const raw = JSON.parse(serializeDocument(doc(target))) as Loose;
  raw.schemaVersion = version;
  for (const value of Object.values(raw.nodes as Loose))
    if (value.stroke) edit(value.stroke as Loose);
  return raw;
}

describe('V71-A01 the document', () => {
  it('reads and writes the position as the last stroke key', () => {
    for (const align of ['inside', 'outside'] as const) {
      const target = editor();
      const id = rectangle(target, line(align));
      const text = serializeDocument(doc(target));
      const raw = JSON.parse(text) as Loose;
      expect(Object.keys(raw.nodes[id].stroke as Loose)).toEqual([
        'color',
        'width',
        'cap',
        'join',
        'miterLimit',
        'dash',
        'align',
      ]);
      const back = parseDocument(text);
      if (!back.ok) throw new Error(back.code);
      expect(back.document).toEqual(doc(target));
      expect(serializeDocument(back.document)).toBe(text);
    }
  });

  it('drops center, so a centred stroke has no key', () => {
    const result = validateAnyDocument(edited((stroke) => (stroke.align = 'center')));
    if (!result.ok) throw new Error(result.code);
    expect(serializeDocument(result.document)).not.toContain('align": "center"');
    expect(serializeDocument(result.document)).toBe(
      serializeDocument(
        (validateAnyDocument(edited(() => undefined)) as { document: DocumentV8 }).document,
      ),
    );
  });

  it('rejects other values at align', () => {
    for (const align of ['middle', null, 1, ['inside'], undefined]) {
      const result = validateAnyDocument(edited((stroke) => (stroke.align = align)));
      expect(result).toMatchObject({ ok: false, code: 'document.invalid-field' });
      expect((result as { path: string }).path).toMatch(/\/stroke\/align$/u);
    }
  });

  it('is an unknown key in an older document', () => {
    const target = editor();
    const id = rectangle(target, line('inside'));
    const raw = JSON.parse(serializeDocument(doc(target))) as Loose;
    raw.schemaVersion = 7;
    const rect = raw.nodes[id] as Loose;
    rect.fill = RED;
    delete rect.fills;
    delete rect.blendMode;
    expect(validateAnyDocument(raw)).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: `/nodes/${id}/stroke/align`,
    });
    delete rect.stroke.align;
    expect(validateAnyDocument(raw).ok).toBe(true);
  });

  it('is read in an instance override and in a fragment, but not in an older fragment', () => {
    const target = editor();
    const child = rectangle(target, line(undefined));
    const symbol = ok(target, { type: 'createSymbol', ids: [child] });
    const source = node(target, symbol).type === 'symbol' ? symbol : node(target, child).parent;
    const instance = ok(target, { type: 'createInstance', symbol: source });
    ok(target, {
      type: 'setInstanceOverride',
      id: instance,
      node: child,
      props: { stroke: line('outside') },
    });
    const back = parseDocument(serializeDocument(doc(target)));
    if (!back.ok) throw new Error(back.code);
    expect(back.document).toEqual(doc(target));
    const held = back.document.nodes[instance] as unknown as { overrides: Loose };
    expect(held.overrides[child].stroke.align).toBe('outside');

    const from = editor();
    const id = rectangle(from, line('inside'));
    ok(from, { type: 'copy', ids: [id] });
    const copied = from.query({ type: 'clipboard' })!;
    const into = editor();
    const pasted = ok(into, { type: 'paste', text: copied });
    expect(strokeOf(into, pasted)!.align).toBe('inside');
    const at = copied.indexOf('{');
    const body = JSON.parse(copied.slice(at)) as Loose;
    body.schemaVersion = 7;
    for (const value of Object.values(body.nodes as Loose)) {
      value.fill = RED;
      delete value.fills;
      delete value.blendMode;
    }
    const result = editor().execute({
      type: 'paste',
      text: copied.slice(0, at) + JSON.stringify(body),
    });
    expect(result).toMatchObject({ ok: false, code: 'document.invalid-field' });
    expect((result as { path: string }).path).toMatch(/\/stroke\/align$/u);
  });
});

describe('V71-S3 the effective position', () => {
  const on = (verbs: PathData['verbs']) => effectiveStrokeAlign(line('inside'), verbs);
  it('needs a segment and closed subpaths', () => {
    expect(on(['move', 'line', 'line', 'close'])).toBe('inside');
    expect(on(['move', 'cubic', 'close', 'move', 'line', 'line', 'close'])).toBe('inside');
    // A lone move and a closed point have no segment.
    expect(on(['move', 'move', 'line', 'line', 'close', 'move'])).toBe('inside');
    expect(on(['move', 'close', 'move', 'line', 'close'])).toBe('inside');
    expect(on(['move', 'line', 'line'])).toBeUndefined();
    expect(on(['move', 'line', 'move', 'line', 'close'])).toBeUndefined();
    expect(on(['move', 'line', 'close', 'move', 'line'])).toBeUndefined();
    expect(on(['move', 'close'])).toBeUndefined();
    expect(on([])).toBeUndefined();
    expect(effectiveStrokeAlign(line('inside', 0), null)).toBeUndefined();
    expect(effectiveStrokeAlign(line(undefined), null)).toBeUndefined();
  });

  it('is what the panel offers', () => {
    const target = editor();
    const verbs: PathData['verbs'][] = [
      TRIANGLE.verbs,
      OPEN.verbs,
      ['move', 'line', 'line', 'close', 'move', 'line'],
      ['move', 'line', 'move', 'line', 'close'],
      ['move', 'line', 'line', 'close', 'move'],
    ];
    for (const list of verbs) {
      const count = list.filter((verb) => verb !== 'close').length;
      const points = Array.from({ length: 2 * count }, (_, i) => (i * 17) % 50);
      const id = path(target, list, points, line('inside'));
      const held = node(target, id) as Extract<NodeV8, { type: 'path' }>;
      expect(takesStrokeAlign(held), list.join()).toBe(
        effectiveStrokeAlign(held.stroke, held.path.verbs) !== undefined,
      );
    }
    const drawn = ok(target, {
      type: 'createLine',
      start: { x: 0, y: 0 },
      end: { x: 9, y: 9 },
      stroke: line('inside'),
    });
    expect(takesStrokeAlign(node(target, drawn))).toBe(false);
    expect(takesStrokeAlign(node(target, rectangle(target, line(undefined))))).toBe(true);
  });
});

const emit = { effects: false, blend: true, mask: false } as const;
const leaves = (value: NodeV8) => projectLeaf(value, () => null, null, undefined, emit)!;

describe('V71-A02 projection (R2)', () => {
  it('draws a rectangle and an ellipse with a position as their outline', () => {
    const target = editor();
    for (const type of ['createRectangle', 'createEllipse'] as const) {
      const id = ok(target, { type, frame: BOX, fill: RED, stroke: line('outside') });
      const [drawn] = leaves(node(target, id));
      expect(drawn).toMatchObject({
        kind: 'path',
        style: { fill: RED, stroke: { width: 10, align: 'outside' } },
      });
      for (const width of [0, 10]) {
        const empty = {
          ...node(target, id),
          stroke: line(width === 0 ? 'inside' : undefined, width),
        };
        expect(leaves(empty as NodeV8)[0]!.kind).toBe('primitive');
      }
      const flat = { ...node(target, id), frame: { ...BOX, width: 0 } } as NodeV8;
      expect(leaves(flat)[0]!.kind).toBe('primitive');
    }
  });

  it('keeps an open path and a line centred, and their stored value', () => {
    const target = editor();
    const align = (id: string) => {
      const [drawn] = leaves(node(target, id));
      return drawn!.kind === 'path' ? drawn!.style.stroke : null;
    };
    const open = path(target, OPEN.verbs, [...OPEN.points], line('inside'));
    expect(align(open)).not.toHaveProperty('align');
    expect(strokeOf(target, open)!.align).toBe('inside');
    const closed = path(target, TRIANGLE.verbs, [...TRIANGLE.points], line('inside'));
    expect(align(closed)).toMatchObject({ align: 'inside', width: 10 });
    const drawn = ok(target, {
      type: 'createLine',
      start: { x: 0, y: 0 },
      end: { x: 50, y: 0 },
      stroke: line('outside'),
    });
    expect(align(drawn)).not.toHaveProperty('align');
  });

  it('follows a custom shape’s own outline', () => {
    const target = editor();
    const base = node(target, rectangle(target, line('inside')));
    const rest: Loose = { ...base };
    delete rest.cornerRadii;
    const custom = { ...rest, type: 'custom', customType: 'x', data: null } as unknown as NodeV8;
    const at = (verbs: PathData['verbs']) =>
      projectLeaf(
        custom,
        () => ({ verbs, points: [0, 0, 60, 0, 30, 40], fillRule: 'nonzero' }),
        null,
        undefined,
        emit,
      )![0];
    expect(at(TRIANGLE.verbs)).toMatchObject({ style: { stroke: { align: 'inside' } } });
    expect((at(OPEN.verbs) as Loose).style.stroke).not.toHaveProperty('align');
  });

  it('draws stacked fills as the same outline as the stroke', () => {
    const target = editor();
    const fill = (color: typeof RED) =>
      ({ paint: color, visible: true, opacity: 1, blendMode: 'normal' }) as const;
    const id = rectangle(target, line('inside'));
    ok(target, { type: 'setStyle', ids: [id], style: { fills: [fill(RED), fill(BLUE)] } });
    const [group, first, second, stroke] = leaves(node(target, id));
    expect(group!.kind).toBe('container');
    const geometry = (value: unknown) => (value as Loose).geometry as unknown;
    expect(geometry(first)).toMatchObject({ kind: 'path' });
    expect(geometry(second)).toEqual(geometry(first));
    expect(geometry(stroke)).toEqual(geometry(first));
    expect(stroke).toMatchObject({ style: { fill: null, stroke: { align: 'inside' } } });
  });

  it('moves a frame’s background below its content, and back, on a live renderer', () => {
    const target = editor();
    const renderer = new RecordingRenderer();
    target.attachRenderer(renderer);
    const frame = ok(target, {
      type: 'createFrame',
      frame: BOX,
      fill: RED,
      stroke: line(undefined),
    });
    const child = ok(target, {
      type: 'createRectangle',
      frame: { x: 110, y: 110, width: 10, height: 10 },
      parent: frame,
    });
    const scene = () => renderer.mirror.readRetainedScene()!;
    const childrenOf = (id: string) => (scene().getNode(id) as Loose).children as string[];
    const role = (name: string) => `${frame}\u0000${name}`;
    const before = scene().nodes.map((value) => ({ ...value }));
    expect(childrenOf(frame)).toEqual([role('content'), role('border')]);
    ok(target, { type: 'setStyle', ids: [frame], style: { stroke: { align: 'inside' } } });
    expect(childrenOf(frame)).toEqual([role('background'), role('content'), role('border')]);
    expect(childrenOf(role('content'))).toEqual([child]);
    expect(scene().getNode(role('background'))).toMatchObject({ kind: 'path', parentId: frame });
    expect(scene().getNode(role('border'))).toMatchObject({
      kind: 'path',
      style: { fill: null, stroke: { align: 'inside' } },
    });
    ok(target, { type: 'setStyle', ids: [frame], style: { stroke: { align: 'center' } } });
    expect(new Set(scene().nodes.map((value) => JSON.stringify(value)))).toEqual(
      new Set(before.map((value) => JSON.stringify(value))),
    );
    expect(renderer.calls.every(({ result }) => result.status !== 'invalid-scene')).toBe(true);
  });
});

describe('V71-A07 bounds (G2)', () => {
  const grown = (stroke: Stroke, make: (target: Editor) => string) => {
    const target = editor();
    const id = make(target);
    ok(target, { type: 'setStyle', ids: [id], style: { stroke } });
    const { x, y } = node(target, id).frame;
    const box = visualBounds(doc(target), node(target, id));
    const content = target.query({ type: 'exportScene', ids: [id] })!.bounds;
    return { visual: x - box.x, side: y - box.y, exported: x - content.x };
  };
  it('adds nothing inside and a doubled stroke outside', () => {
    const kinds: ((target: Editor) => string)[] = [
      (target) => rectangle(target, null),
      (target) => ok(target, { type: 'createEllipse', frame: BOX, fill: RED }),
      (target) => ok(target, { type: 'createFrame', frame: BOX, fill: RED }),
      (target) => path(target, TRIANGLE.verbs, [100, 100, 160, 100, 130, 140], line(undefined)),
    ];
    for (const make of kinds) {
      expect(grown(line(undefined), make)).toEqual({ visual: 5, side: 5, exported: 5 });
      expect(grown(line('inside'), make)).toEqual({ visual: 0, side: 0, exported: 0 });
      expect(grown(line('outside'), make)).toEqual({ visual: 10, side: 10, exported: 10 });
    }
    // An open path stays centred.
    const open = (target: Editor) =>
      path(target, OPEN.verbs, [100, 100, 160, 100, 130, 140], line(undefined));
    expect(grown(line('outside'), open).visual).toBe(5);
    expect(grown(line('inside'), open).visual).toBe(5);
  });

  it('keeps a custom shape’s conservative', () => {
    const target = editor();
    const rest: Loose = { ...node(target, rectangle(target, null)) };
    delete rest.cornerRadii;
    const reach = (align: Align) => {
      const custom = { ...rest, type: 'custom', customType: 'x', data: null, stroke: line(align) };
      return BOX.x - visualBounds(doc(target), custom as unknown as NodeV8).x;
    };
    expect([reach(undefined), reach('inside'), reach('outside')]).toEqual([5, 5, 10]);
  });
});

describe('V71-A08 commands and hit testing', () => {
  it('sets and removes the position in one undo step', () => {
    const target = editor();
    const id = rectangle(target, line(undefined));
    const saved = serializeDocument(doc(target));
    const set = (align: 'center' | 'inside' | 'outside') =>
      target.execute({ type: 'setStyle', ids: [id], style: { stroke: { align } } });
    expect(set('inside').ok).toBe(true);
    expect(strokeOf(target, id)).toEqual(line('inside'));
    ok(target, { type: 'undo' });
    expect(serializeDocument(doc(target))).toBe(saved);
    set('outside');
    set('center');
    expect(serializeDocument(doc(target))).toBe(saved);
    // Changing no value records no step.
    const history = target.query({ type: 'history' });
    set('center');
    expect(target.query({ type: 'history' })).toEqual(history);
    expect(set('middle' as 'center')).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: `/nodes/${id}/stroke/align`,
    });
  });

  it('goes with a copied style, a flip and a duplicate', () => {
    const target = editor();
    const id = rectangle(target, line('inside'));
    const other = rectangle(target, null);
    ok(target, { type: 'copyStyle', id });
    ok(target, { type: 'pasteStyle', ids: [other] });
    expect(strokeOf(target, other)!.align).toBe('inside');
    ok(target, { type: 'flipNodes', ids: [id], axis: 'horizontal' });
    expect(strokeOf(target, id)!.align).toBe('inside');
    const copy = ok(target, { type: 'duplicateNodes', ids: [id] });
    expect(strokeOf(target, copy)!.align).toBe('inside');
  });

  it('hits the stroke on its own side, and within 4 px on the other', () => {
    const target = editor();
    const custom = () => null;
    const page = doc(target).pages[0]!.id;
    const make: ((stroke: Stroke) => string)[] = [
      (stroke) => ok(target, { type: 'createRectangle', frame: BOX, stroke }),
      (stroke) =>
        path(
          target,
          ['move', 'line', 'line', 'line', 'close'],
          [100, 100, 160, 100, 160, 140, 100, 140],
          stroke,
        ),
      (stroke) => ok(target, { type: 'createFrame', frame: BOX, stroke }),
    ];
    for (const create of make) {
      for (const align of [undefined, 'inside', 'outside'] as const) {
        const id = create(line(align, 12));
        ok(target, { type: 'setStyle', ids: [id], style: { fill: null } });
        /** Whether the point `d` units inside the left edge (outside when negative) is hit. */
        const hit = (d: number) =>
          deepestHit(doc(target), page, { x: 100 + d, y: 120 }, 1, custom) === id;
        const reach = { in: 6, out: 6 };
        if (align === 'inside') Object.assign(reach, { in: 12, out: 4 });
        if (align === 'outside') Object.assign(reach, { in: 4, out: 12 });
        expect([hit(reach.in - 0.1), hit(reach.in + 0.1)], `${align} in`).toEqual([true, false]);
        expect([hit(0.1 - reach.out), hit(-0.1 - reach.out)], `${align} out`).toEqual([
          true,
          false,
        ]);
        const value = node(target, id);
        if (value.type !== 'frame') {
          // The eyedropper sees the drawn stroke only.
          const paint = (d: number) =>
            hitPart(value, { x: 100 + d, y: 120 }, 1, custom, true) === 'stroke';
          expect(paint(1)).toBe(align !== 'outside');
          expect(paint(-1)).toBe(align !== 'inside');
          expect(paint(11)).toBe(align === 'inside');
          expect(paint(-11)).toBe(align === 'outside');
        }
        ok(target, { type: 'deleteNodes', ids: [id] });
      }
    }
  });

  it('gives the eyedropper a frame border’s colour on its own side', () => {
    const colours = (align: Align) => {
      const target = editor();
      ok(target, { type: 'setViewportSize', width: 800, height: 600 });
      ok(target, { type: 'createFrame', frame: BOX, fill: RED, stroke: line(align, 12) });
      return [-11, -5, 5, 11].map((dx) =>
        target.query({ type: 'sampleColor', point: { x: 100 + dx, y: 120 } }),
      );
    };
    expect(colours('inside')).toEqual([null, null, BLUE, BLUE]);
    expect(colours('outside')).toEqual([BLUE, BLUE, RED, RED]);
  });

  it('is kept by a boolean operation and beside a width variable', () => {
    const target = editor();
    const ids = [0, 30].map((dx) =>
      rectangle(target, line('inside', 4), { frame: { ...BOX, x: BOX.x + dx } }),
    );
    const variable = ok(target, {
      type: 'createVariable',
      name: 'width',
      kind: 'number',
      value: 9,
    });
    ok(target, { type: 'bindProperty', ids, key: 'strokeWidth', ref: { variable } });
    expect(strokeOf(target, ids[1]!)).toMatchObject({ width: 9, align: 'inside' });
    const union = ok(target, { type: 'booleanNodes', ids, op: 'union' });
    expect(strokeOf(target, union)).toMatchObject({ width: 9, align: 'inside' });
  });

  it('picks a segment of an edited path by side', () => {
    const target = editor();
    const id = path(
      target,
      ['move', 'line', 'line', 'line', 'close'],
      [100, 100, 160, 100, 160, 140, 100, 140],
      line('inside', 12),
    );
    ok(target, { type: 'setStyle', ids: [id], style: { fill: null } });
    ok(target, { type: 'enterPathEdit', id });
    const state = target.query({ type: 'pathEdit' })!;
    const kind = (x: number) => pathTargetAt(doc(target), state, { x, y: 120 }, 1, 1)?.kind;
    expect([kind(111), kind(113), kind(97), kind(95)]).toEqual([
      'segment',
      undefined,
      'segment',
      undefined,
    ]);
  });
});

describe('V71-A09 SVG (E4) and the export scene (E3)', () => {
  const svg = (target: Editor) => {
    const text = target.query({ type: 'exportSvg' })!;
    parseSvg(text);
    return text;
  };
  it('writes an inside stroke doubled under a clip path', () => {
    const target = editor();
    const id = rectangle(target, line('inside'));
    const held: ExportNode = target.query({ type: 'exportScene' })!.nodes.get(id)!;
    expect(held).toMatchObject({ kind: 'path', stroke: { width: 10, align: 'inside' } });
    const text = svg(target);
    expect(text).toContain(
      '<clipPath id="c1"><path d="M0 0L60 0L60 40L0 40Z" clip-rule="nonzero"/></clipPath>',
    );
    expect(text).toContain(
      '<path d="M0 0L60 0L60 40L0 40Z" fill="#ff0000"/><path d="M0 0L60 0L60 40L0 40Z" fill="none" stroke="#0000ff" stroke-width="20"',
    );
    expect(text).toContain('clip-path="url(#c1)"/></g>');
  });

  it('writes an outside stroke under a mask that holds all of it', () => {
    const target = editor();
    const id = rectangle(target, line('outside'));
    ok(target, { type: 'setNodeProps', id, props: { opacity: 0.5 } });
    const text = svg(target);
    expect(text).toContain(
      '<mask id="m1" maskUnits="userSpaceOnUse" x="-11" y="-11" width="82" height="62"><rect x="-11" y="-11" width="82" height="62" fill="#ffffff"/><path d="M0 0L60 0L60 40L0 40Z" fill="#000000" fill-rule="nonzero"/></mask>',
    );
    expect(text).toMatch(/<g transform="[^"]+" opacity="0.5"><path /u);
    expect(text).toContain('stroke-width="20"');
  });

  it('keeps an image fill apart from the stroke’s clip path or mask', () => {
    for (const align of ['inside', 'outside'] as const) {
      const target = editor();
      const id = rectangle(target, line(align));
      ok(target, { type: 'setImageFill', ids: [id], asset: makeAsset(1) });
      const text = svg(target);
      expect(text.match(/<image /gu)).toHaveLength(1);
      const stroke = /<path [^>]*stroke="#0000ff"[^>]*>/u.exec(text)![0];
      expect(stroke).toContain('stroke-width="20"');
      expect(stroke).toContain('fill="none"');
      expect(stroke).toMatch(align === 'inside' ? /clip-path="url\(#/u : /mask="url\(#/u);
      expect(text.indexOf('<image ')).toBeLessThan(text.indexOf(stroke));
    }
  });

  it('writes no fill element without a fill, and a centred stroke as before', () => {
    const target = editor();
    const id = rectangle(target, line('outside'));
    ok(target, { type: 'setStyle', ids: [id], style: { fill: null } });
    expect(svg(target)).toMatch(/<g transform="[^"]+"><path d="[^"]+" fill="none" stroke=/u);
    ok(target, { type: 'setStyle', ids: [id], style: { stroke: { align: 'center' } } });
    expect(svg(target)).not.toMatch(/<g|mask|clipPath/u);
  });
});

describe('V71-U1 the panel', () => {
  /** The chosen option of the Stroke position menu, or null without the menu. */
  const shown = (target: Editor, ids: string[]) => {
    ok(target, { type: 'setSelection', ids });
    const html = renderToString(
      createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)),
    );
    const menu = /<select aria-label="Stroke position".*?<\/select>/u.exec(html)?.[0];
    if (menu === undefined) return null;
    return /<option value="([^"]*)"[^>]* selected=""/u.exec(menu)?.[1];
  };
  it('shows the position of the layers that take one', () => {
    const target = editor();
    const inside = rectangle(target, line('inside'));
    const outside = rectangle(target, line('outside'));
    const plain = rectangle(target, line(undefined));
    const bare = rectangle(target, null);
    const open = path(target, OPEN.verbs, [...OPEN.points], line('outside'));
    expect(shown(target, [inside])).toBe('inside');
    expect(shown(target, [plain])).toBe('center');
    // An open path and a layer without a stroke do not count.
    expect(shown(target, [inside, open, bare])).toBe('inside');
    expect(['inside', 'outside', 'center']).not.toContain(shown(target, [inside, outside]));
    expect(shown(target, [inside, outside])).not.toBeNull();
    expect(shown(target, [open])).toBeNull();
    expect(shown(target, [bare])).toBeNull();
  });
});
