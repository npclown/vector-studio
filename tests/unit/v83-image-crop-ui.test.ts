import { createCounterIdSource, createEditor, type Command } from '@vector-studio/editor-core';
import type { DocumentV8, ImagePaint } from '@vector-studio/model';
import { EditorProvider, PropertyPanel, setInstanceFocus } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SelectionOverlay } from '../../apps/next-host/src/overlay.js';
import { cropCursorAt, outlinePath } from '../../apps/next-host/src/v83-image-crop.js';
import { cropZoomCommand, offersCrop } from '../../packages/ui/src/appearance-model.js';
import { contextClickSelects } from '../../packages/ui/src/context-menu-model.js';
import {
  imageOverrideCommand,
  imagePaintOverrideCommand,
} from '../../packages/ui/src/variant-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';

// V-83 contract (docs/plans/viz-v83-image-crop-contract.md), section 6: the panel's controls
// (V83-A07) and what the host draws in crop mode.

type Target = ReturnType<typeof createEditor>;
const wide = makeAsset(1, 200, 100);
const doc = (target: Target): DocumentV8 => target.query({ type: 'document' });

function ok(target: Target, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const make = () =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout() });

/** A square with the wide picture at (x, 0). */
function picture(target: Target, x = 0): string {
  const [id] = ok(target, { type: 'createRectangle', frame: { x, y: 0, width: 100, height: 100 } });
  ok(target, { type: 'setImageFill', ids: [id!], asset: wide });
  return id!;
}

const html = (target: Target) =>
  renderToString(
    createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)),
  ).replaceAll('<!-- -->', '');
