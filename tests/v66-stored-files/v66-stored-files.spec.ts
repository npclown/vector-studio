import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

// V-66 contract (docs/plans/viz-v66-stored-files-contract.md), V66-A7: the studio keeps several
// files in the browser and reopens each at its last view. Runs in playwright.v66-stored-files.config.ts.

const persist = (page: Page) => page.getByTestId('studio-persist');
const current = (page: Page) => page.getByTestId('files').locator('.vs-file-name');
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Files in this browser' });
const row = (page: Page, name: string) =>
  dialog(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: `Rename ${name}`, exact: true }) });
const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');

const expectPersist = (page: Page, state: string) =>
  expect(persist(page)).toHaveAttribute('data-persist', state);

const expectLayers = (page: Page, count: number) =>
  expect(page.getByTestId('studio-status')).toContainText(
    `${count} ${count === 1 ? 'layer' : 'layers'}`,
  );

/** Draws one rectangle with the R tool and the pointer, at an offset of `at` px. */
async function draw(page: Page, at = 0) {
  await canvas(page).focus();
  const box = (await canvas(page).boundingBox())!;
  await page.keyboard.press('r');
  await page.mouse.move(box.x + 80 + at, box.y + 80 + at);
  await page.mouse.down();
  await page.mouse.move(box.x + 160 + at, box.y + 160 + at, { steps: 4 });
  await page.mouse.up();
}

async function openList(page: Page) {
  await page.getByTestId('files').click();
  await expect(dialog(page).getByRole('listitem').first()).toBeVisible();
}

async function choose(page: Page, name: string) {
  await openList(page);
  await row(page, name).locator('.vs-file-open').click();
  await expect(dialog(page)).toBeHidden();
}

/** Loads the studio with one shape in "Untitled" and two in "Untitled 2", which is on screen. */
async function twoFiles(page: Page, url = '/') {
  await page.goto(url);
  await expectPersist(page, 'empty');
  await draw(page);
  await expectPersist(page, 'saved');
  await page.getByTestId('new-file').click();
  await expect(current(page)).toHaveText('Untitled 2');
  await expectLayers(page, 0);
  await draw(page);
  await draw(page, 100);
  await expectLayers(page, 2);
}

/** Records the prompts and accepts them. */
function prompts(page: Page): string[] {
  const seen: string[] = [];
  page.on('dialog', (prompt) => {
    seen.push(prompt.type());
    void prompt.accept();
  });
  return seen;
}

test('V66-A7: a new file keeps the last one, which the list opens again', async ({
  page,
}, testInfo) => {
  await twoFiles(page);
  await openList(page);
  await expect(dialog(page).getByRole('listitem')).toHaveCount(2);
  await expect(row(page, 'Untitled 2')).toContainText('Open now');
  await expect(
    row(page, 'Untitled 2').getByRole('button', { name: 'Delete Untitled 2' }),
  ).toBeDisabled();
  await testInfo.attach('dialog', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
  await row(page, 'Untitled').locator('.vs-file-open').click();
  await expect(dialog(page)).toBeHidden();
  await expect(current(page)).toHaveText('Untitled');
  await expectLayers(page, 1);
  await expect(canvas(page)).toBeFocused();
  await choose(page, 'Untitled 2');
  await expectLayers(page, 2);
  // The current file is only closed over.
  await choose(page, 'Untitled 2');
  await expectLayers(page, 2);
});

type Hook = {
  editor: { getSnapshot(): { viewport: { position: { x: number; y: number }; zoom: number } } };
  persistence: { flush(): Promise<void> };
};
const viewport = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().viewport,
  );

test('V66-A7: a reload right after a move comes back to the same place', async ({ page }) => {
  // The view's timer (200 ms) never fires here, so only leaving the page records it.
  await page.addInitScript(() => {
    const original = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...rest: unknown[]) =>
      ms === 200 ? 0 : original(fn, ms, ...rest)) as typeof window.setTimeout;
  });
  // With the test hook, which reads the camera.
  await twoFiles(page, '/?test=1&layout=studio&persist=1');
  await page.evaluate(() => (window as unknown as { __p5Host: Hook }).__p5Host.persistence.flush());
  const seen = prompts(page);
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -240);
  await page.keyboard.up('Control');
  await page.mouse.wheel(90, 130);
  await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThan(1);
  await expect.poll(async () => (await viewport(page)).position.y).toBeGreaterThan(50);
  const shown = await viewport(page);
  await page.reload();
  await expectPersist(page, 'restored');
  expect(seen).toEqual([]);
  await expect(current(page)).toHaveText('Untitled 2');
  expect(await viewport(page)).toEqual(shown);
  // The first file has its own view, and coming back finds this one again.
  await choose(page, 'Untitled');
  expect(await viewport(page)).toEqual({ position: { x: 0, y: 0 }, zoom: 1 });
  await choose(page, 'Untitled 2');
  expect(await viewport(page)).toEqual(shown);
});

