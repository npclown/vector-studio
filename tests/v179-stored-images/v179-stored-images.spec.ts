import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

// V-179 contract (docs/plans/viz-v179-stored-images-contract.md), V179-A08 to A10 and A12: a file's
// images kept apart from its document, in the browser's own IndexedDB. Runs in
// playwright.v179-stored-images.config.ts; each test has a browser context, so a database, of its own.

const STUDIO = '/?test=1&layout=studio&persist=1';
const M8 = '/?test=1&persist=1';
const INLINE = '&images=inline';
const SPLIT_HEAD = '{\n  "envelopeVersion": 2,\n';
const PINK = '#e0218a';
const BLUE = '#1040ff';

type Result = Readonly<{ ok: boolean; ids: string[]; code?: string; path?: string }>;
type Hook = {
  editor: {
    execute(command: object): Result;
    getSnapshot(): { document: { images?: object; nodes: object } };
  };
  persistence: { flush(): Promise<void> };
};
type Held = Window & { __p5Host: Hook; __held?: (() => void)[] | null; __puts: unknown[] };

const persist = (page: Page) => page.getByTestId('studio-persist');
const current = (page: Page) => page.getByTestId('files').locator('.vs-file-name');
const filesDialog = (page: Page) => page.getByRole('dialog', { name: 'Files in this browser' });
const row = (page: Page, name: string) =>
  filesDialog(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: `Rename ${name}`, exact: true }) });
const versions = (page: Page) => page.getByRole('dialog', { name: 'Version history' });
const version = (page: Page, name: string) =>
  versions(page).getByRole('button', { name, exact: true });

const expectPersist = (page: Page, state: string) =>
  expect(persist(page)).toHaveAttribute('data-persist', state);

async function open(page: Page, state = 'empty', url = STUDIO) {
  await page.goto(url);
  await expectPersist(page, state);
}
const execute = (page: Page, command: object) =>
  page.evaluate((each) => {
    const result = (window as unknown as Held).__p5Host.editor.execute(each);
    if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
    return result.ids;
  }, command);
const flush = (page: Page) =>
  page.evaluate(() => (window as unknown as Held).__p5Host.persistence.flush());

/** Places a 64 × 32 PNG of one colour and answers its layer and its key. */
const place = (page: Page, colour = PINK, x = 20) =>
  page.evaluate(
    async ([fill, left]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 32 });
      const context = canvas.getContext('2d')!;
      context.fillStyle = fill;
      context.fillRect(0, 0, 64, 32);
      const data = canvas.toDataURL('image/png').split(',')[1]!;
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const key = [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('');
      const result = (window as unknown as Held).__p5Host.editor.execute({
        type: 'insertImages',
        assets: [{ key, mimeType: 'image/png', width: 64, height: 32, data }],
        at: { x: left, y: 20 },
      });
      if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
      return { id: result.ids[0]!, key };
    },
    [colour, x] as const,
  );
const drawRectangle = (page: Page) =>
  execute(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 40, height: 30 },
  });
/** The keys of the images of the document on screen. */
const shownImages = (page: Page) =>
  page.evaluate(() =>
    Object.keys(
      (window as unknown as Held).__p5Host.editor.getSnapshot().document.images ?? {},
    ).sort(),
  );

type Value = Readonly<{ key: unknown; value: unknown }>;
/** Puts `put` past the studio and deletes `drop`, in one transaction; answers all stored then. */
const store = (page: Page, put: readonly Value[] = [], drop: readonly unknown[] = []) =>
  page.evaluate(
    ([values, keys]) =>
      new Promise<{ key: unknown; value: unknown }[]>((resolve, reject) => {
        const opening = indexedDB.open('vector-studio-next-host');
        opening.onerror = () => reject(new Error('open failed'));
        opening.onsuccess = () => {
          const tx = opening.result.transaction('envelopes', 'readwrite');
          const envelopes = tx.objectStore('envelopes');
          for (const { key, value } of values) envelopes.put(value, key as IDBValidKey);
          for (const key of keys) envelopes.delete(key as IDBValidKey);
          const listed = envelopes.getAllKeys();
          const read = envelopes.getAll() as IDBRequest<unknown[]>;
          tx.oncomplete = () => {
            opening.result.close();
            resolve(listed.result.map((key, index) => ({ key, value: read.result[index] })));
          };
          tx.onabort = () => reject(new Error('transaction failed'));
        };
      }),
    [put, drop] as [Value[], unknown[]],
  );
