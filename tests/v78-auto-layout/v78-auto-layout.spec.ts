import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-78 contract (docs/plans/viz-v78-auto-layout-options-contract.md), V78-A10, on the next-host
// studio page (`?test=1&layout=studio`): wrap from the panel, a narrower frame, the line gap, and
// a child dragged to another line, each undone. Runs in playwright.v78-auto-layout.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Box = Readonly<{ x: number; y: number; width: number; height: number }>;
type Layout = Readonly<{ direction: string; gap: number; wrap?: true; counterGap?: number }>;

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
  return errors;
}

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** The selection, and the selected frame's children, their boxes and its auto layout. */
async function read(page: Page, id?: string) {
  return page.evaluate((frameId) => {
    const snapshot = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    const { document } = snapshot;
    const node = (frameId === null ? undefined : document.nodes[frameId]) as
      (Record<string, unknown> & { children?: string[]; frame: Box }) | undefined;
    const children = node?.children ?? [];
    return {
      selection: [...snapshot.selection],
      type: node?.type as string | undefined,
      frame: node?.frame,
      autoLayout: (node?.autoLayout ?? null) as Layout | null,
      layoutSizing: (node?.layoutSizing ?? null) as Record<string, string> | null,
      children: [...children],
      boxes: children.map((child) => document.nodes[child]!.frame as Box),
    };
  }, id ?? null);
}

/** The client point of page point `p` on the studio canvas. */
async function client(page: Page, p: { x: number; y: number }) {
  return page.evaluate((point) => {
    const editor = (window as unknown as { __p5Host: Hook }).__p5Host.editor;
    const { position, zoom } = editor.getSnapshot().viewport;
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-testid="studio-canvas"] canvas',
    )!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + canvas.clientLeft + (point.x - position.x) * zoom,
      y: rect.top + canvas.clientTop + (point.y - position.y) * zoom,
    };
  }, p);
}

async function commitField(page: Page, label: string, value: string) {
  const field = page.getByLabel(label, { exact: true });
  await field.fill(value);
  await field.press('Enter');
  await expect(field).toHaveAttribute('aria-invalid', 'false');
}

async function undo(page: Page) {
  await page.locator('[data-testid="studio-canvas"] canvas').focus();
  await page.keyboard.press('ControlOrMeta+Z');
}

/** The column and row of each child in a grid of 40-unit squares with a gap of `x` and `y`. */
const cells = (boxes: readonly Box[], x: number, y: number) =>
  boxes.map((entry) => [entry.x / (40 + x), entry.y / (40 + y)]);

