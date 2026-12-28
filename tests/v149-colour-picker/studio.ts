import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, type Locator, type Page } from '@playwright/test';

// What the specs of V-149 share: the studio's editor and the parts of an open picker.

export type Hook = Readonly<{ editor: Editor }>;

export const BOX = { x: 40, y: 40, width: 120, height: 80 };
export const RED = { r: 1, g: 0, b: 0, a: 1 };
export const BLUE = { r: 0, g: 0, b: 1, a: 1 };

export async function open(page: Page, query = '?test=1&layout=studio') {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/${query}`);
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.locator('canvas[data-text-edit-focus]')).toBeVisible();
  return errors;
}

export async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** A selected rectangle filled with `fill`. */
export async function rectangle(page: Page, fill = RED): Promise<string> {
  const ids = await ok(page, { type: 'createRectangle', frame: BOX });
  await ok(page, { type: 'setStyle', ids, style: { fill } });
  await ok(page, { type: 'setSelection', ids });
  return ids[0]!;
}

export const text = async (page: Page) => {
  const run = { family: 'Arial', size: 16, color: RED };
  const [id] = await ok(page, {
    type: 'createText',
    frame: BOX,
    runs: [{ ...run, text: 'abcdef' }],
  });
  return id!;
};

/** The top fill of layer `id` as `#rrggbb`, else its kind. */
export const fillOf = (page: Page, id: string) =>
  page.evaluate((node) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { fills } = hook.editor.getSnapshot().document.nodes[node] as unknown as {
      fills: { paint: { r: number; g: number; b: number; kind?: string } }[];
    };
    const paint = fills.at(-1)!.paint;
    if (paint.kind !== undefined) return paint.kind;
    const byte = (value: number) =>
      Math.round(value * 255)
        .toString(16)
        .padStart(2, '0');
    return `#${byte(paint.r)}${byte(paint.g)}${byte(paint.b)}`;
  }, id);

export const snapshot = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { history, selection, textEdit, document: content } = editor.getSnapshot();
    return {
      steps: history.undoDepth,
      selection: [...selection],
      textEdit: textEdit === null ? null : { anchor: textEdit.anchor, focus: textEdit.focus },
      document: JSON.stringify(content),
    };
  });
export const steps = async (page: Page) => (await snapshot(page)).steps;

/** What has focus: a test ID, else a tag name. */
export const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement as HTMLElement;
    return (
      active.dataset.testid ?? active.getAttribute('aria-label') ?? active.tagName.toLowerCase()
    );
  });

export const field = (within: Page | Locator, name: string) =>
  within.getByRole('textbox', { name, exact: true });

/** The well `testId`, its picker and the picker's parts. */
export function pickerOf(page: Page, testId: string) {
  const dialog = page.getByTestId(`${testId}-dialog`);
  return {
    well: page.getByTestId(testId),
    dialog,
    area: page.getByTestId(`${testId}-dialog-area`),
    hue: page.getByTestId(`${testId}-dialog-hue`),
    alphaBar: page.getByTestId(`${testId}-dialog-alpha`),
    alpha: field(dialog, 'Alpha'),
    hex: field(dialog, 'Hex'),
    swatch: (hex: string) => page.getByTestId(`${testId}-dialog-swatch-${hex.slice(1)}`),
  };
}

/** The point of `part` at the fractions `x` and `y`. */
export async function at(part: Locator, x: number, y: number): Promise<[number, number]> {
  const box = (await part.boundingBox())!;
  return [box.x + x * box.width, box.y + y * box.height];
}

/** Waits until the canvas shows a pixel of about `colour` where the layer in `BOX` is. */
export async function drawn(page: Page, colour: readonly [number, number, number]) {
  const canvas = (await page.locator('.vs-canvas canvas').boundingBox())!;
  const clip = { x: canvas.x + BOX.x + 4, y: canvas.y + BOX.y + 4, width: 40, height: 12 };
  await expect
    .poll(
      async () => {
        const png = (await page.screenshot({ clip })).toString('base64');
        return page.evaluate(
          async ([data, wanted]) => {
            const image = new Image();
            image.src = `data:image/png;base64,${data}`;
            await image.decode();
            const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
            context.drawImage(image, 0, 0);
            const { data: rgba } = context.getImageData(0, 0, image.width, image.height);
            for (let at = 0; at < rgba.length; at += 4) {
              if (wanted.every((value, k) => Math.abs(rgba[at + k]! - value) <= 40)) return true;
            }
            return false;
          },
          [png, colour] as const,
        );
      },
      { timeout: 45_000 },
    )
    .toBe(true);
}