const entry = async (page: Page, key: unknown = 'default') =>
  (await store(page)).find((each) => JSON.stringify(each.key) === JSON.stringify(key))?.value;
/** The image keys of a file, in order. */
const images = async (page: Page, file = 'default') =>
  (await store(page))
    .map(({ key }) => key)
    .filter((key): key is string[] => Array.isArray(key) && key[0] === 'image' && key[1] === file)
    .map((key) => key[2]!);
/** The entry is split and lists exactly its stored images, `keys`. */
async function expectSplit(page: Page, keys: readonly string[], file = 'default') {
  const text = (await entry(page, file)) as string;
  expect(text.startsWith(SPLIT_HEAD)).toBe(true);
  expect((JSON.parse(text) as { images: string[] }).images).toEqual([...keys].sort());
  expect(await images(page, file)).toEqual([...keys].sort());
}
async function expectWhole(page: Page, file = 'default') {
  const text = (await entry(page, file)) as string;
  expect((JSON.parse(text) as { envelopeVersion: number }).envelopeVersion).toBe(1);
  expect(await images(page, file)).toEqual([]);
  return text;
}
const fileKey = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem('vector-studio-next-host:tab-file')!);

async function saveFile(page: Page): Promise<string> {
  const downloading = page.waitForEvent('download');
  await page.getByTestId('save-file').click();
  return readFile(await (await downloading).path(), 'utf8');
}
async function choose(page: Page, name: string) {
  await page.getByTestId('files').click();
  await row(page, name).locator('.vs-file-open').click();
  await expect(filesDialog(page)).toBeHidden();
  await expect(current(page)).toHaveText(name);
}
/** "Untitled" with one image, saved. */
async function withImage(page: Page, url = STUDIO) {
  await open(page, 'empty', url);
  const placed = await place(page);
  await expectPersist(page, 'saved');
  await flush(page);
  return placed;
}

/** Holds the page's autosave timers (500 ms and 2 s) until `letGo`. */
const holdSaves = (page: Page) =>
  page.addInitScript(() => {
    const held = window as unknown as Held;
    held.__held = [];
    const original = window.setTimeout.bind(window);
    window.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => {
      if ((ms === 500 || ms === 2000) && held.__held) return -held.__held.push(run);
      return original(run, ms, ...rest);
    }) as typeof window.setTimeout;
  });
const letGo = (page: Page) =>
  page.evaluate(() => {
    const held = window as unknown as Held;
    const all = held.__held ?? [];
    held.__held = null;
    for (const run of all) run();
  });

test('V179-A08: a save puts the image once, then the text alone', async ({ page }) => {
  await page.addInitScript(() => {
    const puts: unknown[] = ((window as unknown as Held).__puts = []);
    const entries = IDBObjectStore.prototype as unknown as {
      put: (this: IDBObjectStore, value: unknown, key?: IDBValidKey) => IDBRequest;
    };
    const { put } = entries;
    entries.put = function (value, key) {
      puts.push(key);
      return put.call(this, value, key);
    };
  });
  const { key } = await withImage(page);
  const puts = () => page.evaluate(() => (window as unknown as Held).__puts);
  expect(await puts()).toEqual([['image', 'default', key], 'default']);
  await expectSplit(page, [key]);
  expect(await entry(page, ['image', 'default', key])).toEqual({
    mimeType: 'image/png',
    width: 64,
    height: 32,
    data: expect.any(String) as unknown,
  });
  const before = await entry(page);
  await page.evaluate(() => (window as unknown as Held).__puts.splice(0));
  await drawRectangle(page);
  await flush(page);
  expect(await puts()).toEqual(['default']);
  expect(await entry(page)).not.toBe(before);
  await expectSplit(page, [key]);

  const text = await saveFile(page);
  expect(JSON.parse(text)).toMatchObject({
    envelopeVersion: 1,
    document: { images: { [key]: { mimeType: 'image/png' } } },
  });
  await page.reload();
  await expectPersist(page, 'restored');
  expect(await shownImages(page)).toEqual([key]);
  expect(await saveFile(page)).toBe(text);
});