test('V-128: a reload right after a page change opens the same page, without a question', async ({
  page,
}) => {
  await page.goto('/');
  await expectPersist(page, 'empty');
  const pages = page.getByTestId('pages');
  const button = (name: string) => pages.getByRole('button', { name, exact: true });
  await draw(page);
  await page.getByTestId('add-page').click();
  await expect(button('Page 2')).toHaveAttribute('aria-pressed', 'true');
  await button('Page 1').click();
  await expect(button('Page 1')).toHaveAttribute('aria-pressed', 'true');
  await expectPersist(page, 'saved');
  // The entry holds page 1 and no save is waiting.
  await page.waitForTimeout(1500);
  const seen = prompts(page);
  // No timer runs from here on, so only the save on leaving the page could still write the entry.
  await page.evaluate(() => {
    window.setTimeout = (() => 0) as unknown as typeof window.setTimeout;
  });
  await button('Page 2').click();
  await page.reload();
  await expectPersist(page, 'restored');
  await expect(button('Page 2')).toHaveAttribute('aria-pressed', 'true');
  expect(seen).toEqual([]);
  // Both ways, and with nothing but the reload after the press.
  await button('Page 1').click();
  await page.reload();
  await expectPersist(page, 'restored');
  await expect(button('Page 1')).toHaveAttribute('aria-pressed', 'true');
  await expectLayers(page, 1);
  expect(seen).toEqual([]);
});

test('V66-A7: a name lasts, and Escape in the field keeps the dialog open', async ({ page }) => {
  await twoFiles(page);
  await openList(page);
  const field = dialog(page).getByRole('textbox', { name: 'file name' });
  await row(page, 'Untitled 2').getByRole('button', { name: 'Rename Untitled 2' }).click();
  await field.fill('Wrong');
  await field.press('Escape');
  await expect(dialog(page)).toBeVisible();
  const rename = row(page, 'Untitled 2').getByRole('button', { name: 'Rename Untitled 2' });
  await expect(rename).toBeFocused();
  await rename.press('Enter');
  await field.fill('Poster');
  await field.press('Enter');
  await expect(row(page, 'Poster')).toBeVisible();
  await expect(current(page)).toHaveText('Poster');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expectPersist(page, 'saved');
  await page.waitForTimeout(700);
  await page.reload();
  await expectPersist(page, 'restored');
  await expect(current(page)).toHaveText('Poster');
  await expectLayers(page, 2);
});

test('V66-H7: a held Enter opens the dialogs and presses nothing in them', async ({ page }) => {
  await twoFiles(page);
  const downloads: unknown[] = [];
  page.on('download', (download) => downloads.push(download));
  const hold = async () => {
    for (let press = 0; press < 4; press += 1) {
      await page.keyboard.down('Enter');
      await page.waitForTimeout(100);
    }
    await page.keyboard.up('Enter');
  };
  await page.getByTestId('files').focus();
  await hold();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  // Another version of the stored file makes the next save a conflict.
  await page.waitForTimeout(700);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const opening = indexedDB.open('vector-studio-next-host');
        opening.onsuccess = () => {
          const tx = opening.result.transaction('envelopes', 'readwrite');
          const key = sessionStorage.getItem('vector-studio-next-host:tab-file')!;
          tx.objectStore('envelopes').put('{}', key);
          tx.oncomplete = () => {
            opening.result.close();
            resolve();
          };
        };
      }),
  );
  await draw(page, 150);
  await expect(persist(page)).toHaveAttribute('data-code', 'persistence.conflict');
  await page.getByTestId('new-file').focus();
  await hold();
  await expect(page.getByRole('dialog', { name: 'Leave without saving?' })).toBeVisible();
  expect(downloads).toEqual([]);
});

