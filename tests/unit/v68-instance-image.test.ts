// V-68 contract (docs/plans/viz-v68-instance-image-fill-contract.md): an image fill on a layer of
// an instance by command, by a pasted style and from the panel, and how it projects.
import {
  parseDocument,
  serializeDocument,
  validateDocument,
  type DocumentV8,
  type Fill,
  type ImagePaint,
  type InstanceNodeV8,
} from '@vector-studio/model';
import {
  EditorProvider,
  PropertySections,
  setInstanceFocus,
  subscribeImageNotices,
} from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type EditorEvent,
} from '../../packages/editor-core/src/index.js';
import type { ImageFileLike, ImageNotice } from '../../packages/react/src/image-input.js';
import {
  chooseLayerImage,
  imageOverrideCommand,
  imagePaintOverrideCommand,
} from '../../packages/ui/src/variant-model.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
import { entry, makeAsset } from '../support/v32-images.js';

const a = makeAsset(1, 64, 32);
const b = makeAsset(2, 10, 20);
const RED = { r: 1, g: 0, b: 0, a: 1 };
const LAYERS = ['s', 'sr'] as const;

const fill = (paint: Fill['paint'], more: Partial<Fill> = {}): Fill => ({
  paint,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
  ...more,
});
const paint = (key: string, more: Partial<ImagePaint> = {}): ImagePaint => ({
  kind: 'image',
  image: key,
  scaleMode: 'fill',
  scale: 1,
  ...more,
});
const image = (key: string, more: Partial<ImagePaint> = {}) => fill(paint(key, more));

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

type Overrides = Record<string, { fills: readonly Fill[] }>;
type Options = Readonly<{
  /** Overrides of `i`, and of `j`. */
  i?: Overrides;
  j?: Overrides;
  images?: Record<string, unknown>;
  root?: readonly Fill[];
  x?: readonly Fill[];
}>;

/** Symbol `s` with a rectangle `sr` and a group `sg`, a rectangle `x`, instances `i` and `j`. */
function build({ i, j, images, root = [fill(RED)], x }: Options = {}): DocumentV8 {
  const instance = (id: string, at: number, overrides?: Overrides) => ({
    ...base(id, 'p', at),
    type: 'instance',
    symbol: 's',
    textOverrides: {},
    ...(overrides === undefined ? {} : { overrides }),
  });
  const result = parseDocument(
    JSON.stringify({
      schemaVersion: 8,
      id: 'd',
      pages: [{ id: 'p', name: 'P', children: ['s', 'x', 'i', 'j'] }],
      nodes: {
        s: {
          ...base('s', 'p', 0),
          type: 'symbol',
          children: ['sr', 'sg'],
          fills: root,
          stroke: null,
        },
        sr: rect('sr', 's', 0),
        sg: { ...base('sg', 's', 0), type: 'group', children: ['sgr'] },
        sgr: rect('sgr', 'sg', 0),
        x: rect('x', 'p', 200, x),
        i: instance('i', 400, i),
        j: instance('j', 600, j),
      },
      ...(images === undefined ? {} : { images }),
    }),
  );
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
}
const editorOf = (document: DocumentV8, projectImages = true): Editor =>
  createEditor({ ids: createCounterIdSource('n'), document, projectImages });
const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
const overrides = (target: Editor, id = 'i') => (doc(target).nodes[id] as InstanceNodeV8).overrides;

function ok(target: Editor, command: Command): void {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  expect(validateDocument(JSON.parse(serializeDocument(doc(target)))).ok).toBe(true);
}
function refused(target: Editor, command: unknown, code: string, path: string): void {
  const before = doc(target);
  const steps = depth(target);
  expect(target.execute(command as Command)).toEqual({ ok: false, code, path });
  expect(doc(target)).toBe(before);
  expect(depth(target)).toBe(steps);
}
const set = (node: string, fills: readonly Fill[], assets?: unknown, id = 'i') =>
  ({
    type: 'setInstanceOverride',
    id,
    node,
    props: { fills },
    ...(assets === undefined ? {} : { assets }),
  }) as Command;

