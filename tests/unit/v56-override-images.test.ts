// V-56 contract (docs/plans/viz-v56-override-images-contract.md): an image fill that only an
// instance override names keeps its entry of the image table through edits, the clipboard and a
// save, and `setStyle` takes `passThrough` on a component set.
import {
  parseDocument,
  serializeDocument,
  validateDocument,
  type DocumentV8,
  type Fill,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { entry, makeAsset } from '../support/v32-images.js';

const a = makeAsset(1, 64, 32);
const b = makeAsset(2, 10, 20);
const RED = { r: 1, g: 0, b: 0, a: 1 };

const fill = (paint: Fill['paint']): Fill => ({
  paint,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
});
const image = (key: string): Fill =>
  fill({ kind: 'image', image: key, scaleMode: 'fill', scale: 1 });

const base = (id: string, parent: string, x: number) => ({
  id,
  name: id,
  parent,
  frame: { x, y: 0, width: 100, height: 40 },
  rotation: 0,
  constraints: { horizontal: 'start', vertical: 'start' },
  opacity: 1,
  visible: true,
  effects: [],
});
const rect = (id: string, parent: string, x: number, fills: readonly Fill[] = [fill(RED)]) => ({
  ...base(id, parent, x),
  type: 'rectangle',
  cornerRadii: [0, 0, 0, 0],
  fills,
  stroke: null,
});
const symbol = (id: string, children: string[], x: number) => ({
  ...base(id, 'p', x),
  type: 'symbol',
  children,
  fills: [],
  stroke: null,
});

/**
 * Symbols `s` (holding `sr`) and `t`, a rectangle `x`, and an instance `i` of `s` whose override
 * of `target` is an image fill of `a`. `images` is the table, `a` by default.
 */
function build(
  target: 'sr' | 's' = 'sr',
  images: Record<string, unknown> | undefined = { [a.key]: entry(a) },
  x: readonly Fill[] = [fill(RED)],
): DocumentV8 {
  const result = validateDocument({
    schemaVersion: 8,
    id: 'd',
    pages: [{ id: 'p', name: 'P', children: ['s', 't', 'x', 'i'] }],
    nodes: {
      s: symbol('s', ['sr'], 0),
      sr: rect('sr', 's', 0),
      t: symbol('t', [], 200),
      x: rect('x', 'p', 400, x),
      i: {
        ...base('i', 'p', 600),
        type: 'instance',
        symbol: 's',
        textOverrides: {},
        overrides: { [target]: { fills: [image(a.key)] } },
      },
    },
    ...(images === undefined ? {} : { images }),
  });
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
}
const editorOf = (document?: DocumentV8): Editor =>
  createEditor({
    ids: createCounterIdSource('n'),
    ...(document === undefined ? {} : { document }),
  });
const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const keys = (target: Editor) => Object.keys(doc(target).images ?? {});

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
function copy(target: Editor, ids: readonly string[], type: 'copy' | 'cut' = 'copy'): string {
  ok(target, { type, ids });
  return target.query({ type: 'clipboard' })!;
}
/** The key-less form of a document: what a save made while the defect existed holds. */
function damaged(target: 'sr' | 's' = 'sr'): Editor {
  const parsed = parseDocument(JSON.stringify({ ...build(target), images: undefined }));
  if (!parsed.ok) throw new Error(parsed.code);
  return editorOf(parsed.document);
}
const fillsAnywhere = (target: Editor): Fill[] =>
  Object.values(doc(target).nodes).flatMap((node) => ('fills' in node ? [...node.fills] : []));

describe('V56-R1 an override is a use of the image table', () => {
  it.each(['sr', 's'] as const)('keeps the entry when the last node naming it goes (%s)', (key) => {
    const target = editorOf(build(key, undefined, [image(a.key)]));
    ok(target, { type: 'deleteNodes', ids: ['x'] });
    expect(doc(target).images).toEqual({ [a.key]: entry(a) });
    const saved = parseDocument(serializeDocument(doc(target)));
    expect(saved.ok && saved.document.images).toEqual({ [a.key]: entry(a) });
  });

  it('keeps the entry when another image is added or removed', () => {
    const target = editorOf(build());
    const [id] = ok(target, { type: 'insertImages', assets: [b], at: { x: 0, y: 0 } });
    expect(keys(target).sort()).toEqual([a.key, b.key].sort());
    ok(target, { type: 'deleteNodes', ids: [id!] });
    expect(keys(target)).toEqual([a.key]);
  });

  it('drops the entry with the last override that names it, and undo brings it back', () => {
    for (const command of [
      { type: 'resetInstanceOverrides', id: 'i' },
      { type: 'setInstanceOverride', id: 'i', node: 'sr', props: { fills: [] } },
      { type: 'deleteNodes', ids: ['i'] },
      { type: 'deleteNodes', ids: ['sr'] },
    ] as Command[]) {
      const target = editorOf(build());
      ok(target, command);
      expect(doc(target).images).toBeUndefined();
      ok(target, { type: 'undo' });
      expect(keys(target)).toEqual([a.key]);
    }
  });

  it('follows setInstanceVariant: kept with a carried override, dropped with a dropped one', () => {
    for (const layer of ['sr', 'other']) {
      const document = structuredClone(build()) as unknown as {
        nodes: Record<string, unknown>;
      };
      document.nodes['t'] = symbol('t', ['tr'], 200);
      document.nodes['tr'] = { ...rect('tr', 't', 0), name: layer };
      const target = editorOf(document as unknown as DocumentV8);
      ok(target, { type: 'combineAsVariants', ids: ['s', 't'] });
      ok(target, { type: 'setInstanceVariant', id: 'i', values: { 'Property 1': 't' } });
      expect(keys(target)).toEqual(layer === 'sr' ? [a.key] : []);
    }
  });

  it.each(['sr', 's'] as const)('keeps the image when the instance is detached (%s)', (key) => {
    for (const command of [
      { type: 'detachInstances', ids: ['i'] },
      { type: 'deleteNodes', ids: ['s'] },
    ] as Command[]) {
      const target = editorOf(build(key));
      ok(target, command);
      expect(keys(target)).toEqual([a.key]);
      expect(fillsAnywhere(target)).toContainEqual(image(a.key));
    }
  });
});

describe('V56-R1 the clipboard', () => {
  it.each([
    ['with its source', ['i', 's']],
    ['without its source, detached', ['i']],
  ])('carries the image to another document %s', (_name, ids) => {
    const text = copy(editorOf(build()), ids);
    const fragment = JSON.parse(text.slice(text.indexOf('\n') + 1)) as { images: unknown };
    expect(fragment.images).toEqual({ [a.key]: entry(a) });
    const target = editorOf();
    ok(target, { type: 'paste', text });
    expect(doc(target).images).toEqual({ [a.key]: entry(a) });
    const saved = parseDocument(serializeDocument(doc(target)));
    expect(saved.ok && saved.document.images).toEqual({ [a.key]: entry(a) });
  });

  it('brings the image back when the only instance is cut and pasted', () => {
    const target = editorOf(build());
    const text = copy(target, ['i'], 'cut');
    expect(doc(target).images).toBeUndefined();
    ok(target, { type: 'paste', text });
    expect(keys(target)).toEqual([a.key]);
  });
});

describe('V56-R2 a dangling override key', () => {
  it('is refused when a command writes it, and leaves the document alone', () => {
    const target = editorOf(build());
    const before = doc(target);
    const props = { fills: [image(a.key), image(b.key)] };
    expect(target.execute({ type: 'setInstanceOverride', id: 'i', node: 'sr', props })).toEqual({
      ok: false,
      code: 'editor.image-invalid',
      path: '/nodes/i/overrides/sr/fills/1/paint/image',
    });
    expect(doc(target)).toBe(before);
  });

  it('in a document saved before the fix leaves every edit working', () => {
    const target = damaged();
    ok(target, { type: 'moveNodes', ids: ['i'], parent: 'p', index: 0 });
    ok(target, { type: 'setInstanceOverride', id: 'i', node: 'sr', props: { opacity: 0.5 } });
    ok(target, { type: 'duplicateNodes', ids: ['i'] });
    ok(target, { type: 'insertImages', assets: [b], at: { x: 0, y: 0 } });
    // The fragment has no `images`: the table holds nothing the copied nodes name.
    const text = copy(target, ['i', 's']);
    expect(text).not.toContain('"images"');
    ok(target, { type: 'paste', text });
    ok(target, { type: 'resetInstanceOverrides', id: 'i' });
  });

  it('is left out when the page of the source goes and the instance is on another', () => {
    const { images: _images, ...held } = structuredClone(build());
    void _images;
    const parsed = parseDocument(
      JSON.stringify({
        ...held,
        pages: [
          { id: 'p', name: 'P', children: ['s', 't', 'x'] },
          { id: 'q', name: 'Q', children: ['i'] },
        ],
        nodes: { ...held.nodes, i: { ...held.nodes['i'], parent: 'q' } },
      }),
    );
    if (!parsed.ok) throw new Error(parsed.code);
    const target = editorOf(parsed.document);
    ok(target, { type: 'removePage', id: 'p' });
    expect(doc(target).nodes['i']!.type).toBe('frame');
    expect(JSON.stringify(fillsAnywhere(target))).not.toContain(a.key);
  });

  it.each(['sr', 's'] as const)('is left out when the instance is detached (%s)', (key) => {
    const paste = (target: Editor) => ({
      type: 'paste' as const,
      text: copy(target, ['i']),
    });
    for (const command of [
      () => ({ type: 'detachInstances' as const, ids: ['i'] }),
      () => ({ type: 'deleteNodes' as const, ids: ['s'] }),
      () => ({ type: 'cut' as const, ids: ['s'] }),
      paste,
    ]) {
      const from = damaged(key);
      const next = command(from);
      const target = next.type === 'paste' ? editorOf() : from;
      ok(target, next);
      expect(JSON.stringify(fillsAnywhere(target))).not.toContain(a.key);
    }
  });
});

describe('V56-R3 passThrough on a component set', () => {
  it('is taken by setStyle, alone and beside a leaf', () => {
    const target = editorOf(build());
    const [set] = ok(target, { type: 'combineAsVariants', ids: ['s', 't'] });
    const mode = (id: string) => doc(target).nodes[id]!.blendMode;
    ok(target, { type: 'setStyle', ids: [set!], style: { blendMode: 'multiply' } });
    ok(target, { type: 'setStyle', ids: [set!], style: { blendMode: 'passThrough' } });
    expect(mode(set!)).toBe('passThrough');
    ok(target, { type: 'setStyle', ids: [set!, 'x'], style: { blendMode: 'multiply' } });
    ok(target, { type: 'setStyle', ids: [set!, 'x'], style: { blendMode: 'passThrough' } });
    expect(mode(set!)).toBe('passThrough');
    expect(mode('x')).toBe('multiply');
  });
});