test('V66-A7: a deleted file is gone, after a question', async ({ page }) => {
  await twoFiles(page);
  await openList(page);
  const remove = row(page, 'Untitled').getByRole('button', { name: 'Delete Untitled' });
  await remove.click();
  await expect(dialog(page)).toContainText('Delete “Untitled”?');
  await expect(dialog(page)).not.toContainText('cannot be undone');
  await expect(dialog(page).getByRole('button', { name: 'Keep' })).toBeFocused();
  await dialog(page).getByRole('button', { name: 'Keep' }).click();
  await expect(remove).toBeFocused();
  await remove.click();
  await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog(page).getByRole('listitem')).toHaveCount(1);
  await expect(dialog(page)).toContainText('Deleted “Untitled”.');
  await expect(dialog(page).getByRole('button', { name: 'Undo' })).toBeFocused();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(700);
  await page.reload();
  await expectPersist(page, 'restored');
  await openList(page);
  await expect(dialog(page).getByRole('listitem')).toHaveCount(1);
  await expectLayers(page, 2);
});

test('V76-A3: a delete can be undone until the list closes', async ({ page }, testInfo) => {
  await twoFiles(page);
  await openList(page);
  const remove = row(page, 'Untitled').getByRole('button', { name: 'Delete Untitled' });
  const undo = dialog(page).getByRole('button', { name: 'Undo' });
  const erase = async () => {
    await remove.click();
    await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(undo).toBeFocused();
  };
  await erase();
  await testInfo.attach('undo', { body: await page.screenshot(), contentType: 'image/png' });
  await undo.press('Enter');
  await expect(remove).toBeFocused();
  await expect(undo).toHaveCount(0);
  await row(page, 'Untitled').locator('.vs-file-open').click();
  await expect(current(page)).toHaveText('Untitled');
  await expectLayers(page, 1);
  await choose(page, 'Untitled 2');
  await openList(page);
  await erase();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await openList(page);
  await expect(dialog(page).getByRole('listitem')).toHaveCount(1);
  await expect(undo).toHaveCount(0);
});

/** Replaces the entry of the first file, as another tab would. */
const store = (page: Page, text: string) =>
  page.evaluate(
    (value) =>
      new Promise<void>((resolve) => {
        const opening = indexedDB.open('vector-studio-next-host');
        opening.onsuccess = () => {
          const tx = opening.result.transaction('envelopes', 'readwrite');
          tx.objectStore('envelopes').put(value, 'default');
          tx.oncomplete = () => {
            opening.result.close();
            resolve();
          };
        };
      }),
    text,
  );

/** Makes the next write of the first file's entry or record fail; other files' writes go on. */
const refuseOnce = (page: Page, type: 'IDBObjectStore' | 'Storage', method: 'put' | 'setItem') =>
  page.evaluate(
    ([typeName, name]) => {
      const { prototype } = window[typeName] as unknown as {
        prototype: Record<string, (...args: unknown[]) => unknown>;
      };
      const original = prototype[name]!;
      prototype[name] = function (this: unknown, ...args: unknown[]) {
        const key = String(name === 'put' ? args[1] : args[0]);
        if (key !== 'default' && !key.endsWith(':default')) return original.apply(this, args);
        prototype[name] = original;
        throw new Error('QuotaExceededError');
      };
    },
    [type, method] as const,
  );

