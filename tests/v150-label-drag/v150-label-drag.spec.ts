import type { Command } from '@vector-studio/editor-core';
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  BOX,
  drawn,
  field,
  ok,
  open,
  rectangle,
  RED,
  BLUE,
  snapshot,
  steps,
  text,
  type Hook,
} from '../v149-colour-picker/studio.js';

// V-150 contract (docs/plans/viz-v150-label-drag-contract.md), V150-A03 to A09: numbers changed in the
// studio by dragging the names of their fields. Runs in playwright.v150-label-drag.config.ts.

/** The visible name of the number field `label`, which is its handle. */
const nameOf = (within: Page | Locator, label: string) =>
  field(within, label).locator('xpath=ancestor::label[1]/*[1]');

/** The middle of the name of `label`, in view. */
async function point(page: Page, label: string): Promise<[number, number]> {
  const name = nameOf(page, label);
  await name.scrollIntoViewIfNeeded();
  const box = (await name.boundingBox())!;
  return [box.x + Math.min(box.width / 2, 20), box.y + box.height / 2];
}

/** Presses the name of `label` and moves `steps` pixels beyond the first three, without a release. */
async function hold(page: Page, label: string, pixels: number): Promise<[number, number]> {
  const [x, y] = await point(page, label);
  await page.mouse.move(x, y);
  await page.mouse.down();
  const way = pixels + Math.sign(pixels) * 3;
  await page.mouse.move(x + way / 2, y);
  await page.mouse.move(x + way, y);
  return [x + way, y];
}

const frame = (page: Page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))));

async function type(page: Page, label: string, value: string) {
  await field(page, label).fill(value);
  await page.keyboard.press('Enter');
}

const node = async (page: Page, id: string) =>
  (
    JSON.parse((await snapshot(page)).document) as {
      nodes: Record<string, Record<string, unknown>>;
    }
  ).nodes[id]! as {
    frame: { x: number; y: number; width: number; height: number };
    bindings?: unknown;
    opacity: number;
    cornerRadii: number[];
    runs: { size: number }[];
  };
const widthOf = async (page: Page, id: string) => (await node(page, id)).frame.width;

const history = (page: Page, command: 'undo' | 'redo') => ok(page, { type: command });

const GRADIENT = {
  kind: 'linear',
  stops: [
    { offset: 0.1, color: { ...RED, a: 0.5 } },
    { offset: 0.9, color: { ...RED, a: 0.5 } },
  ],
  transform: [1, 0, 0, 1, 0, 0],
  spread: 'pad',
} as const;
const GRID = { visible: true, color: { ...RED, a: 0.5 } } as const;
const BAND = { ...GRID, count: 3, gutter: 4, offset: 2, size: 10 } as const;

const rect = (page: Page, parent?: string) =>
  ok(page, { type: 'createRectangle', frame: BOX, ...(parent === undefined ? {} : { parent }) });

/** Shows the first layer inside the component of the instance `ids` in "Layer overrides". */
async function focusLayer(page: Page, ids: readonly string[]) {
  await ok(page, { type: 'setSelection', ids });
  // The first row is the component itself.
  await page.locator('button[data-testid^="instance-layer-"]').nth(1).click();
  await expect(page.getByTestId('layer-controls')).toBeVisible();
}

async function withImage(page: Page) {
  const ids = await rect(page);
  await ok(page, { type: 'setSelection', ids });
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const chooser = page.waitForEvent('filechooser');
  await page.getByLabel('Fill type', { exact: true }).selectOption('image');
  await (await chooser).setFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
  await expect(field(page, 'Image exposure')).toBeVisible();
  return ids;
}