describe('V68-A01 setInstanceOverride brings images', () => {
  it.each(LAYERS)('adds the image and the override in one step (%s)', (layer) => {
    const target = editorOf(build());
    const before = doc(target);
    ok(target, set(layer, [image(a.key)], [a]));
    expect(depth(target)).toBe(1);
    expect(overrides(target)).toEqual({ [layer]: { fills: [image(a.key)] } });
    expect(doc(target).images).toEqual({ [a.key]: entry(a) });
    const saved = parseDocument(serializeDocument(doc(target)));
    expect(saved.ok && saved.document).toEqual(doc(target));
    ok(target, { type: 'undo' });
    expect(doc(target)).toEqual(before);
    ok(target, { type: 'redo' });
    expect(doc(target).images).toEqual({ [a.key]: entry(a) });
    // A second image replaces the first, whose entry goes.
    ok(target, set(layer, [image(b.key)], [b]));
    expect(doc(target).images).toEqual({ [b.key]: entry(b) });
  });

  it('takes several images, one that is held already, and an empty list', () => {
    const target = editorOf(build({ x: [image(a.key)], images: { [a.key]: entry(a) } }));
    ok(target, set('sr', [image(a.key), image(b.key)], [a, b, a]));
    expect(Object.keys(doc(target).images!).sort()).toEqual([a.key, b.key].sort());
    ok(target, set('sr', [fill(RED, { opacity: 0.5 })], []));
    expect(Object.keys(doc(target).images!)).toEqual([a.key]);
  });

  it('records no step for the same fills and images', () => {
    const target = editorOf(build());
    ok(target, set('sr', [image(a.key)], [a]));
    ok(target, set('sr', [image(a.key)], [a]));
    expect(depth(target)).toBe(1);
  });

  it("keeps no override and no image for the source node's own value", () => {
    const target = editorOf(build({ root: [image(a.key)], images: { [a.key]: entry(a) } }));
    ok(target, set('s', [fill(RED)]));
    ok(target, set('s', [image(a.key)], [a]));
    expect(overrides(target)).toBeUndefined();
    expect(doc(target).images).toEqual({ [a.key]: entry(a) });
  });

  it('restores a lost image as a step', () => {
    const target = editorOf(build({ i: { sr: { fills: [image(a.key)] } } }));
    expect(doc(target).images).toBeUndefined();
    ok(target, set('sr', [image(a.key)], [a]));
    expect(depth(target)).toBe(1);
    expect(doc(target).images).toEqual({ [a.key]: entry(a) });
  });

  it('refuses in the contract order, without a change', () => {
    const target = editorOf(build({ x: [image(a.key)], images: { [a.key]: entry(a) } }));
    const other = { ...b, key: a.key };
    const at = (index: number) => `/assets/${index}`;
    for (const assets of [null, 'x', { 0: a }]) {
      refused(target, set('sr', [image(a.key)], assets), 'editor.invalid-command', '/assets');
    }
    refused(target, { ...set('sr', []), assets: undefined }, 'editor.invalid-command', '/assets');
    refused(
      target,
      { ...set('sr', []), props: { opacity: 0.5 }, assets: [] },
      'editor.invalid-command',
      '/assets',
    );
    // The shape comes before the instance, and the model's checks before the images.
    refused(target, { ...set('sr', [], 1), id: 'x' }, 'editor.invalid-command', '/assets');
    refused(
      target,
      set('sr', [fill(RED, { opacity: 2 })], [{}]),
      'document.invalid-field',
      '/nodes/i/overrides/sr/fills/0/opacity',
    );
    // Entry by entry: invalid, held with other data, unnamed.
    const invalid = 'editor.image-invalid';
    refused(target, set('sr', [image(b.key)], [{ ...b, key: 'k' }]), invalid, at(0));
    refused(target, set('sr', [image(a.key)], [other]), invalid, at(0));
    refused(target, set('sr', [image(b.key)], [b, a, {}]), invalid, at(1));
    // Before the dangling check, which then sees the brought images.
    refused(target, set('sr', [image('0'.repeat(64))], [b]), invalid, at(0));
    refused(
      target,
      set('sr', [image(b.key), image('0'.repeat(64))], [b]),
      invalid,
      '/nodes/i/overrides/sr/fills/1/paint/image',
    );
  });

  it('refuses an image past the table limit', () => {
    const head = a.data.slice(0, 12);
    const size = Math.floor((32 * 1024 * 1024) / 3) * 4;
    const data = head + 'A'.repeat(size - head.length);
    const assets = Array.from({ length: 9 }, (_, index) => ({
      ...a,
      key: index.toString(16).padStart(64, '0'),
      data,
    }));
    const target = editorOf(build());
    const at = { x: 0, y: 0 };
    expect(target.execute({ type: 'insertImages', assets: assets.slice(0, 8), at }).ok).toBe(true);
    const command = set('sr', [image(assets[8]!.key)], [assets[8]]);
    refused(target, command, 'editor.image-too-large', '/images');
  }, 60_000);
});