test('V76-A3: an undo that fails says so, and stays while it can work', async ({ page }) => {
  await twoFiles(page);
  await expectPersist(page, 'saved');
  await openList(page);
  const remove = row(page, 'Untitled').getByRole('button', { name: 'Delete Untitled' });
  const confirm = dialog(page).getByRole('button', { name: 'Delete', exact: true });
  const undo = dialog(page).getByRole('button', { name: 'Undo' });
  const status = dialog(page).getByRole('status');
  await remove.click();
  await confirm.dblclick();
  await expect(undo).toBeFocused();
  // Undo outlasts a rename.
  await row(page, 'Untitled 2').getByRole('button', { name: 'Rename Untitled 2' }).click();
  await page.keyboard.press('Escape');
  await expect(undo).toBeVisible();
  // A write that fails leaves Undo in place.
  await refuseOnce(page, 'IDBObjectStore', 'put');
  await undo.click();
  await expect(status).toContainText('persistence.write-failed');
  await expect(undo).toBeVisible();
  // A refused record brings the file back without its name.
  await refuseOnce(page, 'Storage', 'setItem');
  await undo.click();
  await expect(status).toContainText('back as “Untitled”');
  await expect(remove).toBeFocused();
  // Another tab stores the file again: its version stays and Undo goes.
  await remove.click();
  await confirm.click();
  await expect(undo).toBeFocused();
  await store(page, 'not json');
  await undo.click();
  await expect(status).toHaveText('Another tab has stored this file again. That version was kept.');
  await expect(undo).toHaveCount(0);
  await expect(remove).toBeFocused();
  // That one cannot be read, so its delete is final.
  await remove.click();
  await expect(dialog(page)).toContainText('Delete “Untitled”? This cannot be undone.');
  await confirm.click();
  await expect(dialog(page).getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(dialog(page).getByRole('listitem')).toHaveCount(1);
  await expect(undo).toHaveCount(0);
});

test('V76-A3: a delete that ends after the list closed offers no undo', async ({ page }) => {
  await twoFiles(page);
  await openList(page);
  await row(page, 'Untitled').getByRole('button', { name: 'Delete Untitled' }).click();
  await dialog(page)
    .getByRole('button', { name: 'Delete', exact: true })
    .evaluate((button: HTMLElement) => {
      button.click();
      button.closest('dialog')!.close();
    });
  await expect(dialog(page)).toBeHidden();
  await openList(page);
  await expect(dialog(page).getByRole('listitem')).toHaveCount(1);
  await expect(dialog(page).getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('V76-A3: a saved file carries the name, and opening it takes the name', async ({ page }) => {
  await twoFiles(page);
  await openList(page);
  await row(page, 'Untitled 2').getByRole('button', { name: 'Rename Untitled 2' }).click();
  const field = dialog(page).getByRole('textbox', { name: 'file name' });
  await field.fill('포스터 A');
  await field.press('Enter');
  await expect(current(page)).toHaveText('포스터 A');
  await page.keyboard.press('Escape');
  const downloading = page.waitForEvent('download');
  await page.getByTestId('save-file').click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('포스터 A.vstudio.json');
  await page.getByTestId('open-file').setInputFiles({
    name: download.suggestedFilename(),
    mimeType: 'application/json',
    buffer: await readFile(await download.path()),
  });
  await expect(current(page)).toHaveText('포스터 A 2');
  await expectLayers(page, 2);
});

test('V76-A3: without stored files the download keeps its fixed name', async ({ page }) => {
  await page.goto('/?persist=0');
  const downloading = page.waitForEvent('download');
  await page.getByTestId('save-file').click();
  expect((await downloading).suggestedFilename()).toBe('document.vstudio.json');
});

test('V66-A7: "Open file" adds a file', async ({ page }) => {
  await twoFiles(page);
  const downloading = page.waitForEvent('download');
  await page.getByTestId('save-file').click();
  const buffer = await readFile(await (await downloading).path());
  await page.getByTestId('open-file').setInputFiles({
    name: 'Logo.vstudio.json',
    mimeType: 'application/json',
    buffer,
  });
  await expect(current(page)).toHaveText('Logo');
  await expect(page.getByTestId('studio-status')).toContainText('File opened');
  await expectLayers(page, 2);
  await openList(page);
  await expect(dialog(page).getByRole('listitem')).toHaveCount(3);
});

test('V66-A7: a conflict asks before the list leaves the file', async ({ page, context }) => {
  await twoFiles(page);
  await page.waitForTimeout(700);
  const other = await context.newPage();
  await other.goto('/');
  await expectPersist(other, 'restored');
  await expect(current(other)).toHaveText('Untitled 2');
  await draw(other, 200);
  await expectPersist(other, 'saved');
  await page.bringToFront();
  await draw(page, 150);
  await expect(persist(page)).toHaveAttribute('data-code', 'persistence.conflict');
  await openList(page);
  await row(page, 'Untitled').locator('.vs-file-open').click();
  const question = page.getByRole('dialog', { name: 'Leave without saving?' });
  await expect(question).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  const downloading = page.waitForEvent('download');
  await question.getByRole('button', { name: 'Save file' }).click();
  expect((await downloading).suggestedFilename()).toBe('Untitled 2.vstudio.json');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expectLayers(page, 3);
  await expect(canvas(page)).toBeFocused();
  await openList(page);
  await row(page, 'Untitled').locator('.vs-file-open').click();
  await question.getByRole('button', { name: 'Leave' }).click();
  await expectLayers(page, 1);
  await expect(canvas(page)).toBeFocused();
});

test('V66-H4: no "File" section where nothing is stored', async ({ page }) => {
  for (const query of ['?persist=0', '?test=1&persist=1']) {
    await page.goto(`/${query}`);
    await expect(page.getByTestId('save-file')).toBeVisible();
    await expect(page.getByTestId('files')).toHaveCount(0);
  }
});