test('V179-A08: a file without images has the whole text it had', async ({ page }) => {
  await open(page);
  await drawRectangle(page);
  await expectPersist(page, 'saved');
  await flush(page);
  expect(await saveFile(page)).toBe(await expectWhole(page));
});

test('V179-A09: a deleted file takes its images along, and Undo brings them back', async ({
  page,
}) => {
  const { key } = await withImage(page);
  const before = [await entry(page), await entry(page, ['image', 'default', key])];
  await page.getByTestId('new-file').click();
  await expect(current(page)).toHaveText('Untitled 2');
  await page.getByTestId('files').click();
  await row(page, 'Untitled').getByRole('button', { name: 'Delete Untitled' }).click();
  await filesDialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(row(page, 'Untitled')).toBeHidden();
  expect(await entry(page)).toBeUndefined();
  expect(await images(page)).toEqual([]);
  await filesDialog(page).getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(row(page, 'Untitled')).toBeVisible();
  expect([await entry(page), await entry(page, ['image', 'default', key])]).toEqual(before);
  await row(page, 'Untitled').locator('.vs-file-open').click();
  await expect(current(page)).toHaveText('Untitled');
  expect(await shownImages(page)).toEqual([key]);
});

test('V179-A09: "Save this version" stores the image that the other tab removed', async ({
  page,
}) => {
  const { id, key } = await withImage(page);
  const other = await page.context().newPage();
  await open(other, 'restored');
  await execute(page, { type: 'deleteNodes', ids: [id] });
  await flush(page);
  expect(await images(page)).toEqual([]);
  await drawRectangle(other);
  await expect(persist(other)).toContainText('Not saved: changed in another tab');
  expect(await images(page)).toEqual([]);
  await persist(other).getByRole('button', { name: 'Save this version' }).click();
  await expectPersist(other, 'saved');
  await expectSplit(other, [key]);
  await other.reload();
  await expectPersist(other, 'restored');
  expect(await shownImages(other)).toEqual([key]);
});

test('V179-A09: versions stay whole, and bring their images back', async ({ page }) => {
  const { id, key } = await withImage(page);
  await page.getByTestId('version-history').click();
  await versions(page).getByRole('textbox', { name: 'Version name' }).fill('First');
  await version(page, 'Add version').click();
  await expect(version(page, 'Restore First')).toBeVisible();
  const text = (await store(page)).find(
    (each) => Array.isArray(each.key) && each.key[0] === 'version' && each.key[2] === 'text',
  )!.value;
  await version(page, 'Close').click();
  expect(await saveFile(page)).toBe(text);

  await execute(page, { type: 'deleteNodes', ids: [id] });
  const blue = await place(page, BLUE);
  await flush(page);
  await expectSplit(page, [blue.key]);
  await page.getByTestId('version-history').click();
  await version(page, 'Restore First').click();
  await version(page, 'Restore').click();
  await expect(versions(page).getByRole('status')).toHaveText('Restored “First”.');
  await flush(page);
  await expectSplit(page, [key]);
  expect(await shownImages(page)).toEqual([key]);

  await version(page, 'Open as new file Before restoring “First”').click();
  await expect(versions(page)).toBeHidden();
  await flush(page);
  const file = await fileKey(page);
  expect(file).not.toBe('default');
  await expectSplit(page, [blue.key], file);
  await expectSplit(page, [key]);
});

