import { expect, test, type Page } from '@playwright/test';
import type * as EditorCore from '@vector-studio/editor-core';

// V-182 contract (docs/plans/viz-v182-file-previews-contract.md), V182-A6: each row of the studio's
// list of files has a picture of the file. Runs in playwright.v182-file-previews.config.ts.
// V182_SHOTS=<folder> also writes screenshots.

type Held = Readonly<{
  __p5Host: Readonly<{ editor: EditorCore.Editor; persistence: { flush(): Promise<void> } }>;
}>;
const HOOK = '/?test=1&layout=studio&persist=1';
const PREVIEWS = 'vector-studio-next-host-previews';
const SHOTS = process.env.V182_SHOTS;
const GREEN = [43, 138, 62];
const RED = { r: 1, g: 0, b: 0, a: 1 };

const current = (page: Page) => page.getByTestId('files').locator('.vs-file-name');
const dialog = (page: Page) => page.getByTestId('files-dialog');
const rows = (page: Page) => dialog(page).getByRole('listitem');
const row = (page: Page, name: string) =>
  rows(page).filter({ has: page.locator('.vs-file-name', { hasText: new RegExp(`^${name}$`) }) });
const box = (page: Page, name: string) => row(page, name).locator('.vs-file-preview');
const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');
const expectSaved = (page: Page, state: string | RegExp = 'saved') =>
  expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', state);

/** Draws one rectangle with the R tool and the pointer. */
async function draw(page: Page, at = 0) {
  await canvas(page).focus();
  const area = (await canvas(page).boundingBox())!;
  await page.keyboard.press('r');
  await page.mouse.move(area.x + 80 + at, area.y + 80);
  await page.mouse.down();
  await page.mouse.move(area.x + 200 + at, area.y + 160, { steps: 4 });
  await page.mouse.up();
}
async function openList(page: Page) {
  await page.getByTestId('files').click();
  await expect(rows(page).first()).toBeVisible();
}
const closeList = (page: Page) => dialog(page).getByRole('button', { name: 'Close' }).click();

const execute = (page: Page, command: EditorCore.Command) =>
  page.evaluate((text) => {
    // As text, because Playwright's argument type cannot hold a command's.
    const value = JSON.parse(text) as EditorCore.Command;
    const result = (window as unknown as Held).__p5Host.editor.execute(value);
    if (!result.ok) throw new Error(`${result.code} ${result.path}`);
    return result.ids;
  }, JSON.stringify(command));

/** The colour in the middle of a row's picture, and its size in pixels. */
const picture = async (page: Page, name: string) => {
  await expect(box(page, name)).toHaveAttribute('data-preview', 'picture');
  return box(page, name)
    .locator('img')
    .evaluate(async (image: HTMLImageElement) => {
      await image.decode();
      const surface = document.createElement('canvas');
      surface.width = image.naturalWidth;
      surface.height = image.naturalHeight;
      const context = surface.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const { width, height } = surface;
      const at = context.getImageData(width >> 1, height >> 1, 1, 1).data;
      return { width, height, colour: [...at].slice(0, 3) };
    });
};
const near = (actual: readonly number[], wanted: readonly number[]) =>
  wanted.forEach((value, at) => expect(Math.abs(actual[at]! - value)).toBeLessThanOrEqual(3));
const databases = (page: Page) =>
  page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name));
/** How many pictures are stored. Opens the database only once the page has made it. */
const stored = async (page: Page) =>
  (await databases(page)).includes(PREVIEWS)
    ? page.evaluate(
        (name) =>
          new Promise<number>((resolve, reject) => {
            const request = indexedDB.open(name);
            request.onerror = () => reject(new Error('not opened'));
            request.onsuccess = () => {
              const keys = request.result
                .transaction('previews')
                .objectStore('previews')
                .getAllKeys();
              keys.onsuccess = () => {
                request.result.close();
                resolve(keys.result.length);
              };
            };
          }),
        PREVIEWS,
      )
    : 0;

