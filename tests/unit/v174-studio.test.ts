import path from 'node:path';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { EditorProvider } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type * as ArtboardModule from '../../apps/next-host/src/v25-artboards.js';
import { nodePageCorners } from '../../apps/next-host/src/m2-geometry.js';
import {
  backdropColor,
  readableTextStyle,
} from '../../apps/next-host/src/v25-text-colour-default.js';

// V-174 contract, V174-A17: the studio's names on the canvas, artboard list and automatic text
// colour with sections (V174-L1, L2, L4). The browser half is tests/v174-sections.

const root = path.resolve(import.meta.dirname, '../..');
const studio = (await import(
  path.join(root, 'apps/next-host/src/v25-artboards.tsx')
)) as typeof ArtboardModule;

const WHITE = { r: 1, g: 1, b: 1, a: 1 };
const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const solid = (paint: typeof WHITE) => [{ paint, opacity: 1, visible: true, blendMode: 'normal' }];
const box = (x: number, y: number, width: number, height: number) => ({
  frame: { x, y, width, height },
});

const studioEditor = () =>
  createEditor({
    document: {
      ...{ schemaVersion: 6, id: 'doc', nodes: {} },
      pages: [{ id: 'p1', name: 'Page 1', children: [] }],
    },
    ids: createCounterIdSource('n'),
  });
function run(target: Editor, command: unknown): string {
  const result = target.execute(command as Command);
  if (!result.ok) throw new Error(`${(command as Command).type}: ${result.code}`);
  return result.ids[0]!;
}
const documentOf = (target: Editor) => target.getSnapshot().document;
const pageOf = (target: Editor) => target.getSnapshot().activePage;
const areas = (target: Editor) => studio.canvasAreasOf(documentOf(target), pageOf(target));
const boards = (target: Editor) => studio.artboardsOf(documentOf(target), pageOf(target));

/** A frame on the page, and a section away from the origin with a frame and a nested section. */
function scene() {
  const target = studioEditor();
  const page = run(target, { type: 'createFrame', ...box(0, 0, 100, 80), name: 'Page' });
  const outer = run(target, { type: 'createSection', ...box(200, 50, 600, 400), name: 'Outer' });
  const home = run(target, {
    ...{ type: 'createFrame', ...box(210, 70, 100, 80), name: 'Home', parent: outer },
  });
  run(target, { type: 'createFrame', ...box(215, 75, 20, 20), name: 'Card', parent: home });
  const inner = run(target, {
    ...{ type: 'createSection', ...box(500, 150, 200, 200), name: 'Inner', parent: outer },
  });
  const cart = run(target, {
    ...{ type: 'createFrame', ...box(530, 190, 100, 80), name: 'Cart', parent: inner },
  });
  return { target, page, outer, home, inner, cart };
}

