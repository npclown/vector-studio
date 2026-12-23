import type { Command, DocumentV8, Editor } from '@vector-studio/editor-core';
import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

// V-55 contract (docs/plans/viz-v55-duplicate-page-contract.md), V55-A6: the studio's "duplicate
// page" button. Runs in playwright.v55-duplicate-page.config.ts.

type Hook = Readonly<{ editor: Editor }>;

const canvasOf = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');
const persist = (page: Page) => page.getByTestId('studio-persist');
const pageRows = (page: Page) => page.getByTestId('pages').getByRole('button');
const layerRows = (page: Page) => page.locator('[data-testid^="layer-name-"]');
const duplicate = (page: Page) => page.getByTestId('duplicate-page');

/** Draws one rectangle with the R tool and the pointer. */
async function draw(page: Page, at: number) {
  await canvasOf(page).focus();
  const box = (await canvasOf(page).boundingBox())!;
  await page.keyboard.press('r');
  await page.mouse.move(box.x + 80 + at, box.y + 80 + at);
  await page.mouse.down();
  await page.mouse.move(box.x + 160 + at, box.y + 160 + at, { steps: 4 });
  await page.mouse.up();
}

/** The document as last stored by the studio's autosave, or null before the first save. */
const stored = (page: Page): Promise<DocumentV8 | null> =>
  page.evaluate(
    () =>
      new Promise<DocumentV8 | null>((resolve) => {
        const opening = indexedDB.open('vector-studio-next-host');
        opening.onsuccess = () => {
          const read = opening.result
            .transaction('envelopes')
            .objectStore('envelopes')
            .get('default');
          read.onsuccess = () => {
            opening.result.close();
            const text = read.result as string | undefined;
            resolve(
              text === undefined ? null : (JSON.parse(text) as { document: DocumentV8 }).document,
            );
          };
        };
      }),
  );

/** Each page's name with the x of its layers, from the store. */
const pagesOf = async (page: Page) => {
  const document = await stored(page);
  return (document?.pages ?? []).map((entry) => [
    entry.name,
    entry.children.map((id) => Math.round(document!.nodes[id]!.frame.x)),
  ]);
};

test('V55-A6: a page is duplicated with its layers, undone, redone and restored', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(persist(page)).toHaveAttribute('data-persist', 'empty');
  await draw(page, 0);
  await draw(page, 120);
  await page.getByTestId('add-page').click();
  await pageRows(page).first().click();
  await expect(layerRows(page)).toHaveCount(2);
  await expect.poll(async () => (await pagesOf(page)).length).toBe(2);
  const [[, xs]] = (await pagesOf(page)) as [[string, number[]]];

  await duplicate(page).click();
  await expect(pageRows(page)).toHaveText(['Page 1', 'Page 1 copy', 'Page 2']);
  await expect(pageRows(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(layerRows(page)).toHaveCount(2);

  // Move a layer of the copy by the keyboard; the original page keeps its own.
  await layerRows(page).first().click();
  await canvasOf(page).focus();
  await page.keyboard.press('Shift+ArrowRight');
  const moved = [
    ['Page 1', xs],
    ['Page 1 copy', [xs[0], xs[1]! + 10]],
    ['Page 2', []],
  ];
  await expect.poll(() => pagesOf(page)).toEqual(moved);

  await page.keyboard.press('Control+z');
  await expect(pageRows(page)).toHaveCount(3);
  await page.keyboard.press('Control+z');
  await expect(pageRows(page)).toHaveText(['Page 1', 'Page 2']);
  await expect(pageRows(page).first()).toHaveAttribute('aria-pressed', 'true');
  await expect(layerRows(page)).toHaveCount(2);
  await expect.poll(async () => (await pagesOf(page)).length).toBe(2);

  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => pagesOf(page)).toEqual(moved);
  await expect(persist(page)).toHaveAttribute('data-persist', 'saved');
  await page.reload();
  await expect(pageRows(page)).toHaveText(['Page 1', 'Page 1 copy', 'Page 2']);
  await pageRows(page).nth(1).click();
  await expect(layerRows(page)).toHaveCount(2);
  await layerRows(page).first().click();
  const x = page.getByTestId('property-panel').getByRole('textbox', { name: 'X', exact: true });
  await expect.poll(async () => Math.round(Number(await x.inputValue()))).toBe(xs[1]! + 10);
  expect(errors).toEqual([]);
});

test('V55-A6: the copy draws as the original does', async ({ page }, info) => {
  test.skip(info.project.name === 'smoke', 'needs WebGPU pixels');
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  const run = async (command: Command) => {
    const code = await page.evaluate((text: string) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const result = editor.execute(JSON.parse(text) as Command);
      return result.ok ? '' : result.code;
    }, JSON.stringify(command));
    expect(code, command.type).toBe('');
  };
  const red = { r: 1, g: 0, b: 0, a: 1 };
  const frame = { x: 40, y: 40, width: 200, height: 120 };
  await run({ type: 'createRectangle', frame, fill: red, stroke: null, rotation: 0.3 });
  await run({ type: 'createEllipse', frame: { ...frame, x: 160 }, stroke: null });
  await run({ type: 'setSelection', ids: [] });
  let last: Buffer = Buffer.alloc(0);
  const shot = async () => {
    await page.getByRole('heading', { name: 'Pages' }).hover();
    last = await canvasOf(page).screenshot();
    return createHash('sha256').update(last).digest('hex');
  };

  // The page is grey until the renderer is ready, about 8 s on the reference PC.
  const redAt = async () => {
    const box = (await canvasOf(page).boundingBox())!;
    const point = await page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { position, zoom } = editor.getSnapshot().viewport;
      return { x: (100 - position.x) * zoom, y: (100 - position.y) * zoom };
    });
    const clip = { x: box.x + point.x, y: box.y + point.y, width: 1, height: 1 };
    const data = (await page.screenshot({ clip })).toString('base64');
    return page.evaluate(async (source) => {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const context = document.createElement('canvas').getContext('2d')!;
      context.drawImage(image, 0, 0);
      const [r, g] = context.getImageData(0, 0, 1, 1).data;
      return r! > 200 && g! < 60;
    }, data);
  };
  await expect.poll(redAt, { timeout: 30_000 }).toBe(true);
  const original = await shot();
  await info.attach('original.png', { body: last, contentType: 'image/png' });

  await page.getByTestId('add-page').click();
  await pageRows(page).first().click();
  await duplicate(page).click();
  await expect(pageRows(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(layerRows(page)).toHaveCount(2);
  // Through the empty page, so the copy's pixels cannot be the original's left over.
  await pageRows(page).nth(2).click();
  await expect(layerRows(page)).toHaveCount(0);
  await expect.poll(shot, { timeout: 15_000 }).not.toBe(original);
  await pageRows(page).nth(1).click();
  try {
    await expect.poll(shot, { timeout: 15_000 }).toBe(original);
  } finally {
    await info.attach('copy.png', { body: last, contentType: 'image/png' });
  }
});
