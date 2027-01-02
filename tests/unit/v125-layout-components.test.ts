import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  FORMAT_REVISION,
  parseDocument,
  serializeDocument,
  validateDocument,
  type DocumentV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { contextMenuItems } from '../../packages/ui/src/context-menu-model.js';
import {
  autoLayoutSection,
  gapCommand,
  limitFields,
  resizingSection,
  sizingCommand,
} from '../../packages/ui/src/layout-model.js';
import {
  autoLayout,
  box,
  documentOf,
  editorOf,
  frame,
  frameIn,
  nodeIn,
  ok,
  rawDocument,
  rect,
  sizing,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-125 U1 (docs/plans/viz-v125-layout-components-contract.md): auto layout on a component.
// V125-A01 to A03, and U3's A08. The layout pass and the commands of V-34 and V-78 also run on a component and on
// a variant in their own tests (tests/support/v125-holders.ts).

const HUG = sizing('hug', 'hug');
const LAID = { autoLayout: autoLayout({ gap: 10 }), layoutSizing: HUG };

const component = (...args: Parameters<typeof frame>): Loose => ({
  ...frame(...args),
  type: 'symbol',
});
/** The component `c` with `a` and `b` (40 × 20) in a row, 10 apart. */
const button = (extra: Record<string, unknown> = LAID, parent = 'p1'): Loose[] => [
  component('c', parent, box(0, 0, 90, 20), ['a', 'b'], extra),
  rect('a', 'c', box(0, 0, 40, 20)),
  rect('b', 'c', box(50, 0, 40, 20)),
];
/** A set with the variants `c` and `d`, both rows like the component's. */
const variants = (extra: Record<string, unknown> = LAID): Loose[] => {
  const [c, ...layers] = button({ ...extra, variant: { State: 'On' } }, 'set');
  return [
    component('set', 'p1', box(0, 0, 120, 100), ['c', 'd']),
    c!,
    ...layers,
    component('d', 'set', box(0, 50, 90, 20), ['e'], { ...extra, variant: { State: 'Off' } }),
    rect('e', 'd', box(0, 0, 40, 20)),
  ].map((node) => (node.id === 'set' ? { ...node, type: 'symbolSet' } : node));
};
/** An instance `i` of `c`, `sx` times as wide. */
const instance = (sx = 1, extra: Record<string, unknown> = {}): Loose => {
  const { children, fill, stroke, ...rest } = frame('i', 'p1', box(0, 200, 90 * sx, 20), []);
  void [children, fill, stroke];
  return { ...rest, type: 'instance', symbol: 'c', textOverrides: {}, ...extra };
};
const nodesIn = (target: Editor, ids: readonly string[]) => ids.map((id) => nodeIn(target, id));
const documentIn = (target: Editor): DocumentV8 => target.getSnapshot().document;
const x = (target: Editor, ids: string) => [...ids].map((id) => frameIn(target, id).x);

describe('V125-A01 the fields and the format revision', () => {
  const rule = REVISION_RULES.find((entry) => entry.item === 'V-125 component auto layout')!;

  it.each([
    ['component', button()],
    ['variant', variants()],
  ])('round-trips auto layout, hug and limits on a %s', (_name, nodes) => {
    const document = documentOf(
      nodes.map((node) =>
        node.id === 'c'
          ? { ...node, layoutLimits: { minWidth: 60 }, autoLayout: autoLayout({ wrap: true }) }
          : node,
      ),
    );
    const text = serializeDocument(document);
    const read = parseDocument(text);
    if (!read.ok) throw new Error(read.code);
    expect(read.document).toEqual(document);
    expect(serializeDocument(read.document)).toBe(text);
    expect(read.document.nodes.c).toMatchObject({
      autoLayout: { wrap: true },
      layoutSizing: HUG,
      layoutLimits: { minWidth: 60 },
    });
  });

  it.each([
    ['auto layout on a set', variants(), 'set', LAID, 'autoLayout'],
    ['hug on a set', variants(), 'set', { layoutSizing: HUG }, 'layoutSizing/horizontal'],
    ['hug without auto layout', button({}), 'c', { layoutSizing: HUG }, 'layoutSizing/horizontal'],
    [
      'hug on a layer',
      button(),
      'a',
      { layoutSizing: sizing('fill', 'hug') },
      'layoutSizing/vertical',
    ],
    [
      'auto layout on an instance',
      [...button(), instance()],
      'i',
      { autoLayout: autoLayout() },
      'autoLayout',
    ],
    [
      'a gap out of range',
      button(),
      'c',
      { autoLayout: autoLayout({ gap: 10001 }) },
      'autoLayout/gap',
    ],
  ])('refuses %s', (_name, nodes, id, patch, at) => {
    expect(validateDocument(rawDocument(nodes)).ok).toBe(true);
    const changed = nodes.map((node) => (node.id === id ? { ...node, ...patch } : node));
    expect(validateDocument(rawDocument(changed))).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: `/nodes/${id}/${at}`,
    });
  });

  it('writes revision 5 with a layout component, and not without one', () => {
    expect(rule.revision).toBe(5);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
    for (const nodes of [button(), variants(), button({ autoLayout: autoLayout() })]) {
      const document = documentOf(nodes);
      expect(requiredRevision(document)).toBe(rule.revision);
      expect(serializeDocument(document)).toMatch(
        /^\{\n {2}"schemaVersion": 8,\n {2}"formatRevision": 5,/u,
      );
      // The clipboard's holder has no pages.
      expect(rule.uses({ ...document, pages: [] })).toBe(true);
    }
    const plain = documentOf([
      ...button({}),
      frame('f', 'p1', box(0, 100, 90, 20), [], LAID),
      instance(),
    ]);
    expect(requiredRevision(plain)).toBe(1);
    expect(serializeDocument(plain)).not.toContain('formatRevision');
  });

  it('is newer to a build of the revision before, and the next one is newer to this build', () => {
    const newer = { ok: false, code: 'document.newer-version', path: '/formatRevision' };
    const document = documentOf(button());
    expect(parseDocumentAt(serializeDocument(document), rule.revision - 1)).toMatchObject(newer);
    const next = { ...document, formatRevision: FORMAT_REVISION + 1 };
    expect(parseDocument(JSON.stringify(next))).toMatchObject(newer);
  });

  it('gives no earlier fixture the new revision', () => {
    const root = path.resolve(import.meta.dirname, '../fixtures');
    const documents = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.json') && !/^v1(?:25|29|31|33|34|69|75)/u.test(file))
      .flatMap((file) => {
        const read = parseDocument(readFileSync(path.join(root, file), 'utf8'));
        return read.ok ? [read.document] : [];
      });
    expect(documents.length).toBeGreaterThan(10);
    for (const document of documents) {
      expect(requiredRevision(document)).toBeLessThan(rule.revision);
    }
  });
});

