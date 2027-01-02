import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type Frame, type Page } from '@playwright/test';

// V-144 contract (docs/plans/viz-v144-focus-on-open-contract.md): shortcuts work as soon as the
// studio has opened, and the studio takes no focus that is in use. No test here presses the canvas
// before it reads the focus. Runs in playwright.v57-canvas-focus.config.ts.

type Hook = Readonly<{ editor: Editor; persistence: { flush(): Promise<void> } }>;
type Held = { __release(): void };

const STUDIO = '/?test=1&layout=studio&persist=1';
/** Long enough for a focus that should not come to have come. */
const SETTLE_MS = 500;
const canvas = (page: Page | Frame) => page.locator('canvas[data-text-edit-focus]');
const persist = (page: Page | Frame) => page.getByTestId('studio-persist');
const expectPersist = (page: Page | Frame, state: string) =>
  expect(persist(page)).toHaveAttribute('data-persist', state);

const read = (page: Page | Frame) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, tool } = editor.getSnapshot();
    return { layers: Object.keys(document.nodes).length, tool };
  });

/** `R` before any press, then a drag. */
async function drawWithKey(page: Page, at: number) {
  await page.keyboard.press('r');
  expect((await read(page)).tool).toBe('rectangle');
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + at, box.y + at);
  await page.mouse.down();
  await page.mouse.move(box.x + at + 60, box.y + at + 60, { steps: 4 });
  await page.mouse.up();
}

const flush = (page: Page) =>
  page.evaluate(() => (window as unknown as { __p5Host: Hook }).__p5Host.persistence.flush());

/** From the next load on, the browser's storage opens only once `release` is called. */
async function holdStorage(page: Page) {
  await page.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own `this` below
    const open = IDBFactory.prototype.open;
    const waiting: (() => void)[] = [];
    let released = false;
    IDBFactory.prototype.open = function (...args) {
      const request = open.apply(this, args);
      request.addEventListener('success', (event) => {
        if (released) return;
        event.stopImmediatePropagation();
        waiting.push(() => request.dispatchEvent(new Event('success')));
      });
      return request;
    };
    (window as unknown as Held).__release = () => {
      released = true;
      for (const run of waiting) run();
    };
  });
}
const release = (page: Page) => page.evaluate(() => (window as unknown as Held).__release());

/**
 * Sends the element with focus the `copy` or `paste` event of Ctrl+C or Ctrl+V. The page's session
 * storage stands in for the system clipboard, which the test leaves alone.
 */
const clipboard = (page: Page, type: 'copy' | 'paste') =>
  page.evaluate((kind) => {
    const clipboardData = new DataTransfer();
    if (kind === 'paste') {
      const held = JSON.parse(sessionStorage.getItem('v144')!) as [string, string][];
      for (const [format, text] of held) clipboardData.setData(format, text);
    }
    document.activeElement!.dispatchEvent(
      new ClipboardEvent(kind, { clipboardData, bubbles: true, cancelable: true }),
    );
    if (kind === 'copy') {
      const held = clipboardData.types.map((format) => [format, clipboardData.getData(format)]);
      sessionStorage.setItem('v144', JSON.stringify(held));
    }
  }, type);

/** A stored file with one selected rectangle, on screen. */
async function storeOne(page: Page) {
  await page.goto(STUDIO);
  await expectPersist(page, 'empty');
  await expect(canvas(page)).toBeFocused();
  await drawWithKey(page, 80);
  expect((await read(page)).layers).toBe(1);
  await flush(page);
  await expectPersist(page, 'saved');
}

test('V144-A1: R and a drag draw after a first open and after a reload', async ({ page }) => {
  await storeOne(page);
  await page.reload();
  await expectPersist(page, 'restored');
  await expect(canvas(page)).toBeFocused();
  await drawWithKey(page, 200);
  expect((await read(page)).layers).toBe(2);
});

test('V144-A2: a paste while saved work is being opened does not stop it', async ({ page }) => {
  await storeOne(page);
  await clipboard(page, 'copy');
  await holdStorage(page);
  await page.reload();
  await expectPersist(page, 'restoring');
  await expect(canvas(page)).toBeVisible();
  await expect(canvas(page)).not.toBeFocused();
  await clipboard(page, 'paste');
  expect((await read(page)).layers).toBe(0);
  await release(page);
  await expectPersist(page, 'restored');
  await expect(canvas(page)).toBeFocused();
  expect((await read(page)).layers).toBe(1);
  await clipboard(page, 'paste');
  await expect.poll(async () => (await read(page)).layers).toBe(2);
});

