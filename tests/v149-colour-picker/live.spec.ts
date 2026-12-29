import type { Command, EditorGesture, NodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  at,
  BLUE,
  BOX,
  drawn,
  field,
  fillOf,
  focused,
  ok,
  open,
  pickerOf,
  rectangle,
  RED,
  snapshot,
  steps,
  text,
  type Hook,
} from './studio.js';

// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md), U2: a drag or held key in the
// picker as one gesture of the editor (V149-A04), alpha and the wells of gradient stops (A05), and the
// focus after an undo that takes the well away (A09). Runs in playwright.v149-colour-picker.config.ts.

type Color = Readonly<{ r: number; g: number; b: number; a: number }>;
type Run = Readonly<{ text: string; color: unknown }>;
type Layer = Readonly<{
  fills: readonly Readonly<{ paint: unknown }>[];
  strokes: unknown;
  runs?: readonly Run[];
  bindings?: unknown;
}>;

const GREEN: Color = { r: 0, g: 1, b: 0, a: 1 };
const gradient = (from: Color, to: Color, kind: 'linear' | 'radial' = 'linear') => ({
  kind,
  spread: 'pad' as const,
  transform: [1, 0, 0, 1, 0, 0] as const,
  stops: [
    { offset: 0, color: from },
    { offset: 1, color: to },
  ],
});

const layer = async (page: Page, id: string): Promise<Layer> => {
  const { document: content } = await snapshot(page);
  return (JSON.parse(content) as { nodes: Record<string, Layer> }).nodes[id]!;
};
/** The colour of the top fill of `id`, or of the stop `stop` of its gradient. */
const colour = async (page: Page, id: string, stop?: number): Promise<Color> => {
  const paint = (await layer(page, id)).fills.at(-1)!.paint;
  if (stop === undefined) return paint as Color;
  return (paint as { stops: { color: Color }[] }).stops[stop]!.color;
};
const alphas = async (page: Page, ...ids: string[]) =>
  Promise.all(ids.map(async (id) => (await colour(page, id)).a));

/** Presses `part` at the fractions `from` and moves to `to` without a release. */
async function hold(
  page: Page,
  part: Locator,
  from: readonly [number, number],
  to: readonly [number, number],
) {
  await page.mouse.move(...(await at(part, ...from)));
  await page.mouse.down();
  await page.mouse.move(...(await at(part, ...to)), { steps: 4 });
}

const twoRectangles = async (page: Page, first: Color, second: Color) => {
  const a = await rectangle(page, first);
  const b = await rectangle(page, second);
  await ok(page, { type: 'setSelection', ids: [a, b] });
  return [a, b] as const;
};

test('V149-A04 the canvas follows a drag before the release', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const { well, area, hue } = pickerOf(page, 'fill-colour-picker');
  await drawn(page, [255, 0, 0]);
  await well.click();
  const before = await snapshot(page);
  await hold(page, hue, [0, 0.5], [2 / 3, 0.5]);
  await drawn(page, [0, 0, 255]);
  expect(await steps(page)).toBe(before.steps);
  await page.keyboard.press('Escape');
  await drawn(page, [255, 0, 0]);
  await page.mouse.up();
  expect(await snapshot(page)).toEqual(before);

  // A last move that no frame has shown is written by the release.
  await area.evaluate(async (element) => {
    const box = element.getBoundingClientRect();
    const send = (type: string, x: number, y: number) =>
      element.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          isPrimary: true,
          pointerId: 1,
          button: type === 'pointermove' ? -1 : 0,
          clientX: box.left + x * box.width,
          clientY: box.top + y * box.height,
        }),
      );
    element.setPointerCapture = () => undefined;
    send('pointerdown', 0.9, 0.1);
    await new Promise((resolve) => setTimeout(resolve));
    // In one task, so no frame comes between them.
    send('pointermove', 0.7, 0.3);
    send('pointermove', 0.5, 0.5);
    send('pointerup', 0.5, 0.5);
  });
  await expect.poll(() => fillOf(page, id)).toBe('#804040');
  expect(await steps(page)).toBe(before.steps + 1);
});

