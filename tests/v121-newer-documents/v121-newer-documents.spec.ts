import { expect, test, type Page } from '@playwright/test';

// V-121 contract (docs/plans/viz-v121-newer-documents-contract.md), V121-A7: the studio keeps a
// file that a newer version saved, and offers no way to discard, delete or replace it. Runs in
// playwright.v121-newer-documents.config.ts.

const NEWER_STORED =
  'Saved by a newer version of Vector Studio. Not opened; the stored copy is kept. Changes here are not saved: use New file.';
const NEWER_NAMED =
  '“Untitled” was saved by a newer version of Vector Studio. It cannot be opened here and is kept as it is.';
const NEWER_FILE =
  'That file was saved by a newer version of Vector Studio and cannot be opened here.';

const persist = (page: Page) => page.getByTestId('studio-persist');
const current = (page: Page) => page.getByTestId('files').locator('.vs-file-name');
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Files in this browser' });
const row = (page: Page, name: string) =>
  dialog(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: `Rename ${name}`, exact: true }) });
const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');
const discard = (page: Page) => page.getByRole('button', { name: 'Discard stored document' });
const overwrite = (page: Page) => page.getByRole('button', { name: 'Save this version' });

const expectPersist = (page: Page, state: string) =>
  expect(persist(page)).toHaveAttribute('data-persist', state);
const expectLayers = (page: Page, count: number) =>
  expect(page.getByTestId('studio-status')).toContainText(
    `${count} ${count === 1 ? 'layer' : 'layers'}`,
  );

async function draw(page: Page, at = 0) {
  await canvas(page).focus();
  const box = (await canvas(page).boundingBox())!;
  await page.keyboard.press('r');
  await page.mouse.move(box.x + 80 + at, box.y + 80 + at);
  await page.mouse.down();
  await page.mouse.move(box.x + 160 + at, box.y + 160 + at, { steps: 4 });
  await page.mouse.up();
}

/** The raw text of a stored entry; with `change`, the entry is first rewritten by it. */
function entry(page: Page, key: string, change?: 'newer' | 'damaged'): Promise<string> {
  return page.evaluate(
    ([at, how]) =>
      new Promise<string>((resolve, reject) => {
        const opening = indexedDB.open('vector-studio-next-host');
        opening.onerror = () => reject(new Error('open failed'));
        opening.onsuccess = () => {
          const tx = opening.result.transaction('envelopes', 'readwrite');
          const store = tx.objectStore('envelopes');
          const reading = store.get(at);
          let text = '';
          reading.onsuccess = () => {
            text = reading.result as string;
            if (how === 'damaged')
              text = text.replace('"schemaVersion": 8', '"schemaVersion": 8, "id": 7');
            if (how === 'newer') {
              // As a later build would write it: a later revision, and a key unknown here.
              const value = JSON.parse(text) as {
                document: { schemaVersion: number; nodes: Record<string, Record<string, unknown>> };
              };
              const { schemaVersion, ...rest } = value.document;
              for (const node of Object.values(rest.nodes)) node.futureKey = { anything: true };
              text = `${JSON.stringify(
                { ...value, document: { schemaVersion, formatRevision: 99, ...rest } },
                null,
                2,
              )}\n`;
            }
            if (how !== undefined) store.put(text, at);
          };
          tx.oncomplete = () => {
            opening.result.close();
            resolve(text);
          };
          tx.onerror = () => reject(new Error('transaction failed'));
        };
      }),
    [key, change] as const,
  );
}

/** One stored shape in "Untitled" (the entry `default`), flushed. */
async function oneFile(page: Page) {
  await page.goto('/');
  await expectPersist(page, 'empty');
  await draw(page);
  await expectPersist(page, 'saved');
}

