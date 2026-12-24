import { expect, test, type Page } from '@playwright/test';

// V-43 contract (docs/plans/viz-v43-default-autosave-contract.md), V43-A6: on `/`, drawn work is
// saved and comes back after a reload with no prompt; leaving right after an edit prompts;
// `?persist=0` stores nothing; a tab never replaces another tab's save unasked. Runs in
// playwright.v43-autosave.config.ts (headed Chrome and Edge, or the headless smoke project).

const DATABASE = 'vector-studio-next-host';

async function open(page: Page, query = '', persist: string | null = 'empty') {
  await page.goto(`/${query}`);
  await expect(page.getByTestId('studio')).toBeVisible();
  if (persist !== null) await expectPersist(page, persist);
}

const expectPersist = (page: Page, state: string) =>
  expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', state);

/** The count of layers on the page, as the status bar shows it. */
const expectLayers = (page: Page, count: number) =>
  expect(page.getByTestId('studio-status')).toContainText(
    `${count} ${count === 1 ? 'layer' : 'layers'}`,
  );

/** Draws one rectangle with the R tool and the pointer, at an offset of `at` px. */
async function draw(page: Page, at: number) {
  // The keymap listens on the canvas, so the canvas takes focus first.
  const canvas = page.locator('[data-testid="studio-canvas"] canvas');
  await canvas.focus();
  const box = (await canvas.boundingBox())!;
  await page.keyboard.press('r');
  await page.mouse.move(box.x + 80 + at, box.y + 80 + at);
  await page.mouse.down();
  await page.mouse.move(box.x + 120 + at, box.y + 120 + at, { steps: 4 });
  await page.mouse.up();
}

/** Accepts every dialog and returns the types seen. */
function dialogs(page: Page): string[] {
  const seen: string[] = [];
  page.on('dialog', (dialog) => {
    seen.push(dialog.type());
    void dialog.accept();
  });
  return seen;
}

test('V43-A6: drawn work is there after a reload, with no prompt', async ({ page }) => {
  const seen = dialogs(page);
  await open(page);
  await draw(page, 0);
  await draw(page, 100);
  await expectLayers(page, 2);
  await expectPersist(page, 'saved');
  // Both edits are in one write or two; the reload waits for the last by the store's text.
  await expect
    .poll(() =>
      page.evaluate(
        (name) =>
          new Promise<number>((resolve) => {
            const opening = indexedDB.open(name);
            opening.onsuccess = () => {
              const read = opening.result
                .transaction('envelopes')
                .objectStore('envelopes')
                .get('default');
              read.onsuccess = () => {
                opening.result.close();
                const stored = JSON.parse(read.result as string) as {
                  document: { nodes: Record<string, unknown> };
                };
                resolve(Object.keys(stored.document.nodes).length);
              };
            };
          }),
        DATABASE,
      ),
    )
    .toBe(2);
  await page.reload();
  await expectPersist(page, 'restored');
  await expectLayers(page, 2);
  await expect(page.getByTestId('studio-persist')).toContainText('Autosave on (this browser)');
  expect(seen).toEqual([]);
});

test('V43-A6: leaving right after an edit prompts', async ({ page }) => {
  const seen = dialogs(page);
  await open(page);
  await draw(page, 0);
  await page.reload();
  expect(seen).toEqual(['beforeunload']);
});

test('V43-A6: staying at the prompt has started the save', async ({ page }) => {
  // The autosave timers (500 ms and 2,000 ms) never fire here, so only the leave handler saves.
  await page.addInitScript(() => {
    const original = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...rest: unknown[]) =>
      ms === 500 || ms === 2000 ? 0 : original(fn, ms, ...rest)) as typeof window.setTimeout;
  });
  await open(page);
  await draw(page, 0);
  await expectLayers(page, 1);
  await page.waitForTimeout(700);
  await expectPersist(page, 'empty');
  const prompt = page.waitForEvent('dialog');
  // Not awaited: the reload never happens once the prompt is dismissed.
  await page.evaluate(() => {
    setTimeout(() => location.reload(), 0);
  });
  await (await prompt).dismiss();
  await expectPersist(page, 'saved');
  await expectLayers(page, 1);
});

test('V43-A6: ?persist=0 stores nothing', async ({ page }) => {
  const seen = dialogs(page);
  await open(page, '?persist=0', null);
  await draw(page, 0);
  await expectLayers(page, 1);
  await expect(page.getByTestId('studio-persist')).toHaveCount(0);
  const names = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(names).not.toContain(DATABASE);
  await page.reload();
  await expectLayers(page, 0);
  expect(seen).toEqual([]);
});

test('V43-A6: a second tab is refused, then "Save this version" replaces', async ({
  page,
  context,
}) => {
  await open(page);
  const other = await context.newPage();
  await open(other);
  await draw(other, 0);
  await expectPersist(other, 'saved');
  await page.bringToFront();
  // Elsewhere than the other tab's, since equal documents are no conflict (V43-S1).
  await draw(page, 50);
  await draw(page, 100);
  const status = page.getByTestId('studio-persist');
  await expect(status).toHaveAttribute('data-code', 'persistence.conflict');
  await expect(status).toContainText('Not saved: changed in another tab');
  await expect(status).toHaveRole('alert');
  await page.getByRole('button', { name: 'Save this version' }).click();
  await expectPersist(page, 'saved');
  const seen = dialogs(page);
  await page.reload();
  await expectPersist(page, 'restored');
  await expectLayers(page, 2);
  expect(seen).toEqual([]);
});