/** Layers and panels that open every section with number fields; the result is selected. */
const SETUPS: Readonly<Record<string, (page: Page) => Promise<readonly string[]>>> = {
  canvas: () => Promise.resolve([]),
  styles: async (page) => {
    await ok(page, { type: 'createVariable', name: 'n', kind: 'number', value: 4 });
    const style = { family: 'Arial', size: 20, letterSpacing: 0, lineHeight: 1.2 };
    await ok(page, { type: 'createTextStyle', name: 'T', style });
    const effect = {
      kind: 'dropShadow',
      color: { ...RED, a: 0.5 },
      offsetX: 1,
      offsetY: 2,
      radius: 3,
      visible: true,
    } as const;
    await ok(page, { type: 'createEffectStyle', name: 'E', effects: [effect] });
    const grids = [{ ...BAND, type: 'columns', align: 'start' }] as const;
    await ok(page, { type: 'createGridStyle', name: 'G', grids });
    for (const button of await page.getByRole('button', { name: /^Edit .*style 1$/u }).all()) {
      await button.click();
    }
    return [];
  },
  rectangle: async (page) => {
    const ids = await rect(page);
    const stroke = { width: 2, dash: { pattern: [4, 2], phase: 1 } };
    const fill = { ...RED, a: 0.5 };
    await ok(page, { type: 'setStyle', ids, style: { stroke, fill, opacity: 0.5 } });
    await ok(page, { type: 'addFill', ids });
    await ok(page, { type: 'setFill', ids, index: 0, patch: { opacity: 0.5 } });
    await ok(page, { type: 'addEffect', ids, kind: 'dropShadow' });
    await ok(page, { type: 'addStroke', ids });
    return ids;
  },
  gradients: async (page) => {
    const ids = await rect(page);
    await ok(page, {
      type: 'setStyle',
      ids,
      style: { fill: GRADIENT, stroke: { color: GRADIENT } },
    });
    return ids;
  },
  text: async (page) => {
    const id = await text(page);
    await ok(page, { type: 'setTextProps', id, truncate: true, maxLines: 3 });
    return [id];
  },
  'text gradient': (page) =>
    ok(page, {
      type: 'createText',
      frame: BOX,
      runs: [{ family: 'Arial', size: 16, color: GRADIENT, text: 'abcdef' }],
    }),
  layout: async (page) => {
    const [id] = await ok(page, { type: 'createFrame', frame: { ...BOX, width: 200 } });
    await rect(page, id);
    await ok(page, { type: 'addAutoLayout', ids: [id!] });
    const autoLayout = {
      direction: 'horizontal',
      wrap: true,
      gap: 5,
      counterGap: 5,
      padding: [5, 6, 7, 8],
    } as const;
    const layoutLimits = { minWidth: 10, maxWidth: 900, minHeight: 10, maxHeight: 900 };
    await ok(page, {
      type: 'setLayout',
      ids: [id!],
      autoLayout,
      layoutLimits,
    } as unknown as Command);
    const layoutGrids = [
      { ...GRID, type: 'grid', size: 8 },
      { ...BAND, type: 'columns', align: 'start' },
    ] as const;
    await ok(page, { type: 'setNodeProps', id: id!, props: { layoutGrids } });
    return [id!];
  },
  arc: (page) => ok(page, { type: 'createEllipse', frame: BOX }),
  polygon: (page) =>
    ok(page, { type: 'createShape', frame: BOX, shape: { kind: 'polygon', sides: 5 } }),
  several: async (page) => {
    const [a] = await rect(page);
    const [b] = await ok(page, { type: 'createRectangle', frame: { ...BOX, x: 300, width: 60 } });
    return [a!, b!];
  },
  image: withImage,
  tile: async (page) => {
    const ids = await withImage(page);
    await page.getByLabel('Fill scale mode', { exact: true }).selectOption('tile');
    await expect(field(page, 'Tile scale')).toBeVisible();
    return ids;
  },
  'instance layer': async (page) => {
    const [box] = await rect(page);
    await ok(page, { type: 'addEffect', ids: [box!], kind: 'dropShadow' });
    const [symbol] = await ok(page, { type: 'createSymbol', ids: [box!] });
    const ids = await ok(page, { type: 'createInstance', symbol: symbol! });
    await focusLayer(page, ids);
    return ids;
  },
  'instance text layer': async (page) => {
    const [symbol] = await ok(page, { type: 'createSymbol', ids: [await text(page)] });
    const ids = await ok(page, { type: 'createInstance', symbol: symbol! });
    await focusLayer(page, ids);
    return ids;
  },
};

const NAMES = JSON.parse(readFileSync('tests/fixtures/v150-names.json', 'utf8')) as Record<
  string,
  Record<'handles' | 'without', Record<string, string>>
>;

/** The names that take 4 pixels to a step. */
const SLOW = /max lines|^sides$| count$/iu;