test('V149-A04 every well of a layer and of the page is live, one step for each drag', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = await open(page);
  /** Drags in the area of `testId`: the document changes before the release. */
  const check = async (testId: string) => {
    const { well, dialog, area } = pickerOf(page, testId);
    await well.scrollIntoViewIfNeeded();
    const before = await snapshot(page);
    await well.click();
    await hold(page, area, [0.2, 0.2], [0.43, 0.37]);
    await expect.poll(async () => (await snapshot(page)).document).not.toBe(before.document);
    expect(await steps(page), testId).toBe(before.steps);
    await page.mouse.up();
    expect(await steps(page), testId).toBe(before.steps + 1);
    const after = await snapshot(page);
    expect(after.document, testId).not.toBe(before.document);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Control+z');
    expect((await snapshot(page)).document, testId).toBe(before.document);
    await page.keyboard.press('Control+Shift+z');
    expect((await snapshot(page)).document, testId).toBe(after.document);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  };

  await check('canvas-background-picker');
  await check('canvas-grid-colour-picker');
  const id = await rectangle(page);
  await ok(page, { type: 'setStyle', ids: [id], style: { stroke: { color: BLUE, width: 2 } } });
  await ok(page, { type: 'addFill', ids: [id] });
  await ok(page, { type: 'addStroke', ids: [id] });
  await ok(page, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
  for (const name of ['fill', 'fill-2', 'stroke', 'stroke-2', 'effect-0']) {
    await check(`${name}-colour-picker`);
  }
  const stops = { fill: gradient(RED, BLUE), stroke: { color: gradient(RED, BLUE, 'radial') } };
  await ok(page, { type: 'setStyle', ids: [id], style: stops });
  await check('fill-stop-2-colour-picker');
  await check('stroke-2-stop-1-colour-picker');

  const node = await text(page);
  await ok(page, { type: 'setSelection', ids: [node] });
  await check('text-colour-picker');
  const [frame] = await ok(page, { type: 'createFrame', frame: { ...BOX, x: 300 } });
  await ok(page, { type: 'setSelection', ids: [frame!] });
  await page.getByTestId('layout-grid-add-grid').click();
  await check('layout-grid-0-colour-picker');
  // The overrides of a layer in an instance; its effect rows have the same well.
  const plain = await rectangle(page);
  await ok(page, { type: 'setStyle', ids: [plain], style: { stroke: { color: BLUE, width: 2 } } });
  await ok(page, { type: 'addEffect', ids: [plain], kind: 'dropShadow' });
  const [symbol] = await ok(page, { type: 'createSymbol', ids: [plain] });
  const instance = await ok(page, { type: 'createInstance', symbol: symbol! });
  await ok(page, { type: 'setSelection', ids: instance });
  await page.getByTestId(`instance-layer-${plain}`).click();
  for (const name of ['layer-fill-picker', 'layer-stroke-picker', 'effect-0-colour-picker']) {
    await check(name);
  }
  expect(errors).toEqual([]);
});