describe('V125-A08 hug on an instance and the format revision', () => {
  const rule = REVISION_RULES.find((entry) => entry.item === 'V-125 instance hug')!;
  const holding = (extra: Record<string, unknown>, own?: Record<string, unknown>) =>
    documentOf([...button(own), instance(1, extra)]);

  it.each([
    ['where its component hugs', LAID, HUG],
    ['on one axis, filling the other', LAID, sizing('fill', 'hug')],
    ['inert, of a plain component', {}, HUG],
    ['inert, where the component is fixed', { autoLayout: autoLayout({ gap: 10 }) }, HUG],
  ])('round-trips hug %s, with revision 6', (_name, own, layoutSizing) => {
    const document = holding({ layoutSizing }, own);
    expect(document.nodes.i).toMatchObject({ layoutSizing });
    const text = serializeDocument(document);
    expect(text).toMatch(/^\{\n {2}"schemaVersion": 8,\n {2}"formatRevision": 6,/u);
    const read = parseDocument(text);
    if (!read.ok) throw new Error(read.code);
    expect(read.document).toEqual(document);
    expect(serializeDocument(read.document)).toBe(text);
    // The clipboard's holder has no pages.
    expect(rule.uses({ ...document, pages: [] })).toBe(true);
  });

  it('writes the revision only for hug on an instance', () => {
    expect(rule.revision).toBe(6);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
    expect(requiredRevision(holding({}))).toBe(5);
    expect(requiredRevision(holding({ layoutSizing: sizing('fill', 'fixed') }))).toBe(5);
    expect(requiredRevision(holding({ layoutSizing: sizing('fill', 'fixed') }, {}))).toBe(1);
  });

  it('is newer to a build of the revision before, and the next one is newer to this build', () => {
    const newer = { ok: false, code: 'document.newer-version', path: '/formatRevision' };
    const document = holding({ layoutSizing: HUG });
    expect(parseDocumentAt(serializeDocument(document), rule.revision - 1)).toMatchObject(newer);
    const next = { ...document, formatRevision: FORMAT_REVISION + 1 };
    expect(parseDocument(JSON.stringify(next))).toMatchObject(newer);
  });
});

describe('V125-A02 commands on a component', () => {
  it('gives selected components and frames auto layout in place, in one step', () => {
    const target = editorOf([
      ...button({}),
      frame('f', 'p1', box(0, 100, 90, 50), ['g'], {}),
      rect('g', 'f', box(10, 10, 40, 20)),
    ]);
    const before = documentIn(target);
    ok(target, { type: 'setSelection', ids: ['c', 'f'] });
    const { revision } = target.getSnapshot();
    // What Shift+A runs.
    ok(target, { type: 'runAction', action: 'addAutoLayout' });
    expect(target.getSnapshot().selection).toEqual(['c', 'f']);
    expect(target.getSnapshot().revision).toBe(revision + 1);
    expect(nodeIn(target, 'c')).toMatchObject({
      type: 'symbol',
      autoLayout: autoLayout({ gap: 10 }),
      layoutSizing: HUG,
    });
    expect(nodeIn(target, 'f').autoLayout).toMatchObject({ padding: [10, 40, 20, 10] });
    ok(target, { type: 'undo' });
    expect(documentIn(target)).toEqual(before);
  });

  it('gives a variant auto layout in place and leaves its set as it is', () => {
    const target = editorOf(variants({}));
    const set = nodeIn(target, 'set');
    ok(target, { type: 'addAutoLayout', ids: ['c'] });
    ok(target, { type: 'setLayout', ids: ['c'], autoLayout: { gap: 100 } });
    // The variant is now wider than its set, which keeps its box (V125-C3).
    expect(frameIn(target, 'c').width).toBe(180);
    expect(nodeIn(target, 'set')).toEqual(set);
    expect(nodeIn(target, 'd').autoLayout).toBeUndefined();
  });

  it('keeps an axis of a component that fills its parent', () => {
    const [c, ...layers] = button({ layoutSizing: sizing('fill', 'fixed') }, 'f');
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 90, 60), ['c'], { autoLayout: autoLayout() }),
      c!,
      ...layers,
    ]);
    ok(target, { type: 'addAutoLayout', ids: ['c'] });
    expect(nodeIn(target, 'c').layoutSizing).toEqual(sizing('fill', 'hug'));
  });

  it.each([
    ['a set', variants({}), ['set']],
    ['a component and a shape', [...button({}), rect('z', 'p1', box(100, 0, 20, 20))], ['c', 'z']],
  ])('wraps %s in a new frame', (_name, nodes, ids) => {
    const target = editorOf(nodes);
    const [wrapper] = ok(target, { type: 'addAutoLayout', ids });
    expect(nodeIn(target, wrapper!)).toMatchObject({ type: 'frame', children: ids });
    expect(nodeIn(target, wrapper!).autoLayout).toBeDefined();
    for (const id of ids) expect(nodeIn(target, id).autoLayout).toBeUndefined();
  });

  it('keeps auto layout, hug and limits when a frame becomes a component', () => {
    const extra = { ...LAID, layoutLimits: { minWidth: 60, maxHeight: 50 } };
    const target = editorOf([
      frame('c', 'p1', box(0, 0, 90, 20), ['a', 'b'], extra),
      ...button().slice(1),
    ]);
    const { type, ...before } = nodeIn(target, 'c');
    expect(type).toBe('frame');
    ok(target, { type: 'createSymbol', ids: ['c'] });
    expect(nodeIn(target, 'c')).toEqual({ ...before, type: 'symbol' });
    ok(target, { type: 'setNodeProps', id: 'a', props: { visible: false } });
    // One layer of 40, held to the minimum.
    expect(frameIn(target, 'c').width).toBe(60);
  });

  it('keeps auto layout in a copy of a component and in a set made of two', () => {
    const target = editorOf(button());
    const [copy] = ok(target, { type: 'duplicateNodes', ids: ['c'] });
    expect(nodeIn(target, copy!)).toMatchObject({ type: 'symbol', ...LAID });
    ok(target, { type: 'combineAsVariants', ids: ['c', copy!] });
    for (const id of ['c', copy!]) expect(nodeIn(target, id)).toMatchObject(LAID);
    ok(target, { type: 'setLayout', ids: ['c'], autoLayout: { gap: 0 } });
    expect(x(target, 'ab')).toEqual([0, 40]);
  });

  it('scales the spacing of a component and keeps its hug (V108-E7)', () => {
    const target = editorOf(button());
    ok(target, { type: 'scaleNodes', ids: ['c'], factor: 2, origin: { x: 0, y: 0 } });
    expect(nodeIn(target, 'c')).toMatchObject({ autoLayout: { gap: 20 }, layoutSizing: HUG });
    expect(frameIn(target, 'c')).toEqual(box(0, 0, 180, 40));
    expect(x(target, 'ab')).toEqual([0, 100]);
  });

  it('leaves the size of an instance when its component grows, and gives a frame on detach', () => {
    const target = editorOf([...button(), instance()]);
    ok(target, { type: 'setLayout', ids: ['c'], autoLayout: { gap: 100 } });
    expect(frameIn(target, 'c').width).toBe(180);
    expect(frameIn(target, 'i')).toEqual(box(0, 200, 90, 20));
    ok(target, { type: 'detachInstances', ids: ['i'] });
    // The content is laid out in the box of the instance (V125-X2), and the frame keeps the
    // component's auto layout (V125-D1).
    expect(nodeIn(target, 'i')).toMatchObject({
      type: 'frame',
      frame: box(0, 200, 90, 20),
      autoLayout: { gap: 100 },
    });
    expect(nodeIn(target, 'i').children!.map((id) => frameIn(target, id).x)).toEqual([0, 140]);
  });
});