const zoomField = (markup: string, label = 'Image zoom') =>
  new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`, 'u').exec(markup)?.[0];
const button = (markup: string, id: string) =>
  new RegExp(`<button[^>]*data-testid="${id}"[^>]*>([^<]*)<`, 'u').exec(markup)?.[1];

describe('V83-A07 panel', () => {
  it('shows the zoom, the toggle and the reset for mode Fill only', () => {
    const target = make();
    const id = picture(target);
    ok(target, { type: 'setSelection', ids: [id] });
    expect(zoomField(html(target))).toContain('value="100"');
    expect(button(html(target), 'fill-image-crop')).toBe('Crop image');
    expect(button(html(target), 'fill-image-crop-reset')).toBeUndefined();
    ok(target, { type: 'enterImageCrop', id });
    expect(button(html(target), 'fill-image-crop')).toBe('Done');
    ok(target, { type: 'setImagePaint', ids: [id], crop: { zoom: 2.5 } });
    expect(zoomField(html(target))).toContain('value="250"');
    expect(button(html(target), 'fill-image-crop-reset')).toBe('Reset crop');
    ok(target, { type: 'setImagePaint', ids: [id], scaleMode: 'fit' });
    expect(html(target)).not.toMatch(/Image zoom|fill-image-crop/u);
  });

  it('shows a mixed zoom, and no toggle, for several layers', () => {
    const target = make();
    const ids = [picture(target), picture(target, 200)];
    ok(target, { type: 'setSelection', ids });
    expect(zoomField(html(target))).toContain('value="100"');
    ok(target, { type: 'setImagePaint', ids: [ids[0]!], crop: { x: 0.3 } });
    expect(zoomField(html(target))).toContain('value="100"');
    expect(button(html(target), 'fill-image-crop-reset')).toBe('Reset crop');
    ok(target, { type: 'setImagePaint', ids: [ids[0]!], crop: { zoom: 2 } });
    const markup = html(target);
    expect(zoomField(markup)).toContain('placeholder="mixed"');
    expect(button(markup, 'fill-image-crop')).toBeUndefined();
    expect(button(markup, 'fill-image-crop-reset')).toBe('Reset crop');
    const { undoDepth } = target.query({ type: 'history' });
    ok(target, cropZoomCommand(ids, '300')!);
    expect(target.query({ type: 'history' }).undoDepth).toBe(undoDepth + 1);
    expect(zoomField(html(target))).toContain('value="300"');
  });

  it('takes percentages from 100 to 10000', () => {
    expect(cropZoomCommand(['a'], '10000')).toEqual({
      type: 'setImagePaint',
      ids: ['a'],
      crop: { zoom: 100 },
    });
    for (const text of ['99', '10001', '', 'x']) expect(cropZoomCommand(['a'], text)).toBeNull();
  });

  it('offers the toggle exactly where the command is accepted', () => {
    const cases: ((target: Target, id: string) => void)[] = [
      () => undefined,
      (t, id) => ok(t, { type: 'setLayerState', ids: [id], locked: true }),
      (t, id) => ok(t, { type: 'setLayerState', ids: [id], visible: false }),
      (t, id) => ok(t, { type: 'setFill', ids: [id], index: 0, patch: { visible: false } }),
      (t, id) => {
        const [group] = ok(t, { type: 'groupNodes', ids: [id], kind: 'group' });
        ok(t, { type: 'setLayerState', ids: [group!], locked: true });
      },
      (t, id) => {
        const [group] = ok(t, { type: 'groupNodes', ids: [id], kind: 'group' });
        ok(t, { type: 'setLayerState', ids: [group!], visible: false });
      },
      (t, id) => ok(t, { type: 'setStyle', ids: [id], style: { fill: null } }),
      (t, id) =>
        ok(t, { type: 'setFrames', frames: [{ id, frame: { x: 0, y: 0, width: 0, height: 9 } }] }),
    ];
    const seen = cases.map((change) => {
      const target = make();
      const id = picture(target);
      change(target, id);
      const offered = offersCrop(doc(target), doc(target).nodes[id]!);
      expect(target.execute({ type: 'enterImageCrop', id }).ok).toBe(offered);
      return offered;
    });
    expect(seen).toEqual([true, ...Array<boolean>(7).fill(false)]);
  });

  it('writes the zoom and the reset of an instance layer as overrides', () => {
    const target = make();
    const id = picture(target);
    const [symbol] = ok(target, { type: 'createSymbol', ids: [id] });
    const [instance] = ok(target, {
      type: 'createInstance',
      symbol: symbol!,
      frame: { x: 300, y: 0, width: 100, height: 100 },
    });
    const layer = Object.values(doc(target).nodes).find((node) => node.type === 'rectangle')!.id;
    const edit = (command: Command) =>
      ok(target, imagePaintOverrideCommand(doc(target), instance!, layer, command)!);
    const shown = () => {
      const node = doc(target).nodes[instance!]!;
      if (node.type !== 'instance') throw new Error('no instance');
      return node.overrides?.[layer]?.fills?.[0]?.paint as ImagePaint | undefined;
    };
    edit({ type: 'setImagePaint', ids: [layer], crop: { x: 0.3 } });
    edit(cropZoomCommand([layer], '200')!);
    expect(shown()?.crop).toEqual({ x: 0.3, y: 0.5, zoom: 2 });
    edit({ type: 'setImagePaint', ids: [layer], scaleMode: 'fit' });
    expect(shown()?.crop).toEqual({ x: 0.3, y: 0.5, zoom: 2 });
    edit({ type: 'setImagePaint', ids: [layer], scaleMode: 'fill' });
    ok(target, { type: 'setSelection', ids: [instance!] });
    setInstanceFocus(target, instance!, layer);
    const markup = html(target);
    expect(zoomField(markup, 'Layer fill image zoom')).toContain('value="200"');
    expect(button(markup, 'layer-fill-image-crop')).toBeUndefined();
    expect(button(markup, 'layer-fill-image-crop-reset')).toBe('Reset crop');
    // Another picture starts centred, as with `setImageFill` (V83-E2).
    ok(target, imageOverrideCommand(doc(target), instance!, layer, makeAsset(2, 10, 10))!);
    expect(shown()).toMatchObject({ scaleMode: 'fill' });
    expect(shown()?.crop).toBeUndefined();
    ok(target, { type: 'undo' });
    expect(shown()?.crop).toBeDefined();
    edit({ type: 'setImagePaint', ids: [layer], crop: null });
    expect(shown()?.crop).toBeUndefined();
  });

  it('leaves the selection to crop mode on a right click', () => {
    const target = make();
    const id = picture(target);
    picture(target, 200);
    const at = { x: 250, y: 50 };
    ok(target, { type: 'enterImageCrop', id });
    expect(contextClickSelects(target.getSnapshot(), null, at)).toBe(false);
    ok(target, { type: 'exitImageCrop' });
    const handles = target.query({ type: 'handles' });
    expect(contextClickSelects(target.getSnapshot(), handles, at)).toBe(true);
  });
});

describe('V83-U1 overlay', () => {
  const cropping = () => {
    const target = make();
    const id = picture(target);
    ok(target, { type: 'enterImageCrop', id });
    return { id, target, overlay: target.query({ type: 'imageCropOverlay' })! };
  };

  it('draws the picture, its handles and the box in place of the selection', () => {
    const { target, overlay } = cropping();
    ok(target, { type: 'setViewport', camera: { position: { x: -100, y: 0 }, zoom: 2 } });
    const markup = renderToString(
      createElement(SelectionOverlay, {
        snapshot: target.getSnapshot(),
        handles: target.query({ type: 'handles' }),
        imageCrop: overlay,
        width: 600,
        height: 300,
      }),
    );
    // The picture spans (−50, 0) to (150, 100) on the page.
    expect(markup).toMatch(
      /data-testid="image-crop-outline" points="100,0 500,0 500,200 100,200"/u,
    );
    expect(markup).toMatch(/data-testid="image-crop-box" points="200,0 400,0 400,200 200,200"/u);
    expect(markup.match(/image-crop-handle/gu)).toHaveLength(4);
    expect(markup).not.toMatch(/data-testid="(selection|handle)/u);
  });

  it('writes the outline as path data', () => {
    const at = (x: number, y: number) => [x * 2, y * 2] as const;
    const p = (n: number) => ({ x: n, y: n });
    expect(
      outlinePath(
        { verbs: ['move', 'line', 'cubic', 'close'], points: [p(0), p(1), p(2), p(3), p(4)] },
        at,
      ),
    ).toBe('M0 0L2 2C4 4 6 6 8 8Z');
  });

  it('shows a resize cursor on the corners and a move cursor inside', () => {
    const { overlay } = cropping();
    const angle = (Math.atan2(1, 2) * 180) / Math.PI;
    expect(cropCursorAt(overlay, { x: 150, y: 100 }, 1)).toEqual({ kind: 'resize', angle });
    expect(cropCursorAt(overlay, { x: 155, y: 100 }, 1)?.kind).toBe('resize');
    expect(cropCursorAt(overlay, { x: 155, y: 100 }, 2)).toBeNull();
    expect(cropCursorAt(overlay, { x: -20, y: 50 }, 1)).toEqual({ kind: 'move', angle: 0 });
    expect(cropCursorAt(overlay, { x: 200, y: 50 }, 1)).toBeNull();
  });
});