test('V149-A04 values of styles and variables: written on release, also when nothing shows them', async ({
  page,
}) => {
  await open(page);
  await ok(page, { type: 'createColorStyle', name: 'Unused', paint: RED });
  const [variable] = await ok(page, {
    type: 'createVariable',
    name: 'Accent',
    kind: 'color',
    value: BLUE,
  });
  const [mode] = await ok(page, { type: 'addVariableMode', name: 'Dark' });
  for (const testId of ['style-1-colour', `variable-1-value-${mode!}`]) {
    const { well, area, alphaBar, hex, dialog } = pickerOf(page, testId);
    await well.scrollIntoViewIfNeeded();
    await well.click();
    const before = await snapshot(page);
    await hold(page, area, [0.9, 0.1], [0.5, 0.5]);
    await expect(hex).toHaveValue(testId === 'style-1-colour' ? '#804040' : '#404080');
    expect(await snapshot(page)).toEqual(before);
    await page.mouse.up();
    expect(await steps(page)).toBe(before.steps + 1);
    await hold(page, alphaBar, [0.9, 0.5], [0.25, 0.5]);
    await page.mouse.up();
    expect(await steps(page)).toBe(before.steps + 2);
    const { document: content } = await snapshot(page);
    const { colorStyles, variables } = JSON.parse(content) as {
      colorStyles: { paint: Color }[];
      variables: { items: { id: string; values: Record<string, Color> }[] };
    };
    const value = testId.startsWith('style')
      ? colorStyles[0]!.paint
      : variables.items.find((item) => item.id === variable)!.values[mode!]!;
    expect(value.a).toBeCloseTo(0.25, 1);
    expect(Math.min(value.r, value.g, value.b)).toBeCloseTo(0.25, 2);

    // Something else changes the document during the drag: the release writes nothing (L4).
    const kept = await snapshot(page);
    await hold(page, area, [0.5, 0.5], [0.2, 0.2]);
    await ok(page, { type: 'addPage' });
    await page.mouse.up();
    expect(await steps(page)).toBe(kept.steps + 1);
    await expect(hex).toHaveValue(testId === 'style-1-colour' ? '#804040' : '#404080');
    await hold(page, area, [0.5, 0.5], [0.2, 0.2]);
    await ok(page, { type: 'undo' });
    await page.mouse.up();
    expect(await snapshot(page)).toEqual(kept);
    // Another page changes nothing of a style: its target still exists.
    const [other] = await ok(page, { type: 'addPage' });
    await hold(page, area, [0.5, 0.5], [0.2, 0.2]);
    await ok(page, { type: 'setActivePage', id: other! });
    await page.mouse.up();
    expect(await steps(page)).toBe(kept.steps + 2);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('V149-A04 a bound fill loses its binding in the step of the drag', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const [style] = await ok(page, { type: 'createColorStyle', name: 'Brand', paint: BLUE });
  const bind: Command = { type: 'bindProperty', ids: [id], key: 'fill', ref: { style: style! } };
  await ok(page, bind);
  const { well, area, dialog } = pickerOf(page, 'fill-colour-picker');
  const before = await snapshot(page);
  expect(JSON.stringify(await layer(page, id))).toContain(style!);
  await well.click();
  await hold(page, area, [0.9, 0.1], [0.5, 0.5]);
  await expect.poll(() => fillOf(page, id)).toBe('#404080');
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  expect(JSON.stringify(await layer(page, id))).not.toContain(style!);
  expect(await steps(page)).toBe(before.steps + 1);
  await page.keyboard.press('Control+z');
  expect((await snapshot(page)).document).toBe(before.document);
});

test('V149-A04 an autosave in a held drag saves the document from before it', async ({ page }) => {
  await open(page, '?test=1&layout=studio&persist=1');
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', /empty|saved/u, {
    timeout: 30_000,
  });
  const id = await rectangle(page);
  /** Every text of the page's databases that names the layer. */
  const stored = () =>
    page.evaluate(async (node) => {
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
      return texts.filter((value) => value.includes(node)).join('\n');
    }, id);
  const { well, area } = pickerOf(page, 'fill-colour-picker');
  await well.click();
  await ok(page, { type: 'setNodeProps', id, props: { name: 'Before the drag' } });
  await hold(page, area, [0.9, 0.1], [0.5, 0.5]);
  await expect.poll(() => fillOf(page, id)).toBe('#804040');
  // The autosave of the new name falls due while the button is down.
  await expect.poll(stored, { timeout: 15_000 }).toContain('Before the drag');
  const half = JSON.stringify((await colour(page, id)).g);
  expect(await stored()).not.toContain(half);
  await page.mouse.move(...(await at(area, 0.4, 0.5)));
  const start = await steps(page);
  await page.mouse.up();
  expect(await steps(page)).toBe(start + 1);
  const { g } = await colour(page, id);
  await expect.poll(stored, { timeout: 15_000 }).toContain(JSON.stringify(g));
});

test('V149-A04 during a text composition the release writes, without a live canvas', async ({
  page,
}) => {
  await open(page);
  const node = await text(page);
  const { well, area, dialog, hex } = pickerOf(page, 'text-colour-picker');
  /** The text field of the canvas begins a composition, although the picker has the focus. */
  const compose = async () => {
    await page.locator('.vs-canvas textarea').dispatchEvent('compositionstart');
    const composing = await page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      return editor.getSnapshot().textEdit?.composition ?? null;
    });
    expect(composing).not.toBeNull();
  };
  await ok(page, { type: 'setSelection', ids: [node] });
  await ok(page, { type: 'enterTextEdit', id: node, anchor: 0, focus: 6 });
  await well.click();
  await compose();
  const before = await snapshot(page);
  await hold(page, area, [0.9, 0.1], [0.5, 0.5]);
  await expect(hex).toHaveValue('#804040');
  expect((await snapshot(page)).document).toBe(before.document);
  await page.mouse.up();
  await expect
    .poll(async () => JSON.stringify((await layer(page, node)).runs))
    .toContain('0.50196');

  // A page switch takes the well away: nothing is written.
  await ok(page, { type: 'enterTextEdit', id: node, anchor: 0, focus: 6 });
  const [other] = await ok(page, { type: 'addPage' });
  await ok(page, { type: 'enterTextEdit', id: node, anchor: 0, focus: 6 });
  if ((await dialog.count()) === 0) await well.click();
  await compose();
  const kept = await snapshot(page);
  await hold(page, area, [0.5, 0.5], [0.2, 0.2]);
  await ok(page, { type: 'setActivePage', id: other! });
  await expect(dialog).toHaveCount(0);
  await page.mouse.up();
  expect((await snapshot(page)).document).toBe(kept.document);
  expect(await steps(page)).toBe(kept.steps);
});