describe('V125-A03 the panel and the menu', () => {
  const menu = (target: Editor) =>
    contextMenuItems({ snapshot: target.getSnapshot(), point: { x: 0, y: 0 } })
      .flat()
      .map((entry) => entry.testId);

  it('offers auto layout for a component, then its fields, Hug and limits', () => {
    const target = editorOf(button({}));
    ok(target, { type: 'setSelection', ids: ['c'] });
    expect(autoLayoutSection(nodesIn(target, ['c']))).toMatchObject({ holders: [] });
    expect(resizingSection(documentIn(target), nodesIn(target, ['c']))).toBeNull();
    expect(menu(target)).toContain('context-auto-layout-add');

    ok(target, { type: 'addAutoLayout', ids: ['c'] });
    const nodes = nodesIn(target, ['c']);
    expect(autoLayoutSection(nodes)).toMatchObject({ gap: { state: 'one', value: 10 } });
    const resizing = resizingSection(documentIn(target), nodes)!;
    expect(resizing.horizontal.choices.map(({ value }) => value)).toEqual(['fixed', 'hug']);
    expect(limitFields(documentIn(target), nodes)!.every(({ enabled }) => enabled)).toBe(true);
    expect(menu(target)).toContain('context-auto-layout-remove');
    ok(target, sizingCommand(nodes, 'horizontal', 'fixed'));
    expect(nodeIn(target, 'c').layoutSizing).toEqual(sizing('fixed', 'hug'));
    // Its layers can fill it.
    const layers = resizingSection(documentIn(target), nodesIn(target, ['a']))!;
    expect(layers.horizontal.choices.map(({ value }) => value)).toEqual(['fixed', 'fill']);
  });

  it('shows one section for a frame and a component together, edited in one step', () => {
    const target = editorOf([...button(), frame('f', 'p1', box(0, 100, 0, 0), [], LAID)]);
    const section = autoLayoutSection(nodesIn(target, ['c', 'f']))!;
    expect(section.holders.map(({ id }) => id)).toEqual(['c', 'f']);
    expect(section.gap).toEqual({ state: 'one', value: 10 });
    const { revision } = target.getSnapshot();
    ok(target, gapCommand(section, '4')!);
    expect(target.getSnapshot().revision).toBe(revision + 1);
    expect(['c', 'f'].map((id) => nodeIn(target, id).autoLayout!.gap)).toEqual([4, 4]);
  });

  it('shows nothing of it for a set, nor its fields for an instance', () => {
    const target = editorOf([...variants(), instance()]);
    expect(autoLayoutSection(nodesIn(target, ['set', 'i']))).toBeNull();
    expect(resizingSection(documentIn(target), nodesIn(target, ['set', 'i']))).toBeNull();
  });
});