describe('V68-A02 pasteStyle onto instances', () => {
  const held = { images: { [a.key]: entry(a) } };
  const transfer = (target: Editor, from: string, ...ids: string[]) => {
    ok(target, { type: 'copyStyle', id: from });
    ok(target, { type: 'pasteStyle', ids });
  };

  it('brings the fills and the image, also after the source layer is gone', () => {
    const target = editorOf(build({ x: [fill(RED), image(a.key)], ...held }));
    ok(target, { type: 'copyStyle', id: 'x' });
    ok(target, { type: 'deleteNodes', ids: ['x'] });
    expect(doc(target).images).toBeUndefined();
    const steps = depth(target);
    ok(target, { type: 'pasteStyle', ids: ['i', 'j'] });
    expect(depth(target)).toBe(steps + 1);
    for (const id of ['i', 'j']) {
      expect(overrides(target, id)).toEqual({ s: { fills: [fill(RED), image(a.key)] } });
    }
    expect(doc(target).images).toEqual({ [a.key]: entry(a) });
    ok(target, { type: 'undo' });
    expect(doc(target).images).toBeUndefined();
  });

  it('goes from an instance to an instance and to a rectangle', () => {
    const target = editorOf(build({ i: { s: { fills: [image(a.key)] } }, ...held }));
    transfer(target, 'i', 'j', 'x');
    expect(overrides(target, 'j')).toEqual({ s: { fills: [image(a.key)] } });
    expect(doc(target).nodes.x).toMatchObject({ fills: [image(a.key)] });
  });

  it("makes no override of the symbol's own image", () => {
    const target = editorOf(build({ x: [image(a.key)], ...held }));
    transfer(target, 'x', 'i', 's');
    expect(doc(target).nodes.s).toMatchObject({ fills: [image(a.key)] });
    expect(overrides(target)).toBeUndefined();
  });

  it('refuses a lost image when it changes the fills', () => {
    const target = editorOf(build({ i: { s: { fills: [image(a.key)] } } }));
    ok(target, { type: 'copyStyle', id: 'i' });
    refused(
      target,
      { type: 'pasteStyle', ids: ['j'] },
      'editor.image-invalid',
      '/nodes/j/overrides/s/fills/0/paint/image',
    );
    // Back onto itself nothing changes.
    ok(target, { type: 'pasteStyle', ids: ['i'] });
    expect(depth(target)).toBe(0);
  });

  it('restores a lost image as a step when the fills are the same', () => {
    const i = { s: { fills: [image(a.key)] } };
    const target = editorOf(build({ i, ...held }));
    ok(target, { type: 'copyStyle', id: 'i' });
    ok(target, { type: 'loadDocument', document: build({ i }) });
    expect(doc(target).images).toBeUndefined();
    const steps = depth(target);
    ok(target, { type: 'pasteStyle', ids: ['i'] });
    expect(depth(target)).toBe(steps + 1);
    expect(doc(target).images).toEqual({ [a.key]: entry(a) });
  });

  it.each(['i', 'sr'])('refuses an image whose key is held with other data (%s)', (id) => {
    const target = editorOf(build({ x: [image(a.key)], ...held }));
    ok(target, { type: 'copyStyle', id: 'x' });
    const document = build({ x: [image(a.key)], images: { [a.key]: entry(b) } });
    ok(target, { type: 'loadDocument', document });
    refused(target, { type: 'pasteStyle', ids: [id] }, 'editor.image-invalid', `/images/${a.key}`);
  });
});