test('V149-A04 a command, an undo and a page switch end a drag', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const [other] = await ok(page, { type: 'addPage' });
  await ok(page, { type: 'setNodeProps', id, props: { opacity: 0.5 } });
  const { well, area, hex, dialog } = pickerOf(page, 'fill-colour-picker');
  await well.click();
  const start = await steps(page);
  const drag = async () => {
    await hold(page, area, [0.9, 0.1], [0.5, 0.5]);
    await expect.poll(() => fillOf(page, id)).toBe('#804040');
  };
  // A command from elsewhere, and a gesture that another began afterwards.
  await drag();
  await ok(page, { type: 'setNodeProps', id, props: { name: 'Other' } });
  await expect(hex).toHaveValue('#ff0000');
  await page.evaluate((node) => {
    const scope = window as unknown as { __p5Host: Hook; __other: EditorGesture };
    scope.__other = scope.__p5Host.editor.beginGesture()!;
    scope.__other.update({ type: 'setNodeProps', id: node, props: { opacity: 0.25 } });
  }, id);
  await page.mouse.move(...(await at(area, 0.3, 0.3)), { steps: 2 });
  await page.mouse.up();
  const theirs = await page.evaluate((node) => {
    const scope = window as unknown as { __p5Host: Hook; __other: EditorGesture };
    const active = scope.__other.active;
    const { opacity } = scope.__p5Host.editor.getSnapshot().document.nodes[node] as NodeV8;
    scope.__other.cancel();
    return [active, opacity];
  }, id);
  expect(theirs).toEqual([true, 0.25]);
  expect(await fillOf(page, id)).toBe('#ff0000');
  expect(await steps(page)).toBe(start + 1);

  await drag();
  await ok(page, { type: 'undo' });
  await expect(hex).toHaveValue('#ff0000');
  await page.mouse.up();
  expect(await fillOf(page, id)).toBe('#ff0000');
  expect(await steps(page)).toBe(start);

  await drag();
  await ok(page, { type: 'setActivePage', id: other! });
  await expect(dialog).toHaveCount(0);
  await page.mouse.up();
  expect(await fillOf(page, id)).toBe('#ff0000');
  expect(await steps(page)).toBe(start);
});

test('V149-A05 alpha: the bar, the field and one colour with two alphas', async ({ page }) => {
  await open(page);
  const odd = { r: 0.5004, g: 0, b: 0, a: 1 };
  const [a, b] = await twoRectangles(page, odd, { ...odd, a: 0.5 });
  const fills = () => Promise.all([a, b].map((id) => colour(page, id)));
  const { well, dialog, area, alphaBar, alpha, swatch } = pickerOf(page, 'fill-colour-picker');
  await expect(well).toHaveAttribute('aria-description', '#800000, mixed alpha');
  await expect(field(page, 'Fill alpha')).toHaveValue('');
  // A06: a stored value that only rounds to its text stays when the field is left as it is.
  await ok(page, { type: 'setStyle', ids: [a], style: { fill: { ...odd, a: 1 / 3 } } });
  await ok(page, { type: 'setSelection', ids: [a] });
  const rounded = await snapshot(page);
  await expect(field(page, 'Fill alpha')).toHaveValue('33.3333');
  await field(page, 'Fill alpha').click();
  await field(page, 'Name').click();
  expect((await snapshot(page)).document).toBe(rounded.document);
  await ok(page, { type: 'undo' });
  await ok(page, { type: 'setSelection', ids: [a, b] });

  await well.click();
  await expect(alphaBar).toHaveAttribute('aria-valuetext', 'Mixed');
  await expect(alphaBar.locator('.vs-colour-thumb')).toHaveCount(0);
  await expect(alpha).toHaveAttribute('placeholder', 'mixed');
  const start = await steps(page);

  // The field gives both the alpha and keeps the stored channel.
  await alpha.fill('30');
  await alpha.press('Enter');
  expect(await fills()).toEqual([
    { ...odd, a: 0.3 },
    { ...odd, a: 0.3 },
  ]);
  await expect(alphaBar).toHaveAttribute('aria-valuetext', '30 %');
  await page.keyboard.press('Escape');
  await ok(page, { type: 'undo' });
  await well.click();

  // The bar, held over two alphas: one step, and the picker stays.
  await hold(page, alphaBar, [0.9, 0.5], [0.4, 0.5]);
  await expect.poll(async () => (await fills())[1]!.a).toBeCloseTo(0.4, 1);
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  expect(await steps(page)).toBe(start + 1);
  const [first, second] = await fills();
  expect(second).toEqual(first);
  expect(first!.r).toBe(0.5004);
  await page.keyboard.press('Control+z');
  await expect(alphaBar).toHaveAttribute('aria-valuetext', 'Mixed');
  // A held key counts from 100 %.
  await alphaBar.focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.down('ArrowLeft');
  await expect.poll(async () => (await fills())[1]!.a).toBe(0.97);
  await page.keyboard.up('ArrowLeft');
  expect(await steps(page)).toBe(start + 1);
  await expect(alphaBar).toBeFocused();
  await page.keyboard.press('Home');
  await expect(alphaBar).toHaveAttribute('aria-valuetext', '0 %');
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(alphaBar).toHaveAttribute('aria-valuetext', '90 %');
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Control+z');

  // A colour change gives both the first alpha, during the drag too (P3).
  await expect(alphaBar).toHaveAttribute('aria-valuetext', 'Mixed');
  await hold(page, area, [0.9, 0.1], [0.5, 0.5]);
  await page.mouse.up();
  await expect.poll(async () => (await fills()).map((color) => color.a)).toEqual([1, 1]);
  expect(await steps(page)).toBe(start + 1);
  // A palette colour keeps the alpha.
  await alpha.fill('45.5');
  await alpha.press('Enter');
  await swatch('#0d99ff').click();
  await expect.poll(async () => (await fills()).map((color) => color.a)).toEqual([0.455, 0.455]);
  await expect(well).toHaveAttribute('aria-description', '#0d99ff, alpha 45.5 %');
});