for (const [setup, build] of Object.entries(SETUPS)) {
  test(`V150-A03 and A04 every name: ${setup}`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = await open(page);
    await ok(page, { type: 'setSelection', ids: await build(page) });
    await frame(page);
    const labels = await page.locator('input[data-number]').evaluateAll((inputs) =>
      inputs.map((input) => {
        const label = input.closest('label');
        const name = label?.querySelector<HTMLElement>('[aria-hidden="true"]:first-child');
        const { value, disabled } = input as HTMLInputElement;
        return {
          label: input.getAttribute('aria-label')!,
          rule: (input as HTMLElement).dataset.number!,
          value,
          disabled,
          text: name?.textContent ?? '',
          drags: name != null && getComputedStyle(name).cursor === 'ew-resize',
        };
      }),
    );
    // The fixed list: each handle's field and the text of the handle ('' is a corner mark).
    expect(
      Object.fromEntries(
        labels.flatMap(({ label, text, drags }) => (drags ? [[label, text]] : [])),
      ),
    ).toEqual(NAMES[setup]!.handles);
    // D1: the number fields without a handle, and why.
    const reason = (value: string, disabled: boolean) =>
      disabled ? 'disabled' : value === '' ? 'empty' : 'no visible name';
    expect(
      Object.fromEntries(
        labels.flatMap(({ label, value, disabled, drags }) =>
          drags ? [] : [[label, reason(value, disabled)]],
        ),
      ),
    ).toEqual(NAMES[setup]!.without);
    for (const { label, rule, value, drags } of labels) {
      if (!drags) continue;
      const [, step, , high] = rule.split(' ');
      const sign = Number(value) >= Number(high) ? -1 : 1;
      const pixels = sign * (SLOW.test(label) ? 8 : 2);
      const wanted = String(Number((Number(value) + sign * 2 * Number(step)).toPrecision(12)));
      const before = await snapshot(page);
      await hold(page, label, pixels);
      await frame(page);
      const live = await snapshot(page);
      expect(live.document, `${label} during the drag`).not.toBe(before.document);
      expect(live.steps, label).toBe(before.steps);
      await page.mouse.up();
      const after = await snapshot(page);
      expect(after.steps, label).toBe(before.steps + 1);
      const shown = await field(page, label).inputValue();
      await expect(field(page, label), label).toHaveAttribute('aria-invalid', 'false');
      await history(page, 'undo');
      expect((await snapshot(page)).document, `${label} undone`).toBe(before.document);
      await type(page, label, wanted);
      expect((await snapshot(page)).document, `${label} typed`).toBe(after.document);
      await expect(field(page, label), label).toHaveValue(shown);
      await history(page, 'undo');
    }
    expect(errors).toEqual([]);
  });
}

test('V150-A03 disabled, mixed and empty fields and the picker have no handle', async ({
  page,
}) => {
  await open(page);
  const [a] = await rect(page);
  const b = await rectangle(page, BLUE);
  await ok(page, { type: 'setStyle', ids: [a!], style: { cornerRadii: [4, 4, 4, 4] } });
  await ok(page, { type: 'setSelection', ids: [a!, b] });
  const cursor = (label: string) =>
    nameOf(page, label).evaluate((name) => getComputedStyle(name).cursor);
  await expect(field(page, 'Corner radius top left')).toHaveValue('');
  expect(await cursor('Corner radius top left')).not.toBe('ew-resize');
  expect(await cursor('W')).toBe('ew-resize');
  const before = await snapshot(page);
  await hold(page, 'Corner radius top left', 20);
  await page.mouse.up();
  expect((await snapshot(page)).document).toBe(before.document);
  // A field that becomes mixed or gets one value again follows.
  await ok(page, { type: 'setStyle', ids: [b], style: { cornerRadii: [4, 4, 4, 4] } });
  await expect.poll(() => cursor('Corner radius top left')).toBe('ew-resize');

  await ok(page, { type: 'setSelection', ids: [b] });
  await page.getByTestId('fill-colour-picker').click();
  const dialog = page.getByTestId('fill-colour-picker-dialog');
  await page.getByLabel('Colour model').selectOption('rgb');
  const cursors = await dialog
    .locator('label > :first-child')
    .evaluateAll((names) => names.map((name) => getComputedStyle(name).cursor));
  expect(cursors.length).toBeGreaterThan(2);
  expect(cursors).not.toContain('ew-resize');

  await page.goto('/?test=1&bench=1');
  await page.waitForFunction(() => (window as { __p5Host?: Hook }).__p5Host !== undefined);
  await rectangle(page);
  await expect(page.locator('aside input[aria-label="Fill colour"]')).toHaveCount(1);
  const plain = await page
    .locator('aside [aria-hidden="true"]')
    .evaluateAll((names) => names.map((name) => getComputedStyle(name).cursor));
  expect(plain).not.toContain('ew-resize');
});