test('V121-A7: a page load on a newer file says so, offers no discard and keeps it', async ({
  page,
}, testInfo) => {
  await oneFile(page);
  const raw = await entry(page, 'default', 'newer');
  for (let load = 0; load < 2; load += 1) {
    await page.reload();
    await expectPersist(page, 'error');
    await expect(persist(page)).toHaveAttribute('data-code', 'document.newer-version');
    await expect(persist(page)).toContainText(NEWER_STORED);
    await expect(discard(page)).toHaveCount(0);
    await expect(overwrite(page)).toHaveCount(0);
    await expectLayers(page, 0);
    expect(await entry(page, 'default')).toBe(raw);
  }
  const statusShot = testInfo.outputPath('status.png');
  await page.screenshot({ path: statusShot });
  await testInfo.attach('status', { path: statusShot, contentType: 'image/png' });
  // Drawing here saves nothing over it, and "New file" leads to a stored file.
  await draw(page);
  await expectLayers(page, 1);
  await page.waitForTimeout(1500);
  expect(await entry(page, 'default')).toBe(raw);
  await page.getByTestId('new-file').click();
  const leave = page.getByTestId('leave-dialog');
  await leave.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(current(page)).toHaveText('Untitled 2');
  await draw(page);
  await expectPersist(page, 'saved');
  expect(await entry(page, 'default')).toBe(raw);
});

test('V121-A7: a newer file in the Files dialog is neither opened nor deleted', async ({
  page,
}, testInfo) => {
  await oneFile(page);
  await page.getByTestId('new-file').click();
  await expect(current(page)).toHaveText('Untitled 2');
  await draw(page);
  await draw(page, 100);
  await expectPersist(page, 'saved');
  const raw = await entry(page, 'default', 'newer');

  await page.getByTestId('files').click();
  await expect(dialog(page).getByRole('listitem')).toHaveCount(2);
  await row(page, 'Untitled').locator('.vs-file-open').click();
  await expect(dialog(page).getByRole('status')).toHaveText(NEWER_NAMED);
  await expect(dialog(page)).toBeVisible();
  const dialogShot = testInfo.outputPath('dialog.png');
  await page.screenshot({ path: dialogShot });
  await testInfo.attach('dialog', { path: dialogShot, contentType: 'image/png' });
  await expect(current(page)).toHaveText('Untitled 2');
  await expectLayers(page, 2);

  await row(page, 'Untitled').getByRole('button', { name: 'Delete Untitled', exact: true }).click();
  await expect(dialog(page).getByRole('status')).toHaveText(NEWER_NAMED);
  await expect(dialog(page).getByRole('button', { name: 'Keep', exact: true })).toHaveCount(0);
  await expect(dialog(page).getByRole('listitem')).toHaveCount(2);
  await expect(row(page, 'Untitled')).toBeVisible();
  expect(await entry(page, 'default')).toBe(raw);
  await expectPersist(page, 'saved');
});

test('V121-A7: "Open file" with a newer file changes nothing', async ({ page }, testInfo) => {
  await oneFile(page);
  const stored = await entry(page, 'default');
  const value = JSON.parse(stored) as { document: Record<string, unknown> };
  for (const [name, text] of [
    [
      'later-revision',
      JSON.stringify({ ...value, document: { ...value.document, formatRevision: 99 } }),
    ],
    [
      'later-schema',
      JSON.stringify({ ...value, document: { ...value.document, schemaVersion: 9 } }),
    ],
    ['later-envelope', JSON.stringify({ ...value, envelopeVersion: 2 })],
  ] as const) {
    await page.getByTestId('open-file').setInputFiles({
      name: `${name}.vstudio.json`,
      mimeType: 'application/json',
      buffer: Buffer.from(text),
    });
    await expect(page.getByTestId('studio-file-status')).toHaveText(NEWER_FILE);
    await expect(current(page)).toHaveText('Untitled');
    await expectLayers(page, 1);
    if (name === 'later-revision') {
      const shot = testInfo.outputPath('open-file.png');
      await page.screenshot({ path: shot });
      await testInfo.attach('open-file', { path: shot, contentType: 'image/png' });
    }
    expect(await entry(page, 'default')).toBe(stored);
  }
  await page.getByTestId('files').click();
  await expect(dialog(page).getByRole('listitem')).toHaveCount(1);
});

test('V121-A7: a damaged entry still shows its code and the Discard button', async ({ page }) => {
  await oneFile(page);
  await entry(page, 'default', 'damaged');
  await page.reload();
  await expectPersist(page, 'error');
  await expect(persist(page)).toHaveAttribute('data-code', 'document.invalid-field');
  await expect(persist(page)).toContainText('Not saved: document.invalid-field');
  await expect(discard(page)).toBeVisible();
});