test('V182-A6: each row shows its file, after a reload too, and the picture opens it', async ({
  page,
}) => {
  await page.goto('/');
  await expectSaved(page, 'empty');
  await draw(page);
  await expectSaved(page);
  await page.getByTestId('new-file').click();
  await expect(current(page)).toHaveText('Untitled 2');
  await draw(page);
  // Left at once after an edit, so its picture is made as the file is left.
  await draw(page, 130);
  await page.getByTestId('new-file').click();
  await expect(current(page)).toHaveText('Untitled 3');
  const check = async () => {
    await expect(box(page, 'Untitled 2')).toHaveAttribute('data-preview', 'picture');
    const one = await picture(page, 'Untitled');
    near(one.colour, GREEN);
    expect(one.width / one.height).toBeCloseTo(1.5, 1);
    expect(Math.max(one.width / 192, one.height / 128)).toBe(1);
    // Two rectangles side by side are wider, and nothing is drawn between them.
    const two = await picture(page, 'Untitled 2');
    expect(two.width / two.height).toBeGreaterThan(2.5);
    expect(two.colour).toEqual([0, 0, 0]);
    // An empty page shows its background alone.
    await expect(box(page, 'Untitled 3')).toHaveAttribute('data-preview', 'empty');
    await expect(box(page, 'Untitled 3').locator('img, svg')).toHaveCount(0);
  };
  await openList(page);
  await check();
  await page.reload();
  await expectSaved(page, 'restored');
  await openList(page);
  await check();
  const area = (await box(page, 'Untitled').boundingBox())!;
  expect([area.width, area.height]).toEqual([72, 48]);
  await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
  await expect(dialog(page)).toBeHidden();
  await expect(current(page)).toHaveText('Untitled');
  await expect(page.getByTestId('studio-status')).toContainText('1 layer');
});

test('V182-A6: the picture of the current file follows its last edit', async ({ page }) => {
  await page.goto(HOOK);
  await expectSaved(page, 'empty');
  await execute(page, {
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 300, height: 100 },
  });
  await openList(page);
  near((await picture(page, 'Untitled')).colour, GREEN);
  await closeList(page);
  const [id] = await page.evaluate(
    () =>
      (window as unknown as Held).__p5Host.editor.getSnapshot().document.pages[0]!
        .children as string[],
  );
  await execute(page, { type: 'setStyle', ids: [id!], style: { fill: RED } });
  await openList(page);
  await expect.poll(async () => (await picture(page, 'Untitled')).colour).toEqual([255, 0, 0]);
});