describe('V174-A17 names and artboards', () => {
  it('finds sections and the frames in them, front first, each in page space', () => {
    const { target, page, outer, home, inner, cart } = scene();
    expect(areas(target).map(({ id }) => id)).toEqual([outer, inner, cart, home, page]);
    expect(boards(target).map(({ id }) => id)).toEqual([cart, home, page]);
    for (const { id, frame } of areas(target)) {
      const [corner, , far] = nodePageCorners(documentOf(target), id)!;
      expect([frame.x, frame.y]).toEqual([corner.x, corner.y]);
      expect([frame.x + frame.width, frame.y + frame.height]).toEqual([far.x, far.y]);
    }
  });

  it('locks and hides what a section holds', () => {
    const { target, page, outer, home, inner, cart } = scene();
    run(target, { type: 'setLayerState', ids: [inner], locked: true });
    const locked = () =>
      areas(target)
        .filter((area) => area.locked)
        .map(({ id }) => id);
    expect(locked()).toEqual([inner, cart]);
    run(target, { type: 'setLayerState', ids: [outer], locked: true });
    expect(locked()).toEqual([outer, inner, cart, home]);

    const named = () =>
      areas(target)
        .filter((area) => area.unnamed !== true)
        .map(({ id }) => id);
    run(target, { type: 'setLayerState', ids: [inner], visible: false });
    expect(named()).toEqual([outer, home, page]);
    // A hidden frame keeps its name, in a section as on the page.
    run(target, { type: 'setLayerState', ids: [home, page], visible: false });
    expect(named()).toEqual([outer, home, page]);
    run(target, { type: 'setLayerState', ids: [outer], visible: false });
    expect(named()).toEqual([page]);
    expect(boards(target).map(({ id }) => id)).toEqual([cart, home, page]);
  });

  it('places a new artboard right of a section and level with the highest', () => {
    const { target, outer } = scene();
    const place = () => studio.newArtboardFrame(areas(target), 393, 852, null);
    expect(place()).toEqual({ x: 900, y: 0, width: 393, height: 852 });
    run(target, {
      type: 'setFrames',
      frames: [{ id: outer, frame: { x: 200, y: -30, width: 600, height: 400 }, rotation: 0 }],
    });
    expect(place()).toMatchObject({ x: 900, y: -30 });
    // A frame that hangs out of its section counts where it lies.
    run(target, { type: 'createFrame', ...box(700, 0, 400, 80), parent: outer });
    expect(place()).toMatchObject({ x: 1200, y: -30 });
  });

  it('writes a section name as an artboard name, without a row in the list', () => {
    const { target, outer, inner, cart } = scene();
    run(target, { type: 'setViewport', camera: { position: { x: 100, y: 50 }, zoom: 2 } });
    run(target, { type: 'setSelection', ids: [inner] });
    const html = (component: () => unknown) =>
      renderToString(
        createElement(
          EditorProvider,
          { editor: target },
          createElement(component as Parameters<typeof createElement>[0]),
        ),
      );
    const labels = html(studio.ArtboardLabels);
    expect(labels).toMatch(
      new RegExp(`data-testid="section-label-${outer}" aria-pressed="false"[^>]*left:200px;top:0`),
    );
    expect(labels).toMatch(
      new RegExp(
        `data-testid="section-label-${inner}" aria-pressed="true"[^>]*left:800px;top:200px`,
      ),
    );
    expect(labels).toMatch(
      new RegExp(`data-testid="artboard-label-${cart}"[^>]*left:860px;top:280px`),
    );
    const list = html(studio.ArtboardList);
    expect(list).toContain(`data-testid="artboard-${cart}"`);
    expect(list).not.toContain('Outer');
  });
});

describe('V174-A17 text colour', () => {
  const at = (target: Editor, x: number, y: number) =>
    backdropColor(documentOf(target), pageOf(target), { x, y });

  it('reads what a section holds, then its own fill, then what lies behind it', () => {
    const target = studioEditor();
    run(target, { type: 'createRectangle', ...box(0, 0, 400, 400), fill: { ...BLACK, r: 1 } });
    const white = run(target, {
      ...{ type: 'createSection', ...box(100, 100, 200, 200), fills: solid(WHITE) },
    });
    run(target, {
      ...{ type: 'createFrame', ...box(110, 110, 50, 50), parent: white, fill: BLACK },
    });
    // It hangs out of the section, which does not clip.
    run(target, {
      ...{ type: 'createRectangle', ...box(280, 100, 100, 20), parent: white },
      fill: { ...BLACK, b: 1 },
    });
    expect(at(target, 120, 120)).toEqual(BLACK);
    expect(at(target, 200, 250)).toEqual(WHITE);
    expect(at(target, 350, 110)).toEqual({ ...BLACK, b: 1 });
    expect(at(target, 50, 50)).toEqual({ ...BLACK, r: 1 });
    // The grey of a new section is too thin to count.
    run(target, {
      ...{ type: 'setNodeProps', id: white },
      props: { fills: solid({ r: 0.5, g: 0.5, b: 0.5, a: 0.16 }) },
    });
    expect(at(target, 200, 250)).toEqual({ ...BLACK, r: 1 });
  });

  it('gives a dark text on a white section over a dark canvas, and a frame its own', () => {
    const target = studioEditor();
    const style = { family: 'Arial', size: 16, color: WHITE };
    const read = (x: number, y: number) =>
      readableTextStyle(documentOf(target), pageOf(target), { x, y }, style);
    const white = run(target, {
      ...{ type: 'createSection', ...box(0, 0, 200, 200), fills: solid(WHITE) },
    });
    for (const [parent, x] of [
      [white, 100],
      [pageOf(target), 300],
    ] as const) {
      run(target, { type: 'createFrame', ...box(x, 0, 80, 80), parent, fill: BLACK });
    }
    expect(read(50, 50)?.color).toEqual(BLACK);
    expect(read(140, 40)).toBeNull();
    expect(read(340, 40)).toBeNull();
  });
});
