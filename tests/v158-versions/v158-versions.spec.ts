import { readFile } from 'node:fs/promises';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

// V-158 contract (docs/plans/viz-v158-named-versions-contract.md), V158-A10 and A11: the studio's
// "Version history" dialog, with real mouse and keyboard input on the page only. Runs in
// playwright.v158-versions.config.ts.

const NOT_SAVING =
  'Changes to this file are not being saved in this browser, so versions cannot be added or restored.';
const NO_ROOM =
  'The browser does not have enough room for this version. Delete versions or save the file to disk.';
const NEWER = 'Saved by a newer version of Vector Studio';
const ALL = ['Restore', 'Open as new file', 'Save as file', 'Rename', 'Delete'];

const persist = (page: Page) => page.getByTestId('studio-persist');
const current = (page: Page) => page.getByTestId('files').locator('.vs-file-name');
const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');
const undo = (page: Page) =>
  page.getByRole('toolbar').getByRole('button', { name: /^undo/iu, includeHidden: true });
const history = (page: Page) => page.getByTestId('version-history');
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Version history' });
const rows = (page: Page) => dialog(page).getByRole('listitem');
const status = (page: Page) => dialog(page).getByRole('status');
const button = (page: Page, name: string) =>
  dialog(page).getByRole('button', { name, exact: true });
const field = (page: Page) => dialog(page).getByRole('textbox', { name: 'Version name' });
const filesDialog = (page: Page) => page.getByRole('dialog', { name: 'Files in this browser' });
const fileRow = (page: Page, name: string) =>
  filesDialog(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: `Rename ${name}`, exact: true }) });
const leave = (page: Page) => page.getByRole('dialog', { name: 'Leave without saving?' });

const expectPersist = (page: Page, state: string) =>
  expect(persist(page)).toHaveAttribute('data-persist', state);
/** The page's layers, top first, as the layer list names them. */
const expectLayers = (page: Page, names: readonly string[]) =>
  expect(page.locator('[data-testid^="layer-name-"]')).toHaveText([...names]);
/** The names of the versions, newest first. */
const expectVersions = (page: Page, names: readonly string[]) =>
  expect(rows(page).locator('.vs-file-name')).toHaveText([...names]);

async function draw(page: Page, key: 'r' | 'o' | 'l', at = 0) {
  await canvas(page).focus();
  const box = (await canvas(page).boundingBox())!;
  await page.keyboard.press(key);
  await page.mouse.move(box.x + 80 + at, box.y + 80 + at);
  await page.mouse.down();
  await page.mouse.move(box.x + 160 + at, box.y + 150 + at, { steps: 4 });
  await page.mouse.up();
}

async function open(page: Page, url = '/') {
  await page.goto(url);
  await expectPersist(page, 'empty');
}

async function openHistory(page: Page) {
  await history(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toContainText('A file keeps at most 50.');
}
async function close(page: Page) {
  await button(page, 'Close').click();
  await expect(dialog(page)).toBeHidden();
}

async function add(page: Page, name: string) {
  const count = await rows(page).count();
  await field(page).fill(name);
  await button(page, 'Add version').click();
  await expect(rows(page)).toHaveCount(count + 1);
  await expect(field(page)).toHaveValue('');
}

async function restore(page: Page, name: string) {
  await button(page, `Restore ${name}`).click();
  await button(page, 'Restore').click();
  await expect(status(page)).toHaveText(`Restored “${name}”.`);
}

/** One rectangle in "Untitled", kept as "First", with the dialog open. */
async function withFirst(page: Page) {
  await open(page);
  await draw(page, 'r');
  await expectLayers(page, ['Rectangle']);
  await openHistory(page);
  await add(page, 'First');
}

async function shot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: 'image/png' });
}

type Value = Readonly<{ key: unknown; value: unknown }>;