// V-181 contract (docs/plans/viz-v181-page-selection-rows-contract.md), K3.
test('V181-A5: Ctrl+A gives the canvas no focus while saved work is being opened', async ({
  page,
}) => {
  await storeOne(page);
  await holdStorage(page);
  await page.reload();
  await expectPersist(page, 'restoring');
  await expect(canvas(page)).toBeVisible();
  const button = page.getByTestId('shortcuts');
  await button.focus();
  await page.keyboard.press('Control+a');
  await expect(button).toBeFocused();
  await release(page);
  await expectPersist(page, 'restored');
  await page.keyboard.press('Control+a');
  await expect(canvas(page)).toBeFocused();
});

test('V144-A2: the canvas has focus after a stored file that cannot be opened', async ({
  page,
}) => {
  await storeOne(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const opening = indexedDB.open('vector-studio-next-host');
        opening.onsuccess = () => {
          const tx = opening.result.transaction('envelopes', 'readwrite');
          const store = tx.objectStore('envelopes');
          store.getAllKeys().onsuccess = ({ target }) => {
            for (const key of (target as IDBRequest<IDBValidKey[]>).result) store.put('{}', key);
          };
          tx.oncomplete = () => {
            opening.result.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  await expectPersist(page, 'error');
  await expect(canvas(page)).toBeFocused();
});

test('V144-A3: a field in use and an open menu keep the canvas from the focus', async ({
  page,
}) => {
  await holdStorage(page);
  await page.goto(STUDIO);
  await expectPersist(page, 'restoring');
  await page.getByTestId('layer-search').click();
  await release(page);
  await expectPersist(page, 'empty');
  await page.waitForTimeout(SETTLE_MS);
  await expect(page.getByTestId('layer-search')).toBeFocused();

  await page.reload();
  await expectPersist(page, 'restoring');
  await page.getByTestId('zoom').click();
  await expect(page.getByRole('menu', { name: 'zoom' })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await release(page);
  await expectPersist(page, 'empty');
  await page.waitForTimeout(SETTLE_MS);
  await expect(page.getByRole('menu', { name: 'zoom' })).toBeVisible();
  await expect(canvas(page)).not.toBeFocused();
});

test('V144-A4: in a frame, only a frame that has the focus gives it to the canvas', async ({
  page,
  baseURL,
}) => {
  const host = `${baseURL}/v144-host`;
  await page.route(host, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<input id="field"><iframe name="studio" width="1200" height="700"></iframe>',
    }),
  );
  const load = (url: string) =>
    page.evaluate((src) => {
      document.querySelector('iframe')!.src = src;
    }, url);
  await page.goto(host);
  await page.locator('#field').click();
  await load(STUDIO);
  const frame = page.frame({ name: 'studio' })!;
  await expectPersist(frame, 'empty');
  await expect(canvas(frame)).toBeVisible();
  await page.waitForTimeout(SETTLE_MS);
  await expect(page.locator('#field')).toBeFocused();
  await page.keyboard.type('host');
  await expect(page.locator('#field')).toHaveValue('host');
  expect(await frame.evaluate(() => document.activeElement === document.body)).toBe(true);

  // The user works in the frame, and the studio is loaded again there.
  await canvas(frame).focus();
  await frame.evaluate(() => {
    Object.assign(window, { __before: true });
    setTimeout(() => window.location.reload());
  });
  await expect.poll(() => frame.evaluate(() => '__before' in window).catch(() => true)).toBe(false);
  await expectPersist(frame, 'empty');
  await expect(canvas(frame)).toBeFocused();
});

test('V144-A5: the editor alone takes no focus', async ({ page }) => {
  await page.goto('/?test=1&layout=legacy&persist=1');
  await expect(canvas(page)).toBeVisible();
  await expect(page.locator('[data-persist="empty"]')).toBeAttached();
  await page.waitForTimeout(SETTLE_MS);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test('V144-A6: no focus ring until the focus of the opening is lost', async ({ page }) => {
  await page.goto(STUDIO);
  await expectPersist(page, 'empty');
  await expect(canvas(page)).toBeFocused();
  const ring = () =>
    canvas(page).evaluate((element) => {
      const { outlineStyle, outlineWidth } = getComputedStyle(element);
      return outlineStyle !== 'none' && outlineWidth !== '0px';
    });
  expect(await ring()).toBe(false);
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.click(box.x + 200, box.y + 200);
  expect(await ring()).toBe(false);
  // What a switch to another window sends: the canvas stays the active element.
  await canvas(page).dispatchEvent('blur');
  expect(await ring()).toBe(false);
  await page.keyboard.press('Tab');
  await expect(canvas(page)).not.toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(canvas(page)).toBeFocused();
  expect(await ring()).toBe(true);
});