test('V150-A04 a flick within one frame, and a row that is drawn anew', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const [x, y] = await point(page, 'W');
  await page.mouse.move(x, y);
  // Press, moves and release in one task, so no frame comes between.
  await nameOf(page, 'W').evaluate(
    (name, [from, top]) => {
      const send = (target: EventTarget, kind: string, clientX: number, buttons: number) =>
        target.dispatchEvent(
          new PointerEvent(kind, {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            pointerType: 'mouse',
            clientX,
            clientY: top,
            buttons,
          }),
        );
      send(name, 'pointerdown', from, 1);
      send(name, 'pointermove', from + 10, 1);
      send(document.body, 'pointermove', from + 20, 1);
      send(document.body, 'pointerup', from + 33, 0);
    },
    [x, y] as const,
  );
  expect(await widthOf(page, id)).toBe(BOX.width + 30);

  const other = await rectangle(page, BLUE);
  await ok(page, { type: 'setSelection', ids: [id, other] });
  const before = await snapshot(page);
  await hold(page, 'Fill alpha', -20);
  await expect(field(page, 'Fill alpha')).toHaveValue('80');
  await page.mouse.move(x - 100, y);
  await frame(page);
  await page.mouse.move(...(await point(page, 'Fill alpha')));
  await page.mouse.up();
  const [one, two] = [await node(page, id), await node(page, other)] as unknown as {
    fills: { paint: { a: number } }[];
  }[];
  expect(one!.fills[0]!.paint.a).toBe(1);
  expect(two!.fills[0]!.paint.a).toBe(1);
  // Back at the start, nothing is recorded, and the two colours are what they were.
  expect((await snapshot(page)).document).toBe(before.document);
  await hold(page, 'Fill alpha', -20);
  await frame(page);
  await page.mouse.up();
  expect((await snapshot(page)).steps).toBe(before.steps + 1);
  await expect(field(page, 'Fill alpha')).toHaveValue('80');
});

test('V150-A05 the canvas follows; several layers, a row and a group', async ({ page }) => {
  await open(page);
  const a = await rectangle(page);
  await drawn(page, [255, 0, 0]);
  await ok(page, { type: 'setStyle', ids: [a], style: { fill: { r: 0, g: 0, b: 1, a: 1 } } });
  await drawn(page, [0, 0, 255]);
  await ok(page, { type: 'setStyle', ids: [a], style: { fill: RED } });
  await ok(page, {
    type: 'setFrames',
    frames: [{ id: a, frame: { ...BOX, x: BOX.x + 100 } }],
  });
  // The place that `drawn` looks at is empty until the drag brings the layer there.
  await hold(page, 'X', -100);
  await drawn(page, [255, 0, 0]);
  expect((await node(page, a)).frame.x).toBe(BOX.x);
  await page.mouse.up();

  const [b] = await ok(page, { type: 'createRectangle', frame: { ...BOX, x: 200, width: 60 } });
  await ok(page, { type: 'setSelection', ids: [a, b!] });
  const frames = async () => [(await node(page, a)).frame, (await node(page, b!)).frame];
  const start = await frames();
  await hold(page, 'X', 20);
  await frame(page);
  expect((await frames()).map(({ x }, i) => x - start[i]!.x)).toEqual([20, 20]);
  await page.mouse.up();
  await hold(page, 'W', 22);
  await frame(page);
  const [wide, narrow] = await frames();
  expect(wide!.width / narrow!.width).toBeCloseTo(2, 6);
  expect(wide!.width).toBeGreaterThan(BOX.width);
  await page.mouse.up();

  // A group's box is right after the release.
  const [group] = await ok(page, { type: 'groupNodes', ids: [a, b!], kind: 'group' });
  await ok(page, { type: 'setSelection', ids: [a] });
  const box = (await node(page, group!)).frame;
  await hold(page, 'X', -30);
  await page.mouse.up();
  expect((await node(page, group!)).frame.width).toBeCloseTo(box.width + 30, 6);

  // The neighbours of a layer in a row make room during the drag.
  const [row] = await ok(page, {
    type: 'createFrame',
    frame: { x: 0, y: 300, width: 400, height: 90 },
  });
  const [first] = await rect(page, row);
  const [second] = await ok(page, {
    type: 'createRectangle',
    frame: { ...BOX, x: 200 },
    parent: row!,
  });
  await ok(page, { type: 'addAutoLayout', ids: [row!] });
  await ok(page, { type: 'setSelection', ids: [first!] });
  const at = (await node(page, second!)).frame.x;
  await hold(page, 'W', 25);
  await frame(page);
  expect((await node(page, second!)).frame.x).toBe(at + 25);
  await page.mouse.up();
  expect((await node(page, second!)).frame.x).toBe(at + 25);
});

