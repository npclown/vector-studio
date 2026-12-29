import { expect, test } from '@playwright/test';
import { keepClipboard, restoreClipboard } from '../support/clipboard-keeper';

// V-104 contract, V104-T1: the clipboard keeper puts back plain text, HTML and a PNG image.
// The test itself replaces the clipboard without keeping it, so it runs only in the headless
// smoke project (M8_NEXT_HOST_CHROMIUM), whose clipboard is the container's, and never on
// Windows.

test('V104-T1 the keeper restores text, HTML and an image', async ({ page, context, baseURL }) => {
  test.skip(
    process.env.M8_NEXT_HOST_CHROMIUM === undefined || process.platform === 'win32',
    'replaces the clipboard unkept',
  );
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
  const html = () =>
    page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      return (await item!.getType('text/html')).text();
    });
  const keptHtml = await html();
  // Only types and sizes come back to the test process.
  const kept = await keepClipboard(page);
  expect(kept.map((entry) => entry.replace(/ \(\d+ bytes\)$/u, '')).sort()).toEqual([
    'image/png',
    'text/html',
    'text/plain',
  ]);
  expect(kept).toContain('text/plain (9 bytes)');
  await page.evaluate(() => navigator.clipboard.writeText('overwritten'));
  expect(await text()).toBe('overwritten');
  await restoreClipboard(page);
  expect(await text()).toBe('kept text');
  expect(await html()).toBe(keptHtml);
  const size = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const bitmap = await createImageBitmap(await item!.getType('image/png'));
    return [bitmap.width, bitmap.height];
  });
  expect(size).toEqual([3, 2]);

  // After a first read that found nothing or only empty text, as on a locked Windows screen, the
  // clipboard is left alone: what it holds by then may be its owner's.
  for (const found of [[], ['']]) {
    await page.evaluate((texts) => {
      navigator.clipboard.read = () =>
        Promise.resolve(
          texts.map((value) => new ClipboardItem({ 'text/plain': new Blob([value]) })),
        );
    }, found);
    expect(await keepClipboard(page)).toEqual([]);
    await page.evaluate(() => navigator.clipboard.writeText('copied since'));
    await restoreClipboard(page);
    expect(await text()).toBe('copied since');
  }
});