/** Puts `values` past the studio, in one transaction, and answers all that is stored then. */
const store = (page: Page, values: readonly Value[] = []): Promise<Value[]> =>
  page.evaluate(
    (all) =>
      new Promise<{ key: unknown; value: unknown }[]>((resolve, reject) => {
        const opening = indexedDB.open('vector-studio-next-host');
        opening.onerror = () => reject(new Error('open failed'));
        opening.onsuccess = () => {
          const tx = opening.result.transaction('envelopes', 'readwrite');
          const envelopes = tx.objectStore('envelopes');
          for (const { key, value } of all) envelopes.put(value, key as IDBValidKey);
          const keys = envelopes.getAllKeys();
          const read = envelopes.getAll() as IDBRequest<unknown[]>;
          tx.oncomplete = () => {
            opening.result.close();
            resolve(keys.result.map((key, index) => ({ key, value: read.result[index] })));
          };
          tx.onabort = () => reject(new Error('transaction failed'));
        };
      }),
    values as Value[],
  );
const versionKey = (part: 'info' | 'text', id: string) => ['version', 'default', part, id];
const info = (text: string, changes: Record<string, unknown> = {}) => ({
  versionFormat: 1,
  name: 'Put',
  saved: 1,
  automatic: false,
  bytes: text.length,
  envelopeVersion: 1,
  schemaVersion: 8,
  formatRevision: 1,
  ...changes,
});
const entry = async (page: Page, key = 'default') =>
  (await store(page)).find((each) => each.key === key)?.value;
/** Waits until what is on the canvas, `count` layers, is stored for the file on screen. */
const expectStored = (page: Page, count: number) =>
  expect
    .poll(async () => {
      const key = await page.evaluate(() =>
        sessionStorage.getItem('vector-studio-next-host:tab-file'),
      );
      return ((await entry(page, key!)) as string | undefined)?.match(/"constraints"/gu)?.length;
    })
    .toBe(count);

test('V158-A10: versions are added, restored and kept over a reload', async ({
  page,
}, testInfo) => {
  await withFirst(page);
  await expectVersions(page, ['First']);
  await close(page);
  await draw(page, 'o', 100);
  await openHistory(page);
  // Enter in the field adds, too.
  await field(page).fill('  Second  ');
  await field(page).press('Enter');
  await expectVersions(page, ['Second', 'First']);
  await close(page);
  await draw(page, 'l', 200);
  await expectLayers(page, ['Line', 'Ellipse', 'Rectangle']);
  await expect(undo(page)).toBeEnabled();
  await shot(page, testInfo, 'section');

  await openHistory(page);
  await button(page, 'Restore First').click();
  await expect(rows(page).last()).toContainText(
    'Restore “First”? What is on the canvas now is kept as a version first. Undo history starts again.',
  );
  await expect(button(page, 'Cancel')).toBeFocused();
  await shot(page, testInfo, 'question');
  await button(page, 'Restore').click();
  await expect(status(page)).toHaveText('Restored “First”.');
  await expect(button(page, 'Close')).toBeFocused();
  await expectVersions(page, ['Before restoring “First”', 'Second', 'First']);
  await expect(rows(page).first()).toContainText('Automatic');
  await expect(rows(page).last()).not.toContainText('Automatic');
  await shot(page, testInfo, 'dialog');
  await close(page);
  await expect(canvas(page)).toBeFocused();
  await expectLayers(page, ['Rectangle']);
  await expect(undo(page)).toBeDisabled();
  await expectPersist(page, 'saved');

  await page.reload();
  await expectPersist(page, 'restored');
  await expectLayers(page, ['Rectangle']);
  await openHistory(page);
  await expectVersions(page, ['Before restoring “First”', 'Second', 'First']);
  // The canvas is what "First" holds, so nothing more is kept.
  await restore(page, 'Second');
  await expectVersions(page, ['Before restoring “First”', 'Second', 'First']);
  await expectLayers(page, ['Ellipse', 'Rectangle']);
});