test('V150-A06 a click, other buttons, and a typed text', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const before = await snapshot(page);
  const [x, y] = await point(page, 'W');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 3, y);
  await page.mouse.up();
  await expect(field(page, 'W')).toBeFocused();
  expect((await snapshot(page)).document).toBe(before.document);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 4, y);
  await page.mouse.up();
  expect(await widthOf(page, id)).toBe(BOX.width + 1);
  await expect(field(page, 'W')).not.toBeFocused();
  await history(page, 'undo');

  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x + 40, y);
  await page.mouse.up({ button: 'right' });
  await page.keyboard.down('Control');
  await hold(page, 'W', 40);
  await page.mouse.up();
  await page.keyboard.up('Control');
  const swipe = (pointerType: string) =>
    nameOf(page, 'W').evaluate(
      (name, [clientX, type]) => {
        const send = (kind: string, at: number) =>
          name.dispatchEvent(
            new PointerEvent(kind, {
              bubbles: true,
              pointerId: 7,
              pointerType: type,
              clientX: at,
              buttons: 1,
            }),
          );
        send('pointerdown', clientX);
        send('pointermove', clientX + 40);
        send('pointerup', clientX + 40);
      },
      [x, pointerType] as const,
    );
  await swipe('touch');
  expect((await snapshot(page)).document).toBe(before.document);

  // A pen drags as the mouse does.
  await swipe('pen');
  expect(await widthOf(page, id)).toBe(BOX.width + 37);
  await history(page, 'undo');

  // A text typed in the same field and in another one.
  await field(page, 'W').fill('200');
  await hold(page, 'W', 10);
  await page.mouse.up();
  expect(await widthOf(page, id)).toBe(210);
  expect(await steps(page)).toBe(before.steps + 2);
  await field(page, 'H').fill('50');
  await hold(page, 'W', 10);
  await page.mouse.up();
  expect((await node(page, id)).frame).toMatchObject({ width: 220, height: 50 });
  expect(await steps(page)).toBe(before.steps + 4);

  // A refused text gives way.
  await field(page, 'W').fill('abc');
  await hold(page, 'W', 10);
  await expect(field(page, 'W')).toHaveValue('230');
  await page.keyboard.press('Escape');
  await expect(field(page, 'W')).toHaveValue('220');
  await expect(field(page, 'W')).toHaveAttribute('aria-invalid', 'false');
  await page.mouse.up();
  expect(await steps(page)).toBe(before.steps + 4);

  // X of two layers goes on from the typed value.
  const [b] = await ok(page, { type: 'createRectangle', frame: { ...BOX, x: 300 } });
  await ok(page, { type: 'setSelection', ids: [id, b!] });
  await field(page, 'X').fill('90');
  await hold(page, 'X', 10);
  await page.mouse.up();
  expect((await node(page, id)).frame.x).toBe(100);
  expect((await node(page, b!)).frame.x).toBe(360);
});