describe('V68-A03 projection and export', () => {
  /** The ids of the held scene nodes that paint an image. */
  function attached(target: Editor) {
    const renderer = new RecordingRenderer('supported', { paints: 'image' } as never);
    target.attachRenderer(renderer);
    const scene = new Map<string, unknown>();
    let read = 0;
    return () => {
      for (; read < renderer.calls.length; read += 1) {
        const call = renderer.calls[read]!;
        if (call.method === 'setCamera') continue;
        expect(call.result.status).toBe('applied');
        if (call.method === 'replaceSnapshot') {
          scene.clear();
          for (const node of call.input.nodes) scene.set(node.id, node);
        } else {
          for (const id of call.input.removed) scene.delete(id);
          for (const node of [...call.input.inserted, ...call.input.updated]) {
            scene.set(node.id, node);
          }
        }
      }
      return [...scene]
        .filter(([, node]) => JSON.stringify(node).includes('"kind":"image"'))
        .map(([id]) => id)
        .sort();
    };
  }

  it.each(LAYERS)('draws the override of %s, and SVG export writes it', (layer) => {
    const target = editorOf(build());
    const drawn = attached(target);
    expect(drawn()).toEqual([]);
    ok(target, set(layer, [image(a.key)], [a]));
    const [id, ...rest] = drawn();
    expect(id).toContain('i');
    expect(rest).toEqual([]);
    expect(target.query({ type: 'exportSvg' })).toContain(a.data);
    ok(target, { type: 'resetInstanceOverrides', id: 'i' });
    expect(drawn()).toEqual([]);
    expect(target.query({ type: 'exportSvg' })).not.toContain(a.data);
  });

  it.each([...LAYERS, 'sgr'])('draws a restored image everywhere at once (%s)', (layer) => {
    const lost = { [layer]: { fills: [image(a.key)] } };
    const target = editorOf(build({ i: lost, j: lost }));
    const drawn = attached(target);
    // A change first, so that the restoring one is scoped.
    ok(target, { type: 'setNodeProps', id: 'x', props: { name: 'y' } });
    expect(drawn()).toEqual([]);
    ok(target, set(layer, [image(a.key)], [a]));
    const both = drawn();
    expect(both).toHaveLength(2);
    ok(target, { type: 'undo' });
    expect(drawn()).toEqual([]);
    ok(target, { type: 'redo' });
    expect(drawn()).toEqual(both);
    ok(target, { type: 'undo' });
    // The image comes back with any other layer too (V-56, section 4).
    ok(target, { type: 'insertImages', assets: [a], at: { x: 0, y: 200 } });
    expect(drawn()).toEqual(expect.arrayContaining(both));
    expect(drawn()).toHaveLength(3);
  });
});