test('V158-A10: a version opens as a new file, and the first file keeps its own', async ({
  page,
}) => {
  await withFirst(page);
  await close(page);
  await draw(page, 'o', 100);
  await openHistory(page);
  await restore(page, 'First');
  await button(page, 'Open as new file Before restoring “First”').click();
  await expect(dialog(page)).toBeHidden();
  await expect(canvas(page)).toBeFocused();
  await expect(current(page)).toHaveText('Untitled (Before restoring “First”)');
  await expectLayers(page, ['Ellipse', 'Rectangle']);
  await openHistory(page);
  await expect(dialog(page)).toContainText('Untitled (Before restoring “First”)');
  await expect(dialog(page)).toContainText('No versions yet.');
  await close(page);
  await page.getByTestId('files').click();
  await fileRow(page, 'Untitled').locator('.vs-file-open').click();
  await expect(current(page)).toHaveText('Untitled');
  await expectLayers(page, ['Rectangle']);
  await openHistory(page);
  await expectVersions(page, ['Before restoring “First”', 'First']);
});

test('V158-A10: with unsaved work, Cancel keeps the dialog and Leave opens the new file', async ({
  page,
}) => {
  await withFirst(page);
  await close(page);
  // Another tab's save makes the next one here a conflict.
  await store(page, [{ key: 'default', value: '{}' }]);
  await draw(page, 'o', 100);
  await expect(persist(page)).toHaveAttribute('data-code', 'persistence.conflict');
  await openHistory(page);
  const opens = button(page, 'Open as new file First');
  await opens.click();
  await expect(leave(page)).toBeVisible();
  await leave(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(leave(page)).toBeHidden();
  await expect(dialog(page)).toBeVisible();
  await expect(opens).toBeFocused();
  await expectLayers(page, ['Ellipse', 'Rectangle']);
  await opens.click();
  await expect(leave(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(leave(page)).toBeHidden();
  await expect(dialog(page)).toBeVisible();
  // "Leave" on a version that has gone meanwhile says so here.
  await opens.click();
  await expect(leave(page)).toBeVisible();
  const kept = await store(page);
  await page.evaluate(
    (keys) =>
      new Promise<void>((resolve) => {
        const opening = indexedDB.open('vector-studio-next-host');
        opening.onsuccess = () => {
          const tx = opening.result.transaction('envelopes', 'readwrite');
          for (const key of keys) tx.objectStore('envelopes').delete(key as IDBValidKey);
          tx.oncomplete = () => {
            opening.result.close();
            resolve();
          };
        };
      }),
    kept.filter(({ key }) => Array.isArray(key)).map(({ key }) => key),
  );
  await leave(page).getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(status(page)).toHaveText('This version is no longer in this browser.');
  await expect(rows(page)).toHaveCount(0);
  await store(page, kept);
  await close(page);
  await openHistory(page);
  await opens.click();
  await leave(page).getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(current(page)).toHaveText('Untitled (First)');
  await expectLayers(page, ['Rectangle']);
  await expect(canvas(page)).toBeFocused();
});

test('V158-A10: a version saved as a file opens to the same layers', async ({ page }) => {
  await withFirst(page);
  await close(page);
  await draw(page, 'o', 100);
  await openHistory(page);
  const downloading = page.waitForEvent('download');
  await button(page, 'Save as file First').click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Untitled - First.vstudio.json');
  const buffer = await readFile(await download.path());
  const texts = (await store(page)).filter(({ key }) => Array.isArray(key) && key[2] === 'text');
  expect(texts.map(({ value }) => value)).toEqual([buffer.toString('utf8')]);
  await close(page);
  await page.getByTestId('open-file').setInputFiles({
    name: download.suggestedFilename(),
    mimeType: 'application/json',
    buffer,
  });
  await expect(current(page)).toHaveText('Untitled - First');
  await expectLayers(page, ['Rectangle']);
});

test('V158-A10: rename and delete, with the focus of each', async ({ page }) => {
  await withFirst(page);
  const name = dialog(page).getByRole('textbox', { name: /^new name for/u });
  await button(page, 'Rename First').click();
  await expect(name).toBeFocused();
  await name.fill('Wrong');
  await name.press('Escape');
  await expect(dialog(page)).toBeVisible();
  await expectVersions(page, ['First']);
  await expect(button(page, 'Rename First')).toBeFocused();
  await page.keyboard.press('Enter');
  await name.fill('  Start ');
  await name.press('Enter');
  await expectVersions(page, ['Start']);
  await expect(button(page, 'Rename Start')).toBeFocused();
  // Leaving the field keeps the name, and the press that leaves it still counts.
  await button(page, 'Rename Start').click();
  await name.fill('Draft');
  await button(page, 'Delete Start').click();
  await expect(rows(page)).toContainText('Delete “Draft”? This cannot be undone.');
  await expect(button(page, 'Keep')).toBeFocused();
  await button(page, 'Keep').click();
  await expect(button(page, 'Delete Draft')).toBeFocused();
  await button(page, 'Restore Draft').click();
  await button(page, 'Cancel').click();
  await expect(button(page, 'Restore Draft')).toBeFocused();
  await button(page, 'Delete Draft').click();
  await button(page, 'Delete').click();
  await expect(dialog(page)).toContainText('No versions yet.');
  await expect(button(page, 'Close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  expect((await store(page)).map(({ key }) => key)).toEqual(['default']);
});

test('V158-A10: a blank canvas is not kept', async ({ page }) => {
  await open(page);
  await openHistory(page);
  await button(page, 'Add version').click();
  await expect(status(page)).toHaveText('There is nothing on the canvas to keep.');
  await expect(dialog(page)).toContainText('No versions yet.');
});

test('V158-A10: a file is deleted with its versions, and Undo brings both back', async ({
  page,
}) => {
  await withFirst(page);
  await add(page, 'Again');
  await close(page);
  await expectPersist(page, 'saved');
  await page.getByTestId('new-file').click();
  await expect(current(page)).toHaveText('Untitled 2');
  await draw(page, 'o');
  await expectStored(page, 1);
  const before = await store(page);
  await page.getByTestId('files').click();
  const files = filesDialog(page);
  await fileRow(page, 'Untitled').getByRole('button', { name: 'Delete Untitled' }).click();
  await expect(files).toContainText('Delete “Untitled” and its 2 versions?');
  await expect(files).not.toContainText('cannot be undone');
  await files.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(files.getByRole('button', { name: 'Undo' })).toBeFocused();
  expect((await store(page)).filter(({ key }) => Array.isArray(key))).toEqual([]);
  await files.getByRole('button', { name: 'Undo' }).click();
  await expect(files.getByRole('listitem')).toHaveCount(2);
  expect(await store(page)).toEqual(before);

  // Versions that cannot be put back are said, and Undo stays until they are.
  await fileRow(page, 'Untitled').getByRole('button', { name: 'Delete Untitled' }).click();
  await files.getByRole('button', { name: 'Delete', exact: true }).click();
  await refuseVersions(page);
  await files.getByRole('button', { name: 'Undo' }).click();
  await expect(files.getByRole('status')).toHaveText(
    'The file is there again, without its versions: persistence.no-room',
  );
  await expect(files.getByRole('listitem')).toHaveCount(2);
  await files.getByRole('button', { name: 'Undo' }).click();
  await expect(files.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  expect(await store(page)).toEqual(before);
});

test('V158-A10: two tabs on one file', async ({ page, context }) => {
  await withFirst(page);
  await close(page);
  await expectPersist(page, 'saved');
  const other = await context.newPage();
  await other.goto('/');
  await expectPersist(other, 'restored');
  await openHistory(other);
  await expectVersions(other, ['First']);
  await close(other);
  await draw(page, 'o', 100);
  await openHistory(page);
  await add(page, 'Second');
  await openHistory(other);
  await expectVersions(other, ['Second', 'First']);
  await close(other);
  await expectStored(page, 2);
  await other.reload();
  await expectPersist(other, 'restored');
  await restore(page, 'First');
  await expectStored(page, 1);
  // The version this tab lists is one the other tab deletes.
  await openHistory(other);
  await button(page, 'Delete Second').click();
  await button(page, 'Delete').click();
  // The canvas was "Second", so the restore kept no copy of its own.
  await expectVersions(page, ['First']);
  await button(other, 'Restore Second').click();
  await button(other, 'Restore').click();
  await expect(status(other)).toHaveText('This version is no longer in this browser.');
  await expectVersions(other, ['First']);
  await close(other);
  await draw(other, 'l', 200);
  await expect(persist(other)).toHaveAttribute('data-code', 'persistence.conflict');
});

test('V158-A10: the command search and a held Enter open the dialog', async ({ page }) => {
  await open(page);
  await draw(page, 'r');
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+/');
  await page.keyboard.type('version hist');
  await expect(page.getByTestId('command-host-version-history')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(canvas(page)).toBeFocused();
  await history(page).focus();
  for (let press = 0; press < 4; press += 1) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(100);
  }
  await page.keyboard.up('Enter');
  await expect(dialog(page)).toContainText('No versions yet.');
});

test('V158-A10: no button where the browser stores no files', async ({ page }) => {
  await page.goto('/?persist=0');
  await expect(canvas(page)).toBeVisible();
  await expect(history(page)).toHaveCount(0);
  await page.goto('/?layout=legacy&persist=1');
  await expect(page.getByTestId('canvas-host')).toBeVisible();
  await expect(history(page)).toHaveCount(0);
});

/** Aborts the next transaction that stores a version's text, as a browser on a full disk does. */
function refuseVersions(page: Page): Promise<void> {
  return page.evaluate(() => {
    const { prototype } = IDBObjectStore;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called on the store below
    const original = prototype.put;
    prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      const request = original.call(this, value, key);
      if (!Array.isArray(key) || key[2] !== 'text') return request;
      prototype.put = original;
      const tx = this.transaction;
      const error = new DOMException('full', 'QuotaExceededError');
      Object.defineProperty(tx, 'error', { get: () => error });
      tx.abort();
      return request;
    };
  });
}

test('H10: without room nothing is added, restored or lost', async ({ page }) => {
  await withFirst(page);
  await close(page);
  await draw(page, 'o', 100);
  await expectStored(page, 2);
  await openHistory(page);
  const before = await store(page);
  // The store's own answer on a full disk.
  await field(page).fill('Second');
  await refuseVersions(page);
  await button(page, 'Add version').click();
  await expect(status(page)).toHaveText(NO_ROOM);
  await expect(field(page)).toHaveValue('Second');
  await refuseVersions(page);
  await button(page, 'Restore First').click();
  await button(page, 'Restore').click();
  await expect(status(page)).toHaveText(NO_ROOM);
  await expect(button(page, 'Close')).toBeFocused();
  // The browser's estimate.
  await page.evaluate(() => {
    navigator.storage.estimate = () => Promise.resolve({ usage: 2_500_000, quota: 2_500_100 });
  });
  await button(page, 'Add version').click();
  await expect(status(page)).toHaveText(NO_ROOM);
  await expect(dialog(page)).toContainText('This site uses 2.5 MB of the 2.5 MB');
  await button(page, 'Restore First').click();
  await button(page, 'Restore').click();
  await expect(status(page)).toHaveText(NO_ROOM);
  expect(await store(page)).toEqual(before);
  await expectLayers(page, ['Ellipse', 'Rectangle']);
  await close(page);
  await expect(undo(page)).toBeEnabled();
});

test('V158-A11: a newer and a damaged version', async ({ page }, testInfo) => {
  await withFirst(page);
  await close(page);
  await expectPersist(page, 'saved');
  const text = (await entry(page)) as string;
  const later = text.replace('"schemaVersion": 8', '"schemaVersion": 8, "formatRevision": 99');
  await store(page, [
    { key: versionKey('info', 'newer'), value: info(later, { formatRevision: 99 }) },
    { key: versionKey('text', 'newer'), value: later },
    { key: versionKey('info', 'lost'), value: info('') },
    { key: versionKey('info', 'torn'), value: info('{}', { name: 'Torn', saved: 2 }) },
    { key: versionKey('text', 'torn'), value: '{}' },
  ]);
  await openHistory(page);
  await expect(rows(page)).toHaveCount(4);
  const row = (id: string) => dialog(page).locator(`[data-version="${id}"]`);
  await expect(row('newer')).toContainText(NEWER);
  await expect(row('newer').getByRole('button')).toHaveText(['Save as file']);
  await expect(row('lost')).toContainText('This version cannot be read');
  await expect(row('lost').getByRole('button')).toHaveText(['Delete']);
  // This one is found out on its read, and shown so until the dialog closes.
  await expect(row('torn').getByRole('button')).toHaveText(ALL);
  await button(page, 'Open as new file Torn').click();
  await expect(status(page)).toContainText('This version cannot be read: ');
  await expect(row('torn')).toContainText('This version cannot be read');
  await expect(row('torn').getByRole('button')).toHaveText(['Save as file', 'Delete']);
  await shot(page, testInfo, 'unreadable');
  for (const [id, stored] of [
    ['newer', later],
    ['torn', '{}'],
  ] as const) {
    const downloading = page.waitForEvent('download');
    await row(id).getByRole('button', { name: 'Save as file' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('Untitled - version.vstudio.json');
    expect(await readFile(await download.path(), 'utf8')).toBe(stored);
  }
  await close(page);
  await openHistory(page);
  await expect(row('torn').getByRole('button')).toHaveText(ALL);
  // The question's own Delete comes up under the pointer; a double click does not press it.
  await row('lost').getByRole('button', { name: 'Delete' }).dblclick();
  await expect(row('lost')).toContainText('Delete this version? This cannot be undone.');
  await button(page, 'Delete').click();
  await expect(rows(page)).toHaveCount(3);
  await close(page);

  await page.getByTestId('new-file').click();
  await expect(current(page)).toHaveText('Untitled 2');
  const before = await store(page);
  await page.getByTestId('files').click();
  await fileRow(page, 'Untitled').getByRole('button', { name: 'Delete Untitled' }).click();
  await expect(filesDialog(page).getByRole('status')).toHaveText(
    '“Untitled” has a version saved by a newer version of Vector Studio, so it is kept.',
  );
  expect(await store(page)).toEqual(before);
});

test('V158-A11: a file whose entry is damaged keeps its versions', async ({ page }) => {
  await withFirst(page);
  await close(page);
  await expectPersist(page, 'saved');
  await store(page, [{ key: 'default', value: '{}' }]);
  await page.reload();
  await expectPersist(page, 'error');
  await openHistory(page);
  await expect(dialog(page)).toContainText(NOT_SAVING);
  await expect(button(page, 'Add version')).toBeDisabled();
  await expect(button(page, 'Restore First')).toBeDisabled();
  await field(page).press('Enter');
  await expectVersions(page, ['First']);
  await button(page, 'Open as new file First').click();
  await expect(current(page)).toHaveText('Untitled (First)');
  await expectLayers(page, ['Rectangle']);
  await expectPersist(page, 'saved');

  await page.getByTestId('files').click();
  await fileRow(page, 'Untitled').locator('.vs-file-open').click();
  await expect(current(page)).toHaveText('Untitled');
  await page.getByRole('button', { name: 'Discard stored document' }).click();
  await expectPersist(page, 'saved');
  await page.reload();
  await expectPersist(page, 'restored');
  await page.getByTestId('files').click();
  await expect(filesDialog(page).getByRole('listitem')).toHaveCount(2);
  await expect(fileRow(page, 'Untitled')).toContainText('Open now');
  await filesDialog(page).getByRole('button', { name: 'Close' }).click();
  await openHistory(page);
  await restore(page, 'First');
  await expectLayers(page, ['Rectangle']);
});

test('H1: a double click asks once and adds once', async ({ page }) => {
  await withFirst(page);
  await field(page).fill('Second');
  await button(page, 'Add version').dblclick();
  await expectVersions(page, ['Second', 'First']);
  await expect(status(page)).toHaveText('');
  await button(page, 'Restore First').dblclick();
  await expect(rows(page).last()).toContainText('Undo history starts again.');
  await expect(button(page, 'Cancel')).toBeVisible();
  await button(page, 'Cancel').click();
  await expectVersions(page, ['Second', 'First']);
  await close(page);
  await expect(undo(page)).toBeEnabled();
});

test('H7: a rename left for the name of a new version leaves the focus there', async ({ page }) => {
  await withFirst(page);
  await button(page, 'Rename First').click();
  await page.keyboard.type('Draft');
  await field(page).click();
  await page.keyboard.type('a b');
  await expect(field(page)).toHaveValue('a b');
  await expectVersions(page, ['Draft']);
});

/** Keeps every later transaction on the page's database waiting until `release`. */
const hold = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const opening = indexedDB.open('vector-studio-next-host');
        opening.onsuccess = () => {
          const envelopes = opening.result
            .transaction('envelopes', 'readwrite')
            .objectStore('envelopes');
          let held = true;
          (window as unknown as { release: () => void }).release = () => (held = false);
          const spin = () => {
            if (held) envelopes.get('none').onsuccess = spin;
            else opening.result.close();
          };
          spin();
          resolve();
        };
      }),
  );
const release = (page: Page) =>
  page.evaluate(() => (window as unknown as { release: () => void }).release());
const BUSY = 'Something else is still running. Try again in a moment.';

test('H11: presses while a request runs change nothing', async ({ page }) => {
  await withFirst(page);
  await close(page);
  await draw(page, 'o', 100);
  await expectStored(page, 2);
  await openHistory(page);
  await hold(page);
  await field(page).fill('Second');
  await field(page).press('Enter');
  await field(page).fill('Third');
  await field(page).press('Enter');
  await expect(status(page)).toHaveText(BUSY);
  await button(page, 'Rename First').click();
  await expect(rows(page).getByRole('textbox')).toHaveCount(0);
  await release(page);
  await expectVersions(page, ['Second', 'First']);
  await expect(status(page)).toHaveText('');
  await expect(field(page)).toHaveValue('Third');

  await button(page, 'Restore First').click();
  await hold(page);
  await button(page, 'Restore').click();
  await button(page, 'Cancel').click();
  await expect(status(page)).toHaveText(BUSY);
  await expect(button(page, 'Cancel')).toBeVisible();
  // Closed and opened again meanwhile, the dialog shows how it ended.
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await history(page).click();
  await release(page);
  await expect(status(page)).toHaveText('Restored “First”.');
  await expectVersions(page, ['Second', 'First']);
  await close(page);
  await expectLayers(page, ['Rectangle']);
});

test('H4: a restore that stops after the dialog closed is said in the status bar', async ({
  page,
}) => {
  await withFirst(page);
  await button(page, 'Restore First').click();
  await hold(page);
  await button(page, 'Restore').click();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await draw(page, 'o', 100);
  await release(page);
  await expect(page.getByTestId('studio-file-status')).toHaveText(
    'The canvas changed in the meantime, so the version was not restored.',
  );
  await expectLayers(page, ['Ellipse', 'Rectangle']);
});

test('H1: a file that opens under the dialog closes it', async ({ page }) => {
  await withFirst(page);
  const downloading = page.waitForEvent('download');
  await button(page, 'Save as file First').click();
  const buffer = await readFile(await (await downloading).path());
  await close(page);
  await hold(page);
  await page.getByTestId('open-file').setInputFiles({
    name: 'Late.vstudio.json',
    mimeType: 'application/json',
    buffer,
  });
  await history(page).click();
  await expect(dialog(page)).toBeVisible();
  await release(page);
  await expect(current(page)).toHaveText('Late');
  await expect(dialog(page)).toBeHidden();
  await openHistory(page);
  await expect(dialog(page)).toContainText('No versions yet.');
});