test('V150-A06 text edit mode keeps its selection', async ({ page }) => {
  await open(page);
  const id = await text(page);
  await ok(page, { type: 'setSelection', ids: [id] });
  await page.locator('canvas[data-text-edit-focus]').focus();
  await ok(page, { type: 'enterTextEdit', id, anchor: 1, focus: 4 });
  const editing = { anchor: 1, focus: 4 };
  await field(page, 'Font size').fill('30');
  const before = await snapshot(page);
  await hold(page, 'Font size', 5);
  await page.mouse.up();
  const after = await snapshot(page);
  expect(after.steps).toBe(before.steps + 2);
  expect(after.textEdit).toEqual(editing);
  expect((await node(page, id)).runs.map(({ size }) => size)).toEqual([16, 35, 16]);

  await hold(page, 'W', 12);
  // A key during the drag goes nowhere, in text edit mode too.
  await page.keyboard.press('q');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Delete');
  await page.mouse.up();
  const last = await snapshot(page);
  expect(last.textEdit).toEqual(editing);
  expect(last.steps).toBe(after.steps + 1);
  expect(await widthOf(page, id)).toBeCloseTo(
    (JSON.parse(after.document) as { nodes: Record<string, { frame: { width: number } }> }).nodes[
      id
    ]!.frame.width + 12,
    1,
  );
});

test('V150-A07 ends without a step', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const before = await snapshot(page);

  await hold(page, 'W', 30);
  await expect(field(page, 'W')).toHaveValue(String(BOX.width + 30));
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  expect(await widthOf(page, id)).toBe(BOX.width + 30);
  await page.keyboard.press('Escape');
  expect(await snapshot(page)).toEqual(before);
  await page.mouse.move(700, 300);
  await page.mouse.up();
  expect(await snapshot(page)).toEqual(before);

  await hold(page, 'W', 30);
  await frame(page);
  await page.evaluate(() => {
    window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));
  });
  expect(await snapshot(page)).toEqual(before);
  await page.mouse.up();
  expect(await snapshot(page)).toEqual(before);

  // Another command, one of the same panel, an undo and a page switch keep their own result.
  const commands: readonly Command[] = [
    { type: 'setNodeProps', id, props: { name: 'Other' } },
    { type: 'setStyle', ids: [id], style: { opacity: 0.5 } },
    { type: 'undo' },
  ];
  for (const command of commands) {
    await hold(page, 'W', 30);
    await frame(page);
    await ok(page, command);
    const kept = await snapshot(page);
    expect(await widthOf(page, id), command.type).toBe(BOX.width);
    await page.mouse.move(900, 300);
    await page.mouse.up();
    expect(await snapshot(page), command.type).toEqual(kept);
  }
  await hold(page, 'W', 30);
  await frame(page);
  await page
    .getByLabel('Visible', { exact: true })
    .evaluate((box: HTMLInputElement) => box.click());
  expect(await widthOf(page, id)).toBe(BOX.width);
  expect(await node(page, id)).toMatchObject({ visible: false });
  await page.mouse.up();
  expect(await node(page, id)).toMatchObject({ visible: false, frame: { width: BOX.width } });

  const [other] = await ok(page, { type: 'addPage' });
  await ok(page, { type: 'setSelection', ids: [id] });
  await hold(page, 'W', 30);
  await frame(page);
  const { steps: count } = await snapshot(page);
  await ok(page, { type: 'setActivePage', id: other! });
  await page.mouse.up();
  expect(await widthOf(page, id)).toBe(BOX.width);
  expect(await steps(page)).toBe(count);
});

test('V150-A07 a release that the page never saw counts', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const [x, y] = await hold(page, 'W', 30);
  await frame(page);
  await page.evaluate(
    ([clientX, clientY]) => {
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          pointerId: 1,
          pointerType: 'mouse',
          clientX: clientX + 5,
          clientY,
          buttons: 0,
        }),
      );
    },
    [x, y] as const,
  );
  expect(await widthOf(page, id)).toBe(BOX.width + 35);
  await page.mouse.move(900, 300);
  await page.mouse.up();
  expect(await widthOf(page, id)).toBe(BOX.width + 35);
});