test('V182-A6: a file without a picture has the page symbol, and a picture once opened', async ({
  page,
}) => {
  await page.goto('/');
  await expectSaved(page, 'empty');
  await draw(page);
  await page.getByTestId('new-file').click();
  await expect(current(page)).toHaveText('Untitled 2');
  await draw(page);
  await expectSaved(page);
  // As every file is on the first visit after the change: stored, and no previews anywhere.
  const url = page.url();
  await page.goto('about:blank');
  await page.goto(new URL('/m1-containers.json', url).href);
  await page.evaluate(
    (name) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(new Error('not deleted'));
      }),
    PREVIEWS,
  );
  await page.goto(url);
  await expectSaved(page, 'restored');
  await openList(page);
  await expect(box(page, 'Untitled')).toHaveAttribute('data-preview', 'none');
  await expect(box(page, 'Untitled').locator('svg')).toBeVisible();
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/symbol.png` });
  await row(page, 'Untitled').locator('.vs-file-open').click();
  await expect(current(page)).toHaveText('Untitled');
  // Nothing is done; the pause makes it.
  // The picture of the file just left is painted in a task of its own, a moment after the switch.
  await expect.poll(() => stored(page)).toBe(1);
  await expect.poll(() => stored(page), { timeout: 15_000 }).toBe(2);
});

test('V182-A6: Delete takes the picture, Undo brings it back, and names stay as they were', async ({
  page,
}) => {
  await page.goto('/');
  await expectSaved(page, 'empty');
  await draw(page);
  await page.getByTestId('new-file').click();
  await expect(current(page)).toHaveText('Untitled 2');
  await openList(page);
  await picture(page, 'Untitled');
  const names = await row(page, 'Untitled')
    .getByRole('button')
    .evaluateAll((all) => all.map((each) => each.getAttribute('aria-label') ?? each.textContent));
  expect(names[0]).toMatch(/^Untitled.+\d/);
  expect(names.slice(1)).toEqual(['Rename Untitled', 'Delete Untitled']);
  await expect(dialog(page).getByRole('img')).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Rename Untitled', exact: true }).click();
  const renamed = rows(page).filter({ has: page.getByRole('textbox') });
  await expect(renamed.locator('.vs-file-preview img')).toBeVisible();
  await page.keyboard.press('Escape');
  await dialog(page).getByRole('button', { name: 'Delete Untitled', exact: true }).click();
  const asked = rows(page).filter({ has: page.getByRole('button', { name: 'Keep' }) });
  await expect(asked.locator('.vs-file-preview img')).toBeVisible();
  await asked.getByRole('button', { name: 'Delete' }).click();
  await expect(rows(page)).toHaveCount(1);
  await dialog(page).getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toHaveCount(2);
  near((await picture(page, 'Untitled')).colour, GREEN);
  await closeList(page);
  // From the store, not from memory.
  await page.reload();
  await expectSaved(page, /restored|saved|empty/);
  await openList(page);
  near((await picture(page, 'Untitled')).colour, GREEN);
});

test('V182-A6: a file with a photo', async ({ page }) => {
  await page.goto(HOOK);
  await expectSaved(page, 'empty');
  await page.evaluate(async () => {
    const surface = new OffscreenCanvas(3000, 1500);
    const context = surface.getContext('2d')!;
    context.fillStyle = '#2040c0';
    context.fillRect(0, 0, 3000, 1500);
    const bytes = new Uint8Array(await (await surface.convertToBlob()).arrayBuffer());
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const result = (window as unknown as Held).__p5Host.editor.execute({
      type: 'insertImages',
      assets: [
        {
          key: [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
          mimeType: 'image/png',
          width: 3000,
          height: 1500,
          data: btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')),
        },
      ],
      at: { x: 0, y: 0 },
    });
    if (!result.ok) throw new Error(result.code);
  });
  await openList(page);
  const { width, height, colour } = await picture(page, 'Untitled');
  expect([width, height]).toEqual([192, 96]);
  near(colour, [32, 64, 192]);
});

for (const fault of ['refuses', 'never ends'] as const) {
  test(`V182-A4: the rows show and work while the browser ${fault} every save`, async ({
    page,
  }) => {
    await page.goto('/');
    await expectSaved(page, 'empty');
    await draw(page);
    await page.getByTestId('new-file').click();
    await expect(current(page)).toHaveText('Untitled 2');
    await draw(page);
    await expectSaved(page);
    // The picture of the file just left is stored a moment after the switch: before the fault.
    await expect.poll(() => stored(page)).toBe(1);
    await page.evaluate((how) => {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- called with its database below
      const original = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (this: IDBDatabase, names, mode, options) {
        if (mode === 'readwrite' && how === 'refuses') throw new Error('no room');
        const tx = original.call(this, names, mode, options);
        // The store is never told that its save has ended.
        if (mode === 'readwrite') Object.defineProperty(tx, 'oncomplete', { set: () => {} });
        return tx;
      };
    }, fault);
    await draw(page, 130);
    await openList(page);
    await expect(rows(page)).toHaveCount(2);
    if (fault === 'refuses') await expectSaved(page, 'error');
    near((await picture(page, 'Untitled')).colour, GREEN);
    await expect(dialog(page).getByRole('status')).toHaveText('');
    if (fault === 'refuses') {
      await row(page, 'Untitled').locator('.vs-file-open').click();
      await expect(page.getByTestId('leave-dialog')).toBeVisible();
    } else {
      await closeList(page);
      await expect(dialog(page)).toBeHidden();
    }
  });
}

for (const url of ['/?persist=0', '/?test=1', '/?test=1&persist=1']) {
  test(`V182-A6: ${url} keeps no previews`, async ({ page }) => {
    await page.goto(url);
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.waitForTimeout(6_500);
    expect(await databases(page)).not.toContain(PREVIEWS);
  });
}

for (const theme of ['light', 'dark']) {
  test(`V182-A6: the list in Korean, ${theme}`, async ({ page }, testInfo) => {
    await page.addInitScript(
      (value) =>
        localStorage.setItem(
          'vector-studio-next-host:preferences',
          JSON.stringify({ version: 1, locale: 'ko', theme: value }),
        ),
      theme,
    );
    await page.goto(`${HOOK}&lang=ko&theme=${theme}`);
    await expectSaved(page, 'empty');
    for (let at = 0; at < 3; at += 1) {
      await execute(page, {
        type: at === 1 ? 'createEllipse' : 'createRectangle',
        frame: { x: 0, y: 0, width: 200, height: 100 + at * 150 },
      });
      await expectSaved(page);
      if (at < 2) await page.getByTestId('new-file').click();
      if (at < 2) await expect(current(page)).toHaveText(`Untitled ${at + 2}`);
    }
    await openList(page);
    await expect(page.getByRole('heading', { name: '이 브라우저에 저장된 파일' })).toBeVisible();
    for (const name of ['Untitled', 'Untitled 2', 'Untitled 3']) await picture(page, name);
    const list = dialog(page).locator('ul');
    expect(await list.evaluate((each) => each.scrollWidth - each.clientWidth)).toBe(0);
    const body = await page.screenshot(
      SHOTS === undefined ? {} : { path: `${SHOTS}/list-ko-${theme}.png` },
    );
    await testInfo.attach(theme, { body, contentType: 'image/png' });
  });
}