test('V179-A09: a damaged image is replaced by the discard of a file with versions', async ({
  page,
}) => {
  const { key } = await withImage(page);
  await page.getByTestId('version-history').click();
  await version(page, 'Add version').click();
  await expect(version(page, 'Restore Untitled version')).toBeVisible();
  await store(page, [{ key: ['image', 'default', key], value: { broken: true } }]);
  await page.reload();
  await expectPersist(page, 'error');
  await expect(persist(page)).toContainText('document.');
  await place(page);
  await persist(page).getByRole('button', { name: 'Discard stored document' }).click();
  await expectPersist(page, 'saved');
  await expectSplit(page, [key]);
  await page.reload();
  await expectPersist(page, 'restored');
  expect(await shownImages(page)).toEqual([key]);
});

test('V179-A10: with ?images=inline an opened file is stored whole again', async ({ page }) => {
  const { key } = await withImage(page);
  await page.goto('about:blank');
  await holdSaves(page);
  await open(page, 'restoring', `${STUDIO}${INLINE}`);
  await expect(persist(page)).toHaveText('Opening saved work');
  await expect.poll(() => shownImages(page)).toEqual([key]);
  await expectSplit(page, [key]);
  // Closing now asks first; Chromium asks only after the page had a press.
  await page
    .locator('[data-testid="studio-canvas"] canvas')
    .click({ position: { x: 400, y: 500 } });
  const asked = page.waitForEvent('dialog');
  await page.close({ runBeforeUnload: true });
  const question = await asked;
  expect(question.type()).toBe('beforeunload');
  // Leaving has started the write; the timers only matter if it had not.
  await question.dismiss();
  await letGo(page);
  await expectPersist(page, 'saved');
  await expect(persist(page)).toHaveText('Autosave on (this browser)');
  const text = await expectWhole(page);
  expect(await saveFile(page)).toBe(text);

  // Opened again in this mode, a whole entry is not written.
  await page.goto('about:blank');
  await open(page, 'restored', `${STUDIO}${INLINE}`);
  await flush(page);
  await expectPersist(page, 'restored');
  // Without the parameter, opening moves nothing and the next edit does.
  await page.goto('about:blank');
  await open(page, 'restored');
  await letGo(page);
  await flush(page);
  expect(await expectWhole(page)).toBe(text);
  await drawRectangle(page);
  await flush(page);
  await expectSplit(page, [key]);
});

test('V179-A10: so is a file opened from the Files dialog', async ({ page }) => {
  const { key } = await withImage(page);
  await page.getByTestId('new-file').click();
  await expect(current(page)).toHaveText('Untitled 2');
  await flush(page);
  await page.goto('about:blank');
  await holdSaves(page);
  await open(page, 'restored', `${STUDIO}${INLINE}`);
  await expect(current(page)).toHaveText('Untitled 2');
  await expectSplit(page, [key]);
  await choose(page, 'Untitled');
  await expectPersist(page, 'restoring');
  await expectSplit(page, [key]);
  await letGo(page);
  await expectPersist(page, 'saved');
  await expectWhole(page);
  expect(await shownImages(page)).toEqual([key]);
});

test('V179-A10: the M8 layout splits, goes back, and says so', async ({ page }) => {
  const status = page.getByTestId('persist-status');
  await page.goto(M8);
  await expect(status).toHaveAttribute('data-persist', 'empty');
  const { key } = await place(page);
  await expect(status).toHaveAttribute('data-persist', 'saved');
  await flush(page);
  await expectSplit(page, [key]);
  await page.goto(`${M8}${INLINE}`);
  await expect(status).toHaveAttribute('data-persist', 'saved');
  await expectWhole(page);
  await page.goto(M8);
  await expect(status).toHaveAttribute('data-persist', 'restored');
  expect(await shownImages(page)).toEqual([key]);
});

test('V179-A12: a file without one of its images offers the discard and is not written', async ({
  page,
}) => {
  const { key } = await withImage(page);
  await store(page, [], [['image', 'default', key]]);
  const before = await store(page);
  await page.reload();
  await expectPersist(page, 'error');
  await expect(persist(page)).toContainText('envelope.missing-image');
  await drawRectangle(page);
  await flush(page);
  expect(await store(page)).toEqual(before);
  await persist(page).getByRole('button', { name: 'Discard stored document' }).click();
  // The rectangle drawn since is saved in its place.
  await expectPersist(page, 'saved');
  await flush(page);
  await expectWhole(page);
});
