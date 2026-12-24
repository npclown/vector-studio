import { createHash } from 'node:crypto';
import path from 'node:path';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-77 contract (docs/plans/viz-v77-no-colour-contract.md), V77-A5: the colour picker over an image
// layer of an instance in the studio. Runs in playwright.v77-no-colour.config.ts.

type Hook = Readonly<{ editor: Editor }>;

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const IMAGE = {
  key: createHash('sha256').update(Buffer.from(PNG, 'base64')).digest('hex'),
  mimeType: 'image/png',
  width: 1,
  height: 1,
  data: PNG,
} as const;
const SHOTS = process.env.V77_SHOTS;

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

const documentText = (page: Page) =>
  page.evaluate(() =>
    JSON.stringify(
      (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().document,
    ),
  );

/** The darkest pixel of `png`, as the largest of its three channels. */
const darkest = (page: Page, png: Buffer) =>
  page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let least = 255;
    for (let i = 0; i < pixels.length; i += 4) {
      least = Math.min(least, Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!));
    }
    return least;
  }, png.toString('base64'));

test('V77-A5 the picker over an image layer is covered until a colour is picked', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  const frame = { x: 40, y: 40, width: 120, height: 80 };
  const ids = await ok(page, { type: 'createRectangle', frame });
  await ok(page, { type: 'setImageFill', ids, asset: IMAGE });
  const [symbol] = await ok(page, { type: 'createSymbol', ids });
  const instance = await ok(page, { type: 'createInstance', symbol: symbol! });
  await ok(page, { type: 'setSelection', ids: instance });
  await page.getByTestId(`instance-layer-${ids[0]!}`).click();

  const field = page.getByLabel('Layer fill colour', { exact: true });
  const picker = page.getByTestId('layer-fill-picker');
  const cover = page.getByTestId('layer-fill-picker-none');
  await expect(field).toHaveAttribute('placeholder', 'Image');
  await expect(cover).toBeVisible();
  await page.mouse.move(0, 0);
  // The cover's line is #767676.
  expect(await darkest(page, await picker.screenshot())).toBeGreaterThan(100);
  if (SHOTS !== undefined) {
    await page
      .getByTestId('layer-controls')
      .screenshot({ path: path.join(SHOTS, `image-${test.info().project.name}.png`) });
  }

  const before = await documentText(page);
  const element = await picker.elementHandle();
  /** What the browser's picker sends: `input` for each colour shown, `change` for the choice. */
  const send = (type: 'input' | 'change', hex: string) =>
    picker.evaluate(
      (input: HTMLInputElement, [name, next]) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
        setter.set!.call(input, next);
        input.dispatchEvent(new Event(name!, { bubbles: true }));
      },
      [type, hex],
    );
  await picker.focus();
  await send('input', '#ff8a00');
  await expect(cover).toHaveCount(0);
  await expect(picker).toHaveValue('#ff8a00');
  expect(await picker.evaluate((now, old) => now === old, element)).toBe(true);
  expect(await documentText(page)).toBe(before);

  await send('change', '#ff8a00');
  await expect(field).toHaveValue('#ff8a00');
  await expect(cover).toHaveCount(0);
  expect(await documentText(page)).not.toBe(before);

  await ok(page, { type: 'undo' });
  await expect(cover).toBeVisible();
  await expect(field).toHaveAttribute('placeholder', 'Image');
  expect(await documentText(page)).toBe(before);
  expect(await picker.evaluate((now, old) => now === old, element)).toBe(true);
  expect(errors).toEqual([]);
});
