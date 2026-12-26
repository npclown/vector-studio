import path from 'node:path';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { pixels } from '../v30-export/support.js';

// What the specs of V-129 share: documents built as text, the studio page and its pixels.

export type Hook = Readonly<{ editor: Editor }>;
export type Colour = Readonly<{ r: number; g: number; b: number; a: number }>;
export type Fields = Readonly<Record<string, unknown>>;
export const BLUE = { r: 0, g: 0, b: 1, a: 1 };
export const ORANGE = { r: 1, g: 0.5, b: 0, a: 1 };
export const WHITE = { r: 1, g: 1, b: 1, a: 1 };
/** Where the page's origin shows in the canvas, in px, at zoom 1. */
const ORIGIN = 40;
export const box = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});
export const paint = (colour: Colour) => ({
  fills: [{ paint: colour, visible: true, opacity: 1, blendMode: 'normal' }],
  stroke: null,
});

/** A document of one page, whose nodes `add` puts in; `top` are the page's children. */
export function documentOf(top: readonly string[]) {
  const nodes: Record<string, Fields> = {};
  const add = (id: string, parent: string, type: string, frame: Fields, more: Fields) => {
    nodes[id] = {
      id,
      name: id,
      parent,
      type,
      frame,
      rotation: 0,
      constraints: { horizontal: 'scale', vertical: 'scale' },
      opacity: 1,
      visible: true,
      effects: [],
      ...more,
    };
  };
  const pages = [{ id: 'page', name: 'Page 1', children: top }];
  return { add, document: { schemaVersion: 8, id: 'v129', pages, nodes } };
}

/** Writes a screenshot to the folder that V129_SHOTS names, one for each browser. */
export async function shoot(page: Page, name: string) {
  const folder = process.env.V129_SHOTS;
  if (folder === undefined) return;
  await page.screenshot({ path: path.join(folder, `${name}-${test.info().project.name}.png`) });
}

export async function ready(page: Page) {
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
}
export async function ok(page: Page, command: Command) {
  const code = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? '' : `${value.code} ${value.path ?? ''}`;
  }, JSON.stringify(command));
  expect(code, command.type).toBe('');
}
export const read = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const snapshot = editor.getSnapshot();
    const { nodes, id } = snapshot.document;
    return { id, nodes, selection: editor.query({ type: 'selection' }) };
  });
export const states = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const ids = Object.keys(editor.getSnapshot().document.nodes);
    return Object.fromEntries(
      ids.flatMap((id) => {
        const state = editor.booleanState(id);
        return state === undefined ? [] : [[id, state]];
      }),
    );
  });
export const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');

export type Spot = readonly [x: number, y: number, colour: Colour];
/** Waits until the canvas shows each colour at its page point. */
export async function shows(page: Page, spots: readonly Spot[]) {
  const worst = async () => {
    const at = (await canvas(page).boundingBox())!;
    const shot = await pixels(page, await page.screenshot({ scale: 'css' }));
    const differences = spots.flatMap(([x, y, { r, g, b }]) => {
      const from = (Math.round(at.y + ORIGIN + y) * shot.width + Math.round(at.x + ORIGIN + x)) * 4;
      return [r, g, b].map(
        (wanted, channel) => Math.abs(shot.data[from + channel]! - wanted) * 255,
      );
    });
    return Math.max(...differences);
  };
  await expect.poll(worst, { timeout: 45_000 }).toBeLessThanOrEqual(3);
}
export const home = (page: Page) =>
  ok(page, { type: 'setViewport', camera: { position: { x: -ORIGIN, y: -ORIGIN }, zoom: 1 } });
export async function open(page: Page, document: unknown) {
  await page.goto('/?test=1&layout=studio&persist=1');
  await ready(page);
  await ok(page, { type: 'loadDocument', document });
  await home(page);
}
export async function pointAt(page: Page, x: number, y: number) {
  const at = (await canvas(page).boundingBox())!;
  return [at.x + ORIGIN + x, at.y + ORIGIN + y] as const;
}