describe('V68-A04 the panel', () => {
  const file = (asset: typeof a, name = 'a.png', type = 'image/png'): ImageFileLike => {
    const bytes = Uint8Array.from(Buffer.from(asset.data, 'base64'));
    return {
      name,
      type,
      size: bytes.length,
      arrayBuffer: () => Promise.resolve(bytes.slice().buffer),
    };
  };
  const shown = (fills: readonly Fill[], images = { [a.key]: entry(a) }) =>
    build({
      i: { sr: { fills } },
      ...(JSON.stringify(fills).includes(a.key) ? { images } : {}),
    });
  const run = (target: Editor) => (command: Command) => target.execute(command).ok;

  it('builds the image override from the shown fill', () => {
    const fillsOf = (document: DocumentV8, layer = 'sr') => {
      const command = imageOverrideCommand(document, 'i', layer, b);
      if (command?.type !== 'setInstanceOverride') return command;
      expect(command.assets).toEqual([b]);
      return command.props.fills;
    };
    const kept = { visible: false, opacity: 0.4, blendMode: 'multiply' } as const;
    expect(fillsOf(shown([fill(RED, kept)]))).toEqual([{ ...image(b.key), ...kept }]);
    expect(fillsOf(shown([image(a.key, { scaleMode: 'tile', scale: 3 })]))).toEqual([
      image(b.key, { scaleMode: 'tile' }),
    ]);
    expect(fillsOf(shown([]))).toEqual([image(b.key)]);
    expect(fillsOf(build(), 's')).toEqual([image(b.key)]);
    // Several fills, a layer without fills, a layer that is gone.
    expect(fillsOf(shown([fill(RED), fill(RED)]))).toBeNull();
    expect(fillsOf(build(), 'sg')).toBeNull();
    expect(fillsOf(build(), 'missing')).toBeNull();
    expect(fillsOf(build(), 'x')).toBeNull();
  });

  it('turns the scale controls into overrides', () => {
    const target = editorOf(shown([image(a.key)]));
    const edit = (props: object) => {
      const command = { type: 'setImagePaint', ids: ['sr'], ...props } as Command;
      ok(target, imagePaintOverrideCommand(doc(target), 'i', 'sr', command)!);
    };
    edit({ scaleMode: 'tile' });
    edit({ scale: 0.25 });
    expect(overrides(target)).toEqual({
      sr: { fills: [image(a.key, { scaleMode: 'tile', scale: 0.25 })] },
    });
    expect(depth(target)).toBe(2);
    const command = { type: 'setImagePaint', ids: ['sr'], scale: 2 } as Command;
    expect(imagePaintOverrideCommand(shown([fill(RED)]), 'i', 'sr', command)).toBeNull();
    expect(imagePaintOverrideCommand(doc(target), 'i', 'sr', { type: 'undo' })).toBeNull();
  });

  it('sets the chosen file in one step, and undo removes it', async () => {
    const target = editorOf(build());
    await chooseLayerImage(target, 'i', 'sr', run(target), () => Promise.resolve([file(a)]));
    expect(overrides(target)).toEqual({ sr: { fills: [image(a.key)] } });
    expect(doc(target).images).toEqual({ [a.key]: entry(a) });
    expect(depth(target)).toBe(1);
    ok(target, { type: 'undo' });
    expect(overrides(target)).toBeUndefined();
    expect(doc(target).images).toBeUndefined();
  });

  it('reads the fill after the file', async () => {
    for (const several of [false, true]) {
      const target = editorOf(build());
      const now = several
        ? [fill(RED), fill(RED, { opacity: 0.5 })]
        : [fill(RED, { opacity: 0.5 })];
      await chooseLayerImage(target, 'i', 'sr', run(target), () => {
        ok(target, set('sr', now));
        return Promise.resolve([file(a)]);
      });
      expect(overrides(target)).toEqual({
        sr: { fills: several ? now : [{ ...image(a.key), opacity: 0.5 }] },
      });
    }
  });

  it('writes nothing without a file, and raises the notice for an unsupported one', async () => {
    const target = editorOf(build());
    const notices: ImageNotice[] = [];
    subscribeImageNotices(target, (notice) => notices.push(notice));
    await chooseLayerImage(target, 'i', 'sr', run(target), () => Promise.resolve([]));
    expect(notices).toEqual([]);
    const text = {
      ...file(a, 'a.txt', 'text/plain'),
      arrayBuffer: () => Promise.resolve(Uint8Array.from([104, 105]).buffer),
    };
    await chooseLayerImage(target, 'i', 'sr', run(target), () => Promise.resolve([text]));
    expect(notices).toMatchObject([{ code: 'editor.image-unsupported-file', files: ['a.txt'] }]);
    expect(depth(target)).toBe(0);
  });

  const render = (document: DocumentV8, layer = 'sr') => {
    const target = editorOf(document);
    ok(target, { type: 'setSelection', ids: ['i'] });
    setInstanceFocus(target, 'i', layer);
    return renderToString(
      createElement(EditorProvider, { editor: target }, createElement(PropertySections)),
    );
  };
  const field = (html: string) =>
    /<input[^>]*aria-label="Layer fill colour"[^>]*>/u.exec(html)?.[0];
  const count = (html: string, text: string) => html.split(text).length - 1;

  it('shows one image choice, and the image controls for an image only', () => {
    for (const html of [render(build()), render(shown([])), render(build(), 's')]) {
      expect(count(html, 'Choose image…')).toBe(1);
      expect(field(html)).not.toContain('mixed');
      expect(html).not.toContain('Layer fill scale mode');
      expect(html).not.toContain('Remove fill');
    }
    const html = render(shown([image(a.key, { scaleMode: 'tile', scale: 0.5 })]));
    expect(count(html, 'Choose image…')).toBe(1);
    // V77-N1.
    expect(field(html)).toContain('placeholder="Image"');
    expect(field(html)).not.toContain('mixed');
    expect(html).toContain('data-testid="layer-fill-image-thumbnail"');
    expect(html).toContain('aria-label="Layer fill scale mode"');
    expect(html).toMatch(/aria-label="Layer fill tile scale"[^>]*value="50"/u);
    expect(html).toContain('Remove fill');
  });

  it('shows no thumbnail for a lost image', () => {
    const html = render(build({ i: { sr: { fills: [image(a.key)] } } }));
    expect(html).not.toContain('layer-fill-image-thumbnail');
    expect(count(html, 'Choose image…')).toBe(1);
    expect(html).toContain('aria-label="Layer fill scale mode"');
  });

  it('offers none for several fills or a layer without fills', () => {
    expect(render(shown([fill(RED), image(a.key)]))).not.toContain('Choose image…');
    expect(render(build(), 'sg')).not.toContain('Choose image…');
  });
});

describe('V68-A05 the unsupported notice reads the effective root fills', () => {
  const diagnosed = (document: DocumentV8) => {
    const target = editorOf(document, false);
    const seen: EditorEvent[] = [];
    target.subscribe((event) => seen.push(event));
    target.attachRenderer(new RecordingRenderer('supported', { paints: 'gradient' } as never));
    return seen.flatMap((event) =>
      event.type === 'diagnostic' && event.code === 'editor.renderer-unsupported'
        ? event.nodeIds
        : [],
    );
  };
  it('counts an image override and not a source image it replaces', () => {
    const images = { [a.key]: entry(a) };
    expect(diagnosed(build({ i: { s: { fills: [image(a.key)] } }, images }))).toEqual(['i']);
    expect(
      diagnosed(build({ root: [image(a.key)], i: { s: { fills: [fill(RED)] } }, images })),
    ).toEqual(['j', 's']);
  });
});