test('V78-A10 wrap: panel, a narrower frame, the line gap, a drag to another line and undo', async ({
  page,
}) => {
  const errors = await open(page);
  const ids: string[] = [];
  for (const x of [0, 50, 100, 150]) {
    const [id] = await ok(page, {
      type: 'createRectangle',
      frame: { x, y: 0, width: 40, height: 40 },
      fill: { r: 0.2, g: 0.4, b: 0.9, a: 1 },
      stroke: null,
    });
    ids.push(id!);
  }
  await ok(page, { type: 'setSelection', ids });
  await page.locator('[data-testid="studio-canvas"] canvas').focus();
  await page.keyboard.press('Shift+A');
  const frameId = (await read(page)).selection[0]!;
  const row = [0, 1, 2, 3].map((column) => [column, 0]);
  expect(cells((await read(page, frameId)).boxes, 10, 10)).toEqual(row);

  // Wrap on: the hugging frame keeps one line until its width is set.
  await expect(page.getByLabel('Line gap', { exact: true })).toHaveCount(0);
  await page.getByTestId('auto-layout-wrap').check();
  await expect(page.getByLabel('Line gap', { exact: true })).toHaveValue('10');
  expect(cells((await read(page, frameId)).boxes, 10, 10)).toEqual(row);
  await commitField(page, 'W', '100');
  const wrapped = await read(page, frameId);
  const grid = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ];
  expect(cells(wrapped.boxes, 10, 10)).toEqual(grid);
  expect(wrapped.frame).toMatchObject({ width: 100, height: 90 });

  // The line gap has its own value until the field is emptied.
  await commitField(page, 'Line gap', '30');
  const spaced = await read(page, frameId);
  expect(cells(spaced.boxes, 10, 30)).toEqual(grid);
  expect(spaced.frame!.height).toBe(110);
  await commitField(page, 'Line gap', '');
  await expect(page.getByLabel('Line gap', { exact: true })).toHaveValue('10');
  expect((await read(page, frameId)).autoLayout).not.toHaveProperty('counterGap');

  // The first child, dragged past the end of the second line, becomes the last one.
  await ok(page, { type: 'zoomTo', target: 'selection' });
  await ok(page, { type: 'setSelection', ids: [ids[0]!] });
  const from = await client(page, { x: 20, y: 20 });
  const to = await client(page, { x: 85, y: 75 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  const dropped = await read(page, frameId);
  expect(dropped.children).toEqual([ids[1], ids[2], ids[3], ids[0]]);
  expect(cells(dropped.boxes, 10, 10)).toEqual(grid);
  await undo(page);
  expect((await read(page, frameId)).children).toEqual(ids);

  // Line gap twice, the width, and wrap.
  for (let i = 0; i < 4; i += 1) await undo(page);
  const start = await read(page, frameId);
  expect(start.autoLayout).not.toHaveProperty('wrap');
  expect(cells(start.boxes, 10, 10)).toEqual(row);
  expect(errors).toEqual([]);
});

test('V78-A10 absolute: the Placement select, a drag, a resized frame and undo', async ({
  page,
}) => {
  const errors = await open(page);
  const ids: string[] = [];
  for (const x of [0, 50, 100]) {
    const [id] = await ok(page, {
      type: 'createRectangle',
      frame: { x, y: 0, width: 40, height: 40 },
      fill: { r: 0.2, g: 0.4, b: 0.9, a: 1 },
      stroke: null,
    });
    ids.push(id!);
  }
  await ok(page, { type: 'setSelection', ids });
  await page.locator('[data-testid="studio-canvas"] canvas').focus();
  await page.keyboard.press('Shift+A');
  const frameId = (await read(page)).selection[0]!;
  const badge = ids[2]!;

  // Absolute: the row closes over the badge, which stays where it is.
  await ok(page, { type: 'setSelection', ids: [badge] });
  const placement = page.getByLabel('Placement', { exact: true });
  await expect(placement).toHaveValue('auto');
  await expect(page.getByLabel('X', { exact: true })).toBeDisabled();
  await placement.selectOption('absolute');
  await expect(page.getByLabel('X', { exact: true })).toBeEnabled();
  const free = await read(page, frameId);
  expect(free.frame).toMatchObject({ width: 90, height: 40 });
  expect(free.boxes.map((entry) => entry.x)).toEqual([0, 50, 100]);

  // It follows the right edge once its constraint says so.
  await page.getByLabel('Horizontal constraint', { exact: true }).selectOption('end');

  // A frame clips its content, so the badge goes inside it, over the second child.
  await commitField(page, 'X', '45');
  expect((await read(page, frameId)).boxes[2]).toMatchObject({ x: 45, y: 0 });

  // A drag moves it freely: the row and the paint order stay.
  await ok(page, { type: 'zoomTo', target: 'fit' });
  await ok(page, { type: 'setSelection', ids: [badge] });
  const from = await client(page, { x: 65, y: 20 });
  const to = await client(page, { x: 25, y: 30 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  const dragged = await read(page, frameId);
  expect(dragged.children).toEqual(ids);
  expect(dragged.frame).toMatchObject({ width: 90, height: 40 });
  expect(dragged.boxes[2]!.x).toBeLessThan(20);
  expect(dragged.boxes[2]!.y).toBeGreaterThan(0);
  expect(dragged.boxes.slice(0, 2)).toEqual(free.boxes.slice(0, 2));

  await ok(page, { type: 'setSelection', ids: [frameId] });
  await commitField(page, 'W', '150');
  const wide = await read(page, frameId);
  expect(wide.boxes[2]!.x - dragged.boxes[2]!.x).toBeCloseTo(60, 6);
  expect(wide.boxes.slice(0, 2)).toEqual(dragged.boxes.slice(0, 2));

  // The width, the drag, X, the constraint and the placement.
  for (let i = 0; i < 5; i += 1) await undo(page);
  const start = await read(page, frameId);
  expect(start.frame).toMatchObject({ width: 140, height: 40 });
  expect(start.boxes.map((entry) => entry.x)).toEqual([0, 50, 100]);
  expect(errors).toEqual([]);
});

test('V78-A10 limits: filling children wrap at their minimum width, a held handle, undo', async ({
  page,
}) => {
  const errors = await open(page);
  const ids: string[] = [];
  for (const x of [0, 110, 220]) {
    const [id] = await ok(page, {
      type: 'createRectangle',
      frame: { x, y: 0, width: 100, height: 40 },
      fill: { r: 0.2, g: 0.4, b: 0.9, a: 1 },
      stroke: null,
    });
    ids.push(id!);
  }
  await ok(page, { type: 'setSelection', ids });
  await page.locator('[data-testid="studio-canvas"] canvas').focus();
  await page.keyboard.press('Shift+A');
  const frameId = (await read(page)).selection[0]!;
  await page.getByTestId('auto-layout-wrap').check();
  await commitField(page, 'W', '350');

  await ok(page, { type: 'setSelection', ids });
  await page.getByTestId('resizing-horizontal').selectOption('fill');
  await commitField(page, 'Min width', '100');
  const line = await read(page, frameId);
  expect(line.boxes.map((entry) => [entry.x, entry.y, entry.width])).toEqual([
    [0, 0, 110],
    [120, 0, 110],
    [240, 0, 110],
  ]);

  // The right edge, dragged in to 210: two children fit in a line, the third fills its own.
  await ok(page, { type: 'setSelection', ids: [frameId] });
  await commitField(page, 'Min width', '210');
  await ok(page, { type: 'zoomTo', target: 'selection' });
  const from = await client(page, { x: 350, y: 20 });
  const to = await client(page, { x: 120, y: 20 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, from.y, { steps: 8 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  const narrow = await read(page, frameId);
  expect(narrow.frame).toMatchObject({ x: 0, width: 210, height: 90 });
  expect(narrow.boxes.map((entry) => [entry.x, entry.y, entry.width])).toEqual([
    [0, 0, 100],
    [110, 0, 100],
    [0, 50, 210],
  ]);
  await expect(page.getByLabel('Min width', { exact: true })).toHaveValue('210');

  await undo(page);
  expect((await read(page, frameId)).boxes).toEqual(line.boxes);
  await undo(page);
  await expect(page.getByLabel('Min width', { exact: true })).toHaveValue('');
  // The children's minimum, their fill, the width and wrap.
  for (let i = 0; i < 4; i += 1) await undo(page);
  const start = await read(page, frameId);
  expect(start.autoLayout).not.toHaveProperty('wrap');
  expect(start.boxes.map((entry) => entry.width)).toEqual([100, 100, 100]);
  expect(errors).toEqual([]);
});
