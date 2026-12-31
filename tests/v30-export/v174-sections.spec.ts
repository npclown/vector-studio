import type { Command } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  BLACK,
  difference,
  HALF_AMBER,
  ok,
  openStudio,
  png,
  RED,
  SHADE,
  TEAL,
  WHITE,
  type Hook,
  type Rgb,
} from './support.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), criterion A07: the exported PNG of a
// page with sections, and of a section by itself, has the pixels of the same page with each section
// as the oracle's group, a frame without children and then the section's children. No command
// makes a section before U2, so the scene is drawn with frames and pasted with two of them turned
// into sections. Runs in playwright.v30-export.config.ts.

test.beforeEach(({ page }) => openStudio(page));

const line = (color: Rgb, width: number) => ({
  ...{ color, width, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
});
const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
type Shape = Readonly<{ frame: object; fill: Rgb | null; stroke?: object | null; parent?: string }>;
const shape = (page: Page, type: string, { stroke = null, ...held }: Shape) =>
  ok(page, { type, stroke, ...held } as unknown as Command);

const OUTER = { frame: at(100, 100, 300, 220), fill: HALF_AMBER, stroke: line(BLACK, 4) };
const INNER = { frame: at(240, 200, 120, 100), fill: WHITE, stroke: line(TEAL, 6) };

/** The layers of the two sections, in `outer` and `inner`, or on the page without them. */
async function layers(page: Page, outer?: string, inner?: string) {
  const up = outer === undefined ? {} : { parent: outer };
  const low = inner === undefined ? {} : { parent: inner };
  const card = await shape(page, 'createFrame', { frame: at(120, 120, 90, 90), fill: TEAL, ...up });
  await shape(page, 'createRectangle', { frame: at(180, 180, 80, 40), fill: RED, parent: card });
  // It hangs out of the box of the section.
  const dot = await shape(page, 'createEllipse', { frame: at(360, 120, 80, 60), fill: RED, ...up });
  await ok(page, { type: 'addEffect', ids: [dot], kind: 'dropShadow' });
  await ok(page, { type: 'setEffect', ids: [dot], index: 0, patch: { color: SHADE } });
  const leaf = await shape(page, 'createEllipse', {
    ...{ frame: at(220, 220, 60, 60), fill: HALF_AMBER, ...low },
  });
  return { card, dot, leaf };
}

const free = (page: Page) =>
  shape(page, 'createRectangle', { frame: at(60, 80, 80, 60), fill: TEAL });

/** The scene with sections: its frames copied, turned into sections in the text and pasted. */
async function sections(page: Page): Promise<string> {
  const outer = await shape(page, 'createFrame', OUTER);
  await layers(page, outer, await shape(page, 'createFrame', { ...INNER, parent: outer }));
  await ok(page, { type: 'copy', ids: [outer] });
  await ok(page, { type: 'deleteNodes', ids: [outer] });
  const text = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const copied = editor.query({ type: 'clipboard' })!;
    const cut = copied.indexOf('\n');
    const value = JSON.parse(copied.slice(cut)) as {
      nodes: Record<string, { type: string; children?: string[]; [key: string]: unknown }>;
    };
    const { nodes } = value;
    const root = Object.values(nodes).find(({ parent }) => parent === '')!;
    const [first] = root.children!;
    for (const node of [root, nodes[first!]!]) node.type = 'section';
    // The inner section lies above the frame and the ellipse, as in the other tree.
    root.children = [...root.children!.slice(1), first!];
    return `${copied.slice(0, cut)}\n${JSON.stringify(value)}`;
  });
  await ok(page, { type: 'setSelection', ids: [] });
  const id = await ok(page, { type: 'paste', text });
  const [to, types] = await page.evaluate((pasted) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { nodes } = editor.query({ type: 'document' });
    return [nodes[pasted]!.frame, Object.values(nodes).map(({ type }) => type)] as const;
  }, id);
  expect(types.filter((type) => type === 'section')).toHaveLength(2);
  const { x, y } = OUTER.frame;
  await ok(page, { type: 'nudgeNodes', ids: [id], dx: x - to.x, dy: y - to.y });
  return id;
}

/** The oracle: each section as a group of a frame without children and its children. */
async function groups(page: Page): Promise<string> {
  const outer = await shape(page, 'createFrame', OUTER);
  const { card, dot, leaf } = await layers(page);
  const inner = await shape(page, 'createFrame', INNER);
  await ok(page, { type: 'reorderNodes', ids: [leaf], op: 'front' });
  const low = await ok(page, { type: 'groupNodes', ids: [inner, leaf], kind: 'group' });
  return ok(page, { type: 'groupNodes', ids: [outer, card, dot, low], kind: 'group' });
}

for (const scale of [1, 2]) {
  test(`V174-A07 PNG of a page with sections and of a section, ${scale}x`, async ({ page }) => {
    await page.keyboard.press('Escape');
    const under = await free(page);
    const drawn = await sections(page);
    const whole = await png(page, null, scale, 'v174-page');
    const alone = await png(page, drawn, scale, 'v174-section');
    await ok(page, { type: 'deleteNodes', ids: [under, drawn] });
    await free(page);
    const group = await groups(page);
    expect(difference(whole, await png(page, null, scale, 'v174-page-oracle')).worst).toBe(0);
    expect(difference(alone, await png(page, group, scale, 'v174-oracle')).worst).toBe(0);
    // The page and the section are drawn, each in its own box.
    expect(whole.width).toBeGreaterThan(alone.width);
    expect(alone.data.some((value) => value > 0)).toBe(true);
  });
}
