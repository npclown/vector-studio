import { expect, test } from '@playwright/test';
import { readClipboard, writeClipboard } from '../support/clipboard-keeper';

// V-104 contract, V104-T1: the clipboard keeper puts back plain text, HTML and a PNG image.
// The test itself replaces the clipboard without keeping it, so it runs only in the headless
// smoke project (M8_NEXT_HOST_CHROMIUM), whose clipboard is the container's.

test('V104-T1 the keeper restores text, HTML and an image', async ({ page, context, baseURL }) => {
  test.skip(process.env.M8_NEXT_HOST_CHROMIUM === undefined, 'replaces the clipboard unkept');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL! });
  await page.route('**/__keeper-test', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>keeper test</title>' }),
  );
  await page.goto('/__keeper-test');
  const text = () => page.evaluate(() => navigator.clipboard.readText());

  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(3, 2);
    canvas.getContext('2d')!.fillRect(0, 0, 3, 2);
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob(['kept text'], { type: 'text/plain' }),
        'text/html': new Blob(['<b>kept</b>'], { type: 'text/html' }),
        'image/png': await canvas.convertToBlob({ type: 'image/png' }),
      }),
    ]);
  });
  const kept = await readClipboard(page);
  expect(Object.keys(kept[0]!).sort()).toEqual(['image/png', 'text/html', 'text/plain']);
  await page.evaluate(() => navigator.clipboard.writeText('overwritten'));
  expect(await text()).toBe('overwritten');
  await writeClipboard(page, kept);
  expect(await text()).toBe('kept text');
  const again = await readClipboard(page);
  expect(again[0]!['text/plain']).toBe(kept[0]!['text/plain']);
  expect(again[0]!['text/html']).toBe(kept[0]!['text/html']);
  const size = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const bitmap = await createImageBitmap(await item!.getType('image/png'));
    return [bitmap.width, bitmap.height];
  });
  expect(size).toEqual([3, 2]);

  // An empty clipboard comes back as empty text.
  await writeClipboard(page, []);
  expect(await text()).toBe('');
});