test('V149-A05 two layers with different fills: a held drag and a held key', async ({ page }) => {
  await open(page);
  const [a, b] = await twoRectangles(page, RED, { ...BLUE, a: 0.5 });
  await ok(page, { type: 'setStyle', ids: [a, b], style: { stroke: { width: 1 } } });
  await ok(page, { type: 'setStyle', ids: [b], style: { stroke: { color: { ...BLUE, a: 0.5 } } } });
  const { well, dialog, area, hue, alphaBar, alpha, hex } = pickerOf(page, 'stroke-colour-picker');
  await expect(well).toHaveAttribute('aria-description', 'No single colour');
  await well.click();
  // Without one colour there is no alpha to change.
  await expect(alphaBar).toHaveAttribute('aria-disabled', 'true');
  await expect(alphaBar).toHaveAttribute('tabindex', '-1');
  await expect(alpha).toBeDisabled();
  const before = await snapshot(page);
  await page.mouse.click(...(await at(alphaBar, 0.5, 0.5)));
  await page.mouse.click(...(await at(hue, 2 / 3, 0.5)));
  expect((await snapshot(page)).document).toBe(before.document);

  await hold(page, area, [0.2, 0.2], [0.5, 0.5]);
  await expect(hex).toHaveValue('#404080');
  await expect.poll(async () => (await snapshot(page)).document).not.toBe(before.document);
  expect(await steps(page)).toBe(before.steps);
  await page.mouse.move(...(await at(area, 0.7, 0.4)), { steps: 3 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await expect(area).toBeFocused();
  expect(await steps(page)).toBe(before.steps + 1);
  await expect(alpha).toBeEnabled();
  await page.keyboard.press('Control+z');
  expect((await snapshot(page)).document).toBe(before.document);
  // Escape, once the row has changed under the drag.
  await hold(page, area, [0.2, 0.2], [0.5, 0.5]);
  await expect.poll(async () => (await snapshot(page)).document).not.toBe(before.document);
  await page.keyboard.press('Escape');
  await expect(hex).toHaveValue('');
  await expect(dialog).toBeVisible();
  await page.mouse.up();
  expect(await snapshot(page)).toEqual(before);
  for (let i = 0; i < 3; i += 1) await page.keyboard.down('ArrowDown');
  await expect(hex).toHaveValue('#f7f7f7');
  await page.keyboard.up('ArrowDown');
  await expect(area).toBeFocused();
  expect(await steps(page)).toBe(before.steps + 1);
});

test('V149-A05 the Fill section of two layers changes its view under a drag', async ({ page }) => {
  await open(page);
  const [a, b] = await twoRectangles(page, RED, BLUE);
  const { well, dialog, area, hex } = pickerOf(page, 'fill-colour-picker');
  await expect(page.getByTestId('fill-row-0')).toHaveCount(0);
  await well.click();
  const before = await snapshot(page);
  const top = (await dialog.boundingBox())!.y;
  await hold(page, area, [0.2, 0.2], [0.5, 0.5]);
  await expect(page.getByTestId('fill-row-0')).toBeVisible();
  // The well has moved with its row; the picker stays under the pointer.
  expect((await dialog.boundingBox())!.y).toBe(top);
  await page.mouse.move(...(await at(area, 0, 0.5)), { steps: 3 });
  await expect(hex).toHaveValue('#808080');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fill-row-0')).toHaveCount(0);
  await page.mouse.up();
  expect(await snapshot(page)).toEqual(before);
  await hold(page, area, [0.2, 0.2], [0, 0.5]);
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  expect(await steps(page)).toBe(before.steps + 1);
  expect([await fillOf(page, a), await fillOf(page, b)]).toEqual(['#808080', '#808080']);
  expect(await alphas(page, a, b)).toEqual([1, 1]);
});

test('V149-A05 the wells of gradient stops, for one and for two layers', async ({ page }) => {
  const errors = await open(page);
  const a = await rectangle(page);
  const b = await rectangle(page);
  const half = { ...BLUE, a: 0.5 };
  await ok(page, { type: 'setStyle', ids: [a], style: { fill: gradient(RED, half) } });
  await ok(page, { type: 'setSelection', ids: [a] });
  const stop = pickerOf(page, 'fill-stop-2-colour-picker');
  await expect(stop.well).toHaveAccessibleName('Fill stop 2 colour picker');
  await expect(stop.well).toHaveAttribute('aria-description', '#0000ff, alpha 50 %');
  await expect(page.getByTestId('fill-stop-2-colour-picker-screen-pick')).toHaveCount(0);
  // One line, also beside a scrollbar that takes 16 px, with the whole hex text in its field.
  const row = [
    stop.well,
    field(page, 'Fill stop 2 offset'),
    field(page, 'Fill stop 2 colour'),
    field(page, 'Fill stop 2 alpha'),
    page.getByRole('button', { name: 'Remove fill stop 2' }),
  ];
  const right = page.locator('.vs-right');
  for (const scrollbar of [0, 16]) {
    await right.evaluate((e: HTMLElement, px) => {
      const bar = e.offsetWidth - e.clientWidth;
      const { paddingRight } = getComputedStyle(e);
      if (px > bar) e.style.paddingRight = `calc(${paddingRight} + ${px - bar}px)`;
    }, scrollbar);
    const middles = await Promise.all(
      row.map(async (part) => {
        const { y, height } = (await part.boundingBox())!;
        return y + height / 2;
      }),
    );
    expect(Math.max(...middles) - Math.min(...middles), `${scrollbar} px`).toBeLessThan(12);
    const hidden = await row[2]!.evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(hidden, `${scrollbar} px`).toBeLessThanOrEqual(0);
  }

  await stop.well.click();
  await expect(stop.dialog).toHaveAccessibleName('Colour picker: Fill stop 2 colour');
  const [hexBox, alphaBox] = [await stop.hex.boundingBox(), await stop.alpha.boundingBox()];
  expect(Math.abs(hexBox!.y - alphaBox!.y)).toBeLessThan(4);
  const start = await steps(page);
  await stop.hex.fill('#00ff00');
  await stop.hex.press('Enter');
  expect(await colour(page, a, 1)).toEqual({ ...GREEN, a: 0.5 });
  expect(await colour(page, a, 0)).toEqual(RED);
  await stop.alpha.fill('25');
  await stop.alpha.press('Enter');
  expect(await colour(page, a, 1)).toEqual({ ...GREEN, a: 0.25 });
  expect(await steps(page)).toBe(start + 2);
  // The same as the row's field writes.
  const picked = (await snapshot(page)).document;
  await page.keyboard.press('Escape');
  await ok(page, { type: 'undo' });
  await ok(page, { type: 'undo' });
  for (const [name, value] of [
    ['Fill stop 2 colour', '#00ff00'],
    ['Fill stop 2 alpha', '25'],
  ] as const) {
    await field(page, name).fill(value);
    await field(page, name).press('Enter');
  }
  expect((await snapshot(page)).document).toBe(picked);
  // A stop less is another target.
  await stop.well.click();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await ok(page, {
    type: 'setStyle',
    ids: [a],
    style: {
      fill: {
        ...gradient(RED, GREEN),
        stops: [
          { offset: 0, color: RED },
          { offset: 0.5, color: BLUE },
          { offset: 1, color: GREEN },
        ],
      },
    },
  });
  await expect(stop.dialog).toHaveCount(0);

  // Two layers with other gradients on their strokes: every layer gets the first with the stop changed.
  const strokeOf = async (id: string) =>
    JSON.stringify(await layer(page, id)).match(/"stroke[^]*?"stops":\[[^\]]*\]/u)![0];
  await ok(page, {
    type: 'setStyle',
    ids: [a],
    style: { stroke: { width: 2, color: gradient(RED, BLUE) } },
  });
  await ok(page, {
    type: 'setStyle',
    ids: [b],
    style: { stroke: { width: 2, color: gradient(GREEN, half) } },
  });
  await ok(page, { type: 'setSelection', ids: [a, b] });
  const both = pickerOf(page, 'stroke-stop-1-colour-picker');
  await expect(both.well).toHaveAttribute('aria-description', 'No single colour');
  await expect(page.getByTestId('stroke-stop-2-colour-picker')).toHaveAttribute(
    'aria-description',
    '#0000ff, mixed alpha',
  );
  // The picker writes what the row's field writes.
  const base = await snapshot(page);
  await field(page, 'Stroke stop 1 colour').fill('#0d99ff');
  await field(page, 'Stroke stop 1 colour').press('Enter');
  const typed = (await snapshot(page)).document;
  await ok(page, { type: 'undo' });
  expect((await snapshot(page)).document).toBe(base.document);
  await both.well.click();
  await both.swatch('#0d99ff').click();
  await expect.poll(async () => (await snapshot(page)).document).toBe(typed);
  await page.keyboard.press('Escape');
  await ok(page, { type: 'undo' });
  for (const way of ['drag', 'key'] as const) {
    const before = await snapshot(page);
    await both.well.click();
    if (way === 'drag') {
      await hold(page, both.area, [0.2, 0.2], [0, 0.5]);
      await expect.poll(async () => (await snapshot(page)).document).not.toBe(before.document);
      await page.mouse.move(...(await at(both.area, 0, 1)), { steps: 3 });
      await page.mouse.up();
      await expect(both.hex).toHaveValue('#000000');
    } else {
      for (let i = 0; i < 3; i += 1) await page.keyboard.down('ArrowDown');
      await page.keyboard.up('ArrowDown');
      await expect(both.hex).toHaveValue('#f7f7f7');
    }
    await expect(both.dialog).toBeVisible();
    await expect(both.area).toBeFocused();
    expect(await steps(page)).toBe(before.steps + 1);
    expect(await strokeOf(b)).toBe(await strokeOf(a));
    await page.keyboard.press('Control+z');
    expect((await snapshot(page)).document).toBe(before.document);
    await page.keyboard.press('Escape');
  }
  expect(errors).toEqual([]);
});

test('V149-A05 a gradient stop of selected letters, in text edit mode', async ({ page }) => {
  await open(page);
  const id = await text(page);
  await ok(page, { type: 'setSelection', ids: [id] });
  const style = { color: gradient(RED, BLUE) };
  await ok(page, { type: 'setTextStyle', id, start: 0, end: 6, style });
  await ok(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  const { well, area, alpha, hex } = pickerOf(page, 'text-stop-2-colour-picker');
  const runs = async () =>
    (await layer(page, id)).runs!.map(({ text: letters, color }) => {
      const { r, g, b, a } = (color as { stops: { color: Color }[] }).stops[1]!.color;
      return `${letters} ${[r, g, b].map((v) => Math.round(v * 255)).join()} ${a}`;
    });
  const editing = async () => (await snapshot(page)).textEdit;
  await well.click();
  const start = await steps(page);
  await hold(page, area, [0.9, 0.1], [0.5, 0.5]);
  await expect.poll(runs).toEqual(['a 0,0,255 1', 'bc 64,64,128 1', 'def 0,0,255 1']);
  await page.mouse.up();
  expect(await steps(page)).toBe(start + 1);
  expect(await editing()).toEqual({ anchor: 1, focus: 3 });
  await alpha.fill('50');
  await alpha.press('Enter');
  await expect.poll(runs).toEqual(['a 0,0,255 1', 'bc 64,64,128 0.5', 'def 0,0,255 1']);
  await expect(hex).toHaveValue('#404080');
  await page.keyboard.press('Escape');
  await expect(well).toBeFocused();
  expect(await editing()).toEqual({ anchor: 1, focus: 3 });
  // Focus that leaves for another control ends the edit mode, as from the row's fields.
  await field(page, 'Name').click();
  await expect.poll(editing).toBeNull();
});

test('V149-W2 the aside has no stop well and keeps alphas from 0 to 1', async ({ page }) => {
  await page.goto('/?bench=1&test=1');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  const id = await rectangle(page);
  await ok(page, {
    type: 'setStyle',
    ids: [id],
    style: { fill: gradient(RED, { ...BLUE, a: 0.5 }) },
  });
  await expect(field(page, 'Fill stop 2 alpha').first()).toHaveValue('0.5');
  await expect(page.locator('aside [data-testid="fill-stop-2-colour-picker"]')).toHaveCount(0);
});

test('V149-A09 undo goes on by the keyboard after one has taken the well away', async ({
  page,
}) => {
  const errors = await open(page);
  const id = await rectangle(page);
  await ok(page, { type: 'setNodeProps', id, props: { opacity: 0.5 } });
  await ok(page, { type: 'setStyle', ids: [id], style: { fill: gradient(RED, BLUE) } });
  const { well, dialog } = pickerOf(page, 'fill-stop-1-colour-picker');
  await well.click();
  const start = await steps(page);
  await page.keyboard.press('Control+z');
  await expect(dialog).toHaveCount(0);
  await expect(well).toHaveCount(0);
  await expect.poll(() => focused(page)).toMatch(/canvas/u);
  await page.keyboard.press('Control+z');
  await expect.poll(() => steps(page)).toBe(start - 2);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => steps(page)).toBe(start - 1);
  expect(errors).toEqual([]);
});

test('V149-A03 a key whose hold something else ended does not stay held', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const { well, area } = pickerOf(page, 'fill-colour-picker');
  await well.click();
  await page.keyboard.down('ArrowDown');
  await ok(page, { type: 'setNodeProps', id, props: { name: 'Other' } });
  // The window loses the focus, and the key comes up elsewhere.
  await area.evaluate((e: HTMLElement) => {
    e.blur();
    window.addEventListener('keyup', (event) => event.stopImmediatePropagation(), {
      capture: true,
      once: true,
    });
  });
  await page.keyboard.up('ArrowDown');
  await area.focus();
  const start = await steps(page);
  await page.keyboard.press('ArrowDown');
  expect(await steps(page)).toBe(start + 1);
  await page.keyboard.press('ArrowLeft');
  expect(await steps(page)).toBe(start + 2);
});

test('V149-A04 a preview that is refused later leaves the write to the release', async ({
  page,
}) => {
  await open(page);
  const id = await rectangle(page);
  const { well, area, hex } = pickerOf(page, 'fill-colour-picker');
  await well.click();
  const start = await steps(page);
  // The first gesture takes only colours with a brightness above one half.
  await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const begin = editor.beginGesture.bind(editor);
    editor.beginGesture = () => {
      editor.beginGesture = begin;
      const gesture = begin()!;
      return {
        get active() {
          return gesture.active;
        },
        update: (command) =>
          JSON.stringify(command).includes('"r":0.50196')
            ? ({ ok: false, code: 'editor.invalid-command', path: '' } as never)
            : gesture.update(command),
        replace: (commands) => gesture.replace(commands),
        commit: () => gesture.commit(),
        cancel: () => gesture.cancel(),
      };
    };
  });
  await page.mouse.move(...(await at(area, 0.8, 0.2)));
  await page.mouse.down();
  await expect.poll(() => fillOf(page, id)).toBe('#cc2929');
  await page.mouse.move(...(await at(area, 0.5, 0.5)));
  await expect.poll(() => fillOf(page, id)).toBe('#ff0000');
  await expect(hex).toHaveValue('#804040');
  await page.mouse.up();
  await expect.poll(() => fillOf(page, id)).toBe('#804040');
  expect(await steps(page)).toBe(start + 1);
  // The next drag is live again.
  await hold(page, area, [0.5, 0.4], [0, 0.4]);
  await expect.poll(() => fillOf(page, id)).toBe('#999999');
  await page.mouse.up();
  expect(await steps(page)).toBe(start + 2);
});

test('V149-A03 a resize during a held key is caught up after it', async ({ page }) => {
  await open(page);
  await rectangle(page);
  const { well, dialog, area } = pickerOf(page, 'fill-colour-picker');
  await well.click();
  await expect(area).toBeFocused();
  await page.keyboard.down('ArrowDown');
  await page.setViewportSize({ width: 900, height: 500 });
  await page.keyboard.up('ArrowDown');
  await expect(dialog).toBeInViewport({ ratio: 1 });
});