test('V150-A07 an autosave in a held drag stores the document from before it', async ({ page }) => {
  await open(page, '?test=1&layout=studio&persist=1');
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', /empty|saved/u, {
    timeout: 30_000,
  });
  const id = await rectangle(page);
  const stored = () =>
    page.evaluate(async (layer) => {
      const done = <T>(request: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error ?? new Error('IndexedDB'));
        });
      const texts: string[] = [];
      for (const { name } of await indexedDB.databases()) {
        const db = await done(indexedDB.open(name!));
        for (const store of db.objectStoreNames) {
          const values: unknown[] = await done(
            db.transaction(store, 'readonly').objectStore(store).getAll(),
          );
          texts.push(
            ...values.map((value) => (typeof value === 'string' ? value : JSON.stringify(value))),
          );
        }
        db.close();
      }
      return texts.filter((value) => value.includes(layer)).join('\n');
    }, id);
  await ok(page, { type: 'setNodeProps', id, props: { name: 'Before the drag' } });
  await hold(page, 'W', 117);
  await expect(field(page, 'W')).toHaveValue('237');
  await expect.poll(stored, { timeout: 15_000 }).toContain('Before the drag');
  expect(await stored()).not.toContain('237');
  await page.mouse.up();
  expect(await widthOf(page, id)).toBe(237);
  await expect.poll(stored, { timeout: 15_000 }).toContain('237');
});

test('V150-A08 bound values and an unused style', async ({ page }) => {
  await open(page);
  const [variable] = await ok(page, {
    type: 'createVariable',
    name: 'n',
    kind: 'number',
    value: 6,
  });
  const bind = (ids: readonly string[], key: string) =>
    ok(page, { type: 'bindProperty', ids, key, ref: { variable } } as unknown as Command);
  const ends = async (id: string, label: string) => {
    await ok(page, { type: 'setSelection', ids: [id] });
    const before = await snapshot(page);
    expect((await node(page, id)).bindings, label).toBeDefined();
    const bound = (await node(page, id)).bindings;
    await hold(page, label, 5);
    await frame(page);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await snapshot(page), label).toEqual(before);
    const [x, y] = await hold(page, label, 5);
    await frame(page);
    await page.mouse.move(x - 5, y);
    await page.mouse.up();
    expect(await snapshot(page), label).toEqual(before);
    await hold(page, label, 5);
    await page.mouse.up();
    expect((await node(page, id)).bindings, label).not.toEqual(bound);
    expect(await steps(page), label).toBe(before.steps + 1);
    await history(page, 'undo');
    expect((await snapshot(page)).document, label).toBe(before.document);
  };
  const id = await rectangle(page);
  await ok(page, { type: 'setStyle', ids: [id], style: { stroke: { width: 2 } } });
  await bind([id], 'strokeWidth');
  await ends(id, 'Stroke width');
  const other = await rectangle(page);
  await bind([other], 'cornerRadius');
  await ends(other, 'Corner radius top left');
  const [row] = await ok(page, { type: 'createFrame', frame: { ...BOX, y: 300 } });
  await rect(page, row);
  await ok(page, { type: 'addAutoLayout', ids: [row!] });
  await bind([row!], 'gap');
  await ends(row!, 'Gap');
  const [style] = await ok(page, {
    type: 'createTextStyle',
    name: 'T',
    style: { family: 'Arial', size: 20, letterSpacing: 0, lineHeight: 1.2 },
  });
  const words = await text(page);
  await ok(page, { type: 'bindProperty', ids: [words], key: 'textStyle', ref: { style: style! } });
  await ends(words, 'Font size');

  await ok(page, { type: 'deleteNodes', ids: [words] });
  await ok(page, { type: 'setSelection', ids: [] });
  await page.getByTestId('text-style-1-edit').click();
  await hold(page, 'Text style 1 size', 5);
  await expect(field(page, 'Text style 1 size')).toHaveValue('25');
  await page.mouse.up();
  await expect(field(page, 'Text style 1 size')).toHaveValue('25');
  expect((await snapshot(page)).document).toContain('"size":25');
});

test('V150-A09 the pointer, the focus and the undo key', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  await field(page, 'H').click();
  const [x, y] = await hold(page, 'W', 20);
  await frame(page);
  const cursorAt = (left: number, top: number) =>
    page.evaluate(([atX, atY]) => getComputedStyle(document.elementFromPoint(atX, atY)!).cursor, [
      left,
      top,
    ] as const);
  expect(await cursorAt(x, y)).toBe('ew-resize');
  expect(await cursorAt(600, 300)).toBe('ew-resize');
  await page.mouse.move(x, y + 60);
  await page.mouse.up();
  expect(await cursorAt(600, 300)).not.toBe('ew-resize');
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('');
  await expect(field(page, 'W')).not.toBeFocused();
  expect(await widthOf(page, id)).toBe(BOX.width + 20);
  await page.keyboard.press('Control+z');
  await expect.poll(() => widthOf(page, id)).toBe(BOX.width);
  // The next click on the name is an ordinary one.
  await nameOf(page, 'W').click();
  await expect(field(page, 'W')).toBeFocused();
});

