import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

// V-51 contract (docs/plans/viz-v51-new-document-contract.md), V51-A4: the studio's "New file"
// button asks before it replaces a document. Runs in playwright.v51-new-document.config.ts.

const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Start a new file?' });
const newFile = (page: Page) => page.getByTestId('new-file');
const persist = (page: Page) => page.getByTestId('studio-persist');

async function open(page: Page) {
  await page.goto('/');
  await expect(persist(page)).toHaveAttribute('data-persist', 'empty');
}

const expectLayers = (page: Page, count: number) =>
  expect(page.getByTestId('studio-status')).toContainText(
    `${count} ${count === 1 ? 'layer' : 'layers'}`,
  );

/** Draws one rectangle with the R tool and the pointer, at an offset of `at` px. */
async function draw(page: Page, at = 0) {
  const canvas = page.locator('[data-testid="studio-canvas"] canvas');
  await canvas.focus();
  const box = (await canvas.boundingBox())!;
  await page.keyboard.press('r');
  await page.mouse.move(box.x + 80 + at, box.y + 80 + at);
  await page.mouse.down();
  await page.mouse.move(box.x + 160 + at, box.y + 160 + at, { steps: 4 });
  await page.mouse.up();
}

test('V51-A4: a new file on an empty document asks nothing', async ({ page }) => {
  await open(page);
  await newFile(page).click();
  await expect(dialogOf(page)).toBeHidden();
  await expectLayers(page, 0);
});

test('V51-A4: a drawing is replaced only by "Start new"', async ({ page }) => {
  await open(page);
  await draw(page);
  await expectLayers(page, 1);
  const dialog = dialogOf(page);
  const save = dialog.getByRole('button', { name: 'Save file' });

  for (const leave of ['Cancel', 'Escape']) {
    await newFile(page).click();
    await expect(dialog).toBeVisible();
    await expect(save).toBeFocused();
    if (leave === 'Escape') await page.keyboard.press('Escape');
    else await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    // V57-F1: after a pointer press the canvas has focus, after a key the button.
    await expect(
      leave === 'Escape' ? newFile(page) : page.locator('.vs-canvas canvas'),
    ).toBeFocused();
    await expectLayers(page, 1);
  }

  // A held Enter (a press and its repeats) opens the dialog and presses nothing in it.
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleDescription(/this cannot be undone/u);
  await expect(dialog.getByRole('status')).toBeEmpty();
  const downloading = page.waitForEvent('download');
  await save.click();
  const file = await (await downloading).path();
  const saved = JSON.parse(await readFile(file, 'utf8')) as { document: { nodes: object } };
  expect(Object.keys(saved.document.nodes)).toHaveLength(1);
  await expect(dialog.getByRole('status')).toContainText('Download started');
  await expect(dialog).toBeVisible();
  await expectLayers(page, 1);
  await expect(page.getByTestId('studio-status')).toContainText('File saved');

  await expect(persist(page)).toHaveAttribute('data-persist', 'saved');
  await dialog.getByRole('button', { name: 'Start new' }).click();
  await expect(dialog).toBeHidden();
  await expectLayers(page, 0);
  await expect(page.getByTestId('studio-status')).not.toContainText('File');

  // Once the blank document is stored, a reload brings it back without a prompt.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const opening = indexedDB.open('vector-studio-next-host');
            opening.onsuccess = () => {
              const read = opening.result
                .transaction('envelopes')
                .objectStore('envelopes')
                .get('default');
              read.onsuccess = () => {
                opening.result.close();
                const stored = JSON.parse(read.result as string) as { document: { nodes: object } };
                resolve(Object.keys(stored.document.nodes).length);
              };
            };
          }),
      ),
    )
    .toBe(0);
  const prompts: string[] = [];
  page.on('dialog', (prompt) => {
    prompts.push(prompt.type());
    void prompt.accept();
  });
  await page.reload();
  await expect(persist(page)).toHaveAttribute('data-persist', 'restored');
  await expectLayers(page, 0);
  expect(prompts).toEqual([]);
});

test('V51-A4: the question mentions other saved work in a conflict', async ({ page, context }) => {
  await open(page);
  await draw(page);
  await expect(persist(page)).toHaveAttribute('data-persist', 'saved');
  await newFile(page).click();
  await expect(dialogOf(page)).not.toContainText('Other saved work');
  await dialogOf(page).getByRole('button', { name: 'Cancel' }).click();
  const other = await context.newPage();
  await other.goto('/');
  await expect(persist(other)).toHaveAttribute('data-persist', 'restored');
  await draw(other);
  await expect(persist(other)).toHaveAttribute('data-persist', 'saved');
  await page.bringToFront();
  // Elsewhere than the other tab's, since equal documents are no conflict.
  await draw(page, 100);
  await expect(persist(page)).toHaveAttribute('data-code', 'persistence.conflict');
  await newFile(page).click();
  await expect(dialogOf(page)).toContainText('Other saved work exists in this browser.');
});

test('V51-A4: the button waits for the restore', async ({ page }) => {
  await page.addInitScript(() => {
    const original = indexedDB.open.bind(indexedDB);
    IDBFactory.prototype.open = (...args) => {
      const request = original(...args);
      let handler: ((event: Event) => void) | null = null;
      Object.defineProperty(request, 'onsuccess', {
        set: (value: typeof handler) => {
          handler = value;
        },
      });
      request.addEventListener('success', (event) => {
        (window as unknown as { release: () => void }).release = () =>
          handler?.call(request, event);
      });
      return request;
    };
  });
  await page.goto('/');
  await expect(persist(page)).toHaveAttribute('data-persist', 'restoring');
  await expect(newFile(page)).toBeDisabled();
  await page.waitForFunction(() => 'release' in window);
  await page.evaluate(() => (window as unknown as { release: () => void }).release());
  await expect(persist(page)).toHaveAttribute('data-persist', 'empty');
  await expect(newFile(page)).toBeEnabled();
});

test('V51-A4: one Escape closes the dialog while an instance layer is focused', async ({
  page,
}) => {
  await page.goto('/?test=1&layout=studio&fixture=v37-variants');
  await page.getByTestId('layer-name-inst').click();
  const canvas = page.locator('[data-testid="studio-canvas"] canvas');
  // The fixture shows page point (-40, -40) at the canvas origin, at zoom 2; the instance is at
  // (0, 100), 100 by 40.
  await expect(newFile(page)).toBeEnabled();
  await canvas.dblclick({ position: { x: 180, y: 320 } });
  await expect(page.getByTestId('instance-focus')).toHaveCount(1);
  await newFile(page).click();
  await expect(dialogOf(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialogOf(page)).toBeHidden();
});

test('V51-A4: the M8 layout has no "New file" button', async ({ page }) => {
  await page.goto('/?test=1');
  await expect(page.getByTestId('save-file')).toBeVisible();
  await expect(newFile(page)).toHaveCount(0);
});