test('V150-A06 a text typed in a layer of an instance is committed first', async ({ page }) => {
  await open(page);
  const words = await text(page);
  const [symbol] = await ok(page, { type: 'createSymbol', ids: [words] });
  const [id] = await ok(page, { type: 'createInstance', symbol: symbol! });
  await focusLayer(page, [id!]);
  const before = await snapshot(page);
  await page.getByLabel('Layer text', { exact: true }).fill('typed');
  await hold(page, 'Layer opacity', -20);
  expect(await steps(page)).toBe(before.steps + 1);
  await page.mouse.up();
  expect(await steps(page)).toBe(before.steps + 2);
  await page.keyboard.press('Control+z');
  await expect.poll(() => steps(page)).toBe(before.steps + 1);
  expect((await snapshot(page)).document).toContain('typed');
});

test("V150-A07 Escape is the drag's alone, also held down", async ({ page }) => {
  await open(page);
  const [box] = await rect(page);
  const [symbol] = await ok(page, { type: 'createSymbol', ids: [box!] });
  const ids = await ok(page, { type: 'createInstance', symbol: symbol! });
  await focusLayer(page, ids);
  const before = await snapshot(page);
  for (const label of ['Layer opacity', 'X']) {
    await hold(page, label, -20);
    await frame(page);
    // The second and third are the key's repeats.
    for (let i = 0; i < 3; i += 1) await page.keyboard.down('Escape');
    await page.keyboard.up('Escape');
    await expect(page.getByTestId('layer-controls'), label).toBeVisible();
    await page.mouse.up();
    expect(await snapshot(page), label).toEqual(before);
  }
  // After the press the key is the panel's and the canvas's again.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('layer-controls')).toHaveCount(0);
});

test('V150-A04 a refused value keeps the last accepted one', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  // No number of today's panels is refused within its rule, so the gesture here refuses widths
  // above 130, as an editor's own rule would.
  await page.evaluate((layer) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const begin = editor.beginGesture.bind(editor);
    Object.assign(editor, {
      beginGesture: () => {
        const gesture = begin();
        if (gesture === null) return null;
        return {
          get active() {
            return gesture.active;
          },
          update: gesture.update,
          commit: gesture.commit,
          cancel: gesture.cancel,
          replace: (commands: readonly Command[]) => {
            const wide = commands.some(
              (command) =>
                command.type === 'setFrames' &&
                command.frames.some((entry) => entry.id === layer && entry.frame.width > 130),
            );
            return wide
              ? { ok: false, code: 'editor.invalid-command' }
              : gesture.replace(commands as Parameters<typeof gesture.replace>[0]);
          },
        };
      },
    });
  }, id);
  const width = field(page, 'W');
  const refusal = page.getByTestId('property-refusal');
  const before = await snapshot(page);
  const [x, y] = await hold(page, 'W', 8);
  await frame(page);
  await page.mouse.move(x + 20, y);
  await expect(width).toHaveAttribute('aria-invalid', 'true');
  await expect(refusal).toBeVisible();
  expect(await widthOf(page, id)).toBe(128);
  await page.mouse.move(x + 1, y);
  await expect(width).toHaveAttribute('aria-invalid', 'false');
  await expect(refusal).toHaveCount(0);
  await expect(width).toHaveValue('129');
  await page.mouse.move(x + 20, y);
  await expect(refusal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(refusal).toHaveCount(0);
  await expect(width).toHaveAttribute('aria-invalid', 'false');
  await page.mouse.up();
  expect((await snapshot(page)).document).toBe(before.document);

  await hold(page, 'W', 8);
  await frame(page);
  await page.mouse.move(x + 20, y);
  await expect(refusal).toBeVisible();
  await page.mouse.up();
  expect(await widthOf(page, id)).toBe(128);
  expect(await steps(page)).toBe(before.steps + 1);
  await expect(refusal).toHaveCount(0);
  await expect(width).toHaveAttribute('aria-invalid', 'false');
});
